require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtemp, readdir, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');

test('batch creation requires rights confirmation and an integer Rupiah price', async () => {
  const { IngestService } = require('../dist/ingest/ingest.service');
  const service = new IngestService({}, {}, {}, {});
  const input = { sessionId: randomUUID(), folderId: 'Drive_folder', priceIdr: 10000, license: 'Personal use', rightsConfirmed: true };
  for (const invalid of [{ rightsConfirmed: false }, { rightsConfirmed: 'true' }, { priceIdr: 1.5 }, { priceIdr: 0 }, { folderId: '../folder' }]) {
    await assert.rejects(service.create('photographer', { ...input, ...invalid }), { status: 400 });
  }
});

test('preview access scopes the batch and photo to the signed-in photographer', async () => {
  const { IngestService } = require('../dist/ingest/ingest.service');
  const batchId = randomUUID();
  const photoId = randomUUID();
  const db = { photo: { findFirst: async ({ where }) =>
    where.id === photoId && where.batchId === batchId && where.active && where.batch.photographerId === 'owner' && where.batch.indexStatus === 'READY'
      ? { previewKey: 'private-preview' } : null,
  } };
  const service = new IngestService(db, {}, { open: async key => Buffer.from(key) }, {});
  await assert.rejects(service.preview('another-photographer', batchId, photoId), { status: 404 });
  await assert.rejects(service.preview('owner', randomUUID(), photoId), { status: 404 });
  assert.equal((await service.preview('owner', batchId, photoId)).toString(), 'private-preview');
});

test('preview storage failures return a sanitized service error', async () => {
  const { IngestService } = require('../dist/ingest/ingest.service');
  const db = { photo: { findFirst: async () => ({ previewKey: 'private-preview' }) } };
  const previews = { open: async () => { throw new Error('private storage location'); } };
  const service = new IngestService(db, {}, previews, {});
  await assert.rejects(service.preview('owner', randomUUID(), randomUUID()), { status: 503, message: 'Preview is temporarily unavailable' });
});

const databaseUrl = process.env.TEST_DATABASE_URL;

test('indexing retries page scans without re-rendering unchanged revisions and deactivates removed files', { skip: !databaseUrl }, async t => {
  const { BatchProcessor } = require('../dist/ingest/batch.processor');
  const { DriveAccessError } = require('../dist/drive/drive.service');
  const { batch, db } = await fixture(t);
  const revision = (id, version = 'v1', mimeType = 'image/jpeg') => ({ id, version, name: `${id}.jpg`, mimeType, size: 3 });
  const capturedLocal = new Date('2026-11-28T16:30:00Z');
  let firstPage = [revision('removed'), { ...revision('updated'), capturedLocal }, revision('same')];
  let failSecondPage = true;
  const downloadCalls = [];
  const drive = {
    folder: async () => ({ id: batch.folderId, name: 'Photos' }),
    files: async (_actor, _folder, pageToken) => {
      if (pageToken && failSecondPage) throw new DriveAccessError('DRIVE_TEMPORARY');
      return pageToken ? { items: [revision('skip', 'v1', 'text/plain')] } : { items: firstPage, nextPageToken: 'next' };
    },
    downloadRevision: async (_actor, generation, { id, version }) => {
      assert.equal(generation, batch.driveGeneration);
      assert.ok(version);
      downloadCalls.push(id);
      if (id === 'changed-in-drive') throw new DriveAccessError('DRIVE_NOT_FOUND');
      return Buffer.from('jpg');
    },
  };
  const processor = new BatchProcessor(db, drive, { create: async (_input, key) => ({ key: key + '.webp', width: 100, height: 70 }) });
  const job = { name: 'index-batch', data: { batchId: batch.id, runId: batch.runId }, opts: { attempts: 3 }, attemptsMade: 0 };
  await assert.rejects(processor.process(job), /DRIVE_TEMPORARY/);
  const partial = await db.batch.findUniqueOrThrow({ where: { id: batch.id } });
  assert.equal(partial.indexedCount, 3);
  const oldPhoto = await db.photo.findUniqueOrThrow({ where: { batchId_sourceId: { batchId: batch.id, sourceId: 'updated' } } });

  failSecondPage = false;
  assert.deepEqual(oldPhoto.capturedLocal, capturedLocal);
  firstPage = [revision('updated', 'v2'), { ...revision('same'), capturedLocal }, revision('changed-in-drive')];
  await processor.process({ ...job, attemptsMade: 1 });
  await processor.process(job);
  const finished = await db.batch.findUniqueOrThrow({ where: { id: batch.id }, include: { photos: { orderBy: { sourceId: 'asc' } } } });
  assert.equal(finished.indexStatus, 'READY');
  assert.equal(finished.published, false);
  assert.equal(finished.indexedCount, 2);
  assert.equal(finished.skippedCount, 2);
  assert.deepEqual(finished.photos.map(photo => [photo.sourceId, photo.version, photo.active]), [
    ['removed', 'v1', false], ['same', 'v1', true], ['updated', 'v2', true],
  ]);
  assert.deepEqual(finished.photos[1].capturedLocal, capturedLocal);
  assert.equal(finished.photos[2].capturedLocal, null);
  assert.equal(finished.photos[2].id, oldPhoto.id);
  assert.notEqual(finished.photos[2].previewKey, oldPhoto.previewKey);
  assert.deepEqual(downloadCalls, ['removed', 'updated', 'same', 'updated', 'changed-in-drive']);
});

test('only a verified owner can publish a ready batch from its current Drive connection', { skip: !databaseUrl }, async t => {
  const { IngestService } = require('../dist/ingest/ingest.service');
  const { batch, db } = await fixture(t);
  const actor = batch.photographerId;
  const folder = async () => ({ id: batch.folderId, name: batch.folderName });
  const currentConnection = async photographerId => db.driveConnection.findUnique({
    where: { photographerId, status: 'CONNECTED' }, select: { generation: true },
  });
  const queued = [];
  const service = new IngestService(db, { currentConnection, folder }, {}, { ensure: async job => queued.push(job) });
  await assert.rejects(service.setPublication(randomUUID(), batch.id, { published: true }), { status: 404 });
  await assert.rejects(service.setPublication(actor, batch.id, { published: true }), { status: 409 });
  await db.batch.update({ where: { id: batch.id }, data: { indexStatus: 'READY', indexedCount: 1 } });
  await db.photographerProfile.update({ where: { userId: actor }, data: { status: 'PENDING' } });
  await assert.rejects(service.setPublication(actor, batch.id, { published: true }), { status: 403 });
  await db.photographerProfile.update({ where: { userId: actor }, data: { status: 'VERIFIED' } });
  assert.equal((await service.setPublication(actor, batch.id, { published: true })).published, true);

  await db.driveConnection.update({ where: { photographerId: actor }, data: { status: 'RECONNECT_REQUIRED' } });
  const stale = await service.list(actor, { page: '1', limit: '1' });
  assert.equal(stale.total, 1);
  assert.equal(stale.items[0].published, false);
  assert.equal('driveGeneration' in stale.items[0], false);
  await assert.rejects(service.retry(actor, batch.id), { status: 409 });
  assert.equal((await service.setPublication(actor, batch.id, { published: false })).published, false);

  const newGeneration = randomUUID();
  await db.driveConnection.update({ where: { photographerId: actor }, data: { status: 'CONNECTED', generation: newGeneration } });
  await assert.rejects(service.setPublication(actor, batch.id, { published: true }), { status: 409 });
  const retried = await service.retry(actor, batch.id);
  assert.equal(retried.indexStatus, 'QUEUED');
  assert.equal(retried.indexedCount, 0);
  const { driveGeneration, runId } = await db.batch.findUniqueOrThrow({ where: { id: batch.id } });
  assert.equal(driveGeneration, newGeneration);
  assert.notEqual(runId, batch.runId);
  await service.retry(actor, batch.id);
  assert.deepEqual(queued, [{ batchId: batch.id, runId }, { batchId: batch.id, runId }]);
});

test('the worker restores a queued database run and persists a WebP preview', { skip: !databaseUrl || !process.env.REDIS_URL }, async t => {
  const { BatchProcessor } = require('../dist/ingest/batch.processor');
  const { IngestQueue } = require('../dist/ingest/ingest-queue');
  const { IngestWorker } = require('../dist/ingest/ingest-worker');
  const { PreviewService } = require('../dist/preview/preview.service');
  const sharp = require('sharp');
  const { batch, db } = await fixture(t);
  const directory = await mkdtemp(join(tmpdir(), 'ridephoto-ingest-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const input = await sharp({ create: {
    width: 90, height: 80, channels: 3, background: '#c23413',
  } }).jpeg().toBuffer();
  const queue = new IngestQueue();
  const folder = async () => ({ id: batch.folderId, name: batch.folderName });
  const files = async () => ({ items: [{ id: 'file', name: 'Preview.jpg', mimeType: 'image/jpeg', size: input.length, version: '1' }] });
  const drive = { folder, files, downloadRevision: async () => input };
  const previews = new PreviewService({ PREVIEW_DIRECTORY: directory });
  const worker = new IngestWorker(db, new BatchProcessor(db, drive, previews), queue);
  worker.onModuleInit();
  try {
    for (let attempts = 0; attempts < 100; attempts++) {
      const processed = await db.batch.findUniqueOrThrow({ where: { id: batch.id } });
      if (processed.indexStatus === 'READY') {
        assert.equal(processed.indexedCount, 1);
        const photo = await db.photo.findFirstOrThrow({ where: { batchId: batch.id } });
        const chunks = [];
        for await (const chunk of await previews.open(photo.previewKey)) chunks.push(chunk);
        const metadata = await sharp(Buffer.concat(chunks)).metadata();
        assert.equal(metadata.format, 'webp');
        assert.equal(metadata.width, 90);
        assert.equal(metadata.height, 80);
        assert.deepEqual(await readdir(join(directory, batch.id)), [photo.previewKey.split('/')[1]]);
        return;
      }
      if (processed.indexStatus === 'FAILED') assert.fail(`Recovered run failed: ${processed.errorCode}`);
      await delay(100);
    }
    assert.fail('The queued run was never recovered');
  } finally {
    await worker.onModuleDestroy();
    await queue.onModuleDestroy();
  }
});

test('maintenance only removes expired authentication and old unreferenced managed files', { skip: !databaseUrl }, async t => {
  const { writeFile, utimes } = require('node:fs/promises');
  const { MaintenanceWorker } = require('../dist/ingest/maintenance.worker');
  const { PreviewService } = require('../dist/preview/preview.service');
  const { batch, db } = await fixture(t);
  const directory = await mkdtemp(join(tmpdir(), 'ridephoto-maintenance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const missing = join(directory, randomUUID());
  await require('node:fs/promises').mkdir(missing);
  const folder = join(directory, batch.id);
  await require('node:fs/promises').mkdir(folder);
  const stale = new Date(Date.now() - 2 * 86400_000);
  const [keep, orphan, fresh] = ['a', 'b', 'c'].map(prefix => prefix.repeat(64) + '.webp');
  const abandoned = join(missing, 'd'.repeat(64) + '-' + randomUUID() + '.webp');
  await writeFile(abandoned, 'unreferenced');
  await utimes(abandoned, stale, stale);
  for (const file of [keep, orphan, fresh, 'personal.webp']) {
    await writeFile(join(folder, file), 'test preview');
    if (file !== fresh) await utimes(join(folder, file), stale, stale);
  }
  await db.photo.create({ data: {
    batchId: batch.id, sourceId: 'existing', version: '1', name: 'old', mimeType: 'image/jpeg',
    previewKey: batch.id + '/' + keep, width: 80, height: 80, active: false, seenRunId: batch.runId,
  } });
  for (const expiresAt of [stale, new Date(Date.now() + 86400_000)]) {
    await db.authSession.create({ data: { userId: batch.photographerId, tokenHash: randomUUID(), expiresAt } });
  }
  const previews = new PreviewService({ PREVIEW_DIRECTORY: directory });
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const appDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_APP_DATABASE_URL ?? databaseUrl }) });
  t.after(() => appDb.$disconnect());
  const maintenance = () => new MaintenanceWorker(appDb, previews).tick();
  await maintenance();
  assert.deepEqual(await readdir(missing), []);
  assert.equal((await readdir(folder)).length, 4);
  assert.equal(await db.authSession.count({ where: { userId: batch.photographerId } }), 1);
  await db.batch.update({ where: { id: batch.id }, data: { indexStatus: 'READY' } });
  await maintenance();
  assert.deepEqual((await readdir(folder)).sort(), [keep, fresh, 'personal.webp'].sort());
});

async function fixture(t) {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const user = await db.user.create({ data: {
    email: `${randomUUID()}@example.test`, displayName: 'Owner', passwordHash: 'test', role: 'PHOTOGRAPHER',
    photographer: { create: { status: 'VERIFIED' } },
  } });
  const zone = await db.location.create({ data: { slug: randomUUID(), name: 'Zone', kind: 'ZONE', status: 'VERIFIED' } });
  const session = await db.photoSession.create({ data: {
    date: new Date('2099-06-01'), slot: 'MORNING', category: 'SUNMORI', zoneId: zone.id,
    participations: { create: { photographerId: user.id } },
  } });
  const generation = randomUUID();
  await db.driveConnection.create({ data: {
    photographerId: user.id, generation, status: 'CONNECTED', tokenCiphertext: 'test',
  } });
  const batch = await db.batch.create({ data: {
    photographerId: user.id, sessionId: session.id, folderId: 'Drive_folder', folderName: 'Photos',
    driveGeneration: generation, priceIdr: 10000, license: 'Personal use', runId: randomUUID(),
  } });
  t.after(async () => {
    try {
      await db.photo.deleteMany({ where: { batchId: batch.id } });
      await db.batch.delete({ where: { id: batch.id } });
      await db.sessionParticipation.deleteMany({ where: { sessionId: session.id } });
      await db.photoSession.delete({ where: { id: session.id } });
      await db.location.delete({ where: { id: zone.id } });
      await db.user.delete({ where: { id: user.id } });
    } finally {
      await db.$disconnect();
    }
  });
  return { batch, db };
}
