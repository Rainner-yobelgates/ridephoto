import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { AdminCatalogController, CatalogController, PhotographerCatalogController } from './catalog.controller';
import { CatalogService } from './catalog.service';
import { ScheduleService } from './schedule.service';

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [CatalogController, PhotographerCatalogController, AdminCatalogController],
  providers: [CatalogService, ScheduleService],
})
export class CatalogModule {}
