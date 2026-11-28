import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { GoogleDriveClient } from './drive-client';
import { DriveOAuthState } from './drive-oauth-state';
import { DriveController } from './drive.controller';
import { DriveService } from './drive.service';

@Module({
  imports: [AuthModule, DatabaseModule],
  controllers: [DriveController],
  providers: [DriveService, DriveOAuthState, GoogleDriveClient],
  exports: [DriveService],
})
export class DriveModule {}
