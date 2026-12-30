import {
  assert,
  kit,
  root,
  sha,
  noteKit,
  pipelineReady,
  ff,
  jsonFile,
  models,
} from '../src/runtime.mjs'
import { cutList } from '../src/agent.mjs'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
let checks = 0
for (const { id } of cutList) {
  const dir = join(kit, 'edits', id)
  const p = jsonFile(join(dir, 'proof.json'))
  const rec = jsonFile(join(dir, 'record.json'))
  assert(
    p.id === id && p.box.verified && rec.proof.platform === 'Fly Sprite',
    'Missing preparation evidence for ' + id,
  )
  assert(p.source === sha(await readFile(join(kit, 'source', id + '.mp4'))), 'Source changed: ' + id)
  assert(p.render === sha(await readFile(join(dir, 'during.mp4'))), 'Described film changed: ' + id)
  for (const mode of ['during', 'after', 'original']) {
    for (const ext of ['txt', 'vtt']) {
      const v = await readFile(join(dir, mode + '.' + ext), 'utf8')
      assert(!/Pickles|best man|parakeet|lucky star/i.test(v), 'Private note in a film caption')
      checks++
    }
  }
}
for (const n of noteKit)
  assert((await stat(join(kit, 'notes', n.id + '.wav'))).size > 1024, 'A staged note is missing')
console.log(
  cutList.length,
  'intact sources and primary edits,',
  checks,
  'caption and text files,',
  noteKit.length,
  'fictional notes.',
)
if (pipelineReady()) {
  const registry = jsonFile(join(root, 'scripts/models.json'))
  for (const [key, item] of Object.entries(registry)) {
    if (process.argv.includes('--compact') && key.startsWith('flo/')) continue
    assert(sha(await readFile(join(models, key))) === item.sha256, 'Check model weights for ' + key)
  }
  await ff(['-version'])
  console.log('Verified local weights and FFmpeg.')
} else console.log('Playback-only installation. Run npm run setup for local inference.')
