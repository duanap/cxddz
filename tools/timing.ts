import { strict as assert } from 'node:assert'
import { decide } from '../packages/ai/index.ts'
import { Game, type View } from '../packages/game/index.ts'
import { lead, follow } from '../packages/rules/index.ts'
for (const complex of [false, true]) {
  const v: View = {
    ...new Game({ n: 4, seed: 14 }).seat(),
    phase: 'play',
    trump: 'S',
    hand: [8, 9, 10, 11, 22, 23, 48, 49, 12, 13],
    trick: [{ seat: 3, cards: complex ? [0, 1, 2, 3, 4, 5, 6, 7] : [0] }],
  }
  const rule: number[] = [],
    bot: number[] = []
  for (let i = 0; i < 1000; i++) {
    const t = performance.now()
    const action = decide(v, true)
    const t1 = performance.now()
    assert.equal(action.type, 'play')
    follow(lead(v.trick[0].cards, v.trump), v.hand, action.cards)
    rule.push(performance.now() - t1)
    bot.push(t1 - t)
  }
  const p95 = (xs: number[]) => xs.sort((a, b) => a - b)[949]
  console.log({ complex, rule: p95(rule), ai: p95(bot) })
  assert(p95(rule) <= (complex ? 50 : 10) && p95(bot) <= (complex ? 1000 : 300))
}
