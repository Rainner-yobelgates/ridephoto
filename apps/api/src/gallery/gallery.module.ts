import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { InferenceModule } from '../inference/inference.module';
import { PreviewModule } from '../preview/preview.module';
import { GalleryController } from './gallery.controller';
import { GalleryService } from './gallery.service';
import { VisualSearchGuard } from './visual-search.guard';

@Module({
  imports: [DatabaseModule, InferenceModule, PreviewModule],
  controllers: [GalleryController],
  providers: [GalleryService, VisualSearchGuard],
})
export class GalleryModule {}
