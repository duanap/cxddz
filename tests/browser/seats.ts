import WebSocket from 'ws'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { setTimeout as sleep } from 'node:timers/promises'
import { decide } from '../../packages/ai/index.ts'
import type { tables } from '../../apps/server/table.ts'
type Snapshot = NonNullable<ReturnType<ReturnType<typeof tables>['project']>>
async function until(test: () => boolean) {
  for (let i = 0; i < 500; i++) {
    if (test()) return
    await sleep(10)
  }
  throw Error('座位同步超时')
}
export async function seats(
  origin: string,
  n: 4 | 5,
  onStart?: () => Promise<void>,
) {
  const peers: WebSocket[] = [],
    cookies: string[] = [],
    states: Snapshot[] = [],
    ack = new Map<string, number>()
  let code: string | undefined
  try {
    for (let i = 0; i < n; i++) {
      const r = await fetch(origin + '/enter', {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: '客户端' + i, n, base: 3, code }),
      })
      assert(r.ok)
      code = (await r.json()).room
      const cookie = r.headers.getSetCookie()[0].split(';')[0]
      cookies.push(cookie)
      const w = new WebSocket(origin.replace('http', 'ws') + '/table/' + code, {
        headers: { cookie, origin },
      })
      peers.push(w)
      w.on('message', (msg) => {
        const { state, ack: key, error } = JSON.parse(msg.toString())
        if (error) throw Error(error)
        if (state) {
          assert.equal(state.self, i)
          assert(
            !/samples|bottom(?!Points)|intent|seed|config|members|moves/.test(
              msg.toString(),
            ),
          )
          if (msg.toString().includes('bottomPoints'))
            assert(Number.isInteger(state.result?.bottomPoints))
          states[i] = state
        }
        if (key) ack.set(key, (ack.get(key) ?? 0) + 1)
      })
      await once(w, 'open')
    }
    await until(
      () =>
        states.filter((s) => s?.players.every((p) => p?.online)).length === n,
    )
    async function perform(i: number, action: unknown) {
      const { round, rev } = states[i],
        op = randomUUID()
      const data = JSON.stringify({
        protocol: 1,
        room: code,
        round,
        rev,
        op,
        action,
      })
      peers[i].send(data)
      peers[i].send(data)
      await until(
        () => ack.get(op) === 2 && states.every((x) => x.rev === rev + 1),
      )
    }
    for (let i = 0; i < n; i++) await perform(i, { type: 'ready' })
    await perform(0, { type: 'begin' })
    await onStart?.()
    assert.equal(
      new Set(states.flatMap((x) => x.view!.hand)).size,
      n === 4 ? 48 : 50,
    )
    for (let k = 0; !states[0].result; k++) {
      assert(k < 110)
      const turn = states[0].view!.turn
      await perform(turn, decide(states[turn].view!, true))
    }
    let sum = 0
    for (const cookie of cookies) {
      const history = await (
        await fetch(origin + '/records', { headers: { cookie } })
      ).json()
      assert.equal(history.length, 1)
      sum += history[0].mine
    }
    assert.equal(sum, 0)
    console.log(n, '个独立会话，所有指令重复发送，单次结算通过')
  } finally {
    peers.forEach((p) => p.close())
  }
}
