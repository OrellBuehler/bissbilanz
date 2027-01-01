<div align="center">

<img src="static/icon-512.png" alt="Bissbilanz app icon" width="112" height="112">

# Bissbilanz

### Know every bite. Own every goal.

A calorie and macro tracker for **web, Android and iPhone** — barcode scanning, on-device
nutrition-label OCR, offline-first sync, an assistant you can just tell what you ate, and a
food log you can hand to any AI agent.

**[Open the web app](https://bissbilanz.orellbuehler.ch/) · [Download on the App Store](https://apps.apple.com/app/id6780591258) · [Join the Android beta](https://play.google.com/apps/testing/com.bissbilanz.android)**

[![Release](https://img.shields.io/github/v/release/OrellBuehler/bissbilanz?style=flat-square&color=3b82f6)](https://github.com/OrellBuehler/bissbilanz/releases)
[![CodeQL](https://img.shields.io/github/actions/workflow/status/OrellBuehler/bissbilanz/codeql.yml?branch=main&style=flat-square&label=codeql)](https://github.com/OrellBuehler/bissbilanz/actions/workflows/codeql.yml)
[![License](https://img.shields.io/badge/license-PolyForm%20Noncommercial-lightgrey?style=flat-square)](LICENSE)
[![Web](https://img.shields.io/badge/web-PWA-4b32c3?style=flat-square)](https://bissbilanz.orellbuehler.ch/)
[![App Store](https://img.shields.io/badge/iOS-App%20Store-000000?style=flat-square&logo=apple&logoColor=white)](https://apps.apple.com/app/id6780591258)
[![Android](https://img.shields.io/badge/Android-Play%20beta-3ddc84?style=flat-square&logo=android&logoColor=white)](https://play.google.com/apps/testing/com.bissbilanz.android)

</div>

---

## Try it

|                             |                                                                                                                                                                                                                                                                                                                                            |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 🌐 **Web**                  | **[bissbilanz.orellbuehler.ch](https://bissbilanz.orellbuehler.ch/)** — installable PWA, works offline                                                                                                                                                                                                                                     |
| 🍎 **iPhone / Apple Watch** | **[App Store](https://apps.apple.com/app/id6780591258)** — widgets, watch app, Apple Health, fasting Live Activity                                                                                                                                                                                                                         |
| 🤖 **Android / Wear OS**    | **[Google Play beta](https://play.google.com/apps/testing/com.bissbilanz.android)** (Switzerland and Austria for now) — join the [tester group](https://groups.google.com/g/bissbilanz-test), opt in, then [install from Play](https://play.google.com/store/apps/details?id=com.bissbilanz.android); Wear OS app, Health Connect, widgets |

Free, no ads, no tracking SDKs, no data selling. Try the mobile apps without an account at
all — local-only mode keeps everything on device and migrates into your account if you
later sign in.

## What makes it different

**Talk to it.** Every app has an assistant chat: describe a meal, send a photo or dictate
it, and it logs the food, creates what's missing and answers questions about your diary.
The server's administrator switches it on per account.

**Your food log is an MCP server.** Connect Claude, ChatGPT or any MCP client and just say
what you ate. **100 tools** cover logging, foods, recipes, the meal plan and shopping list,
goals, weight, sleep, supplements, analytics and the AI task queue — OAuth-protected, so
the agent only ever sees your data.

**On-device label OCR and photo cut-outs.** No barcode? Point the camera at the nutrition table. A shared
Kotlin parser plus ML Kit reads it on Android, a native Vision-based parser on iOS —
nothing leaves the phone either way.
Food photos get the same treatment: one toggle cuts the food out of its background
(ML Kit subject segmentation on Android, Vision on iOS), sticker-style.

**Offline-first, for real.** Every client writes optimistically to a local store
(Dexie on web, SQLDelight on Android, SwiftData on iOS) and drains a sync queue with
idempotency keys and last-write-wins conflict resolution. Log on a plane; it reconciles
when you land.

**43 extended nutrients.** Beyond calories, protein, carbs, fat and fiber — vitamins,
minerals, fatty acids, sugars, caffeine — sourced from the Swiss Food Composition Database,
Open Food Facts and your own database, and measured against US, Swiss or your own reference
values.

**Actually native.** Not a wrapped web view: Jetpack Compose on Android, SwiftUI on
iPhone, plus a Wear OS app, an Apple Watch app, home- and lock-screen widgets, and
Health Connect / Apple Health integration.

## Features

|                 |                                                                                                                                                                                                                 |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Track**       | Calories, protein, carbs, fat, fiber + 43 extended nutrients, per meal and per day                                                                                                                              |
| **Log fast**    | Barcode scanner, camera label OCR, food photos with on-device background removal, favorites, recent foods, "fits what's left" suggestions, one-tap widgets                                                      |
| **Food data**   | Your own foods first, then the Swiss Food Composition Database (FSVO), a base catalog and Open Food Facts; rate foods and recipes with stars and a note                                                         |
| **Recipes**     | Multi-ingredient recipes with automatic per-serving nutrition, cooking steps with a hands-free cooking mode, logging by cooked weight                                                                           |
| **Meal plan**   | A weekly plan with leftovers and suggestions for empty slots, its balance against your goals and the Swiss dietary recommendations, and a shopping list built from it                                           |
| **Beyond food** | Weight trend, sleep, water intake, activity calories, supplements on any schedule, fasting timer with Live Activity, workouts and cardio (optional), meal/weight/sleep reminders                                |
| **Insights**    | Maintenance-calorie estimate from weight trend + intake, nutrient adequacy, streaks, meal timing, food diversity, sleep/food correlation, a choice of Today's big number, a year in review with a card to share |
| **AI**          | Assistant chat on every platform, logging via MCP, Siri and Android App Functions, an agent task queue, on-device meal estimation on iOS                                                                        |
| **Sync**        | Web, Android, iOS and watch stay in sync; conflict-safe and offline-tolerant                                                                                                                                    |
| **Accounts**    | Infomaniak, Google or Apple sign-in, passkeys and two-factor sign-in; username and password on your own server — or no account at all on mobile                                                                 |
| **Your data**   | Export everything to a portable archive; import it back, bulk-import foods/weight/sleep from CSV, share foods and recipes as `.bissbilanz` packages, merge duplicate foods                                      |
| **Languages**   | English and German                                                                                                                                                                                              |

## How it fits together

```mermaid
flowchart LR
    API["Go server<br/>API · MCP · sign-in · uploads"]
    WEB["SvelteKit on Bun<br/>web pages"]
    DB[("PostgreSQL<br/>Drizzle ORM")]
    OFF["Open Food Facts"]
    SFD["Swiss Food<br/>Composition Database"]

    subgraph Clients
        direction TB
        W["Web PWA<br/>Svelte 5 + Dexie"]
        A["Android + Wear OS<br/>Compose + SQLDelight"]
        I["iPhone + Watch<br/>SwiftUI + SwiftData"]
    end

    C["Claude / any MCP client"]

    W -- "REST + sync queue" --> API
    A -- "REST + sync queue" --> API
    I -- "REST + sync queue" --> API
    C -- "/api/mcp (OAuth)" --> API
    API -- "web pages" --> WEB
    API --> DB
    API --> OFF
    API --> SFD
```

The Zod validation schemas are the single source of truth: `bun run api:generate` emits
`docs/openapi.json` and from it both the TypeScript and Kotlin client models, so the web,
Android and iOS clients can't silently drift from the server.

Since 2.10.0 a Go server answers the API in production and hands the web pages to SvelteKit,
which runs beside it in the same image. The TypeScript handlers stay as the reference: a
harness sends the same requests to both servers and compares answers and database rows byte by
byte. See [backend/README.md](backend/README.md).

## Talk to your food log

Bissbilanz exposes a remote MCP server at `/api/mcp` (streamable HTTP; OAuth 2.1 with PKCE; connect an assistant from Settings → MCP on the web or
Settings → Connect an assistant in the mobile apps, scope `mcp:access`):

```json
{
	"mcpServers": {
		"bissbilanz": {
			"type": "http",
			"url": "https://bissbilanz.orellbuehler.ch/api/mcp"
		}
	}
}
```

Then:

> **You:** I had a chicken bowl with rice and avocado for lunch, and a flat white.
>
> **Assistant:** Logged 4 items to Lunch — 812 kcal, 47 g protein. You're at 1,340 / 2,200 kcal
> and 89 / 160 g protein for the day.

Anything the app can do, the agent can do: `log_food`, `search_foods`, `create_recipe`,
`get_daily_status`, `log_weight`, `get_streaks`, `get_sleep_food_correlation` and 93 more — see [docs/mcp.md](docs/mcp.md) for the full tool, prompt and resource list and how to connect each client.

An agent can also label the food database — `list_unlabeled_foods` plus `set_food_labels_batch`
gives every food the plain English nouns a camera would call it. Labels are a search tier
everywhere (`bread` finds `Vollkornbrot`) and how the phone matches a food from a camera frame.

## Tech stack

| Layer   | Choice                                                                                                                  |
| ------- | ----------------------------------------------------------------------------------------------------------------------- |
| Web     | SvelteKit 3 · Svelte 5 runes · Tailwind CSS 4 · shadcn-svelte · layerchart                                              |
| Runtime | Go for the API, MCP, sign-in and uploads · Bun (`@sveltejs/adapter-bun`) for the web pages and development              |
| Data    | PostgreSQL · Drizzle ORM · versioned migrations applied on boot                                                         |
| Mobile  | Kotlin Multiplatform shared core · Jetpack Compose · SwiftUI · Ktor · SQLDelight · Koin                                 |
| Offline | Dexie (web) · SQLDelight (Android) · SwiftData (iOS) · idempotent sync queue                                            |
| AI      | Model Context Protocol SDK · Claude API and OpenRouter (assistant chat, AI tasks) · Apple Foundation Models (on-device) |
| Quality | Vitest · Playwright · Testcontainers · Stryker · CodeQL · Semgrep · Trivy · Gitleaks                                    |

## Repository layout

```
src/               SvelteKit app — routes, API, server logic, Drizzle schema
  lib/server/      auth, validation, MCP server, sync, security
backend/           Go server that runs in production, and the harness comparing it with the TypeScript one
mobile/
  shared/          Kotlin Multiplatform core (models, API client, repositories, DI)
  androidApp/      Jetpack Compose app
  wearApp/         Wear OS app
  wearProtocol/    messages between the Android phone and the watch
  iosApp/          SwiftUI app + widgets + Apple Watch app
drizzle/           SQL migrations and snapshots
tests/             unit, integration (Testcontainers) and Playwright e2e suites
analytics-parity/  golden vectors keeping the TS and Kotlin analytics in step
scripts/           codegen, security scans, release helpers
store/             App Store and Play Console metadata
docs/              generated OpenAPI spec, guides (self-hosting, MCP, assistant chat, Siri, imports) and the release runbook
```

## Development

Requires [Bun](https://bun.sh), PostgreSQL, and a way to sign in: local accounts
(`LOCAL_ACCOUNTS_ENABLED=true`) or OAuth credentials for a sign-in provider (see
`.env.example`). To run your own server for yourself or your family, see
[Self-hosting](docs/self-hosting.md); the iOS and Android apps can sign in to it.

```bash
bun install
cp .env.example .env       # fill in DATABASE_URL, SESSION_SECRET, a way to sign in
bun run dev                # migrations run automatically on start
bun run dev:go             # the same behind the Go server, as in production (needed for workouts)
```

```bash
bun run check              # type check (svelte-check)
bun run lint               # ESLint
bun run verify             # the quality checks CI runs, in one go
bun run test               # unit tests (vitest)
bun run test:integration-db # DB integration tests (Testcontainers, needs Docker)
bun run test:integration-go # the same against the Go server (needs Docker and Go)
bun run test:mobile        # Playwright e2e
bun run api:generate       # regenerate OpenAPI spec + TS/Kotlin clients
bun run analytics:check    # verify the TS/Kotlin analytics parity vectors
bun run constants:check    # verify the generated shared constants
bun run security           # Semgrep + bun audit + Trivy
bun run push:vapid         # print a fresh VAPID key pair for Web Push
```

Uploaded food and recipe images (and AI meal photos) are written to `UPLOAD_DIR`
— `./uploads` locally, `/app/uploads` in the Docker image — and only their URLs are
stored in the database. The image declares no volume for it, so a deployment has to
mount that path on persistent storage; otherwise every image 404s after the next
container replacement.

Web Push (logging and supplement reminders in the PWA) is optional: set `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https://` contact URL) and the
Notifications section appears in Settings. Leave them unset and the feature stays hidden.
Rotating the public key invalidates existing browser subscriptions.

WidgetKit push updates (the server reloads the iOS widgets after a change made on the web,
another device or by an assistant) are optional too: set `APNS_KEY_ID`, `APNS_TEAM_ID`,
`APNS_PRIVATE_KEY` (the contents of an APNs `.p8` auth key) and `APNS_BUNDLE_ID` (the iOS
app's bundle id) together. Unset, the server sends nothing and logs that once at startup; the
widgets still fetch the day themselves on their own refresh.

The Swiss Food Composition Database (naehrwertdaten.ch) needs no key and is on by default. Set
`SWISS_FOOD_DATABASE_ENABLED=false` and restart to stop every call to its API without a new
release: searches, Enhance Foods and the AI tools then treat it as unavailable and answer from the
server's cache where they can.

`bun run dev` runs the TypeScript server alone. A change to the server is made there first and
then in Go; the commands for building, testing and comparing the Go server are in
[backend/README.md](backend/README.md).

Android:

```bash
cd mobile && ./gradlew androidApp:assembleDebug
```

iOS requires macOS with Xcode; the shared KMP module builds as a static framework.

Cutting a release (tagging, versioning, what each workflow does, rollback): see
[docs/release.md](docs/release.md).

## Support

Bissbilanz is free, with no ads and nothing to unlock. If it is useful to you, you can help
cover hosting on the [support page](https://bissbilanz.orellbuehler.ch/#support) or via
[GitHub Sponsors](https://github.com/sponsors/OrellBuehler) — entirely voluntary, and it
changes nothing in the app. Bugs and requests go to
[issues](https://github.com/OrellBuehler/bissbilanz/issues); security reports follow
[SECURITY.md](SECURITY.md).

## License

[PolyForm Noncommercial 1.0.0](LICENSE) — free to use, modify and share for any
noncommercial purpose. Commercial use requires a separate license.

---

<div align="center">
<sub>Built by <a href="https://github.com/OrellBuehler">Orell Bühler</a> · nutrition data from <a href="https://world.openfoodfacts.org/">Open Food Facts</a> and the <a href="https://naehrwertdaten.ch/">Swiss Food Composition Database, FSVO</a></sub>
</div>
