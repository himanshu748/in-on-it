import { createServer } from 'node:http'
import { join } from 'node:path'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { headers, serve, body, buffer, json } from './http.mjs'
import {
  root,
  kit,
  home,
  settings,
  updateSettings,
  assert,
  Notice,
  normalizeText,
  pipelineReady,
  audioMime,
  sha,
} from './runtime.mjs'
import { identify, features, origin, setDemo, configured } from './auth.mjs'
import {
  listClips,
  getClip,
  place,
  publicClip,
  isSample,
  correct,
  localFile,
  events,
  edition,
  lessons,
  forgetLesson,
} from './agent.mjs'
import { neutralAnswer, quoteInvalid, quoteMissing } from './relevance.mjs'
import { openTicket, offer, promptVoice, remember, linked } from './answers.mjs'
import { watchInbox, checkBox, inspectInbox } from './workflow.mjs'
import { routes, listen, has, PartnerError } from './gateway.mjs'
import { entitledNotes, maintain, noteFile } from './library.mjs'
import { narration } from './media.mjs'
import { catalog, toggle, addNote } from './archive.mjs'

const port = Number(process.env.PORT || 8492)
const host = process.env.HOST || '127.0.0.1'
const isSprite = process.env.SPRITES_MODE === '1'
if (!isSprite && !['localhost', '127.0.0.1'].includes(host))
  throw Error('Use a loopback address for a local listener.')
const expected = new URL(origin)
const canImport = pipelineReady() && (process.platform === 'darwin' || has('deepgram'))
const read = async (a, id) => {
  assert(isSample(id) || a.own, 'Moment unavailable.', 404)
  return getClip(id, a.own)
}
function options(prefs, a) {
  const { timing, detail, enabled, archive, boxWatch } = prefs
  return a.role === 'guest'
    ? { timing: 'during', detail: 'short', archive: false, enabled: false }
    : { timing, detail, archive, enabled, boxWatch }
}
const access = new Map()
function allowance(a, kind, n) {
  const k = a.identity + ':' + kind,
    now = Date.now()
  const stamps = (access.get(k) || []).filter((x) => now - x < 60000)
  if (stamps.length >= n) throw new Notice('Give the listener a few seconds, then try again.', 429)
  if (access.size > 400) access.clear()
  access.set(k, [...stamps, now])
}
async function dispatch(req, res) {
  headers(res)
  const url = new URL(req.url, origin)
  const path = url.pathname
  const get = req.method === 'GET' || req.method === 'HEAD'
  const post = req.method === 'POST'
  assert(get || post, 'Method unavailable.', 405)
  if (get && path === '/health') return json(res, { ok: true, edition })
  assert(
    req.headers.host === expected.host ||
      req.headers.host === '127.0.0.1:' + port ||
      req.headers.host === 'localhost:' + port,
    'Open the private listener URL.',
    403,
  )
  if (post) {
    assert(
      req.headers.origin === origin ||
        req.headers.origin === 'http://127.0.0.1:' + port ||
        req.headers.origin === 'http://localhost:' + port,
      'This action needs the local listener.',
      403,
    )
  }
  if (get && path === '/') return serve(req, res, join(root, 'public', 'index.html'))
  if (
    get &&
    /^\/(?:app\.js|icons\.js|offline\.js|style\.css|mark\.svg|fonts\/[a-z-]+\.woff2)$/.test(path)
  )
    return serve(req, res, join(root, 'public', path.slice(1)))
  const actor = await identify(req, res, url)
  if (res.writableEnded || !actor) return
  if (get && path === '/api/library') {
    const list = await listClips(actor.own)
    const clips = list.map((c) => {
      const result = publicClip(c)
      if (!actor.walk || actor.role === 'guest') delete result.question
      return result
    })
    return json(res, {
      clips,
      person: features(actor),
      preferences: options(await settings(actor), actor),
      config: {
        import: actor.own && canImport && !isSprite,
        mic: has('deepgram') && actor.role !== 'guest',
        box: has('box') && actor.own,
        device: isSprite ? 'Private Sprite' : 'On this computer',
        services: routes(),
        workos: configured,
        edition,
      },
    })
  }
  if (post && path === '/api/view') {
    assert(actor.walk, 'Sign out to change the demonstration listener.', 403)
    setDemo(res, (await body(req)).role)
    return json(res, { ok: true })
  }
  if (get && path === '/api/activity') {
    const rows = actor.own ? await events() : []
    return json(res, rows)
  }
  if (get && path === '/preview.wav') {
    assert(actor.own && canImport && !isSprite, 'Preview unavailable.', 404)
    const c = await read(actor, url.searchParams.get('id'))
    assert(
      c.status === 'review' && c.suggestion && c.key.slice(0, 14) === url.searchParams.get('v'),
      'Preview unavailable.',
      404,
    )
    allowance(actor, 'preview', 6)
    const dir = await mkdtemp(join(home, 'work/preview-'))
    try {
      await narration('This is my best guess. ' + normalizeText(c.suggestion, 124), dir)
      return await serve(req, res, join(dir, 'read.wav'))
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }
  const asset = path.match(
    /^\/media\/([A-Za-z0-9-]+)\/(poster\.jpg|(?:during|after|original)\.(?:txt|vtt|mp4))$/,
  )
  if (get && asset) {
    const c = await read(actor, asset[1])
    const file = asset[2]
    assert(
      url.searchParams.get('v') === c.key.slice(0, 14),
      'This edit has changed. Open the moment again.',
      404,
    )
    const location =
      c.bundled && file === 'original.mp4' ? join(kit, 'source', c.id + '.mp4') : join(place(c), file)
    return serve(req, res, location, {
      download: url.searchParams.has('save') ? c.title + ' - ' + file : undefined,
    })
  }
  if (get && /^\/sample\/(reply|ask)\.wav$/.test(path)) {
    assert(actor.walk && actor.role === 'listener', 'Recording unavailable.', 404)
    return serve(req, res, join(kit, path.split('/').at(-1)))
  }
  if (get && path === '/sample/none.wav') return serve(req, res, await promptVoice(neutralAnswer))
  if (get && path === '/sample/quote-none.wav') return serve(req, res, await promptVoice(quoteMissing))
  if (get && path === '/sample/quote-invalid.wav')
    return serve(req, res, await promptVoice(quoteInvalid))
  const audio = path.match(/^\/voice\/([a-f0-9]{48})\/(note|offer)\.wav$/)
  if (get && audio) {
    const { note, ticket } = await openTicket(actor, audio[1])
    const file = audio[2] === 'note' ? noteFile(note) : await promptVoice(ticket.text)
    if (audio[2] === 'offer') await openTicket(actor, audio[1])
    return serve(req, res, file)
  }
  if (post && path === '/api/ask') {
    allowance(actor, 'ask', 36)
    const b = await body(req)
    const c = await read(actor, b.id)
    assert(
      c.key.startsWith(String(b.revision)) && String(b.revision).length === 14,
      'This moment has changed. Open it again.',
      409,
    )
    const q = normalizeText(b.question, 150)
    assert(q, 'Enter a question.')
    return json(res, await offer(actor, c, q))
  }
  if (post && path === '/api/linked') {
    const { id } = await body(req)
    return json(res, { connection: await linked(actor, await read(actor, id)) })
  }
  if (post && path === '/api/note') {
    const { note, ticket } = await openTicket(actor, (await body(req)).ticket)
    return json(res, {
      sampleReply: !ticket.direct && note.id === 'promise' && actor.walk && ticket.id === 'dino',
      text: note.text,
      age: note.age,
      duration: note.duration,
      evidence: ticket.evidence,
    })
  }
  if (post && path === '/api/remember') {
    const { ticket, save } = await body(req)
    return json(res, { saved: await remember(actor, ticket, save === true) })
  }
  if (post && path === '/api/hear') {
    assert(has('deepgram') && actor.role !== 'guest', 'Use the question box to ask instead.', 503)
    allowance(actor, 'listen', 8)
    const type = (req.headers['content-type'] || '').split(';')[0]
    assert(audioMime(type), 'Use a short voice recording.')
    const allowed = await entitledNotes(actor)
    const result = await listen(await buffer(req, 1500000), type, [
      ...new Set(allowed.flatMap((n) => n.clues)),
    ])
    return json(res, { text: normalizeText(result.text, 160) })
  }
  if (post && path === '/api/preferences') {
    assert(actor.own || (actor.walk && actor.role === 'listener'), 'Listener controls only.', 403)
    const b = await body(req)
    const change = {}
    if (['during', 'after'].includes(b.timing)) change.timing = b.timing
    if (actor.own) {
      if (['short', 'detail'].includes(b.detail)) change.detail = b.detail
      for (const k of ['enabled', 'archive', 'boxWatch'])
        if (typeof b[k] === 'boolean') change[k] = b[k]
    }
    if (typeof b.archive === 'boolean' && actor.walk) change.archive = b.archive
    const prefs = await updateSettings(change, actor)
    if (change.archive === false && !actor.tour) await maintain(actor, [])
    return json(res, options(prefs, actor))
  }
  if (get && path === '/api/recordings') return json(res, await catalog(actor))
  if (post && path === '/api/recordings') {
    const { id, enabled } = await body(req)
    return json(res, { ok: await toggle(actor, id, !!enabled) })
  }
  if (post && path === '/api/add-note') {
    assert(actor.own && actor.walk, 'The archive is private.', 403)
    let values
    try {
      values = JSON.parse(decodeURIComponent(req.headers['x-ioi-fields'] || ''))
    } catch {
      throw new Notice('Provide a clue and transcript.')
    }
    return json(
      res,
      await addNote(
        actor,
        await buffer(req, 6500000),
        (req.headers['content-type'] || '').split(';')[0],
        values,
      ),
    )
  }
  if (path === '/api/lessons') {
    assert(actor.own && actor.walk && !isSprite, 'Private visual album unavailable.', 403)
    if (post) await forgetLesson((await body(req)).id)
    return json(res, await lessons())
  }
  if (post && path === '/api/correct') {
    assert(actor.own && canImport && !isSprite, 'Edit on the local listener.', 403)
    allowance(actor, 'edit', 6)
    const b = await body(req)
    const c = await read(actor, b.id)
    assert(c.key.slice(0, 14) === b.revision, 'This version has changed.', 409)
    return json(res, publicClip(await correct(c, b.text, b.learn)))
  }
  if (post && path === '/api/upload') {
    assert(actor.own && canImport && !isSprite, 'A local listener with models is required.', 403)
    allowance(actor, 'edit', 6)
    const title = normalizeText(url.searchParams.get('title'), 65) || 'New moment'
    const data = await buffer(req, 25_000_000)
    assert(data.toString('ascii', 4, 8) === 'ftyp', 'Choose a regular MP4 or MOV file.')
    const folder = await mkdtemp(join(home, 'work/upload-'))
    try {
      const file = join(folder, sha(data).slice(0, 20) + '.mp4')
      await writeFile(file, data)
      const { record } = await localFile(file, title)
      return json(res, publicClip(record))
    } finally {
      await rm(folder, { recursive: true, force: true })
    }
  }
  if (post && path === '/api/check') {
    assert(actor.own, 'Folder checks belong to the listener.', 403)
    allowance(actor, 'check', 4)
    const b = await body(req)
    if (b.source === 'box') return json(res, await checkBox())
    return json(res, { checked: (await inspectInbox()).length })
  }
  throw new Notice('Page unavailable.', 404)
}
export const server = createServer((req, res) => {
  dispatch(req, res).catch((e) => {
    if (res.headersSent) {
      if (!res.writableEnded) res.end()
      return
    }
    if (e instanceof Notice) return json(res, { error: e.message }, e.status)
    if (e instanceof PartnerError)
      return json(
        res,
        { error: 'The ' + e.service + ' connection is unavailable. Try again shortly.' },
        503,
      )
    if (process.env.LOG_STEPS === '1') console.error('Request failed', e.name, e.code || '')
    json(res, { error: 'This step did not finish. Please try again.' }, 500)
  })
})
server.requestTimeout = 120000
server.headersTimeout = 15000
server.listen(port, host, () => {
  console.log('In On It is listening on port ' + port)
  if (canImport && process.env.WATCH_INBOX !== '0') watchInbox()
  if (has('box')) {
    const check = async () => {
      const prefs = await settings()
      if (prefs.enabled && prefs.boxWatch) await checkBox()
    }
    check().catch(() => {})
    setInterval(() => check().catch(() => {}), 90000).unref()
  }
})
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    server.close()
    server.closeAllConnections()
  })
