import { launch, proofName, engine } from './test-browser.mjs'
import axe from 'axe-core'
import { fixture } from '../tests/harness.mjs'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { atomic, home, stamp } from '../src/runtime.mjs'

const file = process.argv.find((v) => v.endsWith('.html'))
const local = file ? null : await fixture()
const url = local?.base || pathToFileURL(resolve(file)).href
const browser = await launch()
const report = {
  engine,
  date: stamp(),
  mode: file ? 'Offline' : 'Clean local service',
  browser: browser.version(),
  screens: [],
  actions: [],
  flags: [],
  external: [],
}
let stage = 'starting'
function passed(action) {
  report.actions.push(action)
  console.log('ok', action)
}
try {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(7500)
  p.on('pageerror', (err) => report.flags.push(['script', err.message.slice(0, 130)]))
  p.on('request', (r) => {
    if (r.url().startsWith('http') && (!local || !r.url().startsWith(local.base + '/')))
      report.external.push(new URL(r.url()).hostname)
  })
  const click = async (id) => p.locator('#' + id).click()
  const wait = (id, ok = true) => p.locator('#' + id).waitFor({ state: ok ? 'visible' : 'hidden' })
  const press = (name) => p.keyboard.press(name)
  const text = (id) => p.locator('#' + id).innerText()
  const ax = async (title) => {
    stage = title
    const issues = await p.evaluate(
      axe.source +
        ';axe.run().then(info=>info.violations.map(x=>({id:x.id,count:x.nodes.length,nodes:x.nodes.slice(0,4).map(n=>n.target.join(" "))})))',
    )
    report.screens.push(title)
    if (issues.length) report.flags.push([title, issues])
  }
  await p.goto(url)
  const listenFirst = (await p.locator('body[data-listen]').count()) > 0
  if (listenFirst) await click('skip-audio')
  await wait('play')
  await p.evaluate(() => document.fonts.ready)
  await p.waitForFunction(() => document.querySelector('#film').readyState >= 1)
  await ax('Wedding at 1440')
  assert.match(await text('title'), /wedding cake/)
  if (!listenFirst) {
    // WebKit on macOS uses Option-Tab to include links and buttons.
    await press(engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab')
    assert.equal(await p.evaluate(() => document.activeElement.textContent), 'Skip to play')
    await press('Enter')
  }
  assert.equal(await p.evaluate(() => document.activeElement.id), 'play')
  await press('Space')
  await p.waitForFunction(() => document.querySelector('#film').currentTime > 0.2)
  await press('Space')
  assert.ok(await p.locator('#film').evaluate((el) => el.paused))
  passed('Skip link and keyboard playback')
  await press('c')
  await wait('on-screen')
  await press('d')
  await p.waitForFunction(() => document.querySelector('#film').currentTime > 3.06)
  await wait('cue-pill')
  assert.match(await text('on-screen'), /green dinosaur/)
  await p.waitForFunction(() => document.querySelector('#film').paused)
  const stoppedAt = await p.locator('#film').evaluate((el) => el.currentTime)
  assert.ok(Math.abs(stoppedAt - 6.75) < 0.18, 'Replay must stop before the original reaction')
  await press('c')
  await press('o')
  await p.waitForFunction(() => document.querySelector('#raw').getAttribute('aria-pressed') === 'true')
  assert.doesNotMatch(await text('cues'), /dinosaur/i)
  await press('o')
  passed('Captions, description-only stop and original audio toggle')
  await press('q')
  await press('Enter')
  await wait('accept')
  await ax('Private offer')
  assert.equal(await p.locator('#note-heading').count(), 0)
  assert.doesNotMatch(await text('qa'), /best man/i)
  await press('Escape')
  assert.ok(await p.locator('#voice').evaluate((el) => el.paused))
  await p.locator('#accept').focus()
  await press('Enter')
  await wait('hear-note')
  await p.waitForFunction(() => document.getElementById('voice').currentTime > 0.12)
  await ax('Recording authorized')
  assert.match(await text('qa'), /best man/i)
  await press('Escape')
  assert.ok(await p.locator('#voice').evaluate((el) => el.paused))
  assert.match(await text('hear-note'), /Play note/)
  await click('why')
  await wait('dialog')
  await ax('Source explanation')
  assert.match(await text('modal'), /married/)
  await press('Escape')
  await wait('dialog', false)
  await click('save-note')
  await p.waitForFunction(
    () => document.getElementById('save-note').getAttribute('aria-pressed') === 'true',
  )
  await click('hear-reply')
  await p.waitForFunction(() => document.querySelector('#narrative').textContent.includes('speech'))
  await click('to-transcript')
  await wait('linked')
  passed('Question, confirmation, interruption, private pin and Dad’s response')
  for (const [id, screen] of [
    ['preferences', 'Listening settings'],
    ['more', 'Downloads'],
    ['timing', 'Timing controls'],
    ['speed', 'Playback speed'],
    ['activity', 'Agent history'],
    ['account', 'Listener menu'],
    ['keys', 'Keyboard help'],
    ['archive', 'Recording permissions'],
    ['edit', 'Review'],
  ]) {
    await click(id)
    await wait('dialog')
    await ax(screen)
    await press('Escape')
    await wait('dialog', false)
  }
  await click('archive')
  await wait('recording-0')
  await click('recording-0')
  await p.waitForFunction(() =>
    document.querySelector('#modal-status')?.textContent.includes('excluded'),
  )
  await click('dismiss')
  await press('q')
  await p.locator('#query').fill('Was that Pickles?')
  await press('Enter')
  await wait('review-film')
  assert.doesNotMatch(await text('qa'), /parakeet|12 years|best man|about Pickles and a wedding/i)
  await click('find-words')
  await wait('quote-input')
  await ax('Exact word search')
  await p.locator('#quote-input').fill('sat on my shoulder')
  await press('Enter')
  await wait('accept')
  assert.doesNotMatch(await text('qa'), /parakeet|neighbor|best man/)
  await ax('Direct offer')
  await click('accept')
  await wait('hear-note')
  assert.match(await text('qa'), /parakeet/)
  assert.equal(await p.locator('#save-note, #hear-reply').count(), 0)
  await ax('Independent recording')
  await click('why')
  await wait('dialog')
  assert.match(await text('modal'), /sat on my shoulder/)
  await ax('Remembered phrase')
  await click('dismiss')
  await click('to-transcript')
  await click('archive')
  await click('recording-0')
  await p.waitForFunction(() =>
    document.querySelector('#modal-status')?.textContent.includes('available'),
  )
  await click('dismiss')
  passed('A same-name decoy is withheld')
  await click('timing')
  await click('at-end')
  await wait('dialog', false)
  await p.locator('[data-id=cup]').click()
  await p.waitForFunction(() => document.querySelector('#title').textContent.includes('birthday'))
  assert.match(await text('timing-label'), /end/)
  assert.ok((await text('cues')).indexOf('tradition') < (await text('cues')).indexOf('mug'))
  await click('send')
  await wait('accept')
  assert.match(await text('qa'), /Lucky Star/)
  await click('decline')
  await p.locator('[data-id=orbit]').click()
  await p.waitForFunction(() => document.querySelector('#cues').textContent.includes('astronauts'))
  await click('send')
  await wait('review-film')
  await ax('No matching source')
  passed('Saved timing on next video and independent astronaut result')
  await click('account')
  await click('as-guest')
  await wait('guest-notice')
  assert.equal(await p.locator('#archive').isVisible(), false)
  await ax('Guest')
  await p.locator('[data-id=dino]').click()
  await p.waitForFunction(() => document.querySelector('#title').textContent.includes('wedding cake'))
  await wait('guest-notice')
  assert.doesNotMatch(await p.locator('body').innerText(), /Pickles|best man|parakeet/)
  await click('play')
  await p.waitForFunction(() => document.querySelector('#film').currentTime > 0.12)
  await press('Escape')
  await click('account')
  await click('as-dad')
  await wait('query')
  passed('Guest can watch but never receives the archive UI')
  await click('timing')
  await click('at-reveal')
  await wait('dialog', false)
  await click('preferences')
  await click('setting-contrast')
  await click('setting-large')
  await ax('Larger text with high contrast')
  await press('Escape')
  for (const large of [true, false]) {
    if (!large) {
      await click('preferences')
      await click('setting-large')
      await click('setting-contrast')
      await click('dismiss')
    }
    for (const w of [320, 360, 390, 412, 550, 690, 768, 825, 900, 1024, 1175, 1280, 1536]) {
      stage = 'layout ' + w
      await p.setViewportSize({ width: w, height: w < 800 ? 812 : 820 })
      await p.waitForTimeout(65)
      const diff = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
      if (diff > 1) report.flags.push(['overflow', w, large, diff])
      if ([320, 390, 768].includes(w)) await ax('Width ' + w + (large ? ' enlarged' : ' default'))
    }
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await click('example')
  await wait('accept')
  await click('accept')
  await wait('hear-note')
  await ax('Mobile note')
  await click('to-transcript')
  await click('preferences')
  await ax('Mobile settings')
  passed('Phone, tablet, desktop, large text, high contrast, example voice')
  assert.equal(report.external.length, 0, 'The example player must not reach external services.')
  assert.equal(report.flags.length, 0, 'Resolve the accessibility or layout issues in the report.')
  report.passed = true
} catch (e) {
  console.log('Failed at', stage, e.message.slice(0, 300))
  console.log(JSON.stringify(report.flags).slice(0, 1700))
  process.exitCode = 1
  report.passed = false
} finally {
  await atomic(join(home, 'proofs', proofName(file ? 'offline.json' : 'browser.json')), report)
  console.log(report.screens.length, 'axe scans;', report.flags.length, 'screens flagged')
  await browser.close()
  if (local) await local.close()
}
