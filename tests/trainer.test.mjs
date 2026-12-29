import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess } from 'chess.js'
import { applyMove, computerMove, think, undoTurn } from '../src/engine.ts'
import { lessons, moveKey } from '../src/positions.ts'
import { puzzles } from '../src/puzzles.ts'
import { en, sw } from '../src/strings.ts'
import { Practice, Progress, tasks } from '../src/trainer.ts'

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

test('every level can take a free queen and Hard finds mate in one', () => {
  for (const level of levels) {
    const game = new Chess('7k/8/8/3q4/8/8/8/3R3K w - - 0 1')
    assert.equal(computerMove(game, level, () => 0).san, 'Rxd5')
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

test('interrupted depths keep the fallback or the last complete result', t => {
  for (const level of ['middle', 'hard']) {
    const game = new Chess()
    const width = game.moves().length
    // Count real root visits, ignoring chess.js's legal move probes.
    let roots, cutoff
    const count = game._incPositionCount.bind(game)
    t.mock.method(game, '_incPositionCount', () => {
      if (game._history.length === 1) roots++
      count()
    })
    t.mock.method(performance, 'now', () => roots >= cutoff ? 321 : 0)
    function stopAt(limit) {
      roots = 0
      cutoff = limit
      const move = computerMove(game, level, () => 0.9)
      assert.equal(roots, cutoff)
      assert.deepEqual(game.history(), [])
      return move.san
    }
    // a4 improves the static evaluation of a3, but the pass isn't complete.
    assert.equal(stopAt(3), 'a3')
    if (level === 'hard') {
      assert.equal(stopAt(width + 1), 'Nc3')
      assert.equal(stopAt(width + 5), 'Nc3')
    }
    t.mock.restoreAll()
  }
})

test('Easy can deliberately take a free queen and allow mate on its normal clock', () => {
  const game = new Chess('8/8/8/8/Rq6/5kq1/8/7K w - - 0 1')
  const easy = computerMove(game, 'easy', () => 0)
  assert.equal(easy.captured, 'q')
  assert.ok(new Chess(easy.after).moves().includes('Qg2#'))
})

test('Easy can deliberately take a free queen and stalemate on its normal clock', () => {
  const game = new Chess('5K1k/8/6q1/6Q1/8/8/P7/8 w - - 0 1')
  const easy = computerMove(game, 'easy', () => 0)
  assert.equal(easy.captured, 'q')
  assert.ok(new Chess(easy.after).isStalemate())
})

// For avoidance cases the last column is a legal temptation. Verify the
// consequence on a fresh board, independently of the engine's evaluation.
const tactics = [
  ['avoid mate', '8/8/8/8/Rq6/5kq1/8/7K w - - 0 1', 'Rxb4'],
  ['mate', '7k/5Q2/6K1/8/8/1p6/P7/8 w - - 0 1', 'axb3'],
  ['trade', '1k6/q7/8/8/8/8/8/R6K w - - 0 1', 'Rxa7'],
  ['avoid stalemate', '5K1k/8/6q1/6Q1/8/8/P7/8 w - - 0 1', 'Qxg6'],
  ['mate', 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq g3 0 2'],
  ['mate', '6rk/6pp/7N/8/8/8/8/K7 w - - 0 1'],
  ['mate', '7k/4Pppp/8/8/8/8/8/6K1 w - - 0 1'],
  ['avoid mate', '4r2k/8/1q6/8/2N5/8/5PPP/6K1 w - - 0 1', 'Nxb6'],
  ['avoid mate', '1k6/ppp5/8/3n4/8/2R5/7K/4R3 b - - 0 1', 'Nxc3'],
  ['avoid mate', '6k1/8/8/7q/8/1p1b4/P4PPP/6K1 w - - 0 1', 'axb3'],
  ['avoid stalemate', 'k7/8/1rK5/8/8/8/8/1Q6 w - - 0 1', 'Qxb6'],
  ['avoid stalemate', '6r1/8/8/8/8/8/5kB1/7K b - - 0 1', 'Rxg2'],
  ['avoid stalemate', '7k/6n1/5K2/8/8/8/8/6R1 w - - 0 1', 'Rxg7'],
  ['trade', '7k/8/4p3/3q4/2B5/8/6P1/7K w - - 0 1', 'Bxd5'],
  ['trade', '7k/7p/8/3n4/8/2R5/1P6/K7 b - - 0 1', 'Nxc3'],
  ['trade', '6k1/8/8/8/2Q5/1P6/7K/2r5 b - - 0 1', 'Rxc4'],
  // Stopping after ...Rxd5 would miss Qxd5+ and undervalue the trade.
  ['trade', '3r2k1/8/8/3n4/2Q5/8/8/3R2K1 w - - 0 1', 'Rxd5'],
  ['save', '7k/8/8/2b5/8/4Q3/1p6/7K w - - 0 1', 'e3'],
  ['save', '6k1/8/8/8/3r4/8/1B6/K7 b - - 0 1', 'd4'],
  ['save', '1k6/8/1b6/8/3R4/1p6/P7/K7 w - - 0 1', 'd4'],
]

const mateReply = game => game.moves().some(san => san.endsWith('#'))
for (const [goal, fen, target] of tactics) {
  test(goal + ' on expired and normal clocks — ' + fen, t => {
    const start = new Chess(fen)
    const other = start.turn() === 'w' ? 'b' : 'w'
    assert.ok(!start.isAttacked(start.findPiece({ type: 'k', color: other })[0], start.turn()))
    const after = new Chess(fen)
    if (goal === 'save') {
      assert.ok(start.isAttacked(target, other))
    } else if (target) {
      const bait = after.move(target)
      if (goal === 'avoid mate') assert.ok(mateReply(after))
      else if (goal === 'trade') {
        assert.ok(after.moves({ verbose: true }).some(r => r.to === bait.to && r.captured))
      } else assert.ok(after.isStalemate())
    }
    for (const expired of [true, false]) {
      let calls = 0
      if (expired) t.mock.method(performance, 'now', () => calls++ ? 321 : 0)
      for (const level of levels) {
        const game = new Chess(fen)
        calls = 0
        const move = computerMove(game, level, () => 0.42)
        const label = [level, expired ? 'expired' : 'normal', move.san].join(' ')
        assert.equal(game.fen(), start.fen(), label)
        assert.ok(game.moves().includes(move.san), label)
        game.move(move.san)
        if (level === 'easy' && !expired && goal !== 'mate') continue
        if (goal === 'mate') assert.ok(game.isCheckmate(), label)
        if (goal === 'avoid mate') assert.ok(!mateReply(game), label)
        if (goal === 'avoid stalemate') assert.ok(!game.isStalemate(), label)
        if (goal === 'trade') assert.equal(move.san, target, label)
        if (goal === 'save') {
          const piece = start.get(target).type
          assert.ok(!game.moves({ verbose: true }).some(r => r.captured === piece), label)
        }
      }
      t.mock.restoreAll()
    }
  })
}

test('a pinned en passant capture does not postpone repetition in play or analysis', async t => {
  const game = new Chess('k3r3/3p4/8/4P3/8/8/8/4K3 b - - 0 1')
  const play = san => applyMove(game, game.moves({ verbose: true }).find(m => m.san === san))
  const initial = game.fen()
  const expected = new Chess('k3r3/8/8/3pP3/8/8/8/4K3 w - - 0 2')
  // Observe the search's own double push, before it is played for real.
  const count = game._incPositionCount.bind(game)
  let inspected = false
  t.mock.method(game, '_incPositionCount', () => {
    if (game._history.length === 1 && game.get('d5')) {
      inspected = true
      assert.equal(game.hash(), expected.hash())
    }
    count()
  })
  computerMove(game, 'middle', () => 0.9)
  assert.ok(inspected)
  t.mock.restoreAll()
  play('d5')
  assert.ok(!game.moves().includes('exd6'))
  assert.equal(game.hash(), expected.hash())
  for (const san of 'Kf1 Kb8 Ke1 Ka8 Kf1 Kb8 Ke1'.split(' ')) play(san)
  assert.equal(game.isThreefoldRepetition(), false)
  const before = new Map(game._positionCount)
  const repeated = t.mock.method(game, 'isThreefoldRepetition')
  computerMove(game, 'middle', () => 0.9)
  assert.ok(repeated.mock.calls.some(call => call.result === true))
  assert.deepEqual(game._positionCount, before)
  t.mock.restoreAll()
  play('Ka8')
  assert.ok(game.isThreefoldRepetition() && game.isDraw())
  for (const level of levels) {
    assert.equal(computerMove(game, level), undefined)
    assert.equal(await think(game, level, new AbortController().signal), undefined)
  }
  undoTurn(game, 'b')
  assert.equal(game.isThreefoldRepetition(), false)
  while (game.undo()) { /* rewind through the original double push */ }
  assert.equal(game.fen(), initial)
  assert.equal(game._positionCount.size, 1)
})

test('a legal en passant capture still distinguishes the first position', () => {
  const game = new Chess('k7/3p4/8/4P3/8/8/8/4K3 b - - 0 1')
  const play = san => applyMove(game, game.moves({ verbose: true }).find(m => m.san === san))
  play('d5')
  assert.ok(game.moves().includes('exd6'))
  const first = game.hash()
  for (let cycle = 1; cycle <= 3; cycle++) {
    for (const san of ['Kf1', 'Kb8', 'Ke1', 'Ka8']) play(san)
    assert.notEqual(game.hash(), first)
    assert.equal(game.isThreefoldRepetition(), cycle === 3)
  }
})

test('a full game reaches a rule-defined end and repeated take back restores turns', () => {
  const game = new Chess()
  let state = 7892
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

test('the whole search fits 320 ms at six times the clock rate', t => {
  const now = performance.now.bind(performance)
  const start = now()
  t.mock.method(performance, 'now', () => (now() - start) * 6)
  for (const level of levels) {
    const game = new Chess('r1bq1rk1/pp1nbppp/2p1p3/3n2B1/2BP4/2N1PN2/PP3PPP/2RQK2R w K - 1 10')
    const begin = process.hrtime.bigint()
    const choice = computerMove(game, level)
    const elapsed = Number(process.hrtime.bigint() - begin) * 6e-6
    assert.ok(elapsed < 320, level + ' took ' + elapsed + ' ms')
    assert.ok(game.moves().includes(choice.san))
  }
})

test('timeout protects attacked major pieces even when another piece can capture', t => {
  let remaining
  t.mock.method(performance, 'now', () => remaining-- > 0 ? 0 : 1000)
  const failures = []
  for (const type of ['Q', 'R']) for (const [fen, square] of [
    ['7k/8/8/4p3/3X4/1p6/P7/7K w - - 0 1', 'd4'],
    ['6k1/8/5n2/8/4X3/1p6/P7/7K w - - 0 1', 'e4'],
    ['7k/p7/1P6/3x4/4P3/8/8/6K1 b - - 0 1', 'd5'],
    ['7k/p7/1P6/4x3/8/5N2/8/6K1 b - - 0 1', 'e5'],
  ]) {
    const game = new Chess(fen.replace('X', type).replace('x', type.toLowerCase()))
    const before = game.fen()
    assert.ok(game.isAttacked(square, game.turn() === 'w' ? 'b' : 'w'))
    const safe = move => !new Chess(move.after).moves({ verbose: true }).some(r => ['q','r'].includes(r.captured))
    assert.ok(game.moves({ verbose: true }).some(safe))
    for (const level of levels) {
      // Easy finishes after ranking. Also interrupt the deeper levels mid-search.
      for (const cutoff of level === 'easy' ? [1] : [1, game.moves().length + 5]) {
        remaining = cutoff
        const move = computerMove(game, level, () => 0.9)
        assert.ok(remaining < 0)
        if (!safe(move)) failures.push([level, before, move.san, cutoff])
        assert.equal(game.fen(), before)
        assert.deepEqual(game.history(), [])
      }
    }
  }
  assert.deepEqual(failures, [])
})

test('every wrong practice move gets a clue supported by the board and legal replies', () => {
  for (const positions of [puzzles, tasks.map(t => t.position)]) {
    let draws = 0, wrong = 0, trapped = 0
    function visit(position, prefix) {
      const task = new Practice(position)
      for (const key of prefix) task.tryMove(task.game.moves({ verbose: true }).find(m => moveKey(m) === key))
      const before = task.game.fen()
      for (const move of task.game.moves({ verbose: true })) {
        const path = [...prefix, moveKey(move)]
        const key = path.join(' ')
        if (position.answers.includes(key)) continue
        if (position.answers.some(a => a.startsWith(key + ' '))) {
          visit(position, path)
          continue
        }
        const after = new Chess(move.after)
        const replies = after.moves({ verbose: true })
        const check = after.isCheck()
        const draw = !check && !replies.length
        const label = before + ' ' + key
        const reason = task.tryMove(move)
        if (draw) {
          assert.equal(reason, 'stalemate', label)
        } else if (task.from && task.from !== move.from) {
          assert.equal(reason, 'wrongPiece', label)
        } else if (position.goal === 'mate') {
          assert.ok(replies.length, label)
          assert.equal(reason, check ? 'needMate' : 'checkFirst', label)
          if (!check && replies.every(reply => reply.piece !== 'k')) trapped++
        } else if (position.goal === 'check') {
          assert.equal(check, false, label)
          assert.equal(reason, 'needCheck', label)
        } else if (position.goal === 'stars') {
          assert.ok(!task.stars.includes(move.to), label)
          assert.equal(reason, 'missStar', label)
        } else {
          assert.ok(['capture', 'safeCapture', 'freeCapture'].includes(position.goal), label)
          if (move.captured && position.goal !== 'capture') {
            assert.ok(replies.some(reply => reply.captured && reply.to === move.to), label)
            assert.equal(reason, 'unsafe', label)
          } else {
            assert.ok(!move.captured || (task.stars.length && !task.stars.includes(move.to)), label)
            assert.equal(reason, 'needCapture', label)
          }
        }
        assert.equal(task.game.fen(), before)
        wrong++
        if (draw) draws++
      }
    }
    for (const position of positions) visit(position, [])
    assert.equal(wrong, positions === puzzles ? 1091 : 432)
    assert.equal(draws, positions === puzzles ? 28 : 10)
    assert.equal(trapped, positions === puzzles ? 17 : 0)
  }
  assert.match(en.stalemate, /draw.*stalemate.*check/i)
  assert.match(sw.stalemate, /sare.*stalemate.*check/i)
})

test('a check can be answered solely by a block or capture', () => {
  for (const [rank, replies] of [['7b', ['Bf8']], ['1n6', ['Nxa8', 'Nc8']]]) {
    const fen = '7k/5K1p/' + rank + '/8/8/8/8/R7 w - - 0 1'
    const task = new Practice({ goal: 'mate', fen })
    const move = task.game.moves({ verbose: true }).find(m => m.to === 'a8')
    assert.deepEqual(new Chess(move.after).moves().sort(), replies.sort())
    assert.equal(task.tryMove(move), 'needMate')
  }
})

test('bishop and queen hints teach direction without corners', () => {
  for (const key of ['bishopTip', 'queenTip']) {
    assert.match(en[key], /diagonally/)
    assert.match(sw[key], /kwa mshazari/)
    assert.doesNotMatch(sw[key], /kona/)
  }
})

test('Easy takes half the mates and can overlook a free piece or a threat', t => {
  t.mock.method(performance, 'now', () => 0)
  const mate = new Chess('6br/5P1k/5K1p/8/8/8/8/8 w - - 0 1')
  const free = new Chess('7k/8/8/3q4/8/8/8/3R3K w - - 0 1')
  const threat = new Chess('7k/8/8/2b5/8/4Q3/1p6/7K w - - 0 1')
  const outcomes = new Set()
  let mates = 0
  for (let i = 0; i < 100; i++) {
    const play = game => computerMove(game, 'easy', () => i / 100)
    const choice = play(mate)
    if (choice.san.endsWith('#')) {
      assert.equal(choice.promotion, 'n')
      mates++
    }
    outcomes.add(play(free).captured ? 'take' : 'skip')
    const after = new Chess(play(threat).after)
    outcomes.add(after.moves({ verbose: true }).some(m => m.captured === 'q') ? 'lose' : 'save')
  }
  assert.equal(mates, 50)
  assert.deepEqual(outcomes, new Set(['take', 'skip', 'lose', 'save']))
})

test('Middle can vary quiet development without missing the knight promotion hint', t => {
  t.mock.method(performance, 'now', () => 0)
  const game = new Chess()
  const choices = [0, 0.95].map(r => computerMove(game, 'middle', () => r).san)
  assert.notEqual(...choices)
  const promotion = new Chess('6br/5P1k/5K1p/8/8/8/8/8 w - - 0 1')
  assert.equal(computerMove(promotion, 'middle', () => 0).promotion, 'n')
})
