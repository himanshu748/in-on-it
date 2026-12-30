import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clueFrom, contains, decide, intent, evaluate } from '../src/relevance.mjs'
const notes = JSON.parse(readFileSync(new URL('../kits/party/notes.json', import.meta.url)))
const d = {
  description: 'On the wedding cake, a little green dinosaur in a bow tie.',
  subjects: ['dinosaur'],
}
const o = { description: 'On the wedding cake, two little astronauts.', subjects: ['astronaut'] }
const c = { description: 'On the birthday cake, a blue mug with a star.', subjects: ['mug'] }
test('Punctuation and case do not change a listener’s phrase', () => {
  assert.equal(clueFrom('Wait. Was that PICKLES?', notes), 'Pickles')
  assert.equal(clueFrom('Her “Lucky Star”! ', notes), 'Lucky Star')
  assert.equal(clueFrom('a jar of pickle', notes), '')
  assert.equal(contains('impossible', 'possible'), false)
})
test('No unspoken name is attached to a scene', () => {
  assert.equal(clueFrom('Who made it?', notes), '')
  assert.equal(decide(d, notes, '').kind, 'none')
  assert.equal(clueFrom('Pickles and Lucky Star?', notes), '')
})
test('The same clue in two notes can recover a supported source only', () => {
  const r = decide(d, [...notes].reverse(), 'Pickles')
  assert.equal(r.kind, 'offer')
  assert.equal(r.note.id, 'promise')
  assert.equal(r.evidence.occasion, 'wedding')
  assert.equal(Object.hasOwn(r, 'transcript'), false)
  assert.equal(Object.hasOwn(r, 'score'), false)
  assert.ok(!/best man|married/.test(r.text))
})
test('Taking the wedding note away never substitutes the parakeet', () => {
  const denied = decide(d, notes.slice(1), 'Pickles')
  const absent = decide(d, [], 'Pickles')
  assert.deepEqual(denied, absent)
  assert.deepEqual(decide(o, notes, 'Pickles'), absent)
})
test('An incompatible occasion rejects a literally matching dinosaur', () => {
  assert.equal(evaluate(d, { text: 'Pickles is the birthday dinosaur.' }, 'Pickles').supported, false)
})
test('Two credible sources require a choice', () => {
  const r = decide(
    d,
    [
      ...notes,
      { id: 'second', age: 'Yesterday', text: 'Pickles, a green dinosaur, went to the wedding.' },
    ],
    'Pickles',
  )
  assert.equal(r.kind, 'choice')
  assert.equal(r.choices.length, 2)
  assert.ok(!r.note)
})
test('The birthday and wedding search paths are independent', () => {
  assert.equal(decide(c, notes, 'Lucky Star').note.id, 'star')
  assert.equal(decide(c, notes, 'Pickles').kind, 'none')
  assert.equal(decide(d, notes, 'Lucky Star').kind, 'none')
})
test('Spoken instructions and permission to play are distinct', () => {
  assert.equal(intent('Tell me afterwards from now on.'), 'after')
  assert.equal(intent('Wait. Was that Pickles?'), 'search')
  assert.equal(intent('Yeah, play it.'), 'confirm')
  assert.equal(intent('stop'), 'stop')
  assert.equal(intent('What did I miss?'), 'reveal')
})

test('One holiday is not two independent clues', () => {
  const visual = { description: 'A newspaper kite hangs on the Christmas tree.' }
  assert.equal(
    decide(
      visual,
      [{ id: 'other', text: 'The Sunday edition has a Christmas crossword.' }],
      'Sunday edition',
    ).kind,
    'none',
  )
})
test('Shared room words without an object are insufficient', () => {
  const n = [{ id: 'one', text: 'Our first customer at the new office was a phone company employee.' }]
  assert.equal(
    decide(
      { description: 'A woman holds a banana to her ear when the new office opens.' },
      n,
      'first customer',
    ).kind,
    'none',
  )
})
test('All 20 missing sources in the deliberately difficult development set produce no offer', () => {
  const rows = (base) =>
    readFileSync(new URL('./corpus/' + base + '.tsv', import.meta.url), 'utf8')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((x) => x.split('\t'))
  const decoys = new Map(rows('collisions'))
  for (const [key, description, clue] of rows('scene-pairs')) {
    const wrong = { id: 'decoy', text: decoys.get(key) }
    assert.equal(decide({ description }, [wrong], clue).kind, 'none', key)
  }
})

test('A spoken preference survives the word pause and consent has to be explicit', () => {
  assert.equal(intent("Don't pause. Tell me afterwards."), 'after')
  assert.equal(intent('No more pauses.'), 'after')
  assert.equal(intent('Yeah, wait just a second.'), 'search')
  assert.equal(intent('Yes, but not now.'), 'stop')
  assert.equal(intent('Please play something else.'), 'search')
  assert.equal(intent('Play the recording, please.'), 'confirm')
})
