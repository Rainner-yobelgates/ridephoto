import sharp from 'sharp';

export const maxEmbeddingInputBytes = 25 * 1024 * 1024;
const maxResponseBytes = 64 * 1024;
const supportedFormats = ['jpeg', 'png', 'webp'];

type EmbeddingConfig = { url: URL; model: string; token?: string; timeout: number; minimum?: number };

export class InferenceInputError extends Error {
  constructor() {
    super('The file must be a static JPEG, PNG or WebP image within the size limit');
  }
}

function embeddingConfig(env: NodeJS.ProcessEnv): EmbeddingConfig | undefined {
  const endpoint = env.AI_EMBEDDING_URL?.trim();
  if (!endpoint) return;
  const url = URL.parse(endpoint);
  if (!url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || url.hash) {
    throw new Error('AI_EMBEDDING_URL must be an HTTP(S) URL without credentials or a fragment');
  }
  const model = env.AI_EMBEDDING_MODEL?.trim();
  if (!model) throw new Error('AI_EMBEDDING_MODEL is required with AI_EMBEDDING_URL');
  const timeout = Number(env.AI_EMBEDDING_TIMEOUT_MS || 10_000);
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 30_000) {
    throw new Error('AI_EMBEDDING_TIMEOUT_MS must be an integer from 1 to 30000');
  }
  const threshold = env.AI_MIN_COSINE_SIMILARITY?.trim();
  const minimum = threshold ? Number(threshold) : undefined;
  if (minimum !== undefined && (!Number.isFinite(minimum) || minimum < -1 || minimum > 1)) {
    throw new Error('AI_MIN_COSINE_SIMILARITY must be between -1 and 1');
  }
  return { url, model, minimum, token: env.AI_EMBEDDING_TOKEN?.trim(), timeout };
}

function isAnimatedPng(input: Buffer): boolean {
  for (let offset = 8; offset + 12 <= input.length;) {
    const type = input.toString('ascii', offset + 4, offset + 8);
    if (type === 'acTL') return true;
    if (type === 'IDAT' || type === 'IEND') break;
    offset += input.readUInt32BE(offset) + 12;
  }
  return false;
}

async function normalize(input: Buffer): Promise<Buffer> {
  if (!input.length || input.length > maxEmbeddingInputBytes) throw new InferenceInputError();
  try {
    const image = sharp(input, { limitInputPixels: 40_000_000, failOn: 'warning' });
    const { format, pages } = await image.metadata();
    if (!format || !supportedFormats.includes(format) || (pages ?? 1) > 1 || (format === 'png' && isAnimatedPng(input))) {
      throw new InferenceInputError();
    }
    const result = await image.autoOrient().resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).jpeg({ quality: 85 }).timeout({ seconds: 5 }).toBuffer();
    if (result.length > 2 * 1024 * 1024) throw new InferenceInputError();
    return result;
  } catch {
    throw new InferenceInputError();
  }
}

async function readEmbedding(response: Response): Promise<number[]> {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > maxResponseBytes) {
    await response.body?.cancel();
    throw new Error();
  }
  const chunks: Uint8Array[] = [];
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxResponseBytes) {
        await reader.cancel();
        throw new Error();
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const result: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  const embedding = (result as { embedding?: unknown } | null)?.embedding;
  if (!Array.isArray(embedding) || embedding.length !== 512 || !embedding.every(value => typeof value === 'number')) {
    throw new Error();
  }
  const vector = embedding.map(Math.fround);
  const squaredNorm = Math.fround(vector.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(squaredNorm) || squaredNorm <= 0) throw new Error();
  return vector;
}

export class InferenceService {
  private readonly config?: EmbeddingConfig;

  constructor(env = process.env) {
    this.config = embeddingConfig(env);
  }

  model(): string | undefined {
    return this.config?.model;
  }

  minimumSimilarity(): number | undefined {
    return this.config?.minimum;
  }

  async embedding(input: Buffer): Promise<number[]> {
    if (!this.config) throw new Error('Embedding inference is disabled');
    const { model, url, token, timeout } = this.config;
    const image = await normalize(input);
    try {
      // The provider owns motor detection and cropping. OCR is outside this contract.
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ model, imageBase64: image.toString('base64') }),
      });
      return await readEmbedding(response);
    } catch {
      throw new Error('Embedding provider is temporarily unavailable');
    }
  }
}
