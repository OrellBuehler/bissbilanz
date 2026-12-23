# Workout module: plan

Status: 2026-12-23. The research is done and 44 of 45 questions are answered. No code yet. Building starts once the owner approves this plan.

Goal: custom workout plans, targeted muscles, stretching, recovery times, little trained muscles, tendon training, and insights that connect training with the food log. Every rule names its studies.

## Contents

| File                                                     | What it holds                                                                |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [decisions.md](decisions.md)                             | What the owner chose, and the questions still open                           |
| [implementation.md](implementation.md)                   | Data model, sync, shared rules, ten phases with 41 pull requests             |
| [goals.md](goals.md)                                     | Goals that change over time, targets per goal, rating effort                 |
| [logging.md](logging.md)                                 | Logging one set at a time, Live Activity, Live Update, rest timer            |
| [regulatory.md](regulatory.md)                           | What keeps the app out of medical device law, wording, checks                |
| [research/](research)                                    | Seven write-ups on the evidence, and one on sources, licences and other apps |
| [data/evidence.json](data/evidence.json)                 | 379 papers and 174 findings with certainty, quote, app rule                  |
| [data/muscles-map.json](data/muscles-map.json)           | 87 exercises to 24 muscle groups                                             |
| [data/recovery-model.json](data/recovery-model.json)     | Recovery windows, version 1                                                  |
| [data/tendon-protocols.json](data/tendon-protocols.json) | 13 conditioning protocols                                                    |
| [data/stretches.json](data/stretches.json)               | 39 stretching drills                                                         |

If two files disagree, this order wins: regulatory, decisions, goals and logging, implementation, research.

## Phases

Every phase ships on web, iOS and Android together, with the server first. Each is useful on its own, and the work can stop after any of them.

| Phase                 | What the user gets                                                                                                        | Pull requests |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------- |
| 0 Repairs             | Workout credit 50% for new users, 28-day maintenance with a range, protein by day, caffeine by dose, honest privacy text  | 6             |
| 1 Log a workout       | Training tab, about 200 exercises in English and German, own exercises, one set at a time, rest timer in the app, history | 8             |
| 2 Goals and plans     | Goal periods, weekly goal, plan editor with live checks, templates, "next up" on Today                                    | 4             |
| 3 In the gym          | Live Activity, Live Update, weight suggestions, light week                                                                | 3             |
| 4 Understand          | Body map, own targets, little trained muscles, recovery window, studies under each hint                                   | 4             |
| 5 Calories once       | Own estimate for lifting, watch workouts matched, workouts written to Apple Health and Health Connect                     | 3             |
| 6 Tendons and range   | Tendon status, stretching goals and routines, two range checks, pain note                                                 | 4             |
| 7 Assistant           | Read, log and plan by chat and MCP                                                                                        | 2             |
| 8 Food meets training | Strength while losing weight, why the scale jumped, low-food note, personal comparisons                                   | 4             |
| 9 Extra blocks        | Optional blocks by sport and age                                                                                          | 3             |

The watches follow with a plan of their own.

## Rules that hold across the module

- **Counting sets:** target muscle 1, helper 0.5, others are named and count 0. Overrides from `muscles-map.json` win, for example squats count 0 for the hamstrings.
- **Targets:** the user's own target per muscle, filled in by the active goal. "Little trained" compares the last 4 weeks with the sum of their targets, after 28 days of logs and 4 workouts.
- **Bands as background:** under 4 weekly sets growth is hard to measure, 10 to 20 is the range for muscle, over 30 is hardly studied. Same for every muscle.
- **One noise rule for strength:** the mean of the last 3 sessions against the 3 before, inside one goal period, real from 7%. A lighter week is offered only when that drop shows in 2 or more main lifts. In a simulation with unchanged strength, "5% below the best" fired in 23% of cases after 6 sessions and 50% after 12; this rule fires in 0.2%, and catches a true 10% drop in all four lifts in 98%.
- **Estimated maximum:** only from sets of 10 reps or fewer, always as a range.
- **Effort:** reps left from 0 to 5, shown as reps left or as RPE.
- **Recovery:** a window in hours and a word, never a percentage, never a lock. It changes only the order of suggestions.
- **Tendons:** status for the patellar and Achilles tendon only. "Regular" means heavy sets in 3 of the last 4 weeks.
- **Stretching:** minutes never count as sets or tendon work and never shorten recovery.
- **Exercise calories:** net of rest, `(MET - 1) x kg x hours`, from our own estimate for lifting. No afterburn bonus.
- **Pain:** a note that is stored and shown. No rule, chart, assistant tool or health app reads it.
- **Never:** injury risk scores, posture claims, strength ratios with a target, days called missed, rehab programmes, questions about complaints.

## What today's app gets wrong

| Finding                                                                                                                    | Where                                                          | Fixed in                                 |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------------- |
| Workout calories count at 100% by default once the adjustment is on. Studies range from about 30% to all of it.            | `activity_credit_percent` in `src/lib/server/schema.ts`        | 0.2                                      |
| The credit raises protein and fibre goals too.                                                                             | `src/lib/utils/activity-goals.ts`                              | open question                            |
| High confidence needs 21 weigh-in days, but the window is 14 days, so it can never show.                                   | `src/lib/analytics/tdee.ts`                                    | 0.3                                      |
| One kilogram is 7,700 kcal in the TDEE insight and 5,930 kcal in the maintenance calculator with its default muscle share. | `src/lib/analytics/tdee.ts`, `src/lib/utils/maintenance.ts`    | 8.1, covered by the range until then     |
| The Protein Distribution score rests on short-term measurements in few people.                                             | `PROTEIN_PER_MEAL_G_PER_KG`, `PROTEIN_TARGET_FEEDINGS_PER_DAY` | 0.4                                      |
| The caffeine cut-off is 14:00 for everyone.                                                                                | `DEFAULT_CAFFEINE_CUTOFF_HOUR`                                 | 0.4                                      |
| The apps read workouts from Apple Health and Health Connect; the privacy page names only weight, sleep and nutrition.      | `src/routes/privacy/+page.svelte`                              | 0.1                                      |
| The Android store text lacks the sentence that the app is not a medical device.                                            | `store/metadata`                                               | 0.1                                      |
| A goal taken from maintenance calories already contains usual training, so the credit counts part of it twice.             | `src/lib/utils/activity-goals.ts`                              | reduced by 0.2, explained at the setting |

## How far to trust the evidence

- Every paper was matched to its Europe PMC record and every quote compared word for word with the abstract or full text. PubMed lists none as retracted (one paper has no PubMed entry).
- 22 decisive findings got a second, adversarial check. Eight were worded too strongly and are corrected.
- Certainty: 7 findings high, 98 moderate, 46 low, 23 contested.
- Many papers were read as abstracts only. The set bands come from the preprint of pelland2026.
- Most samples are young men. Women and older people are under-represented, above all in tendon, watch and protein timing research.
- The recovery model, the "keep" targets and several thresholds are our own choice and marked as such.

## Main risks

- **Size:** 41 pull requests on three platforms. Phases 1 to 3 already replace a gym log.
- **Lost sets:** an old server answers a new route with 404, and all three clients would drop the upload. Training therefore starts only when the server knows it.
- **Rest sound on Android:** a phone lying still can sleep after about a minute. Must be measured on real phones.
- **Medical device:** the review is careful reading, not legal advice. Someone confirms it before phase 6.
- **Picture licence:** whether CC BY-SA drawings fit the app stores is not settled. They sit in their own folder and can be swapped.
