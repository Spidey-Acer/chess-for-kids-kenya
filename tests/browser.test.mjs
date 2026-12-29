import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { chromium } from 'playwright-core'
import { Chess } from 'chess.js'
import { ordered } from '../src/engine.ts'
import { moveKey, lessons } from '../src/positions.ts'
import { en, sw } from '../src/strings.ts'
import { puzzles } from '../src/puzzles.ts'

const standalone = new URL('../docs/chess-for-kids-kenya.html', import.meta.url)
const site = new URL('../docs/', import.meta.url)
const shots = process.env.SHOTS // A folder for pictures of the page. Without it, none are taken.
const probe = 'http://127.0.0.1:1/csp-probe'
const types = {
  'index.html': 'text/html; charset=utf-8', 'sw.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
}

async function localSite() {
  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url, 'http://127.0.0.1').pathname
    if (pathname === '/kenya/index.html') {
      response.writeHead(302, { Location: './' }).end()
      return
    }
    const file = pathname === '/kenya/' ? 'index.html' : pathname.replace(/^\/kenya\//, '')
    if (!Object.hasOwn(types, file)) {
      response.writeHead(404).end()
      return
    }
    try {
      const body = await readFile(new URL(file, site))
      response.writeHead(200, { 'Content-Type': types[file] }).end(body)
    } catch {
      response.writeHead(500).end()
    }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  return { server, url: 'http://127.0.0.1:' + server.address().port + '/kenya/' }
}

const square = (page, name) => page.locator('[data-square="' + name + '"]')
const rookOn = (page, name) => square(page, name).locator('.piece').count()
const status = page => page.locator('#message').textContent()

async function input(page, target, touch) {
  if (touch) await target.tap()
  else {
    await target.focus()
    await page.keyboard.press('Enter')
  }
}

async function keyboardSquare(page, name) {
  const squares = await page.locator('#board [data-square]').evaluateAll(nodes => nodes.map(node => node.dataset.square))
  const current = await page.locator('#board button:focus').getAttribute('data-square')
  const start = squares.indexOf(current)
  const end = squares.indexOf(name)
  assert.ok(start >= 0 && end >= 0)
  const dx = end % 8 - start % 8
  const dy = Math.floor(end / 8) - Math.floor(start / 8)
  for (let i = 0; i < Math.abs(dx); i++) await page.keyboard.press(dx < 0 ? 'ArrowLeft' : 'ArrowRight')
  for (let i = 0; i < Math.abs(dy); i++) await page.keyboard.press(dy < 0 ? 'ArrowUp' : 'ArrowDown')
  await page.keyboard.press('Enter')
}

async function move(page, from, to, touch) {
  if (touch) {
    await square(page, from).tap()
    await square(page, to).tap()
  } else {
    if (await page.locator('#board button:focus').count() === 0) {
      await page.locator('button[data-lang="sw"]').focus()
      await page.keyboard.press('Tab')
    }
    await keyboardSquare(page, from)
    await keyboardSquare(page, to)
  }
}

async function drag(page, from, to, touch, context) {
  const point = async name => {
    const box = await square(page, name).boundingBox()
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  }
  const a = await point(from)
  const b = await point(to)
  if (touch) {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [a] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [b] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await cdp.detach()
  } else {
    await page.mouse.move(a.x, a.y)
    await page.mouse.down()
    await page.mouse.move(b.x, b.y, { steps: 5 })
    await page.mouse.up()
  }
}

async function screenshot(page, touch, state) {
  if (!shots) return
  await mkdir(shots, { recursive: true })
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(300) // Let the browser's touch highlight fade.
  await page.screenshot({ animations: 'disabled',
    path: join(shots, (touch ? 'phone-' : 'desktop-') + state + '.png') })
}

function assertCleanPage(errors, requests, address) {
  assert.deepEqual(errors, [])
  assert.deepEqual(requests.filter(url => /^https?:/.test(url) && (!address || !url.startsWith(address))), [])
}

async function assertCsp(page) {
  const result = await page.evaluate(async url => {
    const violation = new Promise(resolve => {
      document.addEventListener('securitypolicyviolation', event => resolve({
        directive: event.effectiveDirective, blocked: event.blockedURI, disposition: event.disposition,
      }), { once: true })
    })
    const refused = await fetch(url).then(() => false, error => error instanceof TypeError)
    const event = await Promise.race([violation, new Promise(resolve => setTimeout(resolve, 1000))])
    return { refused, event }
  }, probe)
  assert.equal(result.refused, true)
  assert.equal(result.event?.directive, 'connect-src')
  assert.equal(result.event.disposition, 'enforce')
  assert.ok(result.event.blocked.startsWith(new URL(probe).origin))
}

async function assertPiecesFillSquares(page) {
  const boxes = await page.locator('#board .piece svg').evaluateAll(pieces => pieces.map(svg => {
    const square = svg.closest('.square').getBoundingClientRect()
    const pathBox = svg.getBBox()
    const screen = svg.getScreenCTM()
    const topLeft = new DOMPoint(pathBox.x, pathBox.y).matrixTransform(screen)
    const bottomRight = new DOMPoint(pathBox.x + pathBox.width, pathBox.y + pathBox.height).matrixTransform(screen)
    const drawn = [topLeft.x - square.x, topLeft.y - square.y, bottomRight.x - topLeft.x, bottomRight.y - topLeft.y]
    return {
      square: svg.closest('.square').dataset.square,
      drawn: drawn.map(length => length / square.width),
      expected: [0.04 + pathBox.x * 0.92 / 45, 0.04 + pathBox.y * 0.92 / 45,
        pathBox.width * 0.92 / 45, pathBox.height * 0.92 / 45],
    }
  }))
  assert.equal(boxes.length, 32)
  for (const { square, drawn, expected } of boxes) {
    for (const [index, length] of drawn.entries()) {
      assert.ok(Math.abs(length - expected[index]) < 0.002,
        `${square} drawn box ${drawn} should match ${expected}`)
    }
  }
}

async function assertPhoneFits(page) {
  assert.deepEqual(await page.evaluate(() => [
    document.documentElement.scrollWidth, document.documentElement.scrollHeight,
  ]), [360, 640])
}

test('Edge checks both builds for CSP, piece sizing, progression, touch, keyboard and offline reloads', { timeout: 120_000 }, async t => {
  assert.ok(existsSync(standalone), 'Run npm run build before browser tests.')
  const { server, url } = await localSite()
  t.after(() => new Promise(resolve => server.close(resolve)))
  for (const hosted of [false, true]) for (const touch of [true, false]) {
    const name = (hosted ? 'static site' : 'standalone file') + (touch ? ' at 360 × 640 by touch' : ' at 1280 × 800 by keyboard')
    await t.test(name, async () => {
      const profile = await mkdtemp(join(tmpdir(), 'chess-edge-'))
      let context
      try {
        context = await chromium.launchPersistentContext(profile, {
          channel: 'msedge', headless: true, timeout: 10_000,
          viewport: touch ? { width: 360, height: 640 } : { width: 1280, height: 800 },
          hasTouch: touch, isMobile: touch, offline: !hosted,
          args: ['--disable-background-networking', '--no-first-run'],
        })
        context.setDefaultTimeout(6_000)
        const page = context.pages()[0]
        const errors = []
        const requests = []
        page.on('pageerror', error => errors.push(error.message))
        page.on('console', entry => {
          if (entry.type() === 'error' && !entry.text().includes(probe)) errors.push(entry.text())
        })
        context.on('request', request => requests.push(request.url()))
        await context.route(/^https?:/, route => {
          if (hosted && route.request().url().startsWith(url)) return route.continue()
          return route.abort()
        })

        const href = hosted ? url : standalone.href
        await page.goto(href)
        await page.locator('#board button').first().waitFor()
        await page.evaluate(() => document.fonts.ready.then(() => undefined))
        assert.match(await status(page), /Tap the rook/)
        await assertCsp(page)
        const lessonButtons = page.locator('#lesson-row button')
        assert.deepEqual(await lessonButtons.evaluateAll(buttons => buttons.map(button => button.getAttribute('aria-label'))),
          ['Rook', 'Bishop', 'Queen', 'King', 'Knight', 'Pawn', 'Check', 'Checkmate'])
        for (const [index, button] of (await lessonButtons.all()).entries()) {
          const a = await button.boundingBox()
          const b = await page.locator('#board button').nth(index).boundingBox()
          assert.ok(Math.abs(a.x - b.x) < 0.02 && Math.abs(a.width - b.width) < 0.02)
        }
        assert.equal(await page.locator('#task-dots .filled').count(), 0)
        assert.equal(await page.locator('#clear').evaluate(button => getComputedStyle(button).textDecorationLine), 'none')
        if (touch) await assertPhoneFits(page)
        else assert.equal(await page.locator('#message').evaluate(node => getComputedStyle(node).fontSize), '34px')
        if (hosted) await screenshot(page, touch, 'first-task')
        if (hosted && touch) {
          await input(page, page.locator('[data-lang="sw"]'), touch)
          await assertPhoneFits(page)
          await screenshot(page, touch, 'first-task-kiswahili')
          await input(page, page.locator('[data-lang="en"]'), touch)
        }

        await move(page, 'a1', 'a2', touch)
        assert.equal(await rookOn(page, 'a1'), 1)
        assert.equal(await rookOn(page, 'a2'), 0)
        assert.match(await status(page), /Land on a star/)
        // Selection stays on the rook after a rejected move.
        if (touch) await square(page, 'a2').tap()
        else await page.keyboard.press('Enter')
        assert.match(await status(page), /Try Hint/)
        if (touch) await assertPhoneFits(page)
        await input(page, page.locator('#hint'), touch)
        assert.equal(await page.locator('[data-square="a4"].hint-square').count(), 1)

        const before = await page.locator('#board').innerHTML()
        await input(page, page.locator('[data-lang="sw"]'), touch)
        assert.equal(await page.locator('html').getAttribute('lang'), 'sw')
        assert.equal(await square(page, 'a1').getAttribute('aria-label'), 'a1, Ngome nyeupe')
        assert.equal(await page.locator('[data-square="a4"].hint-square').count(), 1)
        assert.equal(await rookOn(page, 'a1'), 1)
        assert.notEqual(await page.locator('#board').innerHTML(), before)
        await input(page, page.locator('[data-lang="en"]'), touch)
        // Toggle off the selection from the failed move before replaying a complete gesture.
        if (touch) await square(page, 'a1').tap()
        else {
          await page.locator('[data-lang="sw"]').focus()
          await page.keyboard.press('Tab')
          await keyboardSquare(page, 'a1')
        }
        await move(page, 'a1', 'a4', touch)
        assert.equal(await rookOn(page, 'a4'), 1)
        assert.match(await status(page), /You did it/)

        if (hosted) {
          await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
          await page.waitForFunction(() => Boolean(navigator.serviceWorker.controller))
          assert.equal(await page.evaluate(async url => Boolean(await caches.match(url)), url), true,
            'The service worker caches the folder URL on a host that redirects index.html')
          await context.setOffline(true)
          await page.goto(url + 'index.html')
          assert.match(await status(page), /Tap the rook/)
        }
        await page.reload()
        assert.equal(await page.locator('#task-dots .filled').count(), 1)
        assert.match(await status(page), /Tap the rook/)
        await input(page, page.locator('#next'), touch)
        for (const play of lessons[0].tasks[1].answers[0].split(' ')) await move(page, play.slice(0, 2), play.slice(2), touch)
        await input(page, page.locator('#next'), touch)
        await move(page, 'd1', 'd5', touch)
        assert.match(await status(page), /Lesson done/)
        assert.equal(await page.locator('#task-dots .filled').count(), 3)
        assert.equal(await lessonButtons.first().locator('.lesson-star:visible').count(), 1)
        const color = locator => locator.evaluate(node => getComputedStyle(node).backgroundColor)
        assert.equal(await color(page.locator('#next')), 'rgb(196, 18, 47)')
        assert.equal(await color(page.locator('[data-mode="learn"]')), 'rgb(255, 194, 32)')
        assert.equal(await color(lessonButtons.first()), 'rgb(255, 194, 32)')
        assert.equal(await page.locator('#saying').textContent(), 'Haba na haba hujaza kibaba.')
        await page.waitForFunction(() => document.getAnimations().every(animation => animation.playState === 'finished'))
        if (touch) await assertPhoneFits(page)
        if (hosted) await screenshot(page, touch, 'finished-lesson')

        await input(page, lessonButtons.nth(5), touch)
        for (const [step, task] of lessons[5].tasks.entries()) {
          const play = task.answers[0]
          await move(page, play.slice(0, 2), play.slice(2, 4), touch)
          if (play.length === 5) {
            await input(page, page.locator('#promote-options').getByRole('button', { name: 'Queen' }), touch)
            await page.getByText('Lesson done.', { exact: true }).waitFor()
          }
          if (step < 2) await input(page, page.locator('#next'), touch)
        }
        assert.match(await status(page), /Lesson done/)

        await input(page, lessonButtons.nth(6), touch)
        for (const [step, task] of lessons[6].tasks.entries()) {
          const play = task.answers[0]
          await move(page, play.slice(0, 2), play.slice(2, 4), touch)
          if (step < 2) await input(page, page.locator('#next'), touch)
        }
        assert.match(await status(page), /Lesson done/)
        if (touch) await assertPhoneFits(page)

        await input(page, lessonButtons.last(), touch)
        for (const [step, task] of lessons.at(-1).tasks.entries()) {
          for (const play of task.answers[0].split(' ')) await move(page, play.slice(0, 2), play.slice(2, 4), touch)
          assert.equal(await page.locator('#task-dots .filled').count(), step + 1)
          await input(page, page.locator('#next'), touch)
        }
        await page.locator('[data-mode="puzzles"][aria-pressed="true"]').waitFor()
        assert.equal(await lessonButtons.first().isVisible(), false)
        assert.equal(await page.locator('#task-dots').isVisible(), false)
        assert.equal(await page.locator('#board button').first().getAttribute('data-square'), 'a8')
        assert.match(await status(page), /free piece/)
        assert.equal(await page.locator('#position option:checked').textContent(), '1 / 36')
        if (touch) await assertPhoneFits(page)
        if (hosted) await screenshot(page, touch, 'puzzle')
        const puzzle = puzzles[0].answers[0]
        await move(page, puzzle.slice(0, 2), puzzle.slice(2), touch)
        assert.match(await status(page), /You did it/)
        assert.equal(await page.locator('#position option:checked').textContent(), '1 / 36 ★')

        await page.locator('#position').selectOption(String(puzzles.length - 1))
        const lastPuzzle = puzzles.at(-1).answers[0]
        await move(page, lastPuzzle.slice(0, 2), lastPuzzle.slice(2, 4), touch)
        assert.equal(await color(page.locator('#next')), 'rgb(196, 18, 47)')
        await input(page, page.locator('#next'), touch)
        await page.locator('[data-mode="play"][aria-pressed="true"]').waitFor()
        assert.match(await status(page), /Your turn/)
        await assertPiecesFillSquares(page)
        if (touch) await assertPhoneFits(page)
        if (hosted) await screenshot(page, touch, 'game')
        await page.locator('#side').selectOption('b')
        await page.waitForFunction(() => document.querySelector('#message').textContent === 'Your turn.')
        assert.equal(await page.locator('#board button').first().getAttribute('data-square'), 'h1')
        await page.locator('#side').selectOption('w')
        await page.locator('#level').selectOption('hard')
        await move(page, 'e2', 'e4', touch)
        await page.waitForFunction(() => document.querySelector('#message').textContent === 'Your turn.')
        await input(page, page.locator('#undo'), touch)
        assert.equal(await rookOn(page, 'e2'), 1)
        assert.equal(await rookOn(page, 'e4'), 0)

        await page.locator('#level').selectOption('easy')
        const opening = new Chess()
        opening.move('f3')
        const replies = ordered(opening.moves({ verbose: true }))
        const e5 = replies.findIndex(reply => moveKey(reply) === 'e7e5')
        await page.evaluate(random => { Math.random = () => random }, (e5 + 0.5) / replies.length)
        await move(page, 'f2', 'f3', touch)
        await page.waitForFunction(() => document.querySelector('[data-square="e5"] .piece'))
        await page.evaluate(() => { Math.random = () => 0 })
        await move(page, 'g2', 'g4', touch)
        await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Checkmate!'))
        assert.match(await status(page), /computer won/)
        assert.equal(await page.locator('#saying').textContent(), 'Asiyekubali kushindwa si mshindani.')
        if (touch) await assertPhoneFits(page)
        await input(page, page.locator('#undo'), touch)
        assert.equal(await rookOn(page, 'g2'), 1)
        await input(page, page.locator('#undo'), touch)
        assert.equal(await rookOn(page, 'f2'), 1)
        await input(page, page.locator('#again'), touch)
        assert.match(await status(page), /Your turn/)

        await input(page, page.locator('[data-lang="sw"]'), touch)
        await page.reload()
        assert.equal(await page.locator('html').getAttribute('lang'), 'sw')
        page.once('dialog', dialog => dialog.accept())
        await input(page, page.locator('#clear'), touch)
        assert.equal(await page.locator('html').getAttribute('lang'), 'en')
        assert.equal(await page.locator('#task-dots .filled').count(), 0)
        assert.equal(await lessonButtons.first().locator('.lesson-star:visible').count(), 0)
        if (touch) {
          await page.setViewportSize({ width: 320, height: 640 })
          await page.emulateMedia({ reducedMotion: 'reduce' })
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320)
        }
        await drag(page, 'a1', 'a4', touch, context)
        assert.match(await status(page), /You did it/)
        if (touch) assert.equal(await page.evaluate(() => document.getAnimations().length), 0)
        assertCleanPage(errors, requests, hosted ? url : undefined)
      } finally {
        await context?.close()
        await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
      }
    })
  }
})

test('Edge regression checks by touch', { timeout: 60_000 }, async t => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true, timeout: 10_000,
    args: ['--disable-background-networking', '--no-first-run'] })
  t.after(() => browser.close())

  async function phone(width, height, run) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: true, offline: true })
    try {
      context.setDefaultTimeout(3_000)
      const page = await context.newPage()
      await page.goto(standalone.href)
      await page.evaluate(() => document.fonts.ready.then(() => undefined))
      await run(page, context)
    } finally {
      await context.close()
    }
  }

  await t.test('a shaky touch that ends on the starting square selects the piece', () => phone(360, 640, async (page, context) => {
    const box = await square(page, 'a1').boundingBox()
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    const cdp = await context.newCDPSession(page)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...point, x: point.x + 10 }] })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    assert.equal(await square(page, 'a1').getAttribute('aria-pressed'), 'true')
    await square(page, 'a4').tap()
    assert.match(await status(page), /You did it/)
  }))

  await t.test('Play resumes through Learn and Puzzles and takes a pending computer turn', () => phone(360, 640, async page => {
    await page.evaluate(() => { Math.random = () => 0 })
    await page.locator('[data-mode="play"]').tap()
    await page.locator('#side').selectOption('b')
    await square(page, 'a3').locator('.piece').waitFor()
    await square(page, 'e7').tap()
    await page.evaluate(() => {
      document.querySelector('[data-square="e5"]').click()
      document.querySelector('[data-mode="learn"]').click()
    })
    await page.locator('[data-mode="play"]').tap()
    assert.equal(await page.locator('#side').inputValue(), 'b')
    assert.equal(await square(page, 'e5').getAttribute('aria-label'), 'e5, Black pawn')
    await page.getByText('Your turn.', { exact: true }).waitFor()
    const resumed = await page.locator('#board').innerHTML()
    await page.locator('[data-mode="puzzles"]').tap()
    await page.locator('[data-mode="play"]').tap()
    assert.equal(await page.locator('#board').innerHTML(), resumed)
    await page.locator('#again').tap()
    await square(page, 'a3').locator('.piece').waitFor()
    assert.equal(await rookOn(page, 'e7'), 1)
    assert.equal(await rookOn(page, 'e5'), 0)
  }))

  await t.test('Play Hint marks the mating promotion in the dialog', () => phone(360, 640, async page => {
    await page.evaluate(() => { Math.random = () => 0.99 })
    await page.locator('[data-mode=play]').tap()
    // Easy replies b5, b4, Bb7, Qc8. Now bxc8=Q mates.
    for (const [from, to] of [['a2','a4'], ['a4','a5'], ['a5','a6'], ['a6','b7']]) {
      await move(page, from, to, true)
      await page.getByText('Your turn.', { exact: true }).waitFor()
    }
    await page.locator('#game-hint').tap()
    await page.locator('[data-square=c8].hint-square').waitFor()
    await move(page, 'b7', 'c8', true)
    const choice = page.locator('#promotion button.offered')
    assert.equal(await choice.count(), 1)
    assert.equal(await choice.getAttribute('aria-label'), 'Queen')
    assert.equal(await choice.textContent(), 'Queen')
    assert.equal(await choice.getAttribute('aria-description'), 'Hint')
    await choice.tap()
    await page.getByText(/You won/).waitFor()
  }))

  await t.test('touching the promotion border keeps it open and touching the backdrop cancels the move', () => phone(360, 640, async page => {
    await page.locator('#lesson-row button').nth(5).tap()
    for (const task of lessons[5].tasks.slice(0, 2)) {
      const play = task.answers[0]
      await move(page, play.slice(0, 2), play.slice(2, 4), true)
      await page.locator('#next').tap()
    }
    const play = lessons[5].tasks[2].answers[0]
    const from = play.slice(0, 2)
    const to = play.slice(2, 4)
    await move(page, from, to, true)
    const dialog = page.locator('#promotion')
    const box = await dialog.boundingBox()
    await page.touchscreen.tap(box.x + 1, box.y + box.height / 2)
    assert.equal(await dialog.isVisible(), true)
    await page.touchscreen.tap(box.x - 5, box.y + box.height / 2)
    assert.equal(await dialog.isVisible(), false)
    assert.equal(await rookOn(page, from), 1)
    assert.equal(await rookOn(page, to), 0)
    await square(page, to).tap()
    await dialog.getByRole('button', { name: 'Queen' }).tap()
    await page.getByText('Lesson done.', { exact: true }).waitFor()
  }))

  for (const [width, height] of [[640, 360], [915, 412]]) {
    await t.test(`board, message and controls fit in landscape at ${width} × ${height}`, () => phone(width, height, async (page, context) => {
      for (const language of ['en', 'sw']) {
        await page.locator(`[data-lang="${language}"]`).tap()
        for (const [mode, state] of [['learn', 'first-task'], ['puzzles', 'puzzle'], ['play', 'game']]) {
          await page.locator(`[data-mode="${mode}"]`).tap()
          const board = await page.locator('.board-area').boundingBox()
          const message = await page.locator('#message').boundingBox()
          assert.ok(board.y >= 0 && board.y + board.height <= height, `${language} ${mode} board and lesson pictures`)
          assert.ok(message.x >= board.x + board.width, `${language} ${mode} message beside the board`)
          assert.deepEqual(await page.evaluate(() => [
            document.documentElement.scrollWidth, document.documentElement.scrollHeight,
          ]), [width, height], `${language} ${mode} viewport`)
          for (const control of await page.locator('main :is(button, select):visible').all()) {
            const { x, y, width: w, height: h } = await control.boundingBox()
            assert.ok(x >= 0 && y >= 0 && x + w <= width && y + h <= height)
          }
          if (language === 'en') await screenshot(page, true, `${width}x${height}-${state}`)
        }
      }
      await page.locator('[data-lang="en"]').tap()
      await page.locator('[data-mode="learn"]').tap()
      await drag(page, 'a1', 'a4', true, context)
      assert.match(await status(page), /You did it/)
      assert.equal(await page.evaluate(() => window.scrollY), 0)
    }))
  }

  await t.test('Start again is red only when the game is over', () => phone(360, 640, async page => {
    await page.locator('[data-mode="play"]').tap()
    const again = page.locator('#again')
    const color = () => again.evaluate(node => getComputedStyle(node).backgroundColor)
    assert.equal(await color(), 'rgb(255, 255, 255)')
    const opening = new Chess()
    opening.move('f3')
    const replies = ordered(opening.moves({ verbose: true }))
    const e5 = replies.findIndex(reply => moveKey(reply) === 'e7e5')
    await page.evaluate(random => { Math.random = () => random }, (e5 + 0.5) / replies.length)
    await move(page, 'f2', 'f3', true)
    await square(page, 'e5').locator('.piece').waitFor()
    await page.evaluate(() => { Math.random = () => 0 })
    await move(page, 'g2', 'g4', true)
    await page.getByText(/Checkmate!/).waitFor()
    assert.equal(await color(), 'rgb(196, 18, 47)')
    await screenshot(page, true, '360x640-finished-game')
    await page.locator('[data-mode="learn"]').tap()
    await page.locator('[data-mode="play"]').tap()
    assert.equal(await color(), 'rgb(255, 255, 255)')
    assert.match(await status(page), /Your turn/)
    assert.equal(await rookOn(page, 'f2'), 1)
  }))
})

test('small landscape, clearing games and responsive search', { timeout: 90_000 }, async t => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 480, height: 270 }, hasTouch: true, isMobile: true, offline: true })
  page.setDefaultTimeout(4000)
  await page.goto(standalone.href)
  await page.evaluate(() => document.fonts.ready)
  // Only the 64 board cells scale below 44 px. Count hidden controls
  // when their mode or dialog makes them visible.
  async function checkControls() {
    const bad = await page.evaluate(() => [...document.querySelectorAll('button, select')]
      .filter(el => el.getClientRects().length && !el.matches('#board .square'))
      .filter(el => {
        const r = el.getBoundingClientRect()
        return r.width < 44 || r.height < 44 || r.left < 0 || r.top < 0 ||
          r.right > innerWidth || r.bottom > innerHeight
      }).map(el => el.id || el.outerHTML.slice(0, 60)))
    assert.deepEqual(bad, [])
  }
  await t.test('Kiswahili shows the proverb once without the English gloss', async () => {
    await page.locator('#hint').tap()
    for (const lang of ['sw', 'en']) {
      await page.locator('[data-lang=' + lang + ']').tap()
      assert.equal(await page.locator('#saying').innerText(), 'Kuuliza si ujinga.')
      assert.equal(await page.locator('#meaning').isVisible(), lang === 'en')
      if (lang === 'en') assert.equal(await page.locator('#meaning').innerText(), en.ask)
    }
  })
  await t.test('Swahili prompts, repeat feedback and buttons fit both small screens', async () => {
    await page.locator('[data-lang=sw]').tap()
    for (const [width, height] of [[360, 640], [480, 270]]) {
      const checkFit = width === 360 ? () => assertPhoneFits(page) : checkControls
      await page.setViewportSize({ width, height })
      await page.locator('[data-mode=learn]').tap()
      await page.locator('#lesson-row button').nth(5).tap()
      await page.locator('#next').tap()
      await page.locator('#next').tap()
      assert.equal(await status(page), sw.pawnPromote)
      await checkFit()
      await page.locator('#lesson-row button').last().tap()
      await page.locator('#next').tap()
      await move(page, 'g6', 'f5', true)
      assert.equal(await status(page), sw.stalemate)
      await checkFit()
      await square(page, 'f5').tap()
      assert.match(await status(page), /^Sare \(stalemate\).*check.*Nionyeshe/)
      await checkFit()
      await page.locator('[data-mode=puzzles]').tap()
      await page.locator('#position').selectOption('23')
      await move(page, 'b6', 'b7', true)
      assert.equal(await status(page), sw.checkFirst)
      await checkFit()
      for (const id of ['clear', 'next', 'hint']) {
        assert.ok(await page.locator('#' + id).evaluate(el => el.scrollWidth <= el.clientWidth), id)
      }
      await page.locator('[data-lang=en]').tap()
      assert.equal(await status(page), en.checkFirst)
      await page.locator('[data-lang=sw]').tap()
    }
  })
  await t.test('small landscape keeps the scaled board and 44 px controls beside it', async () => {
    for (const [width,height] of [[480, 270], [533, 320], [568, 320], [599, 400], [600, 270], [600, 400]]) {
      await page.setViewportSize({ width, height })
      for (const lang of ['en','sw']) {
        await page.locator('[data-lang=' + lang + ']').tap()
        for (const mode of ['learn','puzzles','play']) {
          await page.locator('[data-mode=' + mode + ']').tap()
          const board = await page.locator('#board').boundingBox()
          const msg = await page.locator('#message').boundingBox()
          assert.ok(msg.x >= board.x + board.width && board.y + board.height <= height)
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
          const squares = await page.locator('#board .square').evaluateAll(cells =>
            cells.map(cell => {
              const r = cell.getBoundingClientRect()
              return [r.width, r.height]
            }))
          assert.equal(squares.length, 64)
          const size = width === 480 ? 25 : board.width / 8
          for (const cell of squares) assert.deepEqual(cell, [size, size], [width, lang, mode].join(' '))
          await checkControls()
        }
      }
    }
  })
  await t.test('all lesson and puzzle hints with the proverb keep Next on screen', async () => {
    await page.setViewportSize({ width: 480, height: 270 })
    for (const [lang, words] of [['en', en], ['sw', sw]]) {
      await page.locator('[data-lang=' + lang + ']').tap()
      for (const mode of ['learn', 'puzzles']) {
        await page.locator('[data-mode=' + mode + ']').tap()
        if (mode === 'learn') await page.locator('#lesson-row button').first().tap()
        else await page.locator('#position').selectOption('0')
        const positions = mode === 'learn' ? lessons.flatMap(l => l.tasks) : puzzles
        for (const [i, position] of positions.entries()) {
          const [message, width] = await page.evaluate(advance => {
            if (advance) document.querySelector('#next').click()
            document.querySelector('#hint').click()
            return [document.querySelector('#message').textContent, document.documentElement.scrollWidth]
          }, i > 0)
          assert.equal(message, words[position.hint])
          assert.equal(width, 480)
          await checkControls()
        }
      }
    }
  })
  await t.test('the four promotion controls also reach 44 px at 480 × 270', async () => {
    await page.setViewportSize({ width: 480, height: 270 })
    await page.locator('[data-mode=learn]').tap()
    await page.locator('#lesson-row button').nth(5).tap()
    for (const task of lessons[5].tasks) {
      const play = task.answers[0]
      if (play.length === 5) await page.locator('#hint').tap()
      await move(page, play.slice(0, 2), play.slice(2, 4), true)
      if (play.length === 4) await page.locator('#next').tap()
    }
    assert.equal(await page.locator('#promotion button:visible').count(), 4)
    await checkControls()
    const marked = await page.locator('#promotion button.offered').evaluateAll(buttons => buttons.map(b => b.value))
    await page.locator('#promotion button[value=q]').tap()
    assert.deepEqual(marked, [lessons[5].tasks[2].answers[0][4]])
  })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.locator('[data-lang=en]').tap()
  await page.locator('[data-mode=play]').tap()
  await t.test('clear forgets a suspended game only after confirmation', async () => {
    await move(page, 'e2', 'e4', true)
    await page.getByText('Your turn.', { exact: true }).waitFor()
    const questions = []
    page.once('dialog', d => { questions.push(d.message()); return d.dismiss() })
    await page.locator('#clear').tap()
    assert.equal(await rookOn(page, 'e4'), 1)
    await page.locator('[data-mode=learn]').tap()
    await page.locator('[data-lang=sw]').tap()
    page.once('dialog', d => { questions.push(d.message()); return d.accept() })
    await page.locator('#clear').tap()
    await page.locator('[data-mode=play]').tap()
    assert.equal(await rookOn(page, 'e2'), 1)
    assert.equal(await page.locator('#undo').getAttribute('aria-disabled'), 'true')
    assert.match(questions[0], /game/)
    assert.match(questions[1], /mchezo/)
  })
  await t.test('hard reply yields to input under sixfold CPU throttling', async () => {
    await page.locator('#again').tap()
    await page.locator('#level').selectOption('hard')
    const session = await page.context().newCDPSession(page)
    await session.send('Emulation.setCPUThrottlingRate', { rate: 6 })
    const gaps = await page.evaluate(async () => {
      document.querySelector('[data-square=e2]').click()
      document.querySelector('[data-square=e4]').click()
      const gaps = []
      let last = performance.now()
      while (document.querySelector('#message').textContent.includes('thinking')) {
        await new Promise(resolve => setTimeout(resolve, 10))
        gaps.push(performance.now() - last)
        last = performance.now()
      }
      return gaps
    })
    assert.ok(gaps.length > 1 && Math.max(...gaps) < 150, JSON.stringify(gaps))
    assert.ok(gaps.reduce((a, b) => a + b) < 700)
    await session.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    await page.locator('#again').tap()
    // Schedule a take-back just after the 170 ms animation delay.
    const interrupted = await page.evaluate(async () => {
      document.querySelector('[data-square=e2]').click()
      document.querySelector('[data-square=e4]').click()
      await new Promise(resolve => setTimeout(resolve, 185))
      const pending = document.querySelector('#message').textContent.includes('thinking')
      document.querySelector('#undo').click()
      return pending
    })
    assert.ok(interrupted)
    await page.waitForTimeout(350)
    assert.equal(await rookOn(page, 'e2'), 1)
    assert.equal(await page.locator('#undo').getAttribute('aria-disabled'), 'true')
    assert.equal(await page.locator('.occupied').count(), 32)
  })
})
