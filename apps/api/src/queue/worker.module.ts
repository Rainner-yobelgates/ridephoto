import { Injectable, Logger, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Worker } from 'bullmq';
import { IngestWorkerModule } from '../ingest/ingest.module';
import { EmbeddingWorkerModule } from '../inference/embedding-worker.module';
import { readRedisConnection } from '../config';
import { processProbe, queueName } from './queue';

@Injectable()
class ProbeWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ProbeWorker.name);
  private readonly worker = new Worker(queueName, async job => processProbe(job), {
    connection: { ...readRedisConnection(), maxRetriesPerRequest: null },
  });

  async onModuleInit() {
    this.worker.on('error', () => this.logger.error('Queue connection error'));
    this.worker.on('failed', () => this.logger.warn('Foundation job failed'));
    await this.worker.waitUntilReady();
    this.logger.log('Listening for foundation jobs');
  }

  async onModuleDestroy() {
    await this.worker.close();
  }
}

@Module({ imports: [IngestWorkerModule, EmbeddingWorkerModule], providers: [ProbeWorker] })
export class WorkerModule {}
