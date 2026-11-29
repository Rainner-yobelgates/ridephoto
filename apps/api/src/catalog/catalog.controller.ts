import { Body, Controller, Get, Inject, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, type AuthUser } from '../auth/access';
import {
  CreateEventBody, CreateLocationBody, CreateProposalBody, CreateSessionBody, LocationQuery,
  PagedQuery, ReviewProposalBody, ScheduleQuery, SetLocationStatusBody,
} from './catalog.openapi';
import { CatalogService } from './catalog.service';
import { ScheduleService } from './schedule.service';
import type { Fields } from './validation';

@Controller()
@ApiTags('Catalog')
export class CatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
  ) {}

  @Get('locations')
  @LocationQuery()
  locations(@Query() query: Fields) {
    return this.catalog.locations(query, false);
  }

  @Get('sessions')
  @ScheduleQuery()
  sessions(@Query() query: Fields) {
    return this.schedule.sessions(query, 'public');
  }

  @Get('events')
  @UseGuards(SessionGuard, RolesGuard)
  @Roles('PHOTOGRAPHER')
  @ApiCookieAuth('ridephoto_session')
  @ScheduleQuery()
  events(@CurrentUser() user: AuthUser, @Query() query: Fields) {
    return this.schedule.events(query, user.id);
  }
}

@Controller()
@UseGuards(SessionGuard, RolesGuard)
@Roles('PHOTOGRAPHER')
@ApiTags('Photographer catalog')
@ApiCookieAuth('ridephoto_session')
export class PhotographerCatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
  ) {}

  @Get('location-proposals')
  @PagedQuery()
  proposals(@CurrentUser() user: AuthUser, @Query() query: Fields) {
    return this.catalog.proposals(query, user.id);
  }

  @Post('location-proposals')
  @UseGuards(SameOriginGuard)
  @CreateProposalBody()
  propose(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.catalog.createProposal(user.id, input);
  }

  @Get('photographer/sessions')
  @ScheduleQuery()
  sessions(@CurrentUser() user: AuthUser, @Query() query: Fields) {
    return this.schedule.sessions(query, { photographerId: user.id });
  }

  @Post('photographer/sessions')
  @UseGuards(SameOriginGuard)
  @CreateSessionBody()
  createSession(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.schedule.createSession(user, input);
  }
}

@Controller('admin')
@UseGuards(SessionGuard, RolesGuard)
@Roles('ADMIN')
@ApiTags('Admin catalog')
@ApiCookieAuth('ridephoto_session')
export class AdminCatalogController {
  constructor(
    @Inject(CatalogService) private readonly catalog: CatalogService,
    @Inject(ScheduleService) private readonly schedule: ScheduleService,
  ) {}

  @Get('locations')
  @LocationQuery()
  locations(@Query() query: Fields) {
    return this.catalog.locations(query, true);
  }

  @Post('locations')
  @UseGuards(SameOriginGuard)
  @CreateLocationBody()
  createLocation(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.catalog.createLocation(user.id, input);
  }

  @Patch('locations/:id')
  @UseGuards(SameOriginGuard)
  @SetLocationStatusBody()
  updateLocation(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: unknown) {
    return this.catalog.updateLocationStatus(user.id, id, input);
  }

  @Get('location-proposals')
  @PagedQuery()
  proposals(@Query() query: Fields) {
    return this.catalog.proposals(query);
  }

  @Patch('location-proposals/:id')
  @UseGuards(SameOriginGuard)
  @ReviewProposalBody()
  reviewProposal(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() input: unknown) {
    return this.catalog.reviewProposal(user.id, id, input);
  }

  @Get('sessions')
  @ScheduleQuery()
  sessions(@Query() query: Fields) {
    return this.schedule.sessions(query, 'admin');
  }

  @Get('events')
  @ScheduleQuery()
  events(@Query() query: Fields) {
    return this.schedule.events(query);
  }

  @Post('events')
  @UseGuards(SameOriginGuard)
  @CreateEventBody()
  createEvent(@CurrentUser() user: AuthUser, @Body() input: unknown) {
    return this.schedule.createEvent(user.id, input);
  }
}
