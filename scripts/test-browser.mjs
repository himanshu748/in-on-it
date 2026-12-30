/** UI tests share an engine selector. Voice capture uses Chrome's virtual microphone separately. */
import { chromium, webkit } from 'playwright'
export const engine =
  process.env.PLAYWRIGHT_WEBKIT === '1'
    ? 'webkit'
    : process.env.PLAYWRIGHT_CHROMIUM === '1'
      ? 'chromium'
      : 'chrome'
export const proofName = (name) => (engine === 'chrome' ? '' : engine + '-') + name
export async function launch() {
  return engine === 'webkit'
    ? webkit.launch({ headless: true })
    : chromium.launch({
        headless: true,
        ...(engine === 'chrome' ? { channel: 'chrome' } : {}),
        args: ['--mute-audio'],
      })
}
