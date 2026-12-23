# Goals that change over time

The user picks a goal, and can change it whenever they like. Targets, plan checks and hints follow the goal that was active in each week. Numbers marked "own choice" are ours, everything else names its studies.

## Goal periods

A period has one main goal, optional extras, a start and an optional end.

- **Main goal (one):** build muscle, get stronger, get fitter (endurance), stay healthy with little time, keep muscle while losing fat, move better, or keep what I have (holiday, illness, busy months).
- **Extras (any):** Achilles tendon, knee tendons, more range for chosen muscles. Tendons are an extra and not a main goal, because the heavy sets of a normal plan do that work.
- **Start:** always a Monday, this week or a later one. So no week has two goals.
- **End:** optional. When it is reached the app asks once: continue, change or keep level. Without an answer the goal simply goes on.
- **History:** older weeks keep their own goal and are never judged again. Charts carry a thin line with the goal periods.
- **Own numbers:** every target can be changed per muscle. A new period starts from the goal's defaults and offers the user's changed numbers once.

## What each goal sets

|                                     | Build muscle                              | Get stronger              | Get fitter                        | Healthy, little time      | Keep muscle, lose fat                              | Move better                                          | Keep level                              |
| ----------------------------------- | ----------------------------------------- | ------------------------- | --------------------------------- | ------------------------- | -------------------------------------------------- | ---------------------------------------------------- | --------------------------------------- |
| Weekly sets per muscle              | 10 (beginner 6)                           | 4                         | 4 (own choice)                    | 4                         | 6 (own choice)                                     | 2 (own choice)                                       | 2 (own choice)                          |
| Main lifts, heavy sets a week       |                                           | 4 to 9, on 2 days or more |                                   |                           |                                                    |                                                      |                                         |
| Cardio minutes a week (`cardio.md`) | 90 (own choice)                           | 90 (own choice)           | 150, 2 hard sessions              | 150                       | 150 (own choice)                                   | 150 (own choice)                                     | 2 times 20 min                          |
| Strength workouts a week            | 3                                         | 3                         | 2                                 | 2                         | 3                                                  | 2                                                    | 1; from 60 years 2                      |
| Reps                                | 6 to 15                                   | 1 to 6, others 6 to 12    | 6 to 15                           | 8 to 15                   | 6 to 15                                            | 6 to 15                                              | as before, same weight                  |
| Reps left                           | 0 to 3                                    | 1 to 4                    | 1 to 3                            | 2 to 3                    | 0 to 3                                             | 1 to 3                                               | 1 to 3                                  |
| Rest                                | 90 s, big lifts 120 s                     | 180 s                     | 90 s                              | 60 to 120 s               | 90 s, big lifts 120 s                              | 90 s                                                 | 90 s                                    |
| Stretching                          | off                                       | off                       | off                               | off                       | off                                                | 5 to 10 min a week per chosen muscle, on 2 to 3 days | keeps 2 days if a range goal ran before |
| Protein, g per kg and day           | about 1.6                                 | about 1.6                 | 1.2 to 1.6 (own choice)           | 1.2 to 1.6                | 1.6 to 2.4                                         | unchanged                                            | unchanged                               |
| Energy                              | +5 to 15% offered                         | about even                | unchanged                         | unchanged                 | at most 0.7% of body weight a week for lean people | unchanged                                            | unchanged                               |
| Studies                             | pelland2026, currier2026-acsm, morton2018 | pelland2026, remmert2026  | who2020, molmen2025, mattioni2026 | currier2026-acsm, who2020 | longland2016, roth2023, naityahia2026, garthe2011  | konrad2025-detraining and research/stretching.md     | spiering2021, bickel2011                |

The food goals are offered once when a period starts and are never changed silently.

## Little trained muscles

Below target means: the sets of the last 4 weeks are fewer than the sum of the 4 weekly targets. After a goal change the sum holds old and new targets, so the picture moves over 4 weeks and does not jump. The hint appears only after 28 days of logs and 4 workouts. Text: "Calves: 9 of 40 planned sets in 4 weeks." No red, no warning, no word about injury.

The same calm wording holds for cardio: "95 of 150 min". A week below target gets no hint at all.

## What a change does

1. **Targets** change from the Monday the period starts.
2. **Plan:** the app shows what no longer fits ("Rest is short for strength", "No set of 6 reps or fewer for the squat") and offers a fitting template. The old plan stays saved.
3. **Weights:** the first suggestion comes from the user's own estimated maximum, at the low end of its range. Without one, the user starts light and the app follows.
4. **Muscles outside the focus** drop to the keep target instead of zero. One session a week with one set per exercise at the same weight held strength and size for months in younger adults [spiering2021, bickel2011]; from 60 years it takes about two sessions with 2 to 3 sets.
5. **Range** goes back slowly within 2 to 6 weeks without stretching [konrad2025-detraining], so a finished range goal leaves an optional two-day reminder.
6. **Performance checks** compare sessions inside one goal period only, because a new rep range alone moves the estimate.

## Is switching good?

It costs little and nobody can say which order is best. In one trial with 26 trained men, three heavy weeks before five muscle-building weeks gave slightly more of both [carvalho2021]. Planned phases add little strength and no size on average [moesgaard2022], and the 2026 position stand sees no consistent benefit [currier2026-acsm]. The app therefore offers no "correct" order and no annual plan.

## Rating how hard a set was

The usual name is RPE, rating of perceived exertion, from 1 to 10. In strength training it is tied to the reps left: RPE 8 means 2 reps left. The app stores one value, reps left from 0 to 5 (5 means 5 or more), and shows it as "reps left" or as RPE.

- The question comes after the last set of an exercise by default. Settings: after every set, after the last set, never. Every set can be rated at any time.
- The scale follows bar speed well in trained people (r = -0.88) and beginners (r = -0.77) [zourdos2016, ormsbee2019].
- It is most accurate close to failure. During long sets, trained men were about 2 reps off at "1 left" and 5 reps off at "5 left" [zourdos2021]. So 4 and 5 count only as "easy", and sets above 12 reps are marked as rough.
- It feeds four things: the recovery window (easy, 1 to 2, 0 left), the weight suggestion, the estimated maximum (only 0 to 3 left and up to 10 reps), and a chart of effort per exercise.
- Rating every set does not promise faster progress: choosing weights by effort was not clearly better than fixed steps [hickmott2022, huang2025-autoreg].

## Shared rules to pin with fixtures

`activeGoal(periods, week)`, `weeklyTargets(goal, profile, overrides)`, `belowTarget(sets by week, targets by week)`, `effortFromInput(value, scale)`, `goalChangeChecks(plan, goal)`. Cardio targets: `cardioTarget(goal, history)` in `cardio.md`.
