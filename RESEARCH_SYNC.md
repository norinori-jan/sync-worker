# table-pad music prompt research sync

This feature is isolated at `/research-sync`. It does not change the legacy KV sync routes.

## Required Cloudflare configuration

- Configure Worker secret `SECRET_TOKEN` (or existing `AUTH_TOKEN`). The endpoint fails closed with 503 when neither is configured.
- Deploy the new Durable Object binding and migration from `wrangler.toml`.
- Keep the token out of source control and out of exported research JSON.

## API

All requests require `Authorization: Bearer <token>`.

- `GET /research-sync` returns `{ revision, data, updatedAt }`. A new store returns `{ revision: 0, data: null }`.
- `PUT /research-sync` accepts `{ expectedRevision, data }`. The data envelope must have `storageVersion: 1` and a `records` array. Optional `series`, `generationObservations`, and `analysisCandidates` must be arrays.
- Successful PUT returns `{ saved: true, revision, updatedAt }`.
- A stale expected revision returns HTTP 409 with `{ error: "REVISION_CONFLICT", revision }`.
- Payloads are limited to 1.5 MB.

The Durable Object serializes revision check + write in a storage transaction. Client must keep its local data on network errors or 409, and must not automatically overwrite the server copy. JSON backup/restore remains available.

## Client integration status

This branch only adds the Worker endpoint. It does not yet connect table-pad's local research store to the endpoint. Client-side merge/conflict UI and tests must be implemented separately before production use.

## CORS

The research route uses an explicit origin allowlist:
- https://norinori-jan.github.io
- http://localhost:4178
- http://127.0.0.1:4178

Other origins are rejected with HTTP 403. Legacy Worker routes retain their existing CORS behavior. Add any future production/custom origin deliberately to the allowlist and its tests. Do not treat the bearer token as a substitute for origin restrictions.
