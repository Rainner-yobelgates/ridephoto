require('reflect-metadata');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Test } = require('@nestjs/testing');
const { HealthModule } = require('../dist/health/health.module');
const { DependenciesService } = require('../dist/health/dependencies.service');
const { PrismaService } = require('../dist/database/prisma.service');
const { configureHttp } = require('../dist/http');

test('v1 liveness, dependency readiness and OpenAPI over HTTP', async t => {
  let failing = '';
  const probes = {
    checkDatabase: async () => {
      if (failing === 'database') throw new Error('private database information');
    },
    checkRedis: async () => {
      if (failing === 'redis') throw new Error('private Redis information');
    },
  };
  const module = await Test.createTestingModule({ imports: [HealthModule] })
    .overrideProvider(PrismaService).useValue({})
    .overrideProvider(DependenciesService).useValue(probes).compile();
  const app = module.createNestApplication({ logger: false });
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const origin = await app.getUrl();
  const get = path => fetch(origin + path);
  const ready = await get('/v1/health/ready');
  assert.equal(ready.status, 200);
  assert.deepEqual(await ready.json(), { status: 'ok' });
  for (failing of ['database', 'redis']) {
    const failed = await get('/v1/health/ready');
    assert.equal(failed.status, 503);
    assert.deepEqual(await failed.json(), { status: 'unavailable' });
    const live = await get('/v1/health/live');
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: 'ok' });
  }
  const docs = await get('/v1/docs');
  assert.equal(docs.status, 200);
  assert.match(await docs.text(), /swagger-ui/);
  const spec = await (await get('/v1/docs-json')).json();
  assert.ok(spec.paths['/v1/health/live'].get);
  assert.ok(spec.paths['/v1/health/ready'].get.responses['503']);
});
