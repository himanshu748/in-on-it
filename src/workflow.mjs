import { join, basename, extname } from 'node:path'
import { watch } from 'node:fs'
import { stat, writeFile, readFile, readdir, mkdtemp, rm } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import {
  prepare,
  prepareSample,
  cutList,
  place,
  localFile,
  fileId,
  logEvent,
  recordPath,
  getClip,
} from './agent.mjs'
import { settings, home, sha, atomic, kit, queue, assert, readState, stamp } from './runtime.mjs'
import * as box from './box.mjs'

const boxLock = queue()
const handled = (id) => join(home, 'seen', sha(String(id)) + '.json')
export async function seen(id) {
  return readState(handled(id), null)
}

export async function sendEdit(record, incoming, { verify = false, name } = {}) {
  assert(record.status === 'ready', 'A description must be approved before export.')
  const { listen } = await box.folders()
  const nameRoot =
    name ||
    basename(incoming.name, extname(incoming.name)).slice(0, 65) + ' · ' + sha(incoming.id).slice(0, 6)
  const movie = await readFile(join(place(record), record.preferred + '.mp4'))
  const script = await readFile(join(place(record), record.preferred + '.txt'))
  const current = await box.metadata(incoming.id)
  assert(
    current.sha1 === incoming.sha1 && current.parent?.id === incoming.parent?.id,
    'The source changed during processing. Check again.',
    409,
  )
  const exportMovie = await box.publish(listen, nameRoot + ' · Described.mp4', movie)
  const exportScript = await box.publish(listen, nameRoot + ' · Transcript.txt', script, 'text/plain')
  let proof = { verified: false, revision: 1 + Number(exportMovie.item.etag) }
  if (verify) {
    proof = await box.verify(listen, exportMovie.item, movie)
    await box.verify(listen, exportScript.item, script)
  }
  const detail = {
    ...proof,
    change: exportMovie.change,
    original: incoming.id,
    inputRevision: incoming.file_version?.id,
    exported: exportMovie.item.id,
    transcript: exportScript.item.id,
    preset: record.preferred,
  }
  record.box = detail
  await atomic(recordPath(record.id), record)
  await atomic(handled(incoming.id), {
    time: stamp(),
    inputRevision: incoming.file_version.id,
    hash: record.hash,
    id: record.id,
    status: record.status,
    change: detail.change,
  })
  if (exportMovie.change !== 'unchanged')
    await logEvent('exported', { id: record.id, source: 'Box', revision: detail.revision })
  return detail
}
export function importSample(id, { timing, verify = true, exportName } = {}) {
  return boxLock(async () => {
    const meta = cutList.find((m) => m.id === id)
    assert(meta, 'Sample not available.')
    const { inbox } = await box.folders()
    const source = await readFile(join(kit, 'source', id + '.mp4'))
    const item = (await box.publish(inbox, meta.name, source)).item
    const receipt = await box.download(item.id, inbox)
    assert(sha(receipt.data) === sha(source), 'Box source did not verify.')
    const dir = await mkdtemp(join(home, 'work/incoming-'))
    try {
      const file = join(dir, 'arrival.mp4')
      await writeFile(file, receipt.data)
      const { record, unchanged } = await prepareSample(id, {
        file,
        source: 'Box',
        revision: item.file_version.id,
        preference: timing,
      })
      const info = await sendEdit(record, item, { verify, name: exportName })
      return { record, unchanged, info }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
}
export function checkBox({ verify = false } = {}) {
  return boxLock(async () => {
    const prefs = await settings()
    assert(prefs.enabled, 'Folder checks are paused.')
    const f = await box.folders()
    const rows = (await box.list(f.inbox)).filter(
      (x) => x.type === 'file' && /\.(mp4|mov)$/i.test(x.name) && x.size <= 25_000_000,
    )
    const stats = { checked: 0, prepared: 0, review: 0, unchanged: 0, failed: 0 }
    for (const src of rows.slice(0, 20)) {
      stats.checked++
      const dir = await mkdtemp(join(home, 'work/inbox-'))
      try {
        const known = cutList.find((x) => x.name === src.name)
        const id = known?.id || fileId('box', src.id)
        const last = await seen(src.id)
        const before = await getClip(last?.id || id).catch(() => null)
        // A changed listening preference applies to future arrivals. It must
        // not silently rewrite a movie already delivered to the listener.
        if (
          (last?.inputRevision === src.file_version.id && before?.hash === last.hash) ||
          (before?.box?.original === src.id && before.box.inputRevision === src.file_version.id)
        ) {
          stats.unchanged++
          continue
        }
        const { item, data } = await box.download(src.id, f.inbox)
        const file = join(dir, 'arrival.mp4')
        await writeFile(file, data)
        const sample =
          known && sha(data) === sha(await readFile(join(kit, 'source', known.id + '.mp4')))
            ? known
            : null
        const params = { file, source: 'Box', revision: item.file_version.id }
        // A new file version never inherits dialogue, family links or approval.
        const { record } = sample
          ? await prepareSample(sample.id, params)
          : await prepare({
              ...params,
              id: fileId('box', item.id),
              title: basename(item.name, extname(item.name)),
            })
        if (record.status === 'ready') {
          await sendEdit(record, item, { verify })
          stats.prepared++
        } else {
          await atomic(handled(item.id), {
            time: stamp(),
            inputRevision: item.file_version.id,
            hash: record.hash,
            id: record.id,
            status: 'review',
          })
          stats.review++
        }
      } catch {
        stats.failed++
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    }
    if (stats.prepared || stats.failed || stats.review)
      await logEvent('box-check', { source: 'Box', ...stats })
    return stats
  })
}
export async function inspectInbox() {
  if (!(await settings()).enabled) return []
  const names = (await readdir(join(home, 'inbox'))).filter(
    (n) => !n.startsWith('.') && /\.(mp4|mov)$/i.test(n),
  )
  const ready = []
  for (const n of names.slice(0, 25)) {
    const file = join(home, 'inbox', n)
    const initial = await stat(file).catch(() => null)
    if (!initial?.isFile() || initial.size < 256 || initial.size > 25_000_000) continue
    await wait(200)
    const changed = await stat(file).catch(() => null)
    if (!changed || changed.size !== initial.size || changed.mtimeMs !== initial.mtimeMs) continue
    try {
      ready.push((await localFile(file)).record)
    } catch {
      await logEvent('unreadable', { source: 'Inbox' })
    }
  }
  return ready
}

export function watchInbox() {
  let timeout
  const work = queue()
  const schedule = () => {
    clearTimeout(timeout)
    timeout = setTimeout(() => {
      work(inspectInbox).catch(() => {})
    }, 1100)
    timeout.unref()
  }
  schedule()
  const watcher = watch(join(home, 'inbox'), { persistent: false }, schedule)
  return () => {
    watcher.close()
    clearTimeout(timeout)
  }
}
