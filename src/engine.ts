import { Chess, type Color, Move, type PieceSymbol } from 'chess.js'

export type Level = 'easy' | 'middle' | 'hard'
const value: Record<PieceSymbol, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 }
const mate = 100_000

function priority(move: Move): number {
  if (move.san.endsWith('#')) return mate
  return movePriority(move, move.san.endsWith('+'))
}

function movePriority(move: Pick<Move, 'captured' | 'piece' | 'promotion'>, check: boolean): number {
  return (move.captured ? 10 * value[move.captured] - value[move.piece] : 0)
    + (move.promotion ? value[move.promotion] : 0) + (check ? 40 : 0)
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
  const played = game.move({ from: move.from, to: move.to, promotion: move.promotion })
  if (game['_epSquare'] !== -1) {
    // Chess.move has already counted this position.
    game['_decPositionCount'](game['_hash'])
    countPosition(game)
  }
  return played
}

// chess.js 1.4.0's legal move primitives avoid formatting SAN and two FENs
// for every sibling. Only materialize the public Move for the final choice.
// As in Chess.move/undo, keep the repetition table in sync during search.
type Step = ConstructorParameters<typeof Move>[1]
function countPosition(game: Chess): void {
  // chess.js sets the key for an adjacent pawn, but fen() checks legality
  // too. Drop a pinned pawn's unusable right before recording the position.
  if (game['_epSquare'] !== -1 && game.fen().split(' ')[3] === '-') {
    game['_hash'] ^= game['_epKey']()
    game['_epSquare'] = -1
  }
  game['_incPositionCount']()
}
function push(game: Chess, move: Step): void {
  game['_makeMove'](move)
  countPosition(game)
}
function pop(game: Chess): void {
  game['_decPositionCount'](game['_hash'])
  game['_undoMove']()
}

function gain(move: Step): number {
  return (move.captured ? value[move.captured] : 0)
    + (move.promotion ? value[move.promotion] - value.p : 0)
}
function order(a: Step, b: Step): number {
  return gain(b) - gain(a) || (a.captured && b.captured ? value[a.piece] - value[b.piece] : 0)
}

const budget = 200 // ms, leaving headroom for unwinding and displaying the result
type Analysis = Generator<void, Move | undefined>

// Take turns with the least valuable legal attacker on this square.
// Each side can decline the next capture. Every step removes a piece.
function exchange(game: Chess, square: number, limit: { left: number }): number {
  if (!limit.left) return 0
  limit.left--
  if (!game['_attacked'](game.turn(), square)) return 0
  const captures = (game['_moves']({ legal: false }) as Step[])
    .filter(move => move.to === square && move.captured)
    .sort((a, b) => value[a.piece] - value[b.piece])
  for (const capture of captures) {
    game['_makeMove'](capture)
    const legal = !game['_isKingAttacked'](capture.color)
    const net = legal ? gain(capture) - exchange(game, square, limit) : 0
    game['_undoMove']()
    if (legal) return Math.max(0, net)
  }
  return 0
}

// One legal reply suffices to disprove mate.
function hasEscape(game: Chess): boolean {
  for (const reply of game['_moves']({ legal: false }) as Step[]) {
    game['_makeMove'](reply)
    const legal = !game['_isKingAttacked'](reply.color)
    game['_undoMove']()
    if (legal) return true
  }
  return false
}

// For an ordinary reply only the two occupied squares change attacks.
// Skip building history and hashes unless we need to search a check.
// Let chess.js handle kings (including castling), promotions and en passant.
function inspectReply(game: Chess, reply: Step): 'illegal' | 'safe' | 'mate' {
  const board = game['_board']
  if (reply.piece !== 'k' && !reply.promotion && (!reply.captured || board[reply.to])) {
    const captured = board[reply.to]
    board[reply.to] = board[reply.from]
    delete board[reply.from]
    const legal = !game['_isKingAttacked'](reply.color)
    const check = legal && game['_isKingAttacked'](reply.color === 'w' ? 'b' : 'w')
    board[reply.from] = board[reply.to]
    if (captured) board[reply.to] = captured
    else delete board[reply.to]
    if (!legal) return 'illegal'
    if (!check) return 'safe'
  }
  game['_makeMove'](reply)
  const result = game['_isKingAttacked'](reply.color) ? 'illegal'
    : game.inCheck() && !hasEscape(game) ? 'mate' : 'safe'
  game['_undoMove']()
  return result
}

const stalemateAhead = 1
const allowsMate = 2
type Choice = { move: Step, danger: number, score: number, check: boolean, free: boolean }

function* quickLook(game: Chess): Generator<void, Choice[]> {
  const rated: Choice[] = []
  const threats = new Map<Choice, Step[]>()
  for (const move of game['_moves']() as Step[]) {
    yield
    game['_makeMove'](move)
    const check = game.inCheck()
    const free = !!move.captured && !game['_attacked'](game.turn(), move.to)
    let hasReply = false
    let danger = 0
    const captures: Step[] = []
    for (const reply of game['_moves']({ legal: false }) as Step[]) {
      const result = inspectReply(game, reply)
      if (result === 'illegal') continue
      hasReply = true
      if (result === 'mate') {
        danger = allowsMate
        break
      }
      if (gain(reply)) captures.push(reply)
    }
    if (!hasReply && !check && evaluate(game) < 0) danger = stalemateAhead
    game['_undoMove']()
    const score = hasReply ? gain(move) : check ? mate : 0
    const entry = { move, danger, score, check, free }
    rated.push(entry)
    if (captures.length) threats.set(entry, captures)
  }
  // Always finish mate and stalemate detection first. If the exchange
  // allowance runs out, charge the full value of unexamined threats.
  const limit = { left: 64 }
  for (const [entry, captures] of threats) {
    yield
    game['_makeMove'](entry.move)
    let loss = 0
    for (const reply of captures.sort(order)) {
      if (gain(reply) <= loss) break
      game['_makeMove'](reply)
      loss = Math.max(loss, gain(reply) - exchange(game, reply.to, limit))
      game['_undoMove']()
    }
    game['_undoMove']()
    entry.score -= loss
  }
  return rated.sort((a, b) => a.danger - b.danger || b.score - a.score || order(a.move, b.move))
}

function* analyse(game: Chess, level: Level, random: () => number, deadline: number): Analysis {
  if (game.isGameOver()) return
  const rated = yield* quickLook(game)
  let best = rated[0]
  if (performance.now() >= deadline) return new Move(game, best.move)
  if (level === 'easy') {
    const others = rated.filter(entry => entry.score !== mate)
    if (!others.length || (best.score === mate && random() < 0.5)) return new Move(game, best.move)
    others.sort((a, b) => movePriority(b.move, b.check) - movePriority(a.move, a.check))
    const roll = random()
    const free = others.find(entry => entry.free)
    const behind = evaluate(game) < -350
    if (free && roll < (behind ? 0.02 : 0.4)) return new Move(game, free.move)
    if (!behind && !free && roll < 0.04) return new Move(game, others.reduce((a, b) => a.score >= b.score ? a : b).move)
    const quiet = others.filter(entry => !entry.move.captured)
    // When losing, Easy sometimes overlooks even a mating threat.
    const exposed = quiet.filter(entry => entry.danger === allowsMate)
    if (behind && exposed.length) return new Move(game, exposed[0].move)
    const pool = quiet.length ? quiet : others
    return new Move(game, pool[Math.floor(random() * pool.length)].move)
  }

  if (best.score === mate) return new Move(game, best.move)
  // Sometimes play a quiet move after the tactical scan. Middle can
  // overlook up to a minor piece, but never relax the mate/draw filter.
  if (level === 'middle' && best.score >= 0 && best.score <= value.b && random() < 0.2) {
    const casual = rated.filter(entry => entry.danger === best.danger &&
      !entry.move.captured && !entry.move.promotion && entry.score >= -value.b)
    if (casual.length) return new Move(game, casual[Math.floor(random() * casual.length)].move)
  }
  const timeout = Symbol()
  let nodes = 0
  function* search(depth: number, alpha: number, beta: number, ply: number, last: Step): Generator<void, number> {
    yield
    if (++nodes > 4800 || performance.now() >= deadline) throw timeout
    const checked = game.inCheck()
    const moves: Step[] = game['_moves']()
    if (!moves.length) return checked ? -mate + ply : 0
    if (game.isDrawByFiftyMoves() || game.isInsufficientMaterial() || game.isThreefoldRepetition()) return 0
    if (depth === 0) {
      const staticScore = evaluate(game)
      if (level === 'middle') {
        for (const move of moves) {
          yield
          if (performance.now() >= deadline) throw timeout
          game['_makeMove'](move)
          const wins = game.isCheckmate()
          game['_undoMove']()
          if (wins) return mate - ply - 1
        }
        return staticScore + (last.captured ? exchange(game, last.to, { left: 32 }) : 0)
      }
      if (!checked) {
        if (staticScore >= beta) return staticScore
        alpha = Math.max(alpha, staticScore)
      }
    }
    for (const move of moves.sort(order)) {
      yield
      if (performance.now() >= deadline) throw timeout
      push(game, move)
      let score: number
      try {
        if (!depth && !checked && !move.captured && !move.promotion) {
          if (game.isCheckmate()) return mate - ply - 1
          continue
        }
        score = -(yield* search(Math.max(0, depth - 1), -beta, -alpha, ply + 1, move))
      } finally {
        pop(game)
      }
      if (score >= beta) return score
      alpha = Math.max(alpha, score)
    }
    return alpha
  }

  // Middle's static leaf needs a full reply. Hard already follows captures.
  const candidates = rated.filter(entry => entry.danger === best.danger)
  for (let depth = level === 'middle' ? 2 : 1; depth <= (level === 'middle' ? 2 : 4); depth++) {
    let bestScore = -Infinity
    let candidate = best
    try {
      for (const entry of candidates) {
        push(game, entry.move)
        let score: number
        try {
          score = -(yield* search(depth - 1, -Infinity, -bestScore, 1, entry.move))
        } finally {
          pop(game)
        }
        if (score > bestScore) {
          bestScore = score
          candidate = entry
        }
      }
    } catch (error) {
      if (error !== timeout) throw error
      break
    }
    best = candidate
    if (Math.abs(bestScore) >= mate - 12) break
    candidates.splice(candidates.indexOf(best), 1)
    candidates.unshift(best)
  }
  return new Move(game, best.move)
}

export function computerMove(game: Chess, level: Level, random = Math.random): Move | undefined {
  const analysis = analyse(game, level, random, performance.now() + budget)
  let result = analysis.next()
  while (!result.done) result = analysis.next()
  return result.value
}

// Never suspend with a trial move on the visible board.
export async function think(source: Chess, level: Level, signal: AbortSignal): Promise<Move | undefined> {
  let start = performance.now()
  const game = new Chess(source.fen())
  game['_positionCount'] = new Map(source['_positionCount'])
  const analysis = analyse(game, level, Math.random, start + budget)
  while (!signal.aborted) {
    const result = analysis.next()
    if (result.done) return result.value
    if (performance.now() - start >= 6) {
      await new Promise(resolve => setTimeout(resolve, 0))
      start = performance.now()
    }
  }
}

// history() replays moves with chess.js's original en passant keys.
export function canUndoTurn(game: Chess, side: Color): boolean {
  return game['_history'].length >= (game.turn() === side ? 2 : 1)
}

export function undoTurn(game: Chess, side: Color): Move[] {
  if (!canUndoTurn(game, side)) return []
  const undone = [game.undo()!]
  if (game.turn() !== side) undone.push(game.undo()!)
  return undone
}
