import { join } from 'node:path'
import { readFile, writeFile, copyFile, readdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { has, listen, speak } from './gateway.mjs'
import { ff, run, binary, py, assert, home, atomic, sha, Notice, root, references } from './runtime.mjs'
import { measure, planEdit, choosePause, waveform, transcript, vtt, textTrack } from './sound.mjs'

const input = (file) => ['-protocol_whitelist', 'file,pipe', '-f', 'mov', '-i', file]
const write = (file, bytes) => writeFile(file, bytes, { mode: 0o600 })
const clean = ['-map_metadata', '-1', '-map_chapters', '-1']
export async function probe(file) {
  const size = (await stat(file)).size
  assert(size <= 25_000_000 && size >= 256, 'Choose an MP4 under 25 MB.')
  const { stderr } = await run(binary, ['-nostdin', '-hide_banner', ...input(file)], {
    allowed: [1],
    timeout: 7000,
  })
  const time = stderr.match(/Duration: (\d+):(\d+):([\d.]+)/)
  const dims = stderr.match(
    /Video: (h264|hevc|mpeg4|av1|vp9|mjpeg)[^\n]*?(\d{2,5})x(\d{2,5})(?: |\[|,)/i,
  )
  assert(time && dims, 'Choose a standard MP4 or MOV video.')
  const duration = Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3])
  assert(duration >= 1 && duration <= 20.01, 'Choose a video between 1 and 20 seconds.')
  assert(+dims[2] * +dims[3] <= 4096 * 2160, 'Choose a video up to 4K.')
  return { size, duration, width: +dims[2], height: +dims[3], sound: stderr.includes('Audio: ') }
}
export async function inspect(file, dir, info) {
  const fps = Math.max(1, Math.min(5, Math.max(2, 6 / info.duration), 24 / info.duration))
  await ff([
    ...input(file),
    '-map',
    '0:v:0',
    '-an',
    '-vf',
    'fps=' + fps + ',scale=768:768:force_original_aspect_ratio=decrease,setsar=1',
    '-frames:v',
    '24',
    '-q:v',
    '2',
    join(dir, 'shot-%03d.jpg'),
  ])
  const frames = (await readdir(dir))
    .filter((n) => /^shot-\d+\.jpg$/.test(n))
    .sort()
    .map((name, i) => ({ file: join(dir, name), at: +((i + 0.5) / fps).toFixed(3) }))
  assert(frames.length > 0, 'There were no readable frames.')
  const refs = await references()
  const vision = await py('vision', { frames, references: refs })
  const still = frames[vision.poster]
  await copyFile(still.file, join(dir, 'sample.jpg'))
  const frameTime = frames[vision.first].at
  await ff([
    ...input(file),
    '-ss',
    String(still.at),
    '-frames:v',
    '1',
    '-vf',
    'scale=1440:1080:force_original_aspect_ratio=decrease:force_divisible_by=2',
    '-q:v',
    '2',
    join(dir, 'poster.jpg'),
  ])
  const matched = refs.find((r) => r.id === vision.match)
  return { vision, frameTime, posterTime: still.at, matched, refs }
}
export async function getAudio(file, dir, info, sidecar) {
  const mono = join(dir, 'speech.wav')
  if (info.sound)
    await ff([
      ...input(file),
      '-vn',
      '-map',
      '0:a:0',
      '-t',
      String(info.duration),
      '-ac',
      '1',
      '-ar',
      '16000',
      '-c:a',
      'pcm_s16le',
      mono,
    ])
  else await ff(['-f', 'lavfi', '-i', 'anullsrc=r=16000:cl=mono', '-t', String(info.duration), mono])
  const wav = await readFile(mono)
  const offset = wav.indexOf('data')
  assert(offset >= 0, 'This audio track could not be decoded.')
  const db = measure(wav.subarray(offset + 8))
  const voiced = info.sound && db.some((x) => x > -46)
  let track = { text: '', words: [], turns: [], engine: voiced ? 'Unavailable' : 'Silent' }
  if (voiced && has('deepgram')) {
    try {
      track = await listen(wav)
    } catch {
      track.engine = 'Unavailable'
    }
  }
  // Punctuation and the short second line in the sample have been proofread.
  // Keep precise model timings, with original recognition kept only on disk.
  if (sidecar?.lines && sidecar.lines.length === track.turns.length) {
    track.raw = track.turns
    track.turns = track.turns.map((t, i) => ({ ...t, text: sidecar.lines[i] }))
    track.text = sidecar.lines.join(' ')
    track.reviewed = true
  } else if (sidecar?.turns && (!track.turns.length || sidecar.lines?.length !== track.turns.length)) {
    track.turns = sidecar.turns
    track.text = track.turns.map((t) => t.text).join(' ')
    track.engine = 'Reviewed sample'
  }
  return { track, db, voiced, sounds: sidecar?.sounds || [], peaks: waveform(db) }
}
export function describe(matched, scene, text, detail) {
  if (!matched) return ''
  const subject = detail === 'short' ? matched.label : matched.details || matched.label
  if (matched.frame) return subject
  if (/\bcake\b/i.test(scene) && /\bon (?:top of )?(?:it|the cake)\b/i.test(scene)) {
    const occasion = /\bwedding\b/i.test(text)
      ? 'wedding '
      : /\bbirthday\b/i.test(text)
        ? 'birthday '
        : ''
    return 'On the ' + occasion + 'cake, ' + subject + '.'
  }
  const lead = subject[0].toUpperCase() + subject.slice(1)
  const pose = scene.match(
    /\b(sitting|standing|lying|resting|hanging)\s+(on|in|under|beside|behind|above)\s+(?:a|an|the)\s+((?:[a-z-]+\s+){0,3})([a-z-]+)[.]?$/i,
  )
  const verb = {
    sitting: 'sits',
    standing: 'stands',
    lying: 'lies',
    resting: 'rests',
    hanging: 'hangs',
  }
  if (
    pose &&
    matched.subjects?.some((n) => scene.toLowerCase().includes(n.toLowerCase().split(' ').at(-1)))
  ) {
    const place = ((detail === 'short' ? '' : pose[3]) + pose[4]).toLowerCase()
    if (!/^(?:man|woman|boy|girl|person|child|someone|people|him|her|it)$/.test(place)) {
      return (
        lead +
        ' ' +
        verb[pose[1].toLowerCase()] +
        ' ' +
        pose[2].toLowerCase() +
        ' ' +
        (/^[aeiou]/.test(place) ? 'an ' : 'a ') +
        place +
        '.'
      )
    }
  }
  return lead + '.'
}
export const voiceName = 'aura-2-thalia-en'
export const voiceKey = (text) => sha(voiceName + '\n' + text)
export async function narration(text, dir) {
  const key = voiceKey(text),
    sample = join(root, 'kits/party/voices', key + '.wav')
  const cached = join(home, 'cache', key + '.wav')
  const raw = join(dir, 'voice.wav')
  let engine
  if (existsSync(sample)) {
    await copyFile(sample, raw)
    engine = 'Aura-2 · sample'
  } else if (existsSync(cached)) {
    await copyFile(cached, raw)
    engine = 'Aura-2 · cache'
  } else if (has('deepgram')) {
    const data = await speak(text)
    assert(
      data.toString('ascii', 0, 4) === 'RIFF' && data.length > 1024,
      'Narration was unavailable.',
      502,
    )
    await write(raw, data)
    await atomic(cached, data)
    engine = 'Aura-2'
  } else if (process.platform === 'darwin' && existsSync('/usr/bin/say')) {
    const speech = join(dir, 'system.aiff')
    await run('/usr/bin/say', ['-r', '170', '-o', speech, '--', text])
    await ff(['-i', speech, '-ar', '24000', '-ac', '1', raw])
    engine = 'System voice'
  } else throw new Notice('Connect a narration voice to save the described edit.', 503)
  const { stdout } = await ff([
    '-i',
    raw,
    '-ar',
    '48000',
    '-ac',
    '1',
    '-af',
    'highpass=f=70,loudnorm=I=-17:TP=-1.8:LRA=9,aresample=48000',
    '-f',
    's16le',
    'pipe:1',
  ])
  const secs = stdout.length / 96000
  assert(secs > 0.1 && secs < 22, 'Try a shorter description.')
  const hold = Math.ceil((secs + 0.24) * 24) / 24
  await ff(
    [
      '-f',
      's16le',
      '-ar',
      '48000',
      '-ac',
      '1',
      '-i',
      'pipe:0',
      '-af',
      'adelay=110:all=1,apad=whole_dur=' + hold,
      '-t',
      String(hold),
      '-ac',
      '2',
      '-ar',
      '48000',
      join(dir, 'read.wav'),
    ],
    { input: stdout },
  )
  return {
    hold,
    compact: Math.ceil((secs + 0.08) * 1000) / 1000,
    engine,
    peaks: waveform(measure(stdout, 48000), 68),
  }
}
const outputOptions = [
  '-c:v',
  'libx264',
  '-threads',
  '4',
  '-pix_fmt',
  'yuv420p',
  '-crf',
  '19',
  '-preset',
  'medium',
  '-g',
  '48',
  '-c:a',
  'aac',
  '-b:a',
  '160k',
  '-movflags',
  '+faststart',
  ...clean,
]
const videoFilter =
  'fps=24,scale=w=min(1280\\,iw):h=min(1280\\,ih):force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1'
export async function playable(file, dir, info, native = false) {
  if (native) {
    await copyFile(file, join(dir, 'original.mp4'))
    return
  }
  const src = info.sound ? [] : ['-i', join(dir, 'speech.wav')]
  await ff([
    ...input(file),
    ...src,
    '-map',
    '0:v:0',
    '-map',
    (info.sound ? '0' : '1') + ':a:0',
    '-t',
    String(info.duration),
    '-vf',
    videoFilter,
    ...outputOptions,
    join(dir, 'original.mp4'),
  ])
}
export async function edit(dir, info, record, timing, voice) {
  const duration = info.duration
  // A pause or an end card needs breathing room. Inside a natural silence
  // use 40 ms of synthetic padding per side. Never trim the generated line.
  const compact = planEdit(record.pause, duration, voice.compact, record.track.turns, timing)
  const plan =
    compact.kind === 'natural'
      ? compact
      : planEdit(record.pause, duration, voice.hold, record.track.turns, timing)
  const { at, kind } = plan
  const hold = voice.hold,
    during = kind === 'extended'
  const a =
    '[0:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS,apad=whole_dur=' +
    duration +
    ',atrim=duration=' +
    duration
  const b =
    '[1:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[voice]'
  const v = '[0:v]fps=24,setpts=PTS-STARTPTS'
  const graph = during
    ? [
        v + ',split=2[first][last]',
        '[first]trim=end_frame=' +
          Math.round(at * 24) +
          ',setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=' +
          Math.round(hold * 24) +
          '[a]',
        '[last]trim=start_frame=' + Math.round(at * 24) + ',setpts=PTS-STARTPTS[b]',
        '[a][b]concat=n=2:v=1:a=0[image]',
        a + ',asplit=2[s][t]',
        b,
        '[s]atrim=end_sample=' + Math.round(at * 48000) + ',asetpts=PTS-STARTPTS[start]',
        '[t]atrim=start_sample=' + Math.round(at * 48000) + ',asetpts=PTS-STARTPTS[end]',
        '[start][voice][end]concat=n=3:v=0:a=1[sound]',
      ]
    : [
        v + ',tpad=stop_mode=clone:stop=' + Math.round(hold * 24) + '[image]',
        a + '[orig]',
        b,
        '[orig][voice]concat=n=2:v=0:a=1[sound]',
      ]
  const out = join(dir, timing + '.mp4')
  if (kind === 'natural') {
    const inserted =
      '[1:a]atrim=start=0.07:duration=' +
      plan.hold +
      ',aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,asetpts=PTS-STARTPTS[voice]'
    const mix = [
      a + '[original]',
      inserted,
      '[voice]adelay=' + Math.round(1000 * at) + ':all=1[delay]',
      '[original][delay]amix=inputs=2:duration=first:normalize=0[sound]',
    ]
    await ff([
      ...input(join(dir, 'original.mp4')),
      '-i',
      join(dir, 'read.wav'),
      '-filter_complex',
      mix.join(';'),
      '-map',
      '0:v:0',
      '-map',
      '[sound]',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-movflags',
      '+faststart',
      ...clean,
      out,
    ])
  } else {
    await ff([
      ...input(join(dir, 'original.mp4')),
      '-i',
      join(dir, 'read.wav'),
      '-filter_complex',
      graph.join(';'),
      '-map',
      '[image]',
      '-map',
      '[sound]',
      '-fps_mode',
      'cfr',
      '-r',
      '24',
      ...outputOptions,
      out,
    ])
  }
  const newDuration = plan.duration
  const cues = transcript(record.track, record.description, record.sounds, plan)
  const { stdout } = await ff([
    ...input(out),
    '-vn',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-f',
    's16le',
    'pipe:1',
  ])
  assert(
    Math.abs(stdout.length / 32000 - newDuration) < 0.12,
    'Audio alignment failed. The original is still available.',
  )
  await write(join(dir, timing + '.vtt'), vtt(cues))
  await write(join(dir, timing + '.txt'), textTrack(cues))
  return { ...plan, peaks: waveform(measure(stdout)), cues }
}
export { choosePause, transcript, vtt, textTrack }
