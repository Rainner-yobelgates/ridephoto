require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { PrismaPg } = require('@prisma/adapter-pg');
const { Test } = require('@nestjs/testing');
const sharp = require('sharp');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/database/prisma.service');
const { PrismaClient } = require('../dist/generated/prisma/client');
const { configureHttp } = require('../dist/http');
const { PreviewService } = require('../dist/preview/preview.service');

const { exifWallClock } = require('../dist/drive/drive-client');

test('capture time preserves the camera clock and rejects rollover, absent or ambiguous metadata', () => {
  assert.equal(exifWallClock('2024:02:29 23:59:59').toISOString(), '2024-02-29T23:59:59.000Z');
  for (const value of [null, undefined, '', '2026:02:29 10:00:00', '2026:01:01 24:00:00', '2026-01-01T10:00:00Z']) {
    assert.equal(exifWallClock(value), undefined);
  }
});

const enabled = !!process.env.TEST_DATABASE_URL;
const date = '2026-11-28';

test('public gallery scopes published inventory and rechecks visibility before serving its WebP', { skip: !enabled }, async t => {
  const { api, db, makePhoto, makeSession, locations, input } = await fixture(t);
  const shown = await makePhoto('First photographer');
  const second = await makePhoto('Second photographer', { sessionId: await makeSession({ slot: 'AFTERNOON' }) });
  const inactive = await makePhoto('Inactive', { active: false });
  const privateBatch = await makePhoto('Private', { published: false });
  const pending = await makePhoto('Pending', { status: 'PENDING' });
  const stale = await makePhoto('Stale', { driveGeneration: randomUUID() });
  const disconnected = await makePhoto('Disconnected', { connectionStatus: 'RECONNECT_REQUIRED' });
  const processing = await makePhoto('Processing', { indexStatus: 'PROCESSING' });
  const otherDate = await makePhoto('Other date', { sessionId: await makeSession({ date: '2026-11-29' }) });
  const invalidSpot = await makePhoto('Invalid spot', { spotId: locations.CANDIDATE });
  const gallery = query => fetch(`${api}/v1/gallery?zoneId=${locations.ZONE}&date=${date}${query ?? ''}`);
  const preview = id => fetch(`${api}/v1/gallery/${id}/preview`);

  const album = id => fetch(`${api}/v1/gallery/albums/${id}`);
  assert.deepEqual(await (await album(shown.batchId)).json(), {
    zoneId: locations.ZONE, date, sessionId: shown.sessionId, albumId: shown.batchId,
  });
  assert.equal((await album(privateBatch.batchId)).status, 404);
  await db.photo.update({ where: { id: shown.id }, data: { capturedLocal: new Date(date + 'T16:45:59Z') } });
  const browse = await (await fetch(`${api}/v1/gallery/albums?slot=MORNING`)).json();
  assert.ok(browse.items.some(item => item.id === shown.batchId));
  assert.ok(browse.items.every(item => item.slot === 'MORNING' && item.id !== privateBatch.batchId));
  assert.equal((await fetch(`${api}/v1/gallery/albums?cursor=invalid`)).status, 400);
  const options = await (await fetch(`${api}/v1/gallery/filters?zoneId=${locations.ZONE}&date=${date}`)).json();
  assert.deepEqual(options.photographers.map(person => person.name), ['First photographer', 'Second photographer']);
  const ids = async query => (await (await gallery(query)).json()).items.map(photo => photo.id);
  assert.deepEqual(await ids('&passageTime=16:30'), [shown.id]);
  assert.deepEqual(await ids('&passageTime=16:29'), []);
  assert.deepEqual(await ids('&photographerId=' + options.photographers[1].id), [second.id]);
  assert.deepEqual(await ids('&spotId=' + locations.CANDIDATE), []);
  assert.deepEqual(await ids('&albumId=' + privateBatch.batchId), []);
  assert.deepEqual(await ids('&albumId=' + shown.batchId), [shown.id]);
  assert.equal((await gallery('&passageTime=24:30')).status, 400);
  const sharedTime = new Date('2026-01-01T12:00:00.123Z');
  await db.photo.updateMany({ where: { id: { in: [shown.id, second.id] } }, data: { createdAt: sharedTime } });
  const response = await gallery('&limit=1');
  assert.equal(response.status, 200);
  const page = await response.json();
  assert.equal(page.hasNext, true);
  assert.ok(page.nextCursor);
  assert.equal(page.limit, 1);
  assert.equal(page.items.length, 1);
  assert.deepEqual(page.zone, { id: locations.ZONE, name: 'ZONE' });
  assert.equal(page.visualSearchEnabled, false);
  const secondPage = await (await gallery('&limit=1&cursor=' + encodeURIComponent(page.nextCursor))).json();
  assert.deepEqual([page.items[0].id, secondPage.items[0].id].sort(), [shown.id, second.id].sort());
  assert.equal(secondPage.hasNext, false);
  assert.equal(secondPage.nextCursor, null);
  assert.equal((await gallery('&cursor=invalid')).status, 400);
  const selectedSession = await (await gallery(`&sessionId=${shown.sessionId}`)).json();
  assert.deepEqual(selectedSession.items, [{
    id: shown.id, width: 64, height: 48, priceIdr: 30000, license: 'PERSONAL_USE',
    photographerName: 'First photographer', sessionId: shown.sessionId, previewUrl: `/v1/gallery/${shown.id}/preview`,
  }]);
  assert.equal((await fetch(`${api}/v1/gallery?date=${date}`)).status, 400);
  assert.equal((await fetch(`${api}/v1/gallery?zoneId=${locations.ZONE}&date=2026-02-30`)).status, 400);
  assert.equal((await reference(api, locations.ZONE, input)).status, 503);

  const webp = await preview(shown.id);
  assert.equal(webp.status, 200);
  assert.equal(webp.headers.get('cache-control'), 'no-store');
  assert.equal(webp.headers.get('content-type'), 'image/webp');
  const metadata = await sharp(Buffer.from(await webp.arrayBuffer())).metadata();
  assert.equal(metadata.format, 'webp');
  for (const photo of [inactive, privateBatch, pending, stale, disconnected, processing, invalidSpot]) {
    assert.equal((await preview(photo.id)).status, 404);
  }
  assert.equal((await preview(otherDate.id)).status, 200);
  await db.batch.update({ where: { id: shown.batchId }, data: { published: false } });
  assert.equal((await preview(shown.id)).status, 404);
  assert.equal((await album(shown.batchId)).status, 404);
  assert.deepEqual((await (await gallery()).json()).items.map(item => item.id), [second.id]);
  await db.location.update({ where: { id: locations.REGION }, data: { status: 'DISABLED' } });
  assert.equal((await preview(second.id)).status, 404);
  const hidden = await (await gallery()).json();
  assert.deepEqual(hidden.items, []);
  assert.equal(hidden.zone, null);
});

test('visual search ranks eligible current-model vectors and bounds anonymous uploads', {
  skip: !enabled || !process.env.REDIS_URL,
}, async t => {
  const asVector = (first, second = 0) => [first, second, ...Array(510).fill(0)];
  const model = 'fixture-model';
  let providerError;
  let minimum;
  const { api, db, input, locations, makePhoto, makeSession } = await fixture(t, {
    model: () => model,
    minimumSimilarity: () => minimum,
    embedding: async () => {
      if (providerError) throw providerError;
      return asVector(1);
    },
  });
  const best = await makePhoto('Exact', { spotId: locations.SPOT });
  const lower = await makePhoto('Similar');
  const stale = await makePhoto('Stale photo version');
  const wrongModel = await makePhoto('Wrong model');
  const failed = await makePhoto('Failed embedding');
  const hidden = await makePhoto('Private', { published: false });
  const otherDate = await makePhoto('Other date', { sessionId: await makeSession({ date: '2026-11-29' }) });
  const otherZone = await makePhoto('Other zone', { sessionId: await makeSession({ zoneId: locations.OTHER }) });
  const invalidSpot = await makePhoto('Wrong spot', { spotId: locations.CANDIDATE });
  const insert = (photo, vector, version = 'v1', versionedModel = model, status = 'READY') => db.$executeRaw`
    INSERT INTO "PhotoEmbedding" ("photoId", "sourceVersion", "sourcePreviewKey", "model", "vector", "status", "updatedAt")
    VALUES (${photo.id}, ${version}, (SELECT "previewKey" FROM "Photo" WHERE id = ${photo.id}), ${versionedModel}, CAST(${vector && JSON.stringify(vector)} AS vector), CAST(${status} AS "EmbeddingStatus"), now())
  `;
  await insert(best, asVector(1));
  await insert(lower, asVector(1, 1));
  await insert(stale, asVector(1), 'old-v1');
  await insert(wrongModel, asVector(1), 'v1', 'old-model');
  await insert(failed, null, 'v1', model, 'FAILED');
  for (const photo of [hidden, otherDate, otherZone, invalidSpot]) await insert(photo, asVector(1));
  const address = `2001:db8:${randomUUID().slice(0, 4)}:${randomUUID().slice(0, 4)}::1`;
  async function search(zoneId = locations.ZONE, image = input, filters = {}) {
    return reference(api, zoneId, image, { address, ...filters });
  }
  const ranked = await search();
  assert.equal(ranked.status, 200);
  assert.equal(ranked.headers.get('cache-control'), 'no-store');
  const { items, total } = await ranked.json();
  assert.equal(total, 2);
  assert.deepEqual(items.map(item => item.id), [best.id, lower.id]);
  assert.equal(items[0].score, 1);
  assert.ok(Math.abs(items[1].score - Math.SQRT1_2) < 1e-6);
  assert.deepEqual(Object.keys(items[0]).sort(), [
    'id', 'width', 'height', 'priceIdr', 'license', 'photographerName', 'previewUrl', 'sessionId', 'score',
  ].sort());
  const manual = await fetch(`${api}/v1/gallery?zoneId=${locations.ZONE}&date=${date}`);
  assert.equal((await manual.json()).visualSearchEnabled, true);
  for (const photo of [stale, wrongModel, failed]) {
    const page = await (await fetch(`${api}/v1/gallery?zoneId=${locations.ZONE}&date=${date}&albumId=${photo.batchId}`)).json();
    assert.equal(page.items.length, 1);
    assert.equal(page.visualSearchEnabled, false);
  }
  const crossScope = await search(locations.OTHER, input, { sessionId: best.sessionId, spotId: locations.SPOT, albumId: best.batchId });
  const scoped = await search(locations.ZONE, input, { address: address.replace(/::1$/, '::3'), spotId: locations.SPOT, albumId: best.batchId });
  assert.deepEqual((await scoped.json()).items.map(photo => photo.id), [best.id]);
  assert.deepEqual(await crossScope.json(), { items: [], total: 0 });

  const huge = await search(locations.ZONE, Buffer.alloc(8 * 1024 * 1024 + 1));
  assert.equal(huge.status, 413);
  assert.equal((await search(locations.ZONE, Buffer.alloc(8 * 1024 * 1024))).status, 200);
  const { InferenceInputError } = require('../dist/inference/inference.service');
  providerError = new InferenceInputError();
  assert.equal((await search()).status, 400);
  providerError = new Error('provider credential or response detail');
  const failure = await search();
  assert.equal(failure.status, 503);
  assert.doesNotMatch(JSON.stringify(await failure.json()), /provider credential/);
  providerError = undefined;
  const extras = Array.from({ length: 25 }, (_, index) => ({
    batchId: lower.batchId, sourceId: `extra-${index}`, version: 'v1', name: 'Private', seenRunId: lower.seenRunId,
    mimeType: 'image/jpeg', previewKey: lower.previewKey, width: 64, height: 48,
  }));
  const more = await db.photo.createManyAndReturn({ data: extras, select: { id: true } });
  for (const photo of more) await insert(photo, asVector(0, 1));
  const capped = await search();
  assert.equal(capped.status, 200);
  const results = await capped.json();
  assert.equal(results.total, 24);
  assert.equal(results.items.length, 24);
  assert.deepEqual(results.items.slice(0, 2).map(item => item.id), [best.id, lower.id]);
  minimum = 0.9;
  assert.deepEqual((await (await search()).json()).items.map(photo => photo.id), [best.id]);
  await db.photoEmbedding.update({ where: { photoId: best.id }, data: { status: 'FAILED' } });
  const weakOnly = await search();
  assert.deepEqual(await weakOnly.json(), { items: [], total: 0 });
  assert.equal((await search()).status, 200);
  assert.equal((await search()).status, 429);
  assert.equal((await search(locations.ZONE, input, { address: address.replace(/::1$/, '::2') })).status, 200);
});

async function fixture(t, inference) {
  const openDb = connectionString => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  const db = openDb(process.env.TEST_DATABASE_URL);
  const appDb = openDb(process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL);
  const folder = await mkdtemp(join(tmpdir(), 'ridephoto-gallery-'));
  const marker = randomUUID();
  const users = [];
  const locations = {};
  const sessions = [];
  let app;
  t.after(async () => {
    await app?.close();
    try {
      await db.photo.deleteMany({ where: { batch: { sessionId: { in: sessions } } } });
      await db.batch.deleteMany({ where: { sessionId: { in: sessions } } });
      await db.sessionParticipation.deleteMany({ where: { sessionId: { in: sessions } } });
      await db.photoSession.deleteMany({ where: { id: { in: sessions } } });
      await db.user.deleteMany({ where: { id: { in: users } } });
      for (const id of Object.values(locations).reverse()) await db.location.delete({ where: { id } });
    } finally {
      await Promise.all([db.$disconnect(), appDb.$disconnect(), rm(folder, { recursive: true, force: true })]);
    }
  });
  async function makeLocation(key, kind, parentId, status = 'VERIFIED') {
    const location = await db.location.create({ data: { kind, name: key, slug: marker + key, parentId, status } });
    locations[key] = location.id;
  }
  await makeLocation('PROVINCE', 'PROVINCE');
  await makeLocation('REGION', 'REGION', locations.PROVINCE);
  await makeLocation('AREA', 'AREA', locations.REGION);
  await makeLocation('ZONE', 'ZONE', locations.AREA);
  await makeLocation('OTHER', 'ZONE', locations.AREA);
  await makeLocation('SPOT', 'SPOT', locations.ZONE);
  await makeLocation('CANDIDATE', 'SPOT', locations.ZONE, 'CANDIDATE');
  async function makeSession({ zoneId = locations.ZONE, date: day = date, slot = 'MORNING' } = {}) {
    const session = await db.photoSession.create({ data: { zoneId, date: new Date(day), slot, category: 'SUNMORI' } });
    sessions.push(session.id);
    return session.id;
  }
  const sessionId = await makeSession();
  const previews = new PreviewService({ PREVIEW_DIRECTORY: folder });
  const input = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#d23413' } }).jpeg().toBuffer();
  const preview = await previews.create(input, 'public/opaque');
  async function makePhoto(name, overrides = {}) {
    const { id: photographerId } = await db.user.create({ data: {
      email: `${randomUUID()}@example.test`, displayName: name, passwordHash: 'test', role: 'PHOTOGRAPHER',
      photographer: { create: { status: overrides.status ?? 'VERIFIED' } },
    } });
    users.push(photographerId);
    const generation = randomUUID();
    await db.driveConnection.create({ data: {
      photographerId, generation, tokenCiphertext: 'private token', status: overrides.connectionStatus ?? 'CONNECTED',
    } });
    const chosenSession = overrides.sessionId ?? sessionId;
    await db.sessionParticipation.create({ data: { photographerId, sessionId: chosenSession, spotId: overrides.spotId } });
    const batch = await db.batch.create({ data: {
      photographerId, sessionId: chosenSession, driveGeneration: overrides.driveGeneration ?? generation,
      folderId: 'private-drive-folder', folderName: 'private-folder-name', priceIdr: 30000, license: 'PERSONAL_USE',
      runId: randomUUID(), published: overrides.published ?? true, indexStatus: overrides.indexStatus ?? 'READY',
    } });
    const photo = await db.photo.create({ data: {
      batchId: batch.id, sourceId: 'private-drive-photo', version: 'v1', name: 'private-file-name.jpg',
      mimeType: 'image/jpeg', previewKey: preview.key, width: preview.width, height: preview.height,
      active: overrides.active ?? true, seenRunId: batch.runId,
    } });
    return { ...photo, sessionId: chosenSession };
  }
  const testing = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PrismaService).useValue(appDb)
    .overrideProvider(PreviewService).useValue(previews);
  if (inference) {
    const { InferenceService } = require('../dist/inference/inference.service');
    testing.overrideProvider(InferenceService).useValue(inference);
  }
  app = (await testing.compile()).createNestApplication({ logger: false });
  const oldProxy = process.env.AUTH_TRUST_PROXY_IP;
  try {
    process.env.AUTH_TRUST_PROXY_IP = inference ? '127.0.0.1' : '';
    configureHttp(app);
  } finally {
    if (oldProxy === undefined) delete process.env.AUTH_TRUST_PROXY_IP;
    else process.env.AUTH_TRUST_PROXY_IP = oldProxy;
  }
  await app.listen(0, '127.0.0.1');
  return { api: new URL(await app.getUrl()).origin, db, input, locations, makePhoto, makeSession };
}

function reference(api, zoneId, image, { sessionId, address, spotId, albumId } = {}) {
  const form = new FormData();
  form.set('zoneId', zoneId);
  form.set('date', date);
  if (sessionId) form.set('sessionId', sessionId);
  if (spotId) form.set('spotId', spotId);
  if (albumId) form.set('albumId', albumId);
  form.set('image', new Blob([image], { type: 'image/jpeg' }), 'private-query.jpg');
  return fetch(`${api}/v1/gallery/search`, {
    method: 'POST', body: form, headers: address ? { 'x-forwarded-for': address } : undefined,
  });
}
