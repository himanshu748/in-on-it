import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { kit, noteKit } from '../src/runtime.mjs'
import { has, speak } from '../src/gateway.mjs'
import { decide, neutralAnswer, quoteReply, quoteMissing, quoteInvalid } from '../src/relevance.mjs'
import { voiceKey } from '../src/media.mjs'
import { existsSync } from 'node:fs'
if (!has('deepgram')) throw Error('Run on the configured Sprite.')
const lines = [
  decide(
    { description: 'On the wedding cake, a green dinosaur in a red bow tie.', subjects: ['dinosaur'] },
    noteKit,
    'Pickles',
  ).text,
  decide(
    { description: 'On the birthday cake, an upside-down blue mug with a star.', subjects: ['mug'] },
    noteKit,
    'Lucky Star',
  ).text,
  neutralAnswer,
  quoteReply,
  quoteMissing,
  quoteInvalid,
  'You saved a private recording with this version. Play it?',
]
const dest = join(kit, 'voices')
await mkdir(dest, { recursive: true })
for (const line of lines) {
  const path = join(dest, voiceKey(line) + '.wav')
  if (!existsSync(path)) {
    const data = await speak(line)
    await writeFile(path, data)
  }
  console.log(line, voiceKey(line).slice(0, 12))
}
