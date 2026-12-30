import {
  decide,
  clueFrom,
  intent,
  neutralAnswer,
  contains,
  explanation,
  quoteRequest,
  findQuote,
} from '../src/relevance.mjs'

// These files are the staged family, never a copy of the listener's folder.
// This adapter is an interactive replay, not an authentication boundary.
const tape = JSON.parse(document.getElementById('fictional').textContent)
const memory = new Map(),
  grants = new Map(),
  urls = new Map()
const available = new Set(tape.notes.map((n) => n.id))
let serial = 0
let prefs = { timing: 'during', archive: true, detail: 'short', enabled: false }
let guest = false
function clip(id) {
  return tape.clips.find((x) => x.id === id)
}
function permitted(n) {
  return !guest && prefs.archive && available.has(n.id)
}
function offer(n, c, extra, q) {
  if (!n || !permitted(n)) throw Error('This recording is no longer available.')
  const ticket = 'sample-' + ++serial
  const quote = quoteRequest(q)
  grants.set(ticket, {
    n,
    c,
    direct: !!quote,
    evidence: quote ? { quote } : q ? explanation(tape.evidence[c.id].scene, n, q) : null,
  })
  return {
    ticket,
    age: n.age,
    duration: n.duration,
    kind: 'offer',
    direct: !!quote,
    via: 'Private example',
    ...extra,
  }
}
function check(k) {
  const entry = grants.get(k)
  if (!entry || !permitted(entry.n)) throw Error('This recording is no longer available.')
  return entry
}
function url(path) {
  let key = path.split('?')[0]
  if (key.startsWith('/voice/')) {
    const [, , t, kind] = key.split('/')
    const entry = check(t)
    key =
      kind === 'note.wav'
        ? '/notes/' + entry.n.id + '.wav'
        : entry.direct
          ? '/sample/quote-offer.wav'
          : '/offers/' + entry.n.id + '.wav'
  }
  if (urls.has(key)) return urls.get(key)
  const file = tape.files[key]
  if (!file) throw Error('The example does not include that file.')
  if (tape.web) {
    if (!/^assets\/[0-9a-f]{24}\.(jpg|mp4|m4a|wav|vtt|txt)$/.test(file))
      throw Error('Missing preview file.')
    return file
  }
  const bytes = Uint8Array.from(atob(file), (c) => c.charCodeAt(0))
  const type = {
    jpg: 'image/jpeg',
    wav: 'audio/wav',
    mp4: 'video/mp4',
    txt: 'text/plain',
    vtt: 'text/vtt',
  }[key.split('.').at(-1)]
  const u = URL.createObjectURL(new Blob([bytes], { type }))
  urls.set(key, u)
  return u
}
async function call(name, payload = {}) {
  switch (name) {
    case 'library': {
      const role = guest ? 'guest' : 'listener'
      return {
        clips: tape.clips.map((k) => ({ ...k, question: guest ? '' : k.question })),
        person: {
          label: guest ? 'Guest' : 'Dad',
          role,
          canSwitch: true,
          owner: false,
          library: !guest,
          provider: tape.web ? 'Prepared example' : 'Offline example',
        },
        preferences: prefs,
        config: {
          import: false,
          mic: false,
          box: false,
          workos: false,
          device: tape.web ? 'Web replay' : 'Offline replay',
        },
      }
    }
    case 'activity':
      return []
    case 'view':
      guest = payload.role === 'guest'
      grants.clear()
      return { ok: true }
    case 'preferences':
      prefs = { ...prefs, ...payload }
      if (!prefs.archive) grants.clear()
      return prefs
    case 'recordings':
      if (payload.id) {
        if (payload.enabled) available.add(payload.id)
        else {
          available.delete(payload.id)
          grants.clear()
        }
        return { ok: true }
      }
      return tape.notes.map((n) => ({ ...n, enabled: available.has(n.id) }))
    case 'linked': {
      const note = memory.get(payload.id),
        c = clip(payload.id)
      return {
        connection:
          note && permitted(note)
            ? offer(note, c, {
                text: 'You saved a private recording with this version. Play it?',
                saved: true,
              })
            : null,
      }
    }
    case 'remember': {
      const { n, c, direct } = check(payload.ticket)
      if (direct) throw Error('A phrase alone cannot link a video.')
      if (payload.save) memory.set(c.id, n)
      else memory.delete(c.id)
      return { saved: !!payload.save }
    }
    case 'note': {
      const { n, c, evidence, direct } = check(payload.ticket)
      return { ...n, evidence, sampleReply: !direct && n.id === 'promise' && c.id === 'dino' }
    }
    case 'ask': {
      const c = clip(payload.id),
        notes = tape.notes.filter(permitted)
      const action = intent(payload.question)
      if (action !== 'search') return { kind: 'command', action }
      const requested = quoteRequest(payload.question)
      const clue = requested ?? clueFrom(payload.question, notes)
      if (requested !== null && !requested) return findQuote(requested, [])
      if (!clue) return { kind: 'none', text: neutralAnswer }
      const proof = tape.evidence[c.id]
      const ranked = notes
        .filter((n) => contains(n.text, clue))
        .sort((a, b) => (proof.scores[b.id] || 0) - (proof.scores[a.id] || 0))
      const result =
        requested !== null ? findQuote(requested, ranked) : decide(proof.scene, ranked, clue)
      if (result.kind === 'none') return result
      if (result.kind === 'choice')
        return {
          ...result,
          choices: result.choices.map((n) =>
            offer(
              ranked.find((v) => v.id === n.id),
              c,
              {},
              payload.question,
            ),
          ),
        }
      return offer(
        ranked.find((n) => n.id === result.note.id),
        c,
        { text: result.text },
        payload.question,
      )
    }
  }
  throw Error('This example uses the prepared films. Open the private app to work with new files.')
}
window.IOI_REPLAY = { url, call, web: tape.web === true }
