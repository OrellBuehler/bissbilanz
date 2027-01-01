# Server code

`/api/*` and the MCP tools are a public contract (shipped Android/iOS builds, offline queues replaying old requests, MCP clients). Changes to `validation/`, `openapi.ts`, `mcp/`, `schema.ts`, `client-version.ts` and `min-client-versions.ts` fall under it.

- Additive only: never remove/rename a field, endpoint, tool or parameter; never add a required request field; never tighten validation on existing input; never change the meaning of an existing field.
- An old build saves without the fields it does not know: absent keeps the stored value, and a list replaced as a whole keeps what its unchanged items had (`tests/fixtures/shipped/writes.json`).
- Migrations are expand/contract: no `DROP`/`RENAME`/type change in the release that stops using the column (`-- destructive-ok: <reason>` for a reviewed one). Never `db:push`.
- After touching routes, validation schemas or MCP tools: `bun run api:generate` (and `bun run mcp:generate` for MCP), then `scripts/api/verify.sh`. A changed sync payload also needs `bun run api:fixtures:sync` (Docker) and the regenerated `tests/fixtures/sync/` committed.
- An account can hold tens of thousands of foods: read and write big tables a page at a time (`pages` in `export.ts`, `writeZipFile` for an archive), and run a memory-hungry job (an export, planning a package import) through `runExclusive`. The account export once took the whole server down (BISSBILANZ-51).
- A new table or column that references `users` needs a rule for merging two accounts: put it in one of the lists of `account-merge.ts` (moved, one per key, a rule of its own, a reference, dropped). `tests/integration-db/account-merge.test.ts` fails on one in none of them.
- A list an answer shows needs an `orderBy` that ends with the id, and rows written at once (one statement, one `now()`) take their ids from `ascendingIds`. Otherwise users see them in a random order and the comparison of both servers fails now and then.
- Throttle with `rateLimit()`: it throws `RateLimitError`, which sets `Retry-After`. An expected rejection (429, duplicate barcode, …) is a Sentry breadcrumb, never `captureException`; one throttled client otherwise floods Sentry (BISSBILANZ-49).

Full rules, including response enums, deprecation flow, deploy order and forced updates: `src/routes/api/CLAUDE.md` and `docs/api-stability.md`.
