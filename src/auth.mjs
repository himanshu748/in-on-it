import { createHmac, randomBytes } from 'node:crypto'
import { WorkOS } from '@workos-inc/node'
import { noteKit, settings, sha, assert } from './runtime.mjs'

const { WORKOS_CLIENT_ID: clientId, WORKOS_API_KEY: key, COOKIE_PASSWORD: password } = process.env
export const origin = process.env.APP_ORIGIN || 'http://127.0.0.1:' + (process.env.PORT || 8492)
export const configured = !!(clientId && key?.startsWith('sk_test_') && password?.length >= 32)
export const sdk = configured ? new WorkOS(key, { clientId }) : null
const resourceTypeSlug = 'ioi-recording'
const permissionSlug = 'ioi-recording:listen'
const guestSecret = randomBytes(40)
const demonstration = process.env.DEMO_MODE !== '0'
const localOnly =
  process.env.SPRITES_MODE !== '1' &&
  ['localhost', '127.0.0.1'].includes(process.env.HOST || '127.0.0.1')
const policy = () => ({ secure: origin.startsWith('https:'), localOnly, demonstration })
export const resourceFor = (noteId, org, revision) => {
  assert(
    org && noteId && /^[a-f0-9]{24}$/.test(revision || ''),
    'Recording permission unavailable.',
    404,
  )
  return 'ioi-' + sha([org, noteId, 'recording', revision]).slice(0, 24)
}
// Browser cookies share a host even when the two private listeners use different ports.
const prefix = 'listen_' + sha(origin).slice(0, 12) + '_'
export const cookieName = (name) => prefix + name
function cookies(req) {
  const rows = (req.headers.cookie || '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(prefix) && s.includes('='))
    .map((s) => s.slice(prefix.length))
  return Object.fromEntries(rows.map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]))
}
function set(res, name, value, max = 28800) {
  res.appendHeader(
    'Set-Cookie',
    cookieName(name) +
      '=' +
      value +
      '; Path=/; Max-Age=' +
      max +
      '; SameSite=Lax; HttpOnly' +
      (policy().secure ? '; Secure' : ''),
  )
}
function redirect(res, where) {
  res.writeHead(303, { location: where })
  res.end()
}
export function setDemo(res, role) {
  assert(
    demonstration && ['listener', 'guest'].includes(role),
    'This listening mode is unavailable.',
    403,
  )
  set(res, 'ioi_demo', role)
}
const hashGuest = (value) => createHmac('sha256', guestSecret).update(value).digest('hex')
export async function identify(req, res, url) {
  const jar = cookies(req)
  if (configured && url.pathname === '/login') {
    if (req.headers.host !== new URL(origin).host) return redirect(res, origin + '/login')
    const state = randomBytes(18).toString('hex')
    set(res, 'ioi_csrf', state, 600)
    return redirect(
      res,
      sdk.userManagement.getAuthorizationUrl({
        clientId,
        redirectUri: origin + '/callback',
        provider: 'authkit',
        state,
      }),
    )
  }
  if (configured && url.pathname === '/callback') {
    assert(
      jar.ioi_csrf && jar.ioi_csrf === url.searchParams.get('state'),
      'Sign-in expired. Please try again.',
      403,
    )
    set(res, 'ioi_csrf', '', 0)
    const oauth = await sdk.userManagement.authenticateWithCode({
      clientId,
      code: url.searchParams.get('code'),
      session: { sealSession: true, cookiePassword: password },
    })
    set(res, 'ioi_auth', oauth.sealedSession)
    return redirect(res, '/')
  }
  if (req.method === 'POST' && url.pathname === '/logout') {
    set(res, 'ioi_auth', '', 0)
    set(res, 'ioi_demo', 'guest')
    return redirect(res, '/')
  }
  if (jar.ioi_auth) {
    assert(configured, 'Sign-in unavailable.', 401)
    const session = sdk.userManagement.loadSealedSession({
      sessionData: jar.ioi_auth,
      cookiePassword: password,
    })
    let user = await session.authenticate()
    if (!user.authenticated) {
      user = await session.refresh()
      if (user.authenticated) set(res, 'ioi_auth', user.sealedSession)
    }
    if (!user.authenticated) {
      set(res, 'ioi_auth', '', 0)
      set(res, 'ioi_demo', 'guest')
      return viewer()
    }
    return signed(user)
  }
  if (!demonstration || jar.ioi_demo === 'guest') return viewer()
  // The walkthrough is a fictional, isolated listener. Its selector can
  // never grant access to a WorkOS identity's files or production archive.
  let id = jar.ioi_walk
  const bits = (id || '').split('.')
  if (!bits[0] || bits.length !== 2 || hashGuest(bits[0]) !== bits[1]) {
    const rnd = randomBytes(14).toString('hex')
    id = rnd + '.' + hashGuest(rnd)
    set(res, 'ioi_walk', id)
  }
  const own = localOnly && process.env.LOCAL_INBOX !== '0'
  const identity = sha(id)
  const actor = {
    label: 'Dad',
    role: 'listener',
    own,
    walk: true,
    identity,
    tour: !own,
    scope: own ? 'local-listener' : 'tour-' + identity,
    canIndex: true,
    allowed: async (note) => {
      const prefs = await settings(actor)
      return (
        prefs.archive &&
        !(prefs.excluded || []).includes(note) &&
        (own || noteKit.some((n) => n.id === note))
      )
    },
  }
  return actor
}
const viewer = () => ({
  role: 'guest',
  label: 'Guest',
  walk: demonstration,
  scope: 'no-notes',
  own: false,
  canIndex: false,
  allowed: async () => false,
})
async function signed(auth) {
  const org = auth.organizationId
  const id = auth.user.id
  const own = id === process.env.LISTENER_USER_ID && !!org && org === process.env.FAMILY_ORG_ID
  const identity = sha([id, org]),
    scope = 'authkit-' + identity
  let membership
  const find = async () => {
    if (!org) return null
    const page = await sdk.userManagement.listOrganizationMemberships({
      userId: id,
      organizationId: org,
      statuses: ['active'],
    })
    return page.data.find((m) => m.userId === id && m.organizationId === org && m.status === 'active')
      ?.id
  }
  const allowed = async (note, revision) => {
    if (!org) return false
    const prefs = await settings()
    if (!prefs.archive || prefs.excluded?.includes(note)) return false
    try {
      const organizationMembershipId = await (membership ??= find())
      if (!organizationMembershipId) return false
      const result = await sdk.authorization.check({
        organizationMembershipId,
        permissionSlug,
        resourceTypeSlug,
        resourceExternalId: resourceFor(note, org, revision),
      })
      return result.authorized === true
    } catch {
      return false
    }
  }
  return {
    label: auth.user.firstName || 'Listener',
    role: 'member',
    identity,
    scope,
    own,
    walk: false,
    canIndex: true,
    allowed,
  }
}
export function features(actor) {
  return {
    label: actor.label,
    role: actor.role,
    library: actor.role !== 'guest',
    owner: actor.own,
    canSwitch: actor.walk,
    temporary: !!actor.tour,
    canSignIn: configured,
    provider: actor.walk ? 'Fictional family' : actor.role === 'member' ? 'WorkOS AuthKit' : 'Guest',
  }
}
