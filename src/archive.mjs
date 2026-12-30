import { join } from 'node:path'
import { mkdtemp, rm, rename, readFile } from 'node:fs/promises'
import {
  home,
  assert,
  ff,
  normalizeText,
  sha,
  transaction,
  readState,
  atomic,
  settings,
  noteKit,
  updateSettings,
} from './runtime.mjs'
import { contains } from './relevance.mjs'
import { entitledNotes, maintain } from './library.mjs'
const index = join(home, 'recordings/index.json')
export async function catalog(actor) {
  assert(actor.role === 'listener' && actor.walk, 'This is the private listener’s control.', 403)
  const prefs = await settings(actor)
  const custom = actor.own ? await readState(index, []) : []
  return [...noteKit, ...custom].map((n) => ({
    id: n.id,
    age: n.age,
    clues: n.clues,
    duration: n.duration,
    custom: n.custom || false,
    enabled: !(prefs.excluded || []).includes(n.id),
  }))
}
export async function toggle(actor, id, on) {
  const notes = await catalog(actor)
  assert(
    notes.some((n) => n.id === id),
    'Unknown note.',
    404,
  )
  await updateSettings((before) => {
    const ids = new Set(before.excluded || [])
    if (on) ids.delete(id)
    else ids.add(id)
    return { excluded: [...ids] }
  }, actor)
  if (!on && !actor.tour) await maintain(actor, await entitledNotes(actor))
  return true
}
const types = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/vnd.wave': 'wav',
  'audio/mp3': 'mp3',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'mov',
  'audio/x-m4a': 'mov',
  'audio/ogg': 'ogg',
  'audio/webm': 'matroska',
}
export async function addNote(actor, buffer, type, fields) {
  assert(
    actor.own && actor.walk && process.env.SPRITES_MODE !== '1',
    'Add recordings on this computer only.',
    403,
  )
  const format = types[type]
  const clue = normalizeText(fields.clue, 35),
    text = normalizeText(fields.text, 600),
    age = normalizeText(fields.age, 45) || 'today'
  assert(format, 'Choose a WAV, MP3, M4A, Ogg or WebM audio file.')
  assert(
    clue && text && contains(text, clue),
    'Choose audio and use a clue that is spoken in the recording.',
  )
  const dir = await mkdtemp(join(home, 'work/note-'))
  try {
    const path = join(dir, 'take.wav')
    const args = [
      '-protocol_whitelist',
      'pipe',
      '-f',
      format,
      '-i',
      'pipe:0',
      '-t',
      '46',
      '-vn',
      '-map',
      '0:a:0',
      '-map_metadata',
      '-1',
      '-ac',
      '1',
      '-ar',
      '24000',
      '-c:a',
      'pcm_s16le',
      path,
    ]
    await ff(args, { input: buffer, timeout: 15000 }).catch(() => {
      assert(false, 'That recording could not be opened. Try WAV or MP3.')
    })
    const wav = await readFile(path)
    const duration = +((wav.length - wav.indexOf('data') - 8) / 48000).toFixed(2)
    assert(duration >= 0.5 && duration <= 45, 'Choose a voice note up to 45 seconds long.')
    const id = 'note-' + sha(wav).slice(0, 18)
    await transaction(async () => {
      const rows = await readState(index, [])
      assert(
        rows.length < 16 || rows.some((n) => n.id === id),
        'This local study supports 16 personal recordings.',
      )
      await rename(path, join(home, 'recordings', id + '.wav'))
      await atomic(index, [
        { id, duration, clues: [clue], text, age, custom: true },
        ...rows.filter((n) => n.id !== id),
      ])
    })
    return { id, age, duration }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
