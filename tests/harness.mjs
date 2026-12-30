import { join } from 'node:path'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { fileURLToPath } from 'node:url'
export async function fixture(main = {}) {
  const test = await mkdtemp(join(tmpdir(), 'in-on-it-'))
  const free = createServer()
  free.listen(0, '127.0.0.1')
  await once(free, 'listening')
  const { port } = free.address()
  free.close()
  await once(free, 'close')
  const base = 'http://127.0.0.1:' + port
  let child
  async function start() {
    child = spawn(process.execPath, ['src/server.mjs'], {
      cwd: fileURLToPath(new URL('../', import.meta.url)),
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        HOST: '127.0.0.1',
        APP_ORIGIN: base,
        DATA_DIR: test,
        PORT: String(port),
        WATCH_INBOX: '0',
        SPRITES_MODE: '0',
        MODEL_HOME: join(test, 'missing'),
        AGENT_PYTHON: join(test, 'disabled'),
        ...main,
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    await Promise.race([
      once(child.stdout, 'data'),
      once(child, 'exit').then(() => {
        throw Error('Test listener exited')
      }),
    ])
  }
  async function stop() {
    if (!child || child.exitCode !== null) return
    const exited = once(child, 'exit')
    child.kill('SIGTERM')
    await exited
  }
  function client() {
    const cookies = new Map()
    return async function request(path, data, headers = {}) {
      const opts = {
        method: data ? 'POST' : 'GET',
        headers: {
          Origin: base,
          Cookie: Array.from(cookies, ([k, v]) => k + '=' + v).join('; '),
          'Content-Type': 'application/json',
          ...headers,
        },
        redirect: 'manual',
      }
      if (data) opts.body = Buffer.isBuffer(data) ? data : JSON.stringify(data)
      const res = await fetch(base + path, opts)
      for (const c of res.headers.getSetCookie()) {
        const [k, v] = c.split(';')[0].split('=')
        cookies.set(k, v)
      }
      const out = res.headers.get('content-type')?.includes('json')
        ? await res.json()
        : Buffer.from(await res.arrayBuffer())
      return { status: res.status, data: out, headers: res.headers }
    }
  }
  await start()
  return {
    client,
    base,
    test,
    stop,
    start,
    async close() {
      await stop()
      await rm(test, { recursive: true, force: true })
    },
  }
}
