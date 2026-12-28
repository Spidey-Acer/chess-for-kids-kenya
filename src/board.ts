import type { Chess, Color, Square } from 'chess.js'
import { pieceArt, pieceName } from './pieces.ts'
import { pieceLabel, type Language, type TextKey } from './strings.ts'

type BoardState = {
  game: Chess
  side: Color
  selected?: Square
  guide?: Square
  targets: readonly Square[]
  legal: readonly Square[]
  hint?: string
  language: Language
  translate: (key: TextKey) => string
}

const star = '<svg class="star" viewBox="0 0 32 32" aria-hidden="true"><path d="m16 2 4.3 8.7 9.7 1.4-7 6.8 1.7 9.7L16 24l-8.7 4.6L9 18.9l-7-6.8 9.7-1.4Z"/></svg>'
const pieceKeys = new WeakMap<HTMLButtonElement, string>()
const keys: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}

export class Board {
  private readonly cells = new Map<Square, HTMLButtonElement>()
  private squares: Square[] = []
  private side?: Color
  private cursor: Square = 'a1'
  private pointer?: { id: number; from: Square; x: number; y: number; dragged: boolean }
  private suppressClick = false

  constructor(private readonly element: HTMLElement, private readonly activate: (square: Square) => void,
    private readonly drop: (from: Square, to: Square) => void) {
    element.addEventListener('click', event => {
      const square = this.squareOf(event.target)
      if (!this.suppressClick && square) {
        this.focus(square, event.detail === 0)
        this.activate(square)
      }
    })
    element.addEventListener('keydown', event => {
      const delta = keys[event.key]
      const square = this.squareOf(event.target)
      if (!delta || !square) return
      event.preventDefault()
      const i = this.squares.indexOf(square)
      const col = Math.min(7, Math.max(0, i % 8 + delta[0]))
      const row = Math.min(7, Math.max(0, Math.floor(i / 8) + delta[1]))
      this.focus(this.squares[row * 8 + col], true)
    })
    element.addEventListener('pointerdown', event => {
      this.suppressClick = false
      const from = this.squareOf(event.target)
      if (event.button !== 0 || !event.isPrimary || !from) return
      if (!pieceKeys.get(this.cells.get(from)!)) return
      this.pointer = { id: event.pointerId, from, x: event.clientX, y: event.clientY, dragged: false }
    })
    element.addEventListener('pointermove', event => {
      const pointer = this.pointer
      if (!pointer || pointer.id !== event.pointerId || pointer.dragged) return
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 7) return
      pointer.dragged = true
      element.setPointerCapture(event.pointerId)
      element.classList.add('dragging')
    })
    element.addEventListener('pointerup', event => {
      const pointer = this.pointer
      if (!pointer || pointer.id !== event.pointerId) return
      this.clearPointer()
      if (!pointer.dragged) return
      this.suppressClick = true
      window.setTimeout(() => { this.suppressClick = false }, 0)
      const to = this.squareOf(document.elementFromPoint(event.clientX, event.clientY))
      if (to) {
        this.focus(to, false)
        if (to === pointer.from) this.activate(to)
        else this.drop(pointer.from, to)
      }
    })
    element.addEventListener('pointerleave', () => {
      if (!this.pointer?.dragged) this.clearPointer()
    })
    element.addEventListener('pointercancel', () => this.clearPointer())
    element.addEventListener('lostpointercapture', event => {
      if (event.target === element) this.clearPointer()
    })
  }

  private clearPointer(): void {
    this.pointer = undefined
    this.element.classList.remove('dragging')
  }

  private squareOf(target: EventTarget | null): Square | undefined {
    if (!(target instanceof Element)) return
    return target.closest<HTMLButtonElement>('[data-square]')?.dataset.square as Square | undefined
  }

  private focus(square: Square, moveFocus: boolean): void {
    this.cells.get(this.cursor)?.setAttribute('tabindex', '-1')
    this.cursor = square
    const cell = this.cells.get(square)
    cell?.setAttribute('tabindex', '0')
    if (moveFocus) cell?.focus()
  }

  private arrange(side: Color): void {
    this.side = side
    const files = side === 'w' ? 'abcdefgh' : 'hgfedcba'
    const ranks = side === 'w' ? '87654321' : '12345678'
    this.squares = []
    this.cells.clear()
    this.element.replaceChildren()
    for (const rank of ranks) {
      const row = document.createElement('div')
      row.className = 'rank'
      row.setAttribute('role', 'presentation')
      for (const file of files) {
        const square = (file + rank) as Square
        const cell = document.createElement('button')
        cell.type = 'button'
        cell.dataset.square = square
        cell.className = (file.charCodeAt(0) + Number(rank)) % 2 === 0 ? 'dark square' : 'light square'
        cell.tabIndex = -1
        row.append(cell)
        this.squares.push(square)
        this.cells.set(square, cell)
      }
      this.element.append(row)
    }
    this.focus(this.cursor, false)
  }

  render(state: BoardState): void {
    const { game, selected, guide, targets, legal, hint, language, translate } = state
    if (this.side !== state.side) this.arrange(state.side)
    this.element.setAttribute('aria-label', translate('board'))
    for (const [square, cell] of this.cells) {
      const piece = game.get(square)
      const key = piece ? piece.color + piece.type : ''
      const hasStar = targets.includes(square)
      if (pieceKeys.get(cell) !== key || Boolean(cell.querySelector('.star')) !== hasStar) {
        pieceKeys.set(cell, key)
        cell.innerHTML = (hasStar ? star : '') + (piece
          ? '<span class="piece" aria-hidden="true">' + pieceArt(piece.color, piece.type) + '</span>' : '')
      }
      const label = piece
        ? pieceLabel(language, piece.color === 'w', pieceName[piece.type])
        : translate('empty')
      cell.setAttribute('aria-label', square + ', ' + label + (hasStar ? ', ' + translate('star') : ''))
      cell.setAttribute('aria-pressed', String(selected === square))
      cell.classList.toggle('selected', selected === square)
      cell.classList.toggle('guide', guide === square || hint?.slice(0, 2) === square)
      cell.classList.toggle('hint-square', hint?.slice(2, 4) === square)
      cell.classList.toggle('legal', legal.includes(square))
      cell.classList.toggle('occupied', Boolean(piece))
    }
  }

  slide(from: Square, to: Square): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = this.cells.get(from)?.getBoundingClientRect()
    const end = this.cells.get(to)?.getBoundingClientRect()
    const art = this.cells.get(to)?.querySelector('.piece')
    if (!start || !end || !art) return
    for (const animation of art.getAnimations()) animation.cancel()
    art.animate([{ transform: `translate(${start.x - end.x}px, ${start.y - end.y}px)` },
      { transform: 'translate(0, 0)' }], { duration: 160, easing: 'ease-out' })
  }
}
