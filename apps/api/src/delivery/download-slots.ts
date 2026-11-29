import { HttpException, Injectable, Logger, ServiceUnavailableException, type OnModuleDestroy } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { readRedisConnection } from '../config';

export const transferDeadlineMs = 120_000;
const leaseMs = transferDeadlineMs + 10_000;

// Redis time and one atomic claim keep quotas consistent across API replicas.
const claim = `
  local time = redis.call('TIME')
  local now = time[1] * 1000 + math.floor(time[2] / 1000)
  for i = 1, 2 do
    redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now)
    if redis.call('ZCARD', KEYS[i]) >= tonumber(ARGV[i]) then return 0 end
  end
  for i = 1, 2 do
    redis.call('ZADD', KEYS[i], now + tonumber(ARGV[3]), ARGV[4])
    redis.call('PEXPIRE', KEYS[i], ARGV[3])
  end
  return 1`;

function limit(value: string | undefined, fallback: number) {
  if (!value) return fallback;
  if (!/^[1-9]\d{0,3}$/.test(value)) throw new Error('Invalid HD download concurrency limit');
  return Number(value);
}

@Injectable()
export class DownloadSlots implements OnModuleDestroy {
  private readonly logger = new Logger(DownloadSlots.name);
  private readonly globalLimit = limit(process.env.HD_DOWNLOAD_GLOBAL_LIMIT, 8);
  private readonly buyerLimit = limit(process.env.HD_DOWNLOAD_ACCOUNT_LIMIT, 2);
  private redis?: Redis;

  async acquire(buyerId: string) {
    const all = 'ridephoto:{hd}:active';
    const buyer = `ridephoto:{hd}:buyer:${buyerId}`;
    const token = randomUUID();
    if (!this.redis) {
      this.redis = new Redis({ ...readRedisConnection(), commandTimeout: 2000, maxRetriesPerRequest: 0 });
      this.redis.on('error', () => this.logger.warn('Download quota connection unavailable'));
    }
    const redis = this.redis;
    const acquired = await redis.eval(claim, 2, all, buyer, this.globalLimit, this.buyerLimit, leaseMs, token)
      .catch(() => { throw new ServiceUnavailableException('Download capacity is temporarily unavailable'); });
    if (!acquired) throw new HttpException({ code: 'DOWNLOAD_BUSY', message: 'Please retry your download shortly' }, 429);
    return async () => {
      await redis.multi().zrem(all, token).zrem(buyer, token).exec()
        .catch(() => this.logger.warn('Download slot will expire automatically'));
    };
  }

  onModuleDestroy() { this.redis?.disconnect(); }
}
