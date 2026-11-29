import { Inject, Injectable } from '@nestjs/common';
import { UnrecoverableError, type Job } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { DriveAccessError, DriveService, isDriveImageMime } from '../drive/drive.service';
import { type Batch, Prisma } from '../generated/prisma/client';
import { PreviewInputError, PreviewService } from '../preview/preview.service';
import { indexBatchJob, type IndexBatchJobData } from './ingest-queue';
import { isUuid, lockDriveConnection } from './ingest.service';

const maxOriginalBytes = 25 * 1024 * 1024;

type BatchJob = Pick<Job<IndexBatchJobData>, 'name' | 'data' | 'opts' | 'attemptsMade'>;
type DriveFile = Awaited<ReturnType<DriveService['files']>>['items'][number];
type FencedBatch = { id: string; runId: string; processingAttempt: string; indexStatus: 'PROCESSING' };
type PhotoEntry = Pick<Prisma.PhotoUncheckedCreateInput, 'sourceId' | 'name' | 'mimeType' | 'version' |
  'previewKey' | 'width' | 'height' | 'capturedLocal'>;

@Injectable()
export class BatchProcessor {
  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(DriveService) private readonly drive: DriveService,
    @Inject(PreviewService) private readonly previews: PreviewService,
  ) {}

  async process(job: BatchJob): Promise<void> {
    if (job.name !== indexBatchJob || !isUuid(job.data?.batchId) || !isUuid(job.data?.runId)) {
      throw new UnrecoverableError('Unsupported ingest job');
    }

    const id = job.data.batchId;
    const runId = job.data.runId;
    const processingAttempt = randomUUID();
    const where = { id, runId, processingAttempt, indexStatus: 'PROCESSING' } as const;
    try {
      const claimed = await this.db.batch.updateMany({
        where: { id, runId, indexStatus: { in: ['QUEUED', 'PROCESSING'] } },
        data: { indexStatus: 'PROCESSING', published: false, processingAttempt, errorCode: null },
      });
      if (!claimed.count) return;
      const batch = await this.db.batch.findFirst({ where });
      if (batch) await this.scan(batch, where);
    } catch (error) {
      const errorCode = error instanceof DriveAccessError ? error.code : 'INDEX_FAILED';
      const retryable = errorCode === 'DRIVE_TEMPORARY' || errorCode === 'INDEX_FAILED';
      if (!retryable || job.attemptsMade + 1 >= (job.opts.attempts ?? 1)) {
        try {
          const result = await this.db.batch.updateMany({
            where,
            data: { indexStatus: 'FAILED', published: false, errorCode, processingAttempt: null },
          });
          if (!result.count) return;
        } catch {
          throw new Error('INDEX_FAILED');
        }
      }
      if (!retryable) throw new UnrecoverableError(errorCode);
      throw new Error(errorCode);
    }
  }

  private async scan(batch: Batch, where: FencedBatch) {
    const { id, photographerId, folderId, driveGeneration } = batch;
    const folder = await this.drive.folder(photographerId, folderId, driveGeneration);
    const seenFiles = new Set<string>();
    const seenTokens = new Set<string>();
    let pageToken: string | undefined;
    let indexedCount = 0;
    let skippedCount = 0;
    do {
      const { items, nextPageToken } = await this.drive.files(photographerId, folderId, pageToken, driveGeneration);
      const candidates = items.filter(item => {
        if (seenFiles.has(item.id)) return false;
        seenFiles.add(item.id);
        return true;
      });
      const previous = await this.db.photo.findMany({
        where: { batchId: id, sourceId: { in: candidates.map(item => item.id) } },
        select: { sourceId: true, version: true, previewKey: true, width: true, height: true },
      });
      const bySource = new Map(previous.map(photo => [photo.sourceId, photo]));
      const entries: PhotoEntry[] = [];
      for (const file of candidates) {
        const entry = await this.preview(batch, file, bySource.get(file.id));
        if (entry) entries.push(entry);
        else skippedCount++;
      }
      indexedCount += entries.length;

      const current = await this.db.$transaction(async tx => {
        const result = await tx.batch.updateMany({ where, data: { indexedCount, skippedCount } });
        if (!result.count) return false;
        if (entries.length) {
          const values = entries.map(photo => Prisma.sql`(
            ${randomUUID()}, ${id}, ${photo.sourceId}, ${photo.version}, ${photo.name}, ${photo.mimeType},
            ${photo.previewKey}, ${photo.width}::integer, ${photo.height}::integer, ${where.processingAttempt}, ${photo.capturedLocal ?? null}::timestamp, now()
          )`);
          await tx.$executeRaw`
            INSERT INTO "Photo" (id, "batchId", "sourceId", version, name, "mimeType", "previewKey", width, height, "seenRunId", "capturedLocal", "updatedAt")
            VALUES ${Prisma.join(values)}
            ON CONFLICT ("batchId", "sourceId") DO UPDATE SET
              version = EXCLUDED.version, name = EXCLUDED.name, "mimeType" = EXCLUDED."mimeType",
              "previewKey" = EXCLUDED."previewKey", width = EXCLUDED.width, height = EXCLUDED.height,
              "capturedLocal" = EXCLUDED."capturedLocal", "seenRunId" = EXCLUDED."seenRunId", active = true, "updatedAt" = EXCLUDED."updatedAt"
          `;
        }
        return true;
      }, { timeout: 15000 });
      if (!current) return;
      if (nextPageToken && seenTokens.has(nextPageToken)) throw new DriveAccessError('DRIVE_TEMPORARY');
      if (nextPageToken) seenTokens.add(nextPageToken);
      pageToken = nextPageToken;
    } while (pageToken);

    await this.db.$transaction(async tx => {
      if (!await lockDriveConnection(tx, photographerId, driveGeneration)) throw new DriveAccessError('DRIVE_RECONNECT_REQUIRED');
      const result = await tx.batch.updateMany({ where, data: {
        folderName: folder.name, indexStatus: indexedCount ? 'READY' : 'FAILED',
        errorCode: indexedCount ? null : 'NO_VALID_IMAGES', processingAttempt: null,
      } });
      if (!result.count) return;
      await tx.photo.updateMany({
        where: { batchId: id, active: true, seenRunId: { not: where.processingAttempt } },
        data: { active: false },
      });
    });
  }

  private async preview(batch: Batch, file: DriveFile, previous: Pick<PhotoEntry, 'version' | 'previewKey' | 'width' | 'height'> | undefined) {
    if (!isDriveImageMime(file.mimeType) || file.size > maxOriginalBytes || file.size === 0) return;
    const fields = { sourceId: file.id, name: file.name, mimeType: file.mimeType, version: file.version, capturedLocal: file.capturedLocal };
    const revision = createHash('sha256').update(JSON.stringify(['verified-sha256', batch.driveGeneration, file.id, file.version])).digest('hex');
    const keyPrefix = `${batch.id}/${revision}`;
    if (previous?.version === file.version && (previous.previewKey === keyPrefix + '.webp' ||
        previous.previewKey.startsWith(keyPrefix + '-'))) return { ...previous, ...fields };

    try {
      const input = await this.drive.downloadRevision(batch.photographerId, batch.driveGeneration, file);
      const { key, width, height } = await this.previews.create(input, `${keyPrefix}-${randomUUID()}`);
      return { ...fields, previewKey: key, width, height };
    } catch (error) {
      if (error instanceof PreviewInputError ||
          (error instanceof DriveAccessError && (error.code === 'DRIVE_TOO_LARGE' || error.code === 'DRIVE_NOT_FOUND'))) return;
      throw error;
    }
  }
}
