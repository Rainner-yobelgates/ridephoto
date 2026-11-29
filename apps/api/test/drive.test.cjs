const { test } = require('node:test');
const assert = require('node:assert/strict');

const config = {
  clientId: 'client-id',
  clientSecret: 'client-secret',
  redirectUri: 'https://rides.example/v1/photographer/drive/callback',
  tokenKey: Buffer.alloc(32, 19),
};

test('refresh tokens are encrypted and bound to the photographer and generation', () => {
  const { sealRefreshToken, openRefreshToken } = require('../dist/drive/drive-token');
  const first = sealRefreshToken('fixture-secret', config.tokenKey, 'alice', 'generation-1');
  const second = sealRefreshToken('fixture-secret', config.tokenKey, 'alice', 'generation-1');
  assert.notEqual(first, second);
  assert.equal(first.includes('fixture-secret'), false);
  assert.equal(openRefreshToken(first, config.tokenKey, 'alice', 'generation-1'), 'fixture-secret');
  assert.throws(() => openRefreshToken(first, config.tokenKey, 'bob', 'generation-1'));
  assert.throws(() => openRefreshToken(first, config.tokenKey, 'alice', 'generation-2'));
});

test('Drive grants issued before the project rename retain their authenticated context', () => {
  const { createCipheriv } = require('node:crypto');
  const { openRefreshToken } = require('../dist/drive/drive-token');
  const nonce = Buffer.alloc(12, 7);
  const cipher = createCipheriv('aes-256-gcm', config.tokenKey, nonce);
  cipher.setAAD(Buffer.from(JSON.stringify(['rideshot-drive-v1', 'alice', 'generation-1'])));
  const body = Buffer.concat([cipher.update('fixture-secret'), cipher.final()]);
  const legacy = Buffer.concat([nonce, cipher.getAuthTag(), body]).toString('base64url');

  assert.equal(openRefreshToken(legacy, config.tokenKey, 'alice', 'generation-1'), 'fixture-secret');
  assert.throws(() => openRefreshToken(legacy, config.tokenKey, 'bob', 'generation-1'));
});

test('Drive folder search escapes the filter and returns only identifiers and names', async t => {
  const { GoogleDriveClient } = require('../dist/drive/drive-client');
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(url.pathname, '/drive/v3/files');
    assert.equal(url.searchParams.get('corpora'), 'user');
    assert.equal(url.searchParams.get('q'), String.raw`trashed = false and mimeType = 'application/vnd.google-apps.folder' and name contains 'Joe\'s \\ ride'`);
    assert.equal(url.searchParams.get('pageToken'), 'next+page=/');
    assert.equal(options.headers.Authorization, 'Bearer local-token');
    assert.equal(options.redirect, 'error');
    return Response.json({ files: [{ id: 'folder_A', name: "Joe's ride", webViewLink: 'https://private.invalid' }] });
  });
  assert.deepEqual(await new GoogleDriveClient().folders('local-token', "Joe's \\ ride", 'next+page=/'), {
    items: [{ id: 'folder_A', name: "Joe's ride" }],
  });
});

test('Drive scan lists immediate files with supported types and revision metadata', async t => {
  const { GoogleDriveClient } = require('../dist/drive/drive-client');
  t.mock.method(globalThis, 'fetch', async url => {
    assert.match(url.searchParams.get('q'), /^'folder_A' in parents and trashed = false and \(/);
    return Response.json({
      nextPageToken: 'opaque.next',
      files: [
        { id: 'jpg_01', name: 'first.jpg', mimeType: 'image/jpeg', size: '123', version: '09', imageMediaMetadata: { time: '2026:11:28 16:30:21' } },
        { id: 'gif_01', name: 'unsupported.gif', mimeType: 'image/gif', size: '22', version: '2' },
        { id: 'png_01', name: 'second.png', mimeType: 'image/png', size: '456', version: '10001' },
      ],
    });
  });
  assert.deepEqual(await new GoogleDriveClient().files('local-token', 'folder_A'), {
    nextPageToken: 'opaque.next',
    items: [
      { id: 'jpg_01', name: 'first.jpg', mimeType: 'image/jpeg', size: 123, version: '09', capturedLocal: new Date('2026-11-28T16:30:21Z') },
      { id: 'png_01', name: 'second.png', mimeType: 'image/png', size: 456, version: '10001' },
    ],
  });
});

test('Drive downloads enforce the byte budget even without Content-Length', async t => {
  const { GoogleDriveClient } = require('../dist/drive/drive-client');
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls++;
    assert.equal(url.origin, 'https://www.googleapis.com');
    assert.equal(url.pathname, '/drive/v3/files/image_01');
    assert.equal(url.searchParams.get('alt'), 'media');
    assert.equal(options.redirect, 'error');
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(Uint8Array.of(10, 20, 30));
        controller.enqueue(Uint8Array.of(40, 50, 60));
        controller.close();
      },
    }));
  });
  const drive = new GoogleDriveClient();
  await assert.rejects(drive.download('local-token', '../image_01', 5), { code: 'DRIVE_INVALID' });
  assert.equal(calls, 0);
  await assert.rejects(drive.download('local-token', 'image_01', 5), { code: 'DRIVE_TOO_LARGE' });
  assert.deepEqual(await drive.download('local-token', 'image_01', 6), Buffer.from([10, 20, 30, 40, 50, 60]));
});

test('Drive errors separate invalid refresh tokens, missing permissions and rate limits', async t => {
  const { GoogleDriveClient } = require('../dist/drive/drive-client');
  const responses = [
    Response.json({ error: 'invalid_grant', error_description: 'provider-only secret' }, { status: 400 }),
    Response.json({ error: { errors: [{ reason: 'insufficientFilePermissions' }] } }, { status: 403 }),
    Response.json({ error: { errors: [{ reason: 'userRateLimitExceeded' }] } }, { status: 403 }),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  const drive = new GoogleDriveClient();
  await assert.rejects(drive.refresh(config, 'refresh-fixture'), error =>
    error.code === 'DRIVE_RECONNECT_REQUIRED' && !error.message.includes('provider-only secret'));
  await assert.rejects(drive.folder('local-token', 'folder_A'), { code: 'DRIVE_NOT_FOUND' });
  await assert.rejects(drive.folder('local-token', 'folder_A'), { code: 'DRIVE_TEMPORARY' });
});
