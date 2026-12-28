// 每个牌面占两个连续编号。实体编号参与持牌校验，牌面参与比较。
export type Card = number
export type Trump = 'S' | 'H' | 'C' | 'D' | null
export type Hand = readonly Card[]
export const deck: Hand = Object.freeze(Array.from({ length: 52 }, (_, i) => i))
export function ensure(ok: unknown, why: string): asserts ok {
  if (!ok) throw new Error(why)
}
export function validate(cards: Hand, pool: Hand = deck) {
  ensure(
    new Set(cards).size === cards.length &&
      cards.every((id) => pool.includes(id)),
    '重复或不持有的牌',
  )
}
export const face = (id: Card) => Math.floor(id / 2)
export const rank = (id: Card) => face(id) % 6
export const suit = (id: Card) => 'SHCD'[Math.floor(id / 12)]
export function group(id: Card, t: Trump) {
  return id >= 48 || rank(id) === 5 || suit(id) === t ? '主' : suit(id)
}
export function power(id: Card, t: Trump) {
  if (id >= 48) return id >= 50 ? 8 : 7
  return rank(id) === 5 && suit(id) === t ? 6 : rank(id)
}
export const points = (cards: Hand) =>
  cards.reduce(
    (sum, id) => sum + (id < 48 && [0, 3].includes(rank(id)) ? 10 : 0),
    0,
  )

// 仅供离线复现。正式服务端应注入独立的随机源。
export function seeded(seed: number) {
  let x = seed >>> 0
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0
    return x / 4294967296
  }
}
export function draw(random: () => number, n: number) {
  const x = random()
  ensure(x >= 0 && x < 1, '随机源越界')
  return Math.floor(x * n)
}
export function deal(n: 4 | 5, random: () => number) {
  ensure(n === 4 || n === 5, '人数错误')
  const pile = [...deck]
  for (let i = 51; i > 0; i--) {
    const j = draw(random, i + 1)
    ;[pile[i], pile[j]] = [pile[j], pile[i]]
  }
  const k = n === 4 ? 12 : 10
  return {
    hands: Array.from({ length: n }, (_, i) => pile.slice(i * k, i * k + k)),
    bottom: pile.slice(n * k),
  }
}
