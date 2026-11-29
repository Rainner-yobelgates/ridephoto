import {
  HttpException, HttpStatus, Inject, Injectable, ServiceUnavailableException,
  type CanActivate, type ExecutionContext, type OnModuleDestroy,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import Redis from 'ioredis';
import { readRedisConnection } from '../config';
import { InferenceService } from '../inference/inference.service';
import { visualSearchUnavailable } from './gallery.service';

const windowSeconds = 60;
const perAddressLimit = 10;
const sharedLimit = 60;
const prefix = 'ridephoto:gallery:{search}';

const admit = `
local function increment(key, seconds)
  local count = redis.call('INCR', key)
  if count == 1 then
    redis.call('EXPIRE', key, seconds)
  end
  return count
end
if increment(KEYS[1], ARGV[1]) > tonumber(ARGV[2]) then
  return 0
end
if increment(KEYS[2], ARGV[1]) > tonumber(ARGV[3]) then
  return 0
end
return 1
`;

@Injectable()
export class VisualSearchGuard implements CanActivate, OnModuleDestroy {
  private redis?: Redis;

  constructor(@Inject(InferenceService) private readonly inference: InferenceService) {}

  private client() {
    if (!this.redis) {
      this.redis = new Redis({ ...readRedisConnection(), maxRetriesPerRequest: 0, commandTimeout: 2000 });
      this.redis.on('error', () => {
        // Return an availability error without exposing Redis details.
      });
    }
    return this.redis;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.inference.model()) throw new ServiceUnavailableException(visualSearchUnavailable);
    const http = context.switchToHttp();
    const request = http.getRequest<{ ip?: string; socket: { remoteAddress?: string } }>();
    const address = request.ip ?? request.socket.remoteAddress ?? 'unknown';
    const key = createHash('sha256').update(address).digest('hex');
    let allowed: unknown;
    try {
      allowed = await this.client().eval(admit, 2, `${prefix}:${key}`, `${prefix}:shared`, windowSeconds, perAddressLimit, sharedLimit);
    } catch {
      throw new ServiceUnavailableException(visualSearchUnavailable);
    }
    if (allowed === 0) {
      http.getResponse<ServerResponse>().setHeader('Retry-After', windowSeconds);
      throw new HttpException('Too many searches. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
    }
    if (allowed !== 1) throw new ServiceUnavailableException(visualSearchUnavailable);
    return true;
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }
}
