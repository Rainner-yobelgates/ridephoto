import {
  createParamDecorator, ForbiddenException, Inject, Injectable, SetMetadata, UnauthorizedException,
  type CanActivate, type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { IncomingHttpHeaders, ServerResponse } from 'node:http';
import type { PhotographerStatus, UserRole } from '../generated/prisma/enums';
import { AuthService } from './auth.service';
import { readSessionToken } from './session';

export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  photographer: { status: PhotographerStatus } | null;
};

export type AuthRequest = {
  headers: IncomingHttpHeaders;
  protocol: string;
  ip?: string;
  socket: { remoteAddress?: string };
  user?: AuthUser;
};

export const privateCacheControl = 'private, no-store';

const roleKey = Symbol('roles');
export const Roles = (...roles: UserRole[]) => SetMetadata(roleKey, roles);

export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthRequest>().user,
);

@Injectable()
export class SessionGuard implements CanActivate {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthRequest>();
    http.getResponse<Pick<ServerResponse, 'setHeader'>>().setHeader('Cache-Control', privateCacheControl);
    const user = await this.auth.sessionUser(readSessionToken(request.headers.cookie));
    if (!user) throw new UnauthorizedException('Sign in to continue');
    request.user = user;
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<UserRole[]>(roleKey, [context.getHandler(), context.getClass()]);
    if (!roles) return true;

    const { user } = context.switchToHttp().getRequest<AuthRequest>();
    return !!user && roles.includes(user.role);
  }
}

@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { protocol, headers } = context.switchToHttp().getRequest<AuthRequest>();
    const configured = process.env.AUTH_ORIGIN;
    const url = URL.parse(configured || `${protocol}://${headers.host ?? ''}`);
    const valid = url && ['http:', 'https:'].includes(url.protocol) && url.pathname === '/' &&
      !url.username && !url.password && !url.search && !url.hash &&
      headers.origin === url.origin;
    if (!valid) throw new ForbiddenException('Request origin is not allowed');
    return true;
  }
}
