import {
  ConflictException, ForbiddenException, Inject, Injectable, NotFoundException, ServiceUnavailableException,
} from '@nestjs/common';
import type { FileHandle } from 'node:fs/promises';
import { DownloadSlots, transferDeadlineMs } from './download-slots';
import { PrismaService } from '../database/prisma.service';
import { DriveAccessError, DriveService, isDriveImageMime } from '../drive/drive.service';
import { signDownload, verifyDownload, type DownloadIdentity } from './download-token';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function deliveryUnavailable() {
  return new ServiceUnavailableException({ code: 'DELIVERY_UNAVAILABLE', message: 'Photo delivery is temporarily unavailable' });
}

function originalUnavailable() {
  return new ConflictException({ code: 'ORIGINAL_UNAVAILABLE', message: 'The purchased original is unavailable' });
}

function keyFromEnvironment() {
  const key = process.env.DOWNLOAD_TOKEN_KEY;
  if (!key || !/^[\da-f]{64}$/i.test(key)) throw deliveryUnavailable();
  return Buffer.from(key, 'hex');
}

const extensionByMime = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;

function contentDisposition(fileName: string, type: keyof typeof extensionByMime) {
  const extension = extensionByMime[type];
  const normalized = Buffer.from(fileName).toString('utf8').replace(/[\p{Cc}\p{Cf}\\/:*?"<>|]/gu, '_');
  const stem = Array.from(normalized.trim().replace(/\.[a-z\d]{1,10}$/i, '')).slice(0, 120).join('').replace(/^[.\s]+|[.\s]+$/gu, '');
  const utf8Name = encodeURIComponent(`${stem || 'photo'}.${extension}`)
    .replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="photo.${extension}"; filename*=UTF-8''${utf8Name}`;
}

@Injectable()
export class DeliveryService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(DriveService) private readonly drive: DriveService,
    @Inject(DownloadSlots) private readonly slots: DownloadSlots,
  ) {}

  async grant(identity: DownloadIdentity) {
    await this.requirePaidItem(identity);
    const { token, expiresAt } = signDownload(identity, keyFromEnvironment());
    return { url: `/v1/orders/${identity.orderId}/items/${identity.itemId}/download?token=${token}`, expiresAt };
  }

  async download(identity: DownloadIdentity, token: unknown, disconnected: AbortSignal,
    send: (data: { file: FileHandle; size: number; type: string; disposition: string }, signal: AbortSignal) => Promise<void>) {
    const key = keyFromEnvironment();
    this.requireValidToken(identity, key, token);
    const item = await this.requirePaidItem(identity);
    const { photographerId, driveGeneration, sourceId, sourceVersion, mimeType } = item;
    if (!isDriveImageMime(mimeType)) throw originalUnavailable();

    const signal = AbortSignal.any([disconnected, AbortSignal.timeout(transferDeadlineMs)]);
    const release = await this.slots.acquire(identity.buyerId);
    let staged: Awaited<ReturnType<DriveService['stageRevision']>> | undefined;
    try {
      signal.throwIfAborted();
      try {
        staged = await this.drive.stageRevision(photographerId, driveGeneration, { id: sourceId, version: sourceVersion, mimeType }, signal);
      } catch (error) {
        if (error instanceof DriveAccessError && error.code !== 'DRIVE_TEMPORARY') throw originalUnavailable();
        throw deliveryUnavailable();
      }
      const current = await this.drive.currentConnection(photographerId);
      if (current?.generation !== driveGeneration) throw originalUnavailable();
      const latest = await this.requirePaidItem(identity);
      if (latest.driveGeneration !== driveGeneration || latest.sourceId !== sourceId || latest.sourceVersion !== sourceVersion ||
          latest.mimeType !== mimeType || latest.photographerId !== photographerId) throw originalUnavailable();
      this.requireValidToken(identity, key, token);
      signal.throwIfAborted();
      await send({ ...staged, type: mimeType, disposition: contentDisposition(latest.fileName, mimeType) }, signal);
    } finally {
      try { await staged?.file.close(); } finally { await release(); }
    }
  }

  private requireValidToken(identity: DownloadIdentity, key: Buffer, token: unknown) {
    if (!verifyDownload(identity, key, token)) {
      throw new ForbiddenException({ code: 'INVALID_DOWNLOAD_TOKEN', message: 'Request a new download link' });
    }
  }

  private async requirePaidItem({ buyerId, orderId, itemId }: DownloadIdentity) {
    if (!uuidPattern.test(orderId) || !uuidPattern.test(itemId)) throw new NotFoundException('Order item not found');
    const item = await this.db.purchaseItem.findFirst({
      where: { id: itemId, orderId, order: { buyerId } },
      select: {
        photographerId: true, driveGeneration: true, sourceId: true, sourceVersion: true, mimeType: true,
        fileName: true, order: { select: { status: true } },
      },
    });
    if (!item) throw new NotFoundException('Order item not found');
    if (item.order.status !== 'PAID') {
      throw new ConflictException({ code: 'ORDER_NOT_PAID', message: 'Payment is required for this download' });
    }
    return item;
  }
}
