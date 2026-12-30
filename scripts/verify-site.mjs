/** Check the public-safe fictional replay under a nested web path on loopback. */
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import axe from 'axe-core'
import { serve } from '../src/http.mjs'
import { ff, kit, root, home, sha, stamp, atomic } from '../src/runtime.mjs'
import { engine, launch, proofName } from './test-browser.mjs'

const folder = join(root, 'dist/site')
const shell = await readFile(join(folder, 'index.html'), 'utf8')
const data = JSON.parse(
  shell.match(/<script type="application\/json" id="fictional">([\s\S]+?)<\/script>/)[1],
)
assert.equal(data.web, true)
assert.ok(Buffer.byteLength(shell) < 400000)
const allowed = new Set(Object.values(data.files))
for (const name of allowed) {
  assert.match(name, /^assets\/[a-f0-9]{24}\.(mp4|m4a|vtt|txt|jpg|wav)$/)
  const content = await readFile(join(folder, name))
  assert.equal(name.split('/')[1].slice(0, 24), sha(content).slice(0, 24))
}
const opening = data.files['/sample/opening.m4a']
const path = join(folder, opening)
const samples = async (f) =>
  (await ff(['-i', f, '-map', '0:a:0', '-vn', '-ac', '2', '-ar', '48000', '-f', 's16le', 'pipe:1']))
    .stdout
assert.ok((await samples(path)).equals(await samples(join(kit, 'source/dino.mp4'))))
const mount = '/test/party/'
const stats = {
  at: stamp(),
  engine,
  htmlBytes: Buffer.byteLength(shell),
  uniqueAssets: allowed.size,
  openingAudioBytes: (await readFile(path)).length,
  openingMatches: true,
  flags: [],
  tested: [],
  external: [],
}
const seen = []
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    assert.ok(url.pathname.startsWith(mount))
    const key = url.pathname.slice(mount.length)
    assert.ok(!key || allowed.has(key))
    if (key) seen.push(key)
    await serve(req, res, join(folder, key || 'index.html'))
  } catch {
    stats.flags.push('Unserved path')
    res.writeHead(404).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const base = 'http://127.0.0.1:' + server.address().port + mount
const browser = await launch()
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const monitor = (page) => {
    page.on('pageerror', (e) => stats.flags.push(e.message.slice(0, 124)))
    page.on('request', (r) => {
      if (r.url().startsWith('http') && !r.url().startsWith(base))
        stats.external.push(new URL(r.url()).hostname)
    })
    page.on('response', (r) => {
      if (r.status() >= 400) stats.flags.push('HTTP ' + r.status())
    })
  }
  monitor(p)
  p.setDefaultTimeout(19000)
  const check = async (name) => {
    const issues = await p.evaluate(axe.source + ';axe.run().then(r=>r.violations.map(v=>v.id))')
    if (issues.length) stats.flags.push({ name, issues })
    stats.tested.push(name)
  }
  const click = (id) => p.locator('#' + id).click()
  const ended = async (id) => p.waitForFunction((key) => document.getElementById(key).ended, id)
  await p.goto(base)
  await p.waitForSelector('#first-title')
  assert.doesNotMatch(await p.locator('body').ariaSnapshot(), /astronaut|Pickles|dinosaur|best man/i)
  await check('Mobile opening')
  stats.beforeListen = [...new Set(seen)].map((f) => f.split('.').at(-1))
  assert.ok(seen.every((m) => m === opening))
  await click('hear-first')
  await ended('first-sound')
  assert.ok(seen.length && seen.every((m) => m === opening))
  stats.onlyOriginalAudioBeforeReveal = true
  await click('reveal-first')
  await p.waitForFunction(() => document.getElementById('film').currentTime > 3)
  await check('Described wedding')
  await ended('film')
  await click('example')
  await p.waitForSelector('#accept')
  await check('Offer')
  const recording = data.files['/notes/promise.wav']
  assert.ok(recording && !seen.includes(recording))
  stats.waitedForConsent = true
  await click('accept')
  await p.waitForSelector('#hear-note')
  await p.waitForFunction(() => document.getElementById('voice').currentTime > 0.25)
  assert.ok(seen.includes(recording))
  await check('Requested note')
  await ended('voice')
  await click('hear-reply')
  await p.waitForSelector('#other-cut')
  await ended('voice')
  await click('other-cut')
  await p.waitForFunction(() => document.getElementById('cues').innerText.includes('astronauts'))
  await ended('film')
  await click('example')
  await p.waitForSelector('#see-both')
  assert.equal(await p.locator('#accept').count(), 0)
  await click('see-both')
  await check('Comparison')
  assert.ok(seen.includes(data.files['/media/orbit/during.mp4']))
  assert.ok(!seen.includes(data.files['/media/cup/during.mp4']))
  stats.unrelatedClipsNotRequested = true
  const plain = await browser.newPage({
    javaScriptEnabled: false,
    viewport: { width: 320, height: 560 },
  })
  monitor(plain)
  await plain.goto(base)
  const links = plain.locator('noscript a')
  assert.equal(await links.count(), 4)
  for (let i = 0; i < 4; i++) {
    assert.ok(await links.nth(i).isVisible())
    const addr = await links.nth(i).getAttribute('href')
    assert.ok(allowed.has(addr))
    const r = await fetch(new URL(addr, base), { method: 'HEAD' })
    assert.ok(r.ok)
  }
  stats.noScriptLinks = 4
  assert.equal(stats.external.length, 0)
  assert.deepEqual(stats.flags, [])
  stats.passed = true
} finally {
  console.log(JSON.stringify(stats))
  await atomic(join(home, 'proofs', proofName('site.json')), stats)
  await browser.close()
  server.close()
  server.closeAllConnections()
}
