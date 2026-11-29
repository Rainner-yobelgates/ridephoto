const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { buffer } = require('node:stream/consumers');
const sharp = require('sharp');

test('previews are resized, watermarked, stripped of metadata and reopened in private storage', async t => {
  const { PreviewService } = require('../dist/preview/preview.service');
  const directory = await mkdtemp(join(tmpdir(), 'ridephoto-preview-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const previews = new PreviewService({ PREVIEW_DIRECTORY: directory });
  const input = await sharp({
    create: { width: 1800, height: 900, channels: 3, background: '#13411a' },
  }).jpeg().withMetadata().toBuffer();
  const result = await previews.create(input, 'batch/sample');
  assert.deepEqual(result, { key: 'batch/sample.webp', width: 1200, height: 600 });
  const webp = await buffer(await previews.open(result.key));
  const metadata = await sharp(webp).metadata();
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.exif, undefined);
  const pixels = await sharp(webp).removeAlpha().raw().toBuffer();
  let lightPixels = 0;
  for (let offset = 0; offset < pixels.length; offset += 3) {
    if (pixels[offset] > 100 && pixels[offset + 1] > 110 && pixels[offset + 2] > 100) lightPixels++;
  }
  assert.ok(lightPixels > 150, 'watermark renders visible text on a plain dark photo');
});

test('unsupported images and traversal are rejected', async () => {
  const { PreviewService, PreviewInputError } = require('../dist/preview/preview.service');
  const service = new PreviewService({});
  await assert.rejects(service.create(Buffer.from('<svg/>'), 'batch/sample'), PreviewInputError);
  await assert.rejects(service.open('../original.webp'), /preview key/i);
});
