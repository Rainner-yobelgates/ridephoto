import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { PhotographerStatus, UserRole } from '../generated/prisma/enums';
import { hashPassword } from './password';

const accounts = [
  { email: 'admin@ridephoto.test', displayName: 'Admin Demo', role: UserRole.ADMIN },
  { email: 'fotografer@ridephoto.test', displayName: 'Fotografer Demo', role: UserRole.PHOTOGRAPHER },
  { email: 'rider@ridephoto.test', displayName: 'Rider Demo', role: UserRole.RIDER },
];

async function main() {
  const configuredOrigin = process.env.AUTH_ORIGIN;
  const origin = configuredOrigin ? URL.parse(configuredOrigin) : null;
  if (process.env.AUTH_COOKIE_SECURE === 'true' ||
      (configuredOrigin && (!origin || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) {
    console.error('Demo account seed is for local development only.');
    process.exitCode = 1;
    return;
  }

  const database = new PrismaService();
  try {
    const results = await database.$transaction(async tx => {
      const output: string[] = [];
      for (const account of accounts) {
        const existing = await tx.user.findUnique({ where: { email: account.email }, select: { role: true } });
        if (existing) {
          if (existing.role !== account.role) throw new Error('Demo email is in use by another role');
          output.push(`${account.email} already exists (password unchanged).`);
          continue;
        }

        const password = randomBytes(18).toString('base64url');
        await tx.user.create({
          data: {
            ...account,
            passwordHash: await hashPassword(password),
            photographer: account.role === UserRole.PHOTOGRAPHER
              ? { create: { status: PhotographerStatus.VERIFIED } }
              : undefined,
          },
        });
        output.push(`${account.email}  ${password}`);
      }
      return output;
    });
    console.log(results.join('\n'));
  } finally {
    await database.$disconnect();
  }
}

void main().catch(() => {
  console.error('Demo account seed failed. Check the database, migrations, and whether the demo emails are already in use.');
  process.exitCode = 1;
});
