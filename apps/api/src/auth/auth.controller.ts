import {
  Body, Controller, Get, Header, HttpCode, HttpStatus, Inject, Param, Patch, Post, Query, Req, Res, UseGuards,
} from '@nestjs/common';
import {
  ApiBody, ApiCookieAuth, ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiQuery, ApiResponse, ApiTags,
} from '@nestjs/swagger';
import type { ServerResponse } from 'node:http';
import { UserRole } from '../generated/prisma/enums';
import {
  CurrentUser, Roles, RolesGuard, SameOriginGuard, SessionGuard, privateCacheControl, type AuthRequest, type AuthUser,
} from './access';
import { AuthRateLimiter } from './auth-rate-limiter';
import {
  AuthUserDto, LoginDto, PhotographerItemDto, PhotographerPageDto, RegisterDto, ReviewPhotographerDto, loginInput,
  paginationInput, registerInput, reviewInput,
} from './auth.dto';
import { AuthService } from './auth.service';
import { cookieHeader, readSessionToken, sessionCookie } from './session';

type ResponseHeaders = Pick<ServerResponse, 'setHeader'>;

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(AuthRateLimiter) private readonly limiter: AuthRateLimiter,
  ) {}

  @Post('register')
  @UseGuards(SameOriginGuard)
  @Header('Cache-Control', privateCacheControl)
  @ApiBody({ type: RegisterDto })
  @ApiCreatedResponse({ type: AuthUserDto })
  @ApiResponse({ status: 409, description: 'Email is already registered' })
  @ApiResponse({ status: 429, description: 'Too many registration attempts' })
  async register(@Body() body: unknown, @Req() request: AuthRequest, @Res({ passthrough: true }) response: ResponseHeaders) {
    await this.limiter.check('register', request.ip ?? request.socket.remoteAddress ?? 'unknown');
    const { user, token } = await this.auth.register(registerInput(body));
    response.setHeader('Set-Cookie', cookieHeader(token));
    return user;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SameOriginGuard)
  @Header('Cache-Control', privateCacheControl)
  @ApiBody({ type: LoginDto })
  @ApiOkResponse({ type: AuthUserDto })
  @ApiResponse({ status: 401, description: 'Incorrect email or password' })
  @ApiResponse({ status: 429, description: 'Too many login attempts' })
  async login(@Body() body: unknown, @Req() request: AuthRequest, @Res({ passthrough: true }) response: ResponseHeaders) {
    await this.limiter.check('login', request.ip ?? request.socket.remoteAddress ?? 'unknown');
    const { user, token } = await this.auth.login(loginInput(body));
    response.setHeader('Set-Cookie', cookieHeader(token));
    return user;
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @ApiCookieAuth(sessionCookie)
  @ApiOkResponse({ type: AuthUserDto })
  @ApiResponse({ status: 401, description: 'Session missing or expired' })
  me(@CurrentUser() user: AuthUser) {
    return user;
  }

  @Post('logout')
  @UseGuards(SameOriginGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  @Header('Cache-Control', privateCacheControl)
  @ApiCookieAuth(sessionCookie)
  @ApiNoContentResponse({ description: 'Session revoked and cookie cleared' })
  async logout(@Req() request: AuthRequest, @Res({ passthrough: true }) response: ResponseHeaders) {
    await this.auth.logout(readSessionToken(request.headers.cookie));
    response.setHeader('Set-Cookie', cookieHeader(''));
  }
}

@ApiTags('Photographer review')
@ApiCookieAuth(sessionCookie)
@Controller('admin/photographers')
@UseGuards(SessionGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class PhotographerAdminController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Get()
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1, default: 1 } })
  @ApiQuery({ name: 'limit', required: false, schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } })
  @ApiOkResponse({ type: PhotographerPageDto })
  @ApiResponse({ status: 403, description: 'Admin access required' })
  list(@Query('page') rawPage: unknown, @Query('limit') rawLimit: unknown) {
    const { page, limit } = paginationInput(rawPage, rawLimit);
    return this.auth.listPhotographers(page, limit);
  }

  @Patch(':id')
  @UseGuards(SameOriginGuard)
  @ApiBody({ type: ReviewPhotographerDto })
  @ApiOkResponse({ type: PhotographerItemDto })
  @ApiResponse({ status: 403, description: 'Admin access and same-origin request required' })
  @ApiResponse({ status: 404, description: 'Photographer profile not found' })
  review(@CurrentUser() actor: AuthUser, @Param('id') id: string, @Body() body: unknown) {
    return this.auth.reviewPhotographer(actor.id, id, reviewInput(body).status);
  }
}
