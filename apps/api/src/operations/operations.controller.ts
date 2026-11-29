import { Body, Controller, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import { PagedQuery } from '../catalog/catalog.openapi';
import type { Fields } from '../catalog/validation';
import { maxPayoutIdr, maxReferenceLength, OperationsService, referencePattern } from './operations.service';

@Controller('photographer/payouts')
@UseGuards(SessionGuard, RolesGuard)
@Roles('PHOTOGRAPHER')
@ApiCookieAuth('ridephoto_session')
@ApiTags('Photographer payouts')
export class PhotographerPayoutController {
  constructor(@Inject(OperationsService) private readonly operations: OperationsService) {}

  @Get()
  @PagedQuery()
  list(@CurrentUser() user: AuthUser, @Query() query: Fields) {
    return this.operations.photographerPayouts(user.id, query);
  }

  @Post()
  @UseGuards(SameOriginGuard)
  @ApiBody({ schema: {
    type: 'object', required: ['amountIdr'], properties: { amountIdr: { type: 'integer', minimum: 1, maximum: maxPayoutIdr } },
  } })
  request(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.operations.requestPayout(user.id, input);
  }
}

@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@Roles('ADMIN')
@ApiCookieAuth('ridephoto_session')
@ApiTags('Admin operations')
export class AdminOperationsController {
  constructor(@Inject(OperationsService) private readonly operations: OperationsService) {}

  @Get('operations')
  overview() {
    return this.operations.overview();
  }

  @Get('payouts')
  @PagedQuery()
  payouts(@Query() query: Fields) {
    return this.operations.adminPayouts(query);
  }

  @Patch('payouts/:id')
  @UseGuards(SameOriginGuard)
  @ApiOperation({ summary: 'Record a verified external transfer or reject a payout request' })
  @ApiBody({ schema: {
    type: 'object', required: ['status'], properties: {
      status: { type: 'string', enum: ['PAID', 'REJECTED'] },
      externalReference: { type: 'string', maxLength: maxReferenceLength, pattern: referencePattern.source, description: 'Required when marking a payout PAID.' },
    },
  } })
  review(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: unknown) {
    return this.operations.reviewPayout(user.id, id, input);
  }
}
