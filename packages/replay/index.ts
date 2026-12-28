import { Game } from '../game/index.ts'
export function replay(data: ReturnType<Game['save']>) {
  if (data.rules !== 'D08.1') throw Error('版本不匹配')
  const game = new Game(data.config)
  data.moves.forEach((m) => game.act(m))
  return game
}
