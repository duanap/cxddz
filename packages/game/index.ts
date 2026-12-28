import {
  deal,
  ensure,
  seeded,
  points,
  validate,
  type Trump,
  type Hand,
} from '../cards/index.ts'
import {
  auction,
  bid,
  declare,
  choose,
  bury,
  lead,
  follow,
  winner,
  adjudicate,
  collect,
  outcome,
  settle,
  type Auction,
  type Score,
} from '../rules/index.ts'
export type Intent =
  | { type: 'ready' }
  | { type: 'bid'; value: number | null }
  | { type: 'trump'; suit: Trump }
  | { type: 'pick' | 'challenge'; yes: boolean }
  | { type: 'bury' | 'play'; cards: Hand }
type Input = { seat: number; version: number; intent: Intent }
type Play = { seat: number; cards: Hand }
type Result = Parameters<typeof settle>[0]
type Config = {
  n: 4 | 5
  seed: number
  samples?: number[]
  last?: number
  base?: number
}
export class Game {
  #config: Config
  #auction: Auction
  #hands: Hand[]
  #bottom: Hand
  #setup?: ReturnType<typeof declare>
  #phase: Intent['type'] | 'over' = 'ready'
  #turn = 0
  #moves: Input[] = []
  #trick: Play[] = []
  #past: Play[] = []
  #events: {
    step: number
    phase: string
    score: number
    penalty: number
    wonBy?: number
    played?: Hand
    reason?: Result
  }[] = []
  #score: Score = {
    bid: 0,
    unbeaten: true,
    challenging: false,
    adjustments: 0,
    captured: 0,
  }
  #end?: {
    reason: Result
    total: number
    changes: number[]
    bottomPoints: number
  }
  constructor(config: Config) {
    const { seed, n, last, base = 1 } = config
    ensure(
      Number.isSafeInteger(seed) && base > 0 && Number.isSafeInteger(base * 32),
      '开局参数错误',
    )
    this.#config = { ...config }
    let cursor = 0
    const rng = config.samples ? () => config.samples![cursor++] : seeded(seed)
    const { hands, bottom } = deal(n, rng)
    this.#hands = hands
    this.#bottom = bottom
    this.#auction = auction(n, rng, last)
  }
  get result() {
    return this.#end && structuredClone(this.#end)
  }
  get events() {
    return structuredClone(this.#events)
  }
  save() {
    return structuredClone({
      rules: 'D08.1',
      config: this.#config,
      moves: this.#moves,
    })
  }
  next(seed: number) {
    ensure(this.#end, '尚未结算')
    return new Game({
      ...this.#config,
      last: this.#auction.leader,
      samples: undefined,
      seed,
    })
  }
  seat(id = this.#turn) {
    ensure(Number.isInteger(id) && !!this.#hands[id], '座位错误')
    return {
      id,
      n: this.#config.n,
      turn: this.#turn,
      phase: this.#phase,
      version: this.#moves.length,
      hand: this.#phase === 'ready' ? [] : this.#hands[id].slice(),
      trump: this.#setup?.trump ?? null,
      dealer: this.#auction.leader,
      price: this.#auction.high,
      score: { ...this.#score },
      trick: structuredClone(this.#trick),
      seen: this.#past.flatMap((p) => p.cards),
    }
  }
  act(input: Input) {
    const { seat: s, version, intent: a } = structuredClone(input)
    ensure(
      s === this.#turn &&
        version === this.#moves.length &&
        a.type === this.#phase,
      '操作乱序',
    )
    let wonBy: number | undefined, played: Hand | undefined
    switch (a.type) {
      case 'ready':
        if (++this.#turn === this.#config.n) {
          this.#turn = this.#auction.start
          this.#phase = 'bid'
        }
        break
      case 'bid':
        this.#auction = bid(this.#auction, s, a.value)
        if (this.#auction.done) {
          this.#phase = 'trump'
          this.#turn = this.#auction.leader
          this.#score.bid = this.#auction.high
        } else this.#turn = this.#auction.turn
        break
      case 'trump':
        this.#setup = declare(
          this.#auction,
          s,
          a.suit,
          this.#hands[s],
          this.#bottom,
        )
        this.#phase = 'pick'
        break
      case 'pick':
        ensure(typeof a.yes === 'boolean', '选择错误')
        this.#setup = choose(this.#setup!, s, a.yes)
        this.#hands[s] = this.#setup.hand
        this.#phase = a.yes ? 'bury' : 'play'
        break
      case 'bury':
        this.#setup = bury(this.#setup!, s, a.cards)
        this.#hands[s] = this.#setup.hand
        this.#bottom = this.#setup.bottom
        this.#phase = 'play'
        break
      case 'challenge':
        ensure(typeof a.yes === 'boolean', '挑战参数错误')
        if (a.yes) {
          this.#score.challenging = true
          this.#phase = 'play'
        } else this.#finish('普通胜利')
        break
      case 'play': {
        const t = this.#setup!.trump,
          n = this.#config.n
        played = a.cards
        if (!this.#trick.length) {
          const ruling = adjudicate(
            this.#score,
            t,
            this.#hands[s],
            this.#hands.filter((_, i) => i !== s),
            played,
            s === this.#auction.leader,
          )
          this.#score = ruling.score
          played = ruling.play
          if (ruling.ended) {
            this.#finish(ruling.result)
            break
          }
        } else follow(lead(this.#trick[0].cards, t), this.#hands[s], played)
        this.#trick.push({ seat: s, cards: played })
        if (this.#trick.length < n) {
          this.#turn = (s + 1) % n
          break
        }
        const plays = this.#trick.map((p) => p.cards)
        wonBy =
          this.#trick[
            winner(
              t,
              this.#trick.map((p) =>
                p.seat === s
                  ? this.#hands[s]
                  : [...this.#hands[p.seat], ...p.cards],
              ),
              plays,
            )
          ].seat
        this.#score = collect(
          this.#score,
          plays,
          wonBy === this.#auction.leader,
        )
        this.#past.push(...this.#trick)
        this.#trick = []
        this.#turn = wonBy
        const reason = outcome(
          this.#score,
          this.#hands[s].length === played.length,
        )
        if (reason === '可挑战') this.#phase = 'challenge'
        else if (reason !== '继续' && reason !== '挑战中') {
          this.#hands[s] = this.#hands[s].filter((c) => !played!.includes(c))
          this.#finish(reason)
          break
        }
        break
      }
      default:
        throw Error('无效操作')
    }
    if (played && !this.#end)
      this.#hands[s] = this.#hands[s].filter((c) => !played!.includes(c))
    this.#moves.push({ seat: s, version, intent: a })
    this.#events.push({
      step: version,
      phase: this.#phase,
      score: this.#score.captured,
      penalty: this.#score.adjustments,
      wonBy,
      played,
      reason: this.#end?.reason,
    })
  }
  #finish(reason: Result) {
    const all = [
      ...this.#past.flatMap((p) => p.cards),
      ...this.#hands.flat(),
      ...this.#bottom,
    ]
    validate(all)
    ensure(all.length === 52 && points(all) === 160, '牌数或分值不守恒')
    const result = settle(
      reason,
      this.#config.n,
      this.#auction.leader,
      this.#config.base ?? 1,
      this.#setup!.buried,
      this.#bottom,
    )
    this.#end = {
      reason,
      ...result,
      total:
        this.#score.captured + this.#score.adjustments + result.bottomPoints,
    }
    this.#phase = 'over'
  }
}
export type View = ReturnType<Game['seat']>
