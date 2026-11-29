require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

test('payout requests reserve settled funds once and admin review is immutable and audited', {
  skip: !process.env.TEST_DATABASE_URL, timeout: 20_000,
}, async t => {
  const { Test } = require('@nestjs/testing');
  const { PrismaService } = require('../dist/database/prisma.service');
  const { configureHttp } = require('../dist/http');
  const { OperationsModule } = require('../dist/operations/operations.module');
  const { db, appDb, admin, seller, pending } = await fixture(t);
  const previousMinimum = process.env.RIDEPHOTO_PAYOUT_MIN_IDR;
  delete process.env.RIDEPHOTO_PAYOUT_MIN_IDR;
  t.after(() => {
    if (previousMinimum === undefined) delete process.env.RIDEPHOTO_PAYOUT_MIN_IDR;
    else process.env.RIDEPHOTO_PAYOUT_MIN_IDR = previousMinimum;
  });

  const module = await Test.createTestingModule({ imports: [OperationsModule] })
    .overrideProvider(PrismaService).useValue(appDb).compile();
  const app = module.createNestApplication({ logger: false });
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = new URL(await app.getUrl()).origin;
  const origin = new URL(process.env.AUTH_ORIGIN || base).origin;
  const request = (path, actor, method = 'GET', input, from = origin) => fetch(base + `/v1${path}`, {
    method,
    headers: { Origin: from, ...(actor && { Cookie: `ridephoto_session=${actor.token}` }), 'Content-Type': 'application/json' },
    ...(input && { body: JSON.stringify(input) }),
  });
  const sellerPath = '/photographer/payouts';
  const adminPath = '/admin/payouts';
  assert.equal((await request(sellerPath, null)).status, 401);
  assert.equal((await request(adminPath, seller)).status, 403);
  assert.equal((await request('/admin/operations', seller)).status, 403);
  assert.equal((await request(`${sellerPath}?limit=0`, seller)).status, 400);
  assert.equal((await request(sellerPath, seller, 'POST', { amountIdr: 8000 }, 'https://outside.example')).status, 403);
  const initial = await request(sellerPath, seller);
  assert.equal(initial.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await initial.json(), { availableIdr: 10000, minimumIdr: null, items: [], page: 1, limit: 25, total: 0 });
  assert.equal((await request(sellerPath, seller, 'POST', { amountIdr: 8000 })).status, 503);

  process.env.RIDEPHOTO_PAYOUT_MIN_IDR = '1000';
  assert.equal((await request(sellerPath, pending, 'POST', { amountIdr: 8000 })).status, 403);
  assert.equal((await request(sellerPath, seller, 'POST', { amountIdr: 999 })).status, 400);
  assert.equal((await request(sellerPath, seller, 'POST', { amountIdr: '8000' })).status, 400);
  const concurrent = await Promise.all([1, 2].map(() => request(sellerPath, seller, 'POST', { amountIdr: 8000 })));
  assert.deepEqual(concurrent.map(response => response.status), [201, 201]);
  const [payout, retried] = await Promise.all(concurrent.map(response => response.json()));
  assert.equal(payout.id, retried.id);
  assert.equal((await request(sellerPath, seller, 'POST', { amountIdr: 7000 })).status, 409);
  assert.equal(payout.status, 'REQUESTED');
  assert.equal(payout.externalReference, null);
  const reserved = await (await request(sellerPath, seller)).json();
  assert.equal(reserved.availableIdr, 2000);
  assert.equal(reserved.minimumIdr, 1000);
  assert.equal(reserved.total, 1);
  const own = await (await request(sellerPath, pending)).json();
  assert.equal(own.total, 0);
  assert.equal(own.availableIdr, 0);

  const sellerReview = `${adminPath}/${payout.id}`;
  assert.equal((await request(sellerReview, admin, 'PATCH', { status: 'PAID' })).status, 400);
  const externalReference = `UTR-${randomUUID()}`;
  const review = () => request(sellerReview, admin, 'PATCH', { status: 'PAID', externalReference });
  const reviewed = await Promise.all([review(), review()]);
  assert.deepEqual(reviewed.map(response => response.status).sort(), [200, 409]);
  const paid = await reviewed.find(response => response.status === 200).json();
  assert.equal(paid.externalReference, externalReference);
  assert.equal(paid.photographerName, 'Seller');
  assert.equal(paid.reviewerId, admin.id);
  assert.equal(paid.status, 'PAID');
  const insufficient = await request(sellerPath, seller, 'POST', { amountIdr: 8000 });
  assert.equal(insufficient.status, 409);
  assert.equal((await insufficient.json()).code, 'INSUFFICIENT_PAYOUT_BALANCE');

  const next = await request(sellerPath, seller, 'POST', { amountIdr: 1500 });
  assert.equal(next.status, 201);
  const second = await next.json();
  const duplicate = await request(`${adminPath}/${second.id}`, admin, 'PATCH', { status: 'PAID', externalReference });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).code, 'PAYOUT_REFERENCE_IN_USE');
  const paidOrder = await db.purchaseOrder.findFirstOrThrow({ where: { status: 'PAID', items: { some: { photographerId: seller.id } } } });
  await db.purchaseOrder.update({ where: { id: paidOrder.id }, data: { status: 'REVIEW' } });
  const unfunded = await request(`${adminPath}/${second.id}`, admin, 'PATCH', { status: 'PAID', externalReference: randomUUID() });
  assert.equal(unfunded.status, 409);
  assert.equal((await unfunded.json()).code, 'INSUFFICIENT_PAYOUT_BALANCE');
  await db.purchaseOrder.update({ where: { id: paidOrder.id }, data: { status: 'PAID' } });
  const rejected = await request(`${adminPath}/${second.id}`, admin, 'PATCH', { status: 'REJECTED' });
  assert.equal(rejected.status, 200);
  assert.equal((await rejected.json()).status, 'REJECTED');
  assert.equal((await (await request(sellerPath, seller)).json()).availableIdr, 2000);

  const counts = await (await request('/admin/operations', admin)).json();
  assert.deepEqual(Object.keys(counts.orders).sort(), ['EXPIRED', 'PAID', 'PENDING', 'REFUNDED', 'REVIEW']);
  assert.deepEqual(Object.keys(counts.embeddings).sort(), ['FAILED', 'PROCESSING', 'READY']);
  assert.deepEqual(Object.keys(counts.batches).sort(), ['FAILED', 'PROCESSING', 'QUEUED', 'READY']);
  assert.ok(counts.payouts.PAID >= 1 && counts.payouts.REJECTED >= 1);
  assert.equal(counts.ledger.netIdr, counts.ledger.grossIdr - counts.ledger.commissionIdr);
  const audit = await db.auditLog.findMany({ where: { targetId: { in: [payout.id, second.id] } } });
  assert.deepEqual(audit.map(entry => entry.action).sort(), ['PAYOUT_PAID', 'PAYOUT_REJECTED', 'PAYOUT_REQUESTED', 'PAYOUT_REQUESTED']);
});

test('concurrent overview requests share one read and failed reads can retry', async () => {
  const { OperationsService } = require('../dist/operations/operations.service');
  let reads = 0;
  const operations = new OperationsService({ $transaction: async () => {
    if (++reads === 1) throw new Error('unavailable');
    return { reads };
  } });
  await assert.rejects(operations.overview());
  const [a, b] = await Promise.all([operations.overview(), operations.overview()]);
  assert.equal(a, b);
  assert.equal(await operations.overview(), a);
  assert.equal(reads, 2);
});

async function fixture(t) {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const { createSession } = require('../dist/auth/session');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }) });
  const appDb = new PrismaClient({ adapter: new PrismaPg({
    connectionString: process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL,
  }) });
  const actors = [];
  const orders = [];
  const zoneId = randomUUID();
  const sessionId = randomUUID();
  const batchId = randomUUID();
  const photoId = randomUUID();
  t.after(async () => {
    try {
      await db.auditLog.deleteMany({ where: { actorId: { in: actors } } });
      await db.payoutRequest.deleteMany({ where: { photographerId: { in: actors } } });
      await db.ledgerEntry.deleteMany({ where: { item: { orderId: { in: orders } } } });
      await db.purchaseItem.deleteMany({ where: { orderId: { in: orders } } });
      await db.purchaseOrder.deleteMany({ where: { id: { in: orders } } });
      await db.photo.deleteMany({ where: { id: photoId } });
      await db.batch.deleteMany({ where: { id: batchId } });
      await db.sessionParticipation.deleteMany({ where: { sessionId } });
      await db.photoSession.deleteMany({ where: { id: sessionId } });
      await db.location.deleteMany({ where: { id: zoneId } });
      await db.user.deleteMany({ where: { id: { in: actors } } });
    } finally {
      await Promise.all([db.$disconnect(), appDb.$disconnect()]);
    }
  });
  async function user(displayName, role, status) {
    const { token, tokenHash, expiresAt } = createSession();
    const { id } = await db.user.create({ data: {
      email: `${randomUUID()}@example.test`, displayName, passwordHash: 'fixture', role,
      sessions: { create: { tokenHash, expiresAt } }, ...(status && { photographer: { create: { status } } }),
    } });
    actors.push(id);
    return { id, token };
  }
  const admin = await user('Admin', 'ADMIN');
  const seller = await user('Seller', 'PHOTOGRAPHER', 'VERIFIED');
  const pending = await user('Pending', 'PHOTOGRAPHER', 'PENDING');
  const buyer = await user('Buyer', 'RIDER');
  const priceIdr = 12000;
  const commissionIdr = 2000;
  const driveGeneration = randomUUID();
  const sourceId = 'sale_source';
  const mimeType = 'image/jpeg';
  const license = 'PERSONAL_USE';
  await db.location.create({ data: { id: zoneId, slug: zoneId, name: 'Test zone', kind: 'ZONE', status: 'VERIFIED' } });
  await db.photoSession.create({ data: {
    id: sessionId, date: new Date('2099-06-01'), slot: 'MORNING', category: 'SUNMORI', zoneId,
    participations: { create: { photographerId: seller.id } },
  } });
  await db.batch.create({ data: {
    id: batchId, photographerId: seller.id, sessionId, driveGeneration,
    folderId: 'original_folder', folderName: 'Sales', runId: randomUUID(), license, priceIdr, indexStatus: 'READY',
  } });
  await db.photo.create({ data: {
    id: photoId, batchId, sourceId, version: '42', name: 'Photo', mimeType, previewKey: 'abc.webp',
    width: 100, height: 100, seenRunId: randomUUID(),
  } });
  for (const status of ['PAID', 'REFUNDED', 'REVIEW']) {
    const order = await db.purchaseOrder.create({ data: {
      buyerId: buyer.id, idempotencyKey: randomUUID(), requestHash: 'a'.repeat(64), totalIdr: priceIdr, status,
    } });
    orders.push(order.id);
    await db.purchaseItem.create({ data: {
      orderId: order.id, photoId, photographerId: seller.id, photographerName: 'Seller', sourceId, sourceVersion: '42',
      driveGeneration, fileName: 'Photo', mimeType, priceIdr, commissionIdr, license,
      ledgerEntries: { create: [
        { kind: 'SALE', grossIdr: 12000, commissionIdr: 2000, netIdr: 10000 },
        ...(status === 'REFUNDED' ? [{ kind: 'REVERSAL', grossIdr: -12000, commissionIdr: -2000, netIdr: -10000 }] : []),
      ] },
    } });
  }
  return { db, appDb, admin, seller, pending };
}
