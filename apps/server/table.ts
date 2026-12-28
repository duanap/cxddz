import { randomInt, randomUUID } from 'node:crypto'
import Database from 'better-sqlite3'
import { Game, type Intent } from '../../packages/game/index.ts'
import { replay } from '../../packages/replay/index.ts'
import { decide } from '../../packages/ai/index.ts'
import { ensure, points } from '../../packages/cards/index.ts'
import type { Packet } from '../../packages/protocol/index.ts'

type Member = {
  id: string
  name: string
  ready: boolean
  bot: boolean
  auto: boolean
}
type Room = {
  code: string
  n: 4 | 5
  base: number
  owner: string
  members: (Member | null)[]
  rev: number
  round: number
  deadline: number
  hold: number | null
  game?: ReturnType<Game['save']>
  last?: number
  closed: boolean
  finished: boolean
}
const guest = (id: string, name: string, bot = false): Member => ({
  id,
  name,
  bot,
  ready: bot,
  auto: bot,
})
const locate = (r: Room, id: string) => r.members.findIndex((m) => m?.id === id)
export function publicSteps(g: Game) {
  const record = g.save()
  let penalty = 0
  return g.events.flatMap((e, i) => {
    const { seat, intent } = record.moves[i]
    const delta = e.penalty - penalty
    penalty = e.penalty
    if (intent.type === 'ready') return []
    const action =
      intent.type === 'bid'
        ? intent.value === null
          ? '不叫'
          : intent.value + ' 分'
        : intent.type === 'trump'
          ? '定主 ' + (intent.suit ?? '无主')
          : intent.type === 'pick'
            ? intent.yes
              ? '扣底'
              : '不扣底'
            : intent.type === 'bury'
              ? '已埋回'
              : intent.type === 'challenge'
                ? intent.yes
                  ? '挑战'
                  : '放弃'
                : '出牌'
    return [
      {
        seat,
        action,
        cards: e.played ?? [],
        delta,
        won: e.wonBy,
        eaten: e.score + e.penalty,
      },
    ]
  })
}
export function tables(path: string, turnMs = 30000, botMs = 650) {
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.exec(`
 CREATE TABLE IF NOT EXISTS migrations(version integer primary key);
 INSERT OR IGNORE INTO migrations VALUES(1);
 CREATE TABLE IF NOT EXISTS players(id text primary key,name text);
 CREATE TABLE IF NOT EXISTS sessions(token text primary key,player text);
 CREATE TABLE IF NOT EXISTS rooms(code text primary key,state text);
 CREATE TABLE IF NOT EXISTS members(code text,id text,seat integer,primary key(code,id));
 CREATE TABLE IF NOT EXISTS games(code text,round integer,record text,primary key(code,round));
 CREATE TABLE IF NOT EXISTS events(code text,round integer,seq integer,body text,primary key(code,round,seq));
 CREATE TABLE IF NOT EXISTS receipts(player text,op text primary key,packet text,rev integer);
 CREATE TABLE IF NOT EXISTS settlements(code text,round integer,review text,primary key(code,round));
 CREATE TABLE IF NOT EXISTS scores(code text,round integer,seat integer,player text,amount integer,primary key(code,round,seat));`)
  // 每个事务使用独立房间副本。缓存只跟随该副本，不向另一个版本复用可变裁判。
  const judges = new WeakMap<Room, Game>()
  function judge(room: Room) {
    let game = judges.get(room)
    if (!game) {
      game = replay(room.game!)
      judges.set(room, game)
    }
    return game
  }
  db.transaction(() => {
    db.exec(
      'CREATE INDEX IF NOT EXISTS scores_player ON scores(player); INSERT OR IGNORE INTO migrations VALUES(2)',
    )
  })()
  const active = new Map<string, Room>()
  for (const { state } of db.prepare('select state from rooms').all() as {
    state: string
  }[]) {
    const r: Room = JSON.parse(state)
    if (!r.closed) {
      if (r.game) judge(r)
      active.set(r.code, r)
    }
  }
  const persist = db.transaction((r: Room, p?: Packet, id?: string) => {
    db.prepare('insert or replace into rooms values(?,?)').run(
      r.code,
      JSON.stringify(r),
    )
    db.prepare('delete from members where code=?').run(r.code)
    r.members.forEach((m, i) => {
      if (m && !r.closed)
        db.prepare('insert into members values(?,?,?)').run(r.code, m.id, i)
    })
    if (p)
      db.prepare('insert into receipts values(?,?,?,?)').run(
        id,
        p.op,
        JSON.stringify(p),
        r.rev,
      )
    if (!r.game) return
    const prev = active.get(r.code)
    if (
      prev?.game?.moves.length === r.game.moves.length &&
      prev.round === r.round
    )
      return
    db.prepare('insert or replace into games values(?,?,?)').run(
      r.code,
      r.round,
      JSON.stringify(r.game),
    )
    for (const a of r.game.moves.slice(prev?.game?.moves.length ?? 0))
      db.prepare('insert into events values(?,?,?,?)').run(
        r.code,
        r.round,
        a.version,
        JSON.stringify(a),
      )
    if (r.finished) {
      const g = judge(r),
        result = g.result!
      const review = {
        round: r.round,
        code: r.code,
        names: r.members.map((m) => m!.name),
        result,
        steps: publicSteps(g),
      }
      db.prepare('insert into settlements values(?,?,?)').run(
        r.code,
        r.round,
        JSON.stringify(review),
      )
      result.changes.forEach((x, i) =>
        db
          .prepare('insert into scores values(?,?,?,?,?)')
          .run(r.code, r.round, i, r.members[i]!.id, x),
      )
    }
  })
  function commit(r: Room, p?: Packet, id?: string) {
    r.rev++
    persist(r, p, id)
    if (r.closed) active.delete(r.code)
    else active.set(r.code, r)
    return r.rev
  }
  function enter(
    id: string,
    name: string,
    code?: string,
    n: 4 | 5 = 4,
    base = 1,
  ) {
    if (!code) {
      do {
        code = String(randomInt(100000, 1000000))
      } while (db.prepare('select 1 from rooms where code=?').get(code))
      const members = Array<Member | null>(n).fill(null)
      members[0] = guest(id, name)
      commit({
        code,
        n,
        base,
        owner: id,
        members,
        rev: 0,
        round: 0,
        hold: null,
        deadline: 0,
        closed: false,
        finished: false,
      })
      return code
    }
    const old = active.get(code)
    ensure(old, '房间不存在')
    if (locate(old, id) >= 0) return code
    const r = structuredClone(old),
      i = r.members.indexOf(null)
    ensure(!r.game && i >= 0, '房间已满或已经开局')
    r.members[i] = guest(id, name)
    commit(r)
    return code
  }
  function move(r: Room, g: Game, seat: number, intent: Intent) {
    g.act({ seat, version: g.seat().version, intent })
    judges.set(r, g)
    r.game = g.save()
    r.finished = !!g.result
    r.deadline = r.finished ? 0 : Date.now() + turnMs
    if (r.finished) r.last = g.seat().dealer
  }
  function execute(id: string, p: Packet) {
    const receipt = db
      .prepare('select * from receipts where op=?')
      .get(p.op) as { player: string; packet: string; rev: number } | undefined
    if (receipt) {
      ensure(
        receipt.player === id && receipt.packet === JSON.stringify(p),
        '操作号冲突',
      )
      return receipt.rev
    }
    const r = structuredClone(active.get(p.room))
    ensure(r, '房间已关闭')
    const i = locate(r, id),
      me = r.members[i],
      a = p.action
    ensure(
      me && r.rev === p.rev && p.round === r.round,
      '房间已更新，请重新操作',
    )
    if (
      [
        'begin',
        'fill',
        'remove',
        'transfer',
        'close',
        'pause',
        'next',
      ].includes(a.type)
    )
      ensure(r.owner === id, '仅房主可操作')
    switch (a.type) {
      case 'ready':
        ensure(!r.game, '已经开局')
        me.ready = !me.ready
        break
      case 'fill':
        ensure(!r.game, '已经开局')
        r.members = r.members.map(
          (m, j) => m ?? guest(randomUUID(), '牌友 ' + (j + 1), true),
        )
        break
      case 'remove':
      case 'leave': {
        const k = 'target' in a ? a.target : i
        ensure(
          !r.game && r.members[k] && r.members[k]!.id !== r.owner,
          '开局后不能离席，房主请先移交或解散',
        )
        r.members[k] = null
        break
      }
      case 'transfer': {
        const target = r.members[a.target]
        ensure(target && !target.bot, '须选择真人')
        r.owner = target.id
        break
      }
      case 'close':
        ensure(!r.game || r.finished, '对局中不可解散')
        r.closed = true
        break
      case 'begin': {
        ensure(!r.game && r.members.every((m) => m?.ready), '请等所有座位准备')
        const g = new Game({
          n: r.n,
          seed: 0,
          base: r.base,
          last: r.last,
          samples: Array.from(
            { length: 52 },
            () => randomInt(2 ** 32) / 2 ** 32,
          ),
        })
        r.round++
        for (let j = 0; j < r.n; j++) move(r, g, j, { type: 'ready' })
        break
      }
      case 'next':
        ensure(r.finished, '尚未结算')
        r.game = undefined
        r.finished = false
        r.members.forEach((m) => {
          if (m && !m.bot) m.ready = m.auto = false
        })
        break
      case 'pause':
        ensure(r.game && !r.finished, '未在对局中')
        if (r.hold === null) r.hold = Math.max(0, r.deadline - Date.now())
        else {
          r.deadline = Date.now() + r.hold
          r.hold = null
        }
        break
      case 'auto':
        ensure(r.game && !r.finished, '托管不可用')
        me.auto = !me.auto
        break
      default:
        ensure(
          r.game &&
            !me.auto &&
            !r.finished &&
            r.hold === null &&
            Date.now() < r.deadline,
          '已暂停、超时或托管中',
        )
        move(r, replay(r.game), i, a)
    }
    return commit(r, p, id)
  }
  function tick(code: string, rev: number) {
    const r = structuredClone(active.get(code))
    if (!r?.game || r.rev !== rev || r.hold !== null || r.finished) return false
    const g = replay(r.game),
      v = g.seat(),
      m = r.members[v.id]!
    if (!m.auto && Date.now() < r.deadline) return false
    m.auto = true
    move(r, g, v.id, decide(v, true))
    commit(r)
    return true
  }
  function project(code: string, id: string, online: (s: string) => boolean) {
    const r = active.get(code)
    if (!r) return null
    const self = locate(r, id)
    if (self < 0) return null
    const g = r.game ? judge(r) : null,
      steps = g ? publicSteps(g) : []
    let sum = 0
    const log = steps.map((s) => {
      sum += points(s.cards)
      const pot = sum
      if (s.won !== undefined) sum = 0
      return { ...s, pot }
    })
    return {
      code,
      rev: r.rev,
      base: r.base,
      self,
      round: r.round,
      owner: locate(r, r.owner),
      deadline: r.deadline,
      hold: r.hold,
      now: Date.now(),
      players: r.members.map(
        (m) =>
          m && {
            name: m.name,
            ready: m.ready,
            bot: m.bot,
            auto: m.auto,
            online: m.bot || online(m.id),
          },
      ),
      view: g?.seat(self),
      result: g?.result,
      log,
    }
  }
  function delay(r: Room) {
    if (!r.game || r.hold !== null || r.finished) return null
    const m = r.members[judge(r).seat().turn]!
    return m.auto ? botMs : Math.max(0, r.deadline - Date.now())
  }
  return { db, active, enter, execute, tick, project, delay }
}
