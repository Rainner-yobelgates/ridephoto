import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { DriveModule } from '../drive/drive.module';
import { PreviewModule } from '../preview/preview.module';
import { MaintenanceWorker } from './maintenance.worker';
import { BatchProcessor } from './batch.processor';
import { IngestQueue } from './ingest-queue';
import { IngestWorker } from './ingest-worker';
import { IngestController } from './ingest.controller';
import { IngestService } from './ingest.service';

@Module({
  imports: [AuthModule, DatabaseModule, DriveModule, PreviewModule],
  controllers: [IngestController],
  providers: [IngestQueue, IngestService],
})
export class IngestModule {}

@Module({
  imports: [DatabaseModule, DriveModule, PreviewModule],
  providers: [IngestQueue, BatchProcessor, IngestWorker, MaintenanceWorker],
})
export class IngestWorkerModule {}
