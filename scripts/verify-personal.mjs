// A new subject missing from the reference album, only ever named by the listener.
// Uses two actual camera moves on the same miniature, with no audio track.
import { strict as assert } from 'node:assert'
import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { fixture } from '../tests/harness.mjs'
import {
  sha,
  root,
  home,
  kit,
  models,
  python,
  binary,
  pipelineReady,
  stamp,
  atomic,
  noteKit,
} from '../src/runtime.mjs'

if (!pipelineReady() || process.platform !== 'darwin')
  throw Error('This test needs the local models, FFmpeg and the Mac system voice.')
const f = await fixture({ MODEL_HOME: models, AGENT_PYTHON: python, FFMPEG: binary, LOG_STEPS: '1' })
const owner = f.client(),
  guest = f.client()
const pass = {
  started: stamp(),
  examples: 'Two new four-second portrait videos, same set, different camera paths. No audio track.',
}
const importFilm = async (key) => {
  const input = await readFile(join(root, 'kits', 'teach', key + '.mp4'))
  const r = await owner('/api/upload?title=The%20visitor', input, { 'Content-Type': 'video/mp4' })
  assert.equal(r.status, 200, r.data.error)
  const record = JSON.parse(await readFile(join(f.test, 'records', r.data.id + '.json'), 'utf8'))
  assert.equal(record.hash, sha(input))
  return { clip: r.data, hash: record.hash }
}
try {
  const example = await importFilm('visitor')
  const { clip: c } = example
  pass.unknown = {
    status: c.status,
    suggestion: c.suggestion,
    spoken: !!c.description,
    frames: c.proof.samples,
  }
  console.log('New video', pass.unknown)
  assert.equal(c.status, 'review')
  assert.ok(!c.formats.during && !c.description)
  if (c.suggestion) {
    const draft = '/preview.wav?id=' + c.id + '&v=' + c.revision
    const sample = await owner(draft)
    assert.equal(sample.data.toString('ascii', 0, 4), 'RIFF')
    pass.unknown.previewOnRequest = sample.data.length > 24000
  }
  const text = 'A yellow rubber duck sits in a blue armchair.'
  const update = { id: c.id, revision: c.revision, text, learn: true }
  const result = await owner('/api/correct', update)
  assert.equal(result.status, 200, result.data.error)
  const rec = JSON.parse(await readFile(join(f.test, 'records', c.id + '.json'), 'utf8'))
  pass.correction = {
    originalIntact: rec.hash === example.hash,
    confirmed: rec.corrected,
    narration: rec.proof.narration,
    edit: rec.formats.during?.kind,
    seconds: rec.formats.during?.duration,
  }
  console.log('Correction', pass.correction)
  assert.ok(pass.correction.originalIntact)
  assert.ok(rec.corrected && rec.formats.during && rec.formats.after)
  assert.equal((await owner('/api/correct', update)).status, 409)
  assert.equal((await owner('/media/' + c.id + '/original.mp4?v=' + c.revision)).status, 404)
  const p = await owner('/api/preferences', { timing: 'after' })
  assert.equal(p.data.timing, 'after')
  await f.stop()
  await f.start()
  const next = await importFilm('again')
  const k = next.clip
  const rr = JSON.parse(await readFile(join(f.test, 'records', k.id + '.json'), 'utf8'))
  pass.second = {
    differentFile: next.hash !== example.hash,
    rememberedTiming: k.preferred,
    recognized: k.description === text,
    confirmedAgain: k.proof.corrected,
    matchingFrames: k.proof.detected,
    sampled: k.proof.samples,
    transcript: k.formats.after?.cues,
  }
  console.log('After restart', pass.second, rr.proof.score)
  assert.ok(pass.second.differentFile && pass.second.rememberedTiming === 'after')
  const latter = '/media/' + k.id + '/original.mp4?v=' + k.revision
  assert.equal((await owner(latter, null, { Range: 'bytes=0-31' })).status, 206)
  await guest('/api/view', { role: 'guest' })
  assert.ok(!(await guest('/api/library')).data.clips.some((r) => r.id === k.id))
  assert.equal((await guest(latter)).status, 404)
  pass.guestSeesUpload = false
  assert.equal((await guest('/api/lessons')).status, 403)
  const rows = (await owner('/api/lessons')).data
  assert.equal(rows.length, 1)
  assert.equal(rows[0].label, text)
  assert.equal((await guest('/api/lessons', { id: rows[0].id })).status, 403)
  assert.deepEqual((await owner('/api/lessons', { id: rows[0].id })).data, [])
  assert.deepEqual((await owner('/api/lessons')).data, [])
  const again = await importFilm('again')
  pass.afterForgetting = again.clip.status
  assert.equal(again.clip.status, 'review')
  const source = noteKit.find((n) => n.id === 'promise')
  assert.equal((await owner('/api/recordings', { id: source.id, enabled: false })).status, 200)
  const data = await readFile(join(kit, 'notes', 'promise.wav'))
  const headers = {
    'Content-Type': 'audio/wav',
    'X-IOI-Fields': encodeURIComponent(
      JSON.stringify({ age: 'on Friday', clue: 'Pickles', text: source.text }),
    ),
  }
  const added = await owner('/api/add-note', data, headers)
  assert.equal(added.status, 200, added.data.error)
  const d = (await owner('/api/library')).data.clips.find((v) => v.id === 'dino')
  const ask = { id: d.id, revision: d.revision, question: 'Was that Pickles?' }
  const res = await owner('/api/ask', ask)
  assert.equal(res.data.kind, 'offer')
  assert.equal(res.data.age, 'on Friday')
  assert.equal((await owner('/api/note', { ticket: res.data.ticket })).data.text, source.text)
  const path = '/voice/' + res.data.ticket + '/note.wav'
  assert.equal((await owner(path, null, { Range: 'bytes=0-64' })).status, 206)
  assert.equal((await guest(path)).status, 404)
  assert.equal((await owner('/api/recordings', { id: added.data.id, enabled: false })).status, 200)
  assert.equal((await owner(path)).status, 404)
  assert.equal((await owner('/api/ask', ask)).data.kind, 'none')
  pass.customAudio = {
    fixture: 'Reimport of a synthetic note after disabling the default copy',
    search: res.data.kind,
    guest: 404,
    removed: 404,
  }
  assert.ok(pass.second.recognized && !pass.second.confirmedAgain)
  pass.passed = true
} finally {
  await f.close()
  pass.finished = stamp()
  await atomic(join(home, 'proofs', 'personal.json'), pass)
  console.log(pass.passed ? 'Verified' : 'Review required')
}
