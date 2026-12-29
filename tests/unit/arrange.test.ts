import { it, expect } from 'vitest'
import { deck, group, power } from '../../packages/cards/index.ts'
import { arrange, place } from '../../apps/web/arrange.ts'
for (const t of [null, 'S', 'D', 'H', 'C'] as const)
  it('黑红梅方分组，组内降序，主牌靠右 ' + t, () => {
    const hand = arrange(deck, t)
    expect([...hand].sort((a, b) => a - b)).toEqual(deck)
    const groups = hand.map((id) => group(id, t))
    expect([...new Set(groups)]).toEqual(
      ['S', 'H', 'C', 'D', '主'].filter((x) => x !== t),
    )
    for (const [i, id] of hand.entries()) {
      if (!i) continue
      if (groups[i] === groups[i - 1])
        expect(power(id, t)).toBeLessThanOrEqual(power(hand[i - 1], t))
      else
        expect('SHCD主'.indexOf(groups[i])).toBeGreaterThan(
          'SHCD主'.indexOf(groups[i - 1]),
        )
    }
    expect(hand.slice(groups.indexOf('主'), groups.indexOf('主') + 4)).toEqual([
      50, 51, 48, 49,
    ])
  })
it('本家在下，下一家在右', () => {
  expect(place(0, 3, 4)).toBe('east')
  expect(place(2, 2, 5)).toBe('me')
  expect(place(0, 2, 5)).toBe('nw')
})
