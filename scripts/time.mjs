import { Chess } from 'chess.js'
import { computerMove } from '../src/engine.ts'
import { puzzles } from '../src/puzzles.ts'

const positions = [new Chess().fen(), ...['e4', 'e4 e5 Nf3 Nc6 Bc4 Bc5',
  'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4 Nd5',
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7',
].map(line => {
  const game = new Chess()
  for (const san of line.split(' ')) game.move(san)
  return game.fen()
}), ...[11, 9, 3, 1, 0].map(i => puzzles[i].fen)]

const rate = Number(process.argv[2] ?? 1)
const now = performance.now.bind(performance)
const origin = now()
const clock = () => (now() - origin) * rate
console.log('Position | Quick + return | Easy | Middle | Hard | FEN')
for (const [i, fen] of positions.entries()) {
  const results = []
  for (const level of ['quick', 'easy', 'middle', 'hard']) {
    // Exercise the complete fallback in isolation, including SAN formatting.
    let first = true
    performance.now = level === 'quick' ? () => {
      const elapsed = first ? 0 : 321
      first = false
      return elapsed
    } : clock
    const game = new Chess(fen)
    const start = process.hrtime.bigint()
    const move = computerMove(game, level === 'quick' ? 'hard' : level, () => 0.42)
    const ms = Number(process.hrtime.bigint() - start) / 1e6 * rate
    performance.now = now
    if (ms >= 320 || !game.moves().includes(move.san)) process.exitCode = 1
    results.push(ms.toFixed(1) + ' ' + move.san)
  }
  console.log([i + 1, ...results, fen].join(' | '))
}
