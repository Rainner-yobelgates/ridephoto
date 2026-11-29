import {
  Body, Controller, Get, Header, HttpCode, Inject, Logger, Param, Patch, Post, Query, StreamableFile, UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOkResponse, ApiProduces, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import { PagedQuery } from '../catalog/catalog.openapi';
import type { Fields } from '../catalog/validation';
import { IngestService, maxLicenseLength, maxPriceIdr } from './ingest.service';

@Controller('photographer/batches')
@UseGuards(SessionGuard, RolesGuard)
@Roles('PHOTOGRAPHER')
@ApiTags('Photographer batches')
@ApiCookieAuth('ridephoto_session')
export class IngestController {
  private readonly logger = new Logger(IngestController.name);

  constructor(@Inject(IngestService) private readonly ingest: IngestService) {}

  @Get()
  @PagedQuery()
  list(@CurrentUser() user: AuthUser, @Query() query: Fields) {
    return this.ingest.list(user.id, query);
  }

  @Post()
  @UseGuards(SameOriginGuard)
  @ApiBody({ schema: {
    type: 'object', required: ['sessionId', 'folderId', 'priceIdr', 'license', 'rightsConfirmed'],
    properties: {
      sessionId: { type: 'string', format: 'uuid' },
      folderId: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,200}$' },
      priceIdr: { type: 'integer', minimum: 1, maximum: maxPriceIdr },
      license: { type: 'string', minLength: 1, maxLength: maxLicenseLength },
      rightsConfirmed: { type: 'boolean', enum: [true] },
    },
  } })
  create(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.ingest.create(user.id, input);
  }

  @Post(':id/retry')
  @HttpCode(200)
  @UseGuards(SameOriginGuard)
  retry(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.ingest.retry(user.id, id);
  }

  @Patch(':id/publication')
  @UseGuards(SameOriginGuard)
  @ApiBody({ schema: {
    type: 'object', required: ['published'], properties: { published: { type: 'boolean' } },
  } })
  publication(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: unknown) {
    return this.ingest.setPublication(user.id, id, input);
  }

  @Get(':id/photos')
  @PagedQuery()
  photos(@CurrentUser() user: AuthUser, @Param('id') id: string, @Query() query: Fields) {
    return this.ingest.photos(user.id, id, query);
  }

  @Get(':id/photos/:photoId/preview')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('image/webp')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async preview(@CurrentUser() user: AuthUser, @Param('id') id: string, @Param('photoId') photoId: string) {
    const preview = await this.ingest.preview(user.id, id, photoId);
    return new StreamableFile(preview, { type: 'image/webp' })
      .setErrorHandler((_error, response) => {
        if (response.destroyed) return;
        if (!response.headersSent) response.statusCode = 503;
        response.end();
      })
      .setErrorLogger(() => this.logger.warn('Preview stream failed'));
  }
}
