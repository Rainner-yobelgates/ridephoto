import { HttpException, HttpStatus, Injectable, ServiceUnavailableException, type OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';
import { readRedisConnection } from '../config';

const limits = {
  login: { requests: 10, milliseconds: 5 * 60 * 1000 },
  register: { requests: 5, milliseconds: 60 * 60 * 1000 },
};

const increment = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
return count
`;

@Injectable()
export class AuthRateLimiter implements OnModuleDestroy {
  private redis?: Redis;

  private client(): Redis {
    if (!this.redis) {
      this.redis = new Redis({
        ...readRedisConnection(),
        maxRetriesPerRequest: 0,
        commandTimeout: 2000,
      });
      this.redis.on('error', () => {
        // The request receives an availability error without exposing Redis details.
      });
    }
    return this.redis;
  }

  async check(action: keyof typeof limits, address: string): Promise<void> {
    const limit = limits[action];
    let count: unknown;
    try {
      count = await this.client().eval(increment, 1, `ridephoto:auth:${action}:${address}`, limit.milliseconds);
    } catch {
      throw new ServiceUnavailableException('Authentication temporarily unavailable');
    }
    if (typeof count !== 'number') throw new ServiceUnavailableException('Authentication temporarily unavailable');
    if (count > limit.requests) throw new HttpException('Too many attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }

  onModuleDestroy(): void {
    this.redis?.disconnect();
  }
}
