import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Worker } from 'bullmq';
import { readRedisConnection } from '../config';
import { PrismaService } from '../database/prisma.service';
import { BatchProcessor } from './batch.processor';
import { IngestQueue, ingestQueueName, type IndexBatchJobData } from './ingest-queue';

@Injectable()
export class IngestWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IngestWorker.name);
  private worker?: Worker<IndexBatchJobData>;
  private timer?: NodeJS.Timeout;
  private recovery?: Promise<void>;
  private closing = false;

  constructor(
    @Inject(PrismaService) private readonly db: PrismaService,
    @Inject(BatchProcessor) private readonly processor: BatchProcessor,
    @Inject(IngestQueue) private readonly queue: IngestQueue,
  ) {}

  onModuleInit(): void {
    this.worker = new Worker<IndexBatchJobData>(ingestQueueName, job => this.processor.process(job), {
      connection: { ...readRedisConnection(), maxRetriesPerRequest: null },
    });
    this.worker.on('error', () => this.logger.error('Ingest worker connection error'));
    this.worker.on('failed', () => this.logger.warn('Batch indexing attempt failed'));
    this.scheduleRecovery();
  }

  async onModuleDestroy(): Promise<void> {
    this.closing = true;
    clearTimeout(this.timer);
    await this.recovery;
    await this.worker?.close();
  }

  private scheduleRecovery(delay = 0): void {
    this.timer = setTimeout(() => {
      this.recovery = this.restorePendingJobs()
        .catch(() => this.logger.warn('Could not recover pending ingest jobs'))
        .finally(() => {
          if (!this.closing) this.scheduleRecovery(15_000);
        });
    }, delay);
  }

  private async restorePendingJobs(): Promise<void> {
    let lastId: string | undefined;
    while (!this.closing) {
      const pending: { id: string; runId: string }[] = await this.db.batch.findMany({
        where: { indexStatus: { in: ['QUEUED', 'PROCESSING'] }, id: { gt: lastId } },
        select: { id: true, runId: true }, orderBy: { id: 'asc' }, take: 100,
      });
      for (const batch of pending) {
        if (this.closing || !await this.queue.ensure({ batchId: batch.id, runId: batch.runId })) return;
      }
      if (pending.length < 100) return;
      lastId = pending.at(-1)?.id;
    }
  }
}
