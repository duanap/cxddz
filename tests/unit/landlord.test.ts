import { expect, it } from 'vitest'
import fc from 'fast-check'
import {
  deal,
  deck,
  points,
  seeded,
  validate,
  power,
  group,
} from '../../packages/cards/index.ts'
import {
  auction,
  bid,
  declare,
  choose,
  bury,
  view,
  lead,
  follow,
  penalty,
  winner,
  collect,
  outcome,
  settle,
} from '../../packages/rules/index.ts'
const pair = (id: number) => [id, id + 1]
const pp = (...ids: number[]) => ids.flatMap(pair)
// 每门从 10 至 2，S 0、H 12、C 24、D 36，小王 48、大王 50
for (const n of [4, 5] as const) {
  it(n + '人牌组与底牌守恒', () =>
    fc.assert(
      fc.property(fc.integer(), (k) => {
        const d = deal(n, seeded(k))
        expect(d).toEqual(deal(n, seeded(k)))
        const all = [...d.hands.flat(), ...d.bottom]
        expect(all.sort((a, b) => a - b)).toEqual(deck)
        expect(points(all)).toBe(160)
        expect(d.hands.every((h) => h.length === (n === 4 ? 12 : 10))).toBe(
          true,
        )
      }),
      { seed: 52, numRuns: 250 },
    ),
  )
  it(n + '人全不叫、直接封顶、扣底私有视图', () => {
    let s = auction(n, () => 0.5)
    expect(s.start).toBe(2)
    for (let i = 0; i < n; i++) s = bid(s, s.turn, null)
    expect(s).toMatchObject({ done: true, leader: 2, high: n === 4 ? 80 : 60 })
    expect(() => bid(s, 2, 160)).toThrow()
    const next = auction(n, () => 0, 2)
    expect(bid(next, 2, 160).done).toBe(true)
    const d = deal(n, seeded(1))
    const state = declare(s, 2, null, d.hands[2], d.bottom)
    expect(view(choose(state, 2, false), 2).bottom).toBeUndefined()
    const open = choose(state, 2, true)
    expect(view(open, 1).hand).toBeUndefined()
    expect(view(open, 1).bottom).toBeUndefined()
    expect(view(open, 2).bottom).toEqual(d.bottom)
    expect(() => bury(open, 2, [])).toThrow()
    const ready = bury(open, 2, open.hand.slice(0, d.bottom.length))
    expect(ready.hand.length).toBe(d.hands[2].length)
    expect(() => choose(ready, 2, true)).toThrow()
  })
  for (const buried of [true, false])
    for (const [result, m] of [
      ['普通胜利', 1],
      ['普通失败', -1],
      ['小关不过', -2],
      ['光头', -4],
      ['拉闸', 4],
      ['挑战失败', -2],
    ] as const) {
      it([n, buried, result].join(' '), () => {
        const r = settle(result, n, 1, 3, buried, [0, 1])
        expect(r.changes[1]).toBe(m * 3 * (n - 1) * (buried ? 1 : 2))
        expect(r.changes.reduce((a, b) => a + b)).toBe(0)
        expect(r.bottomPoints).toBe(result === '拉闸' ? 20 : 0)
      })
    }
}
it('叫分资格和轮转', () => {
  let a = auction(4, () => 0)
  for (const v of [70, 85, 170]) expect(() => bid(a, 0, v)).toThrow()
  expect(() => bid(a, 1, 80)).toThrow()
  a = bid(bid(bid(bid(a, 0, 80), 1, null), 2, 120), 3, null)
  expect(a.turn).toBe(0)
  expect(bid(a, 0, 130).turn).toBe(2)
  expect(bid(a, 0, null)).toMatchObject({ done: true, leader: 2 })
})
it('实体牌与主副等级', () => {
  expect(() => validate([2, 2])).toThrow()
  expect(() => validate([52])).toThrow()
  expect(
    [50, 48, 22, 10, 20, 18, 16, 14, 12].map((x) => power(x, 'H')),
  ).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0])
  expect(group(20, null)).toBe('H')
  expect(power(10, null)).toBe(power(22, null))
  expect(lead(pp(10, 22), null).chains).toHaveLength(0)
  expect(lead([10, 22], null).free).toHaveLength(0)
})
it.each([
  [48, 50],
  [22, 34],
  [20, 34],
  [18, 20],
  [16, 18],
  [14, 16],
  [12, 14],
])('二级对子 %i %i', (a, b) => {
  expect(lead(pp(a, b), 'H').chains[0].keys.length).toBe(2)
})
it('三级和免罚例外', () => {
  for (const ids of [
    [18, 20, 34],
    [20, 22, 34],
    [16, 18, 20],
  ])
    expect(lead(pp(...ids), 'H').chains[0].keys.length).toBe(3)
  const l = lead(pp(18, 20, 22), 'H')
  expect(l.exempt).toBe(true)
  expect(penalty(l, [pp(50)], true, 20, 80).delta).toBe(0)
  expect(() => lead([...pp(0, 2), 6], 'H')).toThrow()
  expect(() => lead([0, 24], 'H')).toThrow()
})
it('缺一补王、缺门可垫、散主不能毙', () => {
  const l = lead(pp(4), 'H')
  expect(follow(l, [6, 50, 51], [6, 50])).toBeNull()
  expect(follow(l, [12, 14], [12, 14])).toBeNull()
  expect(follow(l, [12, 13, 24, 25], [24, 25])).toBeNull()
  expect(() => follow(l, [6, 7, 0], [6, 0])).toThrow()
  expect(() => follow(l, [0, 2, 50], [0, 50])).toThrow()
})
it('长拆短及低级优先', () => {
  const l = lead(pp(0, 2), 'H')
  expect(follow(l, pp(4, 6, 8), pp(6, 8))).toBeTruthy()
  const main = lead(pp(12, 14, 16), 'H')
  expect(follow(main, pp(18, 20, 48, 50), pp(18, 48, 50))).toBeNull()
  expect(() => follow(main, pp(18, 20, 48, 22), pp(18, 48, 22))).toThrow()
  expect(follow(main, pp(18, 20, 48, 22), pp(18, 20, 48))).toBeNull()
})
it('按领出要求拆分和盖毙', () => {
  for (const [picks, win] of [
    [[pp(8, 4), pp(48, 18), pp(50, 12)], 2],
    [[pp(8, 4), pp(14, 16)], 1],
    [[pp(2, 4, 8), pp(12, 14, 16)], 1],
    [[pp(2, 4, 8), pp(12, 14, 50), pp(16, 18, 48)], 2],
    [
      [
        [8, 9, 6],
        [16, 17, 50],
        [18, 19, 12],
      ],
      2,
    ],
    [[[10], [22], [34]], 0],
  ] as const)
    expect(winner(picks[0][0] === 10 ? null : 'H', picks, picks)).toBe(win)
})
it('罚小一次、对子优先、可拆对检查、仅比较同门', () => {
  const l = lead([0, 1, 4], 'H')
  expect(penalty(l, [[], [], pp(6, 8)], false, 150, 160)).toEqual({
    delta: 20,
    stop: true,
    play: [0, 1],
  })
  expect(penalty(l, [pp(18, 20)], false, 0, 80).delta).toBe(0)
  expect(penalty(l, [[6]], true, 0, 80)).toMatchObject({
    delta: -20,
    play: [4],
  })
  expect(penalty(lead(pp(0, 2), 'H'), [pp(6, 8)], true, 0, 80).delta).toBe(0)
})
it('90分小关和挑战优先级', () => {
  const s = {
    bid: 90,
    captured: 0,
    adjustments: 0,
    unbeaten: false,
    challenging: false,
  }
  expect(
    [-20, 0, 40, 45, 50, 90].map((captured) =>
      outcome({ ...s, captured }, true),
    ),
  ).toEqual(['光头', '光头', '小关不过', '普通失败', '普通失败', '普通胜利'])
  const a = { ...s, unbeaten: true, captured: 90 }
  expect(outcome(a, false)).toBe('可挑战')
  expect(outcome(a, false, 'accept')).toBe('挑战中')
  expect(outcome(a, false, 'decline')).toBe('普通胜利')
  expect(outcome({ ...a, challenging: true, unbeaten: false }, false)).toBe(
    '挑战失败',
  )
  expect(outcome({ ...a, captured: 0 }, true)).toBe('拉闸')
})
it('固定四人动作序列：六墩全胜，末墩自动拉闸', () => {
  const plays = [
    pp(50, 48, 10, 22),
    ...[0, 12, 24, 36].map((x) => pp(x + 8, x + 6, x + 4, x + 2)),
    pp(0, 12, 24, 36),
  ]
  validate([...plays.flat(), ...pp(34, 46)])
  let s = {
    bid: 160,
    captured: 0,
    adjustments: 0,
    unbeaten: true,
    challenging: false,
  }
  for (const [i, row] of plays.entries()) {
    const turn = [0, 2, 4, 6].map((j) => row.slice(j, j + 2))
    const hands = turn.map((_, seat) =>
      plays.slice(i).flatMap((r) => r.slice(2 * seat, 2 * seat + 2)),
    )
    const win = winner(null, hands, turn)
    s = collect(s, turn, win === 0)
    expect(outcome(s, i === 5)).toBe(i === 5 ? '拉闸' : '继续')
  }
  expect(s.captured).toBe(160)
})
