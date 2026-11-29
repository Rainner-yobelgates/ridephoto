import { Body, Controller, Get, HttpCode, Inject, Module, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { AuthModule } from '../auth/auth.module';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import type { Fields } from '../catalog/validation';
import { DatabaseModule } from '../database/database.module';
import { maxOrderPhotos } from './checkout';
import { MidtransService } from './midtrans';
import { OrdersService } from './orders.service';

@ApiTags('orders')
@Controller('orders')
class OrderConfigController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Get('config')
  config() {
    return { enabled: this.orders.enabled() };
  }
}

@ApiTags('orders')
@ApiCookieAuth('ridephoto_session')
@UseGuards(SessionGuard, RolesGuard)
@Roles('RIDER')
@Controller('orders')
class OrdersController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Get()
  list(@CurrentUser() buyer: AuthUser, @Query() query: Fields) {
    return this.orders.list(buyer.id, query);
  }

  @Post()
  @UseGuards(SameOriginGuard)
  @ApiBody({ schema: { type: 'object', required: ['photoIds', 'idempotencyKey', 'expectedTotalIdr'], properties: {
    photoIds: { type: 'array', minItems: 1, maxItems: maxOrderPhotos, items: { type: 'string', format: 'uuid' } },
    idempotencyKey: { type: 'string', format: 'uuid' }, expectedTotalIdr: { type: 'integer', minimum: 1 },
  } } })
  create(@CurrentUser() buyer: AuthUser, @Body() input: unknown) {
    return this.orders.create(buyer.id, input);
  }

  @Get(':id')
  get(@CurrentUser() buyer: AuthUser, @Param('id') id: string) {
    return this.orders.get(buyer.id, id);
  }

  @Post(':id/refresh')
  @HttpCode(200)
  @UseGuards(SameOriginGuard)
  refresh(@CurrentUser() buyer: AuthUser, @Param('id') id: string) {
    return this.orders.refresh(buyer.id, id);
  }
}

@ApiTags('payments')
@Controller('payments')
class MidtransWebhookController {
  constructor(@Inject(OrdersService) private readonly orders: OrdersService) {}

  @Post('midtrans')
  @HttpCode(200)
  async receive(@Body() input: unknown) {
    await this.orders.notify(input);
    return { status: 'ok' };
  }
}

@Module({
  imports: [DatabaseModule, AuthModule],
  controllers: [OrderConfigController, OrdersController, MidtransWebhookController],
  providers: [MidtransService, OrdersService],
})
export class OrdersModule {}
