import { Chess, type Move, type Square } from 'chess.js'
import type { Saying, TextKey } from './strings.ts'

export type Goal = 'stars' | 'safeCapture' | 'freeCapture' | 'capture' | 'check' | 'escape' | 'mate'
export type Position = {
  fen: string
  goal: Goal
  prompt: TextKey
  hint: TextKey
  from?: Square
  targets?: readonly Square[]
  answers: readonly string[]
}
export type Lesson = { name: TextKey; saying: Saying; tasks: readonly Position[] }

function stars(fen: string, from: Square, targets: Square[], answers: string[],
  prompt: TextKey, hint: TextKey): Position {
  return { fen, goal: 'stars', from, targets, answers, prompt, hint }
}

export const lessons: readonly Lesson[] = [
  { name: 'rook', saying: 'little', tasks: [
    stars('7k/8/8/8/8/8/8/R6K w - - 0 1', 'a1', ['a4'], ['a1a4'], 'rookFirst', 'rookTip'),
    stars('7k/8/8/8/8/8/R7/7K w - - 0 1', 'a2', ['a5', 'e5'], ['a2a5 a5e5'], 'twoStars', 'rookTip'),
    { fen: '7k/8/8/3p4/8/8/1p5K/n2R4 w - - 0 1', goal: 'safeCapture',
      from: 'd1', answers: ['d1d5'], prompt: 'safe', hint: 'safeTip' },
  ] },
  { name: 'bishop', saying: 'patient', tasks: [
    stars('7k/8/8/8/8/8/8/2B4K w - - 0 1', 'c1', ['f4'], ['c1f4'], 'bishopFirst', 'bishopTip'),
    stars('7k/8/8/8/8/8/8/2B4K w - - 0 1', 'c1', ['e3', 'b6'], ['c1e3 e3b6'], 'twoStars', 'bishopTip'),
    stars('7k/8/8/8/8/8/8/2B4K w - - 0 1', 'c1', ['e3', 'b6', 'd8'], ['c1e3 e3b6 b6d8'], 'threeStars', 'bishopTip'),
  ] },
  { name: 'queen', saying: 'will', tasks: [
    stars('1k6/8/8/8/8/8/8/3Q3K w - - 0 1', 'd1', ['d5'], ['d1d5'], 'queenFirst', 'queenTip'),
    stars('1k6/8/8/8/8/8/8/3Q3K w - - 0 1', 'd1', ['d4', 'g7'], ['d1d4 d4g7'], 'twoStars', 'queenTip'),
    stars('1k6/8/8/8/8/8/8/3Q3K w - - 0 1', 'd1', ['d4', 'g7', 'c7'], ['d1d4 d4g7 g7c7'], 'threeStars', 'queenTip'),
  ] },
  { name: 'king', saying: 'patient', tasks: [
    stars('7k/8/8/8/8/8/8/4K3 w - - 0 1', 'e1', ['e2'], ['e1e2'], 'kingFirst', 'kingTip'),
    stars('7k/8/8/8/8/8/8/4K3 w - - 0 1', 'e1', ['e2', 'f3', 'g4'], ['e1e2 e2f3 f3g4'], 'threeStars', 'kingTip'),
    { fen: '7k/8/8/8/8/2p5/3p1p2/4K3 w - - 0 1', goal: 'safeCapture',
      from: 'e1', answers: ['e1f2'], prompt: 'safe', hint: 'kingTip' },
  ] },
  { name: 'knight', saying: 'will', tasks: [
    stars('7k/8/8/8/8/8/8/1N5K w - - 0 1', 'b1', ['c3'], ['b1c3'], 'knightFirst', 'knightTip'),
    stars('7k/8/8/8/8/8/8/1N5K w - - 0 1', 'b1', ['c3', 'e4'], ['b1c3 c3e4'], 'twoStars', 'knightTip'),
    stars('7k/8/8/8/8/8/8/1N5K w - - 0 1', 'b1', ['c3', 'e4', 'f6'], ['b1c3 c3e4 e4f6'], 'threeStars', 'knightTip'),
  ] },
  { name: 'pawn', saying: 'little', tasks: [
    stars('7k/8/8/8/8/8/4P3/7K w - - 0 1', 'e2', ['e4'], ['e2e4'], 'pawnFirst', 'pawnTip'),
    { fen: '7k/8/8/8/3p4/4P3/8/7K w - - 0 1', goal: 'capture', from: 'e3', targets: ['d4'],
      answers: ['e3d4'], prompt: 'pawnCapture', hint: 'pawnCaptureTip' },
    stars('8/4P2k/8/8/8/8/8/7K w - - 0 1', 'e7', ['e8'],
      ['e7e8b', 'e7e8n', 'e7e8q', 'e7e8r'], 'pawnPromote', 'pawnPromoteTip'),
  ] },
  { name: 'check', saying: 'crack', tasks: [
    { fen: '7k/8/8/8/8/8/R7/7K w - - 0 1', goal: 'check', from: 'a2',
      answers: ['a2a8', 'a2h2'], prompt: 'giveCheck', hint: 'checkTip' },
    { fen: 'k3r3/8/8/8/8/8/8/4K3 w - - 0 1', goal: 'escape',
      answers: ['e1d1', 'e1d2', 'e1f1', 'e1f2'], prompt: 'escape', hint: 'escapeTip' },
    { fen: 'k3r3/8/8/8/8/8/8/2B1K3 w - - 0 1', goal: 'escape', from: 'c1',
      answers: ['c1e3'], prompt: 'block', hint: 'blockTip' },
  ] },
  { name: 'mate', saying: 'unity', tasks: [
    { fen: '7k/5K2/8/8/8/8/8/R7 w - - 0 1', goal: 'mate',
      answers: ['a1h1'], prompt: 'rookMate', hint: 'mateTip' },
    { fen: '7k/5K2/6Q1/8/8/8/8/8 w - - 0 1', goal: 'mate',
      answers: ['g6g7', 'g6g8', 'g6h5', 'g6h6'], prompt: 'queenMate', hint: 'mateTip' },
    { fen: '7k/6pp/8/8/8/8/8/3R2K1 w - - 0 1', goal: 'mate',
      answers: ['d1d8'], prompt: 'backRank', hint: 'backRankTip' },
  ] },
]

export const moveKey = (move: Move): string => move.from + move.to + (move.promotion ?? '')

export function meetsGoal(position: Position, game: Chess, move: Move): boolean {
  if (position.from && position.from !== move.from) return false
  switch (position.goal) {
    case 'stars': return position.targets?.includes(move.to) ?? false
    case 'capture': return Boolean(move.captured) && (position.targets?.includes(move.to) ?? true)
    case 'freeCapture':
    case 'safeCapture': return Boolean(move.captured) && !game.isAttacked(move.to, game.turn())
    case 'check': return game.isCheck()
    case 'escape': return true // Only legal moves are passed in, and the starting king is in check.
    case 'mate': return game.isCheckmate()
  }
}

export function continueStars(game: Chess, move: Move): void {
  const fen = game.fen().split(' ')
  fen[1] = move.color
  game.load(fen.join(' '))
}
