const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');

test('password hashes are salted and only verify the original password', async () => {
  const { hashPassword, verifyPassword } = require('../dist/auth/password');
  const password = 'fixture-unique-password';
  const first = await hashPassword(password);
  const second = await hashPassword(password);
  assert.notEqual(first, second);
  assert.equal(first.includes(password), false);
  assert.equal(await verifyPassword(password, first), true);
  assert.equal(await verifyPassword('incorrect password', first), false);
  assert.equal(await verifyPassword(password), false);
});

test('session cookies expire after seven days and can be cleared', () => {
  const { cookieHeader, createSession, readSessionToken } = require('../dist/auth/session');
  const { token, tokenHash, expiresAt } = createSession(new Date('2026-11-28T00:00:00Z'));
  assert.equal(expiresAt.toISOString(), '2026-12-05T00:00:00.000Z');
  assert.equal(tokenHash, createHash('sha256').update(token).digest('hex'));
  assert.notEqual(token, tokenHash);
  const cookie = cookieHeader(token, {});
  assert.match(cookie, /^ridephoto_session=[A-Za-z0-9_-]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800; Secure$/);
  assert.equal(readSessionToken(cookie.split(';')[0]), token);
  assert.equal(readSessionToken('ridephoto_session=%24malformed'), undefined);
  assert.equal(readSessionToken(`ridephoto_session=${token}; ridephoto_session=${token}`), undefined);
  assert.equal(cookieHeader('', { AUTH_COOKIE_SECURE: 'false' }), 'ridephoto_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  assert.equal(cookieHeader(token, { NODE_ENV: 'development' }).includes('; Secure'), false);
});

test('public registration normalizes email and refuses admin enrollment', () => {
  const { registerInput } = require('../dist/auth/auth.dto');
  const body = { email: '  Sample@Example.Test ', displayName: ' Sample ', password: 'fixture-unique-password' };
  assert.deepEqual(registerInput({ ...body, role: 'PHOTOGRAPHER' }), {
    email: 'sample@example.test', displayName: 'Sample',
    password: body.password, role: 'PHOTOGRAPHER',
  });
  assert.throws(() => registerInput({ ...body, role: 'ADMIN' }), { status: 400 });
  assert.throws(() => registerInput({ ...body, password: 'short', role: 'RIDER' }), { status: 400 });
});

test('login, registration and review require a matching request origin', () => {
  const { SameOriginGuard } = require('../dist/auth/access');
  const guard = new SameOriginGuard();
  const context = origin => ({
    switchToHttp: () => ({
      getRequest: () => ({ protocol: 'http', headers: { host: 'localhost:8080', origin } }),
    }),
  });
  assert.equal(guard.canActivate(context(new URL(process.env.AUTH_ORIGIN || 'http://localhost:8080').origin)), true);
  assert.throws(() => guard.canActivate(context(undefined)), { status: 403 });
  assert.throws(() => guard.canActivate(context('http://cross-origin.example')), { status: 403 });
});

test('a signed-in request marks the response as private and non-cacheable', async () => {
  const { SessionGuard } = require('../dist/auth/access');
  const user = { id: 'rider', email: 'rider@example.test', displayName: 'Rider', role: 'RIDER', photographer: null };
  const guard = new SessionGuard({ sessionUser: async () => user });
  const request = { headers: {} };
  const headers = new Map();
  const context = {
    switchToHttp: () => ({ getRequest: () => request, getResponse: () => ({ setHeader: headers.set.bind(headers) }) }),
  };
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(request.user, user);
  assert.equal(headers.get('Cache-Control'), 'private, no-store');
});

test('login accepts current credentials and logout invalidates the presented token', async () => {
  const { AuthService } = require('../dist/auth/auth.service');
  const { hashPassword } = require('../dist/auth/password');
  const user = { id: 'rider', email: 'rider@example.test', displayName: 'Rider', role: 'RIDER', photographer: null };
  const password = 'fixture-unique-password';
  const stored = { ...user, passwordHash: await hashPassword(password) };
  const sessions = new Map();
  const auth = new AuthService({
    user: {
      findUnique: async ({ where: { email } }) => email === user.email ? stored : null,
    },
    authSession: {
      create: async ({ data }) => sessions.set(data.tokenHash, data),
      findUnique: async ({ where: { tokenHash, expiresAt } }) => {
        const session = sessions.get(tokenHash);
        return session?.expiresAt > expiresAt.gt && session.userId === user.id ? { user } : null;
      },
      deleteMany: async ({ where: { tokenHash } }) => sessions.delete(tokenHash),
    },
  });
  await assert.rejects(auth.login({ email: user.email, password: 'incorrect password' }), { status: 401 });
  const session = await auth.login({ email: user.email, password });
  assert.deepEqual(session.user, user);
  assert.deepEqual(await auth.sessionUser(session.token), user);
  sessions.values().next().value.expiresAt = new Date(0);
  assert.equal(await auth.sessionUser(session.token), null);
  const fresh = await auth.login({ email: user.email, password });
  await auth.logout(fresh.token);
  assert.equal(await auth.sessionUser(fresh.token), null);
});

test('photographer verification is rolled back when the audit insert fails', async () => {
  const { AuthService } = require('../dist/auth/auth.service');
  const profile = { id: 'profile', status: 'PENDING', user: { id: 'author', email: 'author@example.test', displayName: 'Author' } };
  const auditLogs = [];
  let auditFails = true;
  const auth = new AuthService({
    async $transaction(callback) {
      const changes = { ...profile };
      const rows = [];
      const result = await callback({
        photographerProfile: {
          update: async ({ where: { id }, data }) => {
            assert.equal(id, profile.id);
            return Object.assign(changes, data);
          },
        },
        auditLog: {
          create: async ({ data }) => {
            if (auditFails) throw new Error('database rejected audit write');
            rows.push(data);
          },
        },
      });
      Object.assign(profile, changes);
      auditLogs.push(...rows);
      return result;
    },
  });
  await assert.rejects(auth.reviewPhotographer('admin', profile.id, 'VERIFIED'), /database rejected audit write/);
  assert.equal(profile.status, 'PENDING');
  auditFails = false;
  assert.equal((await auth.reviewPhotographer('admin', profile.id, 'VERIFIED')).status, 'VERIFIED');
  assert.equal(profile.status, 'VERIFIED');
  assert.deepEqual(auditLogs, [{
    actorId: 'admin', action: 'PHOTOGRAPHER_REVIEW', targetId: profile.id, metadata: { status: 'VERIFIED' },
  }]);
});

test('admin bootstrap refuses to promote an existing rider or overwrite the admin password', async () => {
  const { bootstrapAdmin } = require('../dist/auth/bootstrap-admin');
  const { Prisma } = require('../dist/generated/prisma/client');
  const input = { email: 'owner@example.test', password: 'fixture-unique-password', displayName: 'Owner' };
  let stored = { role: 'RIDER', passwordHash: 'rider hash' };
  const database = {
    user: {
      create: async ({ data }) => {
        if (stored) throw new Prisma.PrismaClientKnownRequestError('duplicate', { code: 'P2002', clientVersion: 'test' });
        stored = data;
      },
      findUnique: async () => ({ role: stored.role }),
    },
  };
  await assert.rejects(bootstrapAdmin(database, input), /already in use by a non-admin account/);
  assert.deepEqual(stored, { role: 'RIDER', passwordHash: 'rider hash' });

  stored = undefined;
  assert.equal(await bootstrapAdmin(database, input), 'created');
  assert.equal(stored.role, 'ADMIN');
  assert.equal(stored.email, 'owner@example.test');
  const firstHash = stored.passwordHash;
  assert.equal(await bootstrapAdmin(database, { ...input, password: 'different-fixture-password' }), 'exists');
  assert.equal(stored.passwordHash, firstHash);
});

test('demo account seed refuses public deployments before accessing the database', () => {
  const { spawnSync } = require('node:child_process');
  const { join } = require('node:path');
  const entrypoint = join(__dirname, '../dist/auth/seed-demo-accounts.js');
  for (const [secure, origin] of [['true', ''], ['false', 'https://photos.example.test']]) {
    const result = spawnSync(process.execPath, [entrypoint], {
      encoding: 'utf8',
      env: { ...process.env, AUTH_COOKIE_SECURE: secure, AUTH_ORIGIN: origin, DATABASE_URL: '' },
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /local development only/i);
  }
});
