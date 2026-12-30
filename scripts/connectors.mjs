/** Inspect gateway discovery. Index creation is always explicit. */
import { routes, ensureIndex, pine, indexName } from '../src/gateway.mjs'
import { setTimeout as wait } from 'node:timers/promises'
const services = routes()
console.log('Sprites connector discovery', services)
if (!Object.values(services).every(Boolean))
  throw Error('Link Box, Deepgram and Pinecone in this Sprite.')
let index = (await pine('')).indexes?.find((v) => v.name === indexName)
if (!index && !process.argv.includes('--create-index'))
  throw Error('Choose an existing Documents index or use --create-index after checking your plan.')
if (!index) await ensureIndex()
for (let i = 0; i < 20 && !index?.status?.ready; i++) {
  await wait(1500)
  index = (await pine('')).indexes?.find((v) => v.name === indexName)
}
if (!index?.status?.ready) throw Error('The Documents index is still preparing.')
const fields = index.schema?.fields
if (fields && (!fields.body || fields.embedding?.dimension !== 512))
  throw Error('A 512-dimensional embedding and searchable body are required.')
console.log('Documents index ready. Usage may count against the connected plans.')
