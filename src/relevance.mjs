/** Evidence is deliberately stricter than retrieval. Text fragments, never inferred identities. */
export const words = (text) =>
  String(text || '')
    .normalize('NFKC')
    .toLocaleLowerCase('en')
    .match(/[\p{L}\p{N}]+/gu) || []
export const fold = (text) => words(text).join(' ')
export const contains = (text, phrase) =>
  !!fold(phrase) && (' ' + fold(text) + ' ').includes(' ' + fold(phrase) + ' ')
const exclude = new Set(
  words(
    'an the a is it on with there are and sits of or in that this its look his her who was were has for made do little tiny two three one top small on into to at wedding birthday cake while feet down red white green yellow blue gold pink large brown grey orange bright dark new old same black very again next first last front back them then here their everyone something near through from part that down raises takes made sitting holds puts behind tiny open empty inside over together onto every this once people woman women girl girls boy boys child children someone other',
  ),
)
export function clueFrom(query, notes) {
  const aliases = Array.from(new Set(notes.flatMap((n) => n.clues || []))).filter((t) =>
    contains(query, t),
  )
  if (!aliases.length) return ''
  const longest = aliases.filter((a) => !aliases.some((b) => b !== a && contains(b, a)))
  return longest.length === 1 ? longest[0] : ''
}
export const neutralAnswer =
  'I can describe what’s in the video. I couldn’t find a recording that supports that connection.'
// The terms here name common events and small English word families, never
// a person's name. These are reviewable heuristics, not general entailment.
const occasions = [
  [
    'wedding',
    'wedding',
    'weddings',
    'married',
    'marry',
    'bride',
    'groom',
    'best man',
    'bridal',
    'down the aisle',
  ],
  ['birthday', 'birthday', 'birthdays', 'birthday party'],
  ['graduation', 'graduation', 'graduate', 'graduated', 'mortarboard', 'finished college'],
  ['retirement', 'retirement', 'retired', 'retires'],
  ['race', 'race', 'racing', 'marathon', 'finish line', 'relay'],
  ['holiday', 'holiday', 'christmas', 'new year'],
  ['performance', 'recital', 'on stage', 'performance', 'curtain call', 'concert'],
]
const families = [
  ['mug', 'mugs', 'cup', 'cups'],
  ['bicycle', 'bicycles', 'bike', 'bikes'],
  ['shoe', 'shoes', 'trainer', 'trainers', 'sneaker', 'sneakers'],
  ['chair', 'chairs', 'seat', 'seats', 'armchair', 'armchairs'],
  ['sofa', 'sofas', 'couch', 'couches'],
  ['puppy', 'dog', 'puppies', 'dogs'],
  ['cat', 'kitten', 'kittens', 'cats'],
  ['picture', 'pictures', 'photo', 'photos', 'photograph', 'photographs'],
  ['lunchbox', 'lunchboxes', 'tiffin', 'tiffins'],
  ['umbrella', 'umbrellas', 'brolly'],
  ['train', 'trains', 'carriage', 'carriages'],
  ['dish', 'bowl', 'dishes', 'bowls'],
  ['violin', 'fiddle'],
  ['airplane', 'plane', 'aeroplane'],
  ['book', 'books'],
]
const mapped = new Map(families.flatMap((row) => row.map((v) => [v, row[0]])))
function events(t) {
  return occasions.filter((row) => row.slice(1).some((w) => contains(t, w))).map((row) => row[0])
}
const eventWords = new Set(occasions.flatMap((row) => row.flatMap(words).map(singular)))
function singular(t) {
  return mapped.get(t) || (t.length > 4 && !/(?:ss|as|us|is)$/.test(t) ? t.replace(/s$/, '') : t)
}
function tokens(t) {
  return words(t)
    .join(' ')
    .replace(/\blunch box(?:es)?\b/g, 'lunchbox')
    .split(' ')
    .map(singular)
}
export function evaluate(scene, note, clue) {
  if (!clue || !contains(note.text, clue)) return { supported: false }
  const visual = scene.description || ''
  const clueTokens = new Set(tokens(clue))
  const nouns = tokens(visual).filter(
    (w) => w.length > 2 && !exclude.has(w) && !eventWords.has(w) && !clueTokens.has(w),
  )
  const text = tokens(note.text)
  const matched = [...new Set(nouns.filter((term) => text.includes(term)))]
  const subjects = (scene.subjects || []).map((s) => tokens(s).join(' '))
  const subject = subjects.length
    ? subjects.find((s) => contains(text.join(' '), s) && !contains(clue, s))
    : matched[0]
  const now = events(visual + ' ' + (scene.speech || '')),
    then = events(note.text)
  const occasion = now.find((e) => then.includes(e))
  const conflict = now.length > 0 && then.length > 0 && !occasion
  // A matching name and one generic word (for instance, "office") still
  // describe many unrelated occasions. Require two independent anchors.
  const independent = !!occasion || matched.some((t) => !contains(subject, t))
  return { supported: Boolean(subject && independent && !conflict), subject, occasion, matched }
}
export function decide(scene, ranked, clue) {
  const valid = ranked.map((n) => ({ note: n, ...evaluate(scene, n, clue) })).filter((h) => h.supported)
  if (!valid.length) return { kind: 'none', text: neutralAnswer }
  if (valid.length > 1)
    return {
      kind: 'choice',
      text: 'More than one recording fits. Which one would you like to hear?',
      choices: valid.slice(0, 3).map(({ note: n }) => ({ id: n.id, revision: n.revision, age: n.age })),
    }
  const { note, occasion, subject } = valid[0]
  const when = note.age === '12 years ago' ? 'twelve years ago' : note.age
  const prefix = note.custom
    ? 'I found a recording marked “' + when + '”'
    : 'I found a note you made ' + when
  const second = occasion ? 'a ' + occasion : 'the ' + subject
  return {
    kind: 'offer',
    text: prefix + ' about ' + clue + ' and ' + second + '. Play it?',
    note: { id: note.id, revision: note.revision, age: note.age, duration: note.duration },
    evidence: { clue, occasion, subject },
  }
}
// Only explain the listener's selected source, after a fresh playback check.
export function explanation(scene, note, query) {
  const clue = clueFrom(query, [note])
  const check = evaluate(scene, note, clue)
  if (!check.supported) return null
  const candidates = occasions.find((r) => r[0] === check.occasion)?.slice(1) || []
  const spoken = candidates.find((k) => contains(note.text, k))
  const extra = check.matched.find((t) => !contains(check.subject, t))
  return { clue, subject: check.subject, occasion: check.occasion, spoken, extra }
}
// Exact archive lookup is a separate, listener-directed action. It must never
// silently loosen the requirements for connecting a note to a picture.
export const quoteReply = 'I found those words in a recording. Play it?'
export const quoteMissing = 'I couldn’t find those exact words in your recordings.'
export const quoteInvalid = 'Try a short phrase of two to fourteen words.'
export function quoteRequest(query) {
  const match = fold(query).match(
    /^(?:please )?(?:find the words|find the phrase|search my recordings for|i remember the words)(?: (.*))?$/u,
  )
  return match ? match[1] || '' : null
}
export function findQuote(phrase, ranked) {
  const terms = words(phrase)
  if (terms.length < 2 || terms.length > 14)
    return { direct: true, kind: 'none', text: quoteInvalid, invalid: true }
  const candidates = ranked.filter((r) => contains(r.text, phrase))
  if (!candidates.length) return { direct: true, kind: 'none', text: quoteMissing }
  const entry = ({ id, revision, age, duration }) => ({ id, revision, age, duration })
  if (candidates.length > 1) {
    return {
      kind: 'choice',
      direct: true,
      text: 'I found those words in more than one recording. Which would you like to hear?',
      choices: candidates.slice(0, 3).map(entry),
    }
  }
  return { direct: true, kind: 'offer', note: entry(candidates[0]), text: quoteReply }
}
export function intent(query) {
  if (quoteRequest(query) !== null) return 'search'
  const q = fold(query)
  if (
    /\b(no more pauses|don t pause|afterward|afterwards|at the end|when it ends|after the clip)\b/.test(
      q,
    )
  )
    return 'after'
  if (/\b(stop|pause|quiet|cancel|hold on|do not play|don t play|not now)\b/.test(q)) return 'stop'
  if (/\b(at the reveal|when it happens|as it happens|during the clip)\b/.test(q)) return 'during'
  if (/\b(play the original|original sound|original video)\b/.test(q)) return 'original'
  if (/\b(replay|describe again|hear it again|what did i miss|what do you see)\b/.test(q))
    return 'reveal'
  if (
    /^(?:(?:yes|yeah|ok|okay|sure|go ahead)(?: please)?(?: play (?:it|the (?:note|recording)))?|(?:please )?play (?:it|the (?:note|recording)))(?: please)?$/.test(
      q,
    )
  )
    return 'confirm'
  return 'search'
}
