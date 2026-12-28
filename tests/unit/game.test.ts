import { it, expect } from 'vitest'
import { Game, type View } from '../../packages/game/index.ts'
import { decide } from '../../packages/ai/index.ts'
import { replay } from '../../packages/replay/index.ts'
import { follow, lead } from '../../packages/rules/index.ts'

function step(g: Game, standard = false) {
  const v = g.seat()
  const command = {
    seat: v.id,
    version: v.version,
    intent: decide(v, standard),
  }
  g.act(command)
  return command
}
for (const n of [4, 5] as const)
  for (const standard of [false, true]) {
    it(n + ' 人全桌自动完成、按事件回放并续局 ' + standard, () => {
      const g = new Game({ n, seed: 234 })
      let command
      while (!g.result) {
        expect(g.seat().version).toBeLessThan(100)
        command = step(g, standard)
      }
      const saved = g.save(),
        r = replay(JSON.parse(JSON.stringify(saved)))
      expect(r.events).toEqual(g.events)
      expect(r.result).toEqual(g.result)
      expect(g.result.changes.reduce((a, b) => a + b)).toBe(0)
      expect(() => g.act(command!)).toThrow()
      const next = g.next(42)
      for (let i = 0; i < n; i++) step(next)
      expect(next.seat().turn).toBe(g.seat().dealer)
    })
  }
it('拒绝越权、重复、空出牌和篡改版本，不污染原状态', () => {
  const g = new Game({ n: 4, seed: 0 })
  expect(() =>
    g.act({ seat: 1, version: 0, intent: { type: 'ready' } }),
  ).toThrow()
  const first = step(g)
  expect(() => g.act(first)).toThrow()
  while (g.seat().phase !== 'play') step(g)
  const before = g.save(),
    v = g.seat()
  expect(() =>
    g.act({
      seat: v.turn,
      version: v.version,
      intent: { type: 'play', cards: [] },
    }),
  ).toThrow()
  expect(g.save()).toEqual(before)
  expect(() => replay({ ...before, rules: 'other' })).toThrow()
})
it('座位投影隔离种子、邻座、扣底与私有动作', () => {
  const g = new Game({ n: 5, seed: 17 })
  expect(g.seat().hand).toEqual([])
  while (g.seat().phase !== 'bury') step(g)
  const v = g.seat(),
    other = g.seat((v.id + 1) % 5)
  expect(v.hand).toHaveLength(12)
  expect(other.hand).toHaveLength(10)
  expect(other.hand.some((c) => v.hand.includes(c))).toBe(false)
  expect(Object.keys(v).sort()).toEqual(
    [
      'id',
      'n',
      'turn',
      'phase',
      'version',
      'hand',
      'trump',
      'dealer',
      'price',
      'score',
      'trick',
      'seen',
    ].sort(),
  )
  v.hand.length = 0
  expect(g.seat().hand).toHaveLength(12)
})
it('两档策略均能跟出四级降三级的合法组合', () => {
  const v: View = {
    ...new Game({ n: 4, seed: 1 }).seat(),
    phase: 'play',
    trump: 'S',
    hand: [8, 9, 10, 11, 22, 23, 48, 49, 12, 13],
    trick: [{ seat: 3, cards: [0, 1, 2, 3, 4, 5, 6, 7] }],
  }
  for (const mode of [false, true]) {
    const a = decide(v, mode)
    if (a.type !== 'play') throw Error('未出牌')
    expect(() =>
      follow(lead(v.trick[0].cards, 'S'), v.hand, a.cards),
    ).not.toThrow()
  }
})

it('同一个可挑战局面可放弃或继续，决定写入回放', () => {
  const g = new Game({ n: 4, seed: 10001 })
  while (!g.result && g.seat().phase !== 'challenge') step(g, g.seat().id === 3)
  expect(g.seat().phase).toBe('challenge')
  const v = g.seat(),
    other = replay(g.save())
  other.act({
    seat: v.turn,
    version: v.version,
    intent: { type: 'challenge', yes: false },
  })
  expect(other.result?.reason).toBe('普通胜利')
  g.act({
    seat: v.turn,
    version: v.version,
    intent: { type: 'challenge', yes: true },
  })
  while (!g.result) step(g, g.seat().id === 3)
  expect(['拉闸', '挑战失败']).toContain(g.result.reason)
  expect(replay(g.save()).result).toEqual(g.result)
})
it('首墩强制罚小按实际出牌扣除，未出的牌仍可用', () => {
  const g = new Game({ n: 4, seed: 91 })
  while (g.seat().phase !== 'play') step(g)
  const v = g.seat()
  const lanes = v.hand.filter((c) => c < 48 && c % 12 < 10 && c >= 12)
  const pair = lanes.flatMap((x) =>
    lanes
      .filter(
        (y) =>
          Math.floor(y / 12) === Math.floor(x / 12) &&
          Math.floor(y / 2) > Math.floor(x / 2),
      )
      .map((y) => [x, y]),
  )[0]
  g.act({
    seat: v.id,
    version: v.version,
    intent: { type: 'play', cards: pair },
  })
  expect(g.seat().score.adjustments).toBe(-20)
  expect(g.seat().trick[0].cards).toHaveLength(1)
  expect(g.seat(v.id).hand).toHaveLength(11)
})
