import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'

const origin = process.env.RIDEPHOTO_ORIGIN || 'http://127.0.0.1:18080'
const adminEmail = process.env.SMOKE_ADMIN_EMAIL
const adminPassword = process.env.SMOKE_ADMIN_PASSWORD
assert.ok(adminEmail && adminPassword, 'Set SMOKE_ADMIN_EMAIL and SMOKE_ADMIN_PASSWORD for the isolated test stack')
const key = randomBytes(4).toString('hex')
const password = randomBytes(24).toString('base64url')

function client() {
  let cookie = ''
  return async (path, { method = 'GET', body, expected = 200, requestOrigin = origin } = {}) => {
    const response = await fetch(new URL('/v1' + path, origin), {
      method,
      signal: AbortSignal.timeout(12000),
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method !== 'GET' ? { Origin: requestOrigin } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    assert.equal(response.status, expected, `${method} ${path}`)
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) {
      assert.match(setCookie, /HttpOnly/i)
      assert.match(setCookie, /SameSite=Lax/i)
      cookie = setCookie.split(';', 1)[0]
    }
    return response.status === 204 ? null : response.json()
  }
}

const admin = client()
const guest = client()
await guest('/auth/me', { expected: 401 })
assert.equal((await admin('/auth/login', { method: 'POST', body: { email: adminEmail, password: adminPassword } })).role, 'ADMIN')
const unverified = await admin('/admin/locations?kind=AREA&limit=50')
const seedNames = ['Senayan', 'Puncak', 'Ciwidey', 'Lembang', 'Naringgul', 'Sentul', 'BSD']
for (const name of seedNames) {
  const matches = unverified.items.filter(location => location.name === name)
  assert.equal(matches.length, 1, `seed identity for ${name}`)
  assert.equal(matches[0].latitude, null)
  assert.equal(matches[0].longitude, null)
}
const seeded = unverified.items.find(location => location.name === 'Ciwidey')
assert.equal(seeded.status, 'CANDIDATE')
assert.equal((await guest('/locations?kind=AREA&q=Ciwidey')).total, 0)

const rider = client()
const register = (account, index, role) => account('/auth/register', {
  method: 'POST', expected: 201,
  body: { email: `phase2.${key}.${index}@example.test`, displayName: `Smoke ${index}`, password, role },
})
assert.equal((await register(rider, 'rider', 'RIDER')).role, 'RIDER')
await rider('/admin/locations', { expected: 403 })
await rider('/photographer/sessions', { expected: 403 })
await rider('/auth/logout', { method: 'POST', expected: 403, requestOrigin: 'https://untrusted.example' })
await rider('/auth/me')

async function addLocation(kind, parentId) {
  const label = `${kind.toLowerCase()}-${key}`
  const location = await admin('/admin/locations', {
    method: 'POST', expected: 201,
    body: { name: label, slug: label, kind, ...(parentId ? { parentId } : {}), ...(kind === 'ZONE' ? { aliases: [`alias-${key}`] } : {}) },
  })
  await admin(`/admin/locations/${location.id}`, { method: 'PATCH', body: { status: 'VERIFIED' } })
  return location
}
const province = await addLocation('PROVINCE')
const region = await addLocation('REGION', province.id)
const area = await addLocation('AREA', region.id)
const zone = await addLocation('ZONE', area.id)
assert.equal((await guest(`/locations?kind=ZONE&q=alias-${key}`)).items[0]?.id, zone.id)

const photographers = [client(), client(), client()]
for (const [index, photographer] of photographers.entries()) {
  assert.equal((await register(photographer, index, 'PHOTOGRAPHER')).photographer.status, 'PENDING')
}
const date = new Date(Date.now() + 2 * 86400_000).toISOString().slice(0, 10)
const schedule = { zoneId: zone.id, date, slot: 'MORNING', category: 'SUNMORI' }
await photographers[0]('/photographer/sessions', { method: 'POST', body: schedule, expected: 403 })
const profiles = await admin('/admin/photographers?limit=50')
for (const profile of profiles.items.filter(entry => entry.user.email.startsWith(`phase2.${key}.`))) {
  await admin(`/admin/photographers/${profile.id}`, { method: 'PATCH', body: { status: 'VERIFIED' } })
}
const proposed = await photographers[0]('/location-proposals', {
  method: 'POST', expected: 201, body: { parentId: zone.id, name: `Spot ${key}` },
})
assert.equal((await photographers[0]('/location-proposals')).items[0]?.id, proposed.id)
assert.equal((await photographers[1]('/location-proposals')).total, 0)
await admin(`/admin/location-proposals/${proposed.id}`, { method: 'PATCH', body: { status: 'APPROVED' } })
assert.equal((await guest(`/locations?kind=SPOT&q=${key}`)).total, 0)

const announced = await Promise.all(photographers.map(photographer => photographer('/photographer/sessions', {
  method: 'POST', body: schedule, expected: 201,
})))
assert.equal(new Set(announced.map(session => session.id)).size, 1)
assert.equal((await guest(`/sessions?zoneId=${zone.id}&date=${date}`)).total, 1)
for (const photographer of photographers) assert.equal((await photographer('/photographer/sessions')).total, 1)
const event = await admin('/admin/events', { method: 'POST', expected: 201, body: { name: `Track day ${key}`, zoneId: zone.id, date } })
const official = await photographers[0]('/photographer/sessions', { method: 'POST', expected: 201, body: { ...schedule, eventId: event.id } })
assert.notEqual(official.id, announced[0].id)
assert.equal(official.eventId, event.id)
assert.equal((await photographers[1]('/photographer/sessions')).total, 1)
await admin(`/admin/locations/${area.id}`, { method: 'PATCH', body: { status: 'DISABLED' } })
assert.equal((await guest(`/locations?kind=ZONE&q=alias-${key}`)).total, 0)
assert.equal((await guest(`/sessions?zoneId=${zone.id}&date=${date}`)).total, 0)
await rider('/auth/logout', { method: 'POST', expected: 204 })
await rider('/auth/me', { expected: 401 })
console.log('Phase 2 HTTP smoke passed: auth, roles, seeded tree, review, isolation, concurrent sessions and official events.')
