import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { randomUUID } from 'node:crypto';
import { mkdir, open, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Readable } from 'node:stream';
import sharp from 'sharp';

const inputOptions = { limitInputPixels: 40_000_000, failOn: 'error' } as const;

export class PreviewInputError extends Error {
  constructor() {
    super('The file cannot be rendered as a static JPEG, PNG or WebP image');
  }
}

function previewKey(key: string, addSuffix = false) {
  const normalized = addSuffix && !key.endsWith('.webp') ? key + '.webp' : key;
  if (normalized.length > 240 || !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.webp$/.test(normalized)) {
    throw new Error('Invalid preview key');
  }
  return normalized;
}

function watermark(width: number, height: number) {
  const size = Math.max(9, Math.floor(Math.min(width / 11, height / 10, 54)));
  const labels = [0.18, 0.5, 0.82].flatMap(y => [0.23, 0.77].map(x => {
    const centerX = Math.round(width * x);
    const centerY = Math.round(height * y);
    return `<text x="${centerX}" y="${centerY}" transform="rotate(-22 ${centerX} ${centerY})">RidePhoto</text>`;
  }));
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <g text-anchor="middle" font-family="DejaVu Sans,sans-serif" font-weight="bold" font-size="${size}"
       fill="#fff" fill-opacity=".57" stroke="#000" stroke-opacity=".55" stroke-width="1.4" paint-order="stroke">
      ${labels.join('')}
    </g>
  </svg>`);
}

export class PreviewService {
  private readonly directory: string;
  private readonly remote?: { client: S3Client; bucket: string };

  constructor(env = process.env) {
    this.directory = resolve(env.PREVIEW_DIRECTORY || '.ridephoto-previews');
    if (env.PREVIEW_S3_BUCKET) {
      const key = env.PREVIEW_S3_ACCESS_KEY_ID;
      const secret = env.PREVIEW_S3_SECRET_ACCESS_KEY;
      if (Boolean(key) !== Boolean(secret)) throw new Error('Incomplete S3 preview storage credentials');
      this.remote = {
        bucket: env.PREVIEW_S3_BUCKET,
        client: new S3Client({
          region: env.PREVIEW_S3_REGION || 'us-east-1',
          endpoint: env.PREVIEW_S3_ENDPOINT || undefined,
          forcePathStyle: Boolean(env.PREVIEW_S3_ENDPOINT),
          credentials: key && secret ? { accessKeyId: key, secretAccessKey: secret } : undefined,
          maxAttempts: 2,
        }),
      };
    }
  }

  async create(input: Buffer, entryKey: string) {
    const key = previewKey(entryKey, true);
    let watermarked: Buffer;
    let width: number;
    let height: number;
    try {
      const image = sharp(input, inputOptions);
      const metadata = await image.metadata();
      if (!metadata.format || !['jpeg', 'png', 'webp'].includes(metadata.format) || (metadata.pages ?? 1) > 1) {
        throw new PreviewInputError();
      }
      const resized = await image.rotate().resize({
        width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true,
      }).toBuffer({ resolveWithObject: true });
      ({ width, height } = resized.info);
      if (width < 16 || height < 16) throw new PreviewInputError();
      watermarked = await sharp(resized.data, inputOptions)
        .composite([{ input: watermark(width, height) }])
        .webp({ quality: 78 })
        .toBuffer();
    } catch {
      throw new PreviewInputError();
    }
    await this.store(key, watermarked);
    return { key, width, height };
  }

  private async store(key: string, body: Buffer) {
    if (this.remote) {
      await this.remote.client.send(new PutObjectCommand({
        Bucket: this.remote.bucket, Key: key, Body: body, ContentType: 'image/webp',
      }), { abortSignal: AbortSignal.timeout(15000) });
      return;
    }
    const path = resolve(this.directory, key);
    await mkdir(dirname(path), { recursive: true });
    const temporary = path + '.' + randomUUID() + '.tmp';
    try {
      await writeFile(temporary, body, { mode: 0o640, flag: 'wx' });
      await rename(temporary, path);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async open(entryKey: string): Promise<Readable> {
    const key = previewKey(entryKey);
    if (this.remote) {
      const result = await this.remote.client.send(new GetObjectCommand({
        Bucket: this.remote.bucket, Key: key,
      }), { abortSignal: AbortSignal.timeout(15000) });
      if (!(result.Body instanceof Readable)) throw new Error('Preview unavailable');
      return result.Body;
    }
    const file = await open(resolve(this.directory, key), 'r');
    return file.createReadStream();
  }

  onModuleDestroy() {
    this.remote?.client.destroy();
  }
}
