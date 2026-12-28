import { it, expect } from 'vitest'
import {
  adjudicate,
  lead,
  follow,
  settle,
  outcome,
  collect,
  auction,
  bid,
  declare,
  choose,
  bury,
} from '../../packages/rules/index.ts'
import { deal, seeded, points } from '../../packages/cards/index.ts'

it('罚小达标只结算，不再要求出牌', () => {
  const s = {
    bid: 160,
    captured: 150,
    adjustments: 0,
    unbeaten: false,
    challenging: false,
  }
  const hand = [0, 1, 4, 8, 9],
    others = [[6, 7], [2, 3], []]
  const end = adjudicate(s, 'H', hand, others, hand, false)
  expect(end).toMatchObject({ ended: true, play: [], result: '普通胜利' })
  expect(end.score.captured + end.score.adjustments).toBe(170)
  const forced = adjudicate(
    { ...s, captured: 0 },
    'H',
    hand,
    others,
    hand,
    true,
  )
  expect(forced.play).toEqual([0, 1])
  expect(forced.score.adjustments).toBe(-20)
  expect(outcome(forced.score, true)).toBe('光头')
})
it('从首叫到埋牌，拒绝伪造实体和跨座位操作', () => {
  const random = seeded(104)
  const d = deal(5, random),
    a = auction(5, random)
  const state = bid(a, a.turn, 160)
  const open = declare(state, a.turn, 'D', d.hands[a.turn], d.bottom)
  expect(() => choose(open, (a.turn + 1) % 5, true)).toThrow()
  const holding = choose(open, a.turn, true)
  expect(() => bury(holding, a.turn, [d.bottom[0], d.bottom[0]])).toThrow()
  const result = bury(holding, a.turn, holding.hand.slice(-2))
  expect(result.bottom).toEqual(d.bottom)
  expect(
    points(result.hand) +
      points(result.bottom) +
      points(d.hands.filter((_, i) => i !== a.turn).flat()),
  ).toBe(160)
})
it('三对毙牌须有对应姊妹对，散对只能垫牌', () => {
  const l = lead([2, 3, 4, 5, 8, 9], 'H')
  const p = [12, 13, 16, 17, 20, 21]
  expect(follow(l, p, p)).toBeNull()
})
it('吃够后主动挑战，中途输墩立即按失败结算', () => {
  const s = {
    bid: 80,
    captured: 70,
    adjustments: 0,
    unbeaten: true,
    challenging: false,
  }
  const enough = collect(s, [[0], [2], [4], [8]], true)
  expect(outcome(enough, false)).toBe('可挑战')
  const failed = collect(
    { ...enough, challenging: true },
    [[6], [10], [12], [14]],
    false,
  )
  expect(outcome(failed, false)).toBe('挑战失败')
  expect(settle('挑战失败', 4, 0, 1, false).changes).toEqual([-12, 4, 4, 4])
})
it('首叫与加叫的全部档位', () => {
  for (const n of [4, 5] as const) {
    const start = auction(n, () => 0)
    for (let i = n === 4 ? 80 : 60; i <= 160; i += 10) {
      expect(bid(start, 0, i).high).toBe(i)
      expect(() => bid(start, 0, i + 5)).toThrow()
    }
  }
})
