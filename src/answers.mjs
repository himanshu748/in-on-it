import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { has, speak } from './gateway.mjs'
import { voiceKey } from './media.mjs'
import { assert, kit, home, atomic, sha, readState, transaction } from './runtime.mjs'
import { getClip, sceneOf } from './agent.mjs'
import { recall, entitledOne } from './library.mjs'
import { intent, neutralAnswer, explanation, quoteRequest, quoteMissing } from './relevance.mjs'

const tickets = new Map()
const token = () => randomBytes(24).toString('hex')
const lifetime = 1000 * 60 * 15
const unavailable = 'This recording isn’t available.'
const identity = (a) => a.identity || 'guest'
const connectionPath = (a) => join(home, 'connections', sha(a.scope) + '.json')
function issue(a, c, n, text, query = '') {
  const t = token()
  const now = Date.now()
  for (const [k, v] of tickets) if (v.end < now) tickets.delete(k)
  if (tickets.size > 180) tickets.delete(tickets.keys().next().value)
  const quote = quoteRequest(query)
  tickets.set(t, {
    end: now + lifetime,
    who: identity(a),
    id: c.id,
    key: c.key,
    note: n?.id,
    version: n?.revision,
    text,
    direct: quote !== null,
    evidence: quote ? { quote } : n && query ? explanation(sceneOf(c), n, query) : null,
  })
  return t
}
export async function offer(actor, c, question) {
  const action = intent(question)
  if (action !== 'search') return { kind: 'command', action }
  const result = await recall(actor, sceneOf(c), question)
  if (result.kind === 'none') return result.direct ? result : { kind: 'none', text: neutralAnswer }
  const mode = result.direct ? { direct: true } : {}
  const absent = { kind: 'none', text: result.direct ? quoteMissing : neutralAnswer, ...mode }
  if (result.kind === 'choice') {
    const choices = []
    for (const row of result.choices) {
      const n = await entitledOne(actor, row.id, row.revision)
      if (n)
        choices.push({
          ...mode,
          age: n.age,
          duration: n.duration,
          ticket: issue(actor, c, n, result.text, question),
        })
    }
    return choices.length ? { kind: 'choice', text: result.text, choices, ...mode } : absent
  }
  const n = await entitledOne(actor, result.note.id, result.note.revision)
  if (!n) return absent
  return {
    kind: 'offer',
    ...mode,
    text: result.text,
    age: n.age,
    duration: n.duration,
    via: result.via,
    ticket: issue(actor, c, n, result.text, question),
  }
}
export async function openTicket(actor, key) {
  const ticket = tickets.get(key)
  assert(ticket && ticket.end > Date.now() && ticket.who === identity(actor), unavailable, 404)
  const clip = await getClip(ticket.id, actor.own).catch(() => null)
  assert(clip && clip.key === ticket.key, unavailable, 404)
  const note = await entitledOne(actor, ticket.note, ticket.version)
  if (!note) tickets.delete(key)
  assert(note, unavailable, 404)
  return { note, clip, ticket }
}
export async function promptVoice(text) {
  const dest = join(home, 'cache', 'question-' + voiceKey(text) + '.wav')
  const sample = join(kit, 'voices', voiceKey(text) + '.wav')
  if (existsSync(sample)) return sample
  if (existsSync(dest)) return dest
  assert(has('deepgram'), 'Audio question unavailable.', 503)
  const audio = await speak(text)
  await atomic(dest, audio)
  return dest
}
export async function remember(actor, ticket, save = true) {
  const { note, clip, ticket: receipt } = await openTicket(actor, ticket)
  assert(!receipt.direct, 'An exact phrase alone cannot link a video.', 409)
  return transaction(async () => {
    const path = connectionPath(actor)
    const memory = await readState(path, {})
    if (save) memory[clip.id] = { key: clip.key, note: note.id, revision: note.revision }
    else delete memory[clip.id]
    await atomic(path, memory)
    return save
  })
}
export async function linked(actor, c) {
  if (actor.role === 'guest') return null
  const memory = await readState(connectionPath(actor), {})
  const link = memory[c.id]
  if (!link || link.key !== c.key) return null
  const note = await entitledOne(actor, link.note, link.revision)
  if (!note) return null
  const text = 'You saved a private recording with this version. Play it?'
  return {
    ticket: issue(actor, c, note, text),
    age: note.age,
    duration: note.duration,
    text,
    kind: 'offer',
    saved: true,
  }
}
