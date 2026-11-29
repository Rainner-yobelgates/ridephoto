require('reflect-metadata');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');

const databaseUrl = process.env.TEST_DATABASE_URL;
const firstVector = [1, ...Array(511).fill(0)];
const secondVector = [0, 1, ...Array(510).fill(0)];

test('embedding worker claims a published photo only once and persists a pgvector', { skip: !databaseUrl }, async t => {
  const { EmbeddingWorker } = require('../dist/inference/embedding-worker');
  const { workerDb, batch, photo, embeddings } = await fixture(t);
  const input = Buffer.from('transient-original');
  const downloadCalls = [];
  const drive = { downloadRevision: async (...args) => { downloadCalls.push(args); return input; } };
  const inference = { model: () => 'motor-v1', embedding: async bytes => {
    assert.equal(bytes, input);
    return firstVector;
  } };
  const worker = new EmbeddingWorker(workerDb, drive, inference);
  await Promise.all([worker.indexPhoto(photo.id), worker.indexPhoto(photo.id)]);
  await worker.indexPhoto(photo.id);
  await workerDb.batch.update({ where: { id: batch.id }, data: { embeddingPending: true } });
  worker.nextRecovery = Date.now() + 300_000;
  await worker.scan('motor-v1');
  assert.equal((await workerDb.batch.findUnique({ where: { id: batch.id } })).embeddingPending, false);
  assert.deepEqual(downloadCalls, [[batch.photographerId, batch.driveGeneration, { id: photo.sourceId, version: photo.version, mimeType: 'image/jpeg' }]]);
  assert.deepEqual(await embeddings(), [{ status: 'READY', model: 'motor-v1', sourceVersion: 'v1', distance: 0 }]);

  inference.model = () => 'motor-v2';
  await worker.indexPhoto(photo.id);
  assert.equal(downloadCalls.length, 2);
  assert.deepEqual(await embeddings(), [{ status: 'READY', model: 'motor-v2', sourceVersion: 'v1', distance: 0 }]);

  await workerDb.photo.update({ where: { id: photo.id }, data: { previewKey: 'rebuilt.webp' } });
  let inferenceCalls = 0;
  inference.embedding = async () => { inferenceCalls++; return firstVector; };
  drive.downloadRevision = async () => { throw new Error('Revision changed'); };
  await worker.indexPhoto(photo.id);
  assert.equal(inferenceCalls, 0);
  assert.deepEqual(await embeddings(), [{ status: 'FAILED', model: 'motor-v2', sourceVersion: 'v1', distance: null }]);
});

test('embedding retries respect cooldown and an expired attempt cannot overwrite recovery', { skip: !databaseUrl }, async t => {
  const { EmbeddingWorker } = require('../dist/inference/embedding-worker');
  const { db, workerDb, photo, embeddings } = await fixture(t);
  await db.photo.update({ where: { id: photo.id }, data: { version: 'v2' } });
  const expire = () => db.$executeRaw`UPDATE "PhotoEmbedding" SET "retryAfter" = now() - INTERVAL '1 second' WHERE "photoId" = ${photo.id}`;
  let calls = 0;
  let release;
  let started;
  const blocked = new Promise(resolve => { release = resolve; });
  const begin = new Promise(resolve => { started = resolve; });
  const inference = { model: () => 'motor-v1', embedding: async () => {
    calls++;
    if (calls === 1) throw new Error('Transient outage');
    if (calls === 2) {
      started();
      await blocked;
      return secondVector;
    }
    return firstVector;
  } };
  const worker = new EmbeddingWorker(workerDb, { downloadRevision: async () => Buffer.from('source') }, inference);
  await worker.indexPhoto(photo.id);
  await worker.indexPhoto(photo.id);
  assert.equal(calls, 1);
  assert.deepEqual(await embeddings(), [{ status: 'FAILED', model: 'motor-v1', sourceVersion: 'v2', distance: null }]);

  await expire();
  const stale = worker.indexPhoto(photo.id);
  try {
    await Promise.race([begin, stale]);
    assert.equal(calls, 2);
    await expire();
    await worker.indexPhoto(photo.id);
  } finally {
    release();
    await stale;
  }
  assert.equal(calls, 3);
  assert.deepEqual(await embeddings(), [{ status: 'READY', model: 'motor-v1', sourceVersion: 'v2', distance: 0 }]);
});

test('embedding excludes ineligible sources and fences a revision changed in flight', { skip: !databaseUrl }, async t => {
  const { EmbeddingWorker } = require('../dist/inference/embedding-worker');
  const { db, workerDb, batch, photo, zone, embeddings } = await fixture(t);
  let downloads = 0;
  let beforeReply = async () => {};
  const drive = { downloadRevision: async () => { downloads++; return Buffer.from('source'); } };
  const inference = { model: () => 'motor-v1', embedding: async () => {
    await beforeReply();
    return firstVector;
  } };
  const worker = new EmbeddingWorker(workerDb, drive, inference);

  const unavailable = [
    value => db.batch.update({ where: { id: batch.id }, data: { published: !value } }),
    value => db.photo.update({ where: { id: photo.id }, data: { active: !value } }),
    value => db.photographerProfile.update({ where: { userId: batch.photographerId }, data: { status: value ? 'PENDING' : 'VERIFIED' } }),
    value => db.driveConnection.update({ where: { photographerId: batch.photographerId }, data: { generation: value ? randomUUID() : batch.driveGeneration } }),
    value => db.location.update({ where: { id: zone.id }, data: { status: value ? 'DISABLED' : 'VERIFIED' } }),
  ];
  for (const setUnavailable of unavailable) {
    await setUnavailable(true);
    await worker.indexPhoto(photo.id);
    await setUnavailable(false);
  }
  assert.equal(downloads, 0);

  beforeReply = () => db.photo.update({ where: { id: photo.id }, data: { version: 'v2' } });
  await worker.indexPhoto(photo.id);
  assert.deepEqual(await embeddings(), [{ status: 'PROCESSING', model: 'motor-v1', sourceVersion: 'v1', distance: null }]);
  await worker.indexPhoto(photo.id);
  assert.equal(downloads, 2);
  assert.deepEqual(await embeddings(), [{ status: 'READY', model: 'motor-v1', sourceVersion: 'v2', distance: 0 }]);
});

async function fixture(t) {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  const workerDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_APP_DATABASE_URL || databaseUrl }) });
  t.after(() => workerDb.$disconnect());
  const user = await db.user.create({ data: {
    email: `${randomUUID()}@example.test`, displayName: 'Owner', passwordHash: 'test', role: 'PHOTOGRAPHER',
    photographer: { create: { status: 'VERIFIED' } },
  } });
  const locations = [];
  for (const kind of ['PROVINCE', 'REGION', 'AREA', 'ZONE']) {
    locations.push(await db.location.create({ data: {
      slug: randomUUID(), name: kind, kind, status: 'VERIFIED', parentId: locations.at(-1)?.id,
    } }));
  }
  const zone = locations.at(-1);
  const session = await db.photoSession.create({ data: {
    date: new Date('2099-04-01'), slot: 'MORNING', category: 'SUNMORI', zoneId: zone.id,
    participations: { create: { photographerId: user.id } },
  } });
  const generation = randomUUID();
  await db.driveConnection.create({ data: { photographerId: user.id, generation, tokenCiphertext: 'test' } });
  const batch = await db.batch.create({ data: {
    photographerId: user.id, sessionId: session.id, folderId: 'Drive_folder', folderName: 'Photos',
    driveGeneration: generation, priceIdr: 10000, license: 'Personal use', runId: randomUUID(),
    indexStatus: 'READY', indexedCount: 1, published: true,
  } });
  const photo = await db.photo.create({ data: {
    batchId: batch.id, sourceId: 'Drive_file', version: 'v1', name: 'Photo.jpg', mimeType: 'image/jpeg',
    previewKey: 'preview.webp', width: 50, height: 70, seenRunId: batch.runId,
  } });
  const embeddings = () => db.$queryRaw`
    SELECT "status"::text AS status, model, "sourceVersion", vector <=> ${JSON.stringify(firstVector)}::vector AS distance
    FROM "PhotoEmbedding" WHERE "photoId" = ${photo.id}
  `;
  t.after(async () => {
    try {
      await db.photo.delete({ where: { id: photo.id } });
      await db.batch.delete({ where: { id: batch.id } });
      await db.sessionParticipation.deleteMany({ where: { sessionId: session.id } });
      await db.photoSession.delete({ where: { id: session.id } });
      for (const { id } of locations.reverse()) await db.location.delete({ where: { id } });
      await db.user.delete({ where: { id: user.id } });
    } finally {
      await db.$disconnect();
    }
  });
  return { db, workerDb, batch, photo, zone, embeddings };
}
