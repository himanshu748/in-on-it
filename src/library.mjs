import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import { has, search, upsert, removeDocuments } from './gateway.mjs'
import {
  home,
  kit,
  sha,
  noteKit,
  readState,
  atomic,
  queue,
  py,
  pipelineReady,
  assert,
} from './runtime.mjs'
import { decide, clueFrom, contains, neutralAnswer, quoteRequest, findQuote } from './relevance.mjs'

const mutex = queue(),
  vectors = new Map()
const ready = new Set()
const encodeKey = (rows) => sha(['e5-small-1', rows])
export async function embed(rows) {
  const key = encodeKey(rows)
  if (vectors.has(key)) return vectors.get(key)
  const disk = join(home, 'cache', 'vectors-' + key + '.json')
  const result = await readState(disk, null)
  if (result) return result
  if (!pipelineReady()) return null
  const out = await py('embed', rows)
  if (vectors.size > 20) vectors.clear()
  vectors.set(key, out)
  await atomic(disk, out)
  return out
}
export async function objectSearch(refs, vision) {
  if (!has('pinecone')) return null
  const ns = 'objects-' + sha(refs.map((r) => [r.id, r.label])).slice(0, 16)
  if (!ready.has(ns)) {
    const { vectors } = await py('vision', { references: refs })
    const rows = refs.map((r, i) => ({ _id: r.id, body: r.label, embedding: vectors[i], label: r.id }))
    const r = await upsert(ns, rows)
    assert(r.upserted_count === rows.length, 'The reference album needs another check.', 503)
    ready.add(ns)
  }
  const query = {
    top_k: 3,
    score_by: [{ type: 'dense_vector', fields: ['embedding'], values: vision.frameVector }],
    include_fields: ['label'],
  }
  let matches = []
  for (let i = 0; i < 5; i++) {
    if (i) await delay(550)
    const r = await search(ns, query)
    matches = r.matches || []
    if (matches.length) break
  }
  if (!matches.length) throw Error('Missing picture index')
  return { id: matches[0]._id, score: +matches[0]._score.toFixed(4), ranked: matches.length }
}

export const noteFile = (n) =>
  n.custom ? join(home, 'recordings', n.id + '.wav') : join(kit, 'notes', n.id + '.wav')
// Both the sealed playback link and its WorkOS grant bind the real recording
// bytes and its searchable words. A replacement must receive its own grant.
export async function revisionFor(n) {
  const audio = await readFile(noteFile(n))
  return sha([n.id, n.text, n.clues, n.age, sha(audio)]).slice(0, 24)
}
export async function entitledNotes(actor) {
  if (!actor?.allowed) return []
  const all = actor.own
    ? [...noteKit, ...(await readState(join(home, 'recordings/index.json'), []))]
    : noteKit
  return (
    await Promise.all(
      all.map(async (n) => {
        const revision = await revisionFor(n)
        if (!(await actor.allowed(n.id, revision))) return null
        return { ...n, revision }
      }),
    )
  ).filter(Boolean)
}
export async function entitledOne(actor, id, revision) {
  const all = actor.own
    ? [...noteKit, ...(await readState(join(home, 'recordings/index.json'), []))]
    : noteKit
  const note = all.find((n) => n.id === id)
  if (!note || !(await actor.allowed(id, revision))) return null
  const actual = await revisionFor(note)
  return actual === revision ? { ...note, revision } : null
}
export const collection = (actor) =>
  'listen-' + sha(['private-archive-v2', actor.tour ? 'fictional-party' : actor.scope]).slice(0, 24)
export async function maintain(actor, notes) {
  if (!has('pinecone')) return
  return mutex(async () => {
    const ns = collection(actor)
    const file = join(home, 'cache', ns + '.json')
    const prev = await readState(file, {})
    const next = {
      ...(actor.tour ? prev : {}),
      ...Object.fromEntries(notes.map((n) => [n.id, n.revision])),
    }
    const remove = Object.keys(prev).filter((id) => !next[id])
    const add = notes.filter((n) => next[n.id] !== prev[n.id])
    if (remove.length) await removeDocuments(ns, remove)
    if (add.length) {
      const vs = await embed(add.map((n) => 'passage: ' + n.text))
      const docs = add.map((n, i) => ({
        _id: n.id,
        body: n.custom ? n.clues.join(' ') : n.text,
        embedding: vs[i],
        label: n.id,
        revision: n.revision,
        start: 0,
        end: n.duration,
      }))
      const r = await upsert(ns, docs)
      assert(r.upserted_count === docs.length, 'Search is still preparing.', 503)
    }
    if (remove.length || add.length) await atomic(file, next)
    return add.length > 0
  })
}
const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0)
async function find(actor, scene, notes, clue, fresh, direct = false) {
  const filter = notes.filter(
    (n) => contains(n.text, clue) && (direct || !n.custom || n.clues.some((x) => contains(x, clue))),
  )
  const query = 'query: ' + (direct ? clue : scene.description + ' ' + (scene.speech || ''))
  if (has('pinecone')) {
    const [vector] = await embed([query])
    const q = {
      top_k: Math.min(20, notes.length),
      filter: { body: { $match_phrase: clue }, revision: { $in: notes.map((n) => n.revision) } },
      score_by: [{ type: 'dense_vector', fields: ['embedding'], values: vector }],
      include_fields: ['revision', 'start', 'end'],
    }
    let result = []
    for (let i = 0; i < (fresh ? 6 : 2); i++) {
      if (i) await delay(i * 230)
      const r = await search(collection(actor), q)
      result = (r.matches || [])
        .map((m) => {
          const n = filter.find((t) => t.id === m._id && t.revision === m.revision)
          return n && { ...n, score: +m._score.toFixed(5) }
        })
        .filter(Boolean)
      if (result.length === Math.min(q.top_k, filter.length)) break
    }
    if (result.length < Math.min(q.top_k, filter.length))
      throw Error('Waiting for the latest archive revision')
    return { ranked: result, via: 'Pinecone' }
  }
  const vs = filter.length ? await embed([query, ...filter.map((n) => 'passage: ' + n.text)]) : null
  const ranked = filter
    .map((n, i) => ({ ...n, score: vs ? +dot(vs[0], vs[i + 1]).toFixed(5) : 0 }))
    .sort((a, b) => b.score - a.score)
  return { ranked, via: vs ? 'On device · E5' : 'On device · words' }
}
export const none = () => ({ kind: 'none', text: neutralAnswer })
export async function recall(actor, scene, q, { inspect = false } = {}) {
  const notes = await entitledNotes(actor)
  const fresh = actor.canIndex ? await maintain(actor, notes) : false
  const requested = quoteRequest(q)
  const direct = requested !== null
  if (direct) {
    const denied = findQuote(requested, [])
    if (denied.invalid || !notes.length) return denied
  } else if (!notes.length || !scene.description) return none()
  const clue = direct ? requested : clueFrom(q, notes)
  if (!clue) return none()
  const { via, ranked } = await find(actor, scene, notes, clue, fresh, direct)
  const actual = []
  for (const note of ranked) if (await entitledOne(actor, note.id, note.revision)) actual.push(note)
  const decision = direct ? findQuote(requested, actual) : decide(scene, actual, clue)
  if (inspect) decision.trail = { via, ranking: actual.map((n) => ({ id: n.id, score: n.score })) }
  if (decision.kind === 'offer') decision.via = via
  return decision
}
