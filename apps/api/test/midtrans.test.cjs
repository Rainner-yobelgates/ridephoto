require('reflect-metadata');
const { createHash } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const envName = 'MIDTRANS_ENV';
const serverKeyName = 'MIDTRANS_SERVER_KEY';
const signatureKeyName = 'MIDTRANS_SIGNATURE_SECRET_KEY';
const sandbox = 'https://api.sandbox.midtrans.com';
const production = 'https://api.midtrans.com';
const orderId = 'order-fixture';
const transactionId = '0d8178e1-c6c7-4ab4-81a6-893be9d924ab';
const qrPath = `/v2/qris/${transactionId}/qr-code`;

function gateway(t, overrides = {}) {
  const original = {};
  for (const [key, value] of Object.entries({
    [envName]: undefined,
    [serverKeyName]: 'fake-server-key',
    [signatureKeyName]: 'fake-signature-secret',
    ...overrides,
  })) {
    original[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  t.after(() => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const { MidtransService } = require('../dist/payments/midtrans');
  return new MidtransService();
}

function payment(overrides = {}) {
  return {
    order_id: orderId,
    transaction_id: transactionId,
    gross_amount: '27000.00',
    currency: 'IDR',
    payment_type: 'qris',
    status_code: '201',
    transaction_status: 'pending',
    fraud_status: 'accept',
    ...overrides,
  };
}

test('creates a sandbox QRIS charge for the exact order and whole-Rupiah price', async t => {
  const service = gateway(t);
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url.toString(), sandbox + '/v2/charge');
    assert.equal(init.redirect, 'error');
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(init.headers.Authorization, 'Basic ' + Buffer.from('fake-server-key:').toString('base64'));
    assert.deepEqual(JSON.parse(init.body), {
      payment_type: 'qris',
      transaction_details: { order_id: orderId, gross_amount: 27000 },
      qris: { acquirer: 'gopay' },
    });
    return Response.json(payment({ actions: [{ name: 'generate-qr-code', method: 'GET', url: sandbox + qrPath }] }));
  });
  assert.equal(service.enabled(), true);
  assert.deepEqual(await service.charge(orderId, 27000), {
    orderId,
    transactionId,
    amount: 27000,
    status: 'PENDING',
    qrUrl: sandbox + qrPath,
  });
});

test('recovers a duplicate or uncertain charge with one status request for the same order', async t => {
  const service = gateway(t);
  let chargeAttempt = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (init.method === 'POST') {
      chargeAttempt++;
      if (chargeAttempt === 1) return Response.json({ status_code: '406' });
      throw new Error('private Midtrans diagnostics');
    }
    assert.equal(url.toString(), sandbox + `/v2/${orderId}/status`);
    return Response.json(payment());
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const recovered = await service.charge(orderId, 27000);
    assert.equal(recovered.status, 'PENDING');
    assert.equal(recovered.qrUrl, sandbox + qrPath);
  }
  assert.equal(chargeAttempt, 2);
  await assert.rejects(service.charge(orderId, 20000), { status: 502 });
});

test('status uses authenticated production when selected and never settles an unverified payment', async t => {
  const service = gateway(t, { [envName]: 'production' });
  const replies = [
    payment({ status_code: '200', transaction_status: 'settlement' }),
    payment({ status_code: '200', transaction_status: 'settlement', fraud_status: 'challenge' }),
    payment({ status_code: '201', transaction_status: 'settlement' }),
    payment({ status_code: '200', transaction_status: 'refund' }),
    payment({ status_code: '200', transaction_status: 'partial_refund' }),
    payment({ status_code: '407', transaction_status: 'expire' }),
    { status_code: '404', status_message: 'Resource not found' },
    payment({ status_code: '200', transaction_status: 'settlement', order_id: 'another-order' }),
    payment({ payment_type: 'bank_transfer' }),
    payment({ gross_amount: '27000.01' }),
  ];
  t.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url.toString(), production + `/v2/${orderId}/status`);
    return Response.json(replies.shift());
  });
  for (const status of ['PAID', 'REVIEW', 'REVIEW', 'REFUNDED', 'REVIEW', 'EXPIRED']) {
    assert.deepEqual(await service.getStatus(orderId), { status, transactionId, orderId, amount: 27000, qrUrl: null });
  }
  assert.equal(await service.getStatus(orderId), null);
  for (let malformed = 0; malformed < 3; malformed++) {
    await assert.rejects(service.getStatus(orderId), { status: 502 });
  }
});

test('a QR action must use HTTPS, the exact environment host and the matching transaction', async t => {
  const service = gateway(t);
  const urls = [
    'https://api.sandbox.midtrans.com.attacker.invalid' + qrPath,
    sandbox + '/v2/qris/unrelated/qr-code',
    sandbox.replace('https:', 'http:') + qrPath,
    sandbox + qrPath + '?redirect=https://attacker.invalid',
    production + qrPath,
    sandbox + '/v4/qris/A120250718094848HaVD2xS9VKID/qr-code',
  ];
  t.mock.method(globalThis, 'fetch', async () => Response.json(payment({
    actions: [{ name: 'generate-qr-code', method: 'GET', url: urls.shift() }],
  })));
  for (let i = 0; i < 6; i++) assert.equal((await service.getStatus(orderId)).qrUrl, null);
});

test('webhook signature uses the dedicated secret and returns only signed order and amount', t => {
  const service = gateway(t);
  const body = payment({ status_code: '200', transaction_status: 'settlement' });
  const signature = key => createHash('sha512').update(`${orderId}20027000.00${key}`).digest('hex');
  assert.deepEqual(service.verifyNotification({ ...body, signature_key: signature('fake-signature-secret') }), {
    orderId, amount: 27000,
  });
  assert.throws(() => service.verifyNotification({ ...body, signature_key: signature('fake-server-key') }), { status: 401 });
  assert.throws(() => service.verifyNotification({ ...body, gross_amount: '27001.00', signature_key: signature('fake-signature-secret') }), { status: 401 });
  assert.throws(() => service.verifyNotification({ ...body, signature_key: 'a'.repeat(127) }), { status: 401 });
});

test('unconfigured payment and invalid order inputs make no provider calls', async t => {
  const service = gateway(t, { [signatureKeyName]: undefined });
  t.mock.method(globalThis, 'fetch', () => assert.fail('no remote request expected'));
  assert.equal(service.enabled(), false);
  await assert.rejects(service.charge(orderId, 27000), { status: 503 });
  process.env[signatureKeyName] = 'fake-signature-secret';
  await assert.rejects(service.getStatus('../order'), { status: 400 });
  await assert.rejects(service.charge(orderId, 27000.5), { status: 400 });
});
