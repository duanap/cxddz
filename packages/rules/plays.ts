import {
  ensure,
  group,
  power,
  rank,
  validate,
  type Hand,
  type Trump,
} from '../cards/index.ts'

// 对子用其中偶数编号表示。姊妹对只在同一门内搜索。
const pairs = (h: Hand) => h.filter((c) => c % 2 === 0 && h.includes(c + 1))
const expand = (c: number) => [c, c + 1]
const remove = (h: Hand, used: Hand) => h.filter((c) => !used.includes(c))
type Run = { keys: number[]; level: number }
function runs(p: Hand, t: Trump) {
  const list: Run[] = []
  const add = (level: number, ...keys: number[]) => {
    if (keys.every((k) => p.includes(k))) list.push({ keys, level })
  }
  for (const first of p) {
    if (first >= 48 || rank(first) >= 4) continue
    const chain = [first]
    for (let r = rank(first) + 1; r <= 4; r++) {
      chain.push(chain.at(-1)! + 2)
      add(r, ...chain)
    }
  }
  add(8, 48, 50)
  if (t) {
    const two = 'SHCD'.indexOf(t) * 12 + 10
    for (const off of p.filter((k) => k < 48 && rank(k) === 5 && k !== two)) {
      add(6, two, off)
      add(5, two - 2, off)
      add(5, two - 4, two - 2, off)
      add(6, two - 2, two, off)
    }
  }
  return list.sort(
    (a, b) =>
      b.keys.length - a.keys.length ||
      b.level - a.level ||
      a.keys[0] - b.keys[0],
  )
}
export function lead(cards: Hand, t: Trump) {
  validate(cards)
  const lane = group(cards[0], t)
  ensure(
    cards.length && cards.every((c) => group(c, t) === lane),
    '不能空出或混门',
  )
  let free = pairs(cards)
  const singles = remove(cards, free.flatMap(expand))
  const chains: Run[] = []
  while (free.length) {
    const best = runs(free, t)[0]
    if (!best) break
    chains.push(best)
    free = remove(free, best.keys)
  }
  ensure(!chains.length || !singles.length, '姊妹对不能带单牌')
  const exempt =
    lane === '主' &&
    cards.length === 6 &&
    free.length === 1 &&
    power(free[0], t) === 6 &&
    chains[0]?.level === 4
  return { cards, t, lane, chains, free, singles, exempt }
}
type Lead = ReturnType<typeof lead>
export function penalty(
  l: Lead,
  opponents: readonly Hand[],
  dealerLeads: boolean,
  score: number,
  target: number,
) {
  const clean = { delta: 0, play: l.cards, stop: false }
  if (l.exempt || l.chains.length + l.free.length + l.singles.length <= 1)
    return clean
  const { t, lane } = l
  for (const checkPair of [true, false]) {
    const offered = checkPair ? l.free : l.singles
    const weak = [...offered]
      .sort((a, b) => power(a, t) - power(b, t))
      .find((c) =>
        opponents.some((h) =>
          (checkPair ? pairs(h) : h).some(
            (x) => group(x, t) === lane && power(x, t) > power(c, t),
          ),
        ),
      )
    if (weak !== undefined) {
      const delta = dealerLeads ? -20 : 20
      return {
        delta,
        play: checkPair ? expand(weak) : [weak],
        stop: delta > 0 && score + delta >= target,
      }
    }
  }
  return clean
}
// 逐组匹配首家要求，保留所有合法拆法中可满足的最高级数。
function match(
  p: Hand,
  t: Trump,
  needs: number[],
): { sizes: number[]; levels: number[]; rest: Hand } {
  if (!needs.length) return { sizes: [], levels: [], rest: p }
  const options = runs(p, t).filter((r) => r.keys.length <= needs[0])
  const size = options[0]?.keys.length ?? 0
  if (!size) return { sizes: needs.map(() => 0), levels: [], rest: p }
  return options
    .filter((r) => r.keys.length === size)
    .map((r) => {
      const next = match(remove(p, r.keys), t, needs.slice(1))
      return {
        sizes: [size, ...next.sizes],
        levels: [r.level, ...next.levels],
        rest: next.rest,
      }
    })
    .sort((a, b) => compare(b.sizes, a.sizes) || compare(b.levels, a.levels))[0]
}
function compare(a: number[], b: number[]) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}
export function follow(l: Lead, hand: Hand, play: Hand) {
  validate(hand)
  validate(play, hand)
  ensure(play.length === l.cards.length, '跟牌张数错误')
  const same = (c: number) => group(c, l.t) === l.lane
  const held = hand.filter(same),
    used = play.filter(same)
  ensure(used.length === Math.min(held.length, play.length), '必须先跟同门')
  const needs = l.chains.map((r) => r.keys.length)
  const count = pairs(l.cards).length
  ensure(pairs(used).length >= Math.min(count, pairs(held).length), '必须跟对')
  ensure(
    !compare(
      match(pairs(held), l.t, needs).sizes,
      match(pairs(used), l.t, needs).sizes,
    ),
    '必须优先跟姊妹对',
  )
  return strength(l, play)
}
function strength(l: Lead, play: Hand) {
  const lane = group(play[0], l.t)
  if (
    (lane !== l.lane && lane !== '主') ||
    play.some((c) => group(c, l.t) !== lane)
  )
    return null
  const needs = l.chains.map((r) => r.keys.length)
  const m = match(pairs(play), l.t, needs)
  if (compare(m.sizes, needs) || m.rest.length < l.free.length) return null
  const high = Math.max(
    ...(l.free.length ? m.rest : play).map((c) => power(c, l.t)),
  )
  return [lane === '主' ? 1 : 0, ...m.levels, ...(needs.length ? [] : [high])]
}
// 数组从领出者开始按出牌顺序排列，返回相对座位。罚小先由 penalty 处理。
export function winner(
  t: Trump,
  hands: readonly Hand[],
  plays: readonly Hand[],
) {
  ensure(hands.length === plays.length && hands.length > 0, '缺少出牌')
  validate(hands.flat())
  validate(plays[0], hands[0])
  const l = lead(plays[0], t)
  let best = strength(l, l.cards)!,
    index = 0
  for (let i = 1; i < plays.length; i++) {
    const key = follow(l, hands[i], plays[i])
    if (key && compare(key, best) > 0) {
      best = key
      index = i
    }
  }
  return index
}

// 复用匹配路径选出 必跟组合，之后才按手牌顺序补牌。
export function suggest(l: Lead, hand: Hand) {
  const lane = hand.filter((c) => group(c, l.t) === l.lane)
  const available = pairs(lane)
  const rest = match(
    available,
    l.t,
    l.chains.map((r) => r.keys.length),
  ).rest
  const keys = [...remove(available, rest), ...rest].slice(
    0,
    pairs(l.cards).length,
  )
  return [...new Set([...keys.flatMap(expand), ...lane, ...hand])].slice(
    0,
    l.cards.length,
  )
}
