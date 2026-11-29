require('reflect-metadata');
const { randomUUID } = require('node:crypto');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('catalog validates leap dates and preserves calendar dates independent of server time zone', () => {
  const { catalogDate, localDateKey } = require('../dist/catalog/validation');
  assert.equal(catalogDate('2032-02-29').toISOString(), '2032-02-29T00:00:00.000Z');
  assert.throws(() => catalogDate('2031-02-29'), { status: 400 });
  assert.throws(() => catalogDate('2032-2-29'), { status: 400 });
  assert.equal(localDateKey(new Date('2032-02-28T18:00:00Z'), 'Asia/Jakarta'), '2032-02-29');
});

test('OpenAPI exposes catalog filters and explicitly documents protected writes', async t => {
  const { Test } = require('@nestjs/testing');
  const { CatalogModule } = require('../dist/catalog/catalog.module');
  const { PrismaService } = require('../dist/database/prisma.service');
  const { configureHttp } = require('../dist/http');
  const module = await Test.createTestingModule({ imports: [CatalogModule] })
    .overrideProvider(PrismaService).useValue({}).compile();
  const app = module.createNestApplication({ logger: false });
  t.after(() => app.close());
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  const spec = await (await fetch(`${await app.getUrl()}/v1/docs-json`)).json();
  assert.ok(spec.paths['/v1/locations'].get.parameters?.some(parameter => parameter.name === 'kind'));
  assert.equal(spec.paths['/v1/locations'].get.security, undefined);
  const schedule = spec.paths['/v1/photographer/sessions'].post;
  assert.deepEqual(schedule.security, [{ ridephoto_session: [] }]);
  assert.deepEqual(schedule.requestBody.content['application/json'].schema.required, ['zoneId', 'date', 'slot', 'category']);
});

test('catalog filters by the entire verified hierarchy and searches aliases', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { catalog, catalogDb, zone, province, spot } = await fixture(t);
  await catalogDb.locationAlias.create({ data: { name: 'Hidden Reference Road', locationId: spot.id } });
  assert.deepEqual((await catalog.locations({ q: 'reference', kind: 'SPOT' }, false)).items.map(item => item.id), [spot.id]);
  await catalogDb.location.update({ where: { id: province.id }, data: { status: 'CANDIDATE' } });
  assert.equal((await catalog.locations({ q: zone.slug }, false)).total, 0);
  assert.equal((await catalog.locations({ q: zone.slug }, true)).total, 1);
});

test('concurrent schedules reuse the correct session and keep spot selection private', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { catalogDb, schedule, zone, spot, admin, photographers } = await fixture(t);
  const date = '2099-05-03';
  const input = { date, zoneId: zone.id, slot: 'MORNING', category: 'SUNMORI' };
  const registered = await Promise.all(photographers.map((person, index) =>
    schedule.createSession(person, index === 0 ? { ...input, spotId: spot.id } : input),
  ));
  assert.equal(new Set(registered.map(session => session.id)).size, 1);
  const [session] = registered;
  const repeated = await Promise.all(Array.from({ length: 3 }, () => schedule.createSession(photographers[0], { ...input, spotId: spot.id })));
  assert.deepEqual(repeated.map(item => item.id), [session.id, session.id, session.id]);
  assert.equal(await catalogDb.sessionParticipation.count({ where: { sessionId: session.id } }), 3);

  const mySessions = await schedule.sessions({ zoneId: zone.id }, { photographerId: photographers[1].id });
  assert.equal(mySessions.total, 1);
  assert.equal(mySessions.items[0].spotId, null);
  const publicSessions = await schedule.sessions({ zoneId: zone.id, date }, 'public');
  assert.deepEqual(publicSessions.items, [{
    ...input, id: session.id, eventId: null, zone: { name: zone.name },
  }]);

  const event = await schedule.createEvent(admin.id, { name: 'Test event', zoneId: zone.id, date });
  const official = await Promise.all(photographers.map(person => schedule.createSession(person, { ...input, eventId: event.id })));
  assert.equal(new Set(official.map(item => item.id)).size, 1);
  const [firstEventSession] = official;
  const secondEventSession = await schedule.createSession(photographers[1], { ...input, eventId: event.id, category: 'SATMORI' });
  assert.equal(new Set([session.id, firstEventSession.id, secondEventSession.id]).size, 3);
  await assert.rejects(schedule.createSession(photographers[1], { ...input, eventId: event.id, date: '2099-05-04' }), { status: 400 });

  await catalogDb.photographerProfile.update({ where: { userId: photographers[2].id }, data: { status: 'PENDING' } });
  await assert.rejects(schedule.createSession(photographers[2], input), { status: 403 });
});

test('approval creates exactly one hidden candidate and audits the reviewer', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { catalog, catalogDb, zone, admin, photographers } = await fixture(t);
  const proposal = await catalog.createProposal(photographers[0].id, { name: 'New Photo Point', parentId: zone.id });
  assert.equal((await catalog.proposals({}, photographers[1].id)).total, 0);
  const approvals = await Promise.allSettled([1, 2].map(() => catalog.reviewProposal(admin.id, proposal.id, { status: 'APPROVED' })));
  assert.equal(approvals.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(approvals.find(result => result.status === 'rejected').reason.status, 409);
  assert.equal(await catalogDb.location.count({ where: { parentId: zone.id, name: 'New Photo Point', status: 'CANDIDATE' } }), 1);
  assert.equal(await catalogDb.auditLog.count({ where: { actorId: admin.id, targetId: proposal.id } }), 1);
  assert.equal((await catalog.locations({ q: 'New Photo Point' }, false)).total, 0);
});

test('the candidate seed can run twice and preserves review decisions', { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const { seedLocations } = require('../dist/catalog/seed');
  const db = connect();
  t.after(() => db.$disconnect());
  await seedLocations(db);
  const areas = ['senayan', 'puncak', 'ciwidey', 'lembang', 'naringgul', 'sentul', 'bsd'];
  const where = { kind: 'AREA', slug: { in: areas } };
  const seeded = await db.location.findMany({ where, orderBy: { slug: 'asc' } });
  assert.equal(seeded.length, 7);
  assert.ok(seeded.every(item => item.latitude === null && item.longitude === null));
  const entry = seeded.find(item => item.slug === 'senayan');
  await db.location.update({ where: { id: entry.id }, data: { status: 'DISABLED' } });
  try {
    await seedLocations(db);
    const rerun = await db.location.findMany({ where, orderBy: { slug: 'asc' } });
    assert.deepEqual(rerun.map(item => item.id), seeded.map(item => item.id));
    assert.equal(rerun.find(item => item.slug === 'senayan').status, 'DISABLED');
  } finally {
    await db.location.update({ where: { id: entry.id }, data: { status: entry.status } });
  }
});

function connect() {
  const { PrismaPg } = require('@prisma/adapter-pg');
  const { PrismaClient } = require('../dist/generated/prisma/client');
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.TEST_DATABASE_URL }) });
}

async function fixture(t) {
  const { CatalogService } = require('../dist/catalog/catalog.service');
  const { ScheduleService } = require('../dist/catalog/schedule.service');
  const catalogDb = connect();
  const prefix = randomUUID();
  const locationIds = [];
  const userIds = [];
  const createLocation = async (kind, parentId = null) => {
    const slug = `${prefix}-${kind.toLowerCase()}`;
    const result = await catalogDb.location.create({ data: { name: slug, slug, kind, parentId, status: 'VERIFIED' } });
    locationIds.unshift(result.id);
    return result;
  };
  const createUser = async role => {
    const email = `${randomUUID()}@example.test`;
    const photographer = role === 'PHOTOGRAPHER' ? { create: { status: 'VERIFIED' } } : undefined;
    const result = await catalogDb.user.create({
      data: { email, displayName: role, passwordHash: 'test-fixture', role, photographer },
      include: { photographer: { select: { status: true } } },
    });
    userIds.push(result.id);
    return result;
  };
  const cleanup = async () => {
    await catalogDb.sessionParticipation.deleteMany({ where: { photographerId: { in: userIds } } });
    await catalogDb.photoSession.deleteMany({ where: { zoneId: { in: locationIds } } });
    await catalogDb.officialEvent.deleteMany({ where: { zoneId: { in: locationIds } } });
    await catalogDb.auditLog.deleteMany({ where: { actorId: { in: userIds } } });
    await catalogDb.locationProposal.deleteMany({ where: { authorId: { in: userIds } } });
    for (const id of locationIds) {
      await catalogDb.location.deleteMany({ where: { parentId: id } });
      await catalogDb.location.deleteMany({ where: { id } });
    }
    await catalogDb.photographerProfile.deleteMany({ where: { userId: { in: userIds } } });
    await catalogDb.user.deleteMany({ where: { id: { in: userIds } } });
    await catalogDb.$disconnect();
  };
  t.after(cleanup);
  const province = await createLocation('PROVINCE');
  const region = await createLocation('REGION', province.id);
  const area = await createLocation('AREA', region.id);
  const zone = await createLocation('ZONE', area.id);
  const spot = await createLocation('SPOT', zone.id);
  const admin = await createUser('ADMIN');
  const photographers = await Promise.all(Array.from({ length: 3 }, () => createUser('PHOTOGRAPHER')));
  return { catalog: new CatalogService(catalogDb), schedule: new ScheduleService(catalogDb), catalogDb, zone, province, spot, admin, photographers };
}
