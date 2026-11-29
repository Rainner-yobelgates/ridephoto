const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { probeName, processProbe } = require('../dist/queue/queue');
const { readDatabaseUrl, readRedisConnection, readPort } = require('../dist/config');

test('runtime configuration rejects invalid URLs and ports', () => {
  assert.equal(readPort({}), 3001);
  assert.throws(() => readPort({ PORT: '65536' }), /PORT/);
  assert.throws(() => readPort({ PORT: '0' }), /PORT/);
  assert.throws(() => readDatabaseUrl({ DATABASE_URL: 'http://example.test' }), /DATABASE_URL/);
  assert.throws(() => readDatabaseUrl({ DATABASE_URL: 'postgresql:///ridephoto' }), /DATABASE_URL/);
  assert.throws(() => readRedisConnection({ REDIS_URL: 'redis://localhost/path' }), /REDIS_URL/);
  const redis = readRedisConnection({ REDIS_URL: 'rediss://app:abc%40def@localhost:6380/2' });
  assert.equal(redis.username, 'app');
  assert.equal(redis.password, 'abc@def');
  assert.equal(redis.port, 6380);
  assert.equal(redis.db, 2);
  assert.deepEqual(redis.tls, {});
});

test('probe job is safe to retry and rejects unrelated jobs', () => {
  const job = { name: probeName, data: { nonce: randomUUID() } };
  assert.equal(processProbe(job), job.data.nonce);
  assert.equal(processProbe(job), job.data.nonce);
  assert.throws(() => processProbe({ ...job, name: 'unknown' }), /Unsupported/);
  assert.throws(() => processProbe({ ...job, data: {} }), /Unsupported/);
});
