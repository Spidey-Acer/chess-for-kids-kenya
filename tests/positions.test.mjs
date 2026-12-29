import assert from 'node:assert/strict'
import test from 'node:test'
import { Chess } from 'chess.js'
import { lessons } from '../src/positions.ts'
import { puzzles } from '../src/puzzles.ts'
import { en, sayings, sw, pieceLabel } from '../src/strings.ts'
import { Practice } from '../src/trainer.ts'

const key = move => move.from + move.to + (move.promotion ?? '')
const moveObject = ({ from, to, promotion }) => ({ from, to, promotion })

function allAnswers(position, fen = position.fen, from = position.from, targets = position.targets) {
  const game = new Chess(fen)
  const answers = []
  for (const move of game.moves({ verbose: true })) {
    if (from && move.from !== from) continue
    game.move(moveObject(move))
    const capture = Boolean(move.captured) && (!targets || targets.includes(move.to))
    const safe = capture && !game.moves({ verbose: true }).some(reply => reply.to === move.to && reply.captured)
    const remaining = targets?.filter(square => square !== move.to)
    const passes = {
      stars: targets?.includes(move.to),
      capture,
      safeCapture: safe,
      freeCapture: safe,
      check: game.isCheck(),
      escape: new Chess(fen).isCheck() && !game.isAttacked(game.findPiece({ type: 'k', color: move.color })[0], game.turn()),
      mate: game.isCheckmate(),
    }[position.goal]
    if (passes && position.goal === 'stars' && remaining.length) {
      const [board, , castle, ep, halfmove, fullmove] = game.fen().split(' ')
      const later = [board, move.color, castle, ep, halfmove, fullmove].join(' ')
      for (const path of allAnswers(position, later, move.to, remaining)) answers.push(key(move) + ' ' + path)
    } else if (passes) answers.push(key(move))
    game.undo()
  }
  return answers.sort()
}

test('eight lessons have three solvable tasks each, with every answer verified', () => {
  assert.equal(lessons.length, 8)
  for (const lesson of lessons) {
    assert.equal(lesson.tasks.length, 3)
    for (const [step, position] of lesson.tasks.entries()) {
      const label = lesson.name + ' ' + (step + 1)
      const answers = allAnswers(position)
      assert.ok(answers.length, label)
      assert.deepEqual(answers, [...position.answers].sort(), label)
      for (const path of answers) {
        const practice = new Practice(position)
        for (const play of path.split(' ')) {
          const move = practice.game.moves({ verbose: true }).find(move => key(move) === play)
          assert.ok(move, label)
          assert.equal(practice.tryMove(move), undefined, label)
        }
        assert.equal(practice.done, true, label)
      }
    }
  }
})

test('36 distinct White-to-move puzzles have one answer each, ordered by piece count within each kind', () => {
  assert.equal(puzzles.length, 36)
  for (const [goal, count] of [['freeCapture', 12], ['mate', 24]]) {
    const group = puzzles.filter(puzzle => puzzle.goal === goal)
    assert.equal(group.length, count)
    const pieces = group.map(puzzle => new Chess(puzzle.fen).board().flat().filter(Boolean).length)
    assert.deepEqual(pieces, [...pieces].sort((a, b) => a - b))
  }
  const signatures = new Set()
  for (const position of puzzles) {
    const [placement, turn] = position.fen.split(' ')
    assert.equal(turn, 'w', position.fen)
    const id = [placement, turn].join(' ')
    assert.ok(!signatures.has(id), id)
    signatures.add(id)
    assert.equal(allAnswers(position).length, 1, id)
    assert.deepEqual(allAnswers(position), position.answers, id)
    const practice = new Practice(position)
    const move = practice.game.moves({ verbose: true }).find(move => key(move) === position.answers[0])
    assert.ok(move, id)
    assert.equal(practice.tryMove(move), undefined, id)
    assert.equal(practice.done, true, id)
  }
})

test('a piece is named with its colour as each language says it', () => {
  assert.equal(pieceLabel('en', true, 'rook'), 'White rook')
  assert.equal(pieceLabel('sw', true, 'rook'), 'Ngome nyeupe')
  assert.equal(pieceLabel('sw', false, 'king'), 'Mfalme mweusi')
})

test('English and Kiswahili have every cue, label and saying', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(sw).sort())
  for (const dictionary of [en, sw]) {
    for (const [key, text] of Object.entries(dictionary)) {
      assert.ok(text.trim(), key)
      for (const sentence of text.split(/[.!?]/)) {
        assert.ok(sentence.trim().split(/\s+/).length <= 12, text)
      }
    }
    for (const position of [...lessons.flatMap(lesson => lesson.tasks), ...puzzles]) {
      assert.ok(dictionary[position.prompt])
      assert.ok(dictionary[position.hint])
    }
  }
  assert.equal(Object.keys(sayings).length, 9)
  for (const key of Object.keys(sayings)) {
    assert.equal(sw[key], sayings[key])
    assert.notEqual(en[key], sw[key])
  }
})

test('retry and reset wording in both languages', () => {
  assert.equal(en.checkFirst, 'Give check first.')
  assert.equal(sw.checkFirst, 'Mpe mfalme check kwanza.')
  assert.equal(en.stalemate, "It's a draw by stalemate! Try again and put the king in check.")
  assert.equal(sw.stalemate, 'Sare (stalemate)! Jaribu tena. Mweke mfalme kwenye check.')
  assert.equal(sw.resetQuestion, 'Unataka kufuta rekodi ya mazoezi uliyomaliza, chaguo la lugha na mchezo unaoendelea?')
})

test('every text and button color pairing meets 4.5:1 contrast', () => {
  const luminance = hex => hex.match(/../g).map(byte => parseInt(byte, 16) / 255)
    .map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0)
  for (const [light, dark] of [['FFFFFF', '17184B'], ['FFC220', '17184B'], ['FFFFFF', 'C4122F']]) {
    assert.ok((luminance(light) + 0.05) / (luminance(dark) + 0.05) >= 4.5)
  }
})
