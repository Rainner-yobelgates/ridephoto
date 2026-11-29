require('reflect-metadata');
const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const { test } = require('node:test');

test('an authenticated paid buyer can download only the purchased Drive revision', {
  skip: !process.env.TEST_DATABASE_URL || !process.env.REDIS_URL, timeout: 15_000,
}, async t => {
  const { Test } = require('@nestjs/testing');
  const { PrismaService } = require('../dist/database/prisma.service');
  const { DeliveryModule } = require('../dist/delivery/delivery.module');
  const { configureHttp } = require('../dist/http');
  const { db, appDb, buyer, other, photographer, order, item } = await fixture(t);
  const previous = new Map(Object.keys(testConfig).map(key => [key, process.env[key]]));
  Object.assign(process.env, testConfig);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const module = await Test.createTestingModule({ imports: [DeliveryModule] })
    .overrideProvider(PrismaService).useValue(appDb).compile();
  const app = module.createNestApplication({ logger: false });
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const api = new URL(await app.getUrl()).origin;
  const origin = new URL(process.env.AUTH_ORIGIN || api).origin;
  const path = `/v1/orders/${order.id}/items/${item.id}/download`;
  const request = (relativePath, token, method = 'GET', from = origin) => fetch(api + relativePath, {
    method, headers: { Origin: from, ...(token && { Cookie: `ridephoto_session=${token}` }) },
  });

  const content = Buffer.from('private original bytes');
  const checksum = createHash('sha256').update(content).digest('hex');
  const originalFetch = fetch;
  let revision = item.sourceVersion;
  let scenario = 'available';
  let mediaReads = 0;
  const started = Promise.withResolvers();
  const resume = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://oauth2.googleapis.com/token') {
      assert.equal(options.body.get('refresh_token'), 'private-refresh');
      return Response.json({ access_token: 'fixture-access', expires_in: 3600, token_type: 'Bearer' });
    }
    if (!(url instanceof URL) || url.origin !== 'https://www.googleapis.com') return originalFetch(url, options);
    assert.equal(options.headers.Authorization, 'Bearer fixture-access');
    assert.equal(url.pathname, `/drive/v3/files/${item.sourceId}`);
    if (url.searchParams.get('alt') === 'media') {
      if (scenario === 'hold') {
        started.resolve();
        await resume.promise;
      } else {
        mediaReads++;
      }
      if (scenario === 'refund-during-download') await db.purchaseOrder.update({ where: { id: order.id }, data: { status: 'REFUNDED' } });
      if (scenario === 'disconnect-during-download') await db.driveConnection.delete({ where: { photographerId: photographer.id } });
      return new Response(content);
    }
    if (scenario === 'missing') return Response.json({ error: { message: 'private-provider-details' } }, { status: 404 });
    return Response.json({
      id: item.sourceId, version: revision, size: String(content.length), mimeType: item.mimeType,
      trashed: false, capabilities: { canDownload: true }, sha256Checksum: checksum,
    });
  });

  assert.equal((await request(path, null, 'POST')).status, 401);
  assert.equal((await request(path, photographer.token, 'POST')).status, 403);
  assert.equal((await request(path, other.token, 'POST')).status, 404);
  assert.equal((await request(path, buyer.token, 'POST', 'https://an-untrusted-origin.example')).status, 403);
  assert.equal((await request(path, buyer.token, 'POST')).status, 409);
  await db.purchaseOrder.update({ where: { id: order.id }, data: { status: 'PAID' } });
  const issued = await request(path, buyer.token, 'POST');
  assert.equal(issued.status, 200);
  assert.equal(issued.headers.get('cache-control'), 'private, no-store');
  const { url, expiresAt } = await issued.json();
  assert.match(url, /^\/v1\/orders\/[\da-f-]+\/items\/[\da-f-]+\/download\?token=/);
  assert.ok(Date.parse(expiresAt) > Date.now() + 295_000);
  assert.equal((await request(url, null)).status, 401);
  assert.equal((await request(url, photographer.token)).status, 403);
  assert.equal((await request(url, other.token)).status, 403);
  assert.equal((await request(url.replace(item.id, randomUUID()), buyer.token)).status, 403);
  assert.equal(mediaReads, 0);

  const downloaded = await request(url, buyer.token);
  assert.equal(downloaded.status, 200);
  assert.equal(downloaded.headers.get('cache-control'), 'private, no-store');
  assert.equal(downloaded.headers.get('content-type'), 'image/jpeg');
  assert.equal(downloaded.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(downloaded.headers.get('referrer-policy'), 'no-referrer');
  assert.match(downloaded.headers.get('content-disposition'), /^attachment; filename="photo.jpg"; filename\*=UTF-8''_Rid%C3%A9__\.jpg$/);
  assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), content);

  scenario = 'hold';
  const holding = request(url, buyer.token);
  try {
    await started.promise;
    const busy = await request(url, buyer.token);
    assert.equal(busy.status, 429);
    assert.equal((await busy.json()).code, 'DOWNLOAD_BUSY');
  } finally {
    resume.resolve();
  }
  assert.deepEqual(Buffer.from(await (await holding).arrayBuffer()), content);
  scenario = 'available';
  revision = '43';
  const revised = await request(url, buyer.token);
  assert.equal(revised.status, 409);
  assert.equal((await revised.json()).code, 'ORIGINAL_UNAVAILABLE');
  assert.equal(mediaReads, 1);

  revision = item.sourceVersion;
  scenario = 'missing';
  const missing = await request(url, buyer.token);
  assert.equal(missing.status, 409);
  assert.deepEqual(await missing.json(), { code: 'ORIGINAL_UNAVAILABLE', message: 'The purchased original is unavailable' });
  assert.equal((await db.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } })).status, 'PAID');

  scenario = 'refund-during-download';
  const refunded = await request(url, buyer.token);
  assert.equal(refunded.status, 409);
  assert.equal((await refunded.json()).code, 'ORDER_NOT_PAID');
  assert.equal(mediaReads, 2);

  await db.purchaseOrder.update({ where: { id: order.id }, data: { status: 'PAID' } });
  scenario = 'disconnect-during-download';
  const lostConnection = await request(url, buyer.token);
  assert.equal(lostConnection.status, 409);
  assert.equal((await lostConnection.json()).code, 'ORIGINAL_UNAVAILABLE');
  assert.equal(mediaReads, 3);
  assert.equal((await db.purchaseOrder.findUniqueOrThrow({ where: { id: order.id } })).status, 'PAID');
});

const testConfig = {
  HD_DOWNLOAD_ACCOUNT_LIMIT: '1', DOWNLOAD_TOKEN_KEY: '59'.repeat(32), DRIVE_TOKEN_KEY: '41'.repeat(32), GOOGLE_DRIVE_CLIENT_ID: 'fixture-client',
  GOOGLE_DRIVE_CLIENT_SECRET: 'fixture-secret', GOOGLE_DRIVE_REDIRECT_URI: 'https://rides.example/v1/photographer/drive/callback',
};

async function fixture(t) {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const { createSession } = require('../dist/auth/session');
  const { sealRefreshToken } = require('../dist/drive/drive-token');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }) });
  const appDb = new PrismaClient({ adapter: new PrismaPg({
    connectionString: process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL,
  }) });
  const userIds = [];
  const orderId = randomUUID();
  const itemId = randomUUID();
  const zoneId = randomUUID();
  const sessionId = randomUUID();
  const batchId = randomUUID();
  const photoId = randomUUID();
  const generation = randomUUID();
  t.after(async () => {
    try {
      await db.purchaseItem.deleteMany({ where: { id: itemId } });
      await db.purchaseOrder.deleteMany({ where: { id: orderId } });
      await db.photo.deleteMany({ where: { id: photoId } });
      await db.batch.deleteMany({ where: { id: batchId } });
      await db.sessionParticipation.deleteMany({ where: { sessionId } });
      await db.photoSession.deleteMany({ where: { id: sessionId } });
      await db.location.deleteMany({ where: { id: zoneId } });
      await db.user.deleteMany({ where: { id: { in: userIds } } });
    } finally {
      await Promise.all([db.$disconnect(), appDb.$disconnect()]);
    }
  });
  async function user(role) {
    const { token, tokenHash, expiresAt } = createSession();
    const { id } = await db.user.create({ data: {
      email: `${randomUUID()}@example.test`, displayName: role, passwordHash: 'fixture', role,
      sessions: { create: { tokenHash, expiresAt } },
      ...(role === 'PHOTOGRAPHER' && { photographer: { create: { status: 'VERIFIED' } } }),
    } });
    userIds.push(id);
    return { id, token };
  }
  const buyer = await user('RIDER');
  const other = await user('RIDER');
  const photographer = await user('PHOTOGRAPHER');
  await db.driveConnection.create({ data: {
    photographerId: photographer.id, generation,
    tokenCiphertext: sealRefreshToken('private-refresh', Buffer.from(testConfig.DRIVE_TOKEN_KEY, 'hex'), photographer.id, generation),
  } });
  await db.location.create({ data: { id: zoneId, slug: zoneId, name: 'Test zone', kind: 'ZONE', status: 'VERIFIED' } });
  await db.photoSession.create({ data: {
    id: sessionId, date: new Date('2099-06-01'), slot: 'MORNING', category: 'SUNMORI', zoneId,
    participations: { create: { photographerId: photographer.id } },
  } });
  const priceIdr = 10000;
  const mimeType = 'image/jpeg';
  const license = 'PERSONAL_USE';
  const sourceId = 'purchased_file';
  const sourceVersion = '42';
  const fileName = '...\\Ridé\r\n.jpg';
  await db.batch.create({ data: {
    id: batchId, photographerId: photographer.id, sessionId, driveGeneration: generation,
    folderId: 'private_folder', folderName: 'Originals', runId: randomUUID(), license, priceIdr, indexStatus: 'READY',
  } });
  await db.photo.create({ data: {
    id: photoId, batchId, sourceId, version: sourceVersion, name: fileName, mimeType, previewKey: 'abc.webp',
    width: 100, height: 100, seenRunId: randomUUID(),
  } });
  const order = await db.purchaseOrder.create({ data: {
    id: orderId, buyerId: buyer.id, idempotencyKey: randomUUID(), requestHash: 'a'.repeat(64), totalIdr: priceIdr,
  } });
  const item = await db.purchaseItem.create({ data: {
    id: itemId, orderId, photoId, photographerId: photographer.id, photographerName: 'Seller', sourceId, sourceVersion,
    driveGeneration: generation, fileName, mimeType, priceIdr, commissionIdr: 0, license,
  } });
  return { db, appDb, buyer, other, photographer, order, item };
}
