import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue } from 'bullmq';
import { setTimeout } from 'node:timers/promises';
import { readRedisConnection } from '../config';

export const ingestQueueName = 'ridephoto-ingest';
export const indexBatchJob = 'index-batch';

export type IndexBatchJobData = { batchId: string; runId: string };

@Injectable()
export class IngestQueue implements OnModuleDestroy {
  private readonly logger = new Logger(IngestQueue.name);
  private queue?: Queue<IndexBatchJobData>;
  private ready = false;

  async ensure(data: IndexBatchJobData): Promise<boolean> {
    try {
      if (!this.queue) {
        this.queue = new Queue(ingestQueueName, {
          connection: { ...readRedisConnection(), enableOfflineQueue: false, maxRetriesPerRequest: 1, commandTimeout: 2000 },
        });
        this.queue.on('error', () => this.logger.warn('Ingest queue connection error'));
        const ready = this.queue.waitUntilReady().then(() => { this.ready = true; }, () => undefined);
        await Promise.race([ready, setTimeout(1000, undefined, { ref: false })]);
      }
      if (!this.ready) return false;
      await this.queue.add(indexBatchJob, data, {
        jobId: `${data.batchId}-${data.runId}`,
        attempts: 3,
        backoff: { type: 'exponential', delay: 3000 },
        removeOnComplete: true,
        removeOnFail: true,
      });
      return true;
    } catch {
      this.logger.warn('Could not enqueue an index job');
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.queue?.close();
  }
}
