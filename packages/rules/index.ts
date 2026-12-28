import { lead, penalty } from './plays.ts'
import {
  ensure,
  points,
  validate,
  type Hand,
  type Trump,
} from '../cards/index.ts'
export * from './opening.ts'
export * from './plays.ts'

export interface Score {
  bid: number
  captured: number
  adjustments: number
  unbeaten: boolean
  challenging: boolean
}
export function collect(s: Score, plays: readonly Hand[], won: boolean): Score {
  return {
    ...s,
    unbeaten: s.unbeaten && won,
    captured: s.captured + (won ? points(plays.flat()) : 0),
  }
}
export function outcome(
  s: Score,
  last: boolean,
  decision?: 'accept' | 'decline',
) {
  const eaten = s.captured + s.adjustments
  if (s.challenging && !s.unbeaten) return '挑战失败'
  if (last && s.unbeaten) return '拉闸'
  if (s.challenging) return '继续'
  if (eaten >= s.bid) {
    if (!s.unbeaten || decision === 'decline') return '普通胜利'
    return decision === 'accept' ? '挑战中' : '可挑战'
  }
  if (!last) return '继续'
  return eaten <= 0 ? '光头' : eaten < s.bid / 2 ? '小关不过' : '普通失败'
}
const odds = {
  挑战失败: -2,
  拉闸: 4,
  普通胜利: 1,
  光头: -4,
  小关不过: -2,
  普通失败: -1,
}
export function settle(
  result: keyof typeof odds,
  n: 4 | 5,
  dealer: number,
  base: number,
  buried: boolean,
  bottom: Hand = [],
) {
  ensure(
    Number.isInteger(dealer) &&
      dealer >= 0 &&
      dealer < n &&
      base > 0 &&
      Number.isSafeInteger(base * 32),
    '结算参数错误',
  )
  validate(bottom)
  const unit = odds[result] * base * (buried ? 1 : 2)
  return {
    bottomPoints: result === '拉闸' ? points(bottom) : 0,
    changes: Array.from({ length: n }, (_, i) =>
      i === dealer ? unit * (n - 1) : -unit,
    ),
  }
}

// 将甩牌判罚与计分接在一起，避免达标后又算一次强制出牌。
export function adjudicate(
  s: Score,
  t: Trump,
  hand: Hand,
  others: readonly Hand[],
  chosen: Hand,
  dealerLeads: boolean,
) {
  validate([...hand, ...others.flat()])
  validate(chosen, hand)
  const l = lead(chosen, t)
  const result = penalty(
    l,
    others,
    dealerLeads,
    s.captured + s.adjustments,
    s.bid,
  )
  const score = { ...s, adjustments: s.adjustments + result.delta }
  return result.stop
    ? { score, ended: true as const, play: [], result: '普通胜利' as const }
    : { score, ended: false as const, play: result.play }
}
