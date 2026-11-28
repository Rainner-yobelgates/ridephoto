import { ConflictException, Inject, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { PhotographerStatus, UserRole } from '../generated/prisma/enums';
import type { AuthUser } from './access';
import type { LoginDto, RegisterDto, ReviewPhotographerDto } from './auth.dto';
import { hashPassword, verifyPassword } from './password';
import { createSession, hashSessionToken } from './session';

const accountFields = { id: true, email: true, displayName: true } as const;
const authUserFields = {
  ...accountFields,
  role: true,
  photographer: { select: { status: true } },
} as const;
const photographerFields = {
  id: true,
  status: true,
  user: { select: accountFields },
} as const;

function sessionData(session: ReturnType<typeof createSession>) {
  return { tokenHash: session.tokenHash, expiresAt: session.expiresAt };
}

@Injectable()
export class AuthService {
  constructor(@Inject(PrismaService) private readonly database: PrismaService) {}

  async register(input: RegisterDto): Promise<{ user: AuthUser; token: string }> {
    const passwordHash = await hashPassword(input.password);
    const session = createSession();
    try {
      const user = await this.database.user.create({
        data: {
          email: input.email,
          displayName: input.displayName,
          passwordHash,
          role: input.role,
          photographer: input.role === UserRole.PHOTOGRAPHER
            ? { create: { status: PhotographerStatus.PENDING } }
            : undefined,
          sessions: { create: sessionData(session) },
        },
        select: authUserFields,
      });
      return { user, token: session.token };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An account already uses this email address');
      }
      throw error;
    }
  }

  async login(input: LoginDto): Promise<{ user: AuthUser; token: string }> {
    const account = await this.database.user.findUnique({
      where: { email: input.email },
      select: { ...authUserFields, passwordHash: true },
    });
    if (!(await verifyPassword(input.password, account?.passwordHash)) || !account) {
      throw new UnauthorizedException('Incorrect email or password');
    }
    const { id, email, displayName, role, photographer } = account;
    const user = { id, email, displayName, role, photographer };
    const session = createSession();
    await this.database.authSession.create({ data: { ...sessionData(session), userId: user.id } });
    return { user, token: session.token };
  }

  async sessionUser(token: string | undefined): Promise<AuthUser | null> {
    if (!token) return null;
    const session = await this.database.authSession.findUnique({
      where: { tokenHash: hashSessionToken(token), expiresAt: { gt: new Date() } },
      select: { user: { select: authUserFields } },
    });
    return session?.user ?? null;
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await this.database.authSession.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
  }

  async listPhotographers(page: number, limit: number) {
    const [items, total] = await this.database.$transaction([
      this.database.photographerProfile.findMany({
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        select: photographerFields,
      }),
      this.database.photographerProfile.count(),
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
    return { items, page, limit, total };
  }

  async reviewPhotographer(actorId: string, id: string, status: ReviewPhotographerDto['status']) {
    try {
      return await this.database.$transaction(async transaction => {
        const profile = await transaction.photographerProfile.update({
          where: { id },
          data: { status },
          select: photographerFields,
        });
        await transaction.auditLog.create({
          data: { actorId, action: 'PHOTOGRAPHER_REVIEW', targetId: id, metadata: { status } },
        });
        return profile;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundException('Photographer profile not found');
      }
      throw error;
    }
  }
}
