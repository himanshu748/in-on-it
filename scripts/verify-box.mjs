/** Write only an app-owned, synthetic fixture, advancing its version in place. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { atomic, stamp, sha, kit, home, assert } from '../src/runtime.mjs'
import { folders, publish, download, metadata, list } from '../src/box.mjs'
import { sendEdit } from '../src/workflow.mjs'
import { getClip, sceneOf } from '../src/agent.mjs'
import { recall } from '../src/library.mjs'
if (!process.argv.includes('--fixtures') || process.env.SPRITES_MODE !== '1')
  throw Error('Run with --fixtures on a configured Sprite after preparing both wedding films.')
const { inbox, listen } = await folders()
const base = 'Revision demo ' + randomBytes(3).toString('hex')
const report = { started: stamp(), runs: [] }
const actor = { scope: 'fictional-party', canIndex: true, allowed: async () => true }
try {
  for (const [id, mode] of [
    ['dino', 'during'],
    ['orbit', 'after'],
    ['orbit', 'after'],
  ]) {
    const film = await getClip(id)
    const input = await readFile(join(kit, 'source', id + '.mp4'))
    const { item, change } = await publish(inbox, base + '.mp4', input)
    const fresh = await download(item.id, inbox)
    assert(film.hash === sha(fresh.data), 'Mismatched incoming revision.')
    const current = { ...film, id: 'file-' + sha(item.id).slice(0, 20), preferred: mode }
    const output = await sendEdit(current, item, { verify: true, name: base })
    const note = await recall(actor, sceneOf(current), 'Was that Pickles?')
    const transcript = await download(output.transcript, listen)
    const text = transcript.data.toString()
    assert(
      !/Pickles|parakeet|best man|gonna be|voice note/i.test(text),
      'An archive detail appeared in an export.',
    )
    assert(
      current.formats[mode].cues.filter((c) => c.kind === 'description').length === 1,
      'Description count mismatch.',
    )
    assert((await metadata(item.id)).sha1 === item.sha1, 'The original changed during export.')
    report.runs.push({
      input: change,
      inputRevision: Number(item.etag) + 1,
      output: output.change,
      outputRevision: output.revision,
      stableFile: sha(output.exported).slice(0, 12),
      stableTranscript: sha(output.transcript).slice(0, 12),
      sameSourceName: sha(item.id).slice(0, 12),
      description: current.description,
      timing: mode,
      verified: output.verified,
      previous: output.previous,
      search: note.kind,
      scriptContainsPrivateNote: false,
    })
  }
  const relevant = (await list(listen)).filter((n) => n.name.startsWith(base))
  report.outputs = relevant.length
  const [a, b, c] = report.runs
  assert(
    a.stableFile === b.stableFile &&
      b.stableFile === c.stableFile &&
      a.stableTranscript === b.stableTranscript &&
      b.stableTranscript === c.stableTranscript &&
      a.sameSourceName === b.sameSourceName,
    'Box file ID changed.',
  )
  assert(
    a.search === 'offer' && b.search === 'none' && c.search === 'none',
    'Earlier connection persisted.',
  )
  assert(
    b.output === 'revised' &&
      c.output === 'unchanged' &&
      c.outputRevision === b.outputRevision &&
      report.outputs === 2,
    'Release did not deduplicate.',
  )
  report.passed = true
} catch (e) {
  report.failedAt = report.runs.length
  report.error = e.service ? e.message : e.status ? e.message : e.name
  report.passed = false
  process.exitCode = 1
} finally {
  report.finished = stamp()
  await atomic(join(home, 'proofs/box.json'), report)
  console.log(JSON.stringify(report))
}
