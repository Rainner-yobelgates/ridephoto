import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { AdminOperationsController, PhotographerPayoutController } from './operations.controller';
import { OperationsService } from './operations.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [AdminOperationsController, PhotographerPayoutController],
  providers: [OperationsService],
})
export class OperationsModule {}
