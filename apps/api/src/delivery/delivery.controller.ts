import { Controller, Get, Header, HttpCode, Inject, Param, Post, Query, Res, UseGuards } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { pipeline } from 'node:stream/promises';
import { ApiCookieAuth, ApiOkResponse, ApiProduces, ApiQuery, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import { DeliveryService } from './delivery.service';

@Controller('orders/:orderId/items/:itemId/download')
@UseGuards(SessionGuard, RolesGuard)
@Roles('RIDER')
@ApiCookieAuth('ridephoto_session')
@ApiTags('Order delivery')
export class DeliveryController {
  constructor(@Inject(DeliveryService) private readonly delivery: DeliveryService) {}

  @Post()
  @HttpCode(200)
  @UseGuards(SameOriginGuard)
  @Header('Referrer-Policy', 'no-referrer')
  @ApiOkResponse({ schema: {
    type: 'object', required: ['url', 'expiresAt'],
    properties: { url: { type: 'string' }, expiresAt: { type: 'string', format: 'date-time' } },
  } })
  grant(@CurrentUser() user: AuthUser, @Param('orderId') orderId: string, @Param('itemId') itemId: string) {
    return this.delivery.grant({ buyerId: user.id, orderId, itemId });
  }

  @Get()
  @ApiResponse({ status: 429, description: 'Concurrent download limit reached' })
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiQuery({ name: 'token', required: true, schema: { type: 'string' } })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @CurrentUser() user: AuthUser, @Param('orderId') orderId: string, @Param('itemId') itemId: string, @Query('token') token: unknown,
    @Res() response: ServerResponse,
  ) {
    const disconnected = new AbortController();
    const onClose = () => disconnected.abort();
    response.once('close', onClose);
    try {
      await this.delivery.download({ buyerId: user.id, orderId, itemId }, token, disconnected.signal, async (data, signal) => {
        response.setHeader('Content-Type', data.type);
        response.setHeader('Content-Length', data.size);
        response.setHeader('Content-Disposition', data.disposition);
        await pipeline(data.file.createReadStream({ start: 0 }), response, { signal });
      });
    } catch (error) {
      if (!response.destroyed && !response.headersSent) throw error;
      if (!response.destroyed) response.destroy();
    } finally {
      response.off('close', onClose);
    }
  }
}
