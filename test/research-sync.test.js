import test from 'node:test';
import assert from 'node:assert/strict';
import { ResearchSyncObject } from '../research-sync.js';
import worker from '../worker.js';

function makeObject() {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    transaction: async callback => callback({
      get: async key => values.get(key),
      put: async (key, value) => { values.set(key, value); }
    })
  };
  return new ResearchSyncObject({ storage }, {});
}

const envelope = () => ({
  storageVersion: 1,
  records: [],
  generationObservations: [],
  analysisCandidates: []
});

test('new store reports revision zero', async () => {
  const object = makeObject();
  const response = await object.fetch(new Request('https://worker.test/research-sync'));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { revision: 0, data: null });
});

test('PUT increments revision and GET returns saved envelope', async () => {
  const object = makeObject();
  const put = await object.fetch(new Request('https://worker.test/research-sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedRevision: 0, data: envelope() })
  }));
  assert.equal(put.status, 200);
  const saved = await put.json();
  assert.equal(saved.saved, true);
  assert.equal(saved.revision, 1);

  const get = await object.fetch(new Request('https://worker.test/research-sync'));
  const result = await get.json();
  assert.equal(result.revision, 1);
  assert.deepEqual(result.data, envelope());
});

test('stale revision is rejected without overwriting current data', async () => {
  const object = makeObject();
  const save = async (expectedRevision, marker) => object.fetch(new Request('https://worker.test/research-sync', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedRevision, data: { ...envelope(), marker } })
  }));
  assert.equal((await save(0, 'first')).status, 200);
  const conflict = await save(0, 'stale');
  assert.equal(conflict.status, 409);
  assert.equal((await conflict.json()).revision, 1);
  const current = await object.fetch(new Request('https://worker.test/research-sync'));
  assert.equal((await current.json()).data.marker, 'first');
});

test('invalid envelope and invalid expected revision are rejected', async () => {
  const object = makeObject();
  const badRevision = await object.fetch(new Request('https://worker.test/research-sync', {
    method: 'PUT', body: JSON.stringify({ expectedRevision: '0', data: envelope() })
  }));
  assert.equal(badRevision.status, 400);
  assert.equal((await badRevision.json()).error, 'INVALID_EXPECTED_REVISION');

  const badData = await object.fetch(new Request('https://worker.test/research-sync', {
    method: 'PUT', body: JSON.stringify({ expectedRevision: 0, data: { storageVersion: 1, records: {} } })
  }));
  assert.equal(badData.status, 400);
  assert.equal((await badData.json()).error, 'INVALID_RESEARCH_ENVELOPE');
});

test('payload size and method are limited', async () => {
  const object = makeObject();
  const tooLarge = await object.fetch(new Request('https://worker.test/research-sync', {
    method: 'PUT',
    body: JSON.stringify({ expectedRevision: 0, data: { ...envelope(), extra: 'x'.repeat(1_500_000) } })
  }));
  assert.equal(tooLarge.status, 413);
  const method = await object.fetch(new Request('https://worker.test/research-sync', { method: 'POST' }));
  assert.equal(method.status, 405);
});

test('Worker requires auth and applies strict CORS to the research route only', async () => {
  const missingAuth = await worker.fetch(new Request('https://worker.test/research-sync', {
    headers: { Origin: 'https://norinori-jan.github.io' }
  }), {});
  assert.equal(missingAuth.status, 503);
  assert.equal(missingAuth.headers.get('Access-Control-Allow-Origin'), 'https://norinori-jan.github.io');

  const response = await worker.fetch(new Request('https://worker.test/research-sync', {
    headers: {
      Origin: 'https://norinori-jan.github.io',
      Authorization: 'Bearer test-secret'
    }
  }), {
    SECRET_TOKEN: 'test-secret',
    RESEARCH_SYNC: {
      idFromName: name => name,
      get: () => ({ fetch: async () => new Response(JSON.stringify({ revision: 0, data: null }), {
        headers: { 'Content-Type': 'application/json' }
      }) })
    }
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://norinori-jan.github.io');

  const preflight = await worker.fetch(new Request('https://worker.test/research-sync', {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://evil.example',
      'Access-Control-Request-Method': 'PUT'
    }
  }), {});
  assert.equal(preflight.status, 403);

  const rejected = await worker.fetch(new Request('https://worker.test/research-sync', {
    headers: { Origin: 'https://evil.example', Authorization: 'Bearer test-secret' }
  }), { SECRET_TOKEN: 'test-secret' });
  assert.equal(rejected.status, 403);
  assert.equal((await rejected.json()).error, 'RESEARCH_SYNC_ORIGIN_NOT_ALLOWED');
});
