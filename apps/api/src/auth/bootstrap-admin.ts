import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '../generated/prisma/client';
import { UserRole } from '../generated/prisma/enums';
import { newAccountInput } from './auth.dto';
import { hashPassword } from './password';

class AdminEmailConflict extends Error {
  constructor() {
    super('Admin email is already in use by a non-admin account');
  }
}

export async function bootstrapAdmin(database: PrismaService, input: unknown): Promise<'created' | 'exists'> {
  const { email, password, displayName } = newAccountInput(input);
  const passwordHash = await hashPassword(password);
  try {
    await database.user.create({ data: { email, passwordHash, displayName, role: UserRole.ADMIN } });
    return 'created';
  } catch (error) {
    if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error;
    const user = await database.user.findUnique({ where: { email }, select: { role: true } });
    if (user?.role !== UserRole.ADMIN) throw new AdminEmailConflict();
    return 'exists';
  }
}

async function main() {
  const database = new PrismaService();
  try {
    const result = await bootstrapAdmin(database, {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      displayName: process.env.ADMIN_DISPLAY_NAME,
    });
    console.log(result === 'created' ? 'Admin account created.' : 'Admin account already exists.');
  } finally {
    await database.$disconnect();
  }
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    if (error instanceof AdminEmailConflict) console.error(error.message);
    else if (error instanceof BadRequestException) console.error('Check ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_DISPLAY_NAME.');
    else console.error('Admin bootstrap failed. Check database configuration and migration status.');
    process.exitCode = 1;
  });
}
