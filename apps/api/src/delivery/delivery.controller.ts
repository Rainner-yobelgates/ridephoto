import { Controller, Get, Header, HttpCode, Inject, Param, Post, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiProduces, ApiQuery, ApiTags } from '@nestjs/swagger';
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
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Content-Type-Options', 'nosniff')
  @ApiQuery({ name: 'token', required: true, schema: { type: 'string' } })
  @ApiProduces('image/jpeg', 'image/png', 'image/webp')
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' } })
  async download(
    @CurrentUser() user: AuthUser, @Param('orderId') orderId: string, @Param('itemId') itemId: string, @Query('token') token: unknown,
  ) {
    const { bytes, type, disposition } = await this.delivery.download({ buyerId: user.id, orderId, itemId }, token);
    return new StreamableFile(bytes, { type, disposition });
  }
}
