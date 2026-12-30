/** Connector discovery never extracts API keys. No external API fallback on the Sprite. */
import { execFileSync } from 'node:child_process'
import { setTimeout as delay } from 'node:timers/promises'

const env = process.env
const infer = (name) => {
  if (env.SPRITES_MODE !== '1') return null
  try {
    const doc = JSON.parse(
      execFileSync('sprite-env', ['connectors', 'find', name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 6000,
      }),
    )
    if (doc.match !== 'connected') return null
    const url = new URL(doc.connector.gateway_base_url)
    if (
      url.hostname !== 'sprite.internal' ||
      !url.pathname.startsWith('/v1/gateway/') ||
      url.username ||
      url.password
    )
      return null
    return url.href.replace(/\/$/, '')
  } catch {
    return null
  }
}
const endpoints = Object.fromEntries(['box', 'pinecone', 'deepgram'].map((k) => [k, infer(k)]))
export const has = (name) => !!endpoints[name]
export const routes = () => Object.fromEntries(Object.keys(endpoints).map((k) => [k, has(k)]))
export class PartnerError extends Error {
  constructor(service, status, code) {
    super(service + ' · ' + (status ? 'HTTP ' + status : 'unavailable'))
    this.status = status
    this.code = code
    this.service = service
  }
}

export async function request(
  provider,
  path,
  { body, json, headers = {}, timeout = 35000, read = 'json', method, limit = 30_000_000 } = {},
) {
  const base = endpoints[provider]
  if (!base || !path.startsWith('/') || path.includes('..')) throw new PartnerError(provider, 0)
  if (json !== undefined) {
    body = JSON.stringify(json)
    headers = { ...headers, 'Content-Type': 'application/json' }
  }
  method ??= body == null ? 'GET' : 'POST'
  let res
  for (let i = 0; i < 3; i++) {
    try {
      res = await fetch(base + path, { headers, method, body, signal: AbortSignal.timeout(timeout) })
    } catch {
      throw new PartnerError(provider, 0)
    }
    if (res.ok) break
    if (
      i < 2 &&
      (method === 'GET' ||
        (provider === 'pinecone' && /\/documents\/(search|delete|upsert)$/.test(path))) &&
      [429, 502, 503, 504].includes(res.status)
    ) {
      await delay(500 * (i + 1))
      continue
    }
    const problem = await res.json().catch(() => ({}))
    // Do not persist upstream request headers, personal data or reply contents.
    const code = problem.error?.code || problem.code
    throw new PartnerError(
      provider,
      res.status,
      typeof code === 'string' && /^[a-z_\-0-9]{2,45}$/i.test(code) ? code : undefined,
    )
  }
  if (res.status === 204) return null
  if (Number(res.headers.get('content-length')) > limit) throw new PartnerError(provider, 413)
  let size = 0,
    chunks = []
  for await (const chunk of res.body) {
    size += chunk.byteLength
    if (size > limit) throw new PartnerError(provider, 413)
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks)
  if (read === 'buffer') return raw
  try {
    return raw.length ? JSON.parse(raw.toString('utf8')) : null
  } catch {
    throw new PartnerError(provider, 502)
  }
}

export const indexName = env.PINECONE_INDEX || 'in-on-it'
export const pine = (op, data, method) =>
  request('pinecone', '/indexes' + op, {
    headers: { 'X-Pinecone-Api-Version': '2026-10' },
    json: data,
    method,
  })
export async function ensureIndex() {
  if (!/^[a-z][a-z0-9-]{2,37}$/.test(indexName)) throw Error('Choose a valid index name')
  let current = (await pine('')).indexes?.find((n) => n.name === indexName)
  if (!current)
    current = await pine('', {
      name: indexName,
      deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
      schema: {
        fields: {
          body: { type: 'string', full_text_search: {} },
          embedding: { type: 'dense_vector', dimension: 512, metric: 'cosine' },
        },
      },
    })
  return {
    name: current?.name,
    ready: current?.status?.ready,
    fields: Object.keys(current?.schema?.fields || {}),
  }
}
const docPath = (ns) => {
  if (!/^[a-z0-9-]{3,64}$/.test(ns)) throw Error('Invalid collection name')
  return '/' + indexName + '/namespaces/' + ns + '/documents/'
}
export const upsert = (ns, documents) => pine(docPath(ns) + 'upsert', { documents })
export const search = (ns, query) => pine(docPath(ns) + 'search', query)

export async function listen(audio, type = 'audio/wav', keyterms = []) {
  const q = new URLSearchParams({
    model: 'nova-3',
    language: 'en',
    punctuate: 'true',
    smart_format: 'true',
    utterances: 'true',
    utt_split: '0.55',
  })
  for (const name of keyterms.slice(0, 12)) q.append('keyterm', name)
  const r = await request('deepgram', '/v1/listen?' + q, {
    headers: { 'Content-Type': type },
    body: audio,
  })
  const a = r?.results?.channels?.[0]?.alternatives?.[0]
  if (!a) throw new PartnerError('deepgram', 502)
  return {
    text: a.transcript,
    words: a.words.map((w) => ({
      start: w.start,
      end: w.end,
      text: w.punctuated_word || w.word,
      confidence: w.confidence,
    })),
    turns: (r.results?.utterances || []).map((u) => ({
      start: u.start,
      end: u.end,
      text: u.transcript,
    })),
    engine: 'Nova-3',
  }
}
export const speak = (text) =>
  request(
    'deepgram',
    '/v1/speak?model=aura-2-thalia-en&encoding=linear16&container=wav&sample_rate=24000',
    { json: { text }, read: 'buffer', limit: 4000000 },
  )

export const removeDocuments = (ns, ids) => pine(docPath(ns) + 'delete', { ids })
