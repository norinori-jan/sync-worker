export class ResearchSyncObject {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const headers = { 'Content-Type': 'application/json; charset=utf-8' };
    const json = (value, status = 200) =>
      new Response(JSON.stringify(value), { status, headers });

    if (request.method === 'GET') {
      const current = await this.ctx.storage.get('research-envelope');
      if (!current) return json({ revision: 0, data: null });
      return json({ revision: current.revision, data: current.data, updatedAt: current.updatedAt });
    }

    if (request.method !== 'PUT') {
      return json({ error: 'METHOD_NOT_ALLOWED' }, 405);
    }

    const contentLength = Number(request.headers.get('Content-Length') || 0);
    if (contentLength > 1_500_000) return json({ error: 'PAYLOAD_TOO_LARGE' }, 413);

    let raw;
    try {
      raw = await request.text();
    } catch (_) {
      return json({ error: 'INVALID_BODY' }, 400);
    }
    if (new TextEncoder().encode(raw).byteLength > 1_500_000) {
      return json({ error: 'PAYLOAD_TOO_LARGE' }, 413);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch (_) {
      return json({ error: 'INVALID_JSON' }, 400);
    }

    if (!body || !Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
      return json({ error: 'INVALID_EXPECTED_REVISION' }, 400);
    }

    const data = body.data;
    if (!data || typeof data !== 'object' || Array.isArray(data) ||
        data.storageVersion !== 1 || !Array.isArray(data.records)) {
      return json({ error: 'INVALID_RESEARCH_ENVELOPE' }, 400);
    }
    for (const key of ['series', 'generationObservations', 'analysisCandidates']) {
      if (data[key] !== undefined && !Array.isArray(data[key])) {
        return json({ error: 'INVALID_RESEARCH_ENVELOPE', field: key }, 400);
      }
    }

    const result = await this.ctx.storage.transaction(async txn => {
      const current = await txn.get('research-envelope');
      const revision = current ? current.revision : 0;
      if (revision !== body.expectedRevision) {
        return { conflict: true, revision };
      }
      const next = {
        revision: revision + 1,
        updatedAt: new Date().toISOString(),
        data
      };
      await txn.put('research-envelope', next);
      return { conflict: false, revision: next.revision, updatedAt: next.updatedAt };
    });

    if (result.conflict) {
      return json({ error: 'REVISION_CONFLICT', revision: result.revision }, 409);
    }
    return json({ saved: true, revision: result.revision, updatedAt: result.updatedAt });
  }
}
