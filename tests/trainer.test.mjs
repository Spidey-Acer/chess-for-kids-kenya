import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess } from 'chess.js'
import { applyMove, computerMove, undoTurn } from '../src/engine.ts'
import { lessons } from '../src/positions.ts'
import { Practice, Progress } from '../src/trainer.ts'

const levels = ['easy', 'middle', 'hard']

test('a wrong practice move rolls back and a hint gives the correct move', () => {
  const practice = new Practice(lessons[0].tasks[0])
  const before = practice.game.fen()
  const wrong = practice.game.moves({ square: 'a1', verbose: true }).find(move => move.to === 'a2')
  assert.equal(practice.tryMove(wrong), 'missStar')
  assert.equal(practice.tryMove(wrong), 'missStar')
  assert.equal(practice.wrong, 2)
  assert.equal(practice.game.fen(), before)
  assert.equal(practice.hint(), 'a1a4')
})

test('blocked storage leaves language and progress usable in memory', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true, get() { throw new DOMException('Blocked', 'SecurityError') },
  })
  try {
    const progress = new Progress()
    progress.language = 'sw'
    progress.solved.add('learn-0')
    progress.save()
    assert.equal(progress.language, 'sw')
    assert.ok(progress.solved.has('learn-0'))
    progress.clear()
    assert.equal(progress.language, 'en')
    assert.equal(progress.solved.size, 0)
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})

test('the engine makes legal moves at all levels without changing the game', () => {
  const positions = [
    new Chess(),
    new Chess('r1bqk2r/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 4 6'),
    new Chess('k3r3/8/8/8/8/8/2N5/4K3 w - - 0 1'),
  ]
  for (const level of levels) {
    for (const game of positions) {
      const before = game.fen()
      const history = game.history()
      const choice = computerMove(game, level, () => 0.42)
      assert.equal(game.fen(), before)
      assert.deepEqual(game.history(), history)
      assert.ok(game.moves().includes(choice.san))
    }
  }
})

test('every level takes a free queen and Hard finds mate in one', () => {
  for (const level of levels) {
    const game = new Chess('7k/8/8/3q4/8/8/8/3R3K w - - 0 1')
    assert.equal(computerMove(game, level).san, 'Rxd5')
  }
  const game = new Chess('7k/5K2/8/8/8/8/8/R7 w - - 0 1')
  applyMove(game, computerMove(game, 'hard'))
  assert.ok(game.isCheckmate())
  assert.equal(computerMove(game, 'hard'), undefined)
})

test('Hard can find a forced mate on its second move', () => {
  const game = new Chess('8/7k/5K2/1Q6/8/8/8/8 w - - 0 1')
  assert.ok(game.moves().every(san => !san.endsWith('#')))
  applyMove(game, computerMove(game, 'hard'))
  const replies = game.moves({ verbose: true })
  assert.ok(replies.length > 0)
  for (const reply of replies) assert.ok(new Chess(reply.after).moves().some(san => san.endsWith('#')))
})

test('Middle and Hard keep the queen when the search clock has already run out', t => {
  let calls = 0
  t.mock.method(performance, 'now', () => calls++ === 0 ? 0 : 321)
  for (const level of ['middle', 'hard']) {
    calls = 0
    const game = new Chess('7k/8/4p3/3p4/8/8/8/3Q3K w - - 0 1')
    const move = computerMove(game, level)
    assert.equal(move.captured, undefined, level)
    assert.ok(!new Chess(move.after).moves({ verbose: true }).some(reply => reply.to === move.to), level)
  }
})

test('Middle keeps an improvement from an interrupted depth', t => {
  let calls = 0
  t.mock.method(performance, 'now', () => calls++ < 3 ? 0 : 321)
  const game = new Chess()
  assert.equal(computerMove(game, 'middle').san, 'a4')
  assert.deepEqual(game.history(), [])
})

test('Middle (also used for Hint) and Hard look past a free queen to avoid mate in one', t => {
  t.mock.method(performance, 'now', () => 0)
  const game = new Chess('8/8/8/8/Rq6/5kq1/8/7K w - - 0 1')
  const easy = computerMove(game, 'easy')
  assert.equal(easy.captured, 'q')
  assert.ok(new Chess(easy.after).moves().includes('Qg2#'))
  for (const level of ['middle', 'hard']) {
    const move = computerMove(game, level)
    assert.ok(new Chess(move.after).moves().every(san => !san.endsWith('#')), level)
  }
})

test('Middle (also used for Hint) and Hard look past a free queen to avoid stalemate', t => {
  t.mock.method(performance, 'now', () => 0)
  const game = new Chess('5K1k/8/6q1/6Q1/8/8/P7/8 w - - 0 1')
  const easy = computerMove(game, 'easy')
  assert.equal(easy.captured, 'q')
  assert.ok(new Chess(easy.after).isStalemate())
  for (const level of ['middle', 'hard']) {
    const move = computerMove(game, level)
    assert.ok(!new Chess(move.after).isStalemate(), level)
  }
})

test('a full game reaches a rule-defined end and repeated take back restores turns', () => {
  const game = new Chess()
  let state = 7891
  const random = () => ((state = (Math.imul(1664525, state) + 1013904223) >>> 0) / 2 ** 32)
  let plies = 0
  while (!game.isGameOver() && plies++ < 1200) {
    const move = computerMove(game, 'easy', random)
    assert.ok(move)
    applyMove(game, move)
  }
  assert.ok(plies > 20 && game.isGameOver())
  for (let i = 0; i < 3; i++) {
    assert.ok(undoTurn(game, 'w').length > 0)
    assert.equal(game.turn(), 'w')
  }
  const black = new Chess()
  black.move('e4')
  assert.deepEqual(undoTurn(black, 'b'), [])
  black.move('e5')
  black.move('Nf3')
  assert.equal(undoTurn(black, 'b').length, 2)
  assert.deepEqual(black.history(), ['e4'])
})
