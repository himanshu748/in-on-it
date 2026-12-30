import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture } from './harness.mjs'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
const setup = async (t) => {
  const f = await fixture()
  t.after(() => f.close())
  const ask = f.client()
  const data = (await ask('/api/library')).data
  const c = data.clips.find((k) => k.id === 'dino')
  return { f, ask, c, question: { id: c.id, revision: c.revision, question: 'Was that Pickles?' } }
}
test('A guest can play the film, cannot read the note even with a live URL', async (t) => {
  const { f, ask, c, question } = await setup(t)
  const result = await ask('/api/ask', question)
  assert.equal(result.data.kind, 'offer')
  assert.ok(!/best man/.test(JSON.stringify(result.data)))
  const ticket = result.data.ticket
  const path = '/voice/' + ticket + '/note.wav'
  const part = await ask(path, null, { Range: 'bytes=0-35' })
  assert.equal(part.status, 206)
  assert.equal(part.data.length, 36)
  assert.equal(part.data.toString('ascii', 0, 4), 'RIFF')
  assert.match(part.headers.get('cache-control'), /no-store/)
  const guest = f.client()
  assert.equal((await guest(path)).status, 404)
  await guest('/api/view', { role: 'guest' })
  const publicList = await guest('/api/library')
  assert.doesNotMatch(JSON.stringify(publicList.data), /pickles|parakeet|best man|12 years/i)
  assert.equal((await guest('/api/recordings')).status, 403)
  for (const who of [guest, ask]) {
    const segment = await who('/media/dino/during.mp4?v=' + c.revision, null, { Range: 'bytes=0-127' })
    assert.equal(segment.status, 206)
    assert.equal(segment.data.length, 128)
  }
  assert.equal((await guest('/api/ask', question)).data.kind, 'none')
  assert.equal((await guest('/api/note', { ticket })).status, 404)
  assert.equal((await guest('/api/preferences', { archive: true })).status, 403)
  assert.equal((await guest(path, null, { Range: 'bytes=0-7' })).status, 404)
})
test('Revocation before play blocks audio, offer, transcript and remembered links', async (t) => {
  const { ask, question } = await setup(t)
  const { ticket } = (await ask('/api/ask', question)).data
  assert.ok((await ask('/api/remember', { ticket, save: true })).data.saved)
  assert.ok((await ask('/api/linked', { id: 'dino' })).data.connection)
  await ask('/api/recordings', { id: 'promise', enabled: false })
  assert.equal((await ask('/api/linked', { id: 'dino' })).data.connection, null)
  assert.equal((await ask('/api/note', { ticket })).status, 404)
  assert.equal((await ask('/voice/' + ticket + '/offer.wav')).status, 404)
  assert.equal((await ask('/voice/' + ticket + '/note.wav')).status, 404)
  assert.equal((await ask('/api/ask', question)).data.kind, 'none')
  await ask('/api/preferences', { archive: false })
  await ask('/api/recordings', { id: 'promise', enabled: true })
  assert.equal((await ask('/api/ask', question)).data.kind, 'none')
})
test('A different source revision invalidates offers, the old media and a remembered link', async (t) => {
  const { f, ask, question, c } = await setup(t)
  const { ticket } = (await ask('/api/ask', question)).data
  await ask('/api/remember', { ticket, save: true })
  const from = JSON.parse(await readFile('kits/party/edits/orbit/record.json', 'utf8'))
  await mkdir(join(f.test, 'records'), { recursive: true })
  await writeFile(join(f.test, 'records/dino.json'), JSON.stringify({ ...from, id: 'dino' }))
  assert.equal((await ask('/api/linked', { id: 'dino' })).data.connection, null)
  assert.equal((await ask('/api/note', { ticket })).status, 404)
  assert.equal((await ask('/media/dino/during.mp4?v=' + c.revision)).status, 404)
  assert.equal((await ask('/api/ask', question)).status, 409)
  assert.equal(
    (await ask('/api/ask', { ...question, revision: from.key.slice(0, 14) })).data.kind,
    'none',
  )
})
test('Timing and intentional links survive a restart, temporary tickets do not', async (t) => {
  const { f, ask, question } = await setup(t)
  await ask('/api/preferences', { timing: 'after', enabled: false })
  const { ticket } = (await ask('/api/ask', question)).data
  await ask('/api/remember', { ticket, save: true })
  await f.stop()
  await f.start()
  const lib = await ask('/api/library')
  assert.equal(lib.data.preferences.timing, 'after')
  assert.equal(lib.data.preferences.enabled, false)
  assert.equal((await ask('/api/note', { ticket })).status, 404)
  const newLink = (await ask('/api/linked', { id: 'dino' })).data.connection
  assert.ok(newLink.ticket !== ticket && newLink.saved)
})
test('Shared resources do not include the private note or diagnostic material', async (t) => {
  const { ask, c } = await setup(t)
  for (const file of ['during.vtt', 'after.txt', 'original.txt']) {
    const r = await ask('/media/dino/' + file + '?v=' + c.revision + '&save=1')
    assert.equal(r.status, 200)
    assert.match(r.headers.get('content-disposition'), /^attachment/)
    assert.doesNotMatch(r.data.toString(), /Pickles|best man|married|parakeet/i)
  }
  for (const file of [
    '/kits/party/notes/promise.wav',
    '/private/settings.json',
    '/media/dino/record.json',
    '/media/dino/audit.json',
  ]) {
    assert.equal((await ask(file)).status, 404)
  }
  assert.equal(
    (await ask('/media/dino/during.mp4?v=' + c.revision, null, { Range: 'bytes=9999999999-' })).status,
    416,
  )
  assert.equal(
    (await ask('/api/preferences', { archive: false }, { Origin: 'https://example.test' })).status,
    403,
  )
})

test('Two preview visitors can try different permissions and timing without changing the inbox', async (t) => {
  const f = await fixture({ LOCAL_INBOX: '0' })
  t.after(() => f.close())
  const a = f.client(),
    b = f.client()
  const movie = (await a('/api/library')).data.clips[0]
  await b('/api/library')
  const req = { id: movie.id, revision: movie.revision, question: 'Was that Pickles?' }
  const { ticket } = (await a('/api/ask', req)).data
  await a('/api/remember', { ticket, save: true })
  assert.equal((await b('/api/linked', { id: movie.id })).data.connection, null)
  await a('/api/preferences', { timing: 'after' })
  await a('/api/recordings', { id: 'promise', enabled: false })
  assert.equal((await a('/api/ask', req)).data.kind, 'none')
  assert.equal((await a('/api/note', { ticket })).status, 404)
  assert.equal((await b('/api/ask', req)).data.kind, 'offer')
  assert.equal((await b('/api/library')).data.preferences.timing, 'during')
  assert.equal((await a('/api/library')).data.preferences.timing, 'after')
  assert.equal((await a('/api/lessons')).status, 403)
  assert.equal((await a('/api/add-note', { foo: 1 })).status, 403)
  await assert.rejects(readFile(join(f.test, 'settings.json')), { code: 'ENOENT' })
})
test('Only playback consent reveals the supporting words', async (t) => {
  const { ask, question } = await setup(t)
  const answer = (await ask('/api/ask', question)).data
  assert.equal(answer.evidence, undefined)
  const approved = (await ask('/api/note', { ticket: answer.ticket })).data
  assert.deepEqual(approved.evidence, {
    clue: 'Pickles',
    subject: 'dinosaur',
    occasion: 'wedding',
    spoken: 'married',
  })
})
test('An edited example remains separate from the public fictional film', async (t) => {
  const { ask, c, f } = await setup(t)
  const guest = f.client()
  await guest('/api/view', { role: 'guest' })
  const form = JSON.parse(await readFile('kits/party/edits/dino/record.json', 'utf8'))
  await mkdir(join(f.test, 'records'), { recursive: true })
  await writeFile(
    join(f.test, 'records/dino.json'),
    JSON.stringify({
      ...form,
      description: 'A personal correction.',
      key: 'a'.repeat(64),
      corrected: true,
    }),
  )
  assert.equal((await ask('/api/library')).data.clips[0].description, 'A personal correction.')
  assert.equal((await guest('/api/library')).data.clips[0].description, c.description)
  assert.equal((await guest('/media/dino/during.mp4?v=' + c.revision)).status, 200)
})

test('An exact phrase recovers a different recording without claiming a link', async (t) => {
  const { f, ask, question } = await setup(t)
  const direct = { ...question, question: 'Find the words “sat on my shoulder”' }
  const result = (await ask('/api/ask', direct)).data
  assert.equal(result.kind, 'offer')
  assert.equal(result.direct, true)
  assert.doesNotMatch(
    JSON.stringify(result),
    /parakeet|neighbor|dinosaur|wedding|best man|sat on my shoulder/i,
  )
  assert.equal((await ask('/api/remember', { ticket: result.ticket, save: true })).status, 409)
  assert.equal((await ask('/api/linked', { id: question.id })).data.connection, null)
  assert.equal((await ask('/voice/' + result.ticket + '/offer.wav')).status, 200)
  const found = (await ask('/api/note', { ticket: result.ticket })).data
  assert.deepEqual(found.evidence, { quote: 'sat on my shoulder' })
  assert.match(found.text, /parakeet/)
  assert.equal(found.sampleReply, false)
  const guest = f.client()
  await guest('/api/view', { role: 'guest' })
  const blocked = (await guest('/api/ask', direct)).data
  assert.equal(blocked.kind, 'none')
  assert.equal((await guest('/api/note', { ticket: result.ticket })).status, 404)
  await ask('/api/recordings', { id: 'bird', enabled: false })
  assert.equal((await ask('/api/note', { ticket: result.ticket })).status, 404)
  assert.deepEqual((await ask('/api/ask', direct)).data, blocked)
  assert.equal((await ask('/api/ask', question)).data.kind, 'offer')
})
test('An unlabeled note is searchable only by an explicit exact phrase', async (t) => {
  const { ask, question } = await setup(t)
  const lookup = async (q) => (await ask('/api/ask', { ...question, question: q })).data
  assert.equal((await lookup('back to the store')).kind, 'none')
  assert.equal((await lookup('Find the words back to store')).kind, 'none')
  assert.equal((await lookup('Find the words store')).invalid, true)
  const r = await lookup('I remember the words BACK TO THE STORE.')
  assert.equal(r.kind, 'offer')
  assert.match((await ask('/api/note', { ticket: r.ticket })).data.text, /fell right off/)
  const two = await lookup('Find the phrase green dinosaur')
  assert.equal(two.kind, 'choice')
  assert.equal(two.choices.length, 2)
  assert.ok(two.choices.every((v) => v.direct && v.ticket && v.age && v.duration))
  await ask('/api/preferences', { archive: false })
  assert.equal((await lookup('Find the phrase green dinosaur')).kind, 'none')
  assert.equal((await ask('/api/note', { ticket: two.choices[0].ticket })).status, 404)
})
