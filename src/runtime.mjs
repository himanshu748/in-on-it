import { createHash, randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const kit = join(root, 'kits/party')
export const home = resolve(process.env.DATA_DIR || join(root, 'private'))
export const models = resolve(process.env.MODEL_HOME || join(root, '.runtime/models'))
export const binary =
  process.env.FFMPEG ||
  (existsSync(join(root, '.runtime/ffmpeg')) ? join(root, '.runtime/ffmpeg') : 'ffmpeg')
export const python = process.env.AGENT_PYTHON || join(root, '.runtime/venv/bin/python')
export const pipelineReady = () =>
  existsSync(python) && existsSync(join(models, 'clip/vision_model_quantized.onnx'))
export const sha = (input) =>
  createHash('sha256')
    .update(typeof input === 'string' || Buffer.isBuffer(input) ? input : JSON.stringify(input))
    .digest('hex')
export const jsonFile = (file) => JSON.parse(readFileSync(file, 'utf8'))
export const readState = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw e
  }
}
export const atomic = async (file, content) => {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const tmp = file + '.' + randomUUID() + '.tmp'
  await writeFile(
    tmp,
    typeof content === 'string' || Buffer.isBuffer(content)
      ? content
      : JSON.stringify(content, null, 2) + '\n',
    { mode: 0o600 },
  )
  await rename(tmp, file)
}
export const stamp = () => new Date().toISOString()
export function queue() {
  let tail = Promise.resolve()
  return (task) => {
    const next = tail.then(task, task)
    tail = next.catch(() => {})
    return next
  }
}
export const processMedia = queue()
export const transaction = queue()
export class Notice extends Error {
  constructor(text, status = 400) {
    super(text)
    this.status = status
  }
}
export function assert(ok, reason, status) {
  if (!ok) throw new Notice(reason, status)
}
for (const dir of ['', 'inbox', 'output', 'cache', 'work', 'learned', 'recordings']) {
  mkdirSync(join(home, dir), { recursive: true, mode: 0o700 })
}
export async function run(
  exe,
  args,
  { input, timeout = 85000, allowed = [0], limit = 8_000_000, extra = {} } = {},
) {
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    LANG: 'C',
    MODEL_HOME: models,
    ORT_THREADS: process.env.ORT_THREADS || '3',
    TOKENIZERS_PARALLELISM: 'false',
    ...extra,
  }
  return new Promise((ok, bad) => {
    const child = spawn(exe, args, {
      env,
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout,
      killSignal: 'SIGKILL',
    })
    const out = [],
      err = []
    let size = 0
    child.on('error', bad)
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    const read = (store) => (chunk) => {
      size += chunk.length
      if (size > limit) child.kill('SIGKILL')
      else store.push(chunk)
    }
    child.stdout.on('data', read(out))
    child.stderr.on('data', read(err))
    child.once('close', (code, signal) => {
      const stdout = Buffer.concat(out),
        stderr = Buffer.concat(err).toString('utf8')
      if (signal || !allowed.includes(code)) {
        const failure = Error('Media step failed (' + (signal || code) + ')')
        Object.defineProperty(failure, 'diagnostic', { value: stderr.slice(-1500) })
        bad(failure)
      } else ok({ stdout, stderr })
    })
  })
}
export async function py(script, data) {
  const { stdout } = await run(python, [join(root, 'src', script + '.py')], {
    input: JSON.stringify(data),
  })
  return JSON.parse(stdout)
}
export const ff = (args, opts) =>
  run(
    binary,
    [
      '-nostdin',
      '-hide_banner',
      '-loglevel',
      'error',
      '-threads',
      '3',
      '-filter_threads',
      '2',
      '-filter_complex_threads',
      '2',
      '-y',
      ...args,
    ],
    opts,
  )
export const audioMime = (type) =>
  ['audio/wav', 'audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/x-m4a'].includes(type)
export function normalizeText(t, max = 145) {
  return String(t || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}
export const activeKit = jsonFile(join(kit, 'objects.json'))
export const noteKit = jsonFile(join(kit, 'notes.json'))
export async function references() {
  const custom = await readState(join(home, 'learned/objects.json'), [])
  return [
    ...activeKit.map((v) => ({ ...v, file: join(kit, 'objects', v.id + '.jpg') })),
    ...custom.map((v) => ({ ...v, frame: true, file: join(home, 'learned', v.id + '.jpg') })),
  ]
}
export const defaults = {
  timing: 'during',
  detail: 'short',
  enabled: true,
  archive: true,
  remembered: [],
  boxWatch: false,
}
export const prefsFile = join(home, 'settings.json')
// A private tour client can try the controls without changing the folder
// owner's policy or another visitor's demonstration. Tour settings expire
// with the running process. Real inbox settings live on persistent storage.
const tours = new Map()
export async function settings(actor) {
  if (actor?.tour) return { ...defaults, enabled: false, ...tours.get(actor.identity) }
  return { ...defaults, ...(await readState(prefsFile, {})) }
}
export async function updateSettings(change, actor) {
  return transaction(async () => {
    const prefs = await settings(actor)
    const revised = { ...prefs, ...(typeof change === 'function' ? change(prefs) : change) }
    if (actor?.tour) {
      if (tours.size >= 300 && !tours.has(actor.identity)) tours.delete(tours.keys().next().value)
      tours.set(actor.identity, revised)
    } else await atomic(prefsFile, revised)
    return revised
  })
}
