/** Times are seconds in the source until the very last edit. */
const round = (t) => Math.round(t * 1000) / 1000
export function measure(pcm, rate = 16000) {
  const n = Math.floor(pcm.length / 2),
    hop = Math.round(rate * 0.02),
    db = []
  for (let i = 0; i < n; i += hop) {
    let power = 0,
      count = Math.min(hop, n - i)
    for (let j = 0; j < count; j++) power += (pcm.readInt16LE(2 * (i + j)) / 32768) ** 2
    db.push(round(10 * Math.log10(power / count + 1e-10)))
  }
  return db
}
export function waveform(db, bars = 146) {
  return Array.from({ length: bars }, (_, i) => {
    const start = Math.floor((db.length * i) / bars),
      end = Math.ceil((db.length * (i + 1)) / bars)
    return Math.round(
      5 +
        95 *
          Math.pow(Math.max(0, Math.min(1, (Math.max(-70, ...db.slice(start, end)) + 61) / 53)), 1.8),
    )
  })
}
export function choosePause({ db, turns, first, duration, voiced = true }) {
  const quiet = []
  let begin = -1
  const last = Math.min(duration - 0.16, first + 4)
  for (let j = 0; j <= db.length; j++) {
    if (j < db.length && db[j] < -43) {
      if (begin < 0) begin = j
      continue
    }
    if (begin >= 0 && j - begin >= 6) {
      const a = begin * 0.02,
        b = j * 0.02
      const near = turns
        .filter((t) => t.end > first - 0.6 && t.end < b + 0.36 && t.end >= a - 0.6)
        .sort((u, v) => v.end - u.end)[0]
      // A pause between syllables does not qualify. A completed turn plus a
      // quiet run allows for the ASR tail landing after the true word end.
      let goal = near
        ? Math.min(b - 0.06, Math.max(a + 0.06, near.end + 0.05))
        : Math.max(a + 0.07, first + 0.18)
      if (near && near.end > b - 0.1) goal = a + Math.min((b - a) * 0.52, 0.23)
      const at = Math.round(Math.max(first + 0.12, goal) * 24) / 24
      if (at >= a + 0.038 && at <= b - 0.038 && at <= last && (near || !voiced)) {
        quiet.push({
          at: round(at),
          quiet: [round(a), round(b)],
          wordEnd: near ? round(near.end) : null,
          rule: near ? 'quiet after speech' : 'quiet picture',
        })
      }
    }
    begin = -1
  }
  return quiet[0] || { at: duration, rule: 'no safe break', quiet: null, wordEnd: null }
}

// Use an existing silence only if the *rendered* line and both guards fit.
// The "after" preference is unconditional. No empty interval is inferred from
// missing ASR words alone, since a laugh or a clap may lie between them.
export function planEdit(pause, duration, rendered, turns, timing) {
  const hold = round(rendered)
  const after = timing === 'after' || pause.at >= duration - 0.04
  let at = after ? duration : pause.at
  let kind = after ? 'after' : 'extended'
  if (!after && pause.quiet) {
    const [begin, end] = pause.quiet
    const next = turns.find((t) => t.start > begin)
    const earliest = Math.max(at, begin + 0.075, (pause.wordEnd || 0) + 0.015)
    const last = Math.min(end, next?.start ?? duration) - 0.08
    const start = Math.ceil(earliest * 1000) / 1000
    if (last >= start + rendered && turns.every((t) => t.end <= start || t.start >= start + rendered)) {
      at = start
      kind = 'natural'
    }
  }
  const added = kind === 'natural' ? 0 : hold
  return { at, hold, added, kind, duration: round(duration + added) }
}
export function transcript(track, announcement, sound, plan) {
  let cues = track.turns
    .map((t) => ({ ...t, kind: 'speech', text: t.text.trim() }))
    .filter((t) => t.text)
  // Never turn an energy peak into a claim about laughter or emotion. Any
  // named sound event in the sample comes from its author's accessibility track.
  for (const event of sound) cues.push({ ...event, kind: 'sound' })
  if (plan) {
    const { at, hold } = plan
    const added = plan.added ?? hold
    cues = cues.map((c) => {
      const shifted = c.start >= at
      return {
        ...c,
        start: round(c.start + (shifted ? added : 0)),
        end: round(shifted ? c.end + added : Math.min(c.end, at)),
      }
    })
    cues.push({ start: round(at), end: round(at + hold), kind: 'description', text: announcement })
  }
  return cues.filter((c) => c.start < c.end).sort((a, b) => a.start - b.start)
}
export function clock(t, detailed = false) {
  const ms = Math.round(t * 1000),
    ss = Math.floor(ms / 1000)
  const base = [Math.floor(ss / 60), ss % 60].map((x) => String(x).padStart(2, '0')).join(':')
  return detailed ? '00:' + base + '.' + String(ms % 1000).padStart(3, '0') : base
}
export function vtt(cues) {
  return (
    'WEBVTT\n\n' +
    cues
      .map(
        (c) =>
          clock(c.start, true) +
          ' --> ' +
          clock(c.end, true) +
          '\n' +
          (c.kind === 'description' ? 'Description. ' : '') +
          c.text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
          '\n',
      )
      .join('\n')
  )
}
export function textTrack(cues) {
  return (
    cues
      .map(
        (c) =>
          '[' +
          clock(c.start, true).slice(3, 10) +
          '] ' +
          (c.kind === 'description' ? 'Description · ' : '') +
          c.text,
      )
      .join('\n') + '\n'
  )
}
