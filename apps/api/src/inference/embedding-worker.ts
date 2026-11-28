import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { DriveService } from '../drive/drive.service';
import { sellablePhotoJoins, sellablePhotoPredicate } from '../gallery/gallery-inventory';
import { Prisma } from '../generated/prisma/client';
import { InferenceService, maxEmbeddingInputBytes } from './inference.service';

type SourcePhoto = { id: string; version: string; sourceId: string; photographerId: string; driveGeneration: string; runId: string };

function currentClaim(photo: SourcePhoto, model: string, attemptId: string) {
  return Prisma.sql`
    ${sellablePhotoJoins}
    JOIN "PhotoEmbedding" e ON e."photoId" = p.id AND e."sourceVersion" = p.version
    WHERE ${sellablePhotoPredicate}
      AND p.id = ${photo.id} AND p.version = ${photo.version} AND p."sourceId" = ${photo.sourceId}
      AND b."photographerId" = ${photo.photographerId} AND b."driveGeneration" = ${photo.driveGeneration}
      AND b."runId" = ${photo.runId} AND e.model = ${model} AND e."attemptId" = ${attemptId}
      AND e.status = 'PROCESSING' AND e."retryAfter" > statement_timestamp()
  `;
}

@Injectable()
export class EmbeddingWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmbeddingWorker.name);
  private timer?: NodeJS.Timeout;
  private scanning?: Promise<void>;
  private closing = false;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(DriveService) private readonly drive: DriveService,
    @Inject(InferenceService) private readonly inference: InferenceService,
  ) {}

  onModuleInit(): void {
    const model = this.inference.model();
    if (model) this.schedule(model);
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    clearTimeout(this.timer);
    await this.scanning;
  }

  private schedule(model: string, delay = 0): void {
    this.timer = setTimeout(() => {
      this.scanning = this.scan(model)
        .catch(() => this.logger.warn('Could not scan for pending photo embeddings'))
        .finally(() => { if (!this.closing) this.schedule(model, 15_000); });
    }, delay);
  }

  private async scan(model: string): Promise<void> {
    const photos = await this.db.$queryRaw<{ id: string }[]>`
      SELECT p.id
      ${sellablePhotoJoins}
      LEFT JOIN "PhotoEmbedding" e ON e."photoId" = p.id
      WHERE ${sellablePhotoPredicate}
        AND (e."photoId" IS NULL OR e."sourceVersion" <> p.version OR e.model <> ${model}
          OR (e.status <> 'READY' AND e."retryAfter" <= statement_timestamp()))
      ORDER BY p.id
      LIMIT 12
    `;
    for (const photo of photos) {
      if (this.closing) return;
      await this.indexPhoto(photo.id);
    }
  }

  async indexPhoto(photoId: string): Promise<void> {
    const model = this.inference.model();
    if (!model) return;
    const attemptId = randomUUID();
    const [photo] = await this.db.$queryRaw<SourcePhoto[]>`
      WITH source AS MATERIALIZED (
        SELECT p.id, p.version, p."sourceId", b."photographerId", b."driveGeneration", b."runId"
        ${sellablePhotoJoins}
        WHERE ${sellablePhotoPredicate} AND p.id = ${photoId}
        FOR SHARE OF pp, dc, b, p
      ), claim AS (
        INSERT INTO "PhotoEmbedding" AS e ("photoId", "sourceVersion", model, status, "retryAfter", "attemptId", "updatedAt")
        SELECT id, version, ${model}, 'PROCESSING', statement_timestamp() + INTERVAL '3 minutes', ${attemptId}, statement_timestamp()
        FROM source
        ON CONFLICT ("photoId") DO UPDATE SET
          "sourceVersion" = EXCLUDED."sourceVersion", model = EXCLUDED.model, vector = NULL,
          status = EXCLUDED.status, "retryAfter" = EXCLUDED."retryAfter", "attemptId" = EXCLUDED."attemptId", "updatedAt" = EXCLUDED."updatedAt"
        WHERE e."sourceVersion" <> EXCLUDED."sourceVersion" OR e.model <> EXCLUDED.model
          OR (e.status <> 'READY' AND e."retryAfter" <= statement_timestamp())
        RETURNING "photoId"
      )
      SELECT source.* FROM source JOIN claim ON claim."photoId" = source.id
    `;
    if (!photo) return;

    const claim = currentClaim(photo, model, attemptId);
    let original: Buffer;
    try {
      original = await this.drive.download(photo.photographerId, photo.sourceId, maxEmbeddingInputBytes, photo.driveGeneration);
    } catch {
      await this.finish(claim, null);
      return;
    }
    const current = await this.db.$queryRaw<{ id: string }[]>`SELECT p.id ${claim}`;
    if (!current.length) return;

    let vector: number[] | null;
    try {
      vector = await this.inference.embedding(original);
    } catch {
      vector = null;
    }
    await this.finish(claim, vector);
  }

  private async finish(claim: Prisma.Sql, vector: number[] | null): Promise<void> {
    await this.db.$executeRaw`
      WITH source AS MATERIALIZED (
        SELECT p.id ${claim}
        FOR SHARE OF pp, dc, b, p FOR UPDATE OF e
      )
      UPDATE "PhotoEmbedding" e SET
        vector = ${vector ? JSON.stringify(vector) : null}::vector,
        status = ${vector ? 'READY' : 'FAILED'}::"EmbeddingStatus", "attemptId" = NULL,
        "retryAfter" = CASE WHEN ${vector === null} THEN statement_timestamp() + INTERVAL '5 minutes' END,
        "updatedAt" = statement_timestamp()
      FROM source WHERE e."photoId" = source.id
    `;
  }
}
