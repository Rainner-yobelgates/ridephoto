import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DriveModule } from '../drive/drive.module';
import { EmbeddingWorker } from './embedding-worker';
import { InferenceModule } from './inference.module';

@Module({ imports: [DatabaseModule, DriveModule, InferenceModule], providers: [EmbeddingWorker] })
export class EmbeddingWorkerModule {}
