import { readFile, writeFile, mkdir, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { splitAssets, webShell } from './site.mjs'
import { publicClip, cutList, sceneOf } from '../src/agent.mjs'
import { noteKit, kit, root, jsonFile, ff, sha } from '../src/runtime.mjs'
import { voiceKey } from '../src/media.mjs'
import { decide, neutralAnswer, quoteReply, quoteMissing, quoteInvalid } from '../src/relevance.mjs'

const web = process.argv.includes('--site')
const dest = web
  ? join(root, 'dist/site/index.html')
  : resolve(process.argv[2] || join(root, 'dist/In-On-It.html'))
const cache = join(root, '.runtime', 'replay')
await mkdir(cache, { recursive: true })
const files = {}
const data = { files, clips: [], notes: noteKit, evidence: {} }
const as64 = async (f) => (await readFile(f)).toString('base64')
for (const { id } of cutList) {
  const dir = join(kit, 'edits', id)
  const record = jsonFile(join(dir, 'record.json'))
  const proof = jsonFile(join(dir, 'proof.json'))
  if (
    sha(await readFile(join(kit, 'source', id + '.mp4'))) !== proof.source ||
    sha(await readFile(join(dir, 'during.mp4'))) !== proof.render
  )
    throw Error('Source revision mismatch for ' + id)
  data.clips.push(publicClip({ ...record, bundled: true }))
  const prefix = '/media/' + id + '/'
  files[prefix + 'poster.jpg'] = await as64(join(dir, 'poster.jpg'))
  for (const mode of ['original', 'during', 'after']) {
    const source = mode === 'original' ? join(kit, 'source', id + '.mp4') : join(dir, mode + '.mp4')
    const compressed = join(cache, sha(await readFile(source)).slice(0, 20) + '-crf21.mp4')
    if (!existsSync(compressed)) {
      console.log('Encoding', id, mode)
      await ff([
        '-i',
        source,
        '-vf',
        'scale=1024:-2:flags=lanczos',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-tune',
        'animation',
        '-preset',
        'slow',
        '-crf',
        '21',
        '-threads',
        '4',
        '-c:a',
        'copy',
        '-movflags',
        '+faststart',
        '-map_metadata',
        '-1',
        compressed,
      ])
    }
    files[prefix + mode + '.mp4'] = await as64(compressed)
    for (let type of ['.txt', '.vtt']) files[prefix + mode + type] = await as64(join(dir, mode + type))
  }
  const scene = sceneOf(record)
  data.evidence[id] = {
    scene,
    scores: Object.fromEntries((proof.search?.ranking || []).map((n) => [n.id, n.score])),
  }
  for (const term of ['Pickles', 'Lucky Star']) {
    const result = decide(scene, noteKit, term)
    if (result.kind === 'offer') {
      const voice = voiceKey(result.text)
      files['/offers/' + result.note.id + '.wav'] = await as64(join(kit, 'voices', voice + '.wav'))
    }
  }
}
for (const n of noteKit)
  files['/notes/' + n.id + '.wav'] = await as64(join(kit, 'notes', n.id + '.wav'))
for (const file of ['ask', 'reply'])
  files['/sample/' + file + '.wav'] = await as64(join(kit, file + '.wav'))
files['/sample/none.wav'] = await as64(join(kit, 'voices', voiceKey(neutralAnswer) + '.wav'))
for (const [kind, line] of Object.entries({
  offer: quoteReply,
  none: quoteMissing,
  invalid: quoteInvalid,
})) {
  files['/sample/quote-' + kind + '.wav'] = await as64(join(kit, 'voices', voiceKey(line) + '.wav'))
}
if (web) await splitAssets(data, dest)
const bundle = await build({
  stdin: { contents: 'import "./scripts/offline.mjs";import "./public/app.js";', resolveDir: root },
  format: 'iife',
  bundle: true,
  minify: true,
  write: false,
  target: 'es2020',
})
let output = await readFile(join(root, 'public/index.html'), 'utf8')
let css = await readFile(join(root, 'public/style.css'), 'utf8')
for (const face of ['dm-sans', 'fraunces'])
  css = css.replaceAll(
    '/fonts/' + face + '.woff2',
    'data:font/woff2;base64,' + (await as64(join(root, 'public/fonts', face + '.woff2'))),
  )
output = output
  .replace(/<link\s+rel="stylesheet"\s+href="\/style\.css"\s*\/?>/, () => '<style>' + css + '</style>')
  .replace('/mark.svg', 'data:image/svg+xml;base64,' + (await as64(join(root, 'public/mark.svg'))))
  .replace(
    '<head>',
    "<head>\n<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; img-src data: blob:; media-src data: blob:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'\">",
  )
  .replace(
    '<script src="/app.js" type="module"></script>',
    () =>
      '<script type="application/json" id="fictional">' +
      JSON.stringify(data).replaceAll('<', '\\u003c') +
      '</script>\n<script>' +
      bundle.outputFiles[0].text.replaceAll('</script', '<\\/script') +
      '</script>',
  )
for (const license of ['fonts/dm-sans-License.txt', 'fonts/fraunces-License.txt', 'icons/LICENSE']) {
  output +=
    '\n<!-- ' + (await readFile(join(root, 'public', license), 'utf8')).replaceAll('--', '—') + ' -->\n'
}
if (
  !output.includes('id="fictional"') ||
  output.includes('href="/style.css"') ||
  output.includes('src="/app.js"')
)
  throw Error('The offline shell must have its player and styles embedded.')
if (web || process.argv.includes('--listen')) output = output.replace('<body>', '<body data-listen>')
if (web) output = webShell(output, data)
await mkdir(resolve(dest, '..'), { recursive: true })
await writeFile(dest, output)
console.log(web ? 'Web preview' : 'Self-contained file', dest, (await stat(dest)).size)
