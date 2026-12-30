import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, dirname, extname } from 'node:path'
import { ff, kit, root, sha } from '../src/runtime.mjs'

// The only inputs are the public fictional kit and its already-rendered editions.
// Every URL is relative so that the same files also work below a project subpath.
export async function splitAssets(data, dest) {
  const dir = dirname(dest)
  if (dir !== join(root, 'dist/site')) throw Error('Build the web preview under dist/site.')
  const folder = join(dir, 'assets')
  await mkdir(folder, { recursive: true })
  const opening = join(root, '.runtime/replay/opening.m4a')
  await ff([
    '-i',
    join(kit, 'source/dino.mp4'),
    '-map',
    '0:a:0',
    '-vn',
    '-c:a',
    'copy',
    '-map_metadata',
    '-1',
    '-movflags',
    '+faststart',
    opening,
  ])
  data.files['/sample/opening.m4a'] = (await readFile(opening)).toString('base64')
  let total = 0
  const emitted = new Set()
  for (const [key, base64] of Object.entries(data.files)) {
    const content = Buffer.from(base64, 'base64')
    const name = sha(content).slice(0, 24) + extname(key)
    data.files[key] = 'assets/' + name
    if (emitted.has(name)) continue
    await writeFile(join(folder, name), content)
    emitted.add(name)
    total += content.length
  }
  data.web = true
  console.log(
    'Web assets',
    emitted.size,
    'files,',
    total,
    'bytes, opening audio',
    (await readFile(opening)).length,
    'bytes',
  )
}

export function webShell(html, data) {
  const file = (what) => data.files['/media/dino/' + what]
  const fallback =
    '<noscript><section style="max-width:36rem;margin:3rem auto;padding:0 1.25rem">' +
    '<h1>In On It</h1><p>Maya’s dad is blind. Listen to the wedding clip she sent him. What made everyone laugh?</p>' +
    '<p><a href="' +
    data.files['/sample/opening.m4a'] +
    '">Hear original audio</a> · <a href="' +
    file('original.txt') +
    '">Read the transcript</a></p>' +
    '<p><a href="' +
    file('during.mp4') +
    '">Play with description</a> · <a href="' +
    file('during.txt') +
    '">Read the described transcript</a></p>' +
    '<p>Enable JavaScript for the interactive player. This story is fictional and the voices are synthetic.</p></section></noscript>'
  return html
    .replace(
      'img-src data: blob:; media-src data: blob:;',
      "img-src 'self' data: blob:; media-src 'self' data: blob:;",
    )
    .replace(
      '<head>',
      '<head>\n<meta name="referrer" content="no-referrer"><meta name="robots" content="noindex, noarchive">',
    )
    .replace(
      '<title>In On It · Family moments</title>',
      '<title>What made them laugh? · In On It</title>',
    )
    .replace(/<noscript\b[\s\S]*?<\/noscript\s*>/, () => fallback)
    .replace(
      '<body data-listen>',
      '<body data-listen>\n<noscript><style>body>header, body>main, body>footer, body>.skip {display:none!important} body {padding:1rem} noscript p {margin-block:1.1em}</style></noscript>',
    )
}
