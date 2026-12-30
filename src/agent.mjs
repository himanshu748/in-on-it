import { join, basename, extname } from 'node:path'
import { readFile, writeFile, readdir, mkdtemp, rename, rm, lstat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import {
  home,
  kit,
  sha,
  assert,
  readState,
  jsonFile,
  atomic,
  stamp,
  processMedia,
  settings,
  normalizeText,
  references,
  transaction,
  Notice,
} from './runtime.mjs'
import { has } from './gateway.mjs'
import { objectSearch } from './library.mjs'
import {
  probe,
  inspect,
  getAudio,
  choosePause,
  narration,
  edit,
  describe,
  playable,
  transcript,
  vtt,
  textTrack,
} from './media.mjs'

export const cutList = jsonFile(join(kit, 'clips.json'))
export const edition = 'in-on-it-1.2.0'
const records = join(home, 'records')
export const isSample = (id) => cutList.some((c) => c.id === id)
export const recordPath = (id) => {
  assert(/^(dino|cup|orbit|bear|file-[a-f0-9]{20})$/.test(id), 'Moment unavailable.', 404)
  return join(records, id + '.json')
}
const eventPath = join(home, 'events.json')
export const logEvent = (task, details = {}) =>
  transaction(async () => {
    const rows = await readState(eventPath, [])
    await atomic(eventPath, [{ time: stamp(), task, ...details }, ...rows].slice(0, 45))
  })
export const events = () => readState(eventPath, [])
export const cachedDir = (key) => join(home, 'output', key)
export const place = (c) => (c.bundled ? join(kit, 'edits', c.id) : cachedDir(c.key))
export const getClip = async (id, personal = true) => {
  const c = await readState(recordPath(id), null)
  if (c && (personal || (!c.corrected && isSample(id) && c.status === 'ready'))) return c
  if (isSample(id)) {
    const fallback = await readState(join(kit, 'edits', id, 'record.json'), null)
    if (fallback) return { ...fallback, bundled: true }
  }
  throw new Notice('Moment unavailable.', 404)
}
export async function listClips(personal = false) {
  const items = []
  if (personal && existsSync(records)) {
    for (const f of await readdir(records)) {
      if (/^file-[a-f0-9]{20}\.json$/.test(f)) items.push(await getClip(basename(f, '.json')))
    }
    items.sort((a, b) => b.updated.localeCompare(a.updated))
  }
  for (const sample of cutList)
    try {
      items.push(await getClip(sample.id, personal))
    } catch {}
  return items
}
export function publicClip(c) {
  const meta = cutList.find((s) => s.id === c.id)
  return {
    id: c.id,
    revision: c.key.slice(0, 14),
    title: c.title,
    sender: c.sender,
    when: meta?.when || 'Just added',
    sample: !!meta,
    updated: c.updated,
    status: c.status,
    alt: meta?.art || c.description || 'Still frame from ' + c.title,
    description: c.description,
    suggestion: c.status === 'review' ? c.suggestion : undefined,
    question: meta?.ask,
    preferred: c.preferred,
    formats: c.formats,
    proof: {
      detected: c.proof.detected,
      samples: c.proof.samples,
      photo: c.proof.photo,
      recognition: c.proof.recognition,
      narration: c.proof.narration,
      quiet: c.pause.quiet,
      reason: c.pause.rule,
      wordEnd: c.pause.wordEnd,
      completed: c.proof.completed,
      read: c.proof.read,
      ms: c.proof.ms,
      box: c.box ? { change: c.box.change, verified: c.box.verified, revision: c.box.revision } : null,
      corrected: c.corrected || false,
      bundled: !!c.bundled,
      platform: c.proof.platform,
    },
  }
}
export function sceneOf(c) {
  return { speech: c.track.text, description: c.description, subjects: c.subjects }
}

const retainedSource = (hash) => join(home, 'inputs', hash + '.mp4')
export async function prepare({
  file,
  id,
  title,
  source = 'Local file',
  sample,
  override = '',
  revision = '',
  force = false,
  preference,
  detail,
  expectedKey,
}) {
  return processMedia(async () => {
    const start = Date.now()
    const current = await readState(recordPath(id), null)
    if (expectedKey)
      assert(
        (current || (await getClip(id))).key === expectedKey,
        'A newer version is ready. Review it again.',
        409,
      )
    const prefs = await settings()
    const incoming = await lstat(file)
    assert(incoming.isFile() && incoming.size <= 25_000_000, 'Choose a regular movie file under 25 MB.')
    const bytes = await readFile(file)
    const hash = sha(bytes)
    if (sample) {
      assert(
        isSample(id) &&
          sample.id === id &&
          sha(await readFile(join(kit, 'source', id + '.mp4'))) === hash,
        'Source changed. Transcribe it again.',
        409,
      )
    }
    const remembered = normalizeText(
      override ||
        (current?.hash === hash && current.revision === revision && current.corrected
          ? current.description
          : ''),
    )
    const level = detail || prefs.detail
    const shelf = (await references()).map((t) => [t.id, t.label])
    const key = sha([
      edition,
      hash,
      remembered,
      level,
      source,
      revision,
      shelf,
      has('deepgram'),
      has('pinecone'),
      id,
    ])
    const dest = cachedDir(key)
    const preferred = preference || prefs.timing
    const stored = await readState(join(dest, 'record.json'), null)
    if (!force && stored && existsSync(join(dest, 'original.mp4'))) {
      if (!sample && !existsSync(retainedSource(hash))) await atomic(retainedSource(hash), bytes)
      const rec = { ...stored, preferred, title, box: current?.key === key ? current.box : undefined }
      await atomic(recordPath(id), rec)
      return { record: rec, unchanged: true }
    }
    const dir = await mkdtemp(join(home, 'work/run-'))
    try {
      const src = join(dir, 'input.mp4')
      await writeFile(src, bytes, { mode: 0o600 })
      const info = await probe(src)
      const visual = inspect(src, dir, info)
      const audio = getAudio(src, dir, info, sample?.caption)
      const outcomes = await Promise.allSettled([visual, audio])
      for (const row of outcomes) if (row.status === 'rejected') throw row.reason
      const [{ vision, frameTime, posterTime, matched, refs }, { track, db, voiced, sounds, peaks }] =
        outcomes.map((t) => t.value)
      const reference = vision.match ? await objectSearch(refs, vision) : null
      const consensus = matched && (!reference || reference.id === matched.id)
      const description =
        remembered || (consensus ? describe(matched, vision.scene, track.text, level) : '')
      const pause = choosePause({
        db,
        turns: track.turns,
        first: frameTime,
        duration: info.duration,
        voiced,
      })
      const record = {
        id,
        title: normalizeText(title, 66) || 'A new moment',
        sender: sample?.sender || source,
        level,
        key,
        hash,
        preferred,
        revision,
        description,
        corrected: !!remembered,
        status: description ? 'ready' : 'review',
        suggestion: vision.scene,
        updated: stamp(),
        track,
        sounds,
        subjects: remembered ? [] : matched?.subjects || [],
        reference: matched?.id || null,
        posterTime,
        pause,
        formats: { original: { duration: info.duration, cues: transcript(track, '', sounds), peaks } },
        proof: {
          platform: process.env.SPRITES_MODE === '1' ? 'Fly Sprite' : 'This computer',
          read: source,
          detected: vision.votes,
          samples: vision.sampleCount,
          photo: reference ? 'Pinecone + CLIP' : 'CLIP',
          recognition: track.engine,
          reviewed: !!track.reviewed,
          score: vision.score,
          gap: vision.margin,
          photoScore: reference?.score,
          first: frameTime,
        },
      }
      await playable(src, dir, info, !!sample)
      await atomic(join(dir, 'original.vtt'), vtt(record.formats.original.cues))
      await atomic(join(dir, 'original.txt'), textTrack(record.formats.original.cues))
      if (description) {
        const voice = await narration(description, dir)
        record.proof.narration = voice.engine
        for (const timing of ['during', 'after']) {
          record.formats[timing] = await edit(dir, info, record, timing, voice)
        }
      }
      record.proof.ms = Date.now() - start
      record.proof.completed = stamp()
      await atomic(join(dir, 'record.json'), record)
      await atomic(join(dir, 'audit.json'), {
        frames: vision.samples,
        scene: vision.scene,
        match: vision.match,
        db,
        reference,
      })
      // The browser copy is transcoded. A later correction must be based on the
      // exact imported bytes, even after the temporary upload has gone away.
      if (!sample && !existsSync(retainedSource(hash))) await atomic(retainedSource(hash), bytes)
      for (const path of await readdir(dir))
        if (/^shot-\d+\.jpg$|^(input\.mp4|speech\.wav|read\.wav|system\.aiff)$/.test(path))
          await rm(join(dir, path))
      if (!existsSync(dest)) await rename(dir, dest)
      else if (force)
        throw new Notice('Use a new processing revision to refresh an existing edit.', 409)
      await atomic(recordPath(id), record)
      await logEvent(record.status === 'ready' ? 'prepared' : 'review', {
        id,
        source,
        seconds: Math.round(record.proof.ms / 100) / 10,
      })
      return { record, unchanged: false }
    } finally {
      await rm(dir, { force: true, recursive: true })
    }
  })
}
export async function prepareSample(id, params = {}) {
  const sample = cutList.find((m) => m.id === id)
  assert(sample, 'Unknown example.')
  return prepare({
    id,
    sample,
    title: sample.title,
    source: 'Example',
    file: join(kit, 'source', id + '.mp4'),
    ...params,
  })
}

export async function correct(c, text, learn) {
  const revised = normalizeText(text)
  assert(revised && revised.length <= 145, 'Use a brief description.')
  const sample = cutList.find((s) => s.id === c.id)
  const file = sample ? join(kit, 'source', c.id + '.mp4') : retainedSource(c.hash)
  assert(
    existsSync(file) && sha(await readFile(file)) === c.hash,
    'Add the original video again to make a new edit.',
    409,
  )
  const result = await prepare({
    file,
    id: c.id,
    title: c.title,
    sample,
    source: c.proof.read,
    override: revised,
    revision: c.revision,
    expectedKey: c.key,
  })
  if (learn === true) await teach(result.record, revised)
  return result.record
}
async function teach(c, label) {
  return transaction(async () => {
    const shelf = join(home, 'learned/objects.json')
    const entries = await readState(shelf, [])
    const key = 'ref-' + c.hash.slice(0, 16)
    assert(
      entries.length < 14 || entries.some((e) => e.id === key),
      'Your example album is full. Forget a picture before teaching another.',
    )
    await atomic(join(home, 'learned', key + '.jpg'), await readFile(join(place(c), 'sample.jpg')))
    await atomic(shelf, [{ id: key, label, frame: true }, ...entries.filter((e) => e.id !== key)])
  })
}
export async function lessons() {
  const rows = await readState(join(home, 'learned/objects.json'), [])
  return rows.map(({ id, label }) => ({ id, label }))
}
export async function forgetLesson(id) {
  assert(/^ref-[0-9a-f]{16}$/.test(id), 'Picture unavailable.', 404)
  return processMedia(() =>
    transaction(async () => {
      const shelf = join(home, 'learned/objects.json')
      const entries = await readState(shelf, [])
      const keep = entries.filter((e) => e.id !== id)
      if (keep.length === entries.length) return false
      await atomic(shelf, keep)
      await rm(join(home, 'learned', id + '.jpg'), { force: true })
      return true
    }),
  )
}
export const fileId = (source, key) => 'file-' + sha([source, key]).slice(0, 20)
export function localFile(path, title, params = {}) {
  return prepare({
    file: path,
    id: fileId('local', basename(path)),
    title: normalizeText(title || basename(path, extname(path)), 66),
    ...params,
  })
}
