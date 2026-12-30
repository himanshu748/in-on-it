import { request, has } from './gateway.mjs'
import { home, atomic, readState, queue, Notice, assert, sha } from './runtime.mjs'
import { join } from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'

const statePath = join(home, 'box.json')
export const boxState = () => readState(statePath, {})
const box = (path, params) => request('box', '/2.0/' + path, params)
const id = (n) => {
  assert(/^\d+$/.test(n), 'No Box item was selected.')
  return String(n)
}
const first = queue()
const sha1 = (data) => createHash('sha1').update(data).digest('hex')
const fields = 'id,name,size,sha1,etag,file_version,parent,modified_at'
export const metadata = (key) => box('files/' + id(key) + '?fields=' + fields)
export async function list(parent) {
  const entries = []
  let offset = 0
  for (let page = 0; page < 5; page++) {
    const data = await box(
      'folders/' + id(parent) + '/items?limit=100&offset=' + offset + '&fields=' + fields,
    )
    entries.push(...data.entries)
    offset += data.entries.length
    if (!data.entries.length || offset >= data.total_count) break
  }
  return entries
}
// Never scan the account root. Only look inside this app's own, private folder.
export function folders() {
  return first(async () => {
    const state = await boxState()
    assert(has('box'), 'The Box connector is unavailable.', 503)
    const create = async (name, parent) =>
      box('folders', { json: { name, parent: { id: id(parent) } } })
    if (!state.root) {
      const name = 'In On It · ' + randomBytes(3).toString('hex')
      const folder = await create(name, 0)
      state.root = id(folder.id)
      state.name = name
      await atomic(statePath, state)
    }
    for (const [key, name] of [
      ['inbox', '01 · Incoming'],
      ['listen', '02 · Described'],
    ]) {
      if (state[key]) continue
      const child =
        (await list(state.root)).find((n) => n.name === name && n.type === 'folder') ||
        (await create(name, state.root))
      state[key] = id(child.id)
      await atomic(statePath, state)
    }
    return state
  })
}

export async function download(key, parent, limit = 25_000_000) {
  const item = await metadata(key)
  assert(
    item.parent?.id === id(parent) && Number(item.size) <= limit,
    'This file is outside the chosen folder or too large.',
    403,
  )
  const data = await request('box', '/2.0/files/' + id(key) + '/content', {
    read: 'buffer',
    limit,
    timeout: 50000,
  })
  assert(sha1(data) === item.sha1, 'This Box file changed during the check. Please retry.', 409)
  return { item, data }
}
export async function publish(parent, name, bytes, type = 'video/mp4') {
  assert(Buffer.isBuffer(bytes) && bytes.length > 0, 'There is nothing to publish.')
  assert(/^[^\/\\]{1,120}$/.test(name), 'Choose a shorter filename.')
  const existing = (await list(parent)).find((i) => i.name === name && i.type === 'file')
  if (existing && existing.sha1 === sha1(bytes)) return { item: existing, change: 'unchanged' }
  const form = new FormData()
  form.append('attributes', JSON.stringify(existing ? { name } : { name, parent: { id: id(parent) } }))
  form.append('file', new Blob([bytes], { type }), name)
  const path = '/upload/files/' + (existing ? id(existing.id) + '/' : '') + 'content'
  const uploaded = await request('box', path, {
    method: 'POST',
    body: form,
    timeout: 90000,
    headers: existing?.etag ? { 'If-Match': existing.etag } : {},
  })
  const fileId = id(uploaded.entries[0].id)
  assert(!existing || fileId === existing.id, 'Unexpected Box revision.', 409)
  let item = await metadata(fileId)
  for (let i = 0; item.sha1 !== sha1(bytes) && i < 3; i++) {
    await wait(320)
    item = await metadata(fileId)
  }
  assert(
    item.sha1 === sha1(bytes) && item.parent?.id === id(parent),
    'Box did not confirm the exported file.',
    409,
  )
  return { item, change: existing ? 'revised' : 'created' }
}
export async function verify(parent, entry, data) {
  const copy = await download(entry.id, parent, 30_000_000)
  if (sha(copy.data) !== sha(data)) throw new Notice('Verification failed.', 409)
  let previous = null
  try {
    previous = (await box('files/' + id(entry.id) + '/versions?limit=10')).total_count
  } catch {}
  return { verified: true, previous, revision: Number(entry.etag) + 1, bytes: data.length }
}
