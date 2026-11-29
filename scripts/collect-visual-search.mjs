import assert from 'node:assert/strict'
import { openAsBlob } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, extname, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const [apiOrigin, manifest] = process.argv.slice(2)
assert.ok(apiOrigin && manifest && process.argv.length === 4,
  'Usage: node scripts/collect-visual-search.mjs <api-origin> <queries.jsonl>')
const origin = new URL(apiOrigin)
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
assert.ok(origin.protocol === 'https:' || (loopback && origin.protocol === 'http:'), 'Use HTTPS or loopback HTTP')
assert.equal(origin.href, origin.origin + '/', 'Pass only the pilot API origin')

const scopeFields = ['zoneId', 'date', 'sessionId', 'albumId', 'spotId', 'photographerId', 'passageTime']
const mimeTypes = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' }
const splits = new Map()
const lines = (await readFile(manifest, 'utf8')).split(/\r?\n/).filter(line => line.trim())
assert.ok(lines.length, 'The pilot manifest is empty')
const queries = lines.map((line, index) => {
  const label = 'Manifest row ' + (index + 1)
  let data
  try { data = JSON.parse(line) } catch { throw new Error(label + ' contains invalid JSON') }
  assert.ok(data && typeof data === 'object', label + ' must be an object')
  const { vehicleId, split, expected, image, scope } = data
  assert.ok(typeof vehicleId === 'string' && vehicleId.trim(), label + ' requires vehicleId')
  assert.ok(['train', 'eval'].includes(split), label + ' has invalid split')
  assert.ok(!splits.has(vehicleId) || splits.get(vehicleId) === split, label + ' repeats a vehicle across splits')
  splits.set(vehicleId, split)
  assert.ok(Array.isArray(expected) && expected.every(id => typeof id === 'string' && id) &&
    new Set(expected).size === expected.length, label + ' requires unique expected photo IDs')
  assert.ok(typeof image === 'string' && Object.hasOwn(mimeTypes, extname(image).toLowerCase()), label + ' requires a JPEG, PNG or WebP path')
  assert.ok(scope && typeof scope.zoneId === 'string' && typeof scope.date === 'string' &&
    Object.entries(scope).every(([key, value]) => scopeFields.includes(key) && typeof value === 'string' &&
      value.trim() && value.length <= 128), label + ' has invalid scope')
  return { vehicleId, split, expected, image, scope, label }
})

const galleryUrl = new URL('/v1/gallery', origin)
const searchUrl = new URL('/v1/gallery/search', origin)
const readyScopes = new Set()
const predictions = []
for (const query of queries) {
  const { vehicleId, split, expected, image, scope, label } = query
  const params = new URLSearchParams(Object.entries(scope))
  params.sort()
  const key = params.toString()
  if (!readyScopes.has(key)) {
    const listing = await fetch(galleryUrl + '?' + key + '&limit=1', {
      redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    if (!listing.ok) throw new Error(label + ' gallery HTTP ' + listing.status)
    if (!(await listing.json()).visualSearchEnabled) throw new Error(label + ' has no searchable inventory')
    readyScopes.add(key)
  }
  let blob
  try {
    blob = await openAsBlob(resolve(dirname(manifest), image), { type: mimeTypes[extname(image).toLowerCase()] })
  } catch { throw new Error(label + ' could not read reference photo') }
  assert.ok(blob.size > 0 && blob.size <= 8 * 1024 * 1024, label + ' has an invalid photo size')
  const body = new FormData()
  body.set('image', blob, 'reference' + extname(image).toLowerCase())
  for (const [field, value] of params) body.set(field, value)

  const request = () => fetch(searchUrl, {
    method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(45000),
  })
  let started = performance.now()
  let response = await request()
  if (response.status === 429 && /^\d{1,2}$/.test(response.headers.get('retry-after') ?? '')) {
    const seconds = Number(response.headers.get('retry-after'))
    await response.body?.cancel()
    await wait((seconds + 1) * 1000)
    started = performance.now()
    response = await request()
  }
  if (!response.ok) throw new Error(label + ' search HTTP ' + response.status)
  const { items } = await response.json()
  const latencyMs = Math.round(performance.now() - started)
  assert.ok(Array.isArray(items) && items.length <= 24 && items.every(item => item &&
    typeof item.id === 'string' && Number.isFinite(item.score) && item.score >= -1 && item.score <= 1),
    label + ' received an invalid search response')
  predictions.push(JSON.stringify({
    vehicleId, split, expected, returned: items.map(item => item.id),
    scores: items.map(item => item.score), latencyMs,
  }))
}
console.log(predictions.join('\n'))
