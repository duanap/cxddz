import Fastify from 'fastify'
import assets from '@fastify/static'
import { WebSocketServer, WebSocket } from 'ws'
import { randomBytes, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { z } from 'zod'
import { tables } from './table.ts'
import { command } from '../../packages/protocol/index.ts'

mkdirSync('runtime', { recursive: true })
const server = Fastify({
  logger: true,
  disableRequestLogging: true,
  bodyLimit: 2048,
})
const store = tables(
  process.env.DB ?? 'runtime/cxddz.sqlite',
  Number(process.env.TURN_MS ?? 30000),
  Number(process.env.BOT_MS ?? 650),
)
const { db } = store
const ws = new WebSocketServer({ noServer: true, maxPayload: 4096 })
let draining = false
process.on('SIGUSR2', () => {
  draining = true
})
server.get('/health', (_, reply) => {
  const ready = !draining && db.open && !!db.prepare('select 1').get()
  return reply
    .code(ready ? 200 : 503)
    .send({
      ready,
      draining,
      active: [...store.active.values()].filter((r) => r.game && !r.finished)
        .length,
    })
})
const links = new Map<WebSocket, { code: string; id: string }>()
const timers = new Map<string, NodeJS.Timeout>()
function send(w: WebSocket, data: unknown) {
  if (w.readyState === WebSocket.OPEN) w.send(JSON.stringify(data))
}
function publish(code: string) {
  for (const [w, c] of links)
    if (c.code === code) {
      const state = store.project(code, c.id, (id) =>
        [...links.values()].some((x) => x.id === id && x.code === code),
      )
      if (!state) w.close(4004, '离席')
      else send(w, { state })
    }
}
function schedule(code: string) {
  clearTimeout(timers.get(code))
  timers.delete(code)
  const r = store.active.get(code)
  if (!r) return
  const ms = store.delay(r)
  if (ms === null) return
  timers.set(
    code,
    setTimeout(() => {
      try {
        if (store.tick(code, r.rev)) publish(code)
        schedule(code)
      } catch {
        server.log.error('自动操作未提交')
      }
    }, ms),
  )
}
for (const code of store.active.keys()) schedule(code)
const same = (origin?: string, host?: string) =>
  !!host && (origin === 'http://' + host || origin === 'https://' + host)
function identity(cookie = '') {
  const token = cookie.match(/(?:^|; *)cx=([a-f0-9]{64})(?:;|$)/)?.[1]
  return token
    ? (db
        .prepare(
          'select id,name from sessions join players on player=id where token=?',
        )
        .get(token) as { id: string; name: string } | undefined)
    : undefined
}
server.addHook('onRequest', async (q, r) => {
  r.header('cache-control', 'no-store')
  if (q.method === 'POST' && !same(q.headers.origin, q.headers.host))
    return r.code(403).send({ error: '请求来源不符' })
})
server.post('/enter', (q, r) => {
  const parsed = z
    .object({
      name: z.string().trim().min(1).max(12),
      code: z
        .string()
        .regex(/^\d{6}$/)
        .optional(),
      n: z.union([z.literal(4), z.literal(5)]),
      base: z.number().int().min(1).max(100),
    })
    .safeParse(q.body)
  if (!parsed.success)
    return r.code(400).send({ error: '检查昵称、六位房号和底分' })
  if (draining && !parsed.data.code)
    return r.code(503).send({ error: '正在排空，暂不建房' })
  let player = identity(q.headers.cookie)
  const { name, code, n, base } = parsed.data
  if (!player) {
    const token = randomBytes(32).toString('hex')
    player = { id: randomUUID(), name }
    db.prepare('insert into players values(?,?)').run(player.id, name)
    db.prepare('insert into sessions values(?,?)').run(token, player.id)
    r.header(
      'set-cookie',
      'cx=' +
        token +
        '; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000' +
        (q.headers.origin?.startsWith('https:') ? '; Secure' : ''),
    )
  }
  try {
    const room = store.enter(player.id, name, code, n, base)
    publish(room)
    return { room }
  } catch (e) {
    return r.code(409).send({
      error: e instanceof Error && !('code' in e) ? e.message : '入座失败',
    })
  }
})
server.get('/records', (q) => {
  const id = identity(q.headers.cookie)?.id
  return id
    ? (
        db
          .prepare(
            'select review,amount,seat from scores join settlements using(code,round) where player=? order by scores.rowid desc limit 30',
          )
          .all(id) as { review: string; amount: number; seat: number }[]
      ).map((x) => ({ ...JSON.parse(x.review), mine: x.amount, seat: x.seat }))
    : []
})
server.server.on('upgrade', (q, s, h) => {
  const id = identity(q.headers.cookie)?.id,
    code = q.url?.match(/^\/table\/(\d{6})$/)?.[1]
  if (
    !same(q.headers.origin, q.headers.host) ||
    !id ||
    !code ||
    !store.active.get(code)?.members.some((m) => m?.id === id)
  )
    return s.destroy()
  ws.handleUpgrade(q, s, h, (w) => {
    w.on('error', () => w.terminate())
    for (const [old, c] of links)
      if (c.code === code && c.id === id) {
        links.delete(old)
        old.close(4001, '已接管')
      }
    links.set(w, { code, id })
    publish(code)
    w.on('close', () => {
      if (links.delete(w)) publish(code)
    })
    w.on('message', (buf) => {
      if (!links.has(w)) return
      try {
        const raw = JSON.parse(buf.toString())
        if (raw?.protocol !== 1) throw Error('协议版本已变更，请刷新页面')
        const p = command.parse(raw)
        if (draining && p.action.type === 'begin')
          throw Error('正在排空，不能开始下一局')
        if (p.room !== code) throw Error('房号不符')
        const before = store.active.get(code)?.rev
        const rev = store.execute(id, p)
        send(w, { ack: p.op, rev })
        if (before !== store.active.get(code)?.rev) {
          publish(code)
          schedule(code)
        }
      } catch (e) {
        send(w, {
          error:
            e instanceof z.ZodError
              ? '操作格式有误'
              : e instanceof Error && !('code' in e)
                ? e.message
                : '提交失败',
        })
      }
    })
  })
})
await server.register(assets, {
  root: resolve('apps/web/dist'),
  cacheControl: false,
})
server.addHook('onSend', async (q, r, data) => {
  r.header(
    'cache-control',
    r.statusCode === 200 && /^\/assets\/[\w-]+-[\w-]{8}\.(js|css)$/.test(q.url)
      ? 'public, max-age=31536000, immutable'
      : 'no-store',
  )
  return data
})
ws.on('headers', (headers) => headers.push('Cache-Control: no-store'))
await server.listen({
  host: '127.0.0.1',
  port: Number(process.env.PORT ?? 3811),
})
