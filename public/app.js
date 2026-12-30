import { paths } from './icons.js'
const $ = (id) => document.getElementById(id)
const button = (id, fn) => $(id).addEventListener('click', protect(fn))
const player = $('film'),
  voice = $('voice'),
  dialog = $('dialog')
const tape = window.IOI_REPLAY
const html = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (k) =>
  '<svg viewBox="0 0 24 24" class="ic" data-i="' +
  k +
  '" aria-hidden="true">' +
  (paths[k] || paths['circle-help']) +
  '</svg>'
function fillIcons(el = document) {
  for (const item of el.querySelectorAll('[data-icon]'))
    item.insertAdjacentHTML('afterbegin', icon(item.dataset.icon))
}
function symbol(id, name, label) {
  const el = $(id)
  el.innerHTML = icon(name)
  if (label) {
    el.setAttribute('aria-label', label)
    el.title = label
  }
}
// Retain choices for the current tab even if persistent storage is unavailable.
const sessionPreferences = new Map()
function get(key, defaultValue) {
  if (sessionPreferences.has(key)) return sessionPreferences.get(key)
  try {
    return JSON.parse(localStorage.getItem('ioi.' + key)) ?? defaultValue
  } catch {
    return defaultValue
  }
}
function keep(key, value) {
  sessionPreferences.set(key, value)
  try {
    localStorage.setItem('ioi.' + key, JSON.stringify(value))
  } catch {}
}
function describeTime(t) {
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
}
function duration(t) {
  return describeTime(Math.round(t))
}
function rounded(t) {
  return (Math.round(t * 100) / 100).toString()
}
const label = (el, text) => el.setAttribute('aria-label', text)
const pressed = (id, value) => $(id).setAttribute('aria-pressed', !!value)
const show = (id, yes) => ($(id).hidden = !yes)
const say = (text) => {
  $('announce').textContent = ''
  requestAnimationFrame(() => {
    $('announce').textContent = text
  })
}
let timer
function notice(text) {
  if (dialog.open) {
    let line = $('modal-status')
    if (!line) {
      line = document.createElement('p')
      line.id = 'modal-status'
      line.className = 'modal-status'
      line.setAttribute('role', 'status')
      $('modal').append(line)
    }
    line.textContent = text
    line.scrollIntoView({ block: 'nearest' })
    return
  }
  clearTimeout(timer)
  $('notice').textContent = text
  timer = setTimeout(() => {
    $('notice').textContent = ''
  }, 3900)
}
function protect(fn) {
  return async (...args) => {
    try {
      return await fn(...args)
    } catch (err) {
      if (err.name !== 'AbortError') notice(err.message || 'Please try again.')
    }
  }
}
async function api(name, data, raw, extra = {}) {
  if (tape) return tape.call(name, data)
  const method = data === undefined && !raw ? 'GET' : 'POST'
  const init = { method, headers: { ...extra }, cache: 'no-store' }
  if (raw) init.body = raw
  else if (data !== undefined) {
    init.headers['Content-Type'] = 'application/json'
    init.body = JSON.stringify(data)
  }
  const res = await fetch('/api/' + name, init)
  let out
  try {
    out = await res.json()
  } catch {
    throw Error('The private listener is unavailable.')
  }
  if (!res.ok) throw Error(out.error || 'Please try again.')
  return out
}
const asset = (path) => (tape ? tape.url(path) : path)
const media = (clip, file, save = false) =>
  asset('/media/' + clip.id + '/' + file + '?v=' + clip.revision + (save ? '&save=1' : ''))
const prompt = (ticket, suffix) => asset('/voice/' + ticket + '/' + suffix + '.wav')
let book,
  c,
  version = 'during',
  rate = get('rate', 1),
  cc = get('captions', false)
let generations = 0,
  editing = 0,
  currentCue = -1,
  mode = 'transcript',
  response = null
let clippedEnd = null,
  pending = null,
  recorder = null,
  micTimeout = null,
  controller = 0,
  lastElement = null,
  voiceOwner = null
const content = () => c.formats[version] || c.formats.original
const effective = () => (book.preferences.timing === 'after' ? 'after' : 'during')
const formIsBusy = () => recorder?.state === 'recording'
function applyDisplay() {
  document.documentElement.classList.toggle('big', get('large', false))
  document.documentElement.classList.toggle('contrast', get('contrast', false))
}
function resetVoice() {
  if (voiceOwner === 'note' && $('hear-note')) $('hear-note').innerHTML = icon('play') + 'Play note'
  if (voiceOwner === 'example' || $('example').dataset.waiting === 'yes') exampleState(false)
  controller++
  voice.onended = null
  voice.onerror = null
  voice.pause()
  voice.removeAttribute('src')
  voice.load()
  voiceOwner = null
  if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  if ($('stop-voice')) $('stop-voice').hidden = true
}
function halt() {
  if (pending) restoreTranscript()
  else editing++
  if ($('accept')) $('accept').disabled = false
  player.pause()
  resetVoice()
  if (formIsBusy()) finishMic(false)
}
async function sayFile(url, owner, finished) {
  player.pause()
  resetVoice()
  const token = controller
  voiceOwner = owner
  voice.src = url
  voice.playbackRate = rate
  voice.onended = () => {
    if (token === controller) {
      voiceOwner = null
      if ($('stop-voice')) show('stop-voice', false)
      finished?.()
    }
  }
  voice.onerror = () => {
    if (token === controller && owner === 'note') unavailable()
  }
  try {
    await voice.play()
    if (token === controller && $('stop-voice')) show('stop-voice', true)
    return token === controller
  } catch (err) {
    if (controller !== token || err.name === 'AbortError') return false
    voiceOwner = null
    return false
  }
}
function unavailable() {
  resetVoice()
  response = null
  showAnswer({
    kind: 'none',
    text: 'This recording is no longer available. You can still listen to the video.',
  })
}
function setRate(value) {
  rate = value
  keep('rate', rate)
  player.playbackRate = rate
  voice.playbackRate = rate
  $('speed').textContent = rate + '×'
  label($('speed'), 'Playback speed, ' + rate + ' times. Change speed')
}
function syncButtons() {
  const playing = !player.paused && !player.ended
  symbol('play', playing ? 'pause' : 'play', playing ? 'Pause video' : 'Play video')
  symbol('mute', player.muted ? 'volume-x' : 'volume-2', player.muted ? 'Unmute video' : 'Mute video')
  pressed('mute', player.muted)
  pressed('captions', cc)
  pressed('raw', version === 'original')
  pressed('described', version !== 'original')
  $('described').disabled = c.status !== 'ready'
  $('timing-label').textContent =
    version === 'original'
      ? 'Original audio'
      : version === 'after' || c.proof.reason === 'no safe break'
        ? 'Describe at the end'
        : content().kind === 'natural'
          ? 'Describe in the gap'
          : 'Describe at the reveal'
  show('replay', !!c.description)
}
function waveform() {
  const active = content()
  const bars = Math.min(
    active.peaks.length,
    Math.max(25, Math.floor($('wave').getBoundingClientRect().width / 4.4)),
  )
  let lines = ''
  for (let i = 0; i < bars; i++) {
    const at = ((i + 0.5) * active.duration) / bars
    const accent = at >= active.at && at < active.at + active.hold
    const peak = Math.max(
      8,
      ...active.peaks.slice(
        Math.floor((i * active.peaks.length) / bars),
        Math.ceil(((i + 1) * active.peaks.length) / bars),
      ),
    )
    lines += '<span class="' + (accent ? 'talk' : '') + '" style="--h:' + peak + '%"></span>'
  }
  $('wave').innerHTML = lines
  tick()
}
function tick() {
  if (!c || !content()) return
  const active = content(),
    time = player.currentTime || 0
  const progress = player.ended ? 1 : Math.min(time / active.duration, 1)
  $('seek').value = String(Math.round(progress * 1000))
  $('seek').setAttribute('aria-valuetext', describeTime(time) + ' of ' + duration(active.duration))
  $('now').textContent = player.ended ? duration(active.duration) : describeTime(time)
  $('wave').style.setProperty('--at', progress * 100 + '%')
  const lines = $('wave').children
  for (let i = 0; i < lines.length; i++)
    lines[i].classList.toggle('played', i < progress * lines.length)
  const idx =
    player.ended || time < 0.026 ? -1 : active.cues.findIndex((q) => time >= q.start && time < q.end)
  if (idx !== currentCue) {
    currentCue = idx
    const line = active.cues[idx]
    const nodes = $('cues').querySelectorAll('[data-cue]')
    nodes.forEach((node, i) => {
      node.classList.toggle('active', idx === i && time > 0.025)
      if (idx === i && time > 0.025) node.setAttribute('aria-current', 'true')
      else node.removeAttribute('aria-current')
    })
    $('on-screen').textContent = line?.text || ''
    show('on-screen', !!(line && cc && (time > 0.025 || !player.paused)))
    show('cue-pill', line?.kind === 'description' && !player.ended)
  }
  if (clippedEnd !== null && time >= clippedEnd - 0.012) {
    const end = clippedEnd
    clippedEnd = null
    player.pause()
    if (Math.abs(time - end) > 0.02) player.currentTime = end
    say('End of description. Play to continue.')
  }
}
let raf
function animate() {
  cancelAnimationFrame(raf)
  tick()
  if (!player.paused && !player.ended) raf = requestAnimationFrame(animate)
}
function listCues() {
  const cues = content().cues
  $('cues').innerHTML = cues
    .map(
      (q, i) =>
        '<button class="cue ' +
        q.kind +
        '" data-cue="' +
        i +
        '"><span class="at"><span class="sr-only">Play at </span>' +
        duration(q.start) +
        '</span><span>' +
        (q.kind === 'description'
          ? '<span class="cue-description">' + icon('audio-lines') + 'Audio description</span>'
          : '') +
        html(q.text) +
        '</span></button>',
    )
    .join('')
  if (!cues.length)
    $('cues').innerHTML = '<p class="message">No speech transcript is available for this video.</p>'
  if (c.status === 'review')
    $('cues').insertAdjacentHTML(
      'beforeend',
      '<p class="message">I couldn’t recognize that confidently. Please check the suggested description.</p><button id="check-suggestion" class="quiet">Review suggestion</button>',
    )
  if ($('check-suggestion')) button('check-suggestion', review)
  $('cues')
    .querySelectorAll('[data-cue]')
    .forEach((b) => (b.onclick = protect(() => playAt(cues[Number(b.dataset.cue)].start))))
  currentCue = -100
  tick()
}
function setVersion(next, { position = 0, resume = false } = {}) {
  if (!c.formats[next]) next = 'original'
  player.pause()
  resetVoice()
  clippedEnd = null
  version = next
  player.poster = media(c, 'poster.jpg')
  player.setAttribute(
    'aria-label',
    c.title + '. ' + (next === 'original' ? 'Original video.' : 'Audio described video.'),
  )
  player.src = media(c, next + '.mp4')
  player.load()
  player.playbackRate = rate
  if (position > 0) player.currentTime = position
  $('length').textContent = duration(content().duration)
  $('cue-pill').innerHTML = icon('audio-lines') + 'Description'
  syncButtons()
  listCues()
  waveform()
  if (resume) playAt(position).catch((e) => notice(e.message))
}
function switchVersion(next) {
  if (next === version || !c.formats[next]) return
  const old = content(),
    nextTrack = c.formats[next]
  const t = player.ended ? 0 : player.currentTime
  const shift = old.added ?? old.hold
  const targetShift = nextTrack.added ?? nextTrack.hold
  const abs = shift && t > old.at ? Math.max(old.at, t - shift) : t
  const position = targetShift && abs > nextTrack.at ? abs + targetShift : abs
  setVersion(next, { position, resume: !player.paused })
  say(
    next === 'original'
      ? 'Original audio'
      : next === 'after'
        ? 'Description at the end'
        : 'Description at the reveal',
  )
}
async function playAt(t, end = null) {
  if (formIsBusy()) finishMic(false)
  resetVoice()
  clippedEnd = end
  if (typeof t === 'number') player.currentTime = Math.max(0, Math.min(t, content().duration))
  if (player.ended) player.currentTime = 0
  await player.play()
}
function togglePlay() {
  if (!voice.paused || formIsBusy()) {
    halt()
    say('Paused')
    return
  }
  if (!player.paused) {
    player.pause()
    return
  }
  return playAt()
}
async function replay() {
  if (!c.description) {
    review()
    return
  }
  if (version === 'original') setVersion(effective())
  const f = content()
  await playAt(f.at, f.at + f.hold)
}
function move(s) {
  clippedEnd = null
  resetVoice()
  player.currentTime = Math.max(0, Math.min(player.currentTime + s, content().duration))
}
function captions() {
  cc = !cc
  keep('captions', cc)
  currentCue = -99
  tick()
  syncButtons()
  say(cc ? 'Captions on' : 'Captions off')
}
async function maximize() {
  const frame = $('player')
  if (frame.classList.contains('maximized')) {
    frame.classList.remove('maximized')
    return
  }
  if (document.fullscreenElement) await document.exitFullscreen()
  else if (frame.requestFullscreen)
    try {
      await frame.requestFullscreen()
    } catch {
      frame.classList.add('maximized')
    }
  else frame.classList.add('maximized')
  syncSize()
}
function syncSize() {
  const large = !!document.fullscreenElement || $('player').classList.contains('maximized')
  symbol('expand', large ? 'minimize' : 'maximize', large ? 'Exit full screen' : 'Full screen')
  waveform()
}
function family() {
  $('family').innerHTML = book.clips
    .filter((k) => k.id !== c.id)
    .map((k) => {
      return (
        '<button class="related" data-id="' +
        html(k.id) +
        '"><span class="preview"><img alt="" src="' +
        html(media(k, 'poster.jpg')) +
        '"><span>' +
        duration((k.formats[effective()] || k.formats.original).duration) +
        '</span></span><span><strong>' +
        html(k.title) +
        '</strong><span class="related-meta">' +
        html(k.sender) +
        ' · ' +
        html(k.when) +
        '</span></span></button>'
      )
    })
    .join('')
  for (const b of $('family').querySelectorAll('button'))
    b.onclick = protect(() => select(b.dataset.id, true))
}
async function select(id, focus = false) {
  const next = book.clips.find((v) => v.id === id) || book.clips[0]
  if (!next) throw Error('No films are available yet. Run the example setup.')
  generations++
  editing++
  halt()
  c = next
  mode = 'transcript'
  response = null
  restoreTranscript()
  document.title = c.title + ' · In On It'
  $('title').textContent = c.title
  $('sender').textContent = c.sender
  $('sender-icon').textContent = c.sender[0] || '•'
  $('sent').textContent = c.when
  $('prepared').innerHTML =
    icon(c.status === 'ready' ? 'circle-check' : 'eye') +
    (c.status === 'ready' ? 'Description ready' : 'Review needed')
  $('query').value = c.question || ''
  $('query').placeholder = c.question || 'Ask about your recordings'
  show('question', book.person.library)
  show('guest-notice', !book.person.library)
  show('example', !!c.question && ['orbit', 'dino'].includes(c.id) && book.person.library)
  show('ask-hint', false)
  show('mic', book.config.mic && !!window.MediaRecorder && !!navigator.mediaDevices?.getUserMedia)
  label($('edit'), book.config.import ? 'Review or edit description' : 'About this description')
  symbol(
    'edit',
    book.config.import ? 'pencil-line' : 'info',
    book.config.import ? 'Review or edit description' : 'About this description',
  )
  // No hidden posters or video requests while the static preview is on its first screen.
  if (!(
    tape?.web &&
    document.body.classList.contains('is-entering') &&
    c.id === 'dino' &&
    c.formats.during
  )) {
    setVersion(effective())
    family()
  }
  if (focus) {
    $('title').focus({ preventScroll: true })
    window.scrollTo({ top: 0, behavior: 'instant' })
    say(c.title + ' is ready.')
  }
  const previous = generations
  if (book.person.library && book.preferences.archive) {
    const { connection } = await api('linked', { id: c.id }).catch(() => ({}))
    if (previous === generations && connection && mode === 'transcript' && !pending) {
      show('ask-hint', true)
      $('ask-hint').innerHTML =
        '<button id="linked" class="text-button">' +
        icon('bookmark-check') +
        'Your saved recording</button>'
      button('linked', () => showAnswer(connection))
    }
  }
}
async function load(prefer, focus = false) {
  book = await api('library')
  $('person').textContent = book.person.label
  $('face').dataset.initial = book.person.label[0]
  label($('account'), book.person.label + ', listener profile')
  show('archive', book.person.library)
  show('add', book.config.import)
  $('disclosure').textContent =
    (tape?.web ? 'Interactive replay · ' : tape ? 'Offline preview · ' : '') +
    'Fictional family · Original animation and synthetic voices'
  show('boot', false)
  show('content', true)
  setRate(rate)
  await select(prefer || book.clips[0]?.id, focus)
}

// Asking is separate from playback. Private sound is never prefetched by a page load.
function restoreTranscript(focus = false) {
  editing++
  pending = null
  resetVoice()
  mode = 'transcript'
  response = null
  show('qa', false)
  show('conversation', true)
  $('qa').replaceChildren()
  $('question').classList.toggle('compact-first', true)
  $('send').disabled = false
  $('query').disabled = false
  if (focus) {
    $('query').placeholder = c.question || 'Ask a question'
    $('query').value = c.question || ''
    $('query').focus()
  }
}
function right(bodyText) {
  mode = 'answer'
  $('question').classList.remove('compact-first')
  show('conversation', false)
  show('qa', true)
  $('qa').innerHTML =
    '<div class="panel-title"><button class="text-button" id="to-transcript">' +
    icon('arrow-left') +
    'Transcript</button><button class="bare compact" id="stop-voice" aria-label="Stop speaking" title="Stop speaking" hidden>' +
    icon('circle-stop') +
    '</button></div>' +
    bodyText
  button('to-transcript', () => restoreTranscript(true))
  button('stop-voice', () => {
    resetVoice()
    say('Stopped')
    if ($('hear-note')) $('hear-note').innerHTML = icon('play') + 'Play recording'
  })
}
function bubble(text) {
  return text ? '<p class="question-bubble">' + html(text) + '</p>' : ''
}
const action = (id, text, ico, secondary = false) =>
  '<button type="button" class="' +
  (secondary ? 'quiet' : 'cta') +
  '" id="' +
  id +
  '">' +
  (ico ? icon(ico) : '') +
  html(text) +
  '</button>'
function findWords() {
  openModal(
    'Find exact words',
    '<form id="quote-form"><p>Search the recordings you can hear. A phrase can find a note without connecting it to this video.</p><label for="quote-input">Words you remember</label><input id="quote-input" type="text" required autocomplete="off" maxlength="125" aria-describedby="quote-help"><p id="quote-help" class="fine">Enter 2 to 14 words in a row. You can also ask the player “Find the words…” followed by your phrase.</p><button class="cta" type="submit">' +
      icon('search') +
      'Search recordings</button></form>',
  )
  $('quote-form').onsubmit = protect(async (event) => {
    event.preventDefault()
    const phrase = $('quote-input').value.trim()
    const count = phrase.match(/[\p{L}\p{N}]+/gu)?.length || 0
    if (count < 2 || count > 14) {
      notice('Try a phrase of two to fourteen words.')
      $('quote-input').focus()
      return
    }
    closeModal()
    await question('Find the words “' + phrase + '”')
  })
  $('quote-input').focus()
}
function showAnswer(r, q = '', spokenPrompt = false) {
  response = r
  let actions = ''
  if (r.kind === 'offer')
    actions = action('accept', 'Play note', 'play') + action('decline', 'Not now', '', true)
  if (r.kind === 'choice')
    actions = r.choices.map((n, i) => action('choice-' + i, n.age, 'play', true)).join('')
  if (r.kind === 'none') {
    if (!r.direct && c.id === 'orbit' && pairedCuts())
      actions = action('see-both', 'Compare both cuts', 'panels-top-left')
    if (book.person.library && book.preferences.archive)
      actions += action('find-words', 'Find exact words', 'search', true)
    if (c.description) actions += action('review-film', 'Replay description', 'repeat-1', true)
  }
  const proof =
    r.kind === 'offer'
      ? '<p class="message">' +
        icon('lock-keyhole') +
        ' Private · ' +
        duration(r.duration) +
        ' · Plays only if you choose</p>'
      : ''
  right(
    bubble(q) +
      '<div class="reply-box"><h2 class="answer" id="reply-text" tabindex="-1">' +
      icon('audio-lines') +
      html(r.text) +
      '</h2><div class="reply-actions">' +
      actions +
      '</div>' +
      (r.direct && r.kind !== 'none'
        ? '<p class="message">Exact words only. No connection to the video assumed.</p>'
        : '') +
      proof +
      '</div>',
  )
  if ($('accept')) button('accept', () => playNote(r))
  if ($('decline')) button('decline', () => restoreTranscript(true))
  if ($('find-words')) button('find-words', findWords)
  if ($('see-both')) button('see-both', compareWedding)
  if ($('review-film'))
    button('review-film', () => {
      restoreTranscript()
      return replay()
    })
  r.choices?.forEach((choice, i) => button('choice-' + i, () => playNote({ ...choice, kind: 'offer' })))
  if (!spokenPrompt) say(r.text)
}
async function playNote(r) {
  if (!r?.ticket) return
  player.pause()
  resetVoice()
  const request = ++editing
  if ($('accept')) $('accept').disabled = true
  let data
  try {
    data = await api('note', { ticket: r.ticket })
  } catch {
    if (request === editing) unavailable()
    return
  }
  if (request !== editing) return
  response = r
  const familyReply = !r.direct && c.id === 'dino' && book.person.canSwitch && data.sampleReply === true
  mode = 'recording'
  right(
    '<section class="reply-box"><h2 class="answer" id="note-heading" tabindex="-1">Your voice note</h2><div class="note-card"><strong>' +
      html(data.age) +
      ' · ' +
      duration(data.duration) +
      '</strong><p>' +
      html(data.text) +
      '</p><div class="control-line"><button id="hear-note" class="text-button">' +
      icon('pause') +
      'Pause</button>' +
      (r.direct
        ? ''
        : '<button id="save-note" class="bare compact" title="Remember this connection" aria-label="Remember this connection" aria-pressed="' +
          !!r.saved +
          '">' +
          icon(r.saved ? 'bookmark-check' : 'bookmark') +
          '</button>') +
      '</div></div>' +
      (data.evidence
        ? '<button type="button" class="text-button why" id="why">' +
          icon('info') +
          (r.direct ? 'Show matched words' : 'Why this note?') +
          '</button>'
        : '') +
      '<div class="reply-actions">' +
      (familyReply
        ? action('hear-reply', 'Hear Dad’s reply', 'message-circle', true)
        : action('finish-note', 'Back to transcript', 'arrow-left', true)) +
      '</div><p class="message" id="narrative">' +
      (familyReply
        ? 'A fictional reply. Nothing will be sent.'
        : 'This note stays separate from your video.') +
      '</p></section>',
  )
  mode = 'recording'
  function labelNote(playing) {
    if ($('hear-note'))
      $('hear-note').innerHTML = icon(playing ? 'pause' : 'play') + (playing ? 'Pause' : 'Play note')
  }
  const play = async () => {
    labelNote(true)
    const ok = await sayFile(prompt(r.ticket, 'note'), 'note', () => {
      labelNote(false)
      if (familyReply && $('hear-reply') && document.activeElement === $('hear-note') && !dialog.open)
        $('hear-reply').focus()
    })
    if (!ok) labelNote(false)
  }
  button('hear-note', async () => {
    if (voiceOwner === 'note' && !voice.paused) {
      voice.pause()
      labelNote(false)
      return
    }
    if (voiceOwner === 'note' && voice.paused && !voice.ended) {
      await api('note', { ticket: r.ticket }).catch(() => {
        unavailable()
        throw Error('Recording unavailable.')
      })
      await voice.play()
      labelNote(true)
      return
    }
    await play()
  })
  if ($('why'))
    button('why', async () => {
      const before = generations
      let live
      try {
        live = await api('note', { ticket: r.ticket })
      } catch {
        return unavailable()
      }
      if (before !== generations || mode !== 'recording' || !live.evidence) return
      if (live.evidence.quote) {
        openModal(
          'Matched words',
          '<p>Your recording includes <strong>“' +
            html(live.evidence.quote) +
            '”</strong>.</p><blockquote>' +
            html(live.text) +
            '</blockquote><p class="fine">You asked to find a phrase in your recordings. The agent hasn’t linked this note to the video.</p>',
        )
        return
      }
      const { clue, subject, occasion, spoken, extra } = live.evidence
      const links =
        occasion && spoken
          ? 'The scene is about a ' + html(occasion) + '. This recording says “' + html(spoken) + '”.'
          : extra
            ? 'Both also mention “' + html(extra) + '”.'
            : ''
      openModal(
        'Why this note?',
        '<p>You asked about <strong>' +
          html(clue) +
          '</strong>. The description and your recording both mention a <strong>' +
          html(subject) +
          '</strong>. ' +
          links +
          '</p>' +
          '<h3>From this video</h3><blockquote>' +
          html(c.description) +
          '</blockquote><h3>From the note</h3><blockquote>' +
          html(live.text) +
          '</blockquote>' +
          '<p class="fine">These clues suggest a connection. Only you can confirm it. The bookmark saves this pairing for these exact versions.</p>',
      )
    })
  if ($('save-note'))
    button('save-note', async () => {
      const result = await api('remember', { ticket: r.ticket, save: !r.saved })
      r.saved = result.saved
      symbol(
        'save-note',
        r.saved ? 'bookmark-check' : 'bookmark',
        r.saved ? 'Forget this connection' : 'Remember this connection',
      )
      pressed('save-note', r.saved)
      notice(r.saved ? 'Saved for this exact video and recording.' : 'Connection removed.')
      if (r.saved) {
        show('ask-hint', true)
        $('ask-hint').innerHTML =
          '<button id="linked" class="text-button">' +
          icon('bookmark-check') +
          'Your saved recording</button>'
        button('linked', () => showAnswer(r))
      } else show('ask-hint', false)
    })
  if ($('finish-note')) button('finish-note', () => restoreTranscript(true))
  if ($('hear-reply'))
    button('hear-reply', async () => {
      labelNote(false)
      $('narrative').innerHTML = '<strong>Dad</strong> · “So, did the best man give a speech?”'
      if (pairedCuts() && !$('other-cut')) {
        $('narrative').insertAdjacentHTML(
          'afterend',
          '<button id="other-cut" class="text-button change-picture">' +
            icon('film') +
            'Play a different ending' +
            icon('arrow-right') +
            '</button>',
        )
        $('other-cut').setAttribute(
          'aria-description',
          'The same wedding audio with a different picture.',
        )
        button('other-cut', () => switchCut('orbit'))
      }
      if (
        !(await sayFile(asset('/sample/reply.wav'), 'dad', () => {
          if ($('other-cut') && document.activeElement === $('hear-reply') && !dialog.open)
            $('other-cut').focus()
        }))
      )
        notice('The reply is written below the note.')
    })
  await play()
  if ($('hear-note')) $('hear-note').focus({ preventScroll: true })
}
async function hearOffer(r) {
  if (!get('readAnswers', true) || !r.ticket) return
  const started = editing
  show('stop-voice', true)
  const ok = await sayFile(prompt(r.ticket, 'offer'), 'offer', () => show('stop-voice', false))
  if (response !== r) return
  show('stop-voice', ok && voiceOwner === 'offer')
  if (!ok && started === editing) say(r.text)
}
async function question(q, spoken = false) {
  if (!q || !q.trim()) {
    notice('Ask a question first.')
    $('query').focus()
    return
  }
  player.pause()
  resetVoice()
  const n = ++editing
  const prev = response
  pending = q
  $('send').disabled = true
  right(
    bubble(q) +
      '<div class="reply-box"><p class="message" role="status">Checking your recordings…</p></div>',
  )
  let r
  try {
    r = await api('ask', { id: c.id, revision: c.revision, question: q })
  } catch (err) {
    if (n === editing) restoreTranscript()
    throw err
  }
  if (n !== editing) return
  pending = null
  $('send').disabled = false
  $('query').value = ''
  $('query').placeholder = 'Ask another question'
  if (r.kind === 'command') {
    restoreTranscript()
    switch (r.action) {
      case 'confirm':
        if (prev?.ticket) return playNote(prev)
        notice('Ask about a recording first.')
        break
      case 'stop':
        halt()
        say('Stopped')
        break
      case 'after':
      case 'during':
        await timingChoice(r.action)
        break
      case 'reveal':
        await replay()
        break
      case 'original':
        switchVersion('original')
        await playAt(0)
        break
    }
    return
  }
  const reading = get('readAnswers', true) && (r.kind === 'offer' || (spoken && r.kind === 'none'))
  showAnswer(r, q, reading)
  if ($('accept')) $('accept').focus({ preventScroll: true })
  else ($('see-both') || $('to-transcript')).focus({ preventScroll: true })
  if (r.kind === 'offer') await hearOffer(r)
  else if (spoken && r.kind === 'none' && reading) {
    const heard = await sayFile(
      asset(
        r.direct
          ? r.invalid
            ? '/sample/quote-invalid.wav'
            : '/sample/quote-none.wav'
          : '/sample/none.wav',
      ),
      'none',
    )
    if (!heard && response === r && n === editing) say(r.text)
  }
}
function exampleState(playing) {
  $('example').dataset.waiting = 'no'
  symbol(
    'example',
    playing ? 'circle-stop' : 'headphones',
    playing ? 'Stop Dad’s question' : 'Hear Dad ask this question',
  )
  $('example').insertAdjacentText('beforeend', playing ? 'Stop' : 'Hear Dad')
}
async function demonstrate() {
  if (voiceOwner === 'example' || $('example').dataset.waiting === 'yes') {
    halt()
    exampleState(false)
    return
  }
  if (!c.question) return
  const url = asset('/sample/ask.wav')
  $('query').value = c.question
  const token = ++editing
  const heard = book.config.mic
    ? fetch(url)
        .then((t) => t.blob())
        .then((blob) => api('hear', undefined, blob))
        .catch(() => null)
    : Promise.resolve(null)
  exampleState(true)
  const ok = await sayFile(
    url,
    'example',
    protect(async () => {
      $('example').dataset.waiting = 'yes'
      const spoken = await heard
      if (token !== editing || $('example').dataset.waiting !== 'yes') return
      exampleState(false)
      const text = spoken?.text || c.question
      $('query').value = text
      await question(text, true)
    }),
  )
  if (!ok && token === editing) {
    exampleState(false)
    await question(c.question, true)
  }
}
async function startMic() {
  if (formIsBusy()) {
    finishMic(true)
    return
  }
  if (!get('micOK', false)) {
    openModal(
      'Ask with your voice',
      '<p>Tap the microphone, speak, then tap again. Recording stops automatically after eight seconds.</p><p>Deepgram will transcribe this question through your private Sprite. The original microphone recording stays out of your archive.</p><div class="group">' +
        action('consent', 'Continue to microphone', 'mic') +
        action('justtype', 'Use the keyboard', 'type', true) +
        '</div>',
    )
    button('consent', () => {
      keep('micOK', true)
      closeModal()
      return startMic()
    })
    button('justtype', () => {
      closeModal()
      $('query').focus()
    })
    return
  }
  player.pause()
  resetVoice()
  let stream
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
    })
    const mime = ['audio/webm', 'audio/mp4', 'audio/ogg'].find((v) => MediaRecorder.isTypeSupported(v))
    const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    recorder = r
    const data = []
    const context = generations
    r.ondataavailable = (e) => {
      if (e.data.size) data.push(e.data)
    }
    r.onstop = protect(async () => {
      clearTimeout(micTimeout)
      stream.getTracks().forEach((t) => t.stop())
      symbol('mic', 'mic', 'Record a question')
      $('mic').classList.remove('recording')
      if (!r.commit || context !== generations) {
        $('query').placeholder = 'Ask a question'
        return
      }
      $('query').placeholder = 'Listening…'
      const out = await api('hear', undefined, new Blob(data, { type: r.mimeType.split(';')[0] }))
      if (context !== generations) return
      if (!out.text) {
        $('query').placeholder = 'Ask a question'
        notice('I missed that. Try typing your question.')
        return
      }
      $('query').value = out.text
      await question(out.text, true)
    })
    $('query').value = ''
    $('query').placeholder = 'Listening…'
    symbol('mic', 'circle-stop', 'Finish recording')
    $('mic').classList.add('recording')
    r.start()
    micTimeout = setTimeout(() => finishMic(true), 8000)
    say('Listening. Press the microphone again to finish.')
  } catch {
    stream?.getTracks().forEach((t) => t.stop())
    $('query').focus()
    notice('The microphone isn’t available. You can type the same question.')
  }
}
function finishMic(commit) {
  if (!formIsBusy()) return
  recorder.commit = commit
  recorder.stop()
  recorder.stream.getTracks().forEach((t) => t.stop())
}

function openModal(title, details) {
  if (!dialog.open) {
    lastElement = document.activeElement
    halt()
  }
  $('dialog-title').textContent = title
  $('modal').innerHTML = details
  $('modal').scrollTop = 0
  if (!dialog.open) dialog.showModal()
  $('dismiss').focus({ preventScroll: true })
}
function closeModal() {
  if (dialog.open) dialog.close()
}
const option = (id, ico, title, body, active = false) =>
  '<button class="option" id="' +
  id +
  '" aria-pressed="' +
  active +
  '">' +
  icon(ico) +
  '<span>' +
  html(title) +
  (body ? '<small>' + html(body) + '</small>' : '') +
  '</span>' +
  (active ? icon('check') : '') +
  '</button>'
const item = (id, ico, title, body) =>
  '<button class="item" id="' +
  id +
  '">' +
  icon(ico) +
  '<span>' +
  html(title) +
  (body ? '<small>' + html(body) + '</small>' : '') +
  '</span>' +
  icon('chevron-right') +
  '</button>'
const toggle = (id, title, body, active) =>
  '<label class="toggle" for="' +
  id +
  '"><span>' +
  html(title) +
  (body ? '<small>' + html(body) + '</small>' : '') +
  '</span><input type="checkbox" role="switch" id="' +
  id +
  '"' +
  (active ? ' checked' : '') +
  '></label>'
const group = (inner) => '<div class="group">' + inner + '</div>'
const on = (id, fn) =>
  $(id).addEventListener(
    'change',
    protect(() => fn($(id).checked)),
  )
const canSave = () => book.person.owner || (book.person.canSwitch && book.person.role === 'listener')
async function patch(changes) {
  if (canSave()) book.preferences = await api('preferences', changes)
  else book.preferences = { ...book.preferences, ...changes }
}
async function timingChoice(next) {
  if (next !== 'original') await patch({ timing: next })
  closeModal()
  switchVersion(next)
  family()
  notice(
    next === 'original'
      ? 'Playing the original sound.'
      : next === 'during'
        ? 'Descriptions will play at a safe pause.'
        : 'Descriptions will play at the end.',
  )
}
function timing() {
  const safe = c.proof.reason !== 'no safe break'
  openModal(
    'When should I describe it?',
    group(
      option(
        'at-reveal',
        'audio-lines',
        'At the reveal',
        safe
          ? c.formats.during?.kind === 'natural'
            ? 'Fit the description into the existing quiet gap. The picture keeps moving.'
            : 'Pause briefly after the speaker finishes. The original audio resumes in full.'
          : 'No quiet break was found in this video. I’ll wait until the end.',
        version === 'during',
      ) +
        option(
          'at-end',
          'clock-3',
          'After the video',
          'Let everyone finish, then describe the picture.',
          version === 'after',
        ) +
        option(
          'only-video',
          'volume-2',
          'Original only',
          'Listen to this video without a description.',
          version === 'original',
        ),
    ) +
      '<p class="fine">' +
      (book.person.owner
        ? 'Your first two choices also set the timing for new videos.'
        : 'These controls change playback for this visit.') +
      '</p>',
  )
  button('at-reveal', () => timingChoice('during'))
  button('at-end', () => timingChoice('after'))
  button('only-video', () => timingChoice('original'))
  if (c.status !== 'ready') {
    $('at-reveal').disabled = true
    $('at-end').disabled = true
  }
}
function speed() {
  const list = [0.75, 1, 1.25, 1.5, 1.75, 2]
  openModal(
    'Playback speed',
    group(
      list
        .map((v, i) =>
          option('speed-' + i, 'gauge', v + '×', v === 1 ? 'Normal speed' : '', v === rate),
        )
        .join(''),
    ),
  )
  list.forEach((v, i) =>
    button('speed-' + i, () => {
      setRate(v)
      closeModal()
      say('Playback speed ' + v + ' times')
    }),
  )
}
function shortcutsSwitch() {
  return toggle(
    'setting-keys',
    'Single-key shortcuts',
    'Use D, Q and other letter keys outside text fields. You can turn these off for a screen reader.',
    get('keyShortcuts', true),
  )
}
function accessBefore() {
  introAudio.pause()
  openModal(
    'Listening settings',
    '<p>Keep control of the voices you hear. These choices also apply in the player.</p>' +
      toggle(
        'reader-prompts',
        'Use my screen reader for prompts',
        'Skip the app’s spoken answers. Video descriptions, requested voice notes and the example dialogue still play.',
        !get('readAnswers', true),
      ) +
      shortcutsSwitch() +
      toggle(
        'intro-cc',
        'Captions in the player',
        'Show dialogue, descriptions and sounds over the video.',
        cc,
      ) +
      group(action('back-intro', 'Back to listening', 'headphones')),
  )
  on('reader-prompts', (value) => keep('readAnswers', !value))
  on('intro-cc', captions)
  on('setting-keys', (v) => keep('keyShortcuts', v))
  button('back-intro', () => {
    closeModal()
    $('hear-first').focus()
  })
}
function preferences() {
  openModal(
    'Listening settings',
    item(
      'when',
      'clock-3',
      'Description timing',
      effective() === 'after' ? 'After the video' : 'At the reveal',
    ) +
      '<h3>Playback</h3>' +
      toggle('setting-cc', 'Captions', 'Show words and sounds over the picture.', cc) +
      toggle(
        'setting-read',
        'Read answers aloud',
        'Turn this off if you use a screen reader for prompts.',
        get('readAnswers', true),
      ) +
      shortcutsSwitch() +
      '<h3>Display</h3>' +
      toggle('setting-large', 'Larger text', 'Increase text and control sizes.', get('large', false)) +
      toggle('setting-contrast', 'High contrast', 'Darken text and borders.', get('contrast', false)) +
      group(item('key-help', 'info', 'Keyboard shortcuts', 'Space to play or pause. Escape to stop.')),
  )
  button('when', timing)
  button('key-help', shortcuts)
  on('setting-cc', captions)
  for (const [id, k] of [
    ['setting-read', 'readAnswers'],
    ['setting-keys', 'keyShortcuts'],
    ['setting-large', 'large'],
    ['setting-contrast', 'contrast'],
  ])
    on(id, (v) => {
      keep(k, v)
      applyDisplay()
    })
}
function shortcuts() {
  openModal(
    'Keyboard shortcuts',
    '<p class="fine">Shortcuts work outside the question box. Press Tab to reach each control.</p>' +
      [
        ['Space', 'Play or pause'],
        ['Esc', 'Stop audio or close a dialog'],
        ['←   →', 'Move five seconds'],
        ['D', 'Replay the description'],
        ['O', 'Switch to the original sound'],
        ['C', 'Toggle captions'],
        ['M', 'Mute the video'],
        ['Q', 'Ask a question'],
        ['F', 'Full screen'],
        ['?', 'Keyboard shortcuts'],
      ]
        .map(([k, v]) => '<div class="line"><span>' + v + '</span><kbd>' + k + '</kbd></div>')
        .join(''),
  )
}
function pairedCuts() {
  return ['dino', 'orbit'].every((id) =>
    book.clips.some(
      (k) => k.id === id && k.status === 'ready' && !k.proof.corrected && k.formats.during,
    ),
  )
}
function compareWedding() {
  if (!pairedCuts()) return
  const cuts = ['dino', 'orbit'].map((id) => book.clips.find((k) => k.id === id))
  const examples = cuts
    .map(
      (k) =>
        '<article class="pair-row"><img alt="" src="' +
        html(media(k, 'poster.jpg')) +
        '"><div><h3>' +
        html(k.title) +
        '</h3><p>' +
        html(k.description) +
        '</p><button class="text-button" id="choose-' +
        k.id +
        '" aria-label="Play this cut, ' +
        html(k.title) +
        '">' +
        icon('play') +
        'Play this cut</button></div></article>',
    )
    .join('')
  openModal(
    'Same voices, different picture',
    '<p>These two clips use the same 6.55 seconds of original sound. Only the cake topper changes.</p>' +
      '<div class="pair-list">' +
      examples +
      '</div>' +
      (book.person.canSwitch && book.person.library
        ? '<p class="fine">Ask Dad’s question on both cuts. The agent needs a detail from the picture before it can suggest a recording.</p>'
        : '') +
      '<p class="fine">Both videos are staged. The two original soundtracks match when decoded to mono at 16 kHz.</p>',
  )
  for (const k of cuts) button('choose-' + k.id, () => switchCut(k.id))
}
async function switchCut(id) {
  closeModal()
  const open = select(id)
  $('play').focus({ preventScroll: true })
  window.scrollTo({ top: 0, behavior: 'instant' })
  const playback = playSample()
  await Promise.all([open, playback])
}
function options() {
  const files = ['mp4', 'txt', 'vtt']
  const links = files.map(
    (ext, i) =>
      '<a class="item" download="' +
      html(c.title + ' - ' + version + '.' + ext) +
      '" href="' +
      html(media(c, version + '.' + ext, true)) +
      '">' +
      icon(['download', 'file-text', 'captions'][i]) +
      '<span>' +
      ['Download this video', 'Download transcript', 'Download captions'][i] +
      '<small>' +
      [
        version === 'original' ? 'Original sound · MP4' : 'Audio described · MP4',
        'Plain text · TXT',
        'Timed subtitles · WebVTT',
      ][i] +
      '</small></span></a>',
  )
  openModal(
    'Video options',
    '<p class="fine">The video and transcript leave out your private recordings and questions.</p>' +
      group(
        (pairedCuts() && ['dino', 'orbit'].includes(c.id)
          ? item(
              'pair-options',
              'panels-top-left',
              'Compare both cuts',
              'Hear what changes with a different picture.',
            )
          : '') +
          links.join('') +
          item(
            'see-proof',
            'scan',
            'How it was made',
            'View the frames, timing and recording choices.',
          ) +
          item(
            'about-edit',
            'pencil-line',
            book.config.import ? 'Review description' : 'Description details',
            'Check what the agent recognized.',
          ),
      ),
  )
  if ($('pair-options')) button('pair-options', compareWedding)
  button('see-proof', activity)
  button('about-edit', review)
}
function profile() {
  const p = book.person
  const signed = p.role === 'member'
  openModal(
    'Who’s listening?',
    (p.canSwitch
      ? '<p class="fine">' +
        (tape
          ? 'This preview includes fictional sample recordings. Switch views to try the experience.'
          : 'These two views use a fictional family. WorkOS access is tested with separate signed-in staging sessions.') +
        '</p>' +
        group(
          option(
            'as-dad',
            'headphones',
            'Dad',
            'Listen, ask questions and open personal recordings.',
            p.role === 'listener',
          ) +
            option(
              'as-guest',
              'users-round',
              'Guest',
              'Watch the same films without the private archive.',
              p.role === 'guest',
            ),
        )
      : '<p>Signed in as ' + html(p.label) + '.</p>') +
      (p.canSignIn && !signed
        ? '<a class="quiet fill" href="/login">' +
          icon('lock-keyhole') +
          'Sign in with WorkOS</a><p class="fine" style="margin-top:13px">Signing in starts with no recording access. Permissions are granted separately.</p>'
        : '') +
      (signed
        ? '<form action="/logout" method="post"><button class="quiet" type="submit">Sign out</button></form>'
        : ''),
  )
  if (p.canSwitch)
    for (const [id, role] of [
      ['as-dad', 'listener'],
      ['as-guest', 'guest'],
    ])
      button(id, async () => {
        await api('view', { role })
        closeModal()
        await load(c.sample ? c.id : 'dino', true)
        notice('Listening as ' + book.person.label + '.')
      })
}
function review() {
  const ready = c.status === 'ready'
  const intro = ready
    ? 'The words below stay with this version of the video.'
    : 'I’m unsure about this picture. You can hear my guess, change the description or leave the original as it is.'
  openModal(
    ready ? 'Description' : 'Review this frame',
    '<div class="review-lead"><img src="' +
      html(media(c, 'poster.jpg')) +
      '" class="modal-poster" alt="' +
      html(c.alt) +
      '"><div><p>' +
      intro +
      '</p>' +
      (!ready && book.config.import && c.suggestion
        ? action('preview-guess', 'Hear my guess', 'headphones', true)
        : '') +
      '</div></div>' +
      (book.config.import
        ? '<form id="edit-form"><label>Words to read aloud<textarea maxlength="145" rows="3" required id="editor">' +
          html(c.description || c.suggestion || '') +
          '</textarea></label>' +
          toggle(
            'learn',
            'Recognize this again',
            'Keep this frame on this device as a private visual reference.',
            false,
          ) +
          '<p class="fine">Use visible details. Keep personal stories in your notes. New edits use the system voice.</p><button type="submit" class="cta">Save and prepare video</button></form>'
        : '<blockquote>' +
          html(c.description || c.suggestion) +
          '</blockquote><p class="fine">' +
          (c.sample
            ? 'A visual model compared the clip with separately rendered object portraits. The example dialogue and sound labels were reviewed.'
            : 'Only the listener can edit the description.') +
          '</p>'),
  )
  if ($('preview-guess'))
    button('preview-guess', async () => {
      const b = $('preview-guess')
      const initial = b.innerHTML
      const done = () => {
        b.innerHTML = icon('headphones') + 'Hear my guess'
      }
      if (voiceOwner === 'draft') {
        resetVoice()
        done()
        return
      }
      b.innerHTML = icon('circle-stop') + 'Stop listening'
      const ok = await sayFile(
        '/preview.wav?id=' + encodeURIComponent(c.id) + '&v=' + c.revision,
        'draft',
        done,
      )
      if (!ok) {
        done()
        if (dialog.open && !voiceOwner && initial.includes('Hear my guess') && b.isConnected)
          notice('The suggestion is written in the description field.')
      }
    })
  if ($('edit-form'))
    $('edit-form').onsubmit = protect(async (e) => {
      resetVoice()
      e.preventDefault()
      if ($('preview-guess')) $('preview-guess').innerHTML = icon('headphones') + 'Hear my guess'
      const text = $('editor').value.trim()
      if (!text) return
      const submit = e.currentTarget.querySelector('[type=submit]')
      await busy(submit, 'Preparing both versions…', async () => {
        const changed = await api('correct', {
          id: c.id,
          revision: c.revision,
          text,
          learn: $('learn').checked,
        })
        closeModal()
        await load(changed.id, true)
        notice('Updated. Earlier recordings stay separate.')
      })
    })
}
async function busy(b, text, fn) {
  const old = b.innerHTML
  if (b.disabled) return
  b.disabled = true
  b.textContent = text
  try {
    return await fn()
  } finally {
    if (b.isConnected) {
      b.innerHTML = old
      b.disabled = false
    }
  }
}
async function archive() {
  const full = book.person.canSwitch && book.person.role === 'listener'
  const p = book.preferences
  const list = full ? await api('recordings') : []
  openModal(
    'Your recordings',
    '<p>Recordings play only when you ask. They stay out of the video and its transcript.</p>' +
      (canSave()
        ? toggle(
            'allow-search',
            'Search my recordings',
            'Allow the agent to look for a name or phrase when I ask.',
            p.archive,
          )
        : '') +
      (p.archive
        ? group(
            item(
              'lookup-quote',
              'search',
              'Find exact words',
              'Look up a phrase you remember hearing.',
            ),
          )
        : '') +
      (full
        ? '<h3>Approved sources</h3><p class="fine">' +
          (tape
            ? 'This preview includes all four fictional recordings.'
            : book.person.temporary
              ? 'Try disabling a fictional recording. These are temporary controls for your session.'
              : 'Switch a recording off to exclude it from future searches and playback.') +
          '</p>' +
          list
            .map((n, i) =>
              toggle(
                'recording-' + i,
                (n.clues.join(', ') || 'Unlabeled note') + ' · ' + duration(n.duration),
                (n.custom ? 'Your note' : 'Family example') + ' · ' + n.age,
                n.enabled,
              ),
            )
            .join('')
        : '<p class="fine">This listening session checks access separately for every recording. Try asking about the current video.</p>') +
      (full && book.person.owner && !tape
        ? group(
            item(
              'new-note',
              'plus',
              'Add a recording',
              'Choose a short audio file and its transcript.',
            ),
          )
        : '') +
      (full
        ? '<div class="muted"><strong>Try the two Pickles</strong><p class="fine">Turn off the note from 12 years ago. Ask about Pickles again. The other note is about a bird.</p></div>'
        : ''),
  )
  if ($('lookup-quote')) button('lookup-quote', findWords)
  if ($('allow-search'))
    on('allow-search', async (v) => {
      await patch({ archive: v })
      restoreTranscript()
      show('ask-hint', false)
      await archive()
      notice(v ? 'Search is on.' : 'Search is off.')
    })
  list.forEach((n, i) =>
    on('recording-' + i, async (enabled) => {
      await api('recordings', { id: n.id, enabled })
      restoreTranscript()
      show('ask-hint', false)
      notice(enabled ? 'Recording available.' : 'Recording excluded.')
    }),
  )
  if ($('new-note')) button('new-note', newNote)
}
function newNote() {
  openModal(
    'Add a private note',
    '<form id="new-recording"><p class="fine">Use a recording you have permission to keep. This file and its text stay on this computer. WAV and MP3 work best.</p><label>Audio up to 45 seconds<input type="file" id="sound-file" accept=".wav,.mp3,.m4a,.ogg,.webm,audio/wav,audio/x-wav,audio/wave,audio/vnd.wave,audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/ogg,audio/webm" required></label><label>When was it recorded?<input id="age" placeholder="Last summer" maxlength="45"></label><label>Name or phrase<input id="clue" required maxlength="35" placeholder="A nickname from the recording"></label><label>What was said?<textarea id="note-text" required rows="4" maxlength="600"></textarea></label><button class="cta" type="submit">Save recording</button></form>',
  )
  $('new-recording').onsubmit = protect(async (e) => {
    e.preventDefault()
    const info = { clue: $('clue').value, text: $('note-text').value, age: $('age').value }
    const file = $('sound-file').files[0]
    if (!file) return
    await busy(e.currentTarget.querySelector('button'), 'Saving…', async () => {
      await api('add-note', undefined, file, {
        'X-IOI-Fields': encodeURIComponent(JSON.stringify(info)),
      })
      await archive()
      notice('Saved on this computer.')
    })
  })
}
function upload() {
  openModal(
    'Add a video',
    '<p>Choose a family clip you have permission to use. The agent will prepare an original and a described version on this computer.</p><form id="upload"><label>MP4 or MOV · 1–20 seconds · Up to 25 MB<input id="new-film" type="file" accept="video/mp4,video/quicktime" required></label><label>Title<input id="new-title" maxlength="65" placeholder="A new moment"></label><p class="fine">For an unfamiliar object you can hear an optional guess. Only approved descriptions go into the video. Local uploads use a device voice and may lack a speech transcript.</p><button type="submit" class="cta">Prepare video</button></form>',
  )
  $('new-film').onchange = () => {
    const f = $('new-film').files[0]
    if (f && !$('new-title').value) $('new-title').value = f.name.replace(/\.[^.]+$/, '').slice(0, 65)
  }
  $('upload').onsubmit = protect(async (e) => {
    e.preventDefault()
    const file = $('new-film').files[0]
    if (!file || file.size > 25000000) throw Error('Choose a video under 25 MB.')
    await busy(e.currentTarget.querySelector('button'), 'Checking the picture and sound…', async () => {
      const item = await api(
        'upload?title=' + encodeURIComponent($('new-title').value),
        undefined,
        file,
      )
      closeModal()
      await load(item.id, true)
      if (item.status === 'review') review()
      else notice('Your new moment is ready.')
    })
  })
}

async function visualAlbum() {
  const rows = await api('lessons')
  openModal(
    'Pictures I’ve learned',
    '<p>Approved examples help me describe the same scene again. Forgetting a picture removes its reference from future matches. It leaves earlier video edits intact.</p>' +
      (rows.length
        ? group(rows.map((r, i) => item('lesson-' + i, 'eye', r.label, 'Manage this picture')).join(''))
        : '<p class="fine">There are no saved examples. When you edit a description, select “Recognize this again” to teach me that view.</p>') +
      group(action('back-agent', 'My agent', 'arrow-left', true)),
  )
  rows.forEach((row, i) =>
    button('lesson-' + i, () => {
      openModal(
        'Forget this picture?',
        '<blockquote>' +
          html(row.label) +
          '</blockquote><p class="fine">I’ll remove this example from your album. Existing descriptions and your original video will stay on this computer.</p>' +
          group(
            action('forget-picture', 'Forget picture') + action('keep-picture', 'Keep it', '', true),
          ),
      )
      button('keep-picture', visualAlbum)
      button('forget-picture', async () => {
        await api('lessons', { id: row.id })
        await visualAlbum()
        notice('Picture forgotten.')
      })
    }),
  )
  button('back-agent', activity)
}
async function activity() {
  const p = c.proof,
    setting = book.preferences
  const user = book.person
  const source = p.read === 'Box' ? 'Box' : p.read
  const current = book.config.device
  const story =
    user.role === 'guest'
      ? 'My guest can hear the described family videos.'
      : 'Keep family videos ' +
        (setting.detail === 'detail' ? 'detailed' : 'brief') +
        '. ' +
        (effective() === 'after'
          ? 'Describe them after they finish.'
          : 'Wait until everyone finishes speaking.') +
        ' ' +
        (setting.archive
          ? 'Leave old recordings alone until I ask.'
          : 'Leave my recordings out of search.')
  const checked = await api('activity').catch(() => [])
  const settingsPane = !user.owner
    ? ''
    : toggle(
        'watch',
        'Prepare new files',
        'Watch the private inbox while the listener is running.',
        setting.enabled,
      ) +
      toggle(
        'details',
        'More visual detail',
        'Include extra visible details in new descriptions.',
        setting.detail === 'detail',
      ) +
      (book.config.box
        ? toggle(
            'watch-box',
            'Check the Box folder',
            'Look for new videos while the Sprite is awake.',
            setting.boxWatch,
          )
        : '') +
      group(action('now-check', 'Check inbox', 'folder-sync', true)) +
      (book.config.import && user.canSwitch
        ? group(
            item(
              'show-lessons',
              'eye',
              'Pictures I’ve learned',
              'Review or forget the examples you’ve taught me.',
            ),
          )
        : '')
  const stat = (title, info) =>
    '<div class="stat"><b>' + html(title) + '</b><span class="fine">' + html(info) + '</span></div>'
  const speech = p.recognition === 'Nova-3' ? 'Deepgram ' + p.recognition : p.recognition
  const timingText =
    (p.quiet
      ? 'There is a quiet gap from ' + rounded(p.quiet[0]) + ' to ' + rounded(p.quiet[1]) + ' seconds. '
      : 'No safe pause was found. ') +
    (c.formats.during?.kind === 'natural'
      ? 'The description fits inside the gap. No time added.'
      : c.formats.during
        ? 'The described edit adds ' + rounded(c.formats.during.hold) + ' seconds.'
        : 'Waiting for review.')
  openModal(
    'My agent',
    '<blockquote>“' +
      html(story) +
      '”</blockquote>' +
      '<p class="fine">' +
      html(
        tape
          ? 'This edition replays the Sprite’s prepared films.'
          : current === 'Private Sprite'
            ? 'You’re using the private Fly Sprite.'
            : book.config.import
              ? 'This computer can prepare new videos. The example films were prepared on a private Fly Sprite.'
              : 'You’re listening to examples prepared on a private Fly Sprite.',
      ) +
      '</p>' +
      (user.role !== 'guest'
        ? group(
            item(
              'change-timing',
              'sliders-horizontal',
              'Change timing',
              effective() === 'during' ? 'At the reveal' : 'After the video',
            ),
          )
        : '') +
      settingsPane +
      '<h3>' +
      html(c.title) +
      '</h3>' +
      '<div class="muted">' +
      stat('Prepared', p.platform + ' · ' + rounded(p.ms / 1000) + ' seconds') +
      stat('Picture', p.detected + ' of ' + p.samples + ' sampled frames matched. ' + p.photo + '.') +
      stat(
        'Sound',
        speech + (p.narration ? ' · ' + p.narration : '') + (c.sample ? ' · Dialogue reviewed.' : '.'),
      ) +
      stat('Timing', timingText) +
      stat(
        'Files',
        source +
          (p.box?.verified
            ? ' · Video and transcript downloaded and verified.'
            : ' · Original audio kept apart.'),
      ) +
      '</div>' +
      '<details><summary>What the agent uses</summary><p class="fine">For the examples, a Fly Sprite reads a private Box inbox and returns described copies. CLIP compares the pictures with a small family album. Pinecone searches for exact names and ranks the permitted matches. Deepgram transcribes speech and reads descriptions. Signed-in access uses WorkOS AuthKit and a permission on each recording.</p><p class="fine">The example family is fictional. The camera, animation and voices are staged. The agent’s request to play a note is a suggestion. Only the listener knows whether it belongs.</p></details>' +
      (checked.length
        ? '<details><summary>Recent activity</summary><ul>' +
          checked
            .slice(0, 6)
            .map(
              (r) =>
                '<li class="fine">' +
                html(new Date(r.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) +
                ' · ' +
                html(r.source || 'Agent') +
                ' · ' +
                html(
                  {
                    prepared: 'Prepared a new video',
                    review: 'Needs a description check',
                    exported: 'Saved a described copy',
                    unreadable: 'Could not read a video',
                  }[r.task] || r.task,
                ) +
                '</li>',
            )
            .join('') +
          '</ul></details>'
        : '') +
      (book.person.library && book.person.canSwitch
        ? group(
            item(
              'proof-swap',
              'film',
              c.id === 'orbit' ? 'Try the dinosaur cut' : 'Try the astronaut cut',
              'Same dialogue, different picture. Ask about Pickles again.',
            ) +
              item(
                'first-again',
                'headphones',
                'Listen first',
                'Start with the wedding audio and hide the picture until you’re ready.',
              ),
          )
        : ''),
  )
  if ($('show-lessons')) button('show-lessons', visualAlbum)
  if ($('change-timing')) button('change-timing', timing)
  if ($('first-again')) button('first-again', soundFirst)
  if ($('proof-swap'))
    button('proof-swap', () => {
      closeModal()
      return select(c.id === 'orbit' ? 'dino' : 'orbit', true)
    })
  if ($('watch')) on('watch', (value) => patch({ enabled: value }))
  if ($('details')) on('details', (value) => patch({ detail: value ? 'detail' : 'short' }))
  if ($('watch-box')) on('watch-box', (value) => patch({ boxWatch: value }))
  if ($('now-check'))
    button('now-check', () =>
      busy($('now-check'), 'Looking for new videos…', async () => {
        const result = await api('check', { source: book.config.box ? 'box' : 'local' })
        await load(c.id)
        notice(result.checked === 0 ? 'No new videos.' : result.checked + ' video(s) checked.')
      }),
    )
}
// Start the sample with only the sound. No recording is fetched for this comparison.
const introAudio = $('first-sound')
const introMode = location.hash === '#listen' || document.body.hasAttribute('data-listen')
if (introMode) document.body.classList.add('is-entering')
let firstRun = false
function firstLabel() {
  const playing = !introAudio.paused && !introAudio.ended
  const wording = playing
    ? 'Pause audio'
    : introAudio.ended
      ? 'Play original again'
      : introAudio.currentTime > 0.04
        ? 'Resume audio'
        : 'Hear original audio'
  if ($('hear-first').textContent !== wording)
    $('hear-first').innerHTML = icon(playing ? 'pause' : 'play') + wording
  $('hear-first').classList.toggle('first-primary', !introAudio.ended)
  $('reveal-first').classList.toggle('first-primary', introAudio.ended)
}
let firstRAF
function firstTick() {
  cancelAnimationFrame(firstRAF)
  if (!firstRun || !c) return
  const film = c.formats.original,
    time = introAudio.currentTime || 0
  const progress = introAudio.ended ? 1 : Math.min(time / film.duration, 1)
  const bars = $('first-wave')
  bars.classList.toggle('idle', time < 0.01 || introAudio.ended)
  bars.style.setProperty('--where', progress * 100 + '%')
  for (let i = 0; i < bars.children.length; i++)
    bars.children[i].classList.toggle('passed', i < progress * bars.children.length)
  const line = film.cues.find((q) => time >= q.start && time < q.end)
  const words = introAudio.ended ? 'Hear what was on screen.' : time > 0.02 ? line?.text || '' : ''
  if ($('first-caption').textContent !== words) $('first-caption').textContent = words
  $('first-elapsed').textContent = introAudio.ended ? duration(film.duration) : describeTime(time)
  if (!introAudio.paused && !introAudio.ended) firstRAF = requestAnimationFrame(firstTick)
}
function firstWave() {
  if (!firstRun || !c) return
  const peaks = c.formats.original.peaks
  const bars = Math.max(
    22,
    Math.min(peaks.length, Math.round($('first-wave').getBoundingClientRect().width / 6.5)),
  )
  let lines = ''
  for (let i = 0; i < bars; i++) {
    const peak = Math.max(
      6,
      ...peaks.slice(Math.floor((i * peaks.length) / bars), Math.ceil(((i + 1) * peaks.length) / bars)),
    )
    lines += '<span style="--h:' + peak + '%"></span>'
  }
  $('first-wave').innerHTML = lines
  firstTick()
}
async function soundFirst() {
  closeModal()
  halt()
  if (c?.id !== 'dino') await select('dino')
  if (!c?.formats.during) {
    document.body.classList.remove('is-entering')
    return
  }
  firstRun = true
  document.title = 'Listen first · In On It'
  $('first-brand').innerHTML = $('home').innerHTML
  $('first-duration').textContent = duration(c.formats.original.duration)
  $('first-lines').innerHTML = c.formats.original.cues
    .map((cue) => '<p>' + html(cue.text) + '</p>')
    .join('')
  $('first-read').setAttribute('aria-expanded', 'false')
  show('first-lines', false)
  introAudio.src = tape?.web ? asset('/sample/opening.m4a') : media(c, 'original.mp4')
  introAudio.playbackRate = rate
  show('first', true)
  document.body.classList.remove('is-entering')
  firstLabel()
  firstWave()
  window.scrollTo({ top: 0, behavior: 'instant' })
  $('first-title').focus({ preventScroll: true })
}
async function firstPlayback() {
  if (!firstRun) return
  // A pointer click on a WebKit button does not necessarily focus it.
  // Remember where playback started, but respect later focus changes.
  $('hear-first').focus({ preventScroll: true })
  if (!introAudio.paused) {
    introAudio.pause()
    return
  }
  if (introAudio.ended) introAudio.currentTime = 0
  await introAudio.play()
}
async function endFirst(play = false) {
  if (!firstRun) return
  firstRun = false
  document.body.removeAttribute('data-listen')
  if (location.hash === '#listen')
    try {
      history.replaceState(null, '', location.href.split('#')[0])
    } catch {}
  introAudio.pause()
  introAudio.removeAttribute('src')
  introAudio.load()
  document.title = c.title + ' · In On It'
  cancelAnimationFrame(firstRAF)
  show('first', false)
  setVersion(play ? 'during' : effective())
  if (tape?.web) family()
  window.scrollTo({ top: 0, behavior: 'instant' })
  $('play').focus({ preventScroll: true })
  if (play) await playSample()
}
async function playSample() {
  const id = generations
  await playAt(0)
  player.addEventListener(
    'ended',
    () => {
      if (
        id === generations &&
        book.person.role === 'listener' &&
        mode === 'transcript' &&
        !dialog.open &&
        (c.id === 'dino' || c.id === 'orbit') &&
        !firstRun
      ) {
        notice(
          c.id === 'orbit'
            ? 'Same sound, different picture. Ask Dad’s question again.'
            : 'Hear Dad’s question, then choose whether to open his note.',
        )
        if (
          !$('example').hidden &&
          (document.activeElement === $('play') || document.activeElement === document.body)
        )
          $('example').focus({ preventScroll: false })
      }
    },
    { once: true },
  )
}
function firstControls() {
  button('first-access', accessBefore)
  button('hear-first', firstPlayback)
  button('reveal-first', () => endFirst(true))
  button('skip-audio', () => endFirst())
  button('first-read', () => {
    const active = $('first-lines').hidden
    show('first-lines', active)
    $('first-read').setAttribute('aria-expanded', active)
    if (active) $('first-lines').scrollIntoView({ block: 'nearest' })
  })
  introAudio.onplay = () => {
    firstLabel()
    firstTick()
  }
  introAudio.onpause = () => {
    firstLabel()
    firstTick()
  }
  introAudio.onended = () => {
    firstLabel()
    firstTick()
    if (document.activeElement === $('hear-first')) $('reveal-first').focus({ preventScroll: true })
    else say('Original audio ended. Choose Play with description to hear the reveal.')
  }
  introAudio.onerror = () => {
    if (firstRun) notice('Use the transcript or open the player.')
  }
  new ResizeObserver(firstWave).observe($('first-wave'))
}

function register() {
  firstControls()
  button('play', togglePlay)
  button('touch', togglePlay)
  button('back', () => move(-5))
  button('captions', captions)
  button('mute', () => {
    player.muted = !player.muted
    syncButtons()
  })
  button('expand', maximize)
  button('raw', () => switchVersion('original'))
  button('described', () => switchVersion(effective()))
  button('replay', replay)
  button('preferences', preferences)
  button('timing', timing)
  button('speed', speed)
  button('more', options)
  button('account', profile)
  button('edit', review)
  button('archive', archive)
  button('keys', shortcuts)
  button('prepared', () => (c.status === 'ready' ? activity() : review()))
  button('activity', activity)
  button('add', upload)
  button('mic', startMic)
  button('example', demonstrate)
  button('moments-link', () => {
    if (mode !== 'transcript') restoreTranscript()
    $('title').focus()
    window.scrollTo(0, 0)
  })
  button('home', (e) => {
    e.preventDefault()
    return select('dino', true)
  })
  button('dismiss', closeModal)
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) {
      const r = dialog.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        closeModal()
    }
  })
  dialog.addEventListener('close', () => {
    if (voiceOwner === 'draft') resetVoice()
    if (lastElement?.isConnected && document.activeElement === document.body)
      lastElement.focus({ preventScroll: true })
  })
  $('seek').oninput = () => {
    resetVoice()
    clippedEnd = null
    player.currentTime = (Number($('seek').value) * content().duration) / 1000
    tick()
  }
  $('ask').onsubmit = protect(async (e) => {
    e.preventDefault()
    if (formIsBusy()) finishMic(false)
    await question($('query').value.trim())
  })
  $('query').onfocus = (e) => {
    if (e.target.value === c.question) e.target.select()
  }
  player.onplay = () => {
    if (!voice.paused) resetVoice()
    currentCue = -111
    syncButtons()
    animate()
  }
  player.onpause = () => {
    syncButtons()
    tick()
  }
  player.ontimeupdate = tick
  player.onseeked = tick
  player.onended = () => {
    clippedEnd = null
    syncButtons()
    tick()
  }
  player.onwaiting = () => {
    if (!player.paused) show('loading', true)
  }
  player.oncanplay = () => {
    show('loading', false)
  }
  player.onplaying = () => {
    show('loading', false)
  }
  player.onerror = () => {
    show('loading', false)
    notice('Video unavailable. Reopen this moment or try the transcript.')
  }
  document.addEventListener('fullscreenchange', syncSize)
  document.addEventListener(
    'keydown',
    protect(async (e) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || dialog.open || !c) return
      const key = e.key.toLowerCase()
      if (firstRun) {
        if (key === 'escape') {
          e.preventDefault()
          introAudio.pause()
        }
        if (key === ' ' && !e.target.closest('button,a')) {
          e.preventDefault()
          await firstPlayback()
        }
        return
      }
      if (key === 'escape') {
        if ($('player').classList.contains('maximized')) {
          $('player').classList.remove('maximized')
          syncSize()
        }
        halt()
        if (pending) restoreTranscript()
        return
      }
      if (e.target.closest('input,textarea,select,[contenteditable="true"]')) return
      if (key === ' ' && e.target.closest('button,a')) return
      if (!get('keyShortcuts', true) && key.length === 1 && key !== ' ') return
      const actions = {
        ' ': togglePlay,
        k: togglePlay,
        d: replay,
        o: () => switchVersion(version === 'original' ? effective() : 'original'),
        c: captions,
        arrowleft: () => move(-5),
        arrowright: () => move(5),
        m: () => $('mute').click(),
        f: maximize,
        q: () => $('query').focus(),
        '?': shortcuts,
      }
      if (Object.hasOwn(actions, key)) {
        e.preventDefault()
        await actions[key]()
      }
    }),
  )
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && formIsBusy()) finishMic(false)
  })
  window.addEventListener('pagehide', () => {
    introAudio.pause()
    halt()
  })
  new ResizeObserver(() => {
    if (c) waveform()
  }).observe($('wave'))
}
applyDisplay()
fillIcons()
register()
load(introMode ? 'dino' : undefined)
  .then(() => {
    if (introMode) return soundFirst()
  })
  .catch((e) => {
    document.body.classList.remove('is-entering')
    $('boot').textContent = e.message
    show('boot', true)
  })
