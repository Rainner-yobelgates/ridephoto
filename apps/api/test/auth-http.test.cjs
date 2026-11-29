require('reflect-metadata');
const { createHash, randomUUID } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('auth over HTTP enforces role, origin, revocation, audit and Redis throttling', {
  skip: !process.env.TEST_DATABASE_URL || !process.env.REDIS_URL,
}, async t => {
  const { Test } = require('@nestjs/testing');
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { AuthModule } = require('../dist/auth/auth.module');
  const { bootstrapAdmin } = require('../dist/auth/bootstrap-admin');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  const { PrismaService } = require('../dist/database/prisma.service');
  const { configureHttp } = require('../dist/http');
  const database = new PrismaClient({ adapter: new PrismaPg({
    connectionString: process.env.TEST_APP_DATABASE_URL ?? process.env.TEST_DATABASE_URL,
  }) });
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }) });
  const slug = randomUUID();
  const ownerEmail = `admin-${slug}@example.test`;
  const photographerEmail = `photo-${slug}@example.test`;
  const password = randomUUID();
  t.after(async () => {
    try {
      await owner.auditLog.deleteMany({ where: { actor: { email: ownerEmail } } });
      await owner.user.deleteMany({ where: { email: { in: [ownerEmail, photographerEmail] } } });
    } finally {
      await Promise.all([database.$disconnect(), owner.$disconnect()]);
    }
  });

  await bootstrapAdmin(database, { email: ownerEmail, password, displayName: 'Admin' });
  const module = await Test.createTestingModule({ imports: [AuthModule] })
    .overrideProvider(PrismaService).useValue(database).compile();
  const app = module.createNestApplication({ logger: false });
  process.env.AUTH_TRUST_PROXY_IP = '127.0.0.1';
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = await app.getUrl();
  const origin = new URL(process.env.AUTH_ORIGIN || base).origin;
  const ip = `2001:db8:${slug.split('-')[0].slice(0, 4)}:${slug.split('-')[1]}::1`;
  const request = (path, { method = 'GET', body, cookie, from = origin, clientIp = ip } = {}) => fetch(base + '/v1' + path, {
    method,
    headers: {
      ...(method === 'GET' ? {} : { Origin: from }),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
      'X-Forwarded-For': clientIp,
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  assert.equal((await request('/auth/me')).status, 401);
  const enrollment = { email: photographerEmail, displayName: 'Photographer', password, role: 'PHOTOGRAPHER' };
  assert.equal((await request('/auth/register', { method: 'POST', body: enrollment, from: 'https://cross-site.example' })).status, 403);
  assert.equal((await request('/auth/register', { method: 'POST', body: { ...enrollment, role: 'ADMIN' } })).status, 400);
  const registered = await request('/auth/register', { method: 'POST', body: enrollment });
  assert.equal(registered.status, 201);
  assert.equal(registered.headers.get('cache-control'), 'private, no-store');
  const cookie = registered.headers.get('set-cookie').split(';')[0];
  const tokenHash = createHash('sha256').update(cookie.slice('ridephoto_session='.length)).digest('hex');
  const photographer = await registered.json();
  assert.deepEqual(photographer, {
    id: photographer.id, email: photographerEmail, displayName: 'Photographer', role: 'PHOTOGRAPHER',
    photographer: { status: 'PENDING' },
  });
  assert.equal(await database.authSession.count({ where: { tokenHash, userId: photographer.id } }), 1);
  assert.equal((await request('/auth/register', { method: 'POST', body: enrollment })).status, 409);
  assert.equal((await request('/admin/photographers', { cookie })).status, 403);

  const signIn = await request('/auth/login', { method: 'POST', body: { email: ownerEmail, password } });
  assert.equal(signIn.status, 200);
  const adminCookie = signIn.headers.get('set-cookie').split(';')[0];
  const admin = await signIn.json();
  const listed = await request('/admin/photographers?page=1&limit=100', { cookie: adminCookie });
  assert.equal(listed.status, 200);
  const { items, page, limit, total } = await listed.json();
  assert.ok(total >= 1);
  assert.equal(page, 1);
  assert.equal(limit, 100);
  const profile = items.find(item => item.user.id === photographer.id);
  assert.deepEqual(profile, {
    id: profile.id, status: 'PENDING', user: { id: photographer.id, email: photographerEmail, displayName: 'Photographer' },
  });
  assert.equal((await request('/admin/photographers/' + profile.id, {
    method: 'PATCH', cookie: adminCookie, body: { status: 'REJECTED' }, from: 'https://cross-site.example',
  })).status, 403);
  assert.equal((await request('/admin/photographers/' + profile.id, {
    method: 'PATCH', cookie, body: { status: 'VERIFIED' },
  })).status, 403);
  const review = await request('/admin/photographers/' + profile.id, {
    method: 'PATCH', cookie: adminCookie, body: { status: 'VERIFIED' },
  });
  assert.equal(review.status, 200);
  assert.deepEqual(await review.json(), { ...profile, status: 'VERIFIED' });
  const audit = await database.auditLog.findFirst({ where: { actorId: admin.id, targetId: profile.id } });
  assert.equal(audit.action, 'PHOTOGRAPHER_REVIEW');
  assert.deepEqual(audit.metadata, { status: 'VERIFIED' });
  const me = await request('/auth/me', { cookie });
  assert.equal(me.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual((await me.json()).photographer, { status: 'VERIFIED' });

  const logout = await request('/auth/logout', { method: 'POST', cookie });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie'), /^ridephoto_session=;.*Max-Age=0/);
  assert.equal((await request('/auth/me', { cookie })).status, 401);
  assert.equal(await database.authSession.count({ where: { tokenHash } }), 0);

  const attempt = () => request('/auth/register', { method: 'POST', body: {} });
  assert.equal((await attempt()).status, 400);
  assert.equal((await attempt()).status, 400);
  assert.equal((await attempt()).status, 429);

  const invalidLogin = () => request('/auth/login', { method: 'POST', body: {} });
  for (let i = 0; i < 9; i++) assert.equal((await invalidLogin()).status, 400);
  assert.equal((await invalidLogin()).status, 429);
  assert.equal((await request('/auth/login', { method: 'POST', body: {}, clientIp: ip.replace(/::1$/, '::2') })).status, 400);
});
