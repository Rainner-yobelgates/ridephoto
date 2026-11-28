require('reflect-metadata');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { test } = require('node:test');

test('download tokens bind the buyer and each path ID and expire after five minutes', () => {
  const { signDownload, verifyDownload } = require('../dist/delivery/download-token');
  const key = Buffer.alloc(32, 91);
  const identity = { buyerId: 'buyer', orderId: 'order', itemId: 'item' };
  const now = Date.parse('2030-01-01T00:00:00.000Z');
  const { token, expiresAt } = signDownload(identity, key, now);
  assert.equal(expiresAt, '2030-01-01T00:05:00.000Z');
  assert.equal(verifyDownload(identity, key, token, now + 299_000), true);
  assert.equal(verifyDownload(identity, key, token, now + 300_000), false);
  for (const field of Object.keys(identity)) {
    assert.equal(verifyDownload({ ...identity, [field]: 'substitute' }, key, token, now), false);
  }
  assert.equal(verifyDownload(identity, Buffer.alloc(32, 92), token, now), false);
  assert.equal(verifyDownload(identity, key, token + 'a', now), false);
  assert.equal(verifyDownload(identity, key, [token], now), false);
});

test('Drive original delivery rejects a changed revision and verifies the streamed byte length and checksum', async t => {
  const { GoogleDriveClient } = require('../dist/drive/drive-client');
  const client = new GoogleDriveClient();
  const source = { id: 'Drive_file', version: '42', mimeType: 'image/jpeg' };
  const original = Buffer.from('original test bytes');
  const checksum = createHash('sha256').update(original).digest('hex');
  let before;
  let after;
  let media;
  let calls;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.pathname, '/drive/v3/files/Drive_file');
    assert.equal(options.headers.Authorization, 'Bearer access-fixture');
    if (url.searchParams.get('alt') === 'media') {
      calls.push('media');
      return new Response(media);
    }
    assert.match(url.searchParams.get('fields'), /capabilities\(canDownload\)/);
    const first = calls.length === 0;
    calls.push('metadata');
    return Response.json({
      id: source.id, mimeType: source.mimeType, size: String(original.length), sha256Checksum: checksum,
      trashed: false, capabilities: { canDownload: true }, ...(first ? before : after),
    });
  });
  for (const [caseBefore, caseAfter, caseMedia, expectedCalls] of [
    [{ version: '43' }, {}, original, ['metadata']],
    [{ version: '42', capabilities: { canDownload: false } }, {}, original, ['metadata']],
    [{ version: '42' }, { version: '43' }, original, ['metadata', 'media', 'metadata']],
    [{ version: '42' }, { version: '42' }, Buffer.from('short'), ['metadata', 'media', 'metadata']],
    [{ version: '42' }, { version: '42' }, Buffer.alloc(original.length), ['metadata', 'media', 'metadata']],
  ]) {
    [before, after, media, calls] = [caseBefore, caseAfter, caseMedia, []];
    await assert.rejects(client.downloadRevision('access-fixture', source), { code: 'DRIVE_NOT_FOUND' });
    assert.deepEqual(calls, expectedCalls);
  }
  [before, after, media, calls] = [{ version: '42' }, { version: '42' }, original, []];
  assert.deepEqual(await client.downloadRevision('access-fixture', source), original);
  assert.deepEqual(calls, ['metadata', 'media', 'metadata']);
});
