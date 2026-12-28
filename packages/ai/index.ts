import {
  group,
  power,
  points,
  deck,
  type Hand,
  type Trump,
} from '../cards/index.ts'
import { lead, suggest, follow, winner } from '../rules/index.ts'
import type { View, Intent } from '../game/index.ts'
const suits: Trump[] = ['S', 'H', 'C', 'D', null]
export function decide(v: View, standard = false): Intent {
  const { phase: type, hand: h, trump: t } = v
  const main = (s: Trump) => h.filter((c) => group(c, s) === '主')
  const paired = (c: number) => h.includes(c ^ 1)
  const cost = (c: number) =>
    power(c, t) + (group(c, t) === '主' ? 13 : 0) + (paired(c) ? 9 : 0)
  const low = h.slice().sort((a, b) => cost(a) - cost(b))
  const control = (s: Trump) =>
    main(s).reduce(
      (n, c) => n + 1 + Number(power(c, s) >= 5) + Number(paired(c)),
      0,
    )
  switch (type) {
    case 'ready':
      return { type }
    case 'bid': {
      const floor = v.n === 4 ? 80 : 60
      const target = standard
        ? floor + 10 * Math.floor((Math.max(...suits.map(control)) - 10) / 2)
        : floor
      const value = v.price ? v.price + 10 : floor
      return { type, value: value <= Math.min(160, target) ? value : null }
    }
    case 'trump':
      return {
        type,
        suit: standard
          ? suits.slice().sort((a, b) => control(b) - control(a))[0]
          : 'S',
      }
    case 'pick':
      return { type, yes: !standard || main(t).length < h.length * 0.75 }
    case 'bury':
      return {
        type,
        cards: (standard
          ? low.sort((a, b) => cost(a) + points([a]) - cost(b) - points([b]))
          : h
        ).slice(0, v.n === 4 ? 4 : 2),
      }
    case 'challenge':
      return {
        type,
        yes:
          standard && h.every((c) => group(c, t) === '主' && power(c, t) >= 5),
      }
    case 'play':
      break
    default:
      throw Error('对局已结束')
  }
  if (!v.trick.length) {
    if (!standard) return { type, cards: [h[0]] }
    // 仅根据已出牌和手牌排除更大同门牌。只对无剩余压制牌的散张尝试甩牌。
    const unknown = deck.filter((c) => !v.seen.includes(c) && !h.includes(c))
    const safe = (c: number) =>
      !unknown.some(
        (x) => group(x, t) === group(c, t) && power(x, t) > power(c, t),
      )
    const loose = h.filter((c) => !paired(c) && safe(c))
    const byLane = loose.map((c) =>
      loose.filter((x) => group(x, t) === group(c, t)),
    )
    const sweep = byLane.find((x) => x.length > 1)
    if (sweep) return { type, cards: sweep }
    const sets = h.filter((c) => !(c % 2) && paired(c)).map((c) => [c, c + 1])
    const options = [...sets, ...h.map((c) => [c])]
    const score = (p: Hand) =>
      p.length * 12 +
      power(p[0], t) +
      (safe(p[0]) ? 8 : 0) -
      points(p) * 0.6 -
      (group(p[0], t) === '主' && v.id !== v.dealer ? 8 : 0)
    return { type, cards: options.sort((a, b) => score(b) - score(a))[0] }
  }
  const l = lead(v.trick[0].cards, t)
  if (!standard) return { type, cards: suggest(l, h) }
  const played = v.trick.map((x) => x.cards)
  const prev = winner(t, played, played)
  const ally = v.dealer !== v.id && v.trick[prev].seat !== v.dealer
  const pot = points(played.flat())
  let best = -Infinity,
    cards: Hand = []
  for (const c of low) {
    const pick = suggest(l, [c, ...low.filter((x) => x !== c)])
    follow(l, h, pick)
    const plays = [...played, pick]
    const wins = winner(t, plays, plays) === played.length
    const value =
      (wins && !ally
        ? pot + points(pick) + 8
        : ally
          ? points(pick)
          : -points(pick)) -
      pick.reduce((a, x) => a + cost(x), 0) * 0.5
    if (value > best) {
      best = value
      cards = pick
    }
  }
  return { type, cards }
}
