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
- A route Go does not know goes to the SvelteKit server. A test fails when an API route of the
  original, or a documented one that only Go has, is missing.
- Two pages need what only the backend knows (`/login?app=…`, `/login/verify`): Go hands it over
  in internal request headers, which it removes from requests of clients.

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
   (`scripts/api/verify.sh`), the browser tests of the web app, then the trial on a copy of the
   production database.

## The existing database

- Tables, row types and enums in Go are generated from `src/lib/server/schema.ts`.
- Go applies the same `drizzle/` migrations with the same journal table, so either server can
  start on a database the other has migrated. New migrations are still written with Drizzle.
- Values are sent and read as postgres.js and Drizzle do (milliseconds, `real` digits, JSON).
- Sessions, OAuth tokens, encrypted secrets, password hashes and idempotency keys are the same
  bytes, so nobody is signed out by the switch or by going back.

## State

The live server has run on Go since release 2.10.0 (31 December 2026). Everything is ported and
reviewed; the TypeScript backend stays as the reference and as the way back.

`bun backend/tools/package-map.ts` lists every file, its place in Go and what depends on what.

## Switching, and back

The image holds both servers and needs no new setting: Go takes the port and starts SvelteKit
inside the container. A server that updates to 2.10.0 or later switches by itself. To stay on the
TypeScript backend, set the command below before the update.

After the switch, look at it: open the web app and a phone app, log something, ask over MCP, read
the container's log and Sentry (below). The next reminder and the next AI task show that the
background work runs.

Back, when something is wrong:

- **By itself:** a release that does not report healthy is replaced by the previous image.
- **By hand, without a new image:** set the command of the container to
  `bun --smol ./build/index.js` (`command:` in the compose file) and recreate it. It runs the
  TypeScript backend out of the same image.
- **By hand, with the previous image:** "Rollback" in `docs/release.md`.

Nothing in the database has to be undone, and nobody is signed out, in either direction. A restored
dump is not needed and would lose what was logged since.

The switch is all or nothing for background work: with `PAGES_ONLY=true` the SvelteKit server
runs none. A new job in `src/hooks.server.ts` needs its counterpart in `cmd/server/main.go`.

### Errors in Sentry

Everything stays in the project `bissbilanz`, under the release of the image. The tag `backend` says
which server reported an error: `go`, `pages` (SvelteKit behind Go) or `typescript` (the way back).
Search for `is:unresolved backend:go`.

- **An error in a request** names the route, and has the stack down to the line that failed with its
  code, the address, the user agent and the app version. A database error adds the statement, the
  code and the constraint, never the values. Cookies and tokens are not sent, nor the parameters of
  the sign-in routes.
- **An error in the background** has the tag `job`: a job's name, `startup`, `page-server` when
  SvelteKit ended and was started again.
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
TypeScript server and the page server send no logs.

The alert "Email me about new and returning errors" (Sentry, Alerts) covers the environment
`production` of the server, the web app and the phone apps.

"Email me about outages and error spikes" covers what that one cannot see: the uptime monitor, which
asks `/api/health` every minute and reports two failures in a row, and more than 20 errors within
15 minutes. Its environment stays empty, because an outage has none and would not match a rule for
`production`. A page server that hangs while the API answers is not an outage to this monitor; Go
replaces it by itself.

### Memory

The container holds two processes: Go and the page server (60 to 100 MB of its own). Go learns the
limit of the container at the start and collects garbage more often from two fifths of it on; the
log says so (`Memory: aiming at 204 of the container's 512 MB`, the limit on the live server since
January 2027, 256 MB before). `GOMEMLIMIT` sets another value.
The limit is soft: it bounds the garbage, not what a request really needs. So nothing that grows
with an account may be held more than once: rows are decoded while they arrive, `/api/foods` writes
its answer food by food, exports load a few rows at a time, an upload is read once and its files are
parts of that buffer. In a container of 256 MB, six requests at once against an account with 16,000
foods, each with a picture, take about 120 MB in Go, ten photos of 6 MB in one upload about 140 MB.

### The trial

`backend/trial/trial.sh`, on a computer with Docker that reaches the server over SSH:

```bash
git clone --depth 1 https://github.com/OrellBuehler/bissbilanz.git
bissbilanz/backend/trial/trial.sh --host USER@SERVER
```

It runs two servers, a PostgreSQL and the comparison at once, which is too much for a small server.
With `--host` the server only hands out the copy: `pg_dump` runs in the container of its database
and `tar` in the one of the app, no container is started and no file written there. The copy and the
settings of the server are on the computer until the end of the trial (with `--keep` until the next
one). On a server with 4 GB of free memory the script also runs right there, without `--host`, and
no data leaves it.

It only reads the running server: it dumps the database, copies the pictures and reads the
container's settings and limits. Then it starts both servers on their own copy, in containers
without a way out to the internet, compares them and removes everything. It checks:

- Go starts with the real settings, on the real limits (memory, read-only file system, user). Both
  servers get these limits. One that runs out of memory is started again and the comparison goes on;
  the report says so, with the memory each server used for every account. Only for Go is that a
  failure: the TypeScript server goes on with 3 GB, so that there is something to compare with.
- After the start, every row of both copies is the same: Go migrates nothing the other would not.
- The reads the apps and the web make, for the 25 busiest accounts (`--users`): foods, recipes and
  supplements, days, months and ranges, the pictures, the export, the pages, the reading MCP tools.
- Saves like those of the apps on each of these accounts' own data, a merge of foods, and each export
  restored into a new account, then every row again.
- The way back: the TypeScript server on the database the Go server has written to.

The report, printed and written to `bissbilanz-trial-<time>.txt`, names routes, fields and counts,
no names, ids or values (with `--show` it does). The log of a server that does not start is shown on
the terminal only. It needs 5 GB of space and 4 GB of free memory (2 GB with an image that is built
already) and takes about ten minutes. No release may be published while it copies: the restart
would end it. The built image `bissbilanz-trial` stays.

## Keeping both the same

Every change to the server is made in TypeScript and in Go in the same pull request (`CLAUDE.md`, "Go
backend"), except for the workouts (below). A missed port shows up as a failing comparison or a stale generated file: regenerate (see
the README), port the change, compare again. New tables or routes appear in the coverage list.

## What only the Go server has

The workouts (`/api/training/*`, root `CLAUDE.md`, "Workouts") were written after the switch and
only in Go. The TypeScript server keeps their tables, for the migrations both apply, and their
input schemas, from which the API description, the clients and Go's checks are generated. After a
fall back to it:

- It answers `/api/preferences` without the workout settings, like a server from before the
  workouts, so the web and the apps hide them. A workout that was still to be sent is refused and
  kept on the device, among the changes that can be tried again.
- What is stored stays. An export leaves the workouts out, an import passes over them, and merging
  away an account that has workouts is refused (409).

The comparison of both servers leaves these parts out (`backend/parity/lib/go-only.ts`); they are
tested in `tests/integration-go`. The trial above does not know them: it was for the switch, and
would report them as differences.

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
- A `HEAD` request is answered with the length of the body it would have; the original often says 0.

Differences an operator can notice:

- Two processes run in the container, each with its own database pool: up to twice
  `DATABASE_POOL_MAX` connections.
- Go starts a page server that ended again (after 1 to 30 seconds) and replaces one that has not
  answered for about two minutes. Until then pages answer 502; `/api/health` speaks for the API only.
- The consent page fetches a client's metadata document itself, so a client named by a URL is asked
  twice.
- Go reads no `.env` file from its working directory (Bun does, so the page server still would),
  trusts extra certificates from `SSL_CERT_FILE` rather than `NODE_EXTRA_CA_CERTS`, and ignores
  `REUSE_PORT`, `IPV6_ONLY` and `DEVELOPMENT`.
