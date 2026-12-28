import { it, expect } from 'vitest'
import { randomUUID } from 'node:crypto'
import { tables } from '../../apps/server/table.ts'
import { decide } from '../../packages/ai/index.ts'
import type { Packet } from '../../packages/protocol/index.ts'

function setup(n: 4 | 5) {
  const api = tables(':memory:')
  const code = api.enter('p0', '房主', undefined, n)
  for (let i = 1; i < n; i++) api.enter('p' + i, '牌友' + i, code)
  const snapshot = () => api.active.get(code)!
  const view = (i = 0) => api.project(code, 'p' + i, () => true)!
  function packet(action: Packet['action']): Packet {
    return {
      protocol: 1,
      op: randomUUID(),
      room: code,
      rev: snapshot().rev,
      round: snapshot().round,
      action,
    }
  }
  function act(i: number, a: Packet['action']) {
    return api.execute('p' + i, packet(a))
  }
  function start() {
    for (let i = 0; i < n; i++) act(i, { type: 'ready' })
    act(0, { type: 'begin' })
  }
  return { api, code, snapshot, view, packet, act, start }
}
it.each([4, 5] as const)('%i 个座位分别行动，只结算一次', (n) => {
  const { api, view, packet, act, start } = setup(n)
  expect(() => act(1, { type: 'fill' })).toThrow()
  start()
  const hands = Array.from({ length: n }, (_, j) => view(j).view!.hand)
  expect(new Set(hands.flat()).size).toEqual(n === 4 ? 48 : 50)
  expect(JSON.stringify(view())).not.toMatch(/samples|seed|bottom|moves|intent/)
  let steps = 0
  while (!view().result) {
    expect(++steps).toBeLessThan(120)
    const i = view().view!.turn,
      v = view(i).view!,
      a = decide(v, true)
    if (a.type === 'ready') throw Error('不应再次准备')
    const p = packet('cards' in a ? { ...a, cards: a.cards.slice() } : a),
      uid = 'p' + i
    const rev = api.execute(uid, p)
    expect(api.execute(uid, p)).toBe(rev)
    expect(() => api.execute(uid, { ...p, op: randomUUID() })).toThrow()
  }
  expect(
    api.db.prepare('select count(*) n,sum(amount) total from scores').get(),
  ).toEqual({ n, total: 0 })
  expect(api.db.prepare('select count(*) n from settlements').get()).toEqual({
    n: 1,
  })
  const leader = view().view!.dealer
  act(0, { type: 'next' })
  start()
  expect(view().view!.turn).toBe(leader)
  api.db.close()
})
it('原子写入、托管版本、暂停时钟与控制权限', () => {
  const { api, view, act, snapshot, code, start } = setup(4)
  act(0, { type: 'transfer', target: 1 })
  expect(() => act(0, { type: 'remove', target: 2 })).toThrow()
  act(1, { type: 'transfer', target: 0 })
  start()
  const s = view().view!.turn
  act(s, { type: 'auto' })
  const old = snapshot().rev
  act(s, { type: 'auto' })
  expect(api.tick(code, old)).toBe(false)
  act(0, { type: 'pause' })
  expect(api.tick(code, snapshot().rev)).toBe(false)
  expect(view().hold).toBeGreaterThan(0)
  act(0, { type: 'pause' })
  const before = snapshot()
  api.db.exec(
    "create trigger bad before insert on events begin select raise(abort,'模拟写失败');end",
  )
  expect(() => act(s, { type: 'bid', value: 160 })).toThrow('模拟写失败')
  expect(snapshot()).toEqual(before)
  expect(api.db.prepare('select count(*) n from events').get()).toEqual({
    n: 4,
  })
  api.db.close()
})

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
it('重启保留倒计时与所有出牌，末次确认不会重复结算', () => {
  const dir = mkdtempSync(tmpdir() + '/cx-reload-')
  let t = tables(dir + '/games.db')
  try {
    const room = t.enter('a', '东')
    for (const name of ['b', 'c', 'd']) t.enter(name, name, room)
    const read = () => t.active.get(room)!
    const issue = (name: string, action: Packet['action']) => {
      const p: Packet = {
        op: randomUUID(),
        rev: read().rev,
        round: read().round,
        room,
        protocol: 1,
        action,
      }
      t.execute(name, p)
      return p
    }
    for (const name of 'abcd') issue(name, { type: 'ready' })
    issue('a', { type: 'begin' })
    const initial = read()
    t.db.close()
    t = tables(dir + '/games.db')
    expect(read().deadline).toBe(initial.deadline)
    expect(read().game).toEqual(initial.game)
    let last: Packet | undefined,
      id = ''
    for (let step = 0; step < 120 && !read().finished; step++) {
      const turn = t.project(room, 'a', () => false)!.view!.turn
      id = 'abcd'[turn]
      const a = decide(t.project(room, id, () => false)!.view!)
      if (a.type === 'ready') throw Error()
      last = issue(id, 'cards' in a ? { type: a.type, cards: [...a.cards] } : a)
    }
    expect(read().finished).toBe(true)
    t.db.close()
    t = tables(dir + '/games.db')
    expect(t.execute(id, last!)).toEqual(read().rev)
    expect(t.db.prepare('select count(*) n from scores').get()).toEqual({
      n: 4,
    })
  } finally {
    t.db.close()
    rmSync(dir, { recursive: true })
  }
})
