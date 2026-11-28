require('reflect-metadata');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { test } = require('node:test');
const sharp = require('sharp');

const vector = [0.5, ...Array(511).fill(0)];
const image = sharp({ create: { width: 1800, height: 900, channels: 3, background: '#ce1904' } });

async function endpoint(t, handle) {
  const server = createServer(handle);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  }));
  return `http://127.0.0.1:${server.address().port}/embedding`;
}

function client(url, extra = {}) {
  const { InferenceService } = require('../dist/inference/inference.service');
  return new InferenceService({ AI_EMBEDDING_URL: url, AI_EMBEDDING_MODEL: 'motor-v1', ...extra });
}

test('inference rerenders a static image without its original metadata', async t => {
  let submitted;
  let authorization;
  const url = await endpoint(t, async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    submitted = JSON.parse(Buffer.concat(chunks));
    authorization = request.headers.authorization;
    response.end(JSON.stringify({ embedding: vector }));
  });
  const inference = client(url, { AI_EMBEDDING_TOKEN: 'provider-test-token' });
  const input = await image.clone().withMetadata({ orientation: 6 }).jpeg().toBuffer();
  assert.ok((await sharp(input).metadata()).exif);
  assert.equal(inference.model(), 'motor-v1');
  assert.deepEqual(await inference.embedding(input), vector);
  assert.equal(authorization, 'Bearer provider-test-token');
  assert.deepEqual(Object.keys(submitted).sort(), ['imageBase64', 'model']);
  assert.equal(submitted.model, 'motor-v1');
  const normalized = await sharp(Buffer.from(submitted.imageBase64, 'base64')).metadata();
  assert.equal(normalized.format, 'jpeg');
  assert.equal(normalized.width, 512);
  assert.equal(normalized.height, 1024);
  assert.equal(normalized.exif, undefined);
  assert.equal(normalized.orientation, undefined);
});

test('unsupported image formats and corrupt inputs never reach the provider', async t => {
  const { InferenceInputError } = require('../dist/inference/inference.service');
  let calls = 0;
  const url = await endpoint(t, (_request, response) => { calls++; response.end(); });
  const inference = client(url);
  const gif = await image.clone().resize(16).gif().toBuffer();
  await assert.rejects(inference.embedding(gif), InferenceInputError);
  await assert.rejects(inference.embedding(Buffer.from('corrupt image')), InferenceInputError);
  assert.equal(calls, 0);
});

test('inference rejects malformed, unusable and oversized embeddings', async t => {
  let reply;
  const url = await endpoint(t, (_request, response) => {
    response.write(reply.slice(0, 100));
    response.end(reply.slice(100));
  });
  const input = await image.clone().resize(32).webp().toBuffer();
  const inference = client(url);
  for (const embedding of [[1], Array(512).fill(0), ['1', ...vector.slice(1)], [1e300, ...vector.slice(1)]]) {
    reply = JSON.stringify({ embedding });
    await assert.rejects(inference.embedding(input), /Embedding provider/);
  }
  reply = '{"embedding": [';
  await assert.rejects(inference.embedding(input), /Embedding provider/);
  reply = JSON.stringify({ ignored: 'x'.repeat(70_000), embedding: vector });
  await assert.rejects(inference.embedding(input), /Embedding provider/);
});

test('the provider timeout also applies after response headers arrive', async t => {
  const input = await image.clone().resize(32).png().toBuffer();
  const url = await endpoint(t, (_request, response) => {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.write('{');
  });
  await assert.rejects(client(url, { AI_EMBEDDING_TIMEOUT_MS: '150' }).embedding(input), /Embedding provider/);
});

test('inference never follows provider redirects', async t => {
  let forwarded = false;
  const destination = await endpoint(t, (_request, response) => { forwarded = true; response.end(); });
  const url = await endpoint(t, (_request, response) => {
    response.writeHead(307, { location: destination });
    response.end();
  });
  const input = await image.clone().resize(32).png().toBuffer();
  await assert.rejects(client(url).embedding(input), /Embedding provider/);
  assert.equal(forwarded, false);
});

test('inference is disabled without an endpoint and requires a model when configured', async () => {
  const { InferenceService } = require('../dist/inference/inference.service');
  const inference = new InferenceService({});
  assert.equal(inference.model(), undefined);
  await assert.rejects(inference.embedding(Buffer.alloc(0)), /disabled/i);
  assert.throws(() => new InferenceService({ AI_EMBEDDING_URL: 'http://127.0.0.1' }), /AI_EMBEDDING_MODEL/);
});
