import { Chess, type Color, type Move, type PieceSymbol } from 'chess.js'

export type Level = 'easy' | 'middle' | 'hard'
const value: Record<PieceSymbol, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }
const mate = 100_000

function priority(move: Move): number {
  if (move.san.endsWith('#')) return mate
  return (move.captured ? 10 * value[move.captured] - value[move.piece] : 0)
    + (move.promotion ? value[move.promotion] : 0) + (move.san.endsWith('+') ? 40 : 0)
}

export function ordered(moves: Move[]): Move[] {
  return moves.sort((a, b) => priority(b) - priority(a))
}

function evaluate(game: Chess): number {
  const turn = game.turn()
  let score = 0
  for (const row of game.board()) {
    for (const piece of row) {
      if (!piece) continue
      const rank = Number(piece.square[1])
      const file = piece.square.charCodeAt(0) - 96
      const center = 7 - Math.abs(4.5 - file) - Math.abs(4.5 - rank)
      const activity = piece.type === 'p' ? 6 * (piece.color === 'w' ? rank - 2 : 7 - rank)
        : piece.type === 'n' || piece.type === 'b' ? 9 * center : 0
      score += (piece.color === turn ? 1 : -1) * (value[piece.type] + activity)
    }
  }
  return score
}

export function applyMove(game: Chess, move: Move): Move {
  return game.move({ from: move.from, to: move.to, promotion: move.promotion })
}

export function computerMove(game: Chess, level: Level, random = Math.random): Move | undefined {
  if (game.isGameOver()) return
  const moves = ordered(game.moves({ verbose: true }))
  const first = moves[0]
  if (!first || first.san.endsWith('#')) return first

  function isFree(move: Move): boolean {
    applyMove(game, move)
    const free = !game.isAttacked(move.to, game.turn())
    game.undo()
    return free
  }

  if (level === 'easy') {
    const freeQueen = moves.find(move => move.captured === 'q' && isFree(move))
    if (freeQueen) return freeQueen
    const free = moves.find(move => move.captured && isFree(move))
    return free ?? moves[Math.floor(random() * moves.length)]
  }

  const rated = moves.map(move => {
    applyMove(game, move)
    const moved = value[move.promotion ?? move.piece]
    const canBeTaken = (game.isAttacked(move.to, game.turn()) || move.isBigPawn()) &&
      game.moves({ verbose: true }).some(reply => reply.captured && (reply.to === move.to || reply.isEnPassant()))
    game.undo()
    const gain = (move.captured ? value[move.captured] : 0) + moved - value[move.piece]
    return { move, score: gain - (canBeTaken ? moved : 0) }
  })
  const ranked = rated.sort((a, b) => b.score - a.score).map(entry => entry.move)
  const deadline = performance.now() + 320
  const timeout = Symbol()
  let nodes = 0

  function search(depth: number, alpha: number, beta: number, ply: number): number {
    if (++nodes > 4800 || performance.now() > deadline) throw timeout
    const checked = game.inCheck()
    if (checked && game.isCheckmate()) return -mate + ply
    if (game.isDrawByFiftyMoves() || game.isInsufficientMaterial() || game.isThreefoldRepetition()) return 0
    if (depth === 0) {
      if (game.isStalemate()) return 0
      const staticScore = evaluate(game)
      if (level === 'middle') return game.moves().some(san => san.endsWith('#')) ? mate - ply - 1 : staticScore
      if (!checked) {
        if (staticScore >= beta) return staticScore
        alpha = Math.max(alpha, staticScore)
      }
    }
    const moves = game.moves({ verbose: true })
    if (!moves.length) return 0
    if (moves.some(move => move.san.endsWith('#'))) return mate - ply - 1
    const candidates = depth > 0 || checked ? moves : moves.filter(move => move.captured || move.promotion)
    for (const move of ordered(candidates)) {
      applyMove(game, move)
      let score: number
      try {
        score = -search(Math.max(0, depth - 1), -beta, -alpha, ply + 1)
      } finally {
        game.undo()
      }
      if (score >= beta) return score
      alpha = Math.max(alpha, score)
    }
    return alpha
  }

  let best = ranked[0]
  let preferred = ranked
  for (let depth = 1; depth <= (level === 'middle' ? 2 : 4); depth++) {
    let bestScore = -Infinity
    let candidate = best
    try {
      for (const move of preferred) {
        applyMove(game, move)
        let score: number
        try {
          score = -search(depth - 1, -Infinity, -bestScore, 1)
        } finally {
          game.undo()
        }
        if (score >= mate - 12) return move
        if (score > bestScore) {
          bestScore = score
          candidate = move
        }
      }
    } catch (error) {
      if (error !== timeout) throw error
      return candidate
    }
    best = candidate
    if (bestScore <= -mate + 12) break
    preferred = [best, ...ranked.filter(move => move !== best)]
  }
  return best
}

export function undoTurn(game: Chess, side: Color): Move[] {
  const moves = game.history({ verbose: true })
  const lastChildMove = moves.map(move => move.color).lastIndexOf(side)
  if (lastChildMove < 0) return []
  return moves.slice(lastChildMove).reverse().map(() => game.undo()).filter(move => move !== null)
}
