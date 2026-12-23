# Implementation plan for the workout module

Checked against the code on 2026-12-23. (A) marks an assumption or own choice. Behaviour is specified in `goals.md`, `logging.md` and `regulatory.md`; this file says where it goes, in which order, and what it costs.

## 1. Data model

### Tables

Five tables are right, but all have the same shape: owner, client id, a few search columns, one document, one clock. So write one helper for schema, service and routes, and create all five in **one** migration (next is `0087`). Every migration adds about 8,000 generated snapshot lines.

Common columns: `user_id` (FK, cascade), `id uuid` (made by the client), `doc jsonb`, `created_at`, `updated_at` (the last-write-wins clock). Primary key **(`user_id`, `id`)**, not `id` alone as in `fasting_sessions`: a client id can never collide with another account, and first sign-in uploads rows without new ids.

| Table                   | Own columns                                                                | Checks and indexes                                                |
| ----------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `training_sessions`     | `date`, `started_at`, `ended_at` null, `plan_id` null, `net_kcal` int null | end after start; index (user, date)                               |
| `training_plans`        | `name`, `archived`                                                         | name 1 to 100                                                     |
| `training_goals`        | `start_date`, `end_date` null, `main_goal` text                            | start is a Monday; end not before start; index (user, start_date) |
| `training_exercises`    | `name`, `archived`                                                         | name 1 to 100                                                     |
| `training_measurements` | `kind`, `date`, `side` null, `value` numeric                               | value 0 to 200; index (user, kind, date)                          |

References between rows have no foreign keys: offline phones send rows in any order, and a deleted plan must not touch old workouts. Enums are `text`; requests are strict, responses are open strings (`x-extensible-enum`). Document cap 128 KB (A); a normal workout is about 3 to 5 KB (estimate).

### Documents

```ts
type SessionDoc = {
	schemaVersion: 1;
	rev: number;
	name: string | null;
	planId: Uuid | null;
	planDayId: Uuid | null;
	bodyWeightKg: number | null;
	readiness: number | null; // 0..10
	notes: string | null;
	items: {
		id: Uuid;
		exerciseId: string;
		name: string; // name kept for deleted exercises
		group: string | null;
		mode: 'reps' | 'seconds';
		perSide: boolean;
		restSec: number;
		note: string | null;
		pain: { score: number; note: string | null } | null; // stored and shown, nothing else
		sets: {
			id: Uuid;
			kind: 'warmup' | 'work';
			target: { kg?: number; reps?: [number, number]; seconds?: number } | null;
			actual: { kg?: number; reps?: number; seconds?: number; secondsRight?: number } | null;
			effort: number | null; // reps left 0..5, half steps
			status: 'open' | 'done' | 'skipped';
			doneAt: Instant | null;
		}[];
	}[];
	energy: { met: number; source: 'estimate' | 'manual' } | null;
	linkedWorkout: {
		source: 'apple_health' | 'health_connect';
		externalId: string;
		startedAt: Instant;
		endedAt: Instant;
		kcal: number;
	} | null;
	exported: { source: string; externalId: string }[];
};
type PlanDoc = {
	schemaVersion: 1;
	repeat: 'weekdays' | 'rotation';
	activatedAt: Instant | null;
	templateId: string | null;
	days: {
		id: Uuid;
		name: string;
		weekdays: number[];
		items: {
			id: Uuid;
			exerciseId: string;
			group: string | null;
			perSide: boolean;
			restSec: number | null;
			sets: {
				kind: 'warmup' | 'work';
				count: number;
				reps?: [number, number];
				seconds?: number;
				kg?: number;
				effort?: number;
			}[];
		}[];
	}[];
};
type GoalDoc = {
	schemaVersion: 1;
	extras: ('achilles' | 'knee' | 'range')[];
	rangeMuscles: MuscleId[];
	sessionsPerWeek: number;
	experience: 'new' | 'trained';
	targets: Record<MuscleId, number>;
	overridden: MuscleId[];
};
type ExerciseDoc = {
	schemaVersion: 1;
	equipment: string;
	mode: 'reps' | 'seconds';
	perSide: boolean;
	contributions: Record<MuscleId, 1 | 0.5>;
	alsoInvolved: MuscleId[];
	weightStepKg: number | null;
};
```

- `items` and `sets` are the state from `logging.md`. Its short-lived fields (`rest`, `hold`, `pickedItemId`, `effortAskedFor`) stay in the device draft and are dropped before upload. One-sided sets follow `logging.md`: one set covers both sides, so there is no `side` field.
- **All fields are in the schema from phase 1**, even those shown later. Reason: the whole document is replaced on save, and typed app models drop keys they do not know. An old build that edits a workout would erase a later field. If one must be added after all, the server keeps stored keys that a body with a lower `schemaVersion` leaves out.
- **Exercise ids:** built-in ones are slugs (`barbell-back-squat`), own ones are plain UUIDs. The generator refuses a slug that looks like a UUID, and a slug is never renamed, only aliased. The server accepts unknown slugs, because an app can be newer than a self-hosted server.
- **Active plan:** the one with the latest `activatedAt`; a unique constraint would break with two offline phones.
- An own exercise that is in use is archived, not deleted.

### Which goal counts in week X

`activeGoal(periods, monday)`: the period with the latest `start_date` on or before that Monday; ties go to the later `updated_at`, then the greater id. An end date only triggers the question "continue, change or keep level?", as `goals.md` says. So there are no gaps and no overlaps. Before the first period nothing is judged.

**One change to `goals.md`:** it wants old weeks never judged again, but a live rule `weeklyTargets(...)` would change them when a release changes a default. So it runs once when a period is saved, and the result is stored in `targets`. Changing a target in a period that began earlier opens a new period this Monday with the same goal; the screen shows both as one.

### Calories without double counting

Today `day_properties.activity_calories` holds one number per day: typed in, or the sum of all workouts of the day. Both importers keep only that sum. `activityCaloriesSource` is a closed response enum, so a new value "training" could break shipped apps. Both fields keep their meaning, and a rule sits on top:

```
linked = sum of linkedWorkout.kcal of the day's sessions whose source equals activityCaloriesSource
day    = max(0, activityCalories - linked) + sum of net_kcal      (finished sessions only)
```

- `net_kcal = (MET - 1) x kg x hours`, worked out when the workout ends and stored, so a later weigh-in changes nothing. No weight known: null.
- Example: the watch says 300, our estimate is 140. The day counts 140, not 440.
- A number typed in by hand means "other activity"; the session is added to it and the day screen shows both lines (A).
- `/api/stats/daily`, `/api/stats/calendar`, `get_daily_status` and `get_calendar_stats` get a new field `effectiveActivityCalories`; clients use it when present; the apps work it out locally from their own sessions. `/api/widgets/summary` sends finished goals, so old apps are right at once.
- **Trap:** neither workout reader skips workouts written by our own app (the iOS weight and sleep readers do). Once we write workouts, they would come back as imports. The filter must ship in the same PR as the write.

## 2. API and sync

| Topic         | Rule                                                                                                                                                                                                                                                                             |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routes        | `GET /api/training/{sessions,plans,goals,exercises,measurements}`; `PUT` and `DELETE` on `/{id}`. Sessions take `from`, `to`, `limit`, `before`                                                                                                                                  |
| Write         | `PUT` creates or replaces the whole row by client id, as `upsertFastingSession` does. A running workout may be uploaded with `ended_at` null; every total, insight and calorie sum ignores it                                                                                    |
| Conflict      | Later `X-Client-Edited-At` wins, else 409 with `X-Sync-Conflict: server-newer`; deletes use `isStaleDelete`                                                                                                                                                                      |
| Idempotency   | The upsert is safe to repeat. Replacing a queued document needs a **new** key (`logging.md`). Both app queues keep the key today, on purpose, so this needs its own path                                                                                                         |
| Missing route | All three clients drop a queued `PUT` that gets a 404, as "deleted on another device". On an older self-hosted server that loses the workout. So training is available only if `GET /api/preferences` returns `trainingEnabled`, and a 404 is parked. `MIN_SERVER_VERSION` stays |
| Preferences   | `trainingEnabled` (default false), `effortPrompt`, `effortScale`, `hiddenMuscles`, `trainingNotes` (low-food note, readiness, range tests): new, optional in responses                                                                                                           |

| Client  | Offline                                                                                                                                                                                                                                    |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Web     | Dexie `version(13)`, one table per kind, service on `base.ts`, draft in `localStorage`. `clearAllData` does not clear that draft, so sign-out must                                                                                         |
| Android | `10.sqm` plus schema snapshot: one table `CachedTraining(kind, id, date, startedAt, updatedAt, jsonData)`; two operations, `UpsertTraining` and `DeleteTraining`                                                                           |
| iOS     | `LocalSchemaV6` with one model `LocalTrainingDocument`, same fields, all optional or defaulted for CloudKit. First freeze the list used by V4 and V5: both read `LocalStore.dataModels`, so adding a model there would change old versions |

- **History on the phone:** all sessions once, then the last 90 days on each refresh (A). A deletion older than that shows up after the next full load.
- **Local mode and first sign-in:** both `LocalDataMigrator`s upload exercises, plans, goals, sessions, measurements, ids unchanged. Preferences go along only if set locally. Sleep is the template; recorded fasts are not migrated today.
- **Downgrade:** `AccountDowngrader` on both apps downloads all five kinds; `getAccountDataRange` must include session and measurement dates, or old workouts are missed.
- **Export and import:** five new arrays and `csv/training-sets.csv` with one row per set, pain included. Import by id. `EXPORT_FORMAT_VERSION` stays 1 (only additions).
- **Deletion:** the user cascade covers the server; `LocalDataWiper` needs the new clear call and the draft.

## 3. Static data

Folder `training-data/` at the repo root, next to `analytics-parity/`. `docs/plans/workouts/data/` stays research and never ships.

| File in `training-data/dist/`    | Content                                                                 | Size                                          |
| -------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------- |
| `catalog.json`                   | 200 exercises with EN and DE name, muscles, equipment; 24 muscle groups | slim map of today's 87: 17 KB, so about 40 KB |
| `texts.json`                     | 2 to 3 lines of how-to per exercise, EN and DE                          | about 120 KB (estimate)                       |
| `rules.json`                     | goal defaults, recovery table, thresholds, templates, checks            | about 20 KB (estimate)                        |
| `stretches.json`, `tendons.json` | without `pain_rule`, `flags`, rehab entries                             | 20 KB                                         |
| `studies.json`                   | only studies a shipped hint names, six fields each                      | 40 KB; the source is 454 KB                   |
| `body-map.json`                  | our own outlines, front and back                                        | 60 KB (estimate)                              |
| `art/*.svg`                      | about 200 drawings                                                      | see below                                     |

- `bun run training:generate` validates with Zod and writes `dist/`; `training:check` runs in CI and in `verify`. Checks: every id exists, both languages filled, plus the word list and red-item checks of `regulatory.md` section 5.
- **Data files, not generated code** for three languages. The same JSON is read in place: web as a lazy chunk, Android as an assets folder, iOS as a bundle resource (`project.yml` already does this with fixtures).
- Names live in the JSON as `{ en, de }`, not in the three string systems.
- **Drawings:** six samples average 22.6 KB. Whole-number relative coordinates bring that to 12.9 KB, 4.9 KB compressed. For 200: about 2.6 MB on disk, 1 MB in each app download. They use only move, line, curve and close, so a small parser draws them in Compose and SwiftUI. Web: loaded on demand, never precached.
- `training-data/art/LICENSE.md` names CC BY-SA 4.0, source and "path data shortened"; each app gets a credits row, the web a credits section.

## 4. Shared rules

iOS already runs Kotlin rules through the linked `shared.framework` (`LocalInsights.swift`). So: **two implementations, TypeScript and Kotlin; iOS calls Kotlin.** Swift gets its own copy only where `PhoneShared` needs it, because the widget extension does not link the framework.

| Fixture in `tests/fixtures/shared/` | Functions                                                                        | Swift                                  |
| ----------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------- |
| `workout-session.json`              | state machine of `logging.md`                                                    | own copy                               |
| `training-effort.json`              | `effortFromInput`, `effortLabel`                                                 | own copy                               |
| `training-calories.json`            | `sessionNetKcal`, `effectiveActivityCalories`                                    | own copy (the widget snapshot uses it) |
| `training-goals.json`               | `activeGoal`, `weeklyTargets`, `weekProgress`, `goalChangeChecks`                | bridge                                 |
| `training-plan.json`                | `nextPlanDay`, `planChecks`                                                      | bridge                                 |
| `training-volume.json`              | `weeklySets`, `belowTarget`, `weekBand`                                          | bridge                                 |
| `training-strength.json`            | `estimatedMax` (range), `nextWeight`, `performanceDrop` (inside one goal period) | bridge                                 |
| `training-recovery.json`            | `recoveryWindow`, `suggestionOrder`                                              | bridge                                 |
| `training-match.json`               | `matchWorkout`                                                                   | bridge                                 |
| `training-tendon-stretch.json`      | `tendonStatus`, `tendonGap`, `stretchMinutes`                                    | bridge                                 |

- One fixture runs every rule with pain empty, 0 and 10. Stronger still: clients remove `pain` before a session reaches any rule or the bridge.
- Insights of phases 0 and 8 go into the existing golden vectors in `analytics-parity`.

## 5. Phases

**In every PR.** Server: Zod schema, `openapi.ts`, contract test, sync fixtures, `scripts/api/verify.sh`. Web: Playwright on a phone width, EN and DE, light and dark. Android: Robolectric and new screenshot goldens. iOS: `ios-gate` green, snapshots recorded by the workflow. Sizes name a past PR; #597 (sync server and both apps) had 48 files, #606 (web) 29, #613 (Android) 34, #612 (iOS) 20.

**Order in a phase:** first the rules or server PR, then web, Android and iOS in parallel. Reminders (#722 to #724) and nutrient references were built like this.

**Hiding unfinished work.** `trainingEnabled` is off, and the Settings switch lands last in phase 1. Later phases: a constant `TRAINING_PHASE` per platform hides the new rows; the last PR of a phase raises it on all three. A release deploys the server and submits both apps in one run, so release only complete phases. The server is always ahead of the apps, since stores wait for a manual step. Old apps ignore new fields and routes.

### Phase 0: fix today's app (6 PRs)

| PR                                         | Scope and main files                                                                                                                                                                                                                             | Done when                                                                                                                                                                                                                                                                                                                                                                                                        | Size                      |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| 0.1 Name workout data in the privacy texts | `privacy/+page.svelte` (both health sections name only weight, sleep, nutrition), `store/play-data-safety.md`, `app-store.md`, intended purpose from `regulatory.md` section 4, device status in both store consoles                             | texts match the manifest and `project.yml`                                                                                                                                                                                                                                                                                                                                                                       | S, 8 files                |
| 0.2 Default credit 50%                     | `schema.ts` default, `DEFAULT_PREFERENCES`, fresh defaults on both apps; one sentence at the setting: a goal from maintenance calories already contains usual training; entry under "Owner-approved semantic changes" in `docs/api-stability.md` | stored 100 stays 100; new account gets 50. The fallback for a **missing** value stays 100 (about 20 places), or cached rows change silently                                                                                                                                                                                                                                                                      | S, 25 files plus snapshot |
| 0.3 Maintenance over 28 days with a range  | `constants.json`, `tdee.ts`, `Tdee.kt`, golden vectors, web cards, MCP                                                                                                                                                                           | range = 1.96 x slope error x 7,700, at least 150, rounded to 50 (A). `plateauWindowDays` 14 is split off: `detectPlateau` shares the constant today and would move too. The insight counts 7,700 kcal per kg, the maintenance calculator 5,930 with its default muscle share; at up to 0.6 kg a week the difference stays inside the minimum range. One shared rule follows in 8.1, when logged lifting is known | M, #606                   |
| 0.4 Protein by day, caffeine by dose       | `protein-distribution.ts`, `caffeine-sleep.ts` and Kotlin twins, both web cards, `get_eating_patterns` (fields added only). Steps: to 100 mg 4 h, to 200 mg 9 h, above 12 h before usual bedtime                                                 | card id `protein-distribution` stays: `pinnedInsights` accepts only known ids, removing one would refuse old apps                                                                                                                                                                                                                                                                                                | M, #606                   |
| 0.5 Android cards, 0.6 iOS cards           | `InsightsScreen.kt`; `NutritionInsightCards.swift`                                                                                                                                                                                               | same numbers as the web                                                                                                                                                                                                                                                                                                                                                                                          | S each                    |

0.1 and 0.2 are independent. 0.3 before 0.4 (both regenerate the golden vectors). 0.5 and 0.6 in parallel after 0.4.

### Phase 1: log a workout (8 PRs)

| PR                   | Scope and main files                                                                                                                            | Tests, done when                                                     | Size                         |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ---------------------------- |
| 1.1 Training data    | `training-data/`, generator, checks, 200 exercises, art, credits                                                                                | `training:check` in CI; a person has read all DE names               | L, mostly data               |
| 1.2 Server           | five tables, routes, preferences, export, import, data range, workouts named on the privacy page                                                | two devices, stale delete, foreign id, old export file still imports | XL, #597 plus reminders #722 |
| 1.3 Web: base        | Dexie 13, service, new queue-key rule, exercise list, own exercises; tab bar learns one choosable slot (`navigation.ts`, `LedgerTabBar.svelte`) | German labels fit at 360 px                                          | L, #1072 halved              |
| 1.4 Web: logging     | `workout-session.ts` with fixture, one-set screen, in-app rest timer, history, Settings switch                                                  | reload in mid-set loses nothing                                      | L                            |
| 1.5 Android: base    | `10.sqm`, repository, sync, migrator, downgrader, wiper, `WorkoutSession.kt`                                                                    | `SyncWriteFixturesTest`, migration test                              | M, #613                      |
| 1.6 Android: screens | exercise list, one-set screen, history, `NavTabs.kt`                                                                                            | goldens, process death test                                          | L, #1014 doubled             |
| 1.7 iOS: base        | `LocalSchemaV6`, sync, migrator, downgrader, `WorkoutSession.swift`                                                                             | `LocalSchemaTests`, upgrade from a V5 store                          | M, #612 doubled              |
| 1.8 iOS: screens     | as 1.6, `TabBarLayout.swift`                                                                                                                    | snapshots, one UI test                                               | L                            |

1.1 and 1.2 in parallel, then three lines in parallel. Both apps allow three middle tabs and fill all three by default. So switching Training on asks which tab it replaces (A: suggest Favorites on the apps, Foods on the web).

### Phase 2: goals and plans (4 PRs)

2.1 rules and templates (`training-goals`, `training-plan` fixtures, TS and Kotlin). 2.2 web, 2.3 Android, 2.4 iOS: goal picker, weekly goal, plan editor with live checks, four templates, "next up" row on Today. The goal "move better" and the extras stay hidden until phase 6, which gives them a function. Size each: M to L, like reminders #723 and #724. Done when a plan made on one device starts on another, a missed day stays next, and a goal change leaves old weeks unchanged. No reminders for plan days yet (A); their time would sit on the plan, since the reminder kind is a closed enum.

### Phase 3: in the gym (3 PRs)

| PR                      | Scope                                                                                           | Done when                                      | Size            |
| ----------------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------- | --------------- |
| 3.1 Rules and web       | `nextWeight`, `performanceDrop`, light week, effort prompt settings                             | fixture shows no offer for unchanged strength  | M               |
| 3.2 Android Live Update | `training/WorkoutNotifier.kt`, `ReminderAlarms.set`, no foreground service; app screens for 3.1 | ten rests of 120 s on a real phone lying still | M, #1014        |
| 3.3 iOS Live Activity   | files named in `logging.md`; app screens for 3.1                                                | locked taps and rest sound on a real iPhone    | L, #383 doubled |

All parallel after 3.1's fixtures. This phase comes before the muscle overview on purpose: "below target" needs 28 days of logs anyway.

### Phase 4: understand (4 PRs)

4.1 rules and data: volume, maximum, recovery, `studies.json`, body map. 4.2 web, 4.3 Android, 4.4 iOS: map on top and bars below, targets, recovery window, optional readiness question, sleep note, one study line under each hint. Size: M, then L each, like nutrient references (46 and 43 files on the apps). Done when the bars carry every number of the map and work with a screen reader.

### Phase 5: calories and health apps (3 PRs)

| PR                 | Scope                                                                                                                                                                       | Done when                              | Size                                             |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- | ------------------------------------------------ |
| 5.1 Server and web | `net_kcal`, `effectiveActivityCalories` in every list that calls `adjustGoalsForActivity` (10 web files), sessions route in the widget trigger list, weekly calorie average | fixture: imported, typed, linked, both | M, half of the activity budget change (83 files) |
| 5.2 Android        | read single workouts, match, write `ExerciseSessionRecord`, day sum on Today, widget and watch, new write permission, Play health form                                      | own workouts are skipped on import     | M                                                |
| 5.3 iOS            | the same with HealthKit, changed usage text                                                                                                                                 | as 5.2                                 | M, #291                                          |

No write when a matching watch workout exists; otherwise duration, type and effort, without calories (A). 5.2 and 5.3 can ship only after the 5.1 server is live.

### Phase 6: tendons, range, pain note (4 PRs)

6.1 data and rules, 6.2 web, 6.3 Android, 6.4 iOS: status for two tendons, counts for the rest, gap hint in the plan check, stretching goal and routine with hold timer, two range checks, pain note with its fixed text, static page "When a tendon hurts", collagen card. Size M each. Done when all checks in `regulatory.md` section 5 pass and the owner has confirmed the table there.

### Phase 7: assistant (2 PRs)

7.1 trims the chat definitions, adds read tools and names training data in the privacy text on the assistant; 7.2 adds write tools with confirmation cards, and a `training` refresh domain in both apps (`ChatVocabulary.kt`, `ChatRefreshPlan.swift`). Size: #938 (36 files). Possible any time after phase 5.

### Phase 8: food meets training (4 PRs)

8.1 rules and web, 8.2 Android, 8.3 iOS: strength while losing weight, why the scale jumped (and its weeks lower the confidence of maintenance), low-food note, one conversion per kilogram for the insight and the calculator (claim energy-15). 8.4 the three personal comparisons on all platforms, once somebody has 15 sessions per side. Size M each.

### Phase 9: extra blocks by sport and age (3 PRs)

Data and web, Android, iOS. Mostly templates. Off by default. Watches follow as a separate plan.

**Total: 41 PRs, 38 up to phase 8.** For scale: fasting, one table, took about ten PRs including repairs.

## 6. Chat token budget

The limit is not a real token count. `CHAT_FIRST_CALL_INPUT_TOKENS` (62,000) is compared with bytes divided by two and reserves money before a chat starts. It also sets the smallest context a selectable model needs (78,000).

| Measured                                                                                | Bytes   | Counted as   |
| --------------------------------------------------------------------------------------- | ------- | ------------ |
| 83 tools offered in chat today                                                          | 107,872 |              |
| Whole first call today                                                                  |         | 61,955       |
| Drop generated text patterns where a `format` already says the same (`normalizeSchema`) | -9,101  | -4,550       |
| Nine drafted training tools, patterns dropped                                           | +5,408  | +2,704       |
| Result                                                                                  |         | about 60,100 |

**Proposal:** trim first, keep 62,000. Even if final descriptions grow by 60%, it fits (about 61,700), and no tool loses a word. Do not group tools behind one "action" field: confirmation works per tool. If this fails, 64,000 reserves about 3% more money per chat start.

Tools: `find_exercises`, `get_training_status`, `list_workouts`, `list_training_plans` (read); `log_workout` (write); `save_training_plan`, `set_training_goal`, `delete_workout`, `delete_training_plan` (confirm). Results never contain pain. `log_workout` and `delete_workout` belong in `WIDGET_TOOLS`, the others in `NON_WIDGET_WRITE_TOOLS`.

## 7. Risks and questions

| Risk                                                             | Mitigation                                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Size: 41 PRs on three platforms                                  | every phase can be the last; phases 1 to 3 already replace a gym log                    |
| Lost sets                                                        | draft saved on every tap, whole-document upsert, new key on replace, 404 parked         |
| Two devices edit one workout                                     | running workout is read only elsewhere; the later save wins as a whole                  |
| Calories counted twice                                           | one fixture, stored link, own workouts skipped in the same PR as the write              |
| Medical device                                                   | `regulatory.md`: pain has no effect, word list in CI, no rehab data in `training-data/` |
| iOS compiles only in CI                                          | small PRs, base and screens split                                                       |
| Picture licence in the stores (CC BY-SA forbids technical locks) | art is a separate folder; app works without it; own drawings as plan B                  |
| About 20 exercises have no drawing (Spanish squat, heel drop)    | draw them ourselves or show the body map only                                           |
| Wrong German names or muscles in 200 entries                     | a person reviews 1.1; each link is marked "measured" or "anatomical"                    |
| Restored old app opens a newer database                          | additive only, schema snapshots, upgrade tests                                          |

**Questions for the owner**

1. The credit raises protein and fibre goals too, because all goals are scaled alike. Keep it, or calories only? Recommendation: calories, carbs and fat only, as its own small PR after 0.2, since it changes today's behaviour on every platform.
2. Which tab may Training replace? Recommendation: ask when switching on.
3. Is the CC BY-SA question for the stores acceptable, or do we start with 200 own drawings? Recommendation: start with the open ones, settle it before the phase 1 release.
4. Does a number typed in by hand mean "other activity", with workouts added on top? Recommendation: yes, with both lines visible.
5. Which sports do you do? Needed only for phase 9 and the order of exercises in 1.1.
6. Who confirms the table in `regulatory.md` before phase 6: the Swiss authority by mail, or a lawyer?

The six questions in `logging.md` are open as well; numbers 1 and 2 there block phase 3.

**Which design gives way.** `goals.md`: stored targets instead of a live rule (section 1). The settled decision on pain ("from 6, suggest a pause"): gives way to `regulatory.md`, because it draws a conclusion from a symptom. The per-set `side` field: gives way to `logging.md`. No other conflicts found.

**Not verified:** store view on the picture licence; Health Connect set fields in the version in use; how the 128 KB cap feels in practice; PR texts of the past (only merge commits were readable). Nothing was compiled for iOS.
