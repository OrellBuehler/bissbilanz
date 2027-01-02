# Bissbilanz - Food Tracking Application

A calorie and macro tracking application with AI-assisted logging via MCP integration.

## Project Overview

Bissbilanz is a food tracking application that allows users to:

- Track calories and macros (protein, carbs, fat, fiber)
- Create and manage a personal food database
- Build recipes with multiple ingredients
- Log daily food entries organized by meals
- Set and track daily macro goals
- Scan barcodes to quickly add foods
- Track body weight, sleep, and supplements
- Calculate maintenance calories from weight trend + food log
- Use AI agents via MCP to assist with logging
- Access the app offline via PWA

**Authentication:** sign-in required on web (no guest access) — Infomaniak, Google or Apple, whichever providers have credentials configured, and a username and password where the server has local accounts switched on (off on the official server); passkeys and two-factor sign-in for every account (see "Sign-in"). The mobile apps additionally support an anonymous local-only mode; its data is migrated to the account on first sign-in.

## Tech Stack

### Core

- **Frontend:** SvelteKit 3.x with Svelte 5 (runes)
- **Runtime:** Bun for development and the build, Go in production (see "Go backend")
- **Database:** PostgreSQL
- **ORM:** Drizzle ORM with drizzle-kit
- **Authentication:** OIDC (Infomaniak, Google, Apple), optional local accounts (Argon2id through `Bun.password`), passkeys (`@simplewebauthn/server` and `/browser`), TOTP (own code, RFC 6238)
- **Build:** @sveltejs/adapter-bun and `scripts/static-pages.ts` (config lives in `vite.config.ts`, there is no `svelte.config.js`; CSP directives in `csp.config.ts`; public env vars declared in `src/env.ts`). `build/client` and `build/pages` are what production serves; `build/index.js` is the TypeScript server, which assumes https: set `ORIGIN` when running it over plain http

### UI & Styling

- **Components:** shadcn-svelte (restyled to Ledger) and the Ledger building blocks in `src/lib/components/ledger/`
- **Styling:** Tailwind CSS 4.x
- **Icons:** @lucide/svelte

### Features

- **PWA:** SvelteKit service worker (`src/service-worker/`) with workbox-precaching and workbox-window
- **Barcode Scanning:** @zxing/browser + @zxing/library (pure TypeScript)
- **AI Integration:** @modelcontextprotocol/sdk (MCP TypeScript SDK)
- **i18n:** @inlang/paraglide-js (en, de locales)
- **Charts:** layerchart
- **Date Handling:** @internationalized/date
- **Food Data:** Open Food Facts API
- **Offline Storage:** Dexie (IndexedDB)
- **iOS widget push:** WidgetKit push updates over APNs from `src/lib/server/widgets/` (token-based ES256 JWT, `node:http2` because Bun's `fetch` cannot reach APNs; optional `APNS_*` env, a silent no-op when unset). Writes that change what the widgets draw (`affectsWidgets` in the server hook, `WIDGET_TOOLS` and `WIDGET_TOOL_CONDITIONS` for MCP and chat tools, the activity-goal preferences, an AI task's auto-log and applied corrections) call `notifyWidgetChange`, which coalesces per user (15 s burst, 15 min per installation) and skips the device that made the change. A new route or tool that changes entries, goals, the activity adjustment, day properties, weight, foods, recipes, supplement logs or meal types belongs in those lists; every other writing MCP tool goes into `NON_WIDGET_WRITE_TOOLS` (a test fails on a tool in neither). Only a 410 drops a push token (and `BadDeviceToken` that one token); configuration errors pause pushes for an hour and are reported once, 429 and 5xx retry with backoff. An account keeps its 10 most recently refreshed installations. iOS side: `mobile/iosApp/CLAUDE.md`

### Development

- **Type Checking:** TypeScript (strict) via svelte-check
- **Package Manager:** Bun
- **Formatting:** Prettier (runs in pre-commit hook and as part of `bun run check`)

## Development Commands

```bash
# Install dependencies
bun install

# Start dev server
bun run dev
bun run dev:go                  # The same with the Go server answering, as in production; workouts need it

# Type checking (no longer rewrites files; svelte-check warnings are ratcheted by scripts/svelte-check-baseline.json)
bun run check
bun run format                  # prettier --write .
bun run lint                    # ESLint (type-aware); old violations live in eslint-suppressions.json

# Verify before pushing
bun run verify                  # CI Quality + api:check, no rewrites, per-step pass/fail summary
bun run verify:changed          # fast path: changed files only (--base = vs origin/main); exits 0 if nothing relevant changed
# Pre-commit (prettier, eslint) and pre-push (verify:changed --base, ktlint for changed mobile modules) run via prek

# Database operations
bun run db:generate    # Generate migrations from schema
bun run db:migrate     # Run migrations (applied automatically on dev server start too)
# NOTE: Do NOT use db:push — see "Migration Safety" in Database section

# Testing
bun run test                    # Unit tests (vitest)
bun run test:watch              # Watch mode
bun run test:integration-db     # DB integration tests (Testcontainers, requires Docker)
bun run test:integration-go     # The same against the Go server, and the tests of what only Go has (needs Docker and Go)
bun run test:mobile             # Playwright e2e tests
bun run test:mutation --concurrency 4   # Stryker on the `mutate` list in stryker.config.json, as CI runs it (10-15 min); report in coverage/mutation/index.html
bun run test:mutation --mutate src/lib/units.ts   # one file; its dry run still runs every related test (~4 min for units.ts, seconds for a leaf util)

# API codegen (OpenAPI spec + TS/Kotlin clients)
bun run api:generate            # Regenerate after changing API routes or validation schemas
bun run mcp:generate            # Regenerate docs/mcp-tools.json after changing MCP tools/prompts
bun run api:check               # Quick TS-only staleness check (no Docker)
bun run api:fixtures:sync       # Regenerate tests/fixtures/sync (what the Go server sends and every client decodes; needs Docker and Go)
scripts/api/verify.sh           # Full API stability gate, same as CI (needs Docker)
```

## Code Conventions

### General

- **Always use `bun` and `bunx`** instead of `npm` and `npx`

### TypeScript

- Use strict type checking
- Prefer `type` over `interface` for object shapes
- Use Zod for runtime validation (API inputs, MCP tool schemas)

### Svelte

- Use Svelte 5 runes (`$state`, `$derived`, `$effect`)
- Component files: PascalCase.svelte
- Prefer composition over complex components

### Database

- Use Drizzle ORM exclusively (no raw SQL unless necessary)
- Run `bun run db:generate` after schema changes (NEVER `db:push`)
- Use migrations in production

#### Migration Safety (CRITICAL)

- **NEVER use `db:push`.** It applies changes without updating the Drizzle migrations journal. Since `hooks.server.ts` runs `runMigrations()` on every server start, and production deployments rely on migrations, `db:push` will cause failures.
- **Only workflow:** Edit schema → `bun run db:generate` → verify generated SQL → let `runMigrations()` apply on dev server start (or `bun run db:migrate` manually).
- **Always verify** the dev server starts cleanly (`bun run dev`) after any schema change — migration errors surface as 500s on every page.

### API & MCP contract

Routes under `src/routes/api/`, `src/lib/server/validation/` and the MCP tools are a public contract: additive changes only, never remove/rename/tighten, semantic changes are breaking, and migrations are expand/contract (no `DROP`/`RENAME`/type change in the release that stops using the column). Validate inputs with Zod, regenerate with `bun run api:generate`, and run `scripts/api/verify.sh` before a PR that touches routes, schemas, MCP tools or migrations. Every released app keeps working: `verify.sh` compares the spec with every release still served, and a new field shipped builds do not send back needs a recorded write in `tests/fixtures/shipped/writes.json`, so their saves never wipe it. Full rules (route conventions, response contracts, deprecation flow, deploy order, forced updates): `src/routes/api/CLAUDE.md`, `src/lib/server/CLAUDE.md` and `docs/api-stability.md`.

### Go backend

`backend/` is the Go server that runs in production: it answers the API, MCP, sign-in and uploads and serves the built web app; the image has no Bun. The TypeScript handlers under `src/routes/` and `src/lib/server/` stay: they are the reference the Go code is compared with, and what `bun run dev` runs. How it works and how to port: `backend/README.md`; the plan, the way back and the known differences: `docs/plans/go-backend.md`.

- **The web app has no server of its own.** The pages behind the sign-in are rendered in the browser (`ssr = false` in `src/routes/(app)/+layout.ts`), the public ones become HTML files at build time (`prerender`, English and German). So no `+page.server.ts`, no form actions and no `event.locals` in a page: what a page needs from the server it asks for under `/api/`. A redirect that has to happen before a page is sent goes into `src/lib/server/page-redirects.ts` and `backend/internal/hooks/pages.go`. Only what `src/env.ts` declares is known at run time.

- **Every change to the server is made twice in the same pull request**, first in TypeScript, then in Go, with the same status, headers, body bytes and rows. The workouts are the exception: their server part is in Go only (see "Workouts"). That includes routes, validation, MCP tools, background jobs in `src/hooks.server.ts`, and server rules shared with the web. A fix for the live server is not done until the Go side has it.
- After a change to Zod schemas, `schema.ts`, texts or constants, regenerate what Go derives from them (`backend/tools/export-*.ts` and the recorders in `backend/tools/vectors/`). Never edit those files by hand.
- Add a scenario to `backend/parity/scenarios/` for what is new and run `bun backend/parity/run.ts` with `--coverage` (needs Docker). It must report no differences and list no route or documented status that nobody compares.
- Migrations are written with Drizzle only. Both servers apply the same `drizzle/` files.

### Sign-in

The code is in `src/lib/server/local-auth/`, the pages are `/login`, `/login/verify` and Settings › Security (`src/routes/(app)/settings/security/`), the texts `messages/sign-in/` (keys `signin_*`). Operators read `docs/self-hosting.md`.

- **Local accounts** exist only with `LOCAL_ACCOUNTS_ENABLED=true` (off by default, off on the official server); signing in, signing up and adding a password check `config` first. `LOCAL_SIGNUP_ENABLED` opens or closes the form for new ones; unset, it is open unless `SIGNUP_ALLOWED_EMAILS` is set, because a username proves no address. The username is an identity with `provider = 'local'` (`identities.subject`, the form `usernameKey` in `$lib/auth-rules.ts` gives), the password hash a row in `local_credentials`; the account may have no email. The server sends no mail, so passwords are reset on the command line: `./server account create|reset-password|disable-2fa` in the image (`backend/internal/cli`, next to `./server admin`), `scripts/account.ts` and `scripts/admin.ts` in development.
- **Passkeys and two-factor sign-in** work for every account, provider accounts included, with no switch. Passkeys belong to the host of `PUBLIC_APP_URL` and are not offered at an IP address or without https (`passkeysAvailable`; localhost is fine). An account whose only other way in is a password cannot use its passkey while local accounts are off.
- **One end for every sign-in:** `completeSignIn` in `local-auth/sign-in.ts`, whatever the first factor was. It asks for the second factor (authenticator code or one of ten recovery codes) after a password and after a provider, never after a passkey. A new way to sign in must go through it, or it skips the second factor.
- **Back to an assistant:** `/api/oauth/authorize` and the consent page send a browser without a session to `/login?redirect=…`, and every way to sign in hands that address on until the session exists (`returnAddress` in `$lib/auth-rules.ts`; with a provider it waits on the server, because Apple's answer carries no cookies). Only the address of an authorization request counts, anything else ends on Today.
- **Changes to how an account signs in** (password, passkeys, two-factor, connected providers) ask `requireConfirmation` for a proof within the last 15 minutes when the account has one to give (with two-factor on, the password alone is not one). They need a web session (`securityRoute`), except disconnecting a provider, which the apps' tokens may do as before. The last way to sign in cannot be removed.
- **Merging two accounts** of one person (Apple first, Google later) is for administrators only: "Merge accounts" on a user's page in `/admin` (`MergeAccountsDialog.svelte`, `POST /api/admin/users/{id}/merge`, `account-merge.ts`). Users have no way to do it themselves and the apps show nothing of it; connecting a provider that already has an account of its own stays refused. The account of the page stays; the other one moves into it in one transaction and is deleted, with its sessions, tokens and assistants. Everything both can have is kept; where only one can exist (goals, settings, a day's weight or sleep), the administrator picks whose counts, a day's properties fill each other's gaps, and the training module stays on when either had it on. Equal foods become one. An administrator's account is never the one deleted, a merge is refused while an assistant works for the other account (409), it asks `requireConfirmation` like a change to a sign-in, and it is written to the audit log (`account.merge`).
- Refusals are `{ error, code }` with an `AuthErrorCode` (`$lib/auth-rules.ts`), which the web maps to a text. An unknown username costs the same hashing time and gets the same answer as a wrong password. The stored authenticator key is encrypted with `SESSION_SECRET`, recovery codes are hashed. Never log a password, code, ticket or key.
- **The apps** never take a password, passkey or code themselves: `/api/auth/providers` says `localAccounts` and `passkeys` (both optional, absent on older servers), and the button "Password or passkey" (or "Continue with a passkey" where there are no local accounts) opens `/api/auth/mobile/login?provider=local` with `state` and a required S256 challenge, which ends in the app's usual callback. Native Sign in with Apple sends `state` and `code_challenge` too: for an account with a second factor the answer is 409 `two_factor_required` with a `continue_path` the app opens in the browser.

### Activity-adjusted budget

With the `activityGoalAdjustment` preference on, a day's goals are raised by `activityCreditPercent` of its `activityCalories` (day properties, manual or imported from Apple Health / Health Connect; each phone counts its workouts only, the default, or all active energy, "What counts" in its health settings, and neither the server nor the other clients know which). New accounts and fresh installs start at 50; a stored value is never changed, and a missing one (old cached copies) reads as 100. One rule on every platform: `adjustGoalsForActivity` in `$lib/utils/activity-goals.ts`, `analytics/ActivityGoals.kt` and `PhoneShared/Models/Goals.swift`, pinned by `tests/fixtures/shared/goal-rules.json`. Every screen that measures a day against its goals uses that day's adjusted goals (calendars with `adjustCalorieGoalForActivity` and the calendar's `activityCalories`). The app screens that show a raised budget say by how much ("+N kcal from activity"); the home screen widgets and watch faces show the raised figure without naming the bonus. `/api/stats/daily` returns the base goals and each day's `activityCalories`, `/api/stats/calendar` and the MCP `get_calendar_stats` each day's `activityCalories`, and the clients adjust; `/api/goals` and `get_goals` return the base goals only, without activity; the MCP `get_daily_status` reports the adjusted day (`baseGoals`, `activityBonus`); maintenance calories ignore activity.

### Today's big number

The account preference `todayHeroFigure` picks the hero figure of Today (web, iOS, Android; past days use it too): `remaining` (the default), `eaten` or `budget`. It is read from `GET /api/preferences` (and the `PATCH` response, and MCP `get_preferences`) and written with `PATCH /api/preferences` or MCP `update_preferences`. Requests accept those three values only. The response field is a string marked `x-extensible-enum`, optional in the spec because cached copies from older builds lack it; a client matches it exactly and reads anything else (absent, unknown, other casing, empty) as `remaining`. Changing it does not push the iOS widgets; the home screen widgets, Wear OS and Apple Watch keep showing calories left.

Order of operations: first round the day's calories and its activity-adjusted calorie goal half up to whole kcal (E and G), then L = G − E, over = E > G, and the bar fills with E / G (clamped). Every figure and caption comes from E, G and L, never from a rounded difference: 1234.5 kcal against 2000 is "1235 eaten" and "765 left", 2000.4 against 2000 is "0 left", not over. Every mode shows the same three numbers:

| `todayHeroFigure` | Figure and label                       | Left caption                 | Right caption                |
| ----------------- | -------------------------------------- | ---------------------------- | ---------------------------- |
| `remaining`       | L "kcal left"; over: E − G "kcal over" | "E eaten"                    | "G goal"                     |
| `eaten`           | E "kcal eaten"                         | "L left"; over: "E − G over" | "G goal"                     |
| `budget`          | G "kcal budget"                        | "E eaten"                    | "L left"; over: "E − G over" |

- Over the goal the bar turns destructive in every mode, and so does the big number in `remaining` and `eaten`; in `budget` the big number is always the accent. The captions, "N over" included, stay in secondary ink on every platform.
- The activity note keeps the place each platform shows it today, in every mode: on the web "+N activity" after the left caption, on iOS and Android their own activity line under the hero. The fixture's `activityNote` is the bonus amount only, not a position.
- No goal: the apps keep their fallback to default goals (iOS `Goals.defaults`, Android `DefaultGoals.CALORIES`). The no-goal state applies only where a platform really has no goal (the web) or G rounds to 0: every mode then shows E "kcal" with "No calorie goal set" and "Set a goal", without a bar (iOS leaves "Set a goal" out: its goals editor is a Settings sheet with no route from Today).
- The figure and its label are read together by assistive tech; the bar is "Calories eaten against the goal", "E of G kcal".
- For the app ports: the local-data migrators (iOS `LocalDataMigrator`, Kotlin `LocalDataMigrator`) send the field only when it was set locally, like `biologicalSex`, or signing in resets the account's choice; Android `PreferencesRepository.applyUpdate` must copy it into the cached preferences.

One rule: `todayHero` in `$lib/utils/today-hero.ts`, `analytics/TodayHero.kt` (Kotlin shared) and its Swift port `TodayHero.resolve` (`Bissbilanz/Views/Dashboard/TodayHero.swift`), pinned by `tests/fixtures/shared/today-hero.json`.

### Ratings

Foods and recipes carry `rating` (1 to 5 stars, null while unrated) and `ratingNote` (up to 500 characters), written through the ordinary food and recipe updates; an absent field keeps the stored value, null clears it, and clearing the stars keeps the note. Favourites are the heart on every platform, stars always mean a rating. Food packages never carry ratings (they are the user's own), the account export and import do, a duplicated recipe starts unrated, and merging foods takes stars and note together from one food (the keeper's when it has either). Clients send an explicit null to clear, and a cached food or recipe without the fields reads as unrated.

- **Remove** (in the section's header once there are stars or a note) clears both in one update and turns into "Undo" in place, until the next star or note, for as long as the screen is there; there is no question before it and no toast.
- **Rated list** (Foods, tab "Rated"): regular foods grouped from five stars down, by name, with the note as the second line; typing narrows this list only.
- **"How was it?"** (Today, today only): asks about yesterday's biggest entry (at least 250 kcal, whole entry; a tie goes to the smaller entry id) of an unrated food or recipe, never about a quick entry or a supplement. At most one question a day, each item once, and only after the user has rated something. What was asked is kept per device. The account preference `showRatingPromptWidget` switches it off for good: on by default, a client reads a missing field as on, and the dashboard layout editor of each platform has it as a fixed first row (no `widgetOrder` key, since the card always sits under the headline). While it is off a client neither draws nor looks for the question. The local-data migrators send it only when it was set locally, in a `PATCH` of its own that may answer 400 on an older server; changing it does not push the iOS widgets. One rule: `ratingPrompt` in `$lib/utils/rating-prompt.ts`, `util/RatingPrompt.kt` (Kotlin shared) and `Utilities/RatingPrompt.swift`, pinned by `tests/fixtures/shared/rating-prompt.json`.

### Assistant enabled

When an admin gives a user access to the assistant, Today says so once: "The AI assistant is now enabled for you", with "Start a chat" and a way to put it away. There is no server field and no push: each device remembers that it saw the account without access (`claude.chat.blockedReason` `no_access` in `GET /api/preferences`) and shows the note once `claude.chat.available` is true, until it is put away or the chat is opened with access on that device. A spent budget, a switched-off server or an unknown capability is not missing access, so an account that always had access and a device that never saw it without hear nothing. Signing out forgets it; Local mode never shows it. One rule: `aiUnlock` in `$lib/utils/ai-unlock.ts`, `util/AiUnlock.kt` (Kotlin shared) and `Utilities/AiUnlock.swift`, pinned by `tests/fixtures/shared/ai-unlock.json`; the flag is `aiUnlockPending` in the Dexie preferences row (web), `PreferencesRepository` keeps it in the apps.

### Nutrient reference values

The account preference `nutrientReferenceSet` picks the micronutrient reference values the nutrient insights compare with: `us` (the default, the US DRI table `RDA_VALUES`), `ch` (the Swiss FSVO/BLV values of June 2022, `SWISS_REFERENCE_VALUES`) or `custom` (the user's own values in `customNutrientReferences`). Both live in `analytics-parity/constants.json` (`rda`, `rdaCh`, generated by `bun run constants:generate`). Read and written like `todayHeroFigure`: `GET`/`PATCH /api/preferences`, MCP `get_preferences`/`update_preferences`; requests accept the three values only, the response field is an optional `x-extensible-enum` string, and a client matches it exactly and reads anything else (absent, unknown, other casing) as `us`.

- `customNutrientReferences` maps a nutrient key of the US table to a positive amount in that nutrient's unit (no conversion, the same for both sexes); `null` clears it. Requests are refused for an unknown key or a value above 100 times the larger US value (the bound rounded to two decimals, so manganese allows 230 mg, not 229.99999999999997); the resolver ignores such values too. The map is only used while the set is `custom` and is kept when the user switches sets; a write replaces it as a whole, and the assistant chat asks before an `update_preferences` call drops one of its keys. The web editor ("Copy from US / Switzerland") saves only values that differ from the US value the field falls back to (`customReferencesPayload`), so a copied US value keeps the US row with its EAR and energy scaling.
- One resolver decides the table: `nutrientReferenceTable(set, custom)` in `$lib/analytics/nutrient-reference-sets.ts` and `analytics/NutrientReferenceSets.kt`, pinned by `tests/fixtures/shared/nutrient-references.json`. Every row keeps the US order and says where it came from (`source`): `ch` takes the Swiss row and the US one where there is none (chromium); `custom` takes the user's value as an AI for both sexes (sodium stays a ceiling), without energy scaling, and the US row for every key without a usable value. A Swiss PRI carries EFSA's Average Requirement as its EAR (EFSA DRV summary report 2017), so below it is `likely_inadequate`; vitamin D and iodine (EFSA sets no AR) and thiamin and niacin (their ARs are per energy, which the table cannot hold) have none, so below those is `uncertain`, never `likely_inadequate`.
- Niacin is compared as niacin equivalents (NE): both tables give `vitaminB3` in NE while a food stores preformed niacin only, so where intake is measured against the table (the server's nutrient gap report: the web adequacy card, `/api/analytics/nutrient-gaps`, MCP `get_nutrient_gaps` / `find_nutrient_sources` / meal plan gaps) it is estimated as niacin + protein (g) / 6, custom values included (`referenceIntake` in `$lib/analytics/niacin-equivalents.ts`, pinned by `nutrient-references.json`). A day with no niacin data stays unmeasured, never protein / 6 alone. The row keeps `avgIntake` as the logged niacin and adds `assessedIntake` and `intakeBasis: "niacin_equivalents"`; `pct`, `verdict` and `deficitPerDay` follow the estimate, while its contributors and the `find_nutrient_sources` candidates stay in preformed niacin. Stored values, daily totals, health exports and food pages stay preformed niacin. Kotlin and Swift compare no niacin (the mobile adequacy card has seven nutrients), and a Kotlin test fails if one is added without porting the rule.
- Consumers: `/api/analytics/nutrient-gaps` and the MCP `get_nutrient_gaps` / `find_nutrient_sources` / meal plan gaps (`referenceSet` on the report and on each row, null for a row measured against the user's fiber or sodium goal), the web nutrient adequacy, micronutrient gaps, omega and sodium and weight cards (the days above the active sodium ceiling, `sodiumCeilingMg`, passed to `computeSodiumWeightCorrelation` as `ceilingMg` and named in the label), and the KMP `computeInsights` (`InsightsInput.nutrientReferenceSet` / `customNutrientReferences`, `defaultInsightsInputWithReferences` for Swift, which drops Kotlin default arguments), which feeds the iOS omega, sodium and weight and nutrient adequacy cards (iOS sets it in Settings › Profile, `Views/Settings/SettingsNutrientReferences.swift`). A card that names its reference names the set. Macro goals, maintenance calories and the widgets ignore it; changing it does not push the iOS widgets.
- For the app ports: the local-data migrators (iOS and Kotlin `LocalDataMigrator`) send the two fields only when they were set locally, or signing in resets the account's choice; Android `PreferencesRepository.applyUpdate` must copy both into the cached preferences; unknown values read as `us`.

### Maintenance range, protein per day, caffeine by dose

Shared rules in TypeScript and Kotlin, pinned by the golden vectors, with their numbers in `analytics-parity/constants.json`; every client shows the same figures and wording (`ledger_insights_*` keys).

- **Maintenance:** the insight reads 28 days (`tdee.windowDays`), the plateau test its own 14 (`plateauWindowDays`). `rangeLow`/`rangeHigh` is the 95% range from the scatter of the weigh-ins around their trend (`calorieRange` in `$lib/analytics/tdee.ts` and `analytics/Tdee.kt`), at least 150 kcal either way, rounded to 50, null for a rough estimate. The calculator (`maintenanceRange`, `/api/maintenance`, MCP `get_maintenance_calories`) uses the same rule with its own energy per kg (5,930 at the default muscle share, the insight 7,700).
- **Protein:** `computeProteinPerDay` gives grams per day, g per kg of the latest weight and the lowest meal; the card shows a band from 1.2 to 2.2 g per kg and no verdict. Its card id stays `protein-distribution` (stored in `pinnedInsights`). MCP `get_eating_patterns` keeps `proteinDistribution` beside `proteinPerDay`.
- **Caffeine:** `computeCaffeineSleepCutoff` counts back from the median bedtime of the last 14 nights (23:00 without one): 4 h up to 100 mg, 9 h up to 200 mg (an estimate), 12 h above. A personal cut-off that holds up in the test comes first.

### Supplement schedules

A supplement is due on the days its recurrence rule says. The rule is `scheduleRule`, a subset of iCalendar's RRULE (RFC 5545) anchored at `scheduleStartDate`: `FREQ=DAILY`, `FREQ=WEEKLY` or `FREQ=MONTHLY`, optionally `INTERVAL` (1-365 days, 1-52 weeks, 1-12 months), `BYDAY` (weekly only, required there: `MO`..`SU`, no ordinals) or `BYMONTHDAY` (monthly only, required there: 1-31 and `-1` for the last day). Anything else (`COUNT`, `UNTIL`, `WKST`, `BYMONTH`, other frequencies, a cron string) is refused, and so is a rule longer than 120 characters. Reading is lenient (case, spaces, an `RRULE:` prefix, part order, repeated days); what is stored and returned is canonical: `FREQ`, then `INTERVAL` when above 1, then `BYDAY` Monday first or `BYMONTHDAY` ascending with `-1` last. Examples: `FREQ=DAILY;INTERVAL=3`, `FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH` (every second week on Monday and Thursday), `FREQ=MONTHLY;BYMONTHDAY=1,15`, `FREQ=MONTHLY;BYMONTHDAY=-1`.

- Due rule: daily counts days, weekly counts Monday-to-Sunday weeks (a start on any day anchors its whole week) and monthly counts calendar months from `scheduleStartDate`; a day is in the cycle when that count is a multiple of `INTERVAL` (floor modulo, so it runs backwards before the start too). No start date, an unreadable one or `INTERVAL` 1 is always in the cycle. A month without the day (the 31st in April) is skipped, as in RFC 5545. Days are plain `YYYY-MM-DD` calendar days, never instants, so daylight saving changes nothing.
- Legacy fields stay: `scheduleType` (`daily`, `every_other_day`, `weekly`, `specific_days`; no new value) and `scheduleDays` (Sunday 0 to Saturday 6) carry the nearest schedule that is due at least as often, for builds that do not know the rule: weekly rules become `specific_days` with their weekdays, every other day stays `every_other_day`, everything else (every 3 days, monthly) becomes `daily`. A client reads `scheduleRule` first and falls back to the legacy fields when it is absent or unreadable (`supplementScheduleRule`); the server always fills it (the stored rule, else the one the legacy fields describe, null only when neither can be read). Responses carry it on every supplement (`/api/supplements`, the checklist, MCP `list_supplements`, `get_supplement_status`, the export); the column is `supplements.schedule_rule`, nullable, with no backfill.
- Writes (`resolveScheduleWrite` in `$lib/server/supplements.ts`, used by create, update, the MCP tools and import): a given rule decides; it is stored canonical and the legacy fields are set from it whatever else was sent. A create needs a rule or a `scheduleType`. Without a rule, legacy fields alone store the rule they describe, except on an update where the legacy fields still describe the stored rule (an old app re-saving), which keeps it, so an old app saving a name change does not flatten an every-second-week or monthly rule. A lone `scheduleType` or `scheduleDays` is merged with the stored one; an explicit `scheduleRule: null` with legacy fields derives the rule from them; no schedule field leaves the schedule alone; `scheduleStartDate` alone only moves the anchor. An unreadable rule is a 400 that names the grammar.
- One rule everywhere something decides "due": `$lib/utils/supplement-schedule.ts` (`isSupplementScheduledOn`, `nextScheduleDay`, `parseScheduleRule`, `formatScheduleRule`, `legacyScheduleFromRule`), pinned by `tests/fixtures/shared/supplement-schedule.json`; the Kotlin port is `util/SupplementSchedule.kt` and the Swift one `PhoneShared/Utilities/SupplementSchedule.swift`. The server checklist, the push reminders (`dueReminders`), the web local checklist (Dexie rows carry `scheduleRule`), the supplements page and history, the reminder settings and the editor's "next dose" line all use it.
- Web: one editor (`ScheduleEditor.svelte`, logic in `schedule-editor.ts`: Repeats days, weeks or months, Every N, weekday or month-day toggles with "Last day", "Starting" only above 1, a one-line summary with the next due day) and one wording function, `scheduleRuleLabel` in `schedule-label.ts` (keys `ledger_day_schedule_*` and `supplements_schedule_*`: "Daily", "Every other day", "Every 3 days", "Mon, Thu", "Every other week: Mon, Thu", "Monthly on day 1, 15", "Every other month on the last day"); the form sends the rule plus the legacy fields `legacyScheduleFromRule` gives.
- MCP and the assistant chat: `create_supplement` and `update_supplement` take `scheduleRule` (preferred over `scheduleType`, now optional on create); the chat's first-call estimate (`CHAT_FIRST_CALL_INPUT_TOKENS`) has little room left, so keep these descriptions short.
- For the app ports: send the rule together with the legacy fields (`legacyScheduleFromRule`); read the rule first and fall back to the legacy fields; the local-data migrators (iOS and Kotlin `LocalDataMigrator`) carry the rule, and the cached supplements and the offline queue keep it (an offline edit of the legacy fields alone must not leave a stale rule); the apps show the same wordings as the web label function.

### Workouts

An optional module (the account preference `trainingEnabled`, off by default; Local mode has it too): strength workouts set by set, cardio by hand, own exercises and the history. The label is "Training" in both languages. The entries ("More", the tab, the desktop rail) show only while it is on; Settings › Training shows where the server knows the field. So far it covers logging: plans, goals and body measurements have only their server routes, and there is no heart rate, health import, watch recording, widget or MCP tool yet.

- Server: Go only (`backend/internal/training/`, tests in `tests/integration-go`). The TypeScript server keeps the tables and the Zod schemas, from which the spec, the clients and Go's checks are generated, and nothing else: it has no `/api/training`, leaves the workout settings out of `/api/preferences` (so web and apps hide the module when it answers, `bun run dev` included), exports and imports no workouts and refuses to merge away an account that has some. What the comparison of both servers leaves out is in `backend/parity/lib/go-only.ts`.
- **Nobody who does not train notices it**, and nothing moves unasked for those who do. While the module is off, the tab bar, Today, its layout editor and "More" are what they were without it. Switching it on adds "More" › Training and nothing else: a sheet then asks where Training should be, "Only under More" first, then as another tab (apps, while the bar has room) or instead of one. Later phases follow this: a new entry on a shared screen is off until it is chosen and can be moved there like the others.
- The card on Today (the day's workouts, the running one first) is the account preference `showTrainingWidget`, off by default, switched in Settings › Training or the dashboard layout, and shown only while `trainingEnabled` is on too. Its `widgetOrder` key is `training`: the server keeps it but never adds it (`/api/preferences` reads the same for everyone else), every client puts it after `activity` (else last) while the module is on and the key is missing, and keeps its place while the module is off. One rule in `$lib/utils/widget-order.ts` (`withTrainingSection`), Android `DashboardSection.kt` and iOS `DashboardSection.swift`. The local-data migrators send an order with the key in a PATCH of its own, since an older custom server refuses the whole PATCH for a key it does not know.
- Documents: `/api/training/{sessions,plans,goals,exercises,measurements}`, each `PUT /{id}` with an id the client chose and the whole document as the body, `DELETE /{id}` and a list (`sessions` newest first, `from`, `before` = `nextBefore`, `limit`). A few columns (date, start, end, `netKcal`) sit beside a `doc` (jsonb, at most 128 KB, `schemaVersion`); values inside it that may grow (`mode`, `kind`, `status`, `origin`, sources) are strings a client passes through. The apps drop keys they do not know, so every save writes the version of the build (`TRAINING_SCHEMA_VERSION`), never the one the stored document had: a later field raises that version, the server then keeps the stored value of a key that a body with a lower version leaves out, and the build that knows the field reads the whole history once more. A session without `endedAt` is still running. Writes follow the sync contract (`Idempotency-Key`, `X-Client-Edited-At`, 409 `X-Sync-Conflict: server-newer`). In every client queue a document write replaces the older queued or refused write of the same document (`enqueueDocument`), a write that was overtaken during its upload is not marked done, a 404 on a `PUT` means the server is older than the client and parks the write, and a refresh never overwrites or drops a row with a queued or parked change or one written while the server was asked, since it may be the only copy. The first refresh reads the whole history (its own marker, not the one an upload sets) and so does one a week, since an old workout can be entered, imported, merged in or deleted elsewhere; the others read 90 days. Giving up a change (discarded, or lost to a newer one on the server) clears that marker, so the server's version comes back however old the workout is.
- The running workout is a state machine, one rule on every platform: `src/lib/training/workout-session.ts`, `training/WorkoutSession.kt` and `mobile/iosApp/Shared/WorkoutSession.swift`, pinned by `tests/fixtures/shared/workout-session.json`. Events (`done`, `adjust`, `edit`, `skipSet`, `addItem`, `startHold`, `extendRest`, `effort`, `finish`, …) go in, the state comes out; rests and holds are end times, never counters, and `settle` closes the ones that are over, so a killed app or a clock that slept goes on correctly. An open set's `actual` holds the values the screen shows (last time's, `prefill`); finishing clears those of sets that were not done. Every tap is written to the device before the next one (localStorage draft, `WorkoutDraftFile`), a copy goes to the server at most every 5 minutes, and an unreadable draft is put aside, never deleted. A past workout is corrected with the same events but without `finish`, so a set taken back keeps its values and can be counted again. One that was never logged is entered the same way ("Enter a past workout"): its times first, a session with an end from the start, then its exercises, whose sets of last time count at once where they have all they need. An exercise added anywhere takes the sets, the rest, the note and the weight step (`weightStepKg` of the item, else the exercise's own) of its last finished workout. A superset with one exercise left is none. After 2 hours without a set the overview asks whether the workout still runs, after 24 it ends at its last set (dropped when none is done). From 2 hours on other devices may correct or delete the copy that was sent, so the device asks the server before it sends, finishes or drops a workout that has been quiet that long (`askServer`; coming back to the app, "Finish at" and signing out included): when the copy is gone or has another `rev` than the one it sent (`uploadedRev`), its own draft is dropped, and without an answer nothing is written. A copy that is already sent is never sent again. Signing out sends the running workout first and asks before it drops one the server does not have, a refused upload included.
- The end of a rest or a timed set: the workout on the screen counts down, sounds and vibrates itself; away from it the apps show a notification with the next set (a tap opens the workout), the web nothing. The permission is asked for in a notice during a rest, which can be put away, and in Settings › Training. No Live Activity or Live Update yet.
- Effort is stored as repetitions left (0 to 5 in half steps) and shown as that or as RPE (`effortScale`; `effortPrompt`: asked after the `last` work set of an exercise, `every` one or `never`), pinned by `training-effort.json`.
- Cardio: a running, cycling, … session (or a cardio exercise inside a workout) gives easy, moderate and hard minutes and calories above resting ((MET − 1) × kg × hours; strength counts 3.5 MET; null without a body weight; `energy.source: "manual"` keeps a typed value). The user's rating decides the intensity, else the activity's MET (6 and more is hard); a walk below 4 km/h counts no minutes. `$lib/training/cardio.ts` and `training/Cardio.kt`, pinned by `training-cardio.json`; iOS calls the Kotlin rule through `training/TrainingBridge.kt`. Workout calories do not change the day's goals yet.
- Exercises, activities, muscles, rules and instructions are data, not code: `training-data/*.json`, turned into `training-data/dist` by `bun run training:generate` (checked by `training:check` and `tests/training/`) and shipped with every client; the server knows no catalogue and accepts unknown slugs. Ids are never renamed or reused. Texts are written for this app in English and German (Swiss spelling, "ss"), without anything copied from another collection; see `training-data/README.md`. A user's own exercise is a document with a UUID; archiving hides it from the picker and keeps the history.
- Weight is required for barbell, dumbbell, kettlebell, machine and cable exercises counted in repetitions (`needsWeight`) and optional for timed ones with that equipment (carries); others take an optional, signed extra weight (`extraWeight`).

### Supplements in the insights

A supplement counts for its nutrients, never as a food or a meal.

- Left out of: Top Foods (`sort=count`), food diversity, meal timing, meal regularity, the eating window and the time-of-day cards. Web and server: `isEatenEntry` (`$lib/server/eaten-entries.ts`); `/api/analytics/meal-timing` still returns the supplement rows, marked `supplement: true`, and the reader drops them. Apps: `AggEntry.supplement`, plus the tally of iOS's Today "Top foods" card.
- Counted in: daily nutrient totals, the macro source lists (top foods sorted by a macro), nutrient gaps and adequacy, omega, sodium and weight. The apps' food tables never hold the foods behind supplements, so `LocalAnalytics` (Kotlin) and `LocalInsights` (iOS) read them from the cached supplements.
- Average intake: a day enters a nutrient's mean only when enough of its calories carry a value (70 %), and a supplement has no calories. So once a supplement brought the nutrient in the window, everything known over every logged day is a floor; it replaces the mean when there is none or when it is higher, and the row says `lowerBound` (shown as "≥ N %", "at least X"). A floor only concludes what it proves (`likely_adequate`, or `above_limit` for a ceiling), else `no_conclusion` ("Rest unknown"), never "inadequate". `intakeEstimate` and `lowerBoundVerdict` in `$lib/analytics/supplement-intake.ts` and `analytics/SupplementIntake.kt`, pinned by `tests/fixtures/shared/supplement-intake.json`; the KMP adequacy card and iOS use the Kotlin one.
- Dose: a supplement ingredient is a name and a dose as text. When the food behind it states no nutrition, the server reads the dose into the nutrient the ingredient is named after ("Omega-3" + "600 mg", "Vitamin D3" + "4000 IU"; `$lib/utils/supplement-nutrients.ts`, on create and update). Only the nutrient's own name counts: "Fish oil", "Magnesium citrate" or "2 capsules" stay without a value, and the web form says so under the field. An update that resends an unchanged ingredient inline keeps its food, that food's nutrients and its servings (sent as 1), since the apps resend every ingredient, always with one serving. Existing supplements are filled when they are saved again; Local mode on the apps does not read doses.

### Year in review

A yearly story ("Jahresbilanz") that opens on 31 December in the user's time zone. One pure function, `buildRecap` in `$lib/recap/build.ts`, turns the year's diary (`RecapInput`) into the figures; no AI call, and no second implementation in Kotlin or Swift.

- Signed in: `GET /api/recaps` lists the unlocked years (admins also get the running year as `preview`), `GET /api/recaps/{year}` returns the review, `PATCH` stores the share choice. The result is a snapshot row in `year_recaps` (`$lib/server/recaps.ts`): created on the first open, calculated again on every open through 7 January, then frozen (`finalizedAt`), so later edits of the diary never change a past review. A preview is never stored. The share choice of the year before is copied into a new row.
- Local mode: the app hands its diary as `RecapInput` to the page, which runs the same function on the device; the app keeps the result as one file per year. Those files are not migrated at sign-in.
- Relevance (`$lib/recap/relevance.ts`): a review needs 60 logged days. Water, sleep, supplements, fasting and weight get a slide only as a habit: enough days (`HABITS`) spread over at least 8 weeks and a quarter of the weeks with a diary. A feature tried for a week never shows.
- Sound: every slide has effects that follow its animation, made in the browser with Web Audio (no audio files). `$lib/recap/score.ts` says what sounds when, from the figures of the review: its times mirror the animation times in `components/recap/slides/`, so change both together. `synth.ts` holds the instruments and `sound.svelte.ts` the player. The story's clock drives the sounds, so a paused story is silent, and with reduced motion there are none (the cards then stand still, and the cover on the web says why). On by default; the speaker button beside Pause keeps its choice per device. Where a browser wants a touch before sound, it starts with the first one, and iOS mutes it with the silent switch.
- Dates (`$lib/recap/availability.ts`): unlocked, settled and announced on Today (31 December to 31 January, until opened or put away); ports are `recap/RecapCalendar.kt` and `Recap/RecapCalendar.swift`, pinned by `tests/fixtures/shared/recap-dates.json`. The input the apps build is pinned by `recap-input.json`.
- The apps show the web's story: `/embed/recap` (`$lib/embed.ts`) needs no sign-in, gets its data from the app through the bridge in `$lib/recap/host.ts`, sends no analytics or error reports and may only talk to its own server. The bridge messages and `RecapInput` are a contract with released apps: add only.
- Share card (`$lib/recap/share.ts`): the user picks the figures; sleep, weight, supplements and fasting are off until switched on. They also pick one of the designs in `$lib/recap/designs/` (one drawing function each, `DESIGNS` in its `index.ts`; the choice stays on the device). A design draws only the chosen lines (`sheetLines`), decoration included: the calendar marks the logged days only when "Days logged" is on the card.
- The story's colours are the `--recap-*` tokens, the same in light and dark: the one place where full-screen colour is intended.

### Meal plan and shopping list

`/api/meal-plan` holds the planned meals (`planned_meals`), `/api/shopping` one shopping list per account (`shopping_items`) and what the user taught it (`shopping_prefs`). Clients mint the ids, `POST` creates or replaces, and every write takes `X-Client-Edited-At`; the web, Android and iOS cache both and queue writes like entries. Neither is restored by the import; the account export has both.

- A planned meal names exactly one of a food, a recipe or a keyword (`quickName`, with an estimate or without). `servings` is what the user eats; `people` multiplies it only for cooking and shopping. `cookedServings` is the whole batch, `leftoverOfId` points to the meal that cooked it; leftovers are offered for 3 days. Totals use known calories only, and a week's average counts the days that have some.
- Logging a planned meal is an ordinary entry with `plannedMealId`: at most one entry per meal (a second create returns the first), and deleting the entry opens the meal again. An entry must reach the server after the meal it logs, a leftover after the meal it is from. Deleting a logged meal unlinks its entry, so clients offer no undo for it.
- Shopping: only meals that are not logged and not leftovers are bought, scaled by what is cooked. Rows merge by name, unit and department. Department and "I still have that" come from what the user taught (`name:` before `brand:` keys), then the brand (orders), then labels, then words of the name. A rebuild keeps the user's own items and ticked ones, asks only for what is missing, and makes one row of duplicates two devices created.
- One rule on every platform: `src/lib/meal-plan/` and `mealplan/` in the Kotlin shared module, pinned by `tests/fixtures/shared/meal-plan.json` and `shopping-list.json`. iOS calls the Kotlin one through `MealPlanBridge` (JSON in and out); there is no Swift port. The word lists are `analytics-parity/food-groups.json` (`bun run constants:generate`).
- **Balance** (`balance.ts`, `PlanBalance.kt`): the week against the user's base goals and the Swiss dietary recommendations for adults (FSVO and SSN, 2024): 5 portions of 120 g of vegetables and fruit a day, legumes at least once, meat at most 3 times and fish once or twice a week, a small handful of nuts or seeds (15 g) every day, at most 1 portion of sweets, salty snacks (20 g) or sweet drinks (2 dl, light ones too) a day. Counted from labels, names and recipe ingredients (`balance` in `food-groups.json`: a group's terms minus its `not` terms), over the days with a countable meal; a ready meal with vegetables is one portion, tofu is no legume, juice no fruit. Fish has a range because the recommendation gives a benefit and a limit.
- **Fill the gaps** (`fill.ts`, `PlanFill.kt`): one dish for every empty slot from today on, out of what the user ate in the last 90 days (an entry with 60 % of its meal's calories is the dish) and what has 4 or 5 stars. Leftovers of earlier days first, then a score of stars, habit, missing groups and the calories the day has left; never 1 or 2 stars, sweets, the same dish twice a day or more often than the weekly limit. `seed` 0 is the first suggestion, others shuffle it the same way on every platform. The rules (meals, stars, limit, leftovers) are kept per device; nothing is stored or sent before "Accept all". Both are pinned by `tests/fixtures/shared/plan-balance.json`.

### Remaining budget suggestions

Log food's Recent tab opens, on today only, with "Fits what's left": up to three of the user's own foods and recipes that fit the calories still open of the activity-adjusted goal, each at a proposed amount (its usual one, or three quarters or half of it) with the macro gap it closes most. The rule is local and deterministic (no AI, no network, no server field) and exists three times: `src/lib/utils/budget-suggestions.ts`, `analytics/BudgetSuggestions.kt` (Kotlin shared) and `Bissbilanz/Utilities/BudgetSuggestions.swift` (a Swift port, not the KMP one), all pinned by `tests/fixtures/shared/budget-suggestions.json`: change the three and the fixture together. The fixture also pins `budgetCandidates`: the usual amount is the one logged most often in the 90 days up to today (a tie goes to the later day, then the later log, then the greater entry id), else the item's last amount where the platform knows it (the web's server recents), else one serving. Candidates are the recents, favourites and those 90 days of the diary on the device (Dexie, SQLDelight, SwiftData), gathered by `log-food/suggestions.ts`, `analytics/FitSuggestions.kt` and `Utilities/FitSuggestions.swift`; the reads are narrow and off the main thread (the history live query only while the sheet is open on today, `EntryRepository.loggedAmountsBetween`, `LoggedAmountsReader`). It is always on; there is no preference. The Today "Recipe suggestions" widget is a different, older rule (recipes only, server-side preference) and MCP `get_meal_plan_context` is untouched.

### Chat approvals

Six preferences (`chatAutoApproveAll`, `chatAutoApproveDiaryDeletes`, `…LibraryDeletes`, `…LibraryChanges`, `…BulkChanges`, `…Preferences`; all `false` by default) say which chat actions run without a confirmation card. What each covers and how they combine is in `docs/ai-chat.md` §7.1; the code is `approvals.ts` and `policy.ts` in `src/lib/server/claude/chat/`. Every tool that asks (`confirm` or `confirmWhen` in `policy.ts`) names the `approval` it falls under. The assistant can never turn one on itself: they stay out of `ASSISTANT_PREFERENCE_FIELDS`. Menu: Settings and "Approvals" in a chat's menu, on every platform; the apps show it only when the server sent the fields, and it is an account setting, so local mode has none and the local-data migrators do not send it.

### Swiss Food Composition Database

Generic foods as eaten in Switzerland (naehrwertdaten.ch, FSVO/BLV), queried live by the server only (`src/lib/server/swiss-foods/`; no key; never call the API's `reloadCache`). A food search lists the user's own foods first, then this database, then the catalog and Open Food Facts; barcode scans stay Open Food Facts only. Routes: `GET /api/swiss-foods/search?q=&lang=&limit=` (`{ results: SwissFoodProduct[], unavailable }`, an outage is `unavailable: true`, never an error), `GET /api/swiss-foods/{id}?lang=` and `POST /api/swiss-foods/{id}/save` (200 for a copy the user already has, 201 for a new one). A `SwissFoodProduct` is per 100 g with every extended nutrient (null when the database has none, 0 for traces) and carries `sourceName`/`sourceUrl`; `lang` is the app language (`de` or `en`); a record without all five core values is never offered (search, get and save alike). Attribution: wherever these foods are shown, name the source ("Swiss Food Composition Database, FSVO" / "Schweizer Nährwertdatenbank, BLV") and link naehrwertdaten.ch; an adopted food is an ordinary per-100 g food whose `brand` is that source name, which is how it keeps its source (`swiss_food_matches` records the Swiss food id on the server, nothing the clients sync). Log food adopts on "+" (the save route); the Foods page prefills the new-food form like an Open Food Facts product, brand included, and adopts only on save. Cache rule: the server answers from a shared Postgres cache (`swiss_foods` per food and language, `swiss_food_searches` per normalized query, empty answers included) and asks the API only on a miss; an entry expires after 30 days or when the database version (`/versiondb`, checked at most daily, in the background for a cache hit) changes, a failed refresh serves the stale entry, a record the API answers 404 for is not asked again in that version, and the hourly cleanup deletes searches older than 30 days. A query is normalized (lowercase, `%` and `_` removed) and needs two letters or digits. A new query costs one list call plus one detail call per result not cached yet (at most 20, two at a time); a search waits at most its budget (7 s on the web route) for all of them, and what arrives later is cached. Each API call counts against the user (300 an hour; Enhance Foods has a bucket of its own). An outage (no answer, 403, 429, 5xx, a body that is not JSON or not the expected shape, a 404 on the search, but not a 404 for one record) stops every call for 15 s, doubling up to 15 min until a good answer, and `SWISS_FOOD_DATABASE_ENABLED=false` (optional, on by default) keeps the server in that state without a release: no call at all, the version check included, so lookups answer from the cache or as during an outage. Ranking (the API sorts alphabetically): the name before its first comma or parenthesis names the food, so exact name, that part, a word of it, a compound ending with the query ("Vollmilch"), one starting with it ("Milchschokolade"), a word elsewhere, anywhere, and last a row the name does not explain (the API also matches synonyms). Enhance Foods matches only generic foods (no barcode; no brand or the source as brand; served by weight), gap-fill only; a food compared without a match is compared again after 30 days, one that took values from a record or carries the source as brand only once; when the database is down or refuses lookups, the rest of the run skips it and its foods stay candidates (`swissCandidates` / `barcodeCandidates` split `candidates` on `/api/foods/enrichment`). The AI tools (`search_swiss_food_database`, `create_food` with `swissFoodId`) look here first for generic foods; `swissFoodId` fills nothing for a food with a barcode or another brand and says so. The app ports call the routes; they never call the API directly.

### Without the server

"The server cannot be reached" is one case, whatever the reason: no connection, a proxy that answers 502, 503 or 504, or a server that stays silent. The user keeps working, and everything goes out by itself later.

- **Changes** (entries, foods, weight …) wait in the sync queue (`offlineQueue`, `$lib/stores/sync.ts`). During an outage they are tried again without an end; only an answer that refuses a change uses up its attempts.
- **Photos of foods and recipes** (steps included) picked meanwhile are kept in the Dexie table `waitingPhotos` under a name of their own (`local-photo:<uuid>`, `$lib/photos/waiting-photos.ts`). Rows and queued writes use that name as their `imageUrl`; the sync queue uploads the photo right before the write that names it, sends the write with the real URL and puts it into the local rows. The server never sees such a name: a write with one always goes through the queue (`withOfflineFallback`), and everything that shows an image URL uses `Photo.svelte` or `photoSrc`. A photo the server refuses is left out and the user is told; the rest of the change goes through. The apps do the same with files on the device (`WaitingPhotos.kt`, `WaitingPhotos.swift`).
- **What is meant for the assistant** (chat messages, AI tasks, replies to them) waits in the outbox (`$lib/outbox/`, Dexie table `outbox`), photos included. The sync queue goes first; items with the same `lane` go in order (a conversation, a task), others side by side. `submit` resolves with the answer, or says that it is kept. An outage, 429, 401 or a full queue waits; a refusal (`refusalOf` of the handler) is shown with its reason and is the user's to change, send again or remove. A new kind of item registers a handler with `outbox.handle`, and its request must be safe to repeat (a client id or an `Idempotency-Key`). Confirmation cards are answered online only.
- **Is it there again:** `$lib/stores/server-health.ts` asks `/api/health` while the server is down and dispatches `online` on `window` when it answers; what should run after an outage listens to that event. Requests go through `apiFetch` or `chatFetch`, which notice a silent server after 8 seconds (`patient` for the ones that may take long).
- **Opening the app:** every page of the app is the same empty document, which the client fills from Dexie for the user of the last time (`$lib/stores/session-user.ts`). The server sends it while it answers, otherwise the service worker (`src/service-worker/offline.ts`) gives its precached copy (`/app-shell`) and the last `/_app/env.js`. Figures only the server calculates (Insights, History, Weight, Maintenance, Settings) are asked for through `lastAnswer` (`$lib/pwa/last-answer.ts`), which keeps the last answer on the device; list a new one in `$lib/pwa/page-data.ts`, so that it is renewed once a day. What holds a secret or is for administrators (MCP settings, admin) is never kept. A new public page or endpoint outside `(app)` belongs in `OUTSIDE_THE_APP` in `$lib/pwa/offline-pages.ts`.
- Copies for reading that fit no table of their own (chats, the signed-in user) are in `$lib/db/snapshots.ts`. Signing out clears all of it, after asking when something has not been sent.
- **Android and iOS** have the same outbox with the same rules (`mobile/CLAUDE.md` and `mobile/iosApp/CLAUDE.md`, "What waits for the server"): a change to what waits, what is refused or how a request is repeated is made in all three. Their items also cover renamed and deleted chats and decisions on AI tasks, and they go out with the app closed.

### Open Food Facts search

Open Food Facts allows 10 text searches a minute per IP address and forbids search-as-you-type (it bans addresses), so every search box asks it only after 1 s without typing, from 3 characters, online and while the own foods matching are few; the own foods, the catalog and the Swiss group keep their 300 ms, and the wait counts as searching. The rule is `$lib/services/off-search.ts` (`offSearchTerm`, `OFF_SEARCH_PAUSE_MS`, `askOff`) on the web, `FoodSearch.kt` on Android and `OpenFoodFactsSearchRule` on iOS. The server (`createProductSearch` in `src/lib/server/openfoodfacts.ts`) keeps answers for a day, sends at most 9 searches a minute for all users together and pauses after a refusal; `/api/openfoodfacts/search` then answers with older hits when it has them, else 200 with no results and `unavailable: true`. The apps ask Open Food Facts directly only in Local mode, through their `OpenFoodFactsSearchPacer`. A search nothing answered shows "Open Food Facts can't be reached right now.", never "no results".

### Styling

- Use Tailwind utility classes
- Use shadcn-svelte components for UI primitives — prefer them over raw HTML elements unless no suitable component exists
- Always use Lucide icons (`@lucide/svelte`) for icons — never use plain text characters, emoji, or other icon libraries
- Use proper `Button` components with `variant` and `size` props (e.g. `size="icon"` for icon-only buttons) — never make bare icons clickable
- Mobile-first responsive design — all UI must be usable on small screens unless explicitly told otherwise
- Follow color coding: Calories=Blue, Protein=Red, Carbs=Orange, Fat=Yellow, Fiber=Green — in Ledger only on bars; numbers stay ink (calories in the accent)
- Build screens from the Ledger tokens and building blocks (see Design Context); no hex colours, shadows or card wrappers in screens

### i18n

- Use Paraglide: `import * as m from '$lib/paraglide/messages'`
- Supported locales: en (English), de (German) only
- Paraglide output (`src/lib/paraglide/`) is gitignored — generated at build time by Vite plugin
- Message files in `messages/en.json` and `messages/de.json`, plus per-area files registered in `project.inlang/settings.json` (`pathPattern` is a list): `messages/sign-in/` (`signin_…`), `messages/ledger/` (Ledger shell and shared blocks) and `messages/ledger-{foods,day,insights,settings}/` for the redesign work streams. Keys are global across files, so prefix new keys with the file's area (`ledger_foods_…`)

## Security

After completing a feature, run the security scan suite before committing:

```bash
bun run security
```

This runs Semgrep (SAST), bun audit (dependency vulnerabilities), and Trivy (filesystem + IaC misconfigs). Fix any CRITICAL or HIGH findings before merging. Prefer fixing dependency findings by refreshing the lockfile (delete `bun.lock` + `bun install` re-resolves transitive deps to patched versions). Accepted exceptions live in `.trivyignore` — the single source of truth used by both Trivy and `scan-dependencies.sh` — with a justification comment per entry.

In CI, whole-tree vulnerability scans (bun audit + Trivy vuln) run on main and weekly, not on PRs; PRs are gated by `dependency-review-action` (fails only if the PR introduces a vulnerable dependency), plus Semgrep, Gitleaks, and Trivy secrets/IaC scans on the PR's code.

To also scan the Docker image:

```bash
./scripts/security/scan-trivy.sh --images
```

## Mobile Development

`mobile/` is a Kotlin Multiplatform project (Android, Wear OS, iOS, Apple Watch). Rules live next to the code: `mobile/CLAUDE.md` for shared/Android/Wear, `mobile/iosApp/CLAUDE.md` for iOS (no local Swift compile on Linux, CI is the compile gate; Swift 6 concurrency rules; release signing).

### App Store screenshots

The App Store screenshots (iPhone and Apple Watch, English and German) come from the `Store Screenshots (iOS)` workflow, which runs only when started by hand (about 35 minutes on a macOS runner). When new store assets are needed, because a screen the store shows looks different or the set changes, dispatch it with `gh workflow run "Store Screenshots (iOS)"` (`--ref <branch>` for a branch, `-f review=true` for the design-review screens too) and go on with `store/promo/README.md`. Do not start it for other changes; no pull request runs the capture any more, so a break in its scripts or demo data shows up in the next run.

## Git Workflow

- **IMPORTANT:** Always commit changes when work is complete
- **IMPORTANT:** NEVER include "Co-Authored" comments in commit messages
- **IMPORTANT:** NEVER squash merge PRs — always use a merge commit (`gh pr merge --merge`). Squash merging is disabled in the repo settings.

### Dependabot PRs

Dependabot uses the `bun` package ecosystem, so its PRs update both `package.json` and `bun.lock` — a green CI run means the PR is mergeable as-is. If a dependabot PR fails CI, the failure is real (build/test breakage from the bump or a vulnerability introduced by it), not lockfile noise.

An Android screenshot diff on a dependency PR (Compose, Material, Robolectric, Roborazzi): look at the `android-screenshot-diffs` artifact, and if the change is rendering only, run the `Update Android Screenshot Goldens` workflow on the PR's branch, then re-run its checks (see `mobile/CLAUDE.md`).

### Commit Messages

- Use conventional commit format: `type: description`
- Types: `feat`, `fix`, `docs`, `refactor`, `test`, `chore`
- Keep messages concise and descriptive

Examples:

```
feat: add food database CRUD endpoints
fix: correct macro calculation for recipes
refactor: extract macro calculation to utility function
```

## Design Context

### Users

Small user base (creator + friends/family). Used daily on mobile (PWA) and occasionally on desktop. Context: quick food logging throughout the day, reviewing progress in the evening. Users are already familiar with calorie/macro tracking concepts.

### Brand Personality

Premium, polished, reliable. Three words: **refined, purposeful, trustworthy**. The interface should feel like a well-crafted personal tool — not clinical, not playful. Quiet confidence.

### Aesthetic Direction: "Ledger"

Web, Android and iOS share one design language, Ledger: a well-set balance sheet. Ground (white / near-black), typographic, every number in a monospaced face, structure from rules and whitespace instead of cards, shadows, tinted tiles or gradients. Colour is rare and means something: the accent blue marks the calorie figure, links and "add" affordances; the macro colours appear only on thin bars and split bars. Light and dark both follow the tokens.

- **Tokens** (`src/app.css`, the only place colours are defined; light and dark): `ground`, `ink`, `on-ink`, `ink-secondary`, `ink-tertiary` (disabled), `hairline`, `rule` (the 1.5px rule under section headers: ink in light, a softer grey in dark), `raised` (the one filled surface: expanded rows, hover, tips), `ledger-accent`, `positive`, `positive-band`, `warning`, `destructive`, `water`; macro colours `calories` (= accent), `protein`, `carbs`, `fat`, `fiber`; the official Nutri-Score (`nutri-a`…`nutri-e`) and NOVA (`nova-1`…`nova-4`) colours with their `on-*` text colours, the same in both themes (`NUTRI_SCORE_CLASS` / `NOVA_CLASS` in `$lib/utils/colors`). Use them as Tailwind utilities (`bg-ground`, `text-ink-secondary`, `border-hairline`, `text-ledger-accent`, `bg-protein` ...). shadcn roles map onto them (`primary` = ink, `border` = hairline, `input` = ink, `ring` = accent, `accent`/`muted` = raised), so the `ui/` primitives follow. No hex values in components; chart colours come from `$lib/colors` (`MACRO_COLORS`, `CHART_COLORS` as CSS variables, `inkShade(i)` for series without a colour of their own, such as meals). Shadows are switched off in the theme and radii capped at 10 (controls) / 12 (large blocks).
- **Type:** Geist for text, Geist Mono for every number (self-hosted via `@fontsource-variable`). Scale utilities: `type-hero` (92), `type-display` (72), `type-figure` (44), `type-title-large` (30), `type-title` (22), `type-value` (20), `type-emphasis` (22 mono), `type-unit` (17), `type-body` (16), `type-body-dense` (15), `type-row-value` (mono 14), `type-label` (13), `type-aside` (mono 13), `type-meta` (mono 12), `type-eyebrow` (12/600 uppercase), `type-tab`, `type-action`. `cn()` knows the `type-*` styles, so a later one replaces size, leading, weight and family utilities. `num` sets any inline number in the mono face (`tabular-nums` alone is not enough); `NumText` puts numbers of a translated sentence in mono (`format` + `value` for one placeholder, `text` for every number of a finished sentence). `LedgerRow` suffixes and captions, section statuses and insight group subtitles do this themselves.
- **Building blocks** (`$lib/components/ledger/`, exported from its `index.ts`, same names as the mobile apps; one implementation per concept, so the same element looks the same on every page):
  - Headers: `ScreenHeader` (eyebrow + title, `level="page"` hides the shell's fallback top bar, `size="large"` for detail screens), `HeaderAction` (44×44 icon) / `HeaderTextAction` ("Close", "Edit"), `SectionHeader` (eyebrow on a 1.5 ink rule; `total` and `status` sit on the title's line, `trailing` is for 36px actions only) / `SectionAction` / `LedgerSection`.
  - Rows: `LedgerRow` (label, `suffix`, mono `value`, `caption`/`meta` that can `wrap`, `density` dense 36 / default 40 / comfortable 48 / picker 60, `href` or `onclick`, `icon`, `busy`, `labelTone`, `trailing` with `trailingKind` icon or control), `SettingRow` (a thin layer over it for settings: wrapping description, a `control` such as a switch), `ChoiceRow` (a value row opening a radio menu), `PickRow` (the two-line picker row: name, brand and mono macros, kcal, accent "+"; selection mode; also the collapsed Log food row).
  - Forms: `FieldRow` (label and unit left, a compact mono number field or any `control` right, hairline below), `FormField` (13/500 label above an outlined field), `OutlinedField` (48px, leading icon; `type="search"` brings its own clear button), `PhotoField` (thumbnail, add/replace and a destructive remove), `Stepper` (step 0.5 servings, typed values allowed), `SegmentedRange`, `UnderlineTabs` (link tabs push history entries).
  - Figures: `HeroNumber` (hero 92 / display 72 / figure 44 with its unit on the baseline, optional progress bar with captions and right-aligned mono `trailing` lines; every figure block uses it), `MacroColumns`, `MacroSplitBar`, `ScaleBar`, `LedgerBar`, `MacroLine`.
  - Actions and states: `BottomActionBar` (`placement="page"` hides the phone tab bar), `ExpandedRow`, `AddButton`, `EmptyState`, `AppMark`.
  - Insight cards share `InsightCard` (status word, one figure, a scale/bar/chart, a short ledger) and the blocks in `$lib/components/insights/` (`InsightBarRow`, `CorrelationScale`, `TickRow`, `InkBars`, `HourHistogram`, `DayWindowBar`, `Sparkline`; `scoreBand`/`scoreTone` for 0–100 scores).
- **Dates and language:** every date and time is formatted in the app language by `$lib/utils/ledger-dates` (`headerDayLabel`, `rangeLabel`, `shortDayLabel`, `shortDate`, `dayLabel` for Today/Yesterday, `timeLabel` 24-hour, `dateTimeLabel`), never with the browser locale. Internal links are written as plain paths; the root layout gives them the active language's prefix (`installLocalizedLinks` in `$lib/i18n`), and programmatic navigation uses `goto` from `$lib/i18n` (a lint rule forbids the one from `$app/navigation`).
- **Sheets:** `ResponsiveModal` is a dialog on desktop and a content-height bottom sheet on phones with a Ledger header ("Close") and the main action in a `footer` bar that is always visible; `openFull` only for long forms, scanners and Log food.
- **Layout:** 24px screen gutter, 18–22px between blocks, rows 36–40 (60 for two-line picker rows), touch targets ≥ 44. Phone: Ledger tab bar (Today, Foods, round ink "+" for Log food, Insights, More). Desktop (md+): text-only rail with the wordmark and a solid ink "Log food" button; content in a readable column, two columns of ledger groups where it helps. A screen marked `data-page-wide` (the chat: its list beside the conversation, full height, from `lg` on) gets the whole width beside the rail instead. Log food is one app-wide sheet: `openLogFood()` from `$lib/stores/log-food.svelte`.
- **Appearance:** System / Light / Dark per device (`$lib/stores/theme.svelte`, applied before first paint by the script in `src/app.html`).
- Anti-references: cards, tinted tiles, drop shadows, gradients, coloured icon badges, generic fitness-app gamification.

### Design Principles

1. **Data clarity over decoration** — every visual element should communicate, not just fill space
2. **Fast to scan, fast to act** — the most common action (logging food) should feel instant
3. **Consistent visual language** — macro colors, ledger groups, rules and spacing should be predictable across all pages
4. **Quiet hierarchy** — important information stands out through contrast and position, not size or color intensity
5. **Touch-first confidence** — interactive elements should feel substantial and responsive on mobile
