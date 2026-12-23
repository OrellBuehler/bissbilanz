# Workout module: research and draft plan

Status: draft from 2026-12-23. No code yet. The plan becomes final once the [open decisions](decisions.md) are answered.

Goal: custom workout plans, targeted muscles, stretching, recovery times, little trained muscles, tendon training, and insights that connect training with the food log. Every rule names its studies.

## Contents

| File                                                     | What it holds                                                            |
| -------------------------------------------------------- | ------------------------------------------------------------------------ |
| [decisions.md](decisions.md)                             | 45 questions with options and recommendations                            |
| [research/nutrition.md](research/nutrition.md)           | Food and training                                                        |
| [research/energy.md](research/energy.md)                 | Exercise calories, maintenance, energy availability                      |
| [research/programming.md](research/programming.md)       | Volume, load, effort, rest, progression, defaults per goal               |
| [research/muscles.md](research/muscles.md)               | What exercises train, balance, neglect                                   |
| [research/recovery.md](research/recovery.md)             | Recovery windows, sleep, deload                                          |
| [research/tendons.md](research/tendons.md)               | Tendon loading, pain, collagen, medical device limits                    |
| [research/stretching.md](research/stretching.md)         | Range of motion, dose, home tests                                        |
| [research/product.md](research/product.md)               | Exercise databases, licences, platform APIs, other apps                  |
| [data/evidence.json](data/evidence.json)                 | 371 papers and 170 findings with certainty, quote, app rule              |
| [data/muscles-map.json](data/muscles-map.json)           | 87 exercises to 24 muscle groups                                         |
| [data/recovery-model.json](data/recovery-model.json)     | Recovery windows, version 1                                              |
| [data/tendon-protocols.json](data/tendon-protocols.json) | 14 conditioning protocols; the 8 marked `rehab-only` stay out of the app |
| [data/stretches.json](data/stretches.json)               | 39 stretching drills                                                     |

## How far to trust the evidence

- Every paper was matched to its Europe PMC record and every quote compared word for word with the abstract or full text. PubMed lists none as retracted (one paper has no PubMed entry).
- 22 decisive findings got a second, adversarial check. Eight were worded too strongly and are corrected; 24 papers were added.
- Certainty: 7 findings high, 97 moderate, 44 low, 22 contested.
- Many papers were read as abstracts only. The set bands (under 4, 10 to 20, over 30) come from the preprint of pelland2026.
- Most samples are young men. Women and older people are under-represented, above all in tendon, watch and protein timing research.

## Steps

Each step is useful on its own, and the work can stop after any of them.

1. **Fix what exists** (web, iOS, Android): default for workout calories, 28-day maintenance with a range, daily protein card, caffeine cut-off by dose, privacy page.
2. **Plan and log** (web, server first): exercise list in English and German, body map, plan editor with templates, offline session logging, history.
3. **Understand** (web): weekly sets per muscle, little trained muscles, plan checks, recovery window, estimated maximum with its error range, sources under each hint.
4. **In the gym** (iOS and Android together): the same on both phones, rest timer, workouts written to Apple Health and Health Connect, imported workouts matched to logged sessions.
5. **Tendons and range** (all): tendon status and gap filling, hold timer, pain diary with referral, range goals, two home tests.
6. **Food meets training** (all): chosen insight cards, weight events, personal comparisons, assistant and MCP tools, then the watches.

## Rules that hold across the module

- **Counting sets:** target muscle 1, helper 0.5, others are named and count 0. Overrides from `muscles-map.json` win, for example squats count 0 for the hamstrings.
- **One band table:** under 4 weekly sets "little, growth hard to measure", 4 to 9 "works", 10 to 20 "target", 21 to 30 "little extra per set", over 30 "hardly studied". Same for every muscle.
- **Little trained muscle:** under 4 sets a week over the last 4 weeks, only after 28 days of logs and 4 workouts.
- **One noise rule for strength:** the mean of the last 3 sessions against the 3 before, real from 7%. A lighter week is offered only when that drop shows in 2 or more main lifts. In a simulation with unchanged strength, "5% below the best" fired in 23% of cases after 6 sessions and 50% after 12; this rule fires in 0.2%, and catches a true 10% drop in all four lifts in 98%.
- **Estimated maximum:** only from sets of 10 reps or fewer, always as a range.
- **Recovery:** a window in hours and a word, never a percentage, never a lock.
- **Tendons:** status for the patellar and Achilles tendon only. "Regular" means heavy sets in 3 of the last 4 weeks.
- **Stretching:** minutes never count as sets or tendon work and never shorten recovery.
- **Exercise calories:** net of rest, `(MET - 1) x kg x hours`, from our own estimate for lifting. No afterburn bonus.
- **Never:** injury risk scores, posture claims, strength ratios with a target, days called missed, rehab programmes per diagnosis.

## What today's app gets wrong

| Finding                                                                                                               | Where                                                          |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Workout calories count at 100% by default once the adjustment is on. Studies range from about 30% to all of it.       | `activity_credit_percent` in `src/lib/server/schema.ts`        |
| A goal taken from maintenance calories already contains usual training, so the credit counts it twice.                | `src/lib/utils/activity-goals.ts`                              |
| The credit raises protein and fibre goals too.                                                                        | `src/lib/utils/activity-goals.ts`                              |
| One kilogram is 7,700 kcal in the TDEE insight and 5,930 kcal in the maintenance calculator (70% fat, 30% muscle).    | `src/lib/analytics/tdee.ts`, `src/lib/utils/maintenance.ts`    |
| High confidence needs 21 weigh-in days, but the window is 14 days, so it can never show.                              | `src/lib/analytics/tdee.ts`                                    |
| The caffeine cut-off is 14:00 for everyone.                                                                           | `DEFAULT_CAFFEINE_CUTOFF_HOUR`                                 |
| The Protein Distribution score rests on short-term measurements in few people.                                        | `PROTEIN_PER_MEAL_G_PER_KG`, `PROTEIN_TARGET_FEEDINGS_PER_DAY` |
| The apps read workouts from Apple Health and Health Connect; the privacy page names only weight, sleep and nutrition. | `src/routes/privacy/+page.svelte`                              |

## Architecture sketch

- **Static data:** exercises, tendon protocols, stretches, thresholds and studies as JSON, generated for web, Kotlin and iOS like `analytics-parity/constants.json`. Works without an account.
- **User data:** three new tables: own exercises, plans, sessions. A session is one document with nested sets, written by upsert with a client id; the later save wins as a whole.
- **Plan days:** weekdays reuse the rules in `src/lib/utils/supplement-schedule.ts`; rotation (A, B, C) is new. Reminder times live on the plan, not in the reminder kind enum.
- **Rules:** one implementation per platform, pinned by shared fixtures in `tests/fixtures/shared/`.
- **Local-only mode:** include the three tables in both `LocalDataMigrator`s from the start. Recorded fasts are not migrated today, so sleep is the template, not fasting.
- **Double counting:** an imported workout that overlaps a logged session is linked to it and counts once.
- **Contract:** additive only, see `docs/api-stability.md`.

## Risks

- **Size.** Fasting took 8 pull requests for one table.
- **Chat tool budget.** 61,955 of 62,000 tokens are used, so new chat tools need a higher limit or trimmed descriptions. MCP has no such limit.
- **Rest timer on Android.** The app has no foreground service on purpose; a running timer changes that.
- **Medical device.** Fitness and conditioning are outside, personalised rehab exercises for a condition are inside (MDCG 2019-11 rev. 1). Store texts count too. A Swissmedic leaflet of April 2026 is reported but was not readable; read it before step 5.
- **Picture licence.** Open Exercise Art is CC BY-SA 4.0. Whether that fits the app stores is not settled.
- **Eating disorders.** Every calorie view of a workout stays optional, and training days carry no streak.
