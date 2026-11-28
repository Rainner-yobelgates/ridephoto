import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DependenciesService } from './dependencies.service';
import { HealthController } from './health.controller';

@Module({ imports: [DatabaseModule], providers: [DependenciesService], controllers: [HealthController] })
export class HealthModule {}
