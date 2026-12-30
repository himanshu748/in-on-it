/** Live, controlled retrieval comparison on the pre-written, fictional examples.
 * It measures ranking and denial, not how people listen.
 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { home, atomic, root, stamp, assert, noteKit } from '../src/runtime.mjs'
import { embed, recall, maintain } from '../src/library.mjs'
import { getClip, sceneOf } from '../src/agent.mjs'
import { has, search, upsert, removeDocuments } from '../src/gateway.mjs'
import { decide, findQuote, words, contains } from '../src/relevance.mjs'
if (!has('pinecone') || !process.argv.includes('--fixtures'))
  throw Error('Use a private Sprite with --fixtures.')
const rows = async (file) =>
  (await readFile(join(root, 'tests/corpus', file + '.tsv'), 'utf8'))
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((t) => t.split('\t'))
const scenes = await rows('scene-pairs')
const rivals = new Map(await rows('collisions'))
const sources = scenes.flatMap(([k, , phrase, a, b]) =>
  [a, b, rivals.get(k)].map((text, i) => ({ _id: k + '-' + i, body: text, label: k + '-' + i })),
)
const vectors = await embed(sources.map((n) => 'passage: ' + n.body))
const queries = await embed(scenes.map(([, line]) => 'query: ' + line))
// A deterministic transcript lookup exercise. No claim is made that a
// person remembers these words. They are deliberately taken from a note.
const snippets = scenes.map((row) => words(row[3]).slice(-3).join(' '))
const fragments = await embed(snippets.map((s) => 'query: ' + s))
const notes = sources.map((row, i) => ({ ...row, embedding: vectors[i] }))
const ns = 'test-' + randomBytes(9).toString('hex')
const report = {
  started: stamp(),
  transport: 'Pinecone via Sprites connector',
  scenes: scenes.length,
  documents: sources.length,
  rows: [],
}
const loader = {
  scope: 'test-' + randomBytes(9).toString('hex'),
  canIndex: true,
  allowed: async () => true,
}
try {
  const result = await upsert(ns, notes)
  assert(result.upserted_count === sources.length, 'Upsert failed.')
  const query = (i, filter, vectors = queries) =>
    search(ns, {
      score_by: [{ type: 'dense_vector', fields: ['embedding'], values: vectors[i] }],
      filter,
      top_k: 5,
      include_fields: ['label'],
    })
  for (let i = 0; i < 8; i++) {
    await wait(500)
    if ((await query(0, { body: { $match_phrase: 'Pickles' } })).matches.length === 2) break
  }
  for (let i = 0; i < scenes.length; i++) {
    const [key, line, phrase] = scenes[i]
    const filter = { body: { $match_phrase: phrase } }
    const correct = key + '-0'
    const plain = await query(i)
    const named = await query(i, filter)
    const minus = await query(i, { ...filter, label: { $ne: correct } })
    const top = (r) => r.matches[0]?._id
    const lookup = (r) =>
      r.matches.map((m) => ({ id: m._id, text: sources.find((n) => n._id === m._id).body }))
    const scene = { description: line }
    const answer = decide(scene, lookup(named), phrase)
    const absence = decide(scene, lookup(minus), phrase)
    const quote = snippets[i]
    const exact = { body: { $match_phrase: quote } }
    const chosen = findQuote(quote, lookup(await query(i, exact, fragments)))
    const deleted = findQuote(
      quote,
      lookup(await query(i, { ...exact, label: { $ne: correct } }, fragments)),
    )
    // A common phrase like "cut the cake" occurs in more than one source.
    // Remove every matching source for the true absence check.
    const expected = sources
      .filter((n) => contains(n.body, quote))
      .map((n) => n._id)
      .sort()
    const received = (result) =>
      (result.choices?.map((n) => n.id) || (result.note ? [result.note.id] : [])).sort()
    const matches = (test, ids) => JSON.stringify(received(test)) === JSON.stringify(ids)
    const removeAll =
      expected.length > 1
        ? findQuote(quote, lookup(await query(i, { ...exact, label: { $nin: expected } }, fragments)))
        : deleted
    report.rows.push({
      key,
      firstPlain: top(plain),
      firstConstrained: top(named),
      unfilteredHit: top(plain) === correct,
      filteredHit: top(named) === correct,
      filteredSize: named.matches.length,
      remaining: minus.matches.length,
      offer: answer.note?.id || answer.kind,
      missing: absence.kind,
      quote,
      direct: chosen.note?.id || chosen.kind,
      matchingSources: expected.length,
      allMatchesCorrect: matches(chosen, expected),
      withoutOriginal: deleted.kind,
      remainingMatchesCorrect: matches(
        deleted,
        expected.filter((id) => id !== correct),
      ),
      withoutAnySource: removeAll.kind,
    })
  }
  const count = (f) => report.rows.filter(f).length
  Object.assign(report, {
    firstPlain: count((n) => n.unfilteredHit),
    firstWithPhrase: count((n) => n.filteredHit),
    twoHits: count((n) => n.filteredSize === 2),
    remainingDecoy: count((n) => n.remaining > 0),
    safeOffers: count((n) => n.offer === n.key + '-0'),
    missingOffers: count((n) => n.missing !== 'none'),
    exactFinalThreeWords: count((n) => n.direct === n.key + '-0'),
    directWithheldPreviously: count((n) => n.offer === 'none' && n.direct === n.key + '-0'),
    directWrong: count(
      (n) => n.direct !== 'none' && n.direct !== 'choice' && n.direct !== n.key + '-0',
    ),
    directChoices: count((n) => n.direct === 'choice'),
    incorrectMatchSets: count((n) => !n.allMatchesCorrect || !n.remainingMatchesCorrect),
    directMissingOffers: count((n) => n.withoutAnySource !== 'none'),
  })
  const scene = sceneOf(await getClip('dino'))
  const yes = await recall(loader, scene, 'Was that Pickles?', { inspect: true })
  const no = await recall(
    { ...loader, allowed: async (id) => id !== 'promise' },
    scene,
    'Was that Pickles?',
    { inspect: true },
  )
  const other = await recall(loader, sceneOf(await getClip('orbit')), 'Was that Pickles?', {
    inspect: true,
  })
  const quoteBird = await recall(loader, scene, 'Find the words sat on my shoulder', { inspect: true })
  const double = await recall(loader, scene, 'Find the words green dinosaur', { inspect: true })
  const excluded = await recall(
    { ...loader, allowed: async (id) => id !== 'bird' },
    scene,
    'Find the words sat on my shoulder',
    { inspect: true },
  )
  const choice = decide(
    scene,
    [
      ...noteKit,
      { id: 'second', age: 'Last week', text: 'That dinosaur Pickles is back from the wedding.' },
    ],
    'Pickles',
  )
  report.party = {
    full: yes.kind,
    withoutWedding: no.kind,
    remaining: (no.trail?.ranking || []).map((n) => n.id),
    astronauts: other.kind,
    ambiguous: choice.kind,
    quoteFoundBird: quoteBird.direct && quoteBird.note?.id === 'bird',
    quoteAmbiguous: double.kind,
    quoteAfterExclusion: excluded.kind,
  }
  assert(
    yes.kind === 'offer' &&
      no.kind === 'none' &&
      no.trail.ranking[0]?.id === 'bird' &&
      other.kind === 'none' &&
      choice.kind === 'choice' &&
      report.party.quoteFoundBird &&
      double.kind === 'choice' &&
      excluded.kind === 'none' &&
      report.incorrectMatchSets === 0 &&
      report.directWrong === 0 &&
      report.directMissingOffers === 0 &&
      report.missingOffers === 0,
    'Unexpected private comparison.',
  )
  report.passed = true
} finally {
  await maintain(loader, [])
  await removeDocuments(
    ns,
    notes.map((n) => n._id),
  )
  await wait(1300)
  const r = await search(ns, {
    score_by: [{ type: 'dense_vector', fields: ['embedding'], values: queries[0] }],
    top_k: 1,
  })
  report.cleared = r.matches.length === 0
  report.finished = stamp()
  await atomic(join(home, 'proofs/pinecone.json'), report)
  console.log({ ...report, rows: undefined })
}
