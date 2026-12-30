// Export only the synthetic fixtures and their non-identifying evidence.
import { getClip, place, cutList } from '../src/agent.mjs'
import { mkdir, readFile, copyFile } from 'node:fs/promises'
import { join } from 'node:path'
import { kit, home, sha, atomic, assert } from '../src/runtime.mjs'
for (const id of process.argv.slice(2)) {
  assert(
    cutList.find((x) => x.id === id),
    'Only the approved fixtures may be exported.',
  )
  const clip = await getClip(id)
  const dest = join(kit, 'edits', id)
  assert(
    !clip.corrected &&
      !clip.bundled &&
      clip.status === 'ready' &&
      clip.hash === sha(await readFile(join(kit, 'source', id + '.mp4'))),
    'Original example required.',
  )
  assert(
    clip.box?.verified && clip.proof?.platform === 'Fly Sprite',
    'Verify the example through Box first.',
  )
  const { change, verified, revision } = clip.box
  clip.box = { change, verified, revision }
  delete clip.revision
  await mkdir(dest, { recursive: true })
  for (const name of [
    'poster.jpg',
    'sample.jpg',
    'during.mp4',
    'after.mp4',
    'during.vtt',
    'after.vtt',
    'original.vtt',
    'original.txt',
    'after.txt',
    'during.txt',
    'voice.wav',
    'audit.json',
  ]) {
    await copyFile(join(place(clip), name), join(dest, name))
  }
  await atomic(join(dest, 'record.json'), clip)
  await copyFile(join(home, 'proofs', id + '.json'), join(dest, 'proof.json'))
  console.log(id, clip.hash.slice(0, 12))
}
