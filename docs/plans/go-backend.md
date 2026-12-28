# Moving the backend to Go

Goal: a Go server that replaces the TypeScript backend without anyone noticing. Same routes and
answers, same database and migrations, same environment, uploads and tokens. Every released app,
the web app and every MCP client keep working, and going back to the TypeScript server stays
possible at any time.

How to work on it: `backend/README.md`.

## Shape

```
client -> Go server (PORT) -> PostgreSQL, uploads, outside services
                |
                +-> SvelteKit server: web pages and static files only
```

- **In Go:** `/api/*` with MCP, `/token`, `/authorize`, `/.well-known/*`, `/uploads/*`, sign-in,
  clean-ups, push reminders, widget pushes, AI tasks, chat, food enrichment.
- **Stays in SvelteKit:** the pages. They are Svelte components rendered on the server and have
  nothing to gain from Go. The Go server starts their server itself (`PAGES_COMMAND`), on a socket
  no one else reaches and with `PAGES_ONLY=true`, so that it does no background work. It is
  restarted when it ends. `PAGES_URL` names one that is already running instead.
- **Stays in Bun:** the command line tools of `docs/self-hosting.md` (`cli/account.js`,
  `cli/admin.js`). They are in the image as before.
- While the port is under way, a route Go does not know goes to the SvelteKit server, so the
  combination is complete at every step.
- Two pages need what only the backend knows (`/login?app=…`, `/login/verify`): Go hands it over
  in internal request headers, which it removes from requests of clients.

## Why it behaves the same

1. **Both servers side by side.** `backend/parity` runs the real TypeScript server and the Go
   server on two copies of one database, sends each request to both and compares status, headers,
   body bytes, every database row, uploaded files and calls to outside services.
2. **Recorded answers** of the TypeScript functions for calculations, validation (57,000 inputs
   for 286 schemas), number and date texts, time zones and translated texts.
3. **Two gates against blind spots:** which endpoints and documented statuses no scenario has
   compared, and which lines of Go nothing has run.
4. **A review of every part** by someone who did not write it, against the TypeScript code.
5. **Before the switch:** random requests generated from the validation rules, the existing
   integration tests of the repository against the Go server, the API gate
   (`scripts/api/verify.sh`), then a copy of the production database with read requests answered
   by both.

## The existing database

- Tables, row types and enums in Go are generated from `src/lib/server/schema.ts`.
- Go applies the same `drizzle/` migrations with the same journal table, so either server can
  start on a database the other has migrated. New migrations are still written with Drizzle.
- Values are sent and read as postgres.js and Drizzle do (milliseconds, `real` digits, JSON).
- Sessions, OAuth tokens, encrypted secrets, password hashes and idempotency keys are the same
  bytes, so nobody is signed out by the switch or by going back.

## Phases

Parts within a phase are ported at the same time, each with its scenarios and a review.

1. Sign-in and OAuth · settings, goals and the day's log · calculations (insights, meal plan, year
   in review) · images and food databases · AI foundation and admin
2. Foods, recipes and diary · supplements, reminders and push · widgets · statistics
3. Meal plan and shopping · import and export · food packages · food enrichment
4. MCP · AI tasks · chat
5. Gates complete, random requests, existing tests, command line tools, Docker image, trial run

`bun backend/tools/package-map.ts` lists every file, its place in Go and what depends on what.

## Switching, and back

1. The image holds both servers and needs no new setting: Go takes the port and starts SvelteKit
   inside the container.
2. Try it on a copy of the production database, then deploy it as a normal release.
3. Back: deploy the previous image, or set the container's command to
   `bun --smol ./build/index.js`, which runs the TypeScript backend out of the same image. Nothing
   in the database has to be undone.

The switch is all or nothing for background work: with `PAGES_ONLY=true` the SvelteKit server
runs none. A new job in `src/hooks.server.ts` needs its counterpart in `cmd/server/main.go`.

## Keeping up with main

The branch merges `main` regularly. A change to a ported area shows up as a failing comparison or
a stale generated file: regenerate (see the README), port the change, compare again. New tables or
routes appear in the coverage list.

## Known differences

Accepted because no client can depend on them:

- A path with a broken percent escape gets a plain 400 instead of the HTML error page.
- A chunked body above the limit without a sign-in answers 401 instead of 413.
- A request with an idempotency key whose chunked body is above the limit always frees the key;
  the original does so depending on timing.
- Time zone rules for future years follow the database built into each program.
- A web push service that never answers is given up after five minutes; the original waits for
  good and sends no more reminders until a restart.
- Supplements created at the same moment do not wait for each other.
- A few inputs the original cannot cope with are answered with an error.
- Calls to the AI service carry no `x-stainless-*` headers, which only describe the client library.
- JSON nested more than 10,000 levels deep is refused; the original stops at about 20,000.
- An `infinity` timestamp written into the database by hand no longer breaks the account export.
- Meal types named `constructor` or `__proto__` are ordinary names in MCP texts.
- Requests to other services offer gzip only as compression.
- A `HEAD` request is answered with the length of the body it would have; the original often says 0.

Differences an operator can notice:

- Two processes run in the container, each with its own database pool: up to twice
  `DATABASE_POOL_MAX` connections.
- While a page server that ended is being started again (1 to 30 seconds), pages answer 502.
  `/api/health` does not look at the page server, so the container stays healthy, also with a page
  server that hangs.
- The consent page fetches a client's metadata document itself, so a client named by a URL is asked
  twice, and each server keeps its own copy for an hour.
- Go reads no `.env` file from its working directory (Bun does, so the page server still would),
  trusts extra certificates from `SSL_CERT_FILE` rather than `NODE_EXTRA_CA_CERTS`, and ignores
  `REUSE_PORT`, `IPV6_ONLY` and `DEVELOPMENT`.
