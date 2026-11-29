import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { DriveModule } from '../drive/drive.module';
import { DeliveryController } from './delivery.controller';
import { DownloadSlots } from './download-slots';
import { DeliveryService } from './delivery.service';

@Module({
  imports: [AuthModule, DatabaseModule, DriveModule],
  controllers: [DeliveryController],
  providers: [DeliveryService, DownloadSlots],
})
export class DeliveryModule {}
