import test from 'node:test'
import assert from 'node:assert/strict'
import { choosePause, planEdit, transcript, measure, waveform, vtt } from '../src/sound.mjs'
const gap = (s, e, seconds = 7) =>
  Array.from({ length: seconds * 50 }, (_, i) => (i >= s * 50 && i < e * 50 ? -60 : -15))
const speak = [
  { start: 0, end: 2.96, text: 'Hey Dad.' },
  { start: 4.72, end: 5.84, text: 'Told you.' },
]
const pause = (db, turns = speak) => choosePause({ db, turns, first: 1.75, duration: db.length / 50 })
test('An ASR gap full of applause never counts as silence', () => {
  assert.equal(pause(gap(0, 0)).rule, 'no safe break')
  assert.equal(pause(gap(3.22, 3.3)).at, 7)
})
test('A speech tail overlapping a measured silence uses the middle of that silence', () => {
  const p = pause(gap(2.7, 3.02))
  assert.ok(p.at > 2.73 && p.at < 2.956)
  assert.equal(Math.round(p.at * 24), 69)
  assert.equal(p.wordEnd, 2.96)
  const plan = planEdit(p, 7, 3.875, speak, 'during')
  assert.equal(plan.kind, 'extended')
  assert.equal(plan.duration, 10.875)
  const cues = transcript(
    { turns: speak },
    'An object.',
    [{ start: 3.04, end: 4.55, text: '[Applause]' }],
    plan,
  )
  assert.equal(cues[0].end, plan.at)
  assert.equal(cues[2].start, 6.915)
  assert.equal(cues[3].start, 8.595)
})
test('Silence filled by a short line requires no extra time', () => {
  const turns = [speak[0], { start: 6.32, end: 7.6, text: 'Hello.' }]
  const p = pause(gap(3, 6.26, 8), turns)
  const plan = planEdit(p, 8, 2.46, turns, 'during')
  assert.equal(plan.kind, 'natural')
  assert.equal(plan.added, 0)
  assert.equal(plan.duration, 8)
  const cues = transcript({ turns }, 'Some detail.', [], plan)
  assert.equal(cues.at(-1).start, 6.32)
  assert.ok(cues[1].end < cues[2].start)
})
test('A tight gap keeps a guard on both sides and can never override the after preference', () => {
  const turns = [speak[0], { start: 6.32, end: 7.6, text: 'Hello.' }]
  const p = pause(gap(3, 6.26, 8), turns)
  assert.equal(planEdit(p, 8, 3.2, turns, 'during').kind, 'extended')
  const plan = planEdit(p, 8, 1.4, turns, 'after')
  assert.deepEqual([plan.kind, plan.at, plan.duration], ['after', 8, 9.4])
})
test('A quiet gap inside one ongoing utterance cannot split it', () => {
  const p = pause(gap(2.1, 2.45), [{ start: 0.1, end: 4.7, text: 'One long sentence.' }])
  assert.equal(p.at, 7)
})
test('Near-silent files have no divide by zero, overflow or malformed captions', () => {
  const db = measure(Buffer.alloc(16000))
  assert.equal(db.length, 25)
  assert.ok(waveform(db).every(Number.isFinite))
  assert.ok(
    vtt([{ start: 0.1, end: 1.9, kind: 'speech', text: '<b>hi</b>' }]).includes(
      '&lt;b&gt;hi&lt;/b&gt;',
    ),
  )
})
