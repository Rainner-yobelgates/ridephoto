require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { OrdersService } = require('../dist/payments/orders.service');

test('checkout persists one order, confirms total, settles once and reverses the ledger', {
  skip: !process.env.TEST_DATABASE_URL,
}, async t => {
  const open = dsn => new PrismaClient({ adapter: new PrismaPg({ connectionString: dsn }) });
  const db = open(process.env.TEST_DATABASE_URL);
  const app = open(process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL);
  const locations = [];
  const users = [];
  let sessionId;
  let batchId;
  const oldFee = process.env.RIDEPHOTO_COMMISSION_BPS;
  process.env.RIDEPHOTO_COMMISSION_BPS = '1000';
  t.after(async () => {
    if (oldFee === undefined) delete process.env.RIDEPHOTO_COMMISSION_BPS;
    else process.env.RIDEPHOTO_COMMISSION_BPS = oldFee;
    try {
      const filter = { buyerId: { in: users } };
      await db.ledgerEntry.deleteMany({ where: { item: { order: filter } } });
      await db.purchaseItem.deleteMany({ where: { order: filter } });
      await db.purchaseOrder.deleteMany({ where: filter });
      if (batchId) {
        await db.photo.deleteMany({ where: { batchId } });
        await db.batch.delete({ where: { id: batchId } });
      }
      if (sessionId) {
        await db.sessionParticipation.deleteMany({ where: { sessionId } });
        await db.photoSession.delete({ where: { id: sessionId } });
      }
      await db.user.deleteMany({ where: { id: { in: users } } });
      for (const id of locations.reverse()) await db.location.delete({ where: { id } });
    } finally {
      await Promise.all([db.$disconnect(), app.$disconnect()]);
    }
  });
  let parentId;
  for (const kind of ['PROVINCE', 'REGION', 'AREA', 'ZONE']) {
    const row = await db.location.create({ data: { kind, name: kind, slug: randomUUID(), status: 'VERIFIED', parentId } });
    parentId = row.id;
    locations.push(row.id);
  }
  const newUser = async role => {
    const row = await db.user.create({ data: {
      role, email: randomUUID() + '@example.test', displayName: role, passwordHash: 'fixture-only',
      photographer: role === 'PHOTOGRAPHER' ? { create: { status: 'VERIFIED' } } : undefined,
    } });
    users.push(row.id);
    return row.id;
  };
  const buyer = await newUser('RIDER');
  const other = await newUser('RIDER');
  const seller = await newUser('PHOTOGRAPHER');
  const generation = randomUUID();
  await db.driveConnection.create({ data: { photographerId: seller, generation, tokenCiphertext: 'fixture-only' } });
  const session = await db.photoSession.create({ data: { zoneId: parentId, date: new Date('2099-02-01'), slot: 'MORNING', category: 'SUNMORI' } });
  sessionId = session.id;
  await db.sessionParticipation.create({ data: { photographerId: seller, sessionId } });
  const batch = await db.batch.create({ data: {
    sessionId, photographerId: seller, driveGeneration: generation, folderId: 'folder-fixture', folderName: 'Fixture',
    priceIdr: 18000, license: 'Personal', runId: randomUUID(), published: true, indexStatus: 'READY',
  } });
  batchId = batch.id;
  const photo = await db.photo.create({ data: {
    batchId, sourceId: 'private-source', version: '6', name: 'original.jpg', mimeType: 'image/jpeg',
    previewKey: 'private/preview.webp', width: 90, height: 60, seenRunId: batch.runId,
  } });

  const state = new Map();
  let charges = 0;
  const gateway = {
    enabled: () => true,
    getStatus: async id => state.get(id) ?? null,
    charge: async (orderId, amount) => {
      charges++;
      const response = { orderId, transactionId: randomUUID(), amount, status: 'PENDING',
        qrUrl: 'https://api.sandbox.midtrans.com/v2/qris/example/qr-code' };
      state.set(orderId, response);
      return response;
    },
    verifyNotification: body => body,
  };
  const orders = new OrdersService(app, gateway);
  const cart = { photoIds: [photo.id], idempotencyKey: randomUUID(), expectedTotalIdr: 18000 };
  await assert.rejects(orders.create(buyer, { ...cart, expectedTotalIdr: 17000 }), error =>
    error.status === 409 && error.response.code === 'PRICE_CHANGED' && error.response.totalIdr === 18000);
  const [left, right] = await Promise.all([orders.create(buyer, cart), orders.create(buyer, cart)]);
  assert.equal(left.id, right.id);
  assert.equal(charges, 1);
  await assert.rejects(orders.get(other, left.id), { status: 404 });
  await assert.rejects(orders.create(buyer, { ...cart, idempotencyKey: randomUUID() }), { status: 409 });
  await db.batch.update({ where: { id: batch.id }, data: { priceIdr: 20000 } });

  const pending = state.get(left.id);
  const paid = { ...pending, status: 'PAID' };
  state.set(left.id, { ...paid, amount: 20000 });
  const notice = { orderId: left.id, amount: 18000 };
  await assert.rejects(orders.notify(notice), { status: 400 });
  const resetCheck = () => db.purchaseOrder.update({ where: { id: left.id }, data: { lastGatewayCheckAt: null } });
  const review = { ...paid, status: 'REVIEW' };
  await orders.applyPayment(review);
  await orders.applyPayment(paid);
  assert.equal((await orders.get(buyer, left.id)).status, 'REVIEW');
  state.delete(left.id);
  await resetCheck();
  assert.equal((await orders.refresh(buyer, left.id)).status, 'REVIEW');
  assert.equal(charges, 1);
  state.set(left.id, { ...paid, amount: paid.amount + 1 });
  await resetCheck();
  await assert.rejects(orders.refresh(buyer, left.id), { status: 503 });
  assert.equal((await orders.get(buyer, left.id)).status, 'REVIEW');
  state.set(left.id, paid);
  await resetCheck();
  assert.equal((await orders.refresh(buyer, left.id)).status, 'PAID');
  await orders.applyPayment(review);
  await resetCheck();
  await Promise.all([orders.refresh(buyer, left.id), orders.notify(notice)]);
  await Promise.all([orders.notify(notice), orders.notify(notice)]);
  await orders.applyPayment(pending);
  const receipt = await orders.get(buyer, left.id);
  assert.equal(receipt.status, 'PAID');
  assert.equal(receipt.items[0].priceIdr, 18000);
  assert.equal(JSON.stringify(receipt).includes('private-source'), false);
  const where = { item: { orderId: left.id } };
  const sale = await db.ledgerEntry.findMany({ where });
  assert.equal(sale.length, 1);
  assert.deepEqual([sale[0].grossIdr, sale[0].commissionIdr, sale[0].netIdr], [18000, 1800, 16200]);

  state.set(left.id, { ...paid, status: 'REFUNDED' });
  await orders.notify(notice);
  await orders.notify(notice);
  await orders.applyPayment(paid);
  assert.equal((await orders.get(buyer, left.id)).status, 'REFUNDED');
  const ledger = await db.ledgerEntry.findMany({ where });
  assert.equal(ledger.length, 2);
  assert.equal(ledger.reduce((sum, entry) => sum + entry.netIdr, 0), 0);
});
