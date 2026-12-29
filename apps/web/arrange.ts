import { group, power, type Trump } from '../../packages/cards/index.ts'
const order = ['D', 'C', 'S', 'H', '主']
export function arrange(ids: readonly number[], trump: Trump) {
  return [...ids].sort(
    (a, b) =>
      order.indexOf(group(a, trump)) - order.indexOf(group(b, trump)) ||
      power(a, trump) - power(b, trump) ||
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
