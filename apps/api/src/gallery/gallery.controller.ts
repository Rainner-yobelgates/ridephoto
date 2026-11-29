import {
  BadRequestException, Body, Controller, Get, Header, HttpCode, Inject, Logger, Param, Post, Query,
  StreamableFile, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOkResponse, ApiProduces, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { bodyFields, type Fields } from '../catalog/validation';
import { GalleryService, searchResultLimit } from './gallery.service';
import { VisualSearchGuard } from './visual-search.guard';

const maxSearchImageBytes = 8 * 1024 * 1024;
const id = { type: 'string', format: 'uuid' };
const date = { type: 'string', format: 'date', description: 'Calendar date in Asia/Jakarta.' };
const photoFields = {
  id,
  width: { type: 'integer' },
  height: { type: 'integer' },
  priceIdr: { type: 'integer' },
  license: { type: 'string' },
  photographerName: { type: 'string' },
  previewUrl: { type: 'string' },
  sessionId: id,
};
const photo = { type: 'object', properties: photoFields, required: Object.keys(photoFields) };
const scoredPhoto = {
  ...photo,
  properties: { ...photoFields, score: { type: 'number', minimum: -1, maximum: 1, description: 'Cosine similarity.' } },
  required: [...photo.required, 'score'],
};

@Controller('gallery')
@ApiTags('Public gallery')
export class GalleryController {
  private readonly logger = new Logger(GalleryController.name);

  constructor(@Inject(GalleryService) private readonly gallery: GalleryService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiQuery({ name: 'albumId', required: false, schema: id })
  @ApiQuery({ name: 'spotId', required: false, schema: id })
  @ApiQuery({ name: 'photographerId', required: false, schema: id })
  @ApiQuery({ name: 'passageTime', required: false, type: String, description: 'Camera-local HH:mm, within 15 minutes on the selected date.' })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 100 } })
  @ApiQuery({ name: 'zoneId', required: true, schema: id })
  @ApiQuery({ name: 'date', required: true, schema: date })
  @ApiQuery({ name: 'sessionId', required: false, schema: id })
  @ApiOkResponse({ schema: {
    type: 'object',
    required: ['items', 'hasNext', 'nextCursor', 'limit', 'zone', 'visualSearchEnabled'],
    properties: {
      items: { type: 'array', items: photo },
      hasNext: { type: 'boolean' },
      nextCursor: { type: 'string', nullable: true },
      limit: { type: 'integer' },
      zone: { type: 'object', nullable: true, properties: { id, name: { type: 'string' } }, required: ['id', 'name'] },
      visualSearchEnabled: { type: 'boolean', description: 'At least one eligible photo has a current embedding in this scope when the current page has photos.' },
    },
  } })
  list(@Query() query: Fields) {
    return this.gallery.list(query);
  }

  @Get('albums')
  @ApiQuery({ name: 'slot', required: false, enum: ['MORNING', 'AFTERNOON', 'EVENING'] })
  @ApiQuery({ name: 'cursor', required: false, type: String })
  @Header('Cache-Control', 'no-store')
  browse(@Query() query: Fields) {
    return this.gallery.browse(query);
  }

  @Get('albums/:id')
  @Header('Cache-Control', 'no-store')
  album(@Param('id') id: string) {
    return this.gallery.album(id);
  }

  @Get('filters')
  @Header('Cache-Control', 'no-store')
  filters(@Query() query: Fields) {
    return this.gallery.filterOptions(query);
  }

  @Get(':id/preview')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiProduces('image/webp')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  @ApiResponse({ status: 404, description: 'Photo is unavailable in the public gallery.' })
  async preview(@Param('id') id: string) {
    const preview = await this.gallery.preview(id);
    return new StreamableFile(preview, { type: 'image/webp' })
      .setErrorHandler((_error, response) => {
        if (response.destroyed) return;
        if (!response.headersSent) {
          response.statusCode = 503;
          response.end();
          return;
        }
        response.destroy?.();
      })
      .setErrorLogger(() => this.logger.warn('Gallery preview stream failed'));
  }

  @Post('search')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @UseGuards(VisualSearchGuard)
  @UseInterceptors(FileInterceptor('image', {
    limits: { fileSize: maxSearchImageBytes, files: 1, fields: 7, fieldSize: 128, fieldNameSize: 32, parts: 9 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: {
    type: 'object', required: ['image', 'zoneId', 'date'],
    properties: {
      image: { type: 'string', format: 'binary', description: 'Static JPEG, PNG or WebP, up to 8 MiB.' },
      zoneId: id,
      date,
      sessionId: id, albumId: id, photographerId: id, spotId: id, passageTime: { type: 'string' },
    },
  } })
  @ApiOkResponse({ schema: {
    type: 'object', required: ['items', 'total'],
    properties: {
      items: { type: 'array', items: scoredPhoto, maxItems: searchResultLimit },
      total: { type: 'integer', maximum: searchResultLimit },
    },
  } })
  @ApiResponse({ status: 400, description: 'Invalid scope or reference image.' })
  @ApiResponse({ status: 413, description: 'Reference image is larger than 8 MiB.' })
  @ApiResponse({ status: 429, description: 'Visual search is rate limited.' })
  @ApiResponse({ status: 503, description: 'Visual search is unavailable.' })
  search(@Body() input: unknown, @UploadedFile() image?: { buffer: Buffer }) {
    if (!image?.buffer.length) throw new BadRequestException('Choose a reference image');
    return this.gallery.search(bodyFields(input), image.buffer);
  }
}
