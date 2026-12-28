import { openSync, closeSync, writeSync } from 'node:fs'
import { deepStrictEqual, strictEqual } from 'node:assert'
import { Game, type Intent } from '../game/index.ts'
import { decide } from '../ai/index.ts'
import { replay } from './index.ts'
const target = Number(process.argv[2] ?? 5000)
const offset = Number(process.argv[4] ?? 0)
if (!Number.isSafeInteger(offset) || offset < 0) throw Error('种子偏移无效')
if (!Number.isSafeInteger(target) || target < 1) throw Error('局数必须为正整数')
const fd = openSync(process.argv[3] ?? 'cxddz.jsonl', 'wx', 0o600)
for (const n of [4, 5] as const) {
  const latency: number[] = [],
    net: number[] = Array(n).fill(0)
  let victories = 0,
    played = 0
  for (let i = 0; i < n * Math.ceil(target / n); i++) {
    const standard = i % n,
      seed = 10001 + offset + Math.floor(i / n)
    const g = new Game({ n, seed })
    let intent: Intent | undefined
    try {
      while (!g.result) {
        const seat = g.seat()
        if (seat.version > 100) throw Error('未能结束')
        const start = performance.now()
        intent = decide(seat, seat.id === standard)
        if (seat.id === standard) latency.push(performance.now() - start)
        g.act({ seat: seat.id, version: seat.version, intent })
      }
      const record = g.save(),
        rebuilt = replay(record)
      deepStrictEqual(rebuilt.events, g.events)
      deepStrictEqual(rebuilt.result, g.result)
      strictEqual(
        g.result.changes.reduce((x, y) => x + y),
        0,
      )
      net[standard] += g.result.changes[standard]
      victories += Number(g.result.changes[standard] > 0)
      played++
      writeSync(fd, JSON.stringify({ standard, record }) + '\n')
    } catch (e) {
      writeSync(
        fd,
        JSON.stringify({ standard, failed: g.save(), intent }) + '\n',
      )
      throw e
    }
  }
  latency.sort((a, b) => a - b)
  console.log({
    n,
    played,
    victories,
    net,
    samples: latency.length,
    p95: latency[Math.ceil(latency.length * 0.95) - 1],
    max: latency.at(-1),
  })
}
closeSync(fd)
