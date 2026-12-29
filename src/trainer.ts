import { Chess, type Move, type Square } from 'chess.js'
import { applyMove } from './engine.ts'
import { continueStars, lessons, meetsGoal, moveKey, type Position } from './positions.ts'
import { puzzles } from './puzzles.ts'
import type { Language, TextKey } from './strings.ts'

export const tasks = lessons.flatMap((lesson, group) =>
  lesson.tasks.map((position, step) => ({ position, group, step })))

export type Mode = 'learn' | 'puzzles' | 'play'
const progressKey = 'chess-for-kids-kenya-v1'
const knownIds = new Set([
  ...tasks.map((_, index) => `learn-${index}`),
  ...puzzles.map((_, index) => `puzzles-${index}`),
])

export class Progress {
  language: Language = 'en'
  readonly solved = new Set<string>()

  constructor() {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(progressKey) ?? 'null')
      if (!value || typeof value !== 'object') return
      if ('language' in value && value.language === 'sw') this.language = 'sw'
      if ('solved' in value && Array.isArray(value.solved)) {
        for (const id of value.solved) {
          if (typeof id === 'string' && knownIds.has(id)) this.solved.add(id)
        }
      }
    } catch { /* Some browsers block storage on local files. */ }
  }

  save(): void {
    try {
      localStorage.setItem(progressKey, JSON.stringify({ language: this.language, solved: [...this.solved] }))
    } catch { /* The current session still works. */ }
  }

  clear(): void {
    this.solved.clear()
    this.language = 'en'
    try {
      localStorage.removeItem(progressKey)
    } catch { /* Storage is optional. */ }
  }
}

export class Practice {
  readonly game: Chess
  readonly stars: Square[]
  from: Square | undefined
  wrong = 0
  done = false
  private played: string[] = []

  readonly position: Position

  constructor(position: Position) {
    this.position = position
    this.game = new Chess(position.fen)
    this.from = position.from
    this.stars = [...(position.targets ?? [])]
  }

  hint(): string | undefined {
    return this.position.answers.map(answer => answer.split(' '))
      .find(path => this.played.every((move, i) => path[i] === move))?.[this.played.length]
  }

  tryMove(move: Move): TextKey | undefined {
    applyMove(this.game, move)
    const goal = { ...this.position, from: this.from, targets: this.stars.length ? this.stars : undefined }
    if (!meetsGoal(goal, this.game, move)) {
      const stalemate = this.game.isStalemate()
      const check = this.game.isCheck()
      this.game.undo()
      this.wrong++
      if (stalemate) return 'stalemate'
      if (this.from && this.from !== move.from) return 'wrongPiece'
      switch (goal.goal) {
        case 'stars': return 'missStar'
        case 'safeCapture':
        case 'freeCapture': return move.captured ? 'unsafe' : 'needCapture'
        case 'capture': return 'needCapture'
        case 'check': return 'needCheck'
        case 'mate': return check ? 'needMate' : 'checkFirst'
        case 'escape': return 'inCheck'
      }
    }
    this.played.push(moveKey(move))
    this.wrong = 0
    if (goal.goal === 'stars') {
      this.stars.splice(this.stars.indexOf(move.to), 1)
      this.from = move.to
      if (this.stars.length) {
        continueStars(this.game, move)
        return
      }
    }
    this.done = true
  }
}
