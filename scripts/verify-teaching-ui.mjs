/** Exercise a new user's approval, teaching and forgetting workflow in the real browser. */
import { launch, proofName, engine } from './test-browser.mjs'
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { fixture } from '../tests/harness.mjs'
import axe from 'axe-core'
import {
  root,
  home,
  models,
  binary,
  python,
  stamp,
  atomic,
  kit,
  noteKit,
  pipelineReady,
} from '../src/runtime.mjs'
if (process.platform !== 'darwin' || !pipelineReady())
  throw Error('Use a Mac with the optional runtime installed.')
const f = await fixture({ MODEL_HOME: models, AGENT_PYTHON: python, FFMPEG: binary })
const report = { engine, at: stamp(), cases: [], flags: [], external: [] }
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 750 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(55000)
  const click = (id) => page.locator('#' + id).click()
  const wait = (id) => page.locator('#' + id).waitFor()
  page.on('pageerror', (e) => report.flags.push(e.name))
  page.on('request', (r) => {
    if (r.url().startsWith('http') && !r.url().startsWith(f.base + '/'))
      report.external.push(new URL(r.url()).hostname)
  })
  const review = async (name) => {
    const issues = await page.evaluate(
      axe.source +
        ';axe.run().then(z=>z.violations.map(x=>[x.id,x.nodes.map(n=>n.target.join(" ")).slice(0,4)]))',
    )
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    if (issues.length || overflow > 1) report.flags.push({ name, issues, overflow })
    report.cases.push(name)
    if (process.env.PREVIEW_DIR)
      await page.screenshot({ path: join(process.env.PREVIEW_DIR, name + '.png') })
    console.log(name, issues.length)
  }
  const upload = async (key) => {
    await click('add')
    await page.locator('#new-film').setInputFiles(join(root, 'kits', 'teach', key + '.mp4'))
    if (key === 'visitor') await review('new-arrival')
    await page.click('#upload [type=submit]')
  }
  await page.goto(f.base)
  await wait('add')
  await upload('visitor')
  await wait('preview-guess')
  await review('uncertain')
  await click('preview-guess')
  await page.waitForFunction(() => document.getElementById('voice').currentTime > 0.08)
  await click('preview-guess')
  assert.ok(await page.locator('#voice').evaluate((t) => t.paused))
  await page.locator('#editor').fill('A yellow duck on a blue armchair.')
  await click('learn')
  await page.click('#edit-form [type=submit]')
  await page.waitForFunction(
    () =>
      !document.querySelector('dialog').open &&
      document.querySelector('#cues').textContent.includes('yellow duck'),
  )
  await review('confirmed')
  await click('timing')
  await click('at-end')
  await upload('again')
  await page.waitForFunction(
    () =>
      !document.querySelector('dialog').open &&
      document.getElementById('title').textContent === 'again',
  )
  assert.match(await page.innerText('#cues'), /blue armchair/)
  assert.match(await page.innerText('#timing-label'), /end/)
  await review('second-file')
  await click('activity')
  await click('show-lessons')
  await wait('lesson-0')
  await review('visual-album')
  await click('lesson-0')
  await review('confirm-forgetting')
  await click('forget-picture')
  await page.waitForFunction(() =>
    document.querySelector('#modal-status')?.textContent.includes('forgotten'),
  )
  assert.equal(await page.locator('#lesson-0').count(), 0)
  await click('dismiss')
  await click('archive')
  await click('new-note')
  await page.setViewportSize({ width: 375, height: 750 })
  await wait('note-text')
  await review('private-note')
  await page.locator('#sound-file').setInputFiles(join(kit, 'notes/promise.wav'))
  await page.fill('#age', 'On Friday')
  await page.fill('#clue', 'Pickles')
  await page.fill('#note-text', noteKit[0].text)
  await page.click('#new-recording [type=submit]')
  await wait('recording-4')
  await review('new-sources')
  await click('dismiss')
  await click('account')
  await click('as-guest')
  await wait('guest-notice')
  assert.doesNotMatch(await page.innerText('#family'), /again|visitor/)
  assert.equal(report.flags.length, 0, 'See report for any UI issues.')
  assert.equal(report.external.length, 0)
  report.passed = true
} finally {
  console.log(JSON.stringify(report))
  await atomic(join(home, 'proofs', proofName('teaching-ui.json')), report)
  await browser.close()
  await f.close()
}
