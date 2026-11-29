import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { requireVerifiedPhotographer } from '../catalog/photographer-access';
import { bodyFields, pagination, textField, type Fields } from '../catalog/validation';
import { PrismaService } from '../database/prisma.service';
import { DriveAccessError, DriveService, isDriveId } from '../drive/drive.service';
import type { Batch, Prisma } from '../generated/prisma/client';
import { PreviewService } from '../preview/preview.service';
import { IngestQueue } from './ingest-queue';

export const maxLicenseLength = 300;
export const maxPriceIdr = 2_147_483_647;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuidPattern.test(value);
}

export async function lockDriveConnection(db: Prisma.TransactionClient, photographerId: string, generation: string) {
  const rows = await db.$queryRaw<{ photographerId: string }[]>`
    SELECT "photographerId" FROM "DriveConnection"
    WHERE "photographerId" = ${photographerId} AND "generation" = ${generation} AND "status" = 'CONNECTED'
    FOR UPDATE
  `;
  return rows.length > 0;
}

async function lockVerifiedPhotographer(db: Prisma.TransactionClient, userId: string) {
  const rows = await db.$queryRaw<{ userId: string }[]>`
    SELECT "userId" FROM "PhotographerProfile" WHERE "userId" = ${userId} AND "status" = 'VERIFIED' FOR SHARE
  `;
  if (!rows.length) throw new ForbiddenException('Photographer verification is required');
}

function batchView(batch: Batch, generation: string | undefined) {
  return {
    id: batch.id, sessionId: batch.sessionId, folderId: batch.folderId, folderName: batch.folderName,
    priceIdr: batch.priceIdr, license: batch.license, indexStatus: batch.indexStatus,
    published: batch.published && batch.driveGeneration === generation,
    errorCode: batch.errorCode, indexedCount: batch.indexedCount, skippedCount: batch.skippedCount,
    createdAt: batch.createdAt, updatedAt: batch.updatedAt,
  };
}

function reconnectRequired() {
  return new ConflictException({ code: 'DRIVE_RECONNECT_REQUIRED', message: 'Reconnect Google Drive to continue' });
}

function driveHttpError(error: unknown) {
  if (!(error instanceof DriveAccessError)) return error;
  switch (error.code) {
    case 'DRIVE_RECONNECT_REQUIRED':
      return reconnectRequired();
    case 'DRIVE_NOT_FOUND':
      return new NotFoundException({ code: error.code, message: 'Google Drive folder is unavailable' });
    case 'DRIVE_INVALID':
    case 'DRIVE_TOO_LARGE':
      return new BadRequestException({ code: error.code, message: 'Invalid Google Drive folder' });
    case 'DRIVE_TEMPORARY':
      return new ServiceUnavailableException({ code: error.code, message: 'Google Drive is temporarily unavailable' });
  }
}

@Injectable()
export class IngestService {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(DriveService) private readonly drive: DriveService,
    @Inject(PreviewService) private readonly previews: PreviewService,
    @Inject(IngestQueue) private readonly queue: IngestQueue,
  ) {}

  async list(userId: string, query: Fields) {
    const { page, limit, skip, take } = pagination(query);
    const where = { photographerId: userId };
    const [items, total] = await this.db.$transaction([
      this.db.batch.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take }),
      this.db.batch.count({ where }),
    ]);
    const generation = (await this.drive.currentConnection(userId))?.generation;
    return { items: items.map(item => batchView(item, generation)), page, limit, total };
  }

  async create(userId: string, input: unknown) {
    const { sessionId, folderId, priceIdr, license, rightsConfirmed } = bodyFields(input);
    if (!isUuid(sessionId)) throw new BadRequestException('Invalid sessionId');
    if (!isDriveId(folderId)) throw new BadRequestException('Invalid folderId');
    if (typeof priceIdr !== 'number' || !Number.isInteger(priceIdr) || priceIdr < 1 || priceIdr > maxPriceIdr) {
      throw new BadRequestException('Invalid priceIdr');
    }
    const licenseText = textField(license, 'license', maxLicenseLength);
    if (rightsConfirmed !== true) throw new BadRequestException('Confirm that you have the right to sell these photos');

    await requireVerifiedPhotographer(this.db, userId);
    const participationWhere = { sessionId_photographerId: { sessionId, photographerId: userId } };
    const participation = await this.db.sessionParticipation.findUnique({ where: participationWhere, select: { sessionId: true } });
    if (!participation) throw new NotFoundException('Session participation not found');
    const generation = await this.requireCurrentDrive(userId);
    const folder = await this.checkFolder(userId, folderId, generation);
    const identity = { photographerId: userId, sessionId, folderId };
    const batch = await this.db.$transaction(async tx => {
      await this.lockVerifiedSource(tx, userId, generation);
      const where = { photographerId_sessionId_folderId: identity };
      const existing = await tx.batch.findUnique({ where });
      if (existing) {
        if (existing.priceIdr !== priceIdr || existing.license !== licenseText) {
          throw new ConflictException('This session already has a batch from this folder');
        }
        return existing;
      }
      return tx.batch.create({ data: {
        ...identity, folderName: folder.name, driveGeneration: generation, priceIdr, license: licenseText, runId: randomUUID(),
      } });
    });
    await this.enqueuePending(batch);
    return batchView(batch, generation);
  }

  async retry(userId: string, id: string) {
    const batch = await this.ownedBatch(userId, id);
    await requireVerifiedPhotographer(this.db, userId);
    const generation = await this.requireCurrentDrive(userId);
    const folder = await this.checkFolder(userId, batch.folderId, generation, batch);
    const queued = await this.db.$transaction(async tx => {
      await this.lockVerifiedSource(tx, userId, generation);
      const current = await tx.batch.findUniqueOrThrow({ where: { id } });
      if (this.pending(current) && current.driveGeneration === generation) return current;
      return tx.batch.update({ where: { id }, data: {
        folderName: folder.name, driveGeneration: generation, indexStatus: 'QUEUED', published: false,
        runId: randomUUID(), processingAttempt: null, errorCode: null, indexedCount: 0, skippedCount: 0,
      } });
    });
    await this.enqueuePending(queued);
    return batchView(queued, generation);
  }

  async setPublication(userId: string, id: string, input: unknown) {
    const { published } = bodyFields(input);
    if (typeof published !== 'boolean') throw new BadRequestException('Invalid published');
    const batch = await this.ownedBatch(userId, id);
    if (!published) {
      const updated = await this.db.batch.update({ where: { id }, data: { published: false } });
      return batchView(updated, undefined);
    }

    await requireVerifiedPhotographer(this.db, userId);
    if (batch.indexStatus !== 'READY' || batch.indexedCount < 1) throw this.notReady();
    const generation = await this.requireCurrentDrive(userId);
    if (batch.driveGeneration !== generation) {
      throw new ConflictException({ code: 'BATCH_REINDEX_REQUIRED', message: 'Retry indexing with the connected Google Drive account' });
    }
    await this.checkFolder(userId, batch.folderId, generation, batch);

    const updated = await this.db.$transaction(async tx => {
      await this.lockVerifiedSource(tx, userId, generation);
      const result = await tx.batch.updateMany({
        where: { id, runId: batch.runId, indexStatus: 'READY', indexedCount: { gt: 0 } },
        data: { published: true, embeddingPending: true },
      });
      if (!result.count) throw this.notReady();
      return tx.batch.findUniqueOrThrow({ where: { id } });
    });
    return batchView(updated, generation);
  }

  async photos(userId: string, batchId: string, query: Fields) {
    const { page, limit, skip, take } = pagination(query);
    await this.ownedBatch(userId, batchId);
    const where = { batchId, active: true, batch: { photographerId: userId, indexStatus: 'READY' } } as const;
    const [photos, total] = await this.db.$transaction([
      this.db.photo.findMany({ where, select: { id: true, name: true, width: true, height: true }, orderBy: { id: 'asc' }, skip, take }),
      this.db.photo.count({ where }),
    ]);
    const items = photos.map(photo => ({ ...photo, previewUrl: `/v1/photographer/batches/${batchId}/photos/${photo.id}/preview` }));
    return { items, page, limit, total };
  }

  async preview(userId: string, batchId: string, photoId: string) {
    if (!isUuid(batchId) || !isUuid(photoId)) throw new NotFoundException('Preview not found');
    const photo = await this.db.photo.findFirst({
      where: { id: photoId, batchId, active: true, batch: { photographerId: userId, indexStatus: 'READY' } },
      select: { previewKey: true },
    });
    if (!photo) throw new NotFoundException('Preview not found');
    try {
      return await this.previews.open(photo.previewKey);
    } catch {
      throw new ServiceUnavailableException('Preview is temporarily unavailable');
    }
  }

  private async ownedBatch(userId: string, id: string) {
    if (!isUuid(id)) throw new NotFoundException('Batch not found');
    const batch = await this.db.batch.findFirst({ where: { id, photographerId: userId } });
    if (!batch) throw new NotFoundException('Batch not found');
    return batch;
  }

  private async requireCurrentDrive(userId: string) {
    const connection = await this.drive.currentConnection(userId);
    if (!connection) throw reconnectRequired();
    return connection.generation;
  }

  private async lockVerifiedSource(tx: Prisma.TransactionClient, userId: string, generation: string) {
    await lockVerifiedPhotographer(tx, userId);
    if (!await lockDriveConnection(tx, userId, generation)) throw reconnectRequired();
  }

  private async checkFolder(userId: string, folderId: string, generation: string, batch?: Batch) {
    try {
      return await this.drive.folder(userId, folderId, generation);
    } catch (error) {
      if (batch && error instanceof DriveAccessError && error.code === 'DRIVE_NOT_FOUND') {
        await this.db.batch.updateMany({ where: { id: batch.id, runId: batch.runId, published: true }, data: { published: false } });
      }
      throw driveHttpError(error);
    }
  }

  private pending(batch: Batch) {
    return batch.indexStatus === 'QUEUED' || batch.indexStatus === 'PROCESSING';
  }

  private async enqueuePending(batch: Batch) {
    if (this.pending(batch)) await this.queue.ensure({ batchId: batch.id, runId: batch.runId });
  }

  private notReady() {
    return new ConflictException({ code: 'BATCH_NOT_READY', message: 'Finish indexing before publishing this batch' });
  }
}
