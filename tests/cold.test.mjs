import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess } from 'chess.js'
import { computerMove } from '../src/engine.ts'

const position = 'rqqq2k1/1bq1q1pp/2n1qn2/8/8/2N1QN2/1BQ1Q1PP/RQQQ2K1 w - - 0 60'

test('cold six-queen scan at sixfold clock rate', t => {
  const game = new Chess(position)
  const now = performance.now.bind(performance)
  t.mock.method(performance, 'now', () => 6 * now())
  const start = process.hrtime.bigint()
  const move = computerMove(game, 'easy', () => 0)
  const ms = Number(process.hrtime.bigint() - start) * 6e-6
  t.diagnostic('Cold Easy took ' + ms.toFixed(1) + ' scaled ms')
  assert.equal(game.fen(), position)
  assert.ok(game.moves().includes(move.san))
})

test('bounded exchange work even when every queen is attacked', t => {
  const game = new Chess(position)
  const attacked = game._attacked.bind(game)
  let probes = 0
  // Exchange probes target a captured piece, unlike king-safety probes.
  t.mock.method(game, '_attacked', (color, square, ...args) => {
    if (game._history.length >= 2 && game._board[square]?.type !== 'k' && color === game.turn()) probes++
    return attacked(color, square, ...args)
  })
  computerMove(game, 'easy', () => 0)
  t.diagnostic(probes + ' exchange probes')
  assert.ok(probes > 0 && probes <= 64)
})
