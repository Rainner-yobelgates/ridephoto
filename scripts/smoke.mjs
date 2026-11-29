import assert from 'node:assert/strict'

const origin = process.env.RIDEPHOTO_ORIGIN || 'http://127.0.0.1:8080'
async function get(path, expected = 200) {
  const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(10000) })
  assert.equal(response.status, expected, `GET ${path} returned ${response.status}`)
  return response
}

assert.equal((await (await get('/v1/health/live')).json()).status, 'ok')
await get('/v1/health/ready')
assert.equal((await (await get('/api/health')).json()).status, 'ok')
const html = await (await get('/')).text()
assert.match(html, /RidePhoto/)
assert.match(await (await get('/status')).text(), /Terhubung/)
assert.match(await (await get('/galeri')).text(), /galeri/i)
const cart = await get('/keranjang')
assert.match(cart.headers.get('cache-control') ?? '', /no-store/)
assert.match(await cart.text(), /keranjang/i)
const checkout = await (await get('/v1/orders/config')).json()
assert.equal(typeof checkout.enabled, 'boolean')
await get('/v1/orders', 401)
await get('/v1/admin/operations', 401)
await get('/v1/photographer/payouts', 401)
const spec = await (await get('/v1/docs-json')).json()
assert.ok(spec.paths['/v1/payments/midtrans']?.post)
assert.ok(spec.paths['/v1/admin/operations']?.get)
console.log(`OK: readiness, SSR, gallery, authorization, and OpenAPI. Midtrans checkout: ${checkout.enabled ? 'configured' : 'disabled'}.`)
