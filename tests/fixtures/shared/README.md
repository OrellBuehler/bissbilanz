# Shared cross-platform fixtures

Behaviour implemented on more than one platform (web TS, Kotlin shared module, Swift iOS app) is pinned by the same JSON files, asserted by all three suites:

| File                       | Web                                                 | Android / Kotlin                                    | iOS                                          |
| -------------------------- | --------------------------------------------------- | --------------------------------------------------- | -------------------------------------------- |
| `goal-rules.json`          | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest` (androidUnitTest)              | `SharedFixtureTests`                         |
| `recipe-math.json`         | same                                                | same                                                | same                                         |
| `label-parsing.json`       | same                                                | same                                                | same                                         |
| `budget-suggestions.json`  | same                                                | same                                                | `SharedFixtureTests.budgetSuggestions`       |
| `conflict-resolution.json` | `tests/shared-fixtures/conflict-resolution.test.ts` | `SharedSyncFixturesTest` (real `SyncManager` drain) | `SharedFixtureTests.conflictResolution`      |
| `today-hero.json`          | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.todayHeroFixture`               | `SharedFixtureTests.todayHero`               |
| `rating-prompt.json`       | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.ratingPromptFixture`            | `SharedFixtureTests.ratingPrompt`            |
| `ai-unlock.json`           | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.aiUnlockFixture`                | `SharedFixtureTests.aiUnlock`                |
| `nutrient-references.json` | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.nutrientReferencesFixture`      | `NutrientReferenceBridgeTests.sharedFixture` |
| `server-url.json`          | not implemented (mobile only)                       | `SharedFixturesTest.serverUrlFixture`               | `SharedFixtureTests.serverUrl`               |
| `recap-dates.json`         | `tests/recap/availability.test.ts`                  | `SharedFixturesTest.recapDatesFixture`              | `SharedFixtureTests.recapDates`              |
| `recap-input.json`         | `tests/recap/host.test.ts`                          | `RecapDiaryTest`                                    | `RecapTests`                                 |
| `chat-steps.json`          | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedChatFixturesTest`                            | `SharedFixtureTests.chatSteps`               |
| `chat-queue.json`          | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedChatFixturesTest`                            | `SharedFixtureTests.chatQueue`               |
| `supplement-schedule.json` | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.supplementScheduleFixture`      | `SharedFixtureTests.supplementSchedule`      |
| `workout-session.json`     | `tests/training/workout-session.test.ts`            | `SharedTrainingFixturesTest`                        | `SharedTrainingFixtureTests`                 |
| `training-cardio.json`     | `tests/training/training-rules.test.ts`             | `SharedTrainingFixturesTest`                        | `SharedTrainingFixtureTests` (Kotlin bridge) |
| `training-effort.json`     | `tests/training/training-rules.test.ts`             | `SharedTrainingFixturesTest`                        | `SharedTrainingFixtureTests`                 |
| `supplement-intake.json`   | `tests/shared-fixtures/pure-functions.test.ts`      | `SharedFixturesTest.supplementIntakeFixture`        | uses the Kotlin rule (KMP)                   |

`chat-steps.json` pins how the assistant chat lays out an answer (`implementations: web, kotlin, swift`): which parts become items, which tool steps fold into one row and under which key, the row's state, headline, count and failure, and the lines it opens into. `input` is a message (`status`, `reason`, `parts` as the API sends them) plus `working`, whether its run is working right now; `expected.items` lists each item's `kind` (`steps`, `text`, `action`, `image`, `notice`) and `key` (iOS prefixes the message id). Web: `chatTurn` in `$lib/chat/turn.ts`; Kotlin: `SharedChatFixturesTest` against `ChatTurn.items`; iOS: `ChatMessageLayout.items`.

`chat-queue.json` pins what a client shows of the messages that wait while the assistant answers (`implementations: web, kotlin, swift`; the rules are "Sending while the assistant is busy" in `docs/ai-chat.md`, the web code `$lib/chat/folder.ts`). `input.detail` is a conversation as the API returns it, `input.steps` what arrives after it, in order: `{ event }`, one event of the stream, or `{ response }`, the 202 of `POST …/queue`. `expected` is the thread afterwards: the ids of its `messages` and of the `queued` ones with their `holdReason`, in order, the id of the `activeRun`, and `follows`, whether the client keeps following the events.

`apple-nonce.json` pins the nonce of native Sign in with Apple at a self-hosted server (`implementations: web, swift`; the Android app signs in through the browser). The iOS app hands Apple `appleBoundNonce` instead of the plain SHA-256 of its raw nonce and sends the server address along as `server_origin`; the server (`boundAppleNonce` in `$lib/server/apple-nonce.ts`, `POST /api/auth/mobile/apple`) computes the same value and refuses an address that is not its own. Every server accepts identity tokens for the same audience, the app's bundle id, so this is what stops a server from replaying a token it was given to another one. `input` is the `rawNonce` and the `serverOrigin` (the app's normalized address); `expected` is the lowercase hex SHA-256 over the byte 0xff, the UTF-8 of the address, the byte 0x00 and the UTF-8 of the raw nonce. The expected values were computed with `sha256sum` and checked against the web implementation. It runs on the web (`tests/shared-fixtures/pure-functions.test.ts`) and on iOS (`SharedFixtureTests.appleBoundNonce`).

`today-hero.json` pins Today's big number for the `todayHeroFigure` preference (`todayHero` in `$lib/utils/today-hero.ts`, the rule in the root `CLAUDE.md`, "Today's big number"): `input` is `mode`, the day's activity-adjusted calorie `goal`, its `activityBonus` (already in `goal`) and `eaten`; `expected` lists every key in every case: the rounded `eaten` and `goal`, the `figure` with its `label` key, the figure's `tone` (the big number only; the captions stay in secondary ink), `over`, the bar's `progress` (null without a goal), the two captions (`{ kind, value }`) and the `activityNote`. `eaten` and `goal` are rounded half up before anything is subtracted or compared: the `*_rounds_eaten_before_subtracting` and `*_rounded_onto_the_goal_is_not_over` cases fail a port that rounds the difference instead. `mode` is matched exactly; any other value (other casing, the empty string, a future value) reads as `remaining`. `activityNote` is only the bonus amount (null without a bonus or a goal), not a position: each platform keeps its activity note where it shows it today (web after the left caption, iOS and Android their own activity line under the hero). It runs on the web, in Kotlin (`analytics/TodayHero.kt`) and on iOS (`TodayHero.resolve`).

`rating-prompt.json` pins which of yesterday's entries Today asks "How was it?" about (root `CLAUDE.md`, "Ratings"; `ratingPrompt` in `$lib/utils/rating-prompt.ts`, Kotlin `util/RatingPrompt.kt`, Swift `Utilities/RatingPrompt.swift`). `yesterday` lists the day's entries with their whole calories and the logged food or recipe (null for a quick entry), `unrated` the regular foods and recipes without stars, `asked` the items asked about before on this device, `answeredOn` the last day a question was answered or put away and `hasRatings` whether the user rates at all; `expected` is the entry id or null.

`ai-unlock.json` pins when Today says that an administrator enabled the assistant for the user (root `CLAUDE.md`, "Assistant enabled"; `aiUnlock` in `$lib/utils/ai-unlock.ts`, Kotlin `util/AiUnlock.kt`, Swift `Utilities/AiUnlock.swift`). `input` is the `pending` flag the device keeps and the chat `capability` the server sent (null while unknown); `expected` is the flag to keep and whether the note is `visible`.

`nutrient-references.json` pins the nutrient reference values (root `CLAUDE.md`, "Nutrient reference values"; `nutrientReferenceTable` in `$lib/analytics/nutrient-reference-sets.ts` and `analytics/NutrientReferenceSets.kt`). `nutrientReference` resolves the table for `set` and `custom` (the `nutrientReferenceSet` and `customNutrientReferences` preferences), takes the row for `nutrientKey` and assesses `intake` against it for `sex` and `avgCalories`: `expected` is the row's `source` (`us`, `ch`, `custom`), the reference `type`, the `target` with its sex range and the `verdict`. The cases pin the Swiss values with an EAR (EFSA's AR: below it is `likely_inadequate`) and without one (vitamin D, iodine, thiamin, niacin: below them is `uncertain`), the energy-scaled Swiss values, the US fallback (chromium, keys missing from the custom map), custom values read as an AI for both sexes (sodium a ceiling, never energy-scaled) and the custom values that are ignored (unknown key, zero, negative, over 100 times the larger US value) and the bound itself (manganese: 2.3 mg times 100 is 229.99999999999997 in floating point, so the bound is rounded to two decimals and 230 is kept, 230.01 ignored). `nutrientReferenceSet` matches the stored set exactly, anything else reads as `us`; `referenceValues` is the "Copy from US / Switzerland" table of the custom editor (`expected` names a subset of its keys). `customReferencesPayload` is what the editor saves: a value equal to the US one the field falls back to is left out, so copying or retyping it keeps the US reference (a `null` in `expected` means the key is absent). `sodiumCeilingMg` is the active sodium ceiling the sodium and weight insight counts days above. `referenceIntake` is the intake a reference is compared with (`$lib/analytics/niacin-equivalents.ts`): `amount` for `nutrientKey` with the day's `protein`, the amount itself except for niacin (`vitaminB3`), whose reference values are in niacin equivalents while a food stores preformed niacin only, so it is `amount + protein / 6` (custom values included); `expected` is that number, null for a missing `amount` (nothing measured stays no data, never protein / 6 alone), while a measured 0 counts. Only the web implements it (`implementations: web`): no Kotlin or Swift code compares niacin (the mobile adequacy card has no niacin row), and `InsightsComputerTest` fails when one is added without porting it. iOS has no Swift port of the rest of the rule: it calls the KMP resolver (`NutrientReferenceValues` in `Utilities/NutrientReferenceValues.swift` wraps it), and `NutrientReferenceBridgeTests.sharedFixture` asserts the cases through that bridge; only the editor's save rule (`NutrientReferenceValues.payload`) is Swift of its own.

`supplement-schedule.json` pins the recurrence rule of supplements (root `CLAUDE.md`, "Supplement schedules"; `$lib/utils/supplement-schedule.ts`, Kotlin `util/SupplementSchedule.kt`, Swift `PhoneShared/Utilities/SupplementSchedule.swift`). Every rule is a string in the inputs and the expected values; a rule that cannot be read is `null`. `normalizeScheduleRule` is the lenient reader and the canonical writer (case, spaces, an `RRULE:` prefix, part order and repeated days are accepted; every part and frequency outside the subset, an out-of-bound interval or day, `BYDAY` on a non-weekly rule and a weekly or monthly rule without its days are refused). `isScheduleDue` takes `rule`, `startDate` (null or unreadable: always in the cycle) and `day` and pins the cycle count: days, Monday-to-Sunday weeks and calendar months from the start, a multiple of `INTERVAL` by floor modulo (so it runs backwards before the start too), months without the day skipped (the 31st in April) and `-1` the month's last day. An unreadable rule or day is never due. `scheduleRuleFromLegacy` reads the older `scheduleType` and `scheduleDays` (Sunday 0 to Saturday 6) as a rule; `supplementScheduleRule` is what a client reads, the `scheduleRule` when it can be read and otherwise the legacy fields; `legacyScheduleFromRule` is what `scheduleType` and `scheduleDays` are set to for apps that do not know the rule (the nearest schedule that is due at least as often); `nextScheduleDay` is the first due day on or after `from`, looking 400 days ahead, or null. Days are plain calendar days (`YYYY-MM-DD`), never instants, so daylight saving changes nothing.

`workout-session.json` pins the running workout (`$lib/training/workout-session.ts`, Kotlin `training/WorkoutSession.kt`, Swift `mobile/iosApp/Shared/WorkoutSession.swift`). `workouts` holds the exercises a case starts with, `input.steps` the events with the second they arrive at, `input.now` (default: the last step) when the result is read. Every time in the file is in whole seconds after the start of the workout. `expected` names a subset of what is derived: the `phase`, the `next` set, `rev` (+1 per accepted event, so an ignored event leaves it alone), `rest`, `hold`, `leftDone` (the left side of a one-sided hold), `effortAskedFor`, `unanswered` (sets still due a "reps left" answer when asked after the last set), `suggestedEnd`, the `items` in order with the ids of their `sets`, and per set its status and values. `prefill` pins the values a set starts with.

`training-cardio.json` pins the easy, moderate and hard minutes of a workout and its calories above resting (`$lib/training/cardio.ts`, Kotlin `training/Cardio.kt`; iOS calls the Kotlin rule through `training/TrainingBridge.kt`), calculated with `training-data/dist`, so a changed MET value changes this file. `training-effort.json` pins effort: stored as repetitions left (0 to 5 in half steps), shown as such or as RPE.

`supplement-intake.json` pins how supplements count in the nutrient insights (root `CLAUDE.md`, "Supplements in the insights"; `$lib/analytics/supplement-intake.ts`, Kotlin `analytics/SupplementIntake.kt`). `intakeEstimate` turns the logged days of a window into one mean: `value` is the day's known amount (null when no entry carried one) and `measured` whether enough of the day's food carried a value; `expected` is the `avg`, the `days` it is over and `lowerBound`, or null when nothing can be said. Once a supplement brought the nutrient (`supplemented`), everything known over every logged day is a floor that replaces a missing or lower average. `lowerBoundVerdict` keeps only the verdicts a floor can prove. iOS has no Swift port: its adequacy card comes from the KMP `computeInsights`.

`server-url.json` pins the custom server address of the mobile apps (mobile only, `implementations: kotlin, swift`; Kotlin `ServerUrl.normalize` and `serverVersionSupported` in `server/ServerUrl.kt`). `serverUrl`: `input` is the raw `text` and `allowHttp` (true only in debug builds); `expected` is `{ url }` or `{ error }` with `error` one of `empty`, `invalid`, `insecure`. Scheme and host are lowercased, a missing scheme becomes https, path, query and fragment are dropped, the scheme's default port is dropped and user info is invalid. `serverVersionSupported`: whether a server's `/api/health` version is at least the app's minimum; a leading `v` and a pre-release or build suffix after the patch are ignored, and a version that is not `major.minor.patch` (`dev`, empty) is supported.

`recap-dates.json` pins when a yearly review unlocks, settles and is announced on Today (`$lib/recap/availability.ts`, `recap/RecapCalendar.kt`, `Recap/RecapCalendar.swift`). `recap-input.json` is not a case list but one diary as the apps hand it to the embedded review page in Local mode: the web checks it against `recapInputSchema`, the apps that they encode exactly these keys.

`goal-rules`, `recipe-math`, `label-parsing`, `budget-suggestions`, `today-hero`, `rating-prompt`, `ai-unlock`, `nutrient-references`, `supplement-schedule`, `supplement-intake`, `server-url`, `chat-steps`, `chat-queue` and `conflict-resolution` are hand-maintained (expected values were produced from the web implementation and reviewed; the `budgetCandidates` cases of `budget-suggestions` were worked out by hand and then checked against all three). Edit a file, then run all three suites.

### Sync scenarios

`sync-scenarios.json` is a platform-neutral table for the offline queue: which changes are queued, how the (scripted) server answers, and what the drain loop did. It runs through the real queue on every platform — web (`tests/shared-fixtures/sync-scenarios.test.ts`, Dexie + a scripted `fetch`), Android (`SharedSyncScenariosTest`, the real `SyncManager` over a scripted `BissbilanzApi`) and iOS (`SharedFixtureTests.syncScenarios`, the real `SyncManager` over the stubbed `URLProtocol`). Unlike `conflict-resolution.json` (one write, one response) a case is a whole drain, so it can assert ordering, dependents, retries and idempotency.

```jsonc
{
	"fn": "syncScenario",
	"name": "<snake_case description>",
	"input": {
		"queue": [
			// ref names the row in `expected`; ops: createFood, createEntry (food = ref of a queued createFood, or foodId = a literal id), deleteEntry (id)
			{ "ref": "food", "op": "createFood" },
			{ "ref": "entry", "op": "createEntry", "food": "food" }
		],
		// "METHOD /path" -> responses in order (the last repeats). result: "created:<id>" returns the created row, "unreadable" a 2xx body the client cannot decode
		"server": { "POST /api/foods": [{ "status": 409 }] },
		"drains": 1, // drain passes; backoff gates are cleared between them unless resetBackoffBetweenDrains is false
		"resetBackoffBetweenDrains": true
	},
	"expected": {
		"requests": ["POST /api/foods"], // requests that reached the server, in order
		"rows": { "food": "parked", "entry": "parked" }, // removed | parked | live (still queued)
		"retryCounts": { "food": 1 }, // optional
		"entryFoodIds": [], // optional: foodId of every POST /api/entries, to prove the temp id was remapped
		"stableKeys": true // optional: every request to the same endpoint carried the same Idempotency-Key
	}
}
```

`expected` is the intended contract (what the recent park/retry fixes aim for); where a platform genuinely behaves differently the case lists a `divergences` entry with the platform's actual behaviour and the reason. Those entries are the open parity gaps, not approvals: see the PR that introduced the file for the list.

### Generated grids

`generated-*.json` sweep the input space and are **generated from the TypeScript implementations** by `scripts/shared-fixtures/generate.ts` (the runners live in `tests/shared-fixtures/runners.ts`, the same ones the web suite asserts with). Do not edit them by hand:

```bash
bun run shared:generate   # rewrite after an intentional change to the TS behaviour
bun run shared:check      # CI: fails when a file is stale
```

| File                        | What it sweeps                                                                                  | Web                                       | Android / Kotlin                             | iOS                             |
| --------------------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------- | -------------------------------------------- | ------------------------------- |
| `generated-unit-conversion` | every serving unit to every other, three quantities                                             | `tests/shared-fixtures/generated.test.ts` | `SharedFixturesTest.generatedUnitConversion` | `SharedFixtureTests.recipeMath` |
| `generated-recipe-math`     | recipe macros across unit mixes and serving counts incl. under one serving; cooked-weight yield | same                                      | `SharedFixturesTest.generatedRecipeMath`     | `SharedFixtureTests.recipeMath` |
| `generated-goal-rules`      | outcome classification on the rule boundaries; activity-adjusted goals                          | same                                      | `SharedFixturesTest.generatedGoalRules`      | `SharedFixtureTests.goalRules`  |
| `generated-meal-types`      | meal-type normalisation, default meal by hour, canonical meal ordering                          | same                                      | `SharedFixturesTest.generatedMealTypes`      | `SharedFixtureTests.mealTypes`  |

Known cross-platform differences are recorded as `divergences` (with a reason) rather than hidden: the default meal by hour (web switches at 11/15/18 h, mobile at 5/11/14/17 h), custom meal ordering (web: order of appearance, iOS: alphabetical) and a recipe without ingredients (Kotlin returns null). Android has no shared function for meal ordering (it is inline in `DayLogScreen`), so `orderMealTypes` runs on web and iOS only.

## Schema

```jsonc
{
	"tolerance": 1e-9, // absolute tolerance for numbers
	"implementations": { "<fn>": ["web", "kotlin", "swift"] }, // who runs each fn; an unlisted fn fails
	"cases": [
		{
			"fn": "<function under test>",
			"name": "<snake_case description>",
			"input": {},
			"expected": {}, // compared on the keys it names; null equals an absent value
			"divergences": [{ "platform": "web|kotlin|swift", "expected": {}, "reason": "..." }]
		}
	]
}
```

`divergences` is the explicit known-divergence list: that platform is asserted against its own documented behaviour instead of `expected`, so the suite stays green while the difference stays visible.

`conflict-resolution.json` cases use `input: { op: update|delete|create, status, conflictHeader }` and `expected: { queue: removed|parked|retry|kept, conflictNotice: true|false|null }` (`null` = not asserted).

## Wiring

- Kotlin reads the files from `../../tests/fixtures/shared/` (relative to `mobile/shared`).
- iOS bundles `tests/fixtures/shared/*.json` and `analytics-parity/fixtures/*.json` in place through `mobile/iosApp/project.yml` (no copies).
- `AnalyticsConsistencyTests` (iOS) runs the bridged subset of `analytics-parity/fixtures/golden-vectors.json`.
