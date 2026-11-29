import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { createHash } from 'node:crypto';
import Redis from 'ioredis';
import { readRedisConnection } from '../config';
import { DriveAccessError } from './drive-client';

export const oauthNoncePattern = /^[A-Za-z0-9_-]{43}$/;
type OAuthState = { revision: string; verifier: string };

function stateKey(userId: string, state: string): string {
  const digest = createHash('sha256').update(JSON.stringify([userId, state])).digest('hex');
  return `ridephoto:drive:state:${digest}`;
}

@Injectable()
export class DriveOAuthState implements OnModuleDestroy {
  private redis?: Redis;

  private client(): Redis {
    if (!this.redis) {
      this.redis = new Redis({
        ...readRedisConnection(),
        maxRetriesPerRequest: 0,
        commandTimeout: 2000,
      });
      this.redis.on('error', () => {
        // Redis details can contain connection credentials.
      });
    }
    return this.redis;
  }

  async save(userId: string, state: string, entry: OAuthState): Promise<void> {
    try {
      await this.client().set(stateKey(userId, state), JSON.stringify(entry), 'EX', 600);
    } catch {
      throw new DriveAccessError('DRIVE_TEMPORARY');
    }
  }

  async consume(userId: string, state: string): Promise<OAuthState | undefined> {
    try {
      const value = await this.client().getdel(stateKey(userId, state));
      if (!value) return undefined;
      const entry = JSON.parse(value) as Partial<OAuthState>;
      if (typeof entry.revision !== 'string' || typeof entry.verifier !== 'string' ||
          !oauthNoncePattern.test(entry.verifier)) throw new Error('Invalid OAuth attempt');
      return { revision: entry.revision, verifier: entry.verifier };
    } catch {
      throw new DriveAccessError('DRIVE_TEMPORARY');
    }
  }

  onModuleDestroy(): void {
    this.redis?.disconnect();
  }
}
