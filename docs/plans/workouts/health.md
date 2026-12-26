# Apple Health, the watch and heart rate

Checked on 2026-12-23 against Apple's and Google's documentation. "Not verified" means: no official page says it, test it on a device.

## Answers in short

| Question                                                | Answer                                                                                                                                                                                                                                                                                                             |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Own workout type in Apple Fitness?                      | No. The [list of types](https://developer.apple.com/documentation/healthkit/hkworkoutactivitytype) is fixed. Ours are saved as "Traditional Strength Training", with our name as the source.                                                                                                                       |
| Our watch app and Apple's Workout app at the same time? | Not both recording. "Apple Watch runs one workout session at a time." If a second one starts, the first [gets an error and ends](https://developer.apple.com/documentation/healthkit/hkworkoutsession). Wear OS has [the same rule](https://developer.android.com/health-and-fitness/health-services/active-data). |
| Heart rate per exercise?                                | Yes, in both ways below. Apple Health stores heart rate with times but no sets, reps or weights. Bissbilanz stores the sets with times. The time joins them.                                                                                                                                                       |
| Sync in both directions?                                | Yes. Workouts and heart rate are read, workouts from Bissbilanz are written.                                                                                                                                                                                                                                       |

## Two ways to record

|                    | A. Bissbilanz on the watch records                                                                                                                                                              | B. Apple's Workout app records                                              |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Start              | "Start" on the iPhone [wakes our watch app](<https://developer.apple.com/documentation/healthkit/hkhealthstore/startwatchapp(with:completion:)>) with a strength workout, or start on the watch | As today. The sets are logged on the iPhone                                 |
| During the workout | Exercise, set, weight, reps, live heart rate. Done by tap or double tap. A tap on the wrist when the rest ends                                                                                  | Apple's screen on the watch, ours on the phone                              |
| Heart rate per set | At once                                                                                                                                                                                         | Some minutes after the workout, once Health has synced (delay not verified) |
| Rings and Fitness  | Filled by the watch's own measurement                                                                                                                                                           | As today                                                                    |
| Works from         | Phase 4, cardio and intervals as its last part                                                                                                                                                  | Phase 2                                                                     |

- The user picks one at the first start; it can be changed in Settings. In way B our app never starts a session, so it cannot end Apple's.
- If another app starts a workout while ours records, our session ends. What was recorded is saved, logging goes on without heart rate, one line says so.
- Runs, rides and everything with a route stay in Apple's Workout app and are imported. Our watch app records cardio indoors and as a part of a strength workout: bike, rower, treadmill, intervals (`cardio.md`).
- Not planned: sending plans into Apple's Workout app with [WorkoutKit](https://developer.apple.com/documentation/workoutkit). It takes named steps but no weights and no logged reps, and support for strength workouts is not documented.
- Apple's own set logging, "Gym Strength", came with the iOS 27.3 beta and [belongs to the Fitness+ subscription](https://9to5mac.com/2026/11/03/apple-announces-fitness-gym-strength-program-with-personalized-workout-plans/). The Health framework has no type for sets, so nothing can be imported from it except the workout itself.

## Reading from Health

| Data                                       | Use                                                                                                                                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workouts of every type, past ones included | Training history and cardio minutes from day one: type, time, distance, calories, heart rate. As far back as the user allows; Health can [limit access to recent data](https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data) |
| Heart rate inside workouts                 | Per set, per exercise, per workout. Never outside workouts                                                                                                                                                                                                    |
| Time in heart rate zones                   | For cardio and circuits. Zones the user set in Health, from [iOS 27 on](https://developer.apple.com/documentation/updates/healthkit). Shown, not judged. Cardio minutes use our own three classes (`cardio.md`), so they work on every platform               |
| Effort 1 to 10 of a workout                | Shown on the workout                                                                                                                                                                                                                                          |

- An imported workout becomes a row in `training_sessions` with `origin: "imported"` and no exercises. Its id is derived from the Health id, so two devices create the same row.
- An imported strength workout without sets offers "Add exercises". Sets added later have no times, so they get no heart rate.
- A workout logged in Bissbilanz and a workout from Health that overlap by more than half become one. The user can split them again (threshold is our own choice).
- Deleted in Health: an imported row without own data goes too; a logged workout only loses its link.
- Import runs when the app opens and in the existing background refresh. An immediate import after every workout needs one more entitlement and follows later.
- Data that arrives late is read again for 48 hours.

## Writing to Health

- Way A: the watch saves the workout with its own measurements.
- No watch: the iPhone saves type, start and end. No calories, because [Apple forbids inaccurate data](https://developer.apple.com/app-store/review/guidelines/#health-and-health-research) and ours are an estimate.
- Way B: nothing is written, the workout is already there.
- One rating of the whole workout, 1 to 10, is optional at "Finish" and is [stored with the workout](https://developer.apple.com/documentation/updates/healthkit). It is never derived from the sets.
- Every workout we write carries our session id. The importers skip it by that id, not by the app name, because watch and phone may count as different sources (not verified). This filter ships in the same pull request as the write.
- A changed workout is saved again with the same sync id and a higher version, which [replaces the old one](https://developer.apple.com/documentation/healthkit/hkmetadatakeysyncidentifier).
- Android: Health Connect also takes [exercise, reps, weight, set number and effort](https://developer.android.com/reference/androidx/health/connect/client/records/ExerciseSegment), so there the sets are written too.

## Heart rate per set and exercise

The honest wording is "goes with", not "causes": repetitions, rest, weight, standing or sitting, and the order count as much as the exercise [lassing2025-reps, scott2023, lassing2023-load, lassing2025-position]. All limits below are our own choice unless a study is named.

| What is shown             | Rule                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Workout                   | Average and curve with the sets below it. Averages of an Apple Watch are about right in lifting, typical error 2 beats [yun2026]                                                                                                                                                                                                                                                   |
| Peak of a set             | Highest smoothed value from up to 60 s before Done until 30 s after it, or until the next set. "About", rounded to 5. The true pulse is highest at the end of the set or just after, and the watch is least exact there: 5 s after a set the typical error was 9 beats for Apple, 16 for Garmin, 22 for Fitbit, 25 for Samsung, one minute later about 2 for all [lee2026-postset] |
| Enough data               | At least 5 values in that window, 3 of them near the end of the set. Otherwise "no heart rate for this set"                                                                                                                                                                                                                                                                        |
| Exercise                  | From 8 valid sets in 3 workouts within 12 weeks: middle value of the peaks, the range of the middle half, and the pulse before the set. With usual repetitions, rest and place in the workout beside it                                                                                                                                                                            |
| Two exercises             | Different only from 10 beats, else "about the same". No fixed ranking from studies: in one trial biceps curls stood above leg extensions and rows [moreira2017]                                                                                                                                                                                                                    |
| Over months               | Same exercise, weight and repetitions, blocks of 3 workouts: mentioned from 10 beats. After 12 weeks of training the same weight caused 94 instead of 108 beats in older men [mccartney1993]                                                                                                                                                                                       |
| One workout against usual | Mentioned from 15 beats, without a reason unless the log shows one                                                                                                                                                                                                                                                                                                                 |

- One line stands above every comparison: "Higher is not better. Repetitions, rest and order count too." We found no study that links the pulse in sets with growth or strength.
- Sources are never mixed. Order of preference: chest strap, Apple Watch, other watch. Other wrist watches show averages and the value after one minute, no peaks.
- Heart rate in lifting gives no calories, no VO2max, no zones and no cardio minutes. The same pulse means far less oxygen use than in running [collins1991, brewer2021]. Circuits with short rests are the exception for zones.
- Rests stay timed. The pulse may be shown during a rest, as a plain number.
- Heart rate never enters weight suggestions, recovery or records.

**Stored fields** (in the schema from phase 1, filled from phase 2):

```ts
// session
origin: 'logged' | 'imported'
activity: string                       // "strength", "running", ... open string
recordedBy: 'watch' | 'health' | null
distanceM: number | null
workoutEffort: number | null           // 1..10, whole workout
heart: { avg: number; peak: number; zoneSeconds: number[] | null
         curve: number[] | null; curveStepSec: 15
         source: 'strap' | 'apple_watch' | 'watch' | 'unknown' } | null
// set
startedAt: Instant | null
heart: { before: number | null; peak: number | null; after60: number | null
         samples: number } | null
```

- A curve with four values a minute is about 1 KB for an hour. The exact beats stay in Health.
- Heart rate is off until switched on, separate from the workout import. Switching it off offers to delete the stored values.
- **Local mode on the iPhone** mirrors its data to iCloud. Apple's rule 5.1.3 says apps "may not store personal health information in iCloud". So heart rate and imported workouts stay in a file on the phone there and are read again from Health on a new phone.

## The watch app

| Screen | Content                                                                                                    |
| ------ | ---------------------------------------------------------------------------------------------------------- |
| Set    | Exercise, "Set 3 of 4", weight and reps (crown changes the marked one), heart rate, Done                   |
| Rest   | Countdown, heart rate as a small number, next set. A tap on the wrist at the end, also with the wrist down |
| List   | Exercises of the workout, swipe between them                                                               |
| End    | Duration, sets, calories, average heart rate, Finish or Discard                                            |

- [Double tap](<https://developer.apple.com/documentation/swiftui/view/handgestureshortcut(_:isenabled:)>) with thumb and finger means Done (watchOS 11, watches that support it).
- **One owner.** While the watch records, it holds the workout. The phone shows a [mirrored copy](<https://developer.apple.com/documentation/healthkit/hkworkoutsession/startmirroringtocompaniondevice(completion:)>) and sends its taps as events with an id; both sides use the same function from `logging.md`. A tap is drawn at once and corrected by the watch's answer.
- **Phone in the locker:** the watch works alone, the workout goes over when the phone is back. The watch needs the plan and the last weights beforehand; they travel with the state the phone already sends.
- **Watch gone or empty:** after 30 seconds without news the phone offers "Continue on iPhone". Sets the watch closed in the meantime are added by their id.
- **Crash:** the system restarts the app and [hands the session back](https://developer.apple.com/documentation/healthkit/running-workout-sessions). The draft is a file on the watch, saved with every tap.
- The state function moves from `PhoneShared/` to `Shared/`, because the watch does not compile the first.
- The Live Activity stays on the iPhone. While the watch records, its buttons send events like the phone screen, and only the watch signals the end of a rest.

**What the owner has to do once:** the watch app needs the HealthKit right, so its signing profile must be renewed with `scripts/ios/refresh-provisioning-profiles.mjs` before the first release with it. The watch app also needs its own permission texts and the background modes for workouts and audio.

## Calories

The watch's calories for lifting are often about twice the measured value (`yun2026`), so for strength workouts our own estimate counts in the day's budget, as decided. The watch value is shown beside it. Runs, rides and other cardio keep the watch value; without a watch the app estimates them from type, duration and body weight. A workout never counts twice, whichever app recorded it.

## Risks and tests on real devices

| Risk                                                                                                                                                                                            | What we do                                                                                                                           |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Reports of watchOS 27 storing very few heart rate values in workouts ([developer forum](https://developer.apple.com/forums/thread/849181), content not readable for us, no confirmed fix found) | First step of phase 2: read one of the owner's strength workouts and count the values. The number of values is stored with every set |
| The wrist reads late and too low right after a set                                                                                                                                              | Rounded values, minimum numbers, a chest strap works through Apple Health                                                            |
| Phone and watch disagree about the workout                                                                                                                                                      | One owner, events with ids, one shared test file                                                                                     |
| Battery with an hour of session                                                                                                                                                                 | Measure on the owner's watch                                                                                                         |
| Two workouts for one session, from two apps                                                                                                                                                     | Matching by time, one line to merge or split                                                                                         |

Must be tested on a real pair: start from the phone, locker case, crash, another app starting a workout, rest tap with the wrist down, heart rate delay in way B, how Fitness shows the workout.

## Wear OS

The Wear app follows later with the same screens through `ExerciseClient`. Way B works on Android from phase 2, through Health Connect.
