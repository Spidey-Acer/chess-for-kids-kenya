import { Chess, type Color, type Move, type PieceSymbol, type Square } from 'chess.js'
import { Board } from './board.ts'
import { applyMove, canUndoTurn, think, undoTurn, type Level } from './engine.ts'
import { pieceArt, pieceName } from './pieces.ts'
import { lessons, moveKey } from './positions.ts'
import { puzzles } from './puzzles.ts'
import { en, sayings, sw, swStalemateWithHint, type Saying, type TextKey } from './strings.ts'
import { Practice, Progress, tasks, type Mode } from './trainer.ts'

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(id)
  return node as T
}

const progress = new Progress()
const translate = (key: TextKey): string => (progress.language === 'sw' ? sw : en)[key]
const frame = element('frame')
const lessonRow = element('lesson-row')
const taskDots = element('task-dots')
const positionSelect = element<HTMLSelectElement>('position')
const sideSelect = element<HTMLSelectElement>('side')
const levelSelect = element<HTMLSelectElement>('level')
const nextButton = element<HTMLButtonElement>('next')
const hintButton = element<HTMLButtonElement>('hint')
const gameHint = element<HTMLButtonElement>('game-hint')
const againButton = element<HTMLButtonElement>('again')
const undoButton = element<HTMLButtonElement>('undo')
const promotion = element<HTMLDialogElement>('promotion')
const promoteOptions = element<HTMLFormElement>('promote-options')
const languageButtons = document.querySelectorAll<HTMLButtonElement>('[data-lang]')
const modeButtons = document.querySelectorAll<HTMLButtonElement>('[data-mode]')

let mode: Mode = 'learn'
const indices = { learn: 0, puzzles: 0 }
let practice = new Practice(tasks[0].position)
const game = new Chess()
let side: Color = 'w'
let level: Level = 'easy'
let selected: Square | undefined
let hint: string | undefined
let message: TextKey[] = [practice.position.prompt]
let proverb: Saying | undefined
let thinking = false
let analysis: AbortController | undefined
let timer: number | undefined
let offered = false
let turnBegan = performance.now()
let mayHurry = false
let promotionMoves: Move[] = []
let promotionFrom: HTMLButtonElement | undefined

const board = new Board(element('board'), tap, moveBetween)
const lessonPieces: readonly PieceSymbol[] = ['r', 'b', 'q', 'k', 'n', 'p', 'k', 'k']
const lessonButtons = lessons.map((lesson, group) => {
  const button = document.createElement('button')
  button.type = 'button'
  const picture = document.createElement('span')
  picture.className = 'lesson-picture'
  picture.setAttribute('aria-hidden', 'true')
  picture.innerHTML = pieceArt('w', lessonPieces[group])
  picture.classList.toggle('check-picture', lesson.name === 'check')
  picture.classList.toggle('mate-picture', lesson.name === 'mate')
  const star = document.createElement('span')
  star.className = 'lesson-star'
  star.setAttribute('aria-hidden', 'true')
  star.textContent = '★'
  button.append(picture, star)
  button.addEventListener('click', () => {
    if (tasks[indices.learn].group === group) return
    const first = tasks.findIndex(task => task.group === group)
    const unfinished = tasks.findIndex((task, index) => task.group === group && !practiceSolved('learn', index))
    openPractice('learn', unfinished === -1 ? first : unfinished)
  })
  lessonRow.append(button)
  return button
})

function practiceSolved(kind: 'learn' | 'puzzles', index: number): boolean {
  return progress.solved.has(kind + '-' + index)
}

function lastPractice(kind: 'learn' | 'puzzles'): boolean {
  return indices[kind] === (kind === 'learn' ? tasks.length : puzzles.length) - 1
}

function tell(primary: TextKey, saying?: Saying, secondary?: TextKey): void {
  message = secondary ? [primary, secondary] : [primary]
  proverb = saying
}

function replaceOptions(select: HTMLSelectElement, options: [string, string][], value: string): void {
  select.replaceChildren(...options.map(([key, label]) => new Option(label, key)))
  select.value = value
}

function renderControls(): void {
  document.documentElement.lang = progress.language
  document.title = element('title').textContent = translate('title')
  element('languages').setAttribute('aria-label', translate('language'))
  for (const button of languageButtons) {
    button.textContent = translate(button.dataset.lang === 'en' ? 'english' : 'kiswahili')
    button.setAttribute('aria-pressed', String(button.dataset.lang === progress.language))
  }
  for (const button of modeButtons) {
    const key = button.dataset.mode as Mode
    button.textContent = translate(key)
    button.setAttribute('aria-pressed', String(key === mode))
  }
  element('practice-options').hidden = mode === 'play'
  element('game-options').hidden = mode !== 'play'
  lessonRow.hidden = taskDots.hidden = mode !== 'learn'
  positionSelect.hidden = mode !== 'puzzles'
  if (mode === 'learn') {
    const group = tasks[indices.learn].group
    const solved = tasks.filter((task, index) => task.group === group && practiceSolved('learn', index))
    lessonRow.setAttribute('aria-label', translate('lesson'))
    for (const [index, button] of lessonButtons.entries()) {
      const complete = tasks.every((task, i) => task.group !== index || practiceSolved('learn', i))
      button.setAttribute('aria-label', translate(lessons[index].name))
      button.setAttribute('aria-pressed', String(index === group))
      button.querySelector<HTMLElement>('.lesson-star')!.hidden = !complete
      if (complete) button.setAttribute('aria-description', translate('solved'))
      else button.removeAttribute('aria-description')
    }
    for (const [step, dot] of [...taskDots.children].entries()) {
      dot.classList.toggle('filled', solved.some(task => task.step === step))
    }
    taskDots.setAttribute('aria-label', translate('tasksDone') + ' ' + solved.length + ' / ' + taskDots.childElementCount)
  } else if (mode === 'puzzles') {
    positionSelect.setAttribute('aria-label', translate('puzzle'))
    replaceOptions(positionSelect, puzzles.map((_, index) => [
      String(index), (index + 1) + ' / ' + puzzles.length + (practiceSolved('puzzles', index) ? ' ★' : ''),
    ]), String(indices.puzzles))
  }
  sideSelect.setAttribute('aria-label', translate('side'))
  levelSelect.setAttribute('aria-label', translate('level'))
  replaceOptions(sideSelect, [['w', translate('white')], ['b', translate('black')]], side)
  replaceOptions(levelSelect, ['easy', 'middle', 'hard'].map(key => [key, translate(key as Level)]), level)
  nextButton.textContent = translate('next')
  for (const button of [gameHint, hintButton]) button.textContent = translate('hint')
  againButton.textContent = translate('again')
  undoButton.textContent = translate('undo')
  element('clear').textContent = translate('clear')
  promotion.setAttribute('aria-label', translate('promote'))
  for (const button of promoteOptions.querySelectorAll('button')) {
    button.setAttribute('aria-label', translate(pieceName[button.value as PieceSymbol]))
  }
}

function render(): void {
  const learning = mode !== 'play'
  const active = learning ? practice.game : game
  const ready = learning ? !practice.done : !thinking && !game.isGameOver()
  againButton.classList.toggle('primary', !learning && !thinking && !ready)
  const legal = ready && selected ? active.moves({ square: selected, verbose: true }).map(move => move.to) : []
  board.render({ game: active, selected, legal, hint, translate, language: progress.language,
    side: learning ? 'w' : side,
    guide: learning && !practice.done ? practice.from : undefined,
    targets: learning && !practice.done ? practice.stars : [],
  })
  const status = progress.language === 'sw' && message[0] === 'stalemate' && message[1] === 'tryHint'
    ? swStalemateWithHint + ' ' + sw.tryHint
    : message.map(translate).join(' ')
  const messageElement = element('message')
  if (messageElement.textContent !== status) messageElement.textContent = status
  const saying = element('saying')
  const meaning = element('meaning')
  saying.hidden = !proverb
  meaning.hidden = !proverb || progress.language === 'sw'
  if (proverb) {
    if (saying.textContent !== sayings[proverb]) saying.textContent = sayings[proverb]
    meaning.lang = 'en'
    if (meaning.textContent !== en[proverb]) meaning.textContent = en[proverb]
  }
  hintButton.classList.toggle('offered', offered && !practice.done)
  hintButton.setAttribute('aria-disabled', String(practice.done))
  const solved = mode !== 'play' && practiceSolved(mode, indices[mode])
  nextButton.classList.toggle('primary', solved)
  nextButton.disabled = mode !== 'play' && lastPractice(mode) && !solved
  gameHint.setAttribute('aria-disabled', String(!ready || learning))
  undoButton.setAttribute('aria-disabled', String(!canUndoTurn(game, side)))
}

function printLesson(): void {
  frame.classList.remove('printing')
  void frame.offsetWidth
  frame.classList.add('printing')
}

function openPractice(next: 'learn' | 'puzzles', index = indices[next]): void {
  stopComputer()
  mode = next
  indices[next] = index
  practice = new Practice(next === 'learn' ? tasks[index].position : puzzles[index])
  selected = hint = undefined
  offered = false
  frame.classList.remove('printing')
  tell(practice.position.prompt)
  renderControls()
  render()
}

function wrong(reason: TextKey, counted = false): void {
  if (mode !== 'play') {
    if (!counted) practice.wrong++
    offered = practice.wrong >= 2
  }
  hint = undefined
  tell(reason, undefined, offered ? 'tryHint' : undefined)
  render()
}

function tap(square: Square): void {
  const active = mode === 'play' ? game : practice.game
  if (!canMove()) return
  if (selected === square) {
    selected = undefined
    render()
  } else if (active.get(square)?.color === active.turn()) {
    selected = square
    render()
  } else if (selected) moveBetween(selected, square)
}

function canMove(): boolean {
  return !promotion.open && (mode === 'play'
    ? !thinking && game.turn() === side && !game.isGameOver()
    : !practice.done)
}

function moveBetween(from: Square, to: Square): void {
  if (!canMove()) return
  const active = mode === 'play' ? game : practice.game
  if (active.get(from)?.color !== active.turn()) return
  if (mode === 'play') stopComputer()
  selected = from
  const moves = active.moves({ square: from, verbose: true }).filter(move => move.to === to)
  if (!moves.length) {
    wrong(active.isCheck() ? 'inCheck' : 'illegal')
    return
  }
  if (moves.length > 1) {
    promotionMoves = moves
    promotionFrom = document.querySelector<HTMLButtonElement>(`[data-square="${from}"]`) ?? undefined
    promoteOptions.replaceChildren(...moves.map(move => {
      const type = move.promotion!
      const button = document.createElement('button')
      button.value = type
      button.innerHTML = pieceArt(move.color, type)
      button.setAttribute('aria-label', translate(pieceName[type]))
      if (hint === moveKey(move)) {
        button.classList.add('offered')
        button.setAttribute('aria-description', translate('hint'))
        button.append(translate(pieceName[type]))
      }
      return button
    }))
    promotion.returnValue = ''
    promotion.showModal()
    return
  }
  commitMove(moves[0])
}

function containsPoint(element: HTMLElement, x: number, y: number): boolean {
  const { left, right, top, bottom } = element.getBoundingClientRect()
  return x >= left && x < right && y >= top && y < bottom
}

promotion.addEventListener('touchend', event => {
  const { clientX, clientY } = event.changedTouches[0]
  if (containsPoint(promoteOptions, clientX, clientY)) return
  // A browser can retarget a tap in the padding to a nearby promotion button.
  event.preventDefault()
  if (!containsPoint(promotion, clientX, clientY)) promotion.close('')
}, { passive: false })

promotion.addEventListener('click', event => {
  if (event.target === promotion && !containsPoint(promotion, event.clientX, event.clientY)) promotion.close('')
})

promotion.addEventListener('close', () => {
  const move = promotionMoves.find(candidate => candidate.promotion === promotion.returnValue)
  const restore = promotionFrom
  promotionMoves = []
  promotionFrom = undefined
  restore?.focus()
  if (move) commitMove(move)
})

function commitMove(move: Move): void {
  if (mode === 'play') {
    mayHurry = performance.now() - turnBegan < 1000
    applyMove(game, move)
    selected = hint = undefined
    if (!gameStatus()) scheduleComputer()
  } else {
    const reason = practice.tryMove(move)
    if (reason) {
      wrong(reason, true)
      return
    }
    selected = hint = undefined
    offered = false
    if (!practice.done) tell('nextStar')
    else {
      const index = indices[mode]
      const id = mode + '-' + index
      const alreadySolved = progress.solved.has(id)
      progress.solved.add(id)
      progress.save()
      if (mode === 'learn') {
        const group = tasks[index].group
        const complete = lessons[group].tasks.every((_, step) => progress.solved.has('learn-' + (group * 3 + step)))
        if (complete && !alreadySolved) {
          tell('lessonDone', lessons[group].saying)
          printLesson()
        } else tell('taskDone', practice.position.goal === 'mate' ? 'clever' : undefined)
      } else {
        const complete = puzzles.every((_, i) => progress.solved.has('puzzles-' + i))
        tell(complete ? 'puzzleDone' : 'taskDone', practice.position.goal === 'mate' ? 'clever' : undefined)
      }
      renderControls()
    }
  }
  render()
  board.slide(move.from, move.to)
}

function gameStatus(saying?: Saying): boolean {
  if (game.isCheckmate()) {
    const won = game.turn() !== side
    tell('mateAlert', won ? 'clever' : 'accept', won ? 'won' : 'lost')
    return true
  }
  if (game.isDraw()) {
    tell('draw', 'patient')
    return true
  }
  tell(game.isCheck() ? 'checkAlert' : 'yourTurn', saying)
  return false
}

function stopComputer(): void {
  analysis?.abort()
  analysis = undefined
  if (timer !== undefined) window.clearTimeout(timer)
  timer = undefined
  thinking = false
}

function scheduleComputer(): void {
  thinking = true
  tell(game.isCheck() ? 'checkAlert' : 'thinking')
  timer = window.setTimeout(async () => {
    timer = undefined
    const request = analysis = new AbortController()
    const reply = await think(game, level, request.signal)
    if (request.signal.aborted) return
    analysis = undefined
    thinking = false
    if (reply) applyMove(game, reply)
    gameStatus(mayHurry && reply?.captured ? 'hurry' : undefined)
    mayHurry = false
    turnBegan = performance.now()
    render()
    if (reply) board.slide(reply.from, reply.to)
  }, 170)
}

function startGame(): void {
  openGame(true)
}

function openGame(restart = false): void {
  stopComputer()
  if (restart || game.isGameOver()) {
    game.reset()
    mayHurry = false
  }
  mode = 'play'
  selected = hint = undefined
  offered = false
  turnBegan = performance.now()
  frame.classList.remove('printing')
  if (game.turn() !== side) scheduleComputer()
  else gameStatus()
  renderControls()
  render()
}

for (const button of languageButtons) button.addEventListener('click', () => {
  progress.language = button.dataset.lang === 'sw' ? 'sw' : 'en'
  progress.save()
  renderControls()
  render()
})
for (const button of modeButtons) button.addEventListener('click', () => {
  const next = button.dataset.mode as Mode
  if (next === mode) return
  if (next === 'play') openGame()
  else openPractice(next)
})
positionSelect.addEventListener('change', () => {
  if (mode === 'puzzles') openPractice(mode, Number(positionSelect.value))
})
nextButton.addEventListener('click', () => {
  if (mode === 'play') return
  if (!lastPractice(mode)) openPractice(mode, indices[mode] + 1)
  else if (mode === 'learn') openPractice('puzzles', 0)
  else {
    openGame()
    document.querySelector<HTMLButtonElement>('[data-mode="play"]')?.focus()
  }
})
hintButton.addEventListener('click', () => {
  if (practice.done || mode === 'play') return
  hint = practice.hint()
  tell(practice.position.hint, 'ask')
  render()
})
gameHint.addEventListener('click', async () => {
  if (mode !== 'play' || !canMove()) return
  stopComputer()
  const request = analysis = new AbortController()
  const move = await think(game, 'middle', request.signal)
  if (request.signal.aborted) return
  analysis = undefined
  if (!move) return
  hint = moveKey(move)
  tell(game.isCheck() ? 'checkAlert' : 'yourTurn', 'ask')
  render()
})
sideSelect.addEventListener('change', () => {
  side = sideSelect.value === 'b' ? 'b' : 'w'
  startGame()
})
levelSelect.addEventListener('change', () => {
  level = levelSelect.value as Level
})
againButton.addEventListener('click', startGame)
undoButton.addEventListener('click', () => {
  if (mode !== 'play' || !undoTurn(game, side).length) return
  stopComputer()
  selected = hint = undefined
  mayHurry = false
  turnBegan = performance.now()
  gameStatus()
  render()
})
element('clear').addEventListener('click', () => {
  if (!window.confirm(translate('resetQuestion'))) return
  stopComputer()
  game.reset()
  side = 'w'
  level = 'easy'
  mayHurry = false
  progress.clear()
  indices.puzzles = 0
  openPractice('learn', 0)
  tell('progressCleared', undefined, practice.position.prompt)
  render()
})

renderControls()
render()

if ((location.protocol === 'https:' || location.protocol === 'http:') && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').catch(() => { /* The live page still works. */ })
}
