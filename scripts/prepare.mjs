import { importSample } from '../src/workflow.mjs'
import { prepareSample, cutList, sceneOf, place } from '../src/agent.mjs'
import { routes } from '../src/gateway.mjs'
import { recall } from '../src/library.mjs'
import { join } from 'node:path'
import { home, kit, atomic, assert, sha } from '../src/runtime.mjs'
import { voiceKey } from '../src/media.mjs'
import { copyFile, mkdir, readFile } from 'node:fs/promises'
const select = process.argv.slice(2).filter((x) => !x.startsWith('-'))
const live = process.argv.includes('--sprite')
if (live) assert(Object.values(routes()).every(Boolean), 'Connect Box, Deepgram and Pinecone first.')
for (const sample of cutList.filter((s) => !select.length || select.includes(s.id))) {
  const { id, ask } = sample
  try {
    const { record, unchanged, info } = live
      ? await importSample(id, { verify: true })
      : await prepareSample(id)
    const { description, proof, status, pause, formats } = record
    console.log(
      id,
      status,
      description,
      proof,
      unchanged ? 'Reused' : 'New',
      formats.during?.hold,
      pause.at,
    )
    assert(status === 'ready', 'The example needs review.')
    if (live) {
      const actor = { scope: 'fictional-party', canIndex: true, allowed: async () => true }
      const reply = await recall(actor, sceneOf(record), ask, { inspect: true })
      const { verified, change, revision } = info
      console.log('Box', verified, change, revision, 'Search', reply.kind, reply.trail)
      const dest = join(home, 'proofs')
      await mkdir(dest, { recursive: true })
      await atomic(join(dest, id + '.json'), {
        id,
        description,
        proof,
        source: record.hash,
        search: reply.trail,
        decision: reply.kind,
        box: { verified, change, revision },
        render: sha(await readFile(join(place(record), 'during.mp4'))),
      })
      const voices = join(kit, 'voices')
      await mkdir(voices, { recursive: true })
      await copyFile(
        join(place(record), 'voice.wav'),
        join(voices, voiceKey(record.description) + '.wav'),
      )
    }
  } catch (e) {
    console.log(
      id,
      'could not finish',
      e.service ? e.message : e.name === 'Error' && e.diagnostic ? 'Media processor' : e.message,
      e.code || '',
    )
    if (process.env.DEBUG_MEDIA === '1')
      console.log(e.diagnostic || '', e.stack?.split('\n').slice(1, 4))
    process.exitCode = 1
  }
}
