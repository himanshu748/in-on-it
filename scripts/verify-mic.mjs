/** Uses a synthetic WAV as a substitute input device. Never opens a physical microphone. */
import { chromium } from 'playwright'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, rm } from 'node:fs/promises'
import { kit, ff, atomic, stamp, home } from '../src/runtime.mjs'
import assert from 'node:assert/strict'
if (!process.argv.includes('--private'))
  throw Error('Use --private with the authenticated Sprite proxy on loopback.')
const base = 'http://127.0.0.1:' + Number(process.env.PROXY_PORT || 8787)
const temp = await mkdtemp(join(tmpdir(), 'listening-'))
const file = join(temp, 'example.wav')
await ff([
  '-i',
  join(kit, 'ask.wav'),
  '-af',
  'adelay=250:all=1,apad=whole_dur=12',
  '-t',
  '12',
  '-ac',
  '1',
  '-ar',
  '48000',
  file,
])
const b = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: [
    '--mute-audio',
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + file,
  ],
})
try {
  const p = await b.newPage({ viewport: { width: 1344, height: 870 }, permissions: ['microphone'] })
  p.setDefaultTimeout(75000)
  const results = { at: stamp(), device: 'Synthetic WAV in Chrome', path: 'Private Sprite proxy' }
  const failures = []
  p.on('pageerror', (e) => failures.push(e.name))
  p.on('response', (r) => {
    if (r.status() >= 400) failures.push(r.status() + ' ' + new URL(r.url()).pathname.split('/')[1])
  })
  try {
    await p.goto(base, { waitUntil: 'domcontentloaded' })
    await p.locator('#mic').waitFor()
    const wait = p.waitForResponse((r) => r.url().endsWith('/api/hear'))
    await p.click('#mic')
    await p.click('#consent')
    await p.waitForSelector('#mic.recording')
    await p.waitForTimeout(3250)
    await p.click('#mic')
    const response = await wait
    results.status = response.status()
    results.recognized = (await response.json()).text
    console.log('Speech', results.recognized)
    assert.match(results.recognized, /Pickles/i)
    await p.locator('#accept').waitFor()
    results.offer = await p.locator('#reply-text').textContent()
    assert.match(results.offer, /Pickles/i)
    await p.keyboard.press('Escape')
    results.stopped = await p.locator('#voice').evaluate((a) => a.paused)
    assert.ok(results.stopped)
    results.waitedForConsent = (await p.locator('#note-heading').count()) === 0
    assert.ok(results.waitedForConsent)
    await p.click('#accept')
    await p.locator('#hear-note').waitFor()
    await p.waitForFunction(() => document.getElementById('voice').currentTime > 0.1)
    results.notePlayed = true
    await p.keyboard.press('Escape')
    results.noteInterrupted = await p.locator('#voice').evaluate((a) => a.paused)
    assert.ok(results.noteInterrupted)
    results.passed = true
    await atomic(join(home, 'proofs/mic.json'), results)
    console.log(results)
  } catch (e) {
    console.log(
      'Last visible status',
      await p
        .locator('body')
        .innerText()
        .then((t) => t.slice(-410)),
      failures.slice(0, 4),
    )
    throw e
  }
} finally {
  await b.close()
  await rm(temp, { recursive: true, force: true })
}
