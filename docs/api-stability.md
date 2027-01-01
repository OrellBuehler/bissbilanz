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
| Self-hosted servers          | The store apps also sign in to servers other people run ([self-hosting](self-hosting.md)), which may lag several releases behind. A new app build can meet an old server.         |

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

**Documents that are replaced as a whole** (`/api/training/*`): an absent key means the same as
null there, so an app that does not know a new field would erase it with its next save. Every
save therefore carries the `schemaVersion` of the build that wrote it. A new field raises that
version, and the server keeps the stored value of every such key that a body with a lower
version leaves out. Pin it with a recorded write of a shipped build (`tests/fixtures/shipped/writes.json`).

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

`MIN_CLIENT_VERSIONS` in `src/lib/server/min-client-versions.ts` sets a minimum per platform.
After changing it, run `bun backend/tools/export-constants.ts`: the Go server, which answers
`/api` in production, reads the copy this writes. Below the minimum, every `/api` request gets:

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

## Minimum server version for the apps

The apps can be pointed at a self-hosted server, so the server they talk to is not always
the newest. They read `version` from `GET /api/health` when the user picks a custom server
and on start, and refuse a server older than `MIN_SERVER_VERSION` (Kotlin `ServerUrl`,
Swift `ServerUrl`; the rule is pinned by `tests/fixtures/shared/server-url.json`). The
official server is never checked. An app release that starts depending on a route or field
added after the current minimum, without falling back when it is missing, raises
`MIN_SERVER_VERSION` in both apps to the release that added it and updates
[self-hosting](self-hosting.md). Prefer a fallback (treat a 404 or a missing field as
"not available on this server") so the minimum moves rarely.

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
3. **Every released app still works.** `scripts/api/check-released.ts` compares the spec with the
   one of every release from the lowest `MIN_CLIENT_VERSIONS` on (v1.52.0, the first release whose
   apps send their version, while no minimum is set). The `api-breaking-change` label does not skip
   it: raise the minimum of every platform past the affected releases first, and those builds show
   the update screen instead of failing. It also keeps the recorded writes below append-only.
4. **No unacknowledged destructive migrations.**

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

Only for the contract step above, or for a security fix with no additive alternative. Builds that
would break have to be below `MIN_CLIENT_VERSIONS` already (check 3 above); then:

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
weight, sleep, fasts, supplements, day properties, favorites, reminders) and for every write the
apps queue, and every client decodes those same files in its unit tests. The case list is the
`files` array in `tests/integration-db/sync-fixtures.test.ts`.

- **Generated, never edited.** `tests/integration-db/sync-fixtures.test.ts` seeds a Postgres
  (Testcontainers), calls the real route handlers and writes one `sync-response-<method>-<path>.json`
  per operation plus `sync-manifest.json`. Each case keeps the request, status, row `count`, body
  and the `X-Sync-Conflict`/`Retry-After` headers when sent; generated ids and server timestamps
  (anything stamped after 2026-06-01, long after the seed) are pinned so the output is stable, and
  every `*At`, `bedtime` and `wakeTime` field must be an ISO-8601 instant with an offset. The
  generator clears the `ANTHROPIC_*`, `OPENROUTER_*` and `CLAUDE_*` variables before the server
  modules load, so the preferences fixture does not depend on the machine's `.env`. Edge cases:
  nulls, absent optionals, unicode, large numbers, custom meal types and lowercase meal input.
  The first case of each file (when it succeeds) also gets a `_future` variant (an unknown
  `zzFutureField` on every object, an unknown value in every `x-extensible-enum`) and a `_sparse`
  one (only the keys the spec requires); later cases have no variants. The generator fails when a
  response carries a field the spec doesn't declare: document it before regenerating.
- **Writes and errors.** Every operation Android's `SyncOperation` and the web's offline queue
  (`withOfflineFallback`/`enqueue` in `src/lib/services`) send has a file; meal-type writes have
  only `POST /api/meal-types`, which no queue sends (iOS calls it directly). Four error bodies are
  generated from the real handlers: a 400 (`POST /api/entries` without food, recipe or quick
  calories; only a root-level validation error, because a field error's `details` entry is a nested
  `{ _errors }` object: the schema's `Record<string, string[]>` cannot accept it, since widening it
  is a breaking change for oasdiff, so its description documents the tree instead), a 404
  (`DELETE /api/weight/{id}` on a deleted row), a 409 without a header (`DELETE /api/recipes/{id}`
  still in use) and a last-write-wins 409 with `X-Sync-Conflict: server-newer`
  (`PATCH /api/reminders/{id}` with an older edit time). Not generated: the AI-task, chat,
  image-upload and bulk endpoints (not part of the sync queues), iOS's `completeAiTask`, and the
  409/404 variants of every other write (the clients classify by status and header, not by route).
- **Regenerate** with `bun run api:fixtures:sync` (needs Docker) after changing a route, a
  validation schema or the seed, review the diff and commit it. `bun run api:fixtures:sync:check`
  fails on stale fixtures; `bun run verify` runs it when Docker is available, `verify:changed` when
  server, route, migration, `src/lib/nutrients.ts`, `src/lib/utils/round-nutrition.ts` or fixture
  files changed, and the Integration Tests workflow on every non-draft PR.
- **Who reads them.** Web: `tests/shared-fixtures/sync-payloads.test.ts` applies each fixture
  through the services into Dexie and compares the mirrored rows (a file the web never reads
  carries the reason), and checks that every write a service queues has a fixture.
  `sync-replay.test.ts` replays every write through the offline queue (temp ids replaced, each
  error ending parked, dropped or dropped with a conflict notice) and runs a fast-check property
  with faults anywhere in the drain (lost answers, 5xx, refused edits) and last-write-wins
  conflicts: no operation lost, applied twice or reordered, a refused edit parks only itself (only
  a refused create of a client id parks the writes naming that exact id), every conflict reported,
  and a replay of every acknowledged write applies nothing again. A write sent online that gets
  no answer, a 5xx, 408, 425, 429, 401 or 403 joins the same queue under the idempotency key and
  edit time it was sent with; any other refusal reloads the row from the server and shows the
  same notice as a refused queued write (`tests/services/online-write-failures.test.ts`). Android (`mobile/shared/src/androidUnitTest/.../fixtures`):
  `SyncPayloadFixturesTest` decodes every case with the generated DTOs and re-encodes it (only a
  field listed in `IGNORED` may drop); `SyncRefreshFixturesTest` refreshes the entry, food, recipe,
  weight, sleep, supplement and goals repositories from the fixtures into the in-memory SQLDelight
  store and compares every stored field (`NOT_STORED` lists the known gaps with their reasons);
  `SyncWriteFixturesTest` drains every `SyncOperation` subclass through the real `SyncManager` and
  client against its fixture (the endpoint must match, so a new operation without a fixture
  fails) and checks how each error body ends. iOS: `SyncFixtureTests` decodes every case through
  `BissbilanzAPI`, refreshes the synced repositories from the fixtures and compares every field
  of the stored models with what the server sent (`notStored` lists the gaps), and drains each
  error body through the real `SyncManager`. The apps' tests also check recipe macros
  (whole-recipe totals on the recipe, per serving on an entry) and canonical meal-type casing.
- **Requests.** `sync-requests.json` is hand-written: what clients send for entry and food writes.
  `tests/contract/sync-requests.test.ts` validates each body against the documented request schema.
  The web test sends each case through the real services, online and queued offline. The Android
  (`SyncRequestFixturesTest`) and iOS (`SyncFixtureTests.requests`) tests decode each body into the
  request model the app queues and send it through the API client, so they check the models'
  encoders and the client, not the repositories that fill the models. In a PATCH an explicit null
  clears a field, so the client has to send it. A known client gap is a `divergences` entry with
  its reason and the exact `problems` that client's test reports; the test fails when it reports
  anything else, so a partial fix or a new gap fails and the entry goes with the fix.

When a fixture diff shows a changed shape, treat it like any other contract change: additive only,
and fix any client test it breaks before merging.

## Writes of shipped builds

The spec check sees shapes, not what a write does. An old build saves a form without the fields it
does not know, and a server that replaces the row then wipes them: the apps send every supplement
ingredient as a new food without nutrients, which used to drop the stored ones.
`tests/fixtures/shipped/writes.json` records such writes, each taken from the app source of the
release named in `client`, and `tests/integration-db/shipped-clients.test.ts` replays them through
the real handlers: the write must be accepted and change nothing but its `changes`. `before` holds
writes a current client made first, to store what the old build does not know.

- Add a case when a synced entity gets a field or a list that shipped builds do not send back, and
  when a bug report shows an old build losing data. Read the body off that release
  (`git show v2.0.4:mobile/...`), not off the current app.
- Never edit or remove a case while its build is served; CI fails on it. Zod refinements are not in
  the spec, so these cases are also what notices a tightened one.
- In a PATCH, a field that is absent stays as it is. A list that is replaced as a whole has to match
  its items with the stored ones and keep what the request does not mention.

## Owner-approved semantic changes

Changes of meaning the owner accepted instead of a new field, with what shipped clients see.

- **2026-12-08: `candidates` of `/api/foods/enrichment` includes Swiss candidates.** GET, POST and
  DELETE return it, and a run's `job.total` starts from it. It used to count only foods with a
  barcode due for Open Food Facts; it now also counts generic foods without a barcode due for
  the Swiss Food Composition Database. The new optional `barcodeCandidates` and `swissCandidates`
  split it (`candidates` is their sum). Shipped Android and iOS builds keep working, but their
  copy around the count says "foods with a barcode" ("All foods with a barcode have been
  checked.", "Only foods with a barcode can be enhanced."), which no longer holds; the app ports
  update that copy and may show the split.
- **2026-12-23: `activityCreditPercent` defaults to 50 instead of 100.** It changes what an account
  without a stored preferences row gets: `GET /api/preferences`, `GET /api/stats/daily` and MCP
  `get_preferences` answer 50, and the first preference write stores 50 unless it sends a value.
  Activity goal adjustment is off for such an account, so no day's goals change until it is switched
  on, and then half of the activity calories are credited. Stored values are not changed (a stored
  100 stays 100), and a missing value in cached or older data still reads as 100. Shipped Android
  and iOS builds keep working; their own fresh local default stays 100.

## Pending contract steps

Compatibility paths kept only for shipped builds. Remove each in a separate PR labelled
`api-breaking-change` once `MIN_CLIENT_VERSIONS` (`src/lib/server/min-client-versions.ts`) is raised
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
