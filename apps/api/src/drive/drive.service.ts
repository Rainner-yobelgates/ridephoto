import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import type { Prisma } from '../generated/prisma/client';
import { DriveAccessError, driveReadonlyScope, GoogleDriveClient, isDriveId, type DriveRevision } from './drive-client';
import { readDriveConfig, type DriveConfig } from './drive-config';
import { DriveOAuthState, oauthNoncePattern } from './drive-oauth-state';
import { openRefreshToken, sealRefreshToken } from './drive-token';

export { DriveAccessError, isDriveId, isDriveImageMime } from './drive-client';

const authorizationUrl = 'https://accounts.google.com/o/oauth2/v2/auth';
type AccessToken = { token: string; expiresAt: number };
type ConnectedGrant = { generation: string; tokenCiphertext: string };

function isRejected(error: unknown): boolean {
  return error instanceof DriveAccessError && error.code === 'DRIVE_RECONNECT_REQUIRED';
}

async function updateRevision(db: Prisma.TransactionClient, userId: string, revision: string, expected?: string) {
  return db.photographerProfile.updateMany({
    where: { userId, status: 'VERIFIED', ...(expected && { driveRevision: expected }) },
    data: { driveRevision: revision },
  });
}

@Injectable()
export class DriveService {
  private readonly accessTokens = new Map<string, AccessToken>();

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(DriveOAuthState) private readonly oauthState: DriveOAuthState,
    @Inject(GoogleDriveClient) private readonly google: GoogleDriveClient,
  ) {}

  async status(userId: string) {
    const connection = await this.db.driveConnection.findUnique({ where: { photographerId: userId }, select: { status: true } });
    return { configured: Boolean(readDriveConfig()), status: connection?.status ?? 'DISCONNECTED' };
  }

  async connect(userId: string): Promise<{ url: string }> {
    const config = readDriveConfig();
    if (!config) throw new DriveAccessError('DRIVE_TEMPORARY');
    const revision = randomUUID();
    const { count } = await updateRevision(this.db, userId, revision);
    if (!count) throw new ForbiddenException('Photographer verification is required');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    await this.oauthState.save(userId, state, { revision, verifier });
    const url = new URL(authorizationUrl);
    url.search = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: 'code',
      access_type: 'offline',
      prompt: 'consent',
      scope: driveReadonlyScope,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      state,
    }).toString();
    return { url: url.toString() };
  }

  async finish(userId: string, state: unknown, code: unknown, error: unknown): Promise<'connected' | 'denied' | 'error'> {
    const config = readDriveConfig();
    if (!config || typeof state !== 'string' || !oauthNoncePattern.test(state)) return 'error';
    const attempt = await this.oauthState.consume(userId, state);
    if (!attempt) return 'error';
    if (error === 'access_denied') return 'denied';
    if (error !== undefined || typeof code !== 'string' || !/^[!-~]{1,4096}$/.test(code)) return 'error';

    const refresh = await this.google.exchange(config, code, attempt.verifier);
    const generation = randomUUID();
    const tokenCiphertext = sealRefreshToken(refresh, config.tokenKey, userId, generation);
    const grant = { tokenCiphertext, generation, status: 'CONNECTED' as const };
    return this.db.$transaction(async transaction => {
      const { count } = await updateRevision(transaction, userId, randomUUID(), attempt.revision);
      if (!count) return 'error';
      await transaction.driveConnection.upsert({
        where: { photographerId: userId },
        create: { photographerId: userId, ...grant },
        update: grant,
      });
      await transaction.batch.updateMany({ where: { photographerId: userId, published: true }, data: { published: false } });
      return 'connected';
    });
  }

  async disconnect(userId: string): Promise<void> {
    await this.db.$transaction(async transaction => {
      const { count } = await updateRevision(transaction, userId, randomUUID());
      if (!count) throw new ForbiddenException('Photographer verification is required');
      await transaction.driveConnection.deleteMany({ where: { photographerId: userId } });
      await transaction.batch.updateMany({ where: { photographerId: userId, published: true }, data: { published: false } });
    });
  }

  async currentConnection(userId: string): Promise<{ generation: string } | null> {
    if (!readDriveConfig()) return null;
    return this.db.driveConnection.findUnique({
      where: { photographerId: userId, status: 'CONNECTED', photographer: { status: 'VERIFIED' } },
      select: { generation: true },
    });
  }

  async folders(userId: string, search?: unknown, pageToken?: unknown) {
    if ((search !== undefined && (typeof search !== 'string' || search.length > 120 || /\p{Cc}/u.test(search))) ||
        (pageToken !== undefined && typeof pageToken !== 'string')) throw new DriveAccessError('DRIVE_INVALID');
    return this.withDrive(userId, undefined, token => this.google.folders(token, search?.trim(), pageToken || undefined));
  }

  async folder(userId: string, folderId: string, generation?: string) {
    if (!isDriveId(folderId)) throw new DriveAccessError('DRIVE_INVALID');
    return this.withDrive(userId, generation, token => this.google.folder(token, folderId));
  }

  async files(userId: string, folderId: string, pageToken?: string, generation?: string) {
    if (!isDriveId(folderId)) throw new DriveAccessError('DRIVE_INVALID');
    return this.withDrive(userId, generation, token => this.google.files(token, folderId, pageToken));
  }

  async download(userId: string, fileId: string, maxBytes: number, generation?: string) {
    if (!isDriveId(fileId)) throw new DriveAccessError('DRIVE_INVALID');
    return this.withDrive(userId, generation, token => this.google.download(token, fileId, maxBytes));
  }

  async downloadRevision(userId: string, generation: string, source: DriveRevision) {
    return this.withDrive(userId, generation, token => this.google.downloadRevision(token, source));
  }

  private async withDrive<T>(userId: string, generation: string | undefined, request: (token: string) => Promise<T>): Promise<T> {
    const config = readDriveConfig();
    if (!config) throw new DriveAccessError('DRIVE_TEMPORARY');
    const grant = await this.db.driveConnection.findUnique({
      where: { photographerId: userId, generation, status: 'CONNECTED', photographer: { status: 'VERIFIED' } },
      select: { generation: true, tokenCiphertext: true },
    });
    if (!grant) throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
    try {
      const access = await this.accessToken(config, userId, grant);
      try {
        return await request(access.token);
      } catch (error) {
        if (!isRejected(error)) throw error;
        if (this.accessTokens.get(grant.generation) === access) this.accessTokens.delete(grant.generation);
      }
      return await request((await this.accessToken(config, userId, grant)).token);
    } catch (error) {
      if (isRejected(error)) await this.markRevoked(userId, grant.generation);
      throw error;
    }
  }

  private async accessToken(config: DriveConfig, userId: string, grant: ConnectedGrant): Promise<AccessToken> {
    const cached = this.accessTokens.get(grant.generation);
    if (cached && cached.expiresAt > Date.now() + 30_000) return cached;
    let refresh: string;
    try {
      refresh = openRefreshToken(grant.tokenCiphertext, config.tokenKey, userId, grant.generation);
    } catch {
      throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
    }
    const access = await this.google.refresh(config, refresh);
    if (this.accessTokens.size >= 128) {
      const oldest = this.accessTokens.keys().next();
      if (!oldest.done) this.accessTokens.delete(oldest.value);
    }
    this.accessTokens.set(grant.generation, access);
    return access;
  }

  private async markRevoked(userId: string, generation: string): Promise<void> {
    this.accessTokens.delete(generation);
    await this.db.$transaction(async transaction => {
      const { count } = await transaction.driveConnection.updateMany({
        where: { photographerId: userId, generation, status: 'CONNECTED' },
        data: { status: 'RECONNECT_REQUIRED', tokenCiphertext: '' },
      });
      if (count) await transaction.batch.updateMany({
        where: { photographerId: userId, driveGeneration: generation, published: true },
        data: { published: false },
      });
    });
  }
}
