import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { RolesGuard, SameOriginGuard, SessionGuard } from './access';
import { AuthRateLimiter } from './auth-rate-limiter';
import { AuthController, PhotographerAdminController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [DatabaseModule],
  controllers: [AuthController, PhotographerAdminController],
  providers: [AuthService, AuthRateLimiter, SessionGuard, RolesGuard, SameOriginGuard],
  exports: [AuthService, SessionGuard, RolesGuard, SameOriginGuard],
})
export class AuthModule {}
