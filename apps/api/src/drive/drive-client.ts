import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DriveConfig } from './drive-config';

export const driveReadonlyScope = 'https://www.googleapis.com/auth/drive.readonly';
const driveFolderMime = 'application/vnd.google-apps.folder';
const driveImageMimes = ['image/jpeg', 'image/png', 'image/webp'] as const;
const googleFilesUrl = 'https://www.googleapis.com/drive/v3/files';
const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const pageSize = 100;
const maxJsonBytes = 512 * 1024;
const maxTokenBytes = 32 * 1024;
const maxImageBytes = 25 * 1024 * 1024;

const accessMessages = {
  DRIVE_RECONNECT_REQUIRED: 'Reconnect Google Drive to continue',
  DRIVE_NOT_FOUND: 'The Drive item is missing or inaccessible',
  DRIVE_TEMPORARY: 'Google Drive is temporarily unavailable',
  DRIVE_INVALID: 'Invalid Google Drive request',
  DRIVE_TOO_LARGE: 'The Drive file exceeds the download limit',
};

export class DriveAccessError extends Error {
  constructor(readonly code: keyof typeof accessMessages) {
    super(accessMessages[code]);
    this.name = 'DriveAccessError';
  }
}

type Fields = Record<string, unknown>;
type Page = { items: Fields[]; nextPageToken?: string };
type DriveFolder = { id: string; name: string };
export type DriveFile = DriveFolder & { mimeType: typeof driveImageMimes[number]; size: number; version: string; capturedLocal?: Date };
export type DriveRevision = Pick<DriveFile, 'id' | 'version' | 'mimeType'>;

/** EXIF DateTime is a camera-local wall clock, with no implied UTC offset. */
export function exifWallClock(value: unknown): Date | undefined {
  if (typeof value !== 'string') return;
  const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match || match[1] === '0000') return;
  const [, year, month, day, hour, minute, second] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
  const date = new Date(iso);
  if (Number.isFinite(date.getTime()) && date.toISOString() === iso) return date;
}

export function isDriveId(value: unknown): value is string {
  return typeof value === 'string' && value !== 'root' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
}

export function isDriveImageMime(value: unknown): value is DriveFile['mimeType'] {
  return typeof value === 'string' && driveImageMimes.some(mime => mime === value);
}

function isPageToken(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]{1,2048}$/.test(value);
}

function fields(value: unknown): Fields {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value as Fields;
  throw new DriveAccessError('DRIVE_TEMPORARY');
}

function folderFields(file: Fields): DriveFolder {
  if (!isDriveId(file.id) || typeof file.name !== 'string' || file.name.length > 1024) {
    throw new DriveAccessError('DRIVE_TEMPORARY');
  }
  return { id: file.id, name: file.name };
}

async function readBytes(response: Response, limit: number, oversized: DriveAccessError): Promise<Buffer> {
  const declared = response.headers.get('content-length');
  if (declared && Number(declared) > limit) {
    void response.body?.cancel().catch(() => {});
    throw oversized;
  }
  const reader = response.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, length);
      length += value.byteLength;
      if (length > limit) throw oversized;
      chunks.push(value);
    }
  } catch (error) {
    void reader.cancel().catch(() => {});
    if (error instanceof DriveAccessError) throw error;
    throw new DriveAccessError('DRIVE_TEMPORARY');
  } finally {
    reader.releaseLock();
  }
}

async function readJson(response: Response, limit = maxJsonBytes): Promise<Fields> {
  const bytes = await readBytes(response, limit, new DriveAccessError('DRIVE_TEMPORARY'));
  try {
    return fields(JSON.parse(bytes.toString('utf8')));
  } catch {
    throw new DriveAccessError('DRIVE_TEMPORARY');
  }
}

async function googleFetch(url: string | URL, options: RequestInit, timeout = 10_000): Promise<Response> {
  try {
    return await fetch(url, { ...options, redirect: 'error', signal: options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : AbortSignal.timeout(timeout) });
  } catch {
    throw new DriveAccessError('DRIVE_TEMPORARY');
  }
}

async function tokenRequest(config: DriveConfig, payload: Record<string, string>): Promise<Fields> {
  const response = await googleFetch(googleTokenUrl, {
    method: 'POST',
    body: new URLSearchParams({ client_id: config.clientId, client_secret: config.clientSecret, ...payload }),
  });
  const body = await readJson(response, maxTokenBytes);
  if (response.ok) return body;
  if (response.status === 400 && body.error === 'invalid_grant') throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
  throw new DriveAccessError('DRIVE_TEMPORARY');
}

async function driveRequest(url: URL, token: string, timeout?: number, signal?: AbortSignal): Promise<Response> {
  const response = await googleFetch(url, { headers: { Authorization: `Bearer ${token}` }, signal }, timeout);
  if (response.ok) return response;
  if (response.status === 403) {
    const body = await readJson(response, maxTokenBytes).catch(() => undefined);
    const error = body?.error as { errors?: unknown } | undefined;
    const reasons = Array.isArray(error?.errors) ? error.errors.map(item => item?.reason) : [];
    if (reasons.some(reason => ['userRateLimitExceeded', 'rateLimitExceeded', 'dailyLimitExceeded',
      'backendError', 'accessNotConfigured'].includes(reason))) throw new DriveAccessError('DRIVE_TEMPORARY');
    if (reasons.includes('insufficientPermissions')) throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
    throw new DriveAccessError('DRIVE_NOT_FOUND');
  }
  void response.body?.cancel().catch(() => {});
  if (response.status === 401) throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
  if (response.status === 404 || response.status === 410) throw new DriveAccessError('DRIVE_NOT_FOUND');
  if (response.status === 400) throw new DriveAccessError('DRIVE_INVALID');
  throw new DriveAccessError('DRIVE_TEMPORARY');
}

function fileUrl(id: string, params: Record<string, string>): URL {
  if (!isDriveId(id)) throw new DriveAccessError('DRIVE_INVALID');
  const url = new URL(`${googleFilesUrl}/${id}`);
  url.search = new URLSearchParams(params).toString();
  return url;
}

async function list(token: string, q: string, selection: string, pageToken?: string): Promise<Page> {
  if (pageToken !== undefined && !isPageToken(pageToken)) throw new DriveAccessError('DRIVE_INVALID');
  const url = new URL(googleFilesUrl);
  const params = new URLSearchParams({
    q, corpora: 'user', spaces: 'drive', pageSize: String(pageSize), fields: `nextPageToken,incompleteSearch,files(${selection})`,
  });
  if (pageToken) params.set('pageToken', pageToken);
  url.search = params.toString();
  const body = await readJson(await driveRequest(url, token));
  const entries = body.files ?? [];
  const nextPageToken = body.nextPageToken;
  if (body.incompleteSearch === true || !Array.isArray(entries) || entries.length > pageSize ||
      (nextPageToken !== undefined && !isPageToken(nextPageToken))) throw new DriveAccessError('DRIVE_TEMPORARY');
  return { items: entries.map(fields), ...(typeof nextPageToken === 'string' ? { nextPageToken } : {}) };
}

function hasDriveScope(scope: unknown): boolean {
  return scope === undefined || (typeof scope === 'string' && scope.split(/\s+/).includes(driveReadonlyScope));
}

@Injectable()
export class GoogleDriveClient {
  async exchange(config: DriveConfig, code: string, verifier: string): Promise<string> {
    const body = await tokenRequest(config, {
      grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: config.redirectUri,
    });
    if (typeof body.refresh_token !== 'string' || !body.refresh_token || !hasDriveScope(body.scope)) {
      throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
    }
    return body.refresh_token;
  }

  async refresh(config: DriveConfig, refreshToken: string): Promise<{ token: string; expiresAt: number }> {
    const body = await tokenRequest(config, { grant_type: 'refresh_token', refresh_token: refreshToken });
    if (!hasDriveScope(body.scope)) throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
    if (typeof body.access_token !== 'string' || !/^[!-~]{1,8192}$/.test(body.access_token) ||
        typeof body.expires_in !== 'number' || !Number.isSafeInteger(body.expires_in) || body.expires_in < 1 ||
        typeof body.token_type !== 'string' || body.token_type.toLowerCase() !== 'bearer') {
      throw new DriveAccessError('DRIVE_TEMPORARY');
    }
    return { token: body.access_token, expiresAt: Date.now() + Math.min(body.expires_in, 3600) * 1000 };
  }

  async folders(token: string, search?: string, pageToken?: string) {
    let q = `trashed = false and mimeType = '${driveFolderMime}'`;
    if (search) q += ` and name contains '${search.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
    const page = await list(token, q, 'id,name', pageToken);
    return { ...page, items: page.items.map(folderFields) };
  }

  async folder(token: string, id: string): Promise<DriveFolder> {
    const url = fileUrl(id, { fields: 'id,name,mimeType,trashed' });
    const item = await readJson(await driveRequest(url, token));
    if (item.id !== id || item.mimeType !== driveFolderMime || item.trashed !== false) {
      throw new DriveAccessError('DRIVE_NOT_FOUND');
    }
    return folderFields(item);
  }

  async files(token: string, folderId: string, pageToken?: string) {
    if (!isDriveId(folderId)) throw new DriveAccessError('DRIVE_INVALID');
    const supported = driveImageMimes.map(mime => `mimeType = '${mime}'`).join(' or ');
    const q = `'${folderId}' in parents and trashed = false and (${supported})`;
    const page = await list(token, q, 'id,name,mimeType,version,size,imageMediaMetadata(time)', pageToken);
    const items: DriveFile[] = [];
    for (const item of page.items) {
      if (!isDriveImageMime(item.mimeType)) continue;
      const size = typeof item.size === 'string' && /^\d+$/.test(item.size) ? Number(item.size) : NaN;
      if (!Number.isSafeInteger(size) || typeof item.version !== 'string' || !/^\d{1,20}$/.test(item.version)) {
        throw new DriveAccessError('DRIVE_TEMPORARY');
      }
      const meta = item.imageMediaMetadata;
      const capturedLocal = exifWallClock(meta && typeof meta === 'object' && 'time' in meta ? meta.time : undefined);
      items.push({ ...folderFields(item), mimeType: item.mimeType, size, version: item.version,
        ...(capturedLocal && { capturedLocal }) });
    }
    return { ...page, items };
  }

  async download(token: string, id: string, maxBytes: number): Promise<Buffer> {
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new DriveAccessError('DRIVE_INVALID');
    const response = await driveRequest(fileUrl(id, { alt: 'media' }), token, 30_000);
    return readBytes(response, Math.min(maxBytes, maxImageBytes), new DriveAccessError('DRIVE_TOO_LARGE'));
  }

  async downloadRevision(token: string, source: DriveRevision): Promise<Buffer> {
    const chunks: Uint8Array[] = [];
    const size = await this.readRevision(token, source, chunk => { chunks.push(chunk); });
    return Buffer.concat(chunks, size);
  }

  async stageRevision(token: string, source: DriveRevision, signal: AbortSignal) {
    const path = join(tmpdir(), 'ridephoto-hd-' + randomUUID());
    const file = await open(path, 'wx+', 0o600);
    try {
      // An unlinked file is reclaimed when its last handle closes, including after a crash.
      await unlink(path);
      const size = await this.readRevision(token, source, chunk => file.writeFile(chunk), signal);
      return { file, size };
    } catch (error) {
      await file.close();
      throw error;
    }
  }

  private async readRevision(token: string, source: DriveRevision,
    consume: (chunk: Uint8Array) => Promise<void> | void, signal?: AbortSignal): Promise<number> {
    if (!/^\d{1,20}$/.test(source.version) || !isDriveImageMime(source.mimeType)) throw new DriveAccessError('DRIVE_INVALID');
    const before = await this.revisionMetadata(token, source, signal);
    const media = await driveRequest(fileUrl(source.id, { alt: 'media' }), token, 30_000, signal);
    if (!media.body) throw new DriveAccessError('DRIVE_TEMPORARY');
    const reader = media.body.getReader();
    const hash = createHash('sha256');
    let size = 0;
    try {
      if (Number(media.headers.get('content-length')) > before.size) throw new DriveAccessError('DRIVE_TOO_LARGE');
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > before.size) throw new DriveAccessError('DRIVE_TOO_LARGE');
        hash.update(value);
        await consume(value);
      }
    } catch (error) {
      await reader.cancel().catch(() => {});
      if (error instanceof DriveAccessError) throw error;
      throw new DriveAccessError('DRIVE_TEMPORARY');
    } finally {
      reader.releaseLock();
    }
    const after = await this.revisionMetadata(token, source, signal);
    if (size !== before.size || size !== after.size || before.checksum !== after.checksum ||
        hash.digest('hex') !== after.checksum) throw new DriveAccessError('DRIVE_NOT_FOUND');
    return size;
  }

  private async revisionMetadata(token: string, source: DriveRevision, signal?: AbortSignal) {
    const url = fileUrl(source.id, { fields: 'id,version,mimeType,size,trashed,capabilities(canDownload),sha256Checksum' });
    const item = await readJson(await driveRequest(url, token, undefined, signal));
    const capabilities = item.capabilities as { canDownload?: unknown } | undefined;
    const size = typeof item.size === 'string' && /^\d+$/.test(item.size) ? Number(item.size) : NaN;
    const checksum = item.sha256Checksum;
    if (item.id !== source.id || item.version !== source.version || item.mimeType !== source.mimeType ||
        item.trashed !== false || capabilities?.canDownload !== true || !Number.isSafeInteger(size) || size < 1 ||
        (typeof checksum !== 'string' || !/^[\da-f]{64}$/i.test(checksum))) {
      throw new DriveAccessError('DRIVE_NOT_FOUND');
    }
    if (size > maxImageBytes) throw new DriveAccessError('DRIVE_TOO_LARGE');
    return { size, checksum: checksum.toLowerCase() };
  }
}
