import type { Color, PieceSymbol } from 'chess.js'
import type { TextKey } from './strings.ts'

declare const PIECES: Record<string, string>

export const pieceName: Record<PieceSymbol, TextKey> = {
  r: 'rook', b: 'bishop', q: 'queen', k: 'king', n: 'knight', p: 'pawn',
}

export function pieceArt(color: Color, type: PieceSymbol): string {
  return PIECES[type + (color === 'w' ? 'l' : 'd')]
}
