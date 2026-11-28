import { ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client';

export async function requireVerifiedPhotographer(db: Prisma.TransactionClient, userId: string): Promise<void> {
  const profile = await db.photographerProfile.findUnique({ where: { userId }, select: { status: true } });
  if (profile?.status !== 'VERIFIED') throw new ForbiddenException('Photographer verification is required');
}
