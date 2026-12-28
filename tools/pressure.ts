import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import WebSocket from 'ws'
import { decide } from '../packages/ai/index.ts'
import type { tables } from '../apps/server/table.ts'
import DB from 'better-sqlite3'
type State = NonNullable<ReturnType<ReturnType<typeof tables>['project']>>
const url = 'http://127.0.0.1:45115'
for (const rooms of [10, 30, 50]) {
  const work = mkdtempSync(tmpdir() + '/cx-bench-'),
    file = work + '/test.sqlite'
  const service = fork('apps/server/main.ts', {
    silent: true,
    execArgv: ['--import', './tools/probe.ts'],
    env: { ...process.env, DB: file, PORT: '45115', BOT_MS: '130' },
  })
  service.stderr!.pipe(process.stderr)
  const latency: number[] = []
  let bytes = 0,
    frames = 0
  const clients: WebSocket[] = []
  async function run(n: 4 | 5) {
    const res = await fetch(url + '/enter', {
      method: 'POST',
      headers: { origin: url, 'content-type': 'application/json' },
      body: JSON.stringify({ name: '压测', base: 1, n }),
    })
    const { room } = await res.json()
    const socket = new WebSocket('ws://127.0.0.1:45115/table/' + room, {
      origin: url,
      headers: { cookie: res.headers.getSetCookie()[0].split(';')[0] },
    })
    clients.push(socket)
    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('房间未结束')), 90000)
      const sent = new Map<string, number>()
      const actions = ['fill', 'ready', 'begin']
      socket.on('error', reject)
      socket.on('message', (buf) => {
        const text = buf.toString()
        frames++
        bytes += Buffer.byteLength(text)
        const { state, ack, error } = JSON.parse(text) as {
          state?: State
          ack?: string
          error?: string
        }
        if (error) return reject(Error(error))
        if (ack) {
          latency.push(performance.now() - sent.get(ack)!)
          sent.delete(ack)
        }
        if (!state) return
        if (state.result) {
          assert.equal(
            state.result.changes.reduce((a, b) => a + b, 0),
            0,
          )
          clearTimeout(timeout)
          resolve()
          return
        }
        const action = state.view
          ? state.view.turn === 0
            ? decide(state.view, true)
            : null
          : { type: actions.shift() }
        if (!action) return
        const op = randomUUID(),
          data = JSON.stringify({
            protocol: 1,
            op,
            room,
            rev: state.rev,
            round: state.round,
            action,
          })
        sent.set(op, performance.now())
        bytes += Buffer.byteLength(data)
        socket.send(data)
      })
    })
  }
  try {
    await once(service.stdout!, 'data')
    await Promise.all(
      Array.from({ length: rooms }, (_, j) => run(j % 2 ? 4 : 5)),
    )
    const sample = once(service, 'message')
    service.send('metrics')
    const [metrics] = await sample
    const db = new DB(file, { readonly: true })
    assert.equal(
      (
        db.prepare('select count(*) as n from settlements').get() as {
          n: number
        }
      ).n,
      rooms,
    )
    assert.equal(
      (db.prepare('select count(*) as n from scores').get() as { n: number }).n,
      rooms * 4.5,
    )
    db.close()
    latency.sort((a, b) => a - b)
    const pct = (q: number) => latency[Math.ceil(latency.length * q) - 1]
    console.log(
      JSON.stringify({
        rooms,
        frames,
        bytes,
        actions: latency.length,
        ack50: pct(0.5),
        ack95: pct(0.95),
        ack99: pct(0.99),
        ...metrics,
      }),
    )
    assert(metrics.loopSamples > 0 && metrics.loop95 <= 50)
  } finally {
    clients.forEach((c) => c.terminate())
    service.kill()
    await once(service, 'exit')
    rmSync(work, { recursive: true })
  }
}
