# Go backend

A drop-in replacement for the server part of Bissbilanz: same address, same environment,
same database, same uploads, same answers down to the byte. The TypeScript code stays the
authority. Where the two differ, the Go code is wrong. The one exception are the workouts
(`internal/training`): they exist here only, see "What only this server has".

The Go server answers the API, MCP, sign-in and uploads, and serves the web app that `bun run build`
made: `WEB_DIR` names the folder with `client` (the files for the browser) and `pages` (the public
pages as finished HTML, `app.html` for everything the browser renders, `routes.json` with the
addresses there are). Without it every page answers 501. With arguments the same program is the
command line of `docs/self-hosting.md`: `go run ./cmd/server account create anna`.

The plan, how sameness is proven and the known differences are in `docs/plans/go-backend.md`.

## Commands

From the repository root. Needed: the Bun of `.bun-version`, the Go of `backend/go.mod`, Docker,
and once:

```bash
bun install && bun run paraglide:compile
docker run -d --name parity-pg -p 127.0.0.1:55432:5432 -e POSTGRES_USER=parity \
  -e POSTGRES_PASSWORD=parity -e POSTGRES_DB=parity postgres:18 -c max_connections=400 -c fsync=off
```

The harness and the Go tests use that database (`PARITY_DATABASE_URL` names another one; Go tests
that need it are skipped without). The harness builds both servers itself.

```bash
bun backend/parity/run.ts                         # everything, a few minutes
bun backend/parity/run.ts foods '^recipes: copy'  # scenarios whose "file: name" matches
bun backend/parity/run.ts foods --lines='^internal/foods'   # Go lines nothing has run yet
bun backend/parity/run.ts foods --coverage='/api/foods'     # endpoints and statuses not compared
bun backend/parity/run.ts --fuzz=40 '/api/foods'            # random requests, compared the same way
bun backend/parity/run.ts foods --ts-only         # checks the scenario itself, TypeScript on both sides
bun backend/parity/run.ts foods --one-connection  # hangs where a transaction wants a second connection
bun backend/parity/run.ts foods --keep            # keeps logs in backend/.parity/runs/<run>/

bun run test:integration-go       # tests/integration-go, and tests/integration-db against the Go server

cd backend && gofmt -l . && go vet ./... && go test ./...

bun backend/tools/package-map.ts [package]        # where each TypeScript file goes
backend/tools/bun.sh --preload ./backend/tools/vectors/preload.ts backend/tools/vectors/<name>.ts   # record answers
backend/tools/worktree.sh foods                   # a checkout to work in beside others
```

After a change to the TypeScript code, regenerate what was derived from it:
`export-schemas.ts` (Zod schemas, nutrient catalog, zone names), `export-db.ts` (tables),
`export-messages.ts` (texts), `export-constants.ts` (reference values, food groups, lowest app
versions) and every recorder, all in `backend/tools/`, then run everything.

The reference is the Bun of the Alpine image, in which the TypeScript server ran in production.
`backend/tools/bun.sh` runs exactly that one without a container, the harness starts the TypeScript server with it, and everything that records
answers has to use it too: another build of Bun gives other last digits for `Math.sin` and
`Math.atan2`.

## How sameness is proven

1. **Scenarios** (`parity/scenarios/*.ts`): both servers run on their own copy of one database.
   Each request goes to both; status, headers and body must be equal byte by byte, and so must
   every row, uploaded file and call to an outside service afterwards.
2. **Vectors** (`tools/vectors/*.ts`): the TypeScript function is called with many inputs and
   its answers recorded; the Go port has to give the same (`internal/vectors`). For calculations,
   parsers and texts. Record the shared fixtures' inputs (`tests/fixtures/shared`,
   `analytics-parity`) too.
3. **Random requests** (`--fuzz`): sequences drawn from the OpenAPI document, valid and not, with
   ids of the user, of others and of nobody, retries and old edits. A failure prints its seed; repeat
   it with `--seed=N --fuzz=1` and turn what it found into a scenario.
4. **`--lines`**: a line of Go neither of them has run is a claim nobody checked. Write the
   scenario or the vectors for it; only what cannot happen may stay, and the pull request says so.

A scenario must fail when the port is wrong. Prefer inputs at the edges: empty and missing
fields, `null`, wrong types, someone else's ids, unknown ids, retries, old `X-Client-Edited-At`,
ties in an order, days without data, the day around midnight in the user's time zone, umlauts and
emoji, zero and huge numbers.

### What only this server has

The workouts have no original to compare with. Their routes are described in
`src/lib/server/openapi.ts` and `validation/training.ts` like all others (`internal/routes_test.go`
checks that each described route exists), and their tests are in `tests/integration-go`: a test sends
`request(user, 'PUT', '/api/training/…', { body })` to the Go server and reads the database.
`parity/lib/go-only.ts` names what the comparison leaves out of answers both servers give
(settings, export). Nothing else belongs there: a change to anything both have is made in both.

### Writing scenarios

`parity/scenarios/weight.ts` is the model; `parity/lib/scenario.ts` documents the options.

- `t.user()` is a new user with a small seeded diary (`user.ids.food`, `.recipe`, … as in
  `tests/integration-db/sync-fixtures-seed.ts`); `t.user({ empty: true })` has nothing. Never
  count on rows of another scenario. `t.sql` adds what the seed lacks, on both sides.
- Any answer from 400 up needs `status: N` (or the scenario option `{ refusals: true }` for 4xx).
  A 500 of the original is behaviour as well: compare it with `status: 500`.
- `step.ref('entry.id')` is a value of an answer for use in later requests; it is filled in per side.
- Ids and times made by the servers are replaced by labels, so do not mask them yourself.
  `mask: ['access_token']` is for random secrets.
- A scenario that fakes an outside service (`t.mock(host, handler)`), checks calls to one, or
  changes something global (settings, limits per server) is `{ serial: true }`.
- Work in the background: `t.until('why', 'select 1 from … where …')` waits for it on both sides.
- Another environment or time of day: `profile: { name, env, now }`. Each profile starts two more
  servers, so share them; name one profile per purpose.
- Keep a file's run below ten seconds. No fixed sleeps.
- Of a page only what it says is compared, with its status, language, policy and cookies: the
  TypeScript server renders it for the request, the Go server sends the file of the build.

## How the code is laid out

`tools/package-map.ts` says which package a TypeScript file belongs to, and that the packages do
not need each other in circles. Keep to it. `internal/weight` is the model of a ported area:
`weight.go` holds what `src/lib/server/weight.ts` does, `routes.go` its `+server.ts` files, and
`internal/routes.go` registers it. For big areas the routes are a package of their own
(`foods/routes`).

| Package                                                          | What it is                                                                                                          |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `web`                                                            | requests, answers, cookies, router; SvelteKit's behaviour                                                           |
| `api`                                                            | errors and their answers, guards (`Authed`, `WithResource`), body parsing, rate limits                              |
| `lww`                                                            | `X-Client-Edited-At`: last write wins, 409 on conflicts                                                             |
| `db`                                                             | SQL with Drizzle's and postgres.js's behaviour; tables and row types are generated                                  |
| `zod`                                                            | every exported Zod schema by its TypeScript name (`mcp:<tool>` for MCP inputs)                                      |
| `js`                                                             | what JavaScript does differently: `Object` (key order), `Stringify`, `Round`, `NumberString`, dates, UTF-16 lengths |
| `intl`                                                           | time zones, `localeCompare`                                                                                         |
| `messages`                                                       | translated texts                                                                                                    |
| `clock`                                                          | `Date.now()`; never call `time.Now()` directly                                                                      |
| `outbound`                                                       | every request to another server                                                                                     |
| `report`                                                         | Sentry; background work runs in `report.Go`, or in `report.Guard` where its caller waits                            |
| `app`                                                            | the open database and the configuration                                                                             |
| `pages`                                                          | the built web app                                                                                                   |
| `cli`                                                            | the commands for accounts and admins (`scripts/account.ts`, `scripts/admin.ts`)                                     |
| `dates`, `nutrition`, `nutrients`, `labels`, `meals`, `schedule` | shared rules                                                                                                        |

## Rules for porting

- Read the whole TypeScript file and everything it calls before writing. Port what it does, not
  what it should do. Keep bugs, odd texts and the order of checks; note a bug worth fixing in your
  report instead of fixing it.
- **Order matters** wherever it shows: keys of an answer (`js.NewObject`, struct field order),
  columns of `select()` (schema order), rows (keep every `order by`; without one, keep the same
  plan by writing the same SQL shape), checks before writes, which error comes first.
- **SQL**: write the statement Drizzle would send, with `?` parameters. A `where` built from
  optional conditions uses `db.Where`/`db.And`, `inArray` is `db.In` (an empty list is `false`),
  `onConflictDoUpdate` and `returning` are appended. Insert and update through `db.InsertInto`
  and `db.UpdateSet` with a `js.Object`: a missing or undefined key means default or unchanged,
  nil means null. A `date` column is a string, `timestamptz` a `time.Time` in milliseconds.
- **Numbers** are `float64` as in JavaScript, integers in answers included; sum in the same order.
  Rounding is `js.Round` (half up, also below zero) or the function the original uses. No `math.Round`.
- **Text** lengths and slices count UTF-16 units (`js.Len`, `js.Slice`); trimming is `js.Trim`;
  upper and lower case `js.ToUpper`/`ToLower`; sorting strings without a collation is `js.Compare`;
  `localeCompare` is `intl.LocaleCompare`. JavaScript's `sort` is stable: `slices.SortStableFunc`.
  RE2 has no lookaround and its `\s`, `\b`, `\w` are ASCII only: check each expression.
- **undefined and null** differ in answers: undefined keys are left out. Use `js.Opt`, a missing
  key of a `js.Object`, or `omitempty` where the zero value cannot occur.
- **Errors**: `*zod.Error` answers 400 with details. Where the original throws a bare `ZodError`
  or wraps an error in `new Error(…)`, the answer is a 500: return `errors.New(err.Error())`.
  `api.Fail(status, message)` is `ApiError`. Routes that call `error()` or `redirect()` of
  SvelteKit use `web.Error` and `web.Redirect`.
- **Contexts**: work uses `e.Ctx()`, which outlives the client's connection as in the original;
  only streams end with `e.Client()`. `void somePromise()` is `report.Go(name, func)` with
  `context.WithoutCancel`.
- **Shared state** of a module (caches, maps, limits, single flights) was safe in JavaScript
  because only one thing runs at a time. In Go it needs a mutex, and read-then-write sequences on
  the database keep whatever protection they had there.
- `Promise.all` over queries may run one after the other or in goroutines; the answer must not
  depend on it, and the first error in the original's order wins.
- **Memory** is short (512 MB on the live server). A result that grows
  with the account is not held twice: `db.Each` hands over one row at a time, uploads and stored zip
  entries are parts of the body and must not be written to.
- Outgoing requests: same URL, method, headers and body, same timeouts and limits, through
  `outbound`. The harness compares them.
- If something you need belongs to a package that imports yours, declare what you need as a
  variable in your package (`var NotifyWidgets = func(…) {}`) and list it in your report. Do not
  port into someone else's package.
- Comments say what the code cannot. Doc comments name the TypeScript function when the name
  differs. No comments that retell the code.
- Do not change `src/`, the generated files by hand, or the harness to make a scenario pass. If
  the harness is wrong, fix it there and say so.

## Before you hand over

`gofmt`, `go vet`, `go test`, your scenarios, `--fuzz=100` for your routes, `--lines` for your packages without unexplained
gaps, `--coverage` for your routes, then the whole harness once.
