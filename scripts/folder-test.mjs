import { join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { getClip, place, listClips, sceneOf } from '../src/agent.mjs'
import { folders, publish, download, metadata } from '../src/box.mjs'
import { updateSettings, home, sha, assert, stamp, atomic } from '../src/runtime.mjs'
import { seen } from '../src/workflow.mjs'
import { recall } from '../src/library.mjs'
if (process.env.SPRITES_MODE !== '1') throw Error('Use the configured private Sprite.')
const command = process.argv[2]
const { inbox, listen } = await folders()
const stampFile = join(home, 'proofs/incoming.json')
if (command === '--start') {
  for (const c of await listClips(true)) {
    if (!c.box?.verified || !c.box.original) continue
    const item = await metadata(c.box.original)
    if (item.parent.id !== inbox || item.file_version.id !== c.box.inputRevision) continue
    await atomic(join(home, 'seen', sha(String(item.id)) + '.json'), {
      time: stamp(),
      inputRevision: c.box.inputRevision,
      hash: c.hash,
      id: c.id,
      status: c.status,
      change: c.box.change,
    })
  }
  await updateSettings({ timing: 'during', enabled: true, boxWatch: true })
  console.log('Listening only in the app folder')
} else if (command === '--arrive') {
  // The service is already running. This process only uploads, waits and
  // inspects the result. It does not call any rendering or ingestion functions.
  const source = await readFile(process.argv[3])
  const label = 'New arrival ' + sha(source).slice(0, 6) + '.mp4'
  const start = Date.now()
  const r = await publish(inbox, label, source)
  const item = r.item
  console.log(r.change, 'at', stamp())
  let state
  for (let i = 0; i < 78; i++) {
    state = await seen(item.id)
    if (state?.inputRevision === item.file_version.id) break
    await wait(2200)
  }
  assert(state?.id, 'The folder watcher has not returned a result.', 503)
  const c = await getClip(state.id)
  const details = {
    version: 1,
    source: sha(source),
    sourceDuration: c.formats.original.duration,
    received: new Date(start).toISOString(),
    detected: state.time,
    elapsed: Date.now() - start,
    status: c.status,
    title: c.title,
    description: c.description,
    suggestion: c.suggestion,
    matches: c.proof.detected,
    samples: c.proof.samples,
    processingMs: c.proof.ms,
    from: c.proof.read,
    platform: c.proof.platform,
    transcript: c.track.text,
    recognition: c.proof.recognition,
    mode: c.preferred,
    pause: c.pause,
    engine: c.proof.narration,
    renderSeconds: c.formats.during?.duration,
    added: c.formats.during?.added,
    placement: c.formats.during?.kind,
  }
  if (c.status === 'ready') {
    const copy = await download(c.box.exported, listen)
    const text = await download(c.box.transcript, listen)
    details.verified = sha(copy.data) === sha(await readFile(join(place(c), c.preferred + '.mp4')))
    details.scriptVerified =
      sha(text.data) === sha(await readFile(join(place(c), c.preferred + '.txt')))
    details.originalUnchanged = (await metadata(item.id)).sha1 === item.sha1
    details.outputVersion = Number(copy.item.etag) + 1
    details.search = (
      await recall(
        { scope: 'fictional-party', canIndex: true, allowed: async () => true },
        sceneOf(c),
        'Is that Pickles?',
      )
    ).kind
    details.passed =
      details.verified &&
      details.scriptVerified &&
      details.originalUnchanged &&
      details.search === 'none'
  }
  await atomic(stampFile, details)
  console.log(details)
} else if (command === '--stop') {
  await updateSettings({ boxWatch: false })
} else throw Error('Choose --start, --arrive FILE or --stop.')
