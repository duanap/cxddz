import {
  draw,
  ensure,
  validate,
  type Trump,
  type Hand,
} from '../cards/index.ts'
export function auction(n: 4 | 5, random: () => number, last?: number) {
  const start = last ?? draw(random, n)
  ensure(
    [4, 5].includes(n) && Number.isInteger(start) && start >= 0 && start < n,
    '座位错误',
  )
  return {
    n,
    start,
    turn: start,
    high: 0,
    leader: -1,
    passed: [] as number[],
    done: false,
  }
}
export type Auction = ReturnType<typeof auction>
export function bid(
  state: Auction,
  seat: number,
  value: number | null,
): Auction {
  ensure(!state.done && seat === state.turn, '非当前叫分者')
  const a = { ...state, passed: [...state.passed] }
  const min = a.n === 4 ? 80 : 60
  if (value === null) a.passed.push(seat)
  else {
    ensure(
      value % 10 === 0 && value >= min && value <= 160 && value > a.high,
      '非法叫分',
    )
    a.high = value
    a.leader = seat
  }
  if (a.passed.length === a.n) {
    a.high = min
    a.leader = a.start
  }
  a.done = a.high === 160 || (a.high > 0 && a.passed.length >= a.n - 1)
  if (!a.done)
    do {
      a.turn = (a.turn + 1) % a.n
    } while (a.passed.includes(a.turn))
  return a
}
// 返回值是裁判私有状态。选主后才可决定是否看底。
export function declare(
  a: Auction,
  seat: number,
  trump: Trump,
  hand: Hand,
  bottom: Hand,
) {
  ensure(
    a.done && seat === a.leader && [null, 'S', 'H', 'C', 'D'].includes(trump),
    '不可叫主',
  )
  validate([...hand, ...bottom])
  ensure(
    hand.length === (a.n === 4 ? 12 : 10) &&
      bottom.length === (a.n === 4 ? 4 : 2),
    '发牌数量错误',
  )
  return {
    seat,
    trump,
    hand,
    bottom,
    phase: 'choose' as 'choose' | 'bury' | 'ready',
    buried: false,
  }
}
type Setup = ReturnType<typeof declare>
export function choose(s: Setup, seat: number, take: boolean): Setup {
  ensure(s.phase === 'choose' && s.seat === seat, '不可重复选择')
  return {
    ...s,
    hand: take ? [...s.hand, ...s.bottom] : s.hand,
    phase: take ? 'bury' : 'ready',
    buried: take,
  }
}
export function bury(s: Setup, seat: number, selected: Hand): Setup {
  ensure(
    s.phase === 'bury' &&
      seat === s.seat &&
      selected.length === s.bottom.length,
    '埋牌错误',
  )
  validate(selected, s.hand)
  return {
    ...s,
    hand: s.hand.filter((c) => !selected.includes(c)),
    bottom: [...selected],
    phase: 'ready',
  }
}
export function view(s: Setup, seat: number) {
  return {
    trump: s.trump,
    phase: s.phase,
    hand: seat === s.seat ? [...s.hand] : undefined,
    bottom: seat === s.seat && s.buried ? [...s.bottom] : undefined,
  }
}
