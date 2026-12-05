# API stability

From the first non-beta release on, `/api/*` and the MCP tools are a public contract.
New features must not break any client that is still in use. This document is the policy;
`scripts/api/verify.sh` and the **API Contract** workflow enforce the parts a machine can check.

## Who depends on the API

| Client                       | How it breaks                                                                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Android + Wear OS (KMP)      | Store builds stay installed for months. Generated Kotlin DTOs with `ignoreUnknownKeys`, so extra fields are fine; removed or retyped fields, or new required fields, are not.     |
| iOS + watchOS (SwiftUI)      | Hand-written `Codable` models. Unknown keys are fine. A missing non-optional key, a type change, or an **unknown enum value** fails decoding, and sync drops the change silently. |
| Offline queues (all clients) | Mutations recorded by an old build are replayed later, possibly after a server upgrade. Request schemas must keep accepting old payloads.                                         |
| Web PWA                      | Deployed with the server, but the service worker can keep serving an old bundle, and its Dexie queue replays old mutations too.                                                   |
| MCP clients (claude.ai, …)   | Rediscover tools on connect, but users' prompts and saved instructions name tools and parameters.                                                                                 |

## Versioning strategy

There is no URL versioning, and none is planned: `/api/*` is v1 and evolves **additively**.
All clients are first-party, so parallel `/v1` and `/v2` trees would double the maintenance
for no gain. When a change cannot be made additively, add a new endpoint or field next to the
old one (e.g. `POST /api/foods/search` beside `GET /api/foods?q=`, or `servingsCount` beside a
field whose meaning changed), migrate the clients, deprecate the old one, and remove it only
after the support window.

## What is breaking

| Safe (additive)                                          | Breaking                                                                                        |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| New endpoint, MCP tool or prompt                         | Removing or renaming an endpoint, field, tool, tool parameter or query parameter                |
| New **optional** request field or query parameter        | New **required** request field, or making an optional one required                              |
| New response field                                       | Making a response field optional or nullable, or dropping it                                    |
| Accepting more input (wider limits, more enum values in) | Rejecting input that used to be accepted (tighter limits, fewer enum values, stricter formats)  |
| New response enum value on a field declared extensible   | New value in a response enum (iOS `Codable` enums fail to decode it)                            |
|                                                          | Changing a field's type, format, unit or **meaning** (e.g. per-serving vs. whole-recipe macros) |
|                                                          | Changing the default applied when a field is omitted, status codes clients branch on, or auth   |

`oasdiff` catches the structural cases. **Semantic changes (units, meaning, defaults) pass the
check unnoticed**: treat them as breaking yourself and add a new field instead.

For a response enum that is meant to grow (providers, AI task statuses, …), mark it with
`x-extensible-enum` in the spec and make sure every client decodes unknown values into a
fallback case before adding values.

## Changing an existing contract: expand → migrate → contract

1. **Expand.** Add the new endpoint/field alongside the old one. The server accepts both
   shapes and fills both in responses. Ship it; no client breaks.
2. **Migrate.** Move web, Android and iOS onto the new shape. Deploy the server before the
   mobile builds that need it.
3. **Deprecate.** Mark the old operation `deprecated: true` (or `.meta({ deprecated: true })`
   on the Zod field) and add `x-sunset: YYYY-MM-DD`. The spec, generated clients and
   MCP descriptions now say so.
4. **Contract.** After the support window, when no supported build uses the old shape,
   remove it in its own PR carrying the `api-breaking-change` label.

**Support window:** an old shape stays until the oldest mobile build still in use has moved
off it, and never less than 90 days after the replacement shipped to both stores.
`bun run clients:versions` (against the production `DATABASE_URL`) lists when each app
version was last seen.

## Client versions and forced updates

Every first-party client sends two headers on each `/api` request:

- `X-Client-Platform`: `web`, `android`, `wearos`, `ios` or `watchos`
- `X-Client-Version`: the marketing version, `MAJOR.MINOR.PATCH` (web: the release tag)

The server tags Sentry events with them and records the first/last time each platform +
version was seen (`client_versions`, aggregate, not linked to users). Requests without the
headers (old builds, MCP, scripts) are never blocked.

`MIN_CLIENT_VERSIONS` in `src/lib/server/client-version.ts` sets a minimum per platform.
Below it, every `/api` request gets:

```
HTTP 426  X-Client-Min-Version: 1.53.0
{ "error": "Update required", "code": "client_update_required", "platform": "ios", "minVersion": "1.53.0" }
```

The apps show a blocking update screen that links to the store; web reloads onto the new
bundle. Offline queues keep their pending changes and replay them after the update, and a 426
never signs the user out. This is the tool for the contract step: once `clients:versions`
shows no traffic below the version that adopted the replacement, raise the minimum, and
remove the old shape afterwards.

Raise a minimum only in a reviewed PR, and only to a version that is live in both stores.

## Database migrations follow the same pattern

Production runs one server instance and applies migrations on start, so old _servers_ never
read the new schema, but a rollback to the previous image does. Keep migrations additive:
add a column, dual-write, backfill, switch reads, and drop the old column in a later release.
`scripts/api/check-migrations.sh` fails on `DROP`, `RENAME`, type changes, `SET NOT NULL`,
`TRUNCATE` and `DELETE FROM` in new migrations unless the file carries a
`-- destructive-ok: <reason>` line.

## What CI enforces

The **API Contract** workflow runs `scripts/api/verify.sh origin/main` on every non-draft PR:

1. **Generated artifacts are current.** It regenerates `docs/openapi.json`, the TS client
   (`src/lib/api/generated`), the Kotlin DTOs (`mobile/shared/.../api/generated`) and the MCP
   snapshot (`docs/mcp-tools.json`) and fails on any diff.
2. **No breaking changes.** `oasdiff breaking` compares both specs with the base branch and
   fails on any error-level change; the job summary shows the full changelog.
3. **No unacknowledged destructive migrations.**

Several unit tests in `tests/contract/` (Quality workflow) back it up:

- `openapi-coverage.test.ts` fails when an `/api` handler is missing from the spec, unless it
  is in the `UNDOCUMENTED` list with a reason. Undocumented routes are not protected.
- `mcp-surface.test.ts` fails when `docs/mcp-tools.json` is stale (`bun run mcp:generate`).
- `response-contract-coverage.test.ts` statically scans `tests/**/*.test.ts` for
  `expectResponseContract(...)` calls and fails when a documented operation with a 2xx JSON
  response has none, unless it is in the `EXEMPT` list with a reason.

Documenting a response shape is only half the guarantee — nothing checked that handlers
actually returned it until `tests/helpers/contract.ts`'s `expectResponseContract(method, path,
response)` closed that gap:

```ts
const response = await GET(event);
await expectResponseContract('GET', '/api/foods/{id}', response);
const data = await response.json();
```

It looks up the Zod schema `src/lib/server/openapi.ts` documents for that operation and status
code (`apiPaths`, exported for this purpose) and parses the real `Response` body against it —
clone the response before this call disturbs it, so call it before any `.json()`/`.text()` read.
It fails with the operation, status and Zod issues when the shape doesn't match, fails if the
status isn't documented for that operation at all, and for a status with no documented content
(e.g. 204) checks the body is empty instead. Every API route test in `tests/api/*.test.ts` calls
it for each documented response its test cases exercise, success and error alike; new or changed
routes should do the same — see "API Routes" in `src/routes/api/CLAUDE.md`.

### Shipping an intentional break

Only for the contract step above, or for a security fix with no additive alternative:

1. Explain in the PR description what breaks, which client versions are affected, and why
   they are no longer in use (or why breaking them is acceptable).
2. Add the `api-breaking-change` label. The workflow re-runs and passes, still listing the
   breaking changes in its summary.

## iOS decode fixtures

`bun run api:fixtures:ios` (part of `api:generate`) builds a full and a minimal example payload
for every response schema the iOS app decodes into `mobile/iosApp/BissbilanzTests/Fixtures/`, and
the iOS unit tests decode each one. A server change that breaks Swift decoding fails CI.

## Sync fixtures

The decode fixtures above come from the spec. `tests/fixtures/sync/` holds what the server
actually sends for every synced entity (entries, foods, recipes, meal types, goals, preferences,
weight, sleep, fasts, supplements, day properties, favorites, reminders, and the writes the apps
queue), and every client decodes those same files in its unit tests.

- **Generated, never edited.** `tests/integration-db/sync-fixtures.test.ts` seeds a Postgres
  (Testcontainers), calls the real route handlers and writes one `sync-response-<method>-<path>.json`
  per operation plus `sync-manifest.json`. Each case keeps the request, status, row `count` and
  body; ids and timestamps are pinned so the output is stable. Edge cases: nulls, absent optionals,
  unicode, large numbers, custom meal types and lowercase meal input. Every case also gets a
  `_future` variant (an unknown `zzFutureField` on every object, an unknown value in every
  `x-extensible-enum`) and a `_sparse` one (only the keys the spec requires). Fields the server
  sends but the spec doesn't document are listed per case under `undocumented`.
- **Regenerate** with `bun run api:fixtures:sync` (needs Docker) after changing a route, a
  validation schema or the seed, review the diff and commit it. `bun run api:fixtures:sync:check`
  fails on stale fixtures; `bun run verify` runs it when Docker is available, `verify:changed` when
  server, route or fixture files changed, and the Integration Tests workflow on every non-draft PR.
- **Who reads them.** Web: `tests/shared-fixtures/sync-payloads.test.ts` applies each fixture
  through the services into Dexie and compares the mirrored rows, and `sync-replay.test.ts`
  replays the writes through the offline queue (temp ids replaced, idempotent replay, and a
  fast-check property that no queued operation is lost or reordered). Android:
  `SyncPayloadFixturesTest` (`mobile/shared/src/androidUnitTest`) decodes every case with the
  generated DTOs and re-encodes it; only an `undocumented` field may drop. iOS:
  `SyncFixtureTests` decodes every case through `BissbilanzAPI`, and refreshing a synced repository
  from a case must store exactly `count` rows. The apps' tests also check recipe macros (whole-recipe
  totals on the recipe, per serving on an entry) and canonical meal-type casing.
- **Requests.** `sync-requests.json` is hand-written: what clients send for entry and food writes.
  `tests/contract/sync-requests.test.ts` validates each body against the documented request schema,
  and the web, Android (`SyncRequestFixturesTest`) and iOS clients must send it. In a PATCH an
  explicit null clears a field, so the client has to send it. A known client gap is a
  `divergences` entry with its reason; that client's test fails once the gap is fixed, so the entry
  gets removed with the fix.

When a fixture diff shows a changed shape, treat it like any other contract change: additive only,
and fix any client test it breaks before merging.

## Pending contract steps

Compatibility paths kept only for shipped builds. Remove each in a separate PR labelled
`api-breaking-change` once `MIN_CLIENT_VERSIONS` (`src/lib/server/client-version.ts`) is raised
past the first build that no longer needs it, and after checking `bun run clients:versions`.

- **Mobile login without PKCE.** `/api/auth/mobile/login` accepts an optional S256
  `code_challenge`; when one was sent, `/api/auth/mobile/token` requires the matching
  `code_verifier` for the one-time code. Builds that predate PKCE send neither, and their codes
  still redeem on the code alone (`consumeOneTimeCode` in `src/lib/server/mobile-auth.ts`). Once
  every supported build sends PKCE, make the challenge required at login and the verifier
  required at the token exchange.
- **Legacy plaintext cookie values.** Web logins from before token hashing have the cookie value
  as `sessions.id` and a null `token_hash`; `findSessionRow` in `src/lib/server/session.ts`
  looks them up by id and moves them onto a fresh id with a hash on first use. They expire
  within 7 days of the release, after which the fallback can go. The `sessions.id` column stays.
- **Mobile tokens issued before the `account:manage` scope.** Migration 0069 backfills the scope
  onto live mobile-client tokens; nothing further to remove.
