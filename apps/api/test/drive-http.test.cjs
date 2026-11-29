require('reflect-metadata');
const { createHash, randomUUID } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('Drive HTTP connects verified owners, unpublishes revoked batches and blocks late callbacks after disconnect', {
  skip: !process.env.TEST_DATABASE_URL || !process.env.REDIS_URL,
  timeout: 15_000,
}, async t => {
  const { Test } = require('@nestjs/testing');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { AuthService } = require('../dist/auth/auth.service');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const { PrismaService } = require('../dist/database/prisma.service');
  const { DriveModule } = require('../dist/drive/drive.module');
  const { configureHttp } = require('../dist/http');
  const database = new PrismaClient({ adapter: new PrismaPg({
    connectionString: process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL,
  }) });
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }) });
  const marker = randomUUID();
  const sessions = new Map();
  const users = [];
  const zoneId = randomUUID();
  const sessionId = randomUUID();
  t.after(async () => {
    try {
      await owner.batch.deleteMany({ where: { sessionId } });
      await owner.sessionParticipation.deleteMany({ where: { sessionId } });
      await owner.photoSession.deleteMany({ where: { id: sessionId } });
      await owner.location.deleteMany({ where: { id: zoneId } });
      await owner.user.deleteMany({ where: { id: { in: users } } });
    } finally {
      await Promise.all([database.$disconnect(), owner.$disconnect()]);
    }
  });
  async function actor(name, status) {
    const user = await owner.user.create({
      data: {
        email: `drive-${name}-${marker}@example.test`, displayName: name, passwordHash: 'test',
        role: status ? 'PHOTOGRAPHER' : 'RIDER', ...(status && { photographer: { create: { status } } }),
      },
      include: { photographer: true },
    });
    users.push(user.id);
    sessions.set(name.padEnd(43, '_'), user);
    return user.id;
  }
  const alice = await actor('alice', 'VERIFIED');
  const bob = await actor('bob', 'VERIFIED');
  await actor('pending', 'PENDING');
  await actor('rider');
  await owner.location.create({ data: { id: zoneId, kind: 'ZONE', slug: marker, name: 'Drive test zone' } });
  await owner.photoSession.create({ data: {
    id: sessionId, zoneId, date: new Date('2026-11-28'), slot: 'MORNING', category: 'SUNMORI',
  } });
  async function makePublishedBatch(photographerId, driveGeneration) {
    await owner.sessionParticipation.upsert({
      where: { sessionId_photographerId: { sessionId, photographerId } },
      create: { sessionId, photographerId },
      update: {},
    });
    return owner.batch.create({ data: {
      photographerId, sessionId, driveGeneration, folderId: randomUUID(), folderName: 'Private folder', priceIdr: 10000,
      license: 'PERSONAL_USE', runId: randomUUID(), published: true,
    } });
  }
  const config = {
    GOOGLE_DRIVE_CLIENT_ID: 'test-client',
    GOOGLE_DRIVE_CLIENT_SECRET: 'test-client-secret',
    GOOGLE_DRIVE_REDIRECT_URI: 'https://rides.example/v1/photographer/drive/callback',
    DRIVE_TOKEN_KEY: '19'.repeat(32),
  };
  const previous = new Map(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  t.after(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const module = await Test.createTestingModule({ imports: [DriveModule] })
    .overrideProvider(PrismaService).useValue(database)
    .overrideProvider(AuthService).useValue({ async sessionUser(token) { return sessions.get(token); } }).compile();
  const app = module.createNestApplication({ logger: false });
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const api = new URL(await app.getUrl()).origin;
  const origin = new URL(process.env.AUTH_ORIGIN || api).origin;
  const request = (path = '', name = 'alice', method = 'GET', from = origin) => fetch(
    `${api}/v1/photographer/drive${path}`, {
      method,
      redirect: 'manual',
      headers: { Origin: from, ...(name && { Cookie: `ridephoto_session=${name.padEnd(43, '_')}` }) },
    });

  let exchanges = 0;
  let challenge;
  let received;
  let delayed;
  let refreshStarted;
  let delayedRefresh;
  let rejectRefresh = false;
  const originalFetch = fetch;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url instanceof URL && url.origin === 'https://www.googleapis.com') {
      assert.equal(url.pathname, '/drive/v3/files');
      assert.equal(options.headers.Authorization, 'Bearer access-fixture');
      return rejectRefresh
        ? Response.json({ error: { message: 'unauthorized' } }, { status: 401 })
        : Response.json({ files: [{ id: 'folder_A', name: 'Photo folder', privateDetail: 'not public' }] });
    }
    if (url !== 'https://oauth2.googleapis.com/token') return originalFetch(url, options);
    assert.equal(options.redirect, 'error');
    assert.equal(options.body.get('client_secret'), config.GOOGLE_DRIVE_CLIENT_SECRET);
    if (options.body.get('grant_type') === 'refresh_token') {
      if (delayedRefresh) {
        refreshStarted();
        await delayedRefresh.promise;
      }
      if (!rejectRefresh) return Response.json({ access_token: 'access-fixture', token_type: 'Bearer', expires_in: 3600 });
      return Response.json({ error: 'invalid_grant', error_description: 'provider-secret-not-for-clients' }, { status: 400 });
    }
    exchanges++;
    assert.equal(options.body.get('redirect_uri'), config.GOOGLE_DRIVE_REDIRECT_URI);
    assert.equal(createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), challenge);
    if (delayed) {
      received();
      await delayed.promise;
    }
    return Response.json({ refresh_token: 'private-refresh-token' });
  });

  assert.equal((await request('', null)).status, 401);
  assert.equal((await request('', 'rider')).status, 403);
  assert.equal((await request('', 'pending')).status, 403);
  assert.equal((await request('/connect', 'alice', 'POST', 'https://cross-site.example')).status, 403);
  assert.deepEqual(await (await request()).json(), { configured: true, status: 'DISCONNECTED' });

  async function startCallback() {
    const response = await request('/connect', 'alice', 'POST');
    assert.equal(response.status, 200);
    const authorize = new URL((await response.json()).url);
    assert.equal(authorize.origin, 'https://accounts.google.com');
    assert.equal(authorize.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.readonly');
    assert.equal(authorize.searchParams.get('access_type'), 'offline');
    assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
    challenge = authorize.searchParams.get('code_challenge');
    return `/callback?code=test-code&state=${authorize.searchParams.get('state')}&redirect=https://attacker.invalid`;
  }

  const callback = await startCallback();
  assert.equal((await request(callback, 'bob')).headers.get('location'), '/dashboard?drive=error');
  assert.equal(exchanges, 0);
  const linked = await request(callback);
  assert.equal(linked.headers.get('location'), '/dashboard?drive=connected');
  assert.equal(linked.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(linked.headers.get('cache-control'), 'private, no-store');
  assert.equal((await request(callback)).headers.get('location'), '/dashboard?drive=error');
  assert.equal(exchanges, 1);
  assert.deepEqual(await (await request()).json(), { configured: true, status: 'CONNECTED' });
  assert.deepEqual(await (await request('/folders?q=Photo')).json(), { items: [{ id: 'folder_A', name: 'Photo folder' }] });
  const connection = await owner.driveConnection.findUniqueOrThrow({ where: { photographerId: alice } });
  assert.equal(connection.tokenCiphertext.includes('private-refresh-token'), false);
  const aliceBatch = await makePublishedBatch(alice, connection.generation);
  const bobBatch = await makePublishedBatch(bob, 'another-owner');

  rejectRefresh = true;
  const denied = await request('/folders');
  assert.equal(denied.status, 409);
  assert.equal((await denied.json()).code, 'DRIVE_RECONNECT_REQUIRED');
  assert.deepEqual(await (await request()).json(), { configured: true, status: 'RECONNECT_REQUIRED' });
  assert.equal((await owner.batch.findUniqueOrThrow({ where: { id: aliceBatch.id } })).published, false);
  assert.equal((await owner.batch.findUniqueOrThrow({ where: { id: bobBatch.id } })).published, true);

  assert.equal((await request(await startCallback())).headers.get('location'), '/dashboard?drive=connected');
  const reconnected = await owner.driveConnection.findUniqueOrThrow({ where: { photographerId: alice } });
  assert.notEqual(reconnected.generation, connection.generation);
  const staleBatch = await makePublishedBatch(alice, reconnected.generation);

  delayedRefresh = Promise.withResolvers();
  const refreshing = new Promise(resolve => { refreshStarted = resolve; });
  const staleFolders = request('/folders');
  await refreshing;
  assert.equal((await request(await startCallback())).headers.get('location'), '/dashboard?drive=connected');
  const newest = await owner.driveConnection.findUniqueOrThrow({ where: { photographerId: alice } });
  assert.notEqual(newest.generation, reconnected.generation);
  const currentBatch = await makePublishedBatch(alice, newest.generation);
  delayedRefresh.resolve();
  assert.equal((await staleFolders).status, 409);
  assert.deepEqual(await (await request()).json(), { configured: true, status: 'CONNECTED' });
  assert.equal((await owner.batch.findUniqueOrThrow({ where: { id: staleBatch.id } })).published, false);
  assert.equal((await owner.batch.findUniqueOrThrow({ where: { id: currentBatch.id } })).published, true);

  const racingCallback = await startCallback();
  delayed = Promise.withResolvers();
  const incoming = new Promise(resolve => { received = resolve; });
  const late = request(racingCallback);
  await incoming;
  const disconnected = await request('', 'alice', 'DELETE');
  assert.equal(disconnected.status, 204);
  delayed.resolve();
  assert.equal((await late).headers.get('location'), '/dashboard?drive=error');
  assert.equal(await owner.driveConnection.findUnique({ where: { photographerId: alice } }), null);
  assert.equal((await owner.batch.findUniqueOrThrow({ where: { id: currentBatch.id } })).published, false);
  assert.deepEqual(await (await request()).json(), { configured: true, status: 'DISCONNECTED' });
});
