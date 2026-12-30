/** Exercise the running server with two distinct, signed AuthKit sessions.
 * Only fresh non-delivering .test users in the selected staging environment are used.
 * The recording and the movie are fictional. Nothing is emailed.
 */
import { sdk, configured, resourceFor, origin, cookieName } from '../src/auth.mjs'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { revisionFor } from '../src/library.mjs'
import { home, atomic, stamp, noteKit, sha } from '../src/runtime.mjs'
import { join } from 'node:path'

const { WORKOS_CLIENT_ID: clientId, COOKIE_PASSWORD: cookiePassword } = process.env
if (!process.argv.includes('--staging') || !configured)
  throw Error('Use the configured WorkOS test environment with --staging.')
const base = process.env.CHECK_URL || 'http://127.0.0.1:' + Number(process.env.PORT || 8492)
if (!/^http:\/\/127\.0\.0\.1:\d{2,5}$/.test(base))
  throw Error('Run beside the server or through its private loopback tunnel.')
const run = randomUUID(),
  targets = { users: [], org: null, resource: null }
const receipt = {
  started: stamp(),
  platform: process.env.SPRITES_MODE === '1' ? 'Sprite' : 'Loopback',
  tests: {},
}
const { tests } = receipt
let stage = 'preflight'
const check = (ok, why) => {
  if (!ok) throw Object.assign(Error(), { safe: why })
}
async function identity(label) {
  stage = 'create ' + label
  const email = 'listen-' + label + '-' + run + '@in-on-it.test'
  const password = 'Fiction!' + randomUUID()
  const u = await sdk.userManagement.createUser({
    email,
    password,
    emailVerified: true,
    firstName: label,
  })
  targets.users.push(u.id)
  stage = 'membership ' + label
  const m = await sdk.userManagement.createOrganizationMembership({
    organizationId: targets.org,
    userId: u.id,
    roleSlug: 'member',
  })
  await wait(450)
  stage = 'authenticate ' + label
  const r = await sdk.userManagement.authenticateWithPassword({
    clientId,
    email,
    password,
    session: { cookiePassword, sealSession: true },
  })
  check(
    r.sealedSession && r.user.id === u.id && r.organizationId === targets.org,
    'Missing authenticated membership',
  )
  const request = async (path, data, range) => {
    const response = await fetch(base + path, {
      headers: {
        origin,
        cookie: cookieName('ioi_auth') + '=' + r.sealedSession,
        'Content-Type': 'application/json',
        ...(range ? { Range: range } : {}),
      },
      method: data ? 'POST' : 'GET',
      redirect: 'error',
      body: data ? JSON.stringify(data) : undefined,
      signal: AbortSignal.timeout(55000),
    })
    const json = response.headers.get('content-type')?.includes('json')
    const value = json ? await response.json() : Buffer.from(await response.arrayBuffer())
    return { status: response.status, value }
  }
  return { request, membershipId: m.id }
}
async function confirmAuthorization(who, expect) {
  const begin = Date.now()
  for (let i = 0; i < 10; i++) {
    const result = await sdk.authorization.check({
      organizationMembershipId: who.membershipId,
      resourceId: targets.resource,
      permissionSlug: 'ioi-recording:listen',
    })
    if (result.authorized === expect) return Date.now() - begin
    await wait(280)
  }
  throw Object.assign(Error(), { safe: 'Grant did not settle.' })
}
async function erase() {
  let failed = 0
  async function clean(task) {
    for (let i = 0; i < 3; i++)
      try {
        await task()
        return
      } catch (e) {
        if (e.status === 404) return
        await wait(350)
      }
    failed++
  }
  if (targets.next) await clean(() => sdk.authorization.deleteResource({ resourceId: targets.next }))
  if (targets.resource)
    await clean(() => sdk.authorization.deleteResource({ resourceId: targets.resource }))
  for (const id of targets.users) await clean(() => sdk.userManagement.deleteUser(id))
  if (targets.org) await clean(() => sdk.organizations.deleteOrganization(targets.org))
  receipt.stagingCleaned = failed === 0
  if (failed) {
    await atomic(join(home, 'recovery-' + run + '.json'), targets)
    process.exitCode = 1
  }
}
try {
  check((await fetch(base + '/health')).ok, 'Start the listener first.')
  stage = 'check browser callback'
  const login = await fetch(base + '/login', { redirect: 'manual' })
  const target = new URL(login.headers.get('location'))
  check(
    login.status === 303 && target.searchParams.get('redirect_uri') === origin + '/callback',
    'Unexpected return address.',
  )
  check(origin === base, 'Listener origin does not match the private URL.')
  tests.browserRedirectMatches = true
  stage = 'create temporary organization'
  targets.org = (
    await sdk.organizations.createOrganization({ name: 'In On It screening ' + run.slice(-9) })
  ).id
  const listener = await identity('Dad'),
    guest = await identity('Guest')
  stage = 'create recording resource'
  const version = await revisionFor(noteKit.find((n) => n.id === 'promise'))
  const note = await sdk.authorization.createResource({
    externalId: resourceFor('promise', targets.org, version),
    name: 'One fictional recording',
    resourceTypeSlug: 'ioi-recording',
    organizationId: targets.org,
  })
  targets.resource = note.id
  targets.next = (
    await sdk.authorization.createResource({
      externalId: resourceFor('promise', targets.org, sha(version + 'new').slice(0, 24)),
      name: 'Different version of this recording',
      resourceTypeSlug: 'ioi-recording',
      organizationId: targets.org,
    })
  ).id
  stage = 'assign recording role'
  const grant = await sdk.authorization.assignRole({
    organizationMembershipId: listener.membershipId,
    roleSlug: 'ioi-listener',
    resourceId: note.id,
  })
  await confirmAuthorization(listener, true)
  await confirmAuthorization(guest, false)
  const other = await sdk.authorization.check({
    organizationMembershipId: listener.membershipId,
    resourceId: targets.next,
    permissionSlug: 'ioi-recording:listen',
  })
  tests.replacementAllowed = other.authorized
  check(other.authorized === false, 'Replacing a recording requires fresh permission.')
  stage = 'check two sealed sessions'
  const libraries = await Promise.all([listener, guest].map((a) => a.request('/api/library')))
  check(
    libraries.every(
      (l) =>
        l.status === 200 &&
        l.value.person?.provider === 'WorkOS AuthKit' &&
        l.value.person?.role === 'member',
    ),
    'Server did not authenticate both sessions.',
  )
  tests.twoSignedIn = !!(
    libraries[0].value.person.label === 'Dad' && libraries[1].value.person.label === 'Guest'
  )
  check(tests.twoSignedIn, 'Identity mismatch.')
  const { id, revision } = libraries[0].value.clips.find((c) => c.id === 'dino')
  const ask = { id, revision, question: 'Was that Pickles?' }
  const readFilm = async (a) =>
    (await a.request('/media/' + id + '/during.mp4?v=' + revision, null, 'bytes=0-63')).status
  tests.sharedFilm = await Promise.all([listener, guest].map(readFilm))
  check(
    tests.sharedFilm.every((s) => s === 206),
    'A session lost the film.',
  )
  stage = 'filtered search'
  const a = await listener.request('/api/ask', ask)
  const g = await guest.request('/api/ask', ask)
  tests.listenerSearch = a.value.kind || a.status
  tests.guestSearch = g.value.kind || g.status
  check(a.value.kind === 'offer' && a.value.ticket, 'Listener was not offered the permitted source.')
  check(
    g.value.kind === 'none' && !g.value.ticket && !g.value.via && !g.value.age,
    'Guest received a private result.',
  )
  const phrase = { id, revision, question: 'Find the words best man' }
  const direct = await listener.request('/api/ask', phrase)
  const hidden = await guest.request('/api/ask', phrase)
  tests.directOffer = [direct.value.kind, hidden.value.kind]
  check(
    direct.value.kind === 'offer' &&
      direct.value.direct &&
      direct.value.ticket &&
      hidden.value.kind === 'none' &&
      !hidden.value.ticket,
    'Exact word search is not scoped.',
  )
  const ticket = a.value.ticket
  const route = '/voice/' + ticket + '/note.wav'
  stage = 'check media authorization'
  const listen = async (who) => (await who.request(route, null, 'bytes=0-63')).status
  tests.permittedRange = await listen(listener)
  tests.guestWithSameLink = await listen(guest)
  check(
    tests.permittedRange === 206 && tests.guestWithSameLink === 404,
    'Range response was not scoped to the session.',
  )
  stage = 'fresh offer and revoke before playing'
  const second = await listener.request('/api/ask', ask)
  check(second.value.kind === 'offer', 'A fresh note was not offered.')
  await sdk.authorization.removeRoleAssignment({
    organizationMembershipId: listener.membershipId,
    roleAssignmentId: grant.id,
  })
  receipt.revocationWaitMs = await confirmAuthorization(listener, false)
  const secondUrl = '/voice/' + second.value.ticket + '/note.wav'
  tests.revokedUnplayed = (await listener.request(secondUrl, null, 'bytes=0-63')).status
  tests.revokedOldLink = await listen(listener)
  tests.revokedTranscript = (await listener.request('/api/note', { ticket })).status
  tests.revokedQuery = (await listener.request('/api/ask', ask)).value.kind
  tests.revokedPhrase = (await listener.request('/api/ask', phrase)).value.kind
  tests.revokedPhraseAudio = (
    await listener.request('/voice/' + direct.value.ticket + '/note.wav', null, 'bytes=0-63')
  ).status
  tests.filmAfterRevocation = await readFilm(listener)
  check(
    tests.revokedPhrase === 'none' &&
      tests.revokedPhraseAudio === 404 &&
      tests.revokedUnplayed === 404 &&
      tests.revokedOldLink === 404 &&
      tests.revokedTranscript === 404 &&
      tests.revokedQuery === 'none' &&
      tests.filmAfterRevocation === 206,
    'A grant outlived revocation or removed the film.',
  )
  receipt.passed = true
} catch (e) {
  receipt.passed = false
  receipt.issue = {
    stage,
    status: e.status,
    code: /^[a-z_]+$/.test(e.code || '') ? e.code : undefined,
    reason: e.safe || e.name,
  }
  process.exitCode = 1
} finally {
  await erase()
  receipt.finished = stamp()
  await atomic(join(home, 'proofs/access.json'), receipt)
  console.log(receipt)
}
