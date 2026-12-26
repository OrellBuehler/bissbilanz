# Cardio

Cardio is an equal part of the module: logged, imported, planned, with a weekly target and its own progress. It never replaces strength training and strength training never replaces cardio [who2020, lee2024-cardiorace]. "Own choice" marks numbers that no study gives. Evidence: `research/cardio.md`.

## What the user can do

|                     | How                                                                                                                                                                    | Phase                           |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| Log by hand         | Activity, minutes, distance if wanted, and one of three buttons: easy (can chat), moderate (full sentences), hard (a few words). Under ten seconds, also for yesterday | 1                               |
| Import              | Every workout from Apple Health and Health Connect, past ones included, with time, distance, calories and heart rate                                                   | 2                               |
| See the week        | "95 of 150 min" and "2 of 2 strength days", side by side                                                                                                               | 2 without target, 3 with target |
| Plan                | Cardio days in a plan ("Run, 30 min, easy") and intervals ("4 x 4 min hard, 3 min easy")                                                                               | 3                               |
| Record on the watch | Indoor cardio and intervals in our watch app, with a tap at each change. Outdoor runs and rides stay with Apple's app, because it records the route                    | 4                               |
| See progress        | Heart rate at the usual pace, minutes by effort, distance per week                                                                                                     | 6                               |

**Activities:** running, treadmill, walking, hiking, cycling, indoor bike, swimming, rowing, elliptical, stair climber, rope skipping, dancing, skiing, skating, paddling, kitesurfing and other board sports, team sports, racket sports, climbing, other. One list `activities.json` maps each to its Apple Health and Health Connect type, its MET value and whether it has a distance. An unknown imported type is shown with its own name and counts as "other".

## Weekly minutes

- **Figure:** easy and moderate minutes + 2 x hard minutes, Monday to Sunday. The parts stay visible: "95 min: 45 moderate, 25 hard (count double)". The factor 2 comes from the guideline [who2020]; a sensor study found about 4 for mortality [biswas2025], which is a different kind of measurement. One constant on every platform.
- **Counts from one minute on**, and one or two long days did about as well as many short ones [who2020, cai2026, kim2025-weekend]. No daily goal, no streak.
- **Strolling** under 4 km/h does not count (own choice). Lifting minutes do not count. Cardio inside a strength workout does. Circuits with short rests count when the user logs them as circuit training.
- **Target:** set by the goal, from 30 to 600, or switched off. Whoever does under 75 minutes a week starts at the own average plus 30 (own choice), because the first minutes go with the largest difference [garcia2023].

| Goal                          | Cardio minutes a week                                   | Hard sessions           |
| ----------------------------- | ------------------------------------------------------- | ----------------------- |
| Get fitter                    | 150                                                     | 2                       |
| Stay healthy with little time | 150                                                     | none needed             |
| Keep muscle while losing fat  | 150 (own choice)                                        | as liked, lifting first |
| Build muscle, get stronger    | 90 (own choice, open question)                          | at most 2 (own choice)  |
| Move better                   | 150 (own choice)                                        | none needed             |
| Keep what I have              | 2 workouts of 20 min at the usual effort [spiering2021] | as before               |

## Easy, moderate or hard

Three classes, not five zones. The first source that is there decides:

1. **Heart rate**, if it is switched on, covers 80% of the workout and the maximum is known. Hard from 77% of the maximum, moderate from 64% [schumann2025-hr].
2. **The rating.** 7 or more of 10 is hard, below is moderate. The talk test behind the three buttons works well enough [bok2022].
3. **The activity.** Hard from 6 MET, for example running. Unclear ones count as moderate.

- The screen names the source: "from heart rate", "from your rating", "estimated from the type".
- **Maximum heart rate:** typed in, or `208 - 0.7 x age`, worked out once. The year of birth is not stored. The formula misses by 7 beats on average and by up to 18 to 24 for some [martin2025], so the app says "about 25 hard minutes".
- The result is worked out once per workout and stored, so every device and the server show the same.
- No target pulse, no alarm, no resting pulse, no "fat burning zone" [steele2021].

## Getting fitter

New main goal "Get fitter" in `goals.md`. Steady training and intervals both raise fitness by about a tenth [molmen2025]; intervals need about 11 instead of 52 minutes per session for most of the effect, though the first figure is uncertain (9.5 to 40) [mattioni2026].

- **Template A:** 2 interval sessions, for example 4 x 4 min hard with 3 min easy between, and 1 or 2 easy ones.
- **Template B, without intervals:** 3 sessions of 45 to 60 min steady.
- **Beginners** (under 75 minutes a week): 3 weeks easy and moderate first (own choice).
- **Limits in the plan check:** at most 3 hard cardio sessions a week. Next to leg training the order and gaps of programming-21 and recovery-21 apply: lift first, or some hours apart.
- **Building up:** 10 to 20% more minutes a week, at most 30% over the last 4 weeks. The known 10% rule did not prevent injuries [buist2008].
- **No 80/20 target.** No split wins in hobby athletes [rosenblat2025]. The app shows the split without a rating.
- **After a break** of 14 days: 70% of the earlier minutes in the first week, after 30 days half and nothing hard (own choice).

## Progress

| Card                          | Rule                                                                                                                                                                                                                                                           |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Heart rate at your usual pace | Same activity, steady, 20 min or longer, pace within 5% of the usual one. The last 4 workouts against 4 from at least 6 weeks before, named from 5 beats. Lower is "a sign of better endurance" [shushan2023, vesterinen2014]. Power instead of pace on a bike |
| Minutes by effort             | Easy, moderate and hard over 4 weeks, one bar, no rating                                                                                                                                                                                                       |
| Distance and longest workout  | Per activity and week, plain numbers                                                                                                                                                                                                                           |
| VO2max of the watch           | Only a line in the details: "watch estimate, often off by more than a tenth". The Apple Watch was 6 points too low on average [lambe2026-vo2max]. No class, no fitness age                                                                                     |

## What cardio changes elsewhere

- **Recovery:** hard running intervals and sprints set the leg window of recovery-21. Easy cardio changes nothing.
- **Tendons:** running does not count as heavy tendon work.
- **Food:** the watch's calories stay for cardio; without a watch the app estimates them net of rest from type, duration and body weight (energy-02). For workouts over 60 minutes at moderate or hard effort the carbohydrate hint of nutrition-12 applies. No afterburn, no hint for cardio before breakfast [panissa2021, schoenfeld2014-fasted].
- **Cut:** the type of cardio hardly matters for fat loss [steele2021]. The text says "Choose the cardio you like."

## Data and shared rules

- A cardio workout is a row in `training_sessions` with `activity`, `ended_at`, `distanceM`, `workoutEffort` and no items. Intervals and cardio inside a strength workout are items with `mode: 'cardio'`.
- Stored result: `cardio: { easyMin, moderateMin, hardMin, source: 'heart' | 'rating' | 'type' } | null`.
- Preferences: `maxHeartRate` and `maxHeartRateSource: 'entered' | 'estimated'`.
- Fixture `training-cardio.json`: `cardioMinutes(session, maxHeartRate)`, `weekCardio(sessions, week)`, `cardioTarget(goal, history)`, `paceTrend(sessions)`.

## Not planned

Routes and maps, live pace outdoors, race plans, steps, comparison with other people. Steps could come later as a line of their own.
