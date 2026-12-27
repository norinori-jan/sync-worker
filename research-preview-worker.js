import { ResearchSyncObject } from './research-sync.js';

export { ResearchSyncObject };

const ALLOWED_ORIGINS = new Set([
  'https://norinori-jan.github.io',
  'http://localhost:4178',
  'http://127.0.0.1:4178'
]);

function json(value, status, origin) {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Vary': 'Origin'
  });
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
  }
  return new Response(JSON.stringify(value), { status, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';

    if (url.pathname !== '/research-sync') {
      return json({ error: 'NOT_FOUND' }, 404, origin);
    }

    if (request.method === 'OPTIONS') {
      if (!ALLOWED_ORIGINS.has(origin)) {
        return new Response(null, { status: 403, headers: { 'Vary': 'Origin' } });
      }
      return new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Origin': origin,
          'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
          'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          'Access-Control-Max-Age': '86400',
          'Vary': 'Origin'
        }
      });
    }

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return json({ error: 'ORIGIN_NOT_ALLOWED' }, 403, '');
    }

    if (request.method !== 'GET' && request.method !== 'PUT') {
      return json({ error: 'METHOD_NOT_ALLOWED' }, 405, origin);
    }

    const expectedToken = env.SECRET_TOKEN;
    if (!expectedToken) {
      return json({ error: 'AUTH_NOT_CONFIGURED' }, 503, origin);
    }

    const auth = request.headers.get('Authorization') || '';
    const match = auth.match(/^Bearer\s+(\S+)$/i);
    if (!match || match[1] !== expectedToken) {
      return json({ error: 'UNAUTHORIZED' }, 401, origin);
    }

    if (!env.RESEARCH_SYNC) {
      return json({ error: 'DURABLE_OBJECT_NOT_CONFIGURED' }, 503, origin);
    }

    const id = env.RESEARCH_SYNC.idFromName('table-pad-music-prompt-research-v1');
    const response = await env.RESEARCH_SYNC.get(id).fetch(request);
    const headers = new Headers(response.headers);
    headers.set('Cache-Control', 'no-store');
    if (origin) headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');

    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers
    });
  }
};
