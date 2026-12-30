import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { assert, Notice } from './runtime.mjs'
export function headers(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'private, no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; base-uri 'none'; form-action 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; object-src 'none'; frame-ancestors 'none'",
  )
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
  res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()')
}
export function json(res, body, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}
export async function buffer(req, limit = 20000) {
  assert(
    !req.headers['content-length'] || Number(req.headers['content-length']) <= limit,
    'File too large.',
    413,
  )
  let n = 0
  const rows = []
  for await (const data of req) {
    n += data.length
    assert(n <= limit, 'File too large.', 413)
    rows.push(data)
  }
  return Buffer.concat(rows)
}
export async function body(req) {
  assert(req.headers['content-type']?.startsWith('application/json'), 'Expected a JSON request.', 415)
  try {
    const result = JSON.parse((await buffer(req)).toString('utf8'))
    if (typeof result !== 'object' || !result || Array.isArray(result)) throw Error()
    return result
  } catch {
    throw new Notice('Check the request and try again.')
  }
}
const mime = {
  '.mp4': 'video/mp4',
  '.m4a': 'audio/mp4',
  '.jpg': 'image/jpeg',
  '.wav': 'audio/wav',
  '.svg': 'image/svg+xml',
  '.vtt': 'text/vtt; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
}
export async function serve(req, res, file, { download } = {}) {
  const info = await stat(file).catch(() => null)
  assert(info?.isFile(), 'File unavailable.', 404)
  const size = info.size
  let start = 0,
    end = size - 1,
    status = 200
  if (req.headers.range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if (m) {
      start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))
      end = m[1] && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1
    }
    if (
      !m ||
      (!m[1] && !m[2]) ||
      !Number.isSafeInteger(start) ||
      start < 0 ||
      end < start ||
      start >= size
    ) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size })
      res.end()
      return
    }
    status = 206
    res.setHeader('Content-Range', 'bytes ' + start + '-' + end + '/' + size)
  }
  res.setHeader('Accept-Ranges', 'bytes')
  if (download)
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="' + download.replace(/[^A-Za-z0-9 ._-]/g, '') + '"',
    )
  res.writeHead(status, {
    'Content-Length': end - start + 1,
    'Content-Type': mime[extname(file)] || 'application/octet-stream',
  })
  if (req.method === 'HEAD') return res.end()
  await pipeline(createReadStream(file, { start, end }), res).catch(() => {
    if (!res.destroyed) res.destroy()
  })
}
