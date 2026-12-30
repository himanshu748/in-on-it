import { launch, proofName, engine } from './test-browser.mjs'
import axe from 'axe-core'
import { resolve, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { stamp, home, atomic } from '../src/runtime.mjs'
import { fixture } from '../tests/harness.mjs'
const file = process.argv[2]
const local = file ? null : await fixture()
const base = file ? pathToFileURL(resolve(file)).href : local.base + '/#listen'
const preview = process.env.PREVIEW_DIR
const b = await launch()
const report = {
  engine,
  at: stamp(),
  edition: file ? 'standalone' : 'local',
  flags: [],
  tested: [],
  external: [],
}
try {
  const p = await b.newPage({ reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } })
  // Offline previews may run with site storage blocked. Preferences must still work in this tab.
  if (file) {
    await p.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new DOMException('Storage is blocked', 'SecurityError')
        },
      })
    })
    report.storageBlocked = true
  }
  p.setDefaultTimeout(10000)
  p.on('request', (r) => {
    if (/^https?:/.test(r.url()) && (!local || !r.url().startsWith(local.base + '/')))
      report.external.push(new URL(r.url()).hostname)
  })
  p.on('pageerror', (e) => report.flags.push(e.message.slice(0, 100)))
  await p.goto(base)
  await p.waitForSelector('#first-title')
  await p.evaluate(() => document.fonts.ready)
  const click = (id) => p.locator('#' + id).click()
  const press = (k) => p.keyboard.press(k)
  async function check(name) {
    const issues = await p.evaluate(
      axe.source +
        ';axe.run().then(z=>z.violations.map(x=>[x.id,x.nodes.slice(0,3).map(n=>n.target.join(""))]))',
    )
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (issues.length || overflow > 1) report.flags.push({ name, issues, overflow })
    report.tested.push(name)
    if (preview) await p.screenshot({ fullPage: true, path: join(preview, name + '.png') })
  }
  assert.ok(await p.locator('#film').isHidden())
  const tree = await p.locator('body').ariaSnapshot()
  assert.match(tree, /What made them laugh/)
  assert.doesNotMatch(tree, /bow tie|dinosaur|astronauts|Pickles|best man/i)
  report.screenReaderTreeSpoilerFree = true
  assert.doesNotMatch(await p.locator('body').innerText(), /bow tie|dinosaur/i)
  for (const [width, height] of [
    [1440, 900],
    [1280, 720],
    [390, 844],
    [320, 568],
    [820, 1100],
  ]) {
    await p.setViewportSize({ width, height })
    await p.waitForTimeout(115)
    await check('intro-' + width)
    const reveal = await p.locator('#reveal-first').boundingBox()
    assert.ok(reveal && reveal.y + reveal.height <= height, 'Both player options visible at ' + width)
  }
  await p.setViewportSize({ width: 390, height: 844 })
  await click('first-read')
  await check('read')
  await click('first-read')
  await click('first-access')
  await click('reader-prompts')
  await click('setting-keys')
  await check('prompt-settings')
  await click('back-intro')
  await p.waitForFunction(
    () => document.activeElement.id === 'hear-first' && !document.getElementById('dialog').open,
  )
  await press('Enter')
  await p.waitForFunction(() => document.getElementById('first-sound').currentTime > 0.28)
  await press('Escape')
  assert.ok(await p.locator('#first-sound').evaluate((n) => n.paused))
  await check('paused')
  await press('Enter')
  await p.waitForFunction(() => document.getElementById('first-sound').ended)
  await p.waitForFunction(() => document.activeElement.id === 'reveal-first')
  await check('finished')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'reveal-first')
  await press('Enter')
  await p.waitForFunction(() => document.querySelector('#film').currentTime > 3.05)
  await check('revealed')
  assert.ok(await p.locator('#cue-pill').isVisible())
  await p.waitForFunction(() => document.getElementById('film').ended, undefined, { timeout: 20000 })
  // WebKit can expose HTMLMediaElement.ended before dispatching the ended event.
  await p.waitForFunction(() => document.activeElement.id === 'example', undefined, { timeout: 2500 })
  assert.equal(await p.evaluate(() => document.activeElement.id), 'example')
  await press('q')
  assert.equal(await p.evaluate(() => document.activeElement.id), 'example')
  await press('Enter')
  await p.waitForSelector('#accept')
  await p.waitForFunction(() =>
    document.getElementById('announce').textContent.includes('twelve years'),
  )
  assert.equal(await p.locator('#voice').evaluate((n) => n.paused), true)
  assert.equal(await p.locator('#note-heading').count(), 0)
  report.noSpokenPrompt = true
  await press('Enter')
  await p.waitForSelector('#hear-note')
  assert.match(await p.locator('#qa').textContent(), /best man/)
  await p.waitForFunction(() => document.activeElement.id === 'hear-reply', undefined, {
    timeout: 16000,
  })
  await press('Enter')
  await p.waitForFunction(() => document.querySelector('#narrative strong'))
  await p.waitForFunction(() => document.activeElement.id === 'other-cut')
  await check('reply')
  await press('Enter')
  await p.waitForFunction(
    () =>
      document.querySelector('#cues').textContent.includes('astronauts') &&
      document.getElementById('film').currentTime > 0.25,
  )
  await p.waitForFunction(
    () => document.activeElement.id === 'example' && document.getElementById('film').ended,
    undefined,
    { timeout: 16500 },
  )
  await press('Enter')
  await p.waitForFunction(() => document.activeElement.id === 'see-both')
  assert.equal(await p.locator('#accept').count(), 0)
  await check('other-ending')
  await press('Enter')
  await p.waitForSelector('#choose-dino')
  await check('comparison')
  assert.match(await p.locator('#modal').textContent(), /6.55 seconds/)
  await click('choose-dino')
  await p.waitForFunction(
    () =>
      document.querySelector('#cues').textContent.includes('dinosaur') &&
      document.getElementById('film').currentTime > 0.4,
  )
  await p.locator('#replay').focus()
  await p.waitForFunction(() => document.getElementById('film').ended, undefined, { timeout: 17500 })
  await p.waitForTimeout(190)
  assert.equal(await p.evaluate(() => document.activeElement.id), 'replay')
  report.respectsMovedFocus = true
  report.comparedWithKeyboard = true
  await press('Escape')
  await click('activity')
  await click('first-again')
  await p.waitForSelector('#first')
  await click('skip-audio')
  assert.ok(await p.locator('#film').isVisible())
  assert.equal(report.flags.length, 0, JSON.stringify(report.flags))
  assert.equal(report.external.length, 0)
  report.passed = true
} finally {
  console.log(JSON.stringify(report))
  await atomic(join(home, 'proofs', proofName(file ? 'listen.json' : 'listen-local.json')), report)
  await b.close()
  if (local) await local.close()
}
