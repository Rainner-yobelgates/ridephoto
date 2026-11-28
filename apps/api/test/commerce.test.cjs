const { test } = require('node:test');
const assert = require('node:assert/strict');

test('checkout validates integer Rupiah amounts and canonical cart identity', () => {
  const { checkoutInput, commissionBps } = require('../dist/payments/checkout');
  const id = 'ad7c7a2b-bc15-4b7d-bd8e-0e19750786ba';
  const other = 'aafb5698-6cef-4e2e-a861-b3366f297ff1';
  const input = { idempotencyKey: id, expectedTotalIdr: 25000, photoIds: [id, other] };
  assert.equal(checkoutInput(input).requestHash, checkoutInput({ ...input, photoIds: [other, id] }).requestHash);
  assert.throws(() => checkoutInput({ ...input, photoIds: [id, id] }), { status: 400 });
  assert.throws(() => checkoutInput({ ...input, expectedTotalIdr: 25000.5 }), { status: 400 });
  assert.equal(commissionBps('0'), 0);
  assert.equal(commissionBps('1500'), 1500);
  assert.equal(commissionBps('10001'), undefined);
  assert.equal(commissionBps(''), undefined);
});

test('settled or refunded orders are not reset by old gateway events', () => {
  const { permitsStatus } = require('../dist/payments/checkout');
  assert.equal(permitsStatus('PENDING', 'PAID'), true);
  assert.equal(permitsStatus('EXPIRED', 'PAID'), true);
  assert.equal(permitsStatus('PAID', 'PENDING'), false);
  assert.equal(permitsStatus('PAID', 'REFUNDED'), true);
  assert.equal(permitsStatus('REFUNDED', 'PAID'), false);
  assert.equal(permitsStatus('REVIEW', 'PAID'), false);
});
