import { group, power, type Trump } from '../../packages/cards/index.ts'
export const suitOrder = ['S', 'H', 'C', 'D'] as const
const order = [...suitOrder, '主']
export function arrange(ids: readonly number[], trump: Trump) {
  return [...ids].sort(
    (a, b) =>
      order.indexOf(group(a, trump)) - order.indexOf(group(b, trump)) ||
      power(b, trump) - power(a, trump) ||
      a - b,
  )
}
export function place(i: number, self: number, n: number) {
  return (
    n === 4
      ? ['me', 'east', 'north', 'west']
      : ['me', 'east', 'ne', 'nw', 'west']
  )[(i - self + n) % n]
}
