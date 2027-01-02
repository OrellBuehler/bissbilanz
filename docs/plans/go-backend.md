# Moving the backend to Go

Goal: a Go server that replaces the TypeScript backend without anyone noticing. Same routes and
answers, same database and migrations, same environment, uploads and tokens. Every released app,
the web app and every MCP client keep working.

How to work on it: `backend/README.md`.

## Shape

```
client -> Go server (PORT) -> PostgreSQL, uploads, outside services
```

- **In Go:** everything a server does. `/api/*` with MCP, `/token`, `/authorize`, `/.well-known/*`,
  `/uploads/*`, sign-in, clean-ups, push reminders, widget pushes, AI tasks, chat, food enrichment,
  and the commands for accounts and admins (`docs/self-hosting.md`).
- **The web app is files** (`internal/pages`). `bun run build` makes them: the code for the browser,
  the public pages as finished HTML in both languages, and one empty page for everything behind the
  sign-in, which the browser fills from the API. No page has a `+page.server.ts`; what one needs
  from the server it asks for under `/api/`. `scripts/static-pages.ts` puts them into `build/pages`.
- What only the server can decide before a page is sent is in `pageRedirect`
  (`internal/hooks/pages.go`, `src/lib/server/page-redirects.ts`): `/` of someone signed in, the old
  addresses below `/app`, and the ticket of a second factor in a link.
- A test fails when an API route of the original, or a documented one that only Go has, is missing
  in Go.
- The image has no Bun and no `node_modules`, only the image library out of the package of sharp.

## Why it behaves the same

1. **Both servers side by side.** `backend/parity` runs the real TypeScript server and the Go
   server on two copies of one database, sends each request to both and compares status, headers,
   body bytes, every database row, uploaded files and calls to outside services.
2. **Recorded answers** of the TypeScript functions for calculations, validation (57,000 inputs
   for 287 schemas), number and date texts, time zones and translated texts.
3. **Two gates against blind spots:** which endpoints and documented statuses no scenario has
   compared, and which lines of Go nothing has run.
4. **A review of every part** by someone who did not write it, against the TypeScript code.
5. **Before the switch:** random requests generated from the validation rules, the existing
   integration tests of the repository against the Go server, the API gate
   (`scripts/api/verify.sh`), the browser tests of the web app, and a trial of both servers on a
   copy of the production database.

## The existing database

- Tables, row types and enums in Go are generated from `src/lib/server/schema.ts`.
- Go applies the same `drizzle/` migrations with the same journal table, so either server can
  start on a database the other has migrated. New migrations are still written with Drizzle.
- Values are sent and read as postgres.js and Drizzle do (milliseconds, `real` digits, JSON).
- Sessions, OAuth tokens, encrypted secrets, password hashes and idempotency keys are the same
  bytes, so nobody is signed out by the switch or by going back.

## State

The live server has run on Go since release 2.10.0 (31 December 2026). Until the web app became
files, SvelteKit rendered the pages in a second process, and the image could run the TypeScript
backend as well. The TypeScript backend stays in the repository as the reference and for
development.

`bun backend/tools/package-map.ts` lists every file, its place in Go and what depends on what.

## The way back

- **By itself:** a release that does not report healthy is replaced by the previous image.
- **By hand:** "Rollback" in `docs/release.md`. Images up to the last one with Bun inside also run
  the TypeScript backend: `bun --smol ./build/index.js` as the command of the container.

Nothing in the database has to be undone, and nobody is signed out, in either direction. A restored
dump is not needed and would lose what was logged since.

A new job in `src/hooks.server.ts` needs its counterpart in `cmd/server/main.go`.

### Errors in Sentry

Everything stays in the project `bissbilanz`, under the release of the image. The tag `backend` says
which server reported an error: `go` or `typescript` (`pages` before the web app became files).
Search for `is:unresolved backend:go`.

- **An error in a request** names the route, and has the stack down to the line that failed with its
  code, the address, the user agent and the app version. A database error adds the statement, the
  code and the constraint, never the values. Cookies and tokens are not sent, nor the parameters of
  the sign-in routes.
- **An error in the background** has the tag `job`: a job's name, or `startup`.
- **A crash** (`job:crash`) is reported by the next start, from a file in the container's `/tmp`. It
  is lost when the container is replaced before it starts again. When the kernel ends the server
  for lack of memory, nothing is reported; the uptime monitor and `docker inspect` show it (see
  "Memory").

The server also writes to [Logs](https://orells-organization.sentry.io/explore/logs/?project=4510948531306576)
(`backend/internal/report/logs.go`), to see what else happened around an error:

- a request that answered 400 or above, or took more than a second, with its route, status,
  duration, app version and how it identified itself (`client.identity`), linked to the trace of its
  errors. Requests that went well are not logged;
- the end of every hourly job, with its duration;
- an outside service that did not answer or refused (`service`: `openfoodfacts`, `swiss-foods`,
  `fdc`, `food-enrichment`, `widget-push`);
- every start and stop of the server.

A line may only have the fields listed in `logged`; all others are dropped before they are sent, a
user's among them. Its text is always one of the code, never that of an error, which may quote a
value. Keep it that way: the privacy policy says what the log contains. Sentry shows `[Filtered]` for
a field whose value holds a word such as "oauth"; the text of the line still names it. The
TypeScript server sends no logs.

The alert "Email me about new and returning errors" (Sentry, Alerts) covers the environment
`production` of the server, the web app and the phone apps.

"Email me about outages and error spikes" covers what that one cannot see: the uptime monitor, which
asks `/api/health` every minute and reports two failures in a row, and more than 20 errors within
15 minutes. Its environment stays empty, because an outage has none and would not match a rule for
`production`.

### Memory

Go learns the limit of the container at the start and collects garbage more often from nine tenths
of it on; the log says so (`Memory: aiming at 460 of the container's 512 MB`, the limit on the live
server since January 2027, 256 MB before). `GOMEMLIMIT` sets another value.
The limit is soft: it bounds the garbage, not what a request really needs. So nothing that grows
with an account may be held more than once: rows are decoded while they arrive, `/api/foods` writes
its answer food by food, exports load a few rows at a time, an upload is read once and its files are
parts of that buffer. In a container of 256 MB, six requests at once against an account with 16,000
foods, each with a picture, take about 120 MB in Go, ten photos of 6 MB in one upload about 140 MB.

## Keeping both the same

Every change to the server is made in TypeScript and in Go in the same pull request (`CLAUDE.md`, "Go
backend"), except for the workouts (below). A missed port shows up as a failing comparison or a stale generated file: regenerate (see
the README), port the change, compare again. New tables or routes appear in the coverage list.

## What only the Go server has

The workouts (`/api/training/*`, root `CLAUDE.md`, "Workouts") were written after the switch and
only in Go. The TypeScript server keeps their tables, for the migrations both apply, and their
input schemas, from which the API description, the clients and Go's checks are generated.

- It answers `/api/preferences` without the workout settings, like a server from before the
  workouts, so the web and the apps hide them. `bun run dev:go` runs the web app with the Go server.
- It exports no workouts, passes over them in an import, and refuses to merge away an account that
  has some (409).

After a rollback to an image from before the workouts the clients hide them in the same way. What is
stored stays, and a workout that was still to be sent is refused and kept on the device, among the
changes that can be tried again.

The comparison of both servers leaves these parts out (`backend/parity/lib/go-only.ts`); they are
tested in `tests/integration-go`.

## Known differences

Accepted because no client can depend on them:

- A path with a broken percent escape gets a plain 400 instead of the HTML error page.
- A chunked body above the limit without a sign-in answers 401 instead of 413.
- A request with an idempotency key whose chunked body is above the limit always frees the key;
  the original does so depending on timing.
- Time zone rules for future years follow the database built into each program.
- A web push service that never answers is given up after five minutes; the original waits for
  good and sends no more reminders until a restart.
- Calls to the AI service carry no `x-stainless-*` headers, which only describe the client library.
- JSON nested more than 10,000 levels deep is refused; the original stops at about 20,000.
- An `infinity` timestamp written into the database by hand no longer breaks the account export.
- Requests to other services offer gzip only as compression.
- `…/__data.json` is a 404: no page has data of its own on the server. Other methods than `GET` and
  `HEAD` on a page get a plain 405 instead of the HTML error page.
- A page is the file of the build, with a hash in its policy where the original writes a nonce.
- A `HEAD` request is answered with the length of the body it would have; the original often says 0.

Differences an operator can notice:

- Go reads no `.env` file from its working directory, trusts extra certificates from `SSL_CERT_FILE` rather than `NODE_EXTRA_CA_CERTS`, and ignores
  `REUSE_PORT`, `IPV6_ONLY` and `DEVELOPMENT`.
