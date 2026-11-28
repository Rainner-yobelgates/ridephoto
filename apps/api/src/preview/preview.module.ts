import { Module } from '@nestjs/common';
import { PreviewService } from './preview.service';

@Module({
  providers: [{ provide: PreviewService, useFactory: () => new PreviewService() }],
  exports: [PreviewService],
})
export class PreviewModule {}
