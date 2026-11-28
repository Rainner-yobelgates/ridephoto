import {
  Controller, Delete, ForbiddenException, Get, Header, HttpCode, HttpException, HttpStatus, Inject, Post, Query,
  Redirect, UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOkResponse, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import { sessionCookie } from '../auth/session';
import { DriveAccessError, DriveService } from './drive.service';

const driveStatuses = {
  DRIVE_RECONNECT_REQUIRED: HttpStatus.CONFLICT,
  DRIVE_NOT_FOUND: HttpStatus.NOT_FOUND,
  DRIVE_TEMPORARY: HttpStatus.SERVICE_UNAVAILABLE,
  DRIVE_INVALID: HttpStatus.BAD_REQUEST,
  DRIVE_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
};

function verifiedUser(user: AuthUser): string {
  if (user.photographer?.status !== 'VERIFIED') throw new ForbiddenException('Photographer verification is required');
  return user.id;
}

async function driveResponse<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (error) {
    if (error instanceof DriveAccessError) {
      const statusCode = driveStatuses[error.code];
      throw new HttpException({ statusCode, code: error.code, message: error.message }, statusCode);
    }
    throw error;
  }
}

@ApiTags('Google Drive')
@ApiCookieAuth(sessionCookie)
@Controller('photographer/drive')
@UseGuards(SessionGuard, RolesGuard)
@Roles('PHOTOGRAPHER')
export class DriveController {
  constructor(@Inject(DriveService) private readonly drive: DriveService) {}

  @Get()
  @ApiOkResponse({ description: 'Drive configuration and connection status' })
  status(@CurrentUser() user: AuthUser) {
    return this.drive.status(verifiedUser(user));
  }

  @Post('connect')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SameOriginGuard)
  @ApiOkResponse({ description: 'Google authorization URL' })
  connect(@CurrentUser() user: AuthUser) {
    return driveResponse(this.drive.connect(verifiedUser(user)));
  }

  @Get('callback')
  @Header('Referrer-Policy', 'no-referrer')
  @Redirect('/dashboard?drive=error', HttpStatus.SEE_OTHER)
  async callback(
    @CurrentUser() user: AuthUser, @Query('state') state: unknown, @Query('code') code: unknown,
    @Query('error') error: unknown,
  ) {
    const userId = verifiedUser(user);
    const result = await this.drive.finish(userId, state, code, error).catch(() => 'error');
    return { url: `/dashboard?drive=${result}` };
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(SameOriginGuard)
  @ApiNoContentResponse({ description: 'Drive connection removed' })
  disconnect(@CurrentUser() user: AuthUser) {
    return this.drive.disconnect(verifiedUser(user));
  }

  @Get('folders')
  @ApiQuery({ name: 'q', required: false })
  @ApiQuery({ name: 'pageToken', required: false })
  @ApiOkResponse({ description: 'Folders accessible to the photographer' })
  folders(@CurrentUser() user: AuthUser, @Query('q') search: unknown, @Query('pageToken') pageToken: unknown) {
    return driveResponse(this.drive.folders(verifiedUser(user), search, pageToken));
  }
}
