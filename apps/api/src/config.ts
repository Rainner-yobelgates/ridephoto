export function readDatabaseUrl(env = process.env): string {
  const value = env.DATABASE_URL ?? '';
  const url = URL.parse(value);
  if (!url?.hostname || !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('DATABASE_URL must specify a PostgreSQL host');
  }
  return value;
}

export function readRedisConnection(env = process.env) {
  const value = env.REDIS_URL;
  if (!value || !URL.canParse(value)) throw new Error('REDIS_URL must be a Redis URL');
  const url = new URL(value);
  if (!['redis:', 'rediss:'].includes(url.protocol) || !url.hostname || !/^\/?\d*$/.test(url.pathname)) {
    throw new Error('REDIS_URL must specify a Redis host and optional database number');
  }
  return {
    host: url.hostname.replace(/^\[|\]$/g, ''),
    port: url.port ? Number(url.port) : 6379,
    username: decodeURIComponent(url.username) || undefined,
    password: decodeURIComponent(url.password) || undefined,
    db: Number(url.pathname.slice(1) || 0),
    tls: url.protocol === 'rediss:' ? {} : undefined,
    connectTimeout: 2000,
  };
}

export function readPort(env = process.env): number {
  const value = env.PORT ?? '3001';
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) throw new Error('PORT must be 1–65535');
  return port;
}
