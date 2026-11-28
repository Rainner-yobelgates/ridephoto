import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { readRedisConnection } from '../config';
import { PrismaService } from '../database/prisma.service';

@Injectable()
export class DependenciesService implements OnModuleDestroy {
  private readonly redis = new Redis({
    ...readRedisConnection(),
    enableOfflineQueue: false,
    maxRetriesPerRequest: 0,
    commandTimeout: 2000,
  });

  constructor(@Inject(PrismaService) private readonly database: PrismaService) {
    this.redis.on('error', () => {
      // Readiness reports failures without logging connection details on every retry.
    });
  }

  async checkDatabase(): Promise<void> {
    const [row] = await this.database.$queryRaw<{ distance: number }[]>`
      SELECT '[1,0]'::vector <-> '[1,0]'::vector AS distance
    `;
    if (row?.distance !== 0) throw new Error('Vector probe failed');
  }

  async checkRedis(): Promise<void> {
    if ((await this.redis.ping()) !== 'PONG') throw new Error('Redis probe failed');
  }

  onModuleDestroy() {
    this.redis.disconnect();
  }
}
