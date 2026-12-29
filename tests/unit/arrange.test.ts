import { it, expect } from 'vitest'
import { deck, group, power } from '../../packages/cards/index.ts'
import { arrange, place } from '../../apps/web/arrange.ts'
for (const t of [null, 'S', 'D', 'H', 'C'] as const)
  it('按花色升序并把主牌放在右端 ' + t, () => {
    const hand = arrange(deck, t)
    expect([...hand].sort((a, b) => a - b)).toEqual(deck)
    const key = (id: number) =>
      'DCSH主'.indexOf(group(id, t)) * 10 + power(id, t)
    expect(hand.map(key)).toEqual(hand.map(key).sort((a, b) => a - b))
  })
it('本家在下，下一家在右', () => {
  expect(place(0, 3, 4)).toBe('east')
  expect(place(2, 2, 5)).toBe('me')
  expect(place(0, 2, 5)).toBe('nw')
})
