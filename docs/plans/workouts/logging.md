# Logging a workout, one set at a time

Checked on 2026-12-23 against current platform documentation. "Not verified" means: no official page says it, test it on a device.

## The design in short

- One rule everywhere: **Done logs the set that is shown.** During a rest the next set is already shown.
- The running workout is one JSON document on the device, like the running fast. Every tap goes through one pure function, is saved, and only then drawn.
- Times are stored as instants (`restEndsAt`), never as counters. A killed app loses nothing.
- iOS: Live Activity with buttons, plus a local notification for the sound at the end of a rest.
- Android: ongoing Live Update with a system countdown, plus an exact alarm. No foreground service.
- Web: screen stays on, sound only while the page is visible.
- Built with phase 1: the local notification on iOS and the alarm with its notification on Android. The Live Activity and the Live Update follow in phase 5 and take over from them.

## The one-set screen

Ledger blocks from `src/lib/components/ledger/` and their app twins. Phone first, top to bottom:

| Zone      | Content                                                                                      | Block                              |
| --------- | -------------------------------------------------------------------------------------------- | ---------------------------------- |
| Header    | "Close" (the workout keeps running), plan day, elapsed time, menu                            | `ScreenHeader`, `HeaderTextAction` |
| Exercise  | "Exercise 2 of 6", name, small body map with the target muscles; tap opens drawing and notes | eyebrow and title                  |
| Set       | "Set 3 of 4" or "Warm-up 1 of 2", one thin tick per set                                      | `LedgerBar` style                  |
| Figures   | Weight and reps (or seconds), each with minus and plus, tap to type                          | `Stepper`, `type-figure`           |
| Last time | "Last time 80 kg x 8, 8, 7", below it the suggestion if there is one                         | `LedgerRow`                        |
| Reps left | 0 to 5+, always reachable, opens by itself when the question is due                          | `SegmentedRange` style             |
| Rest      | Countdown, -15 s, +30 s, "Skip rest"; the screen stays usable                                | thin strip                         |
| Done      | One solid button, always at the bottom                                                       | `BottomActionBar placement="page"` |
| Below     | Sets of this exercise (tap to edit), then "Next: Row, 4 sets"                                | `LedgerRow`, `ExpandedRow`         |

| Situation               | What happens                                                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Done                    | Set saved with its time, rest starts, next set appears prefilled, haptic tick                                                      |
| Last set of an exercise | The same, and "Reps left" opens. No default value, never blocks. Unanswered ones are listed in the summary                         |
| Last set of the workout | No rest. Summary with "Finish" and "Add exercise"                                                                                  |
| Skip                    | Set or whole exercise marked skipped, counts nowhere, no rest                                                                      |
| Order                   | Drag in the exercise list, or tap an exercise to do it now                                                                         |
| Add a set               | Copies the last set of the exercise                                                                                                |
| Edit an earlier set     | Row opens in place. Running rest and current set do not move                                                                       |
| Undo                    | Row menu "Not done". Ends the rest that set started                                                                                |
| Superset                | A1, B1, A2, B2. No rest inside a round, the longer rest after it                                                                   |
| Warm-up                 | Own label, not counted, no effort question, rest at most 60 s (own choice)                                                         |
| Timed hold              | "Start" replaces Done. Counts down, completes itself at zero, "Stop" keeps the seconds reached                                     |
| Bodyweight              | Reps only. Extra weight or assistance is an optional signed kg field                                                               |
| Cardio inside a workout | One line with minutes and, if wanted, distance; "Start" counts up. Intervals are timed sets with a rest between them (`cardio.md`) |
| One-sided               | One set covers both sides, reps are "per side". Holds run left, then right, each with its own start                                |
| No weight known         | Weight empty; Done opens the number field. On the lock screen: "Open app"                                                          |

Weight steps: 2.5 kg barbell, 2 kg dumbbell (own choice), changeable per exercise. No plate calculator.

## Shared logic

`tests/fixtures/shared/workout-session.json`, implemented in `src/lib/training/workout-session.ts`, `mobile/shared/.../training/WorkoutSession.kt` and `mobile/iosApp/Shared/WorkoutSession.swift`. The Swift port is needed: the widget extension and the watch app do not link the Kotlin framework (`project.yml`).

**State:** `id`, `rev` (+1 per accepted event), `startedAt`, `endedAt`, `pickedItemId`, `rest {setId, startedAt, endsAt}`, `hold {setId, side, startedAt, endsAt}`, `effortAskedFor`, `items[] {id, exerciseId, group, mode, perSide, restSec, sets[]}`, `sets[] {id, kind, target, actual, effort, status, startedAt, doneAt}`. `startedAt` is only known for timed holds, else empty.

**Phase is derived, never stored:**

| Phase      | When                                     |
| ---------- | ---------------------------------------- |
| `holding`  | `hold.endsAt` is ahead                   |
| `resting`  | `rest.endsAt` is ahead and a set is open |
| `ready`    | a set is open, nothing runs              |
| `complete` | no open set                              |
| `ended`    | `endedAt` is set                         |

**Transitions.** `settle(now)` runs before each one: a hold past its end completes the set at that instant and starts its rest from there; a rest past its end is cleared.

| Event                                 | Guard                                                                                                                        | Effect                                                                                                             |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `done(setId, at)`                     | set is open, else ignored. From a lock screen button also at least 2 s after the last Done (own choice), against double taps | `actual` from the shown values, status done, rest, next set                                                        |
| `adjust(setId, field, delta)`         | open                                                                                                                         | changes the shown value, never below 0 (except extra weight on bodyweight exercises, where minus means assistance) |
| `edit(setId, patch)`                  | any set                                                                                                                      | changes values only                                                                                                |
| `skip(setId or itemId)`               | open                                                                                                                         | status skipped, no rest started                                                                                    |
| `undo(setId)`                         | done or skipped                                                                                                              | open again, its own rest cleared                                                                                   |
| `addSet`, `removeSet`, `move`, `swap` | not ended                                                                                                                    | changes the list; done sets stay. After a swap the old exercise keeps its done sets                                |
| `pick(itemId)`                        | has open sets                                                                                                                | next set comes from there                                                                                          |
| `extendRest(sec)`                     | resting, else ignored                                                                                                        | moves `endsAt`, never before now                                                                                   |
| `skipRest`                            | resting                                                                                                                      | clears rest                                                                                                        |
| `startHold`, `stopHold`               | open timed set                                                                                                               | starts; or completes with the seconds reached                                                                      |
| `effort(setId, 0..5 or null)`         | any set                                                                                                                      | stores it, closes the question                                                                                     |
| `finish(at)`, `discard`               | not ended                                                                                                                    | closes rest and hold, sets `endedAt`; or deletes the draft                                                         |

- **Next set:** the picked exercise; else inside a superset its warm-ups first, then the exercise with the fewest closed work sets, first in order; else the same exercise; else the next one with open sets; else the first earlier one.
- **Rest length:** 0 inside a superset round and between the two sides of a hold (the set closes after the second), the longest `restSec` of the group after a round, nothing after the last set.
- **Prefill weight:** accepted suggestion, fixed plan weight, same set number last time, last set of that kind last time, empty.
- **Prefill reps:** last time's reps if the weight is the same, held inside the plan's range; else the bottom of the range.
- **Carry:** if you change the weight, later open sets that still had the old prefill follow. Reps do not follow.
- **Forgotten workout:** suggested end = time of the last closed set, else the start.

| Fixture group | Cases                                                                                                                                  |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Done          | normal set; same `setId` twice counts once; during rest replaces the rest; last set starts no rest; unknown weight refused             |
| Next set      | plain order; picked exercise then back; skipped exercise; superset with 3 and 4 sets (A1 B1 A2 B2 A3 B3 B4); warm-ups first; none left |
| Rest          | inside and after a round; warm-up cap; +30 s; +30 s after zero is ignored; skip; clock set back; end exactly now                       |
| Hold          | ends while the app was dead, rest counted from the hold's end; stopped early; left then right                                          |
| Prefill       | same set; fewer sets last time; new weight resets reps; suggestion beats plan; first time ever                                         |
| Edit          | earlier set leaves rest alone; undo clears its rest; weight carries, typed later sets stay                                             |
| Effort        | after last, every, off; half steps; answer after finish; warm-up never asked                                                           |
| Finish        | open sets stay open and count nowhere; suggested end; discard                                                                          |

## Draft safety

| Platform | Running workout                                                                                                                                                                                        | Finished workout                                                                |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------- |
| iOS      | Atomic JSON file in the App Group. Not `UserDefaults`, which "writes the value to disk asynchronously" ([Apple](https://developer.apple.com/documentation/foundation/userdefaults)), and not SwiftData | SwiftData row plus `PendingSyncOperation`, as in `FastingWriter.markFastingDay` |
| Android  | `AtomicFile` in app storage. Not `SharedPreferences.apply()` as `FastingSessionStore` does                                                                                                             | SQLDelight row plus `SyncQueue`, through a worker as in `EndFastWorker`         |
| Web      | `localStorage`, key holds the user id, as in `src/lib/stores/fasting-timer.svelte.ts`                                                                                                                  | Dexie table plus `syncQueue` in one transaction, then the draft is deleted      |

- iOS files are readable while the phone is locked, once it was unlocked after a restart ([Apple](https://developer.apple.com/documentation/uikit/encrypting-your-app-s-files)). That is the default protection level, keep it.
- An unreadable draft is renamed, never deleted. Sign-out and "start fresh" delete it (`LocalDataWiper`, `AuthManager.onSignOut`; the web's `clearAllData` clears Dexie only).
- **One per device.** "Start" with a draft present offers "Continue" or "Finish that one".
- **Upload:** at finish, and when the app leaves the screen, at most every 5 minutes, with `endedAt` null. Every total, insight, calorie and health export ignores rows without `endedAt`.
- **Queue rule that differs from today:** a newer copy replaces the queued one with a _new_ idempotency key and edit time. The queues keep the key when they rewrite a row (`SyncQueue.kt`, `SyncManager.swift`). With a changed document the server would replay the old answer and drop the newer sets (`src/lib/server/sync/idempotency.ts`). A row already in flight stays; the new copy queues behind it.
- **Apple Watch:** while it records, it owns the workout and the phone sends its taps to it (`health.md`). The rule below is for all other devices.
- **Second device:** "Workout running on another device, 6 sets, 18:42", read only. After 2 hours without news it opens like any past workout. No takeover, because the later save wins as a whole and two editors would lose sets.

## iOS Live Activity

New files, next to the fasting ones: `PhoneShared/Models/WorkoutActivityAttributes.swift`, `PhoneShared/Intents/WorkoutIntents.swift`, `PhoneShared/WidgetViews/WorkoutActivityViews.swift`, `BissbilanzWidgets/WorkoutLiveActivity.swift` (add to `BissbilanzWidgetBundle`), `Bissbilanz/Services/WorkoutSessionManager.swift`.

| Place                   | Content                                                                                                             |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Lock Screen, max 160 pt | Exercise, "Set 3 of 4", rest countdown; big "80 kg x 8" with minus and plus for reps; Done, and +30 s while resting |
| Expanded                | Leading: exercise and set. Trailing: countdown. Bottom: figure and the same buttons                                 |
| Compact                 | Dumbbell; countdown while resting, else "3/4"                                                                       |
| Minimal, narrow         | Countdown ring while resting, else the dumbbell                                                                     |
| Apple Watch, CarPlay    | Small layout with text only                                                                                         |

**Where a tap is written.** `CompleteSetIntent(sessionId, setId)` is a `LiveActivityIntent`, so it runs in the app's process, as `EndFastIntent` does. App screen and buttons share that process. One main-actor store takes both, so there is no conflict to merge: load, `settle`, apply, save, update the activity, re-arm the notification. A tap on an old button carries the old `setId` and is ignored, but still redraws the activity.

**Rest end.** The app is asleep, so it cannot update the activity. Three things cover it:

1. The countdown is `Text(timerInterval:)`, drawn by the system.
2. A local notification with one fixed id plays the sound. Permission is asked at the first rest. It is replaced or removed on Done, +30 s, skip and finish. `SupplementReminderScheduler` uses 56 of 64 slots, so there is room.
3. `staleDate` is set to the rest end to switch to a "Go" look. That is a bonus only: a developer reports the stale view was never drawn. The resting layout must therefore already show the next set and Done at 0:00.

`SupplementNotificationDelegate.willPresent` refills reminders and shows a banner for everything. Rest notifications need their own branch: sound only.

**Start and end.** Started with the workout, ended at once on finish or discard. Missing after 8 hours or a reboot: requested again when the app opens, unless the last tap is over 2 hours old.

**With a running fast.** Both stay on the Lock Screen. With equal scores the activity started first keeps the Dynamic Island, so the workout gets `relevanceScore` 100 and the fast stays at 0.

| Fact                                                                                                                                  | Source                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 8 hours active, then up to 4 more on the Lock Screen; 4 KB for all data; truncated above 160 pt                                       | [Displaying live data](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)                                                                                                             |
| "On a locked device, buttons and toggles are inactive" until the person unlocks. Face ID usually does that at a glance (not verified) | [Adding interactivity](https://developer.apple.com/documentation/widgetkit/adding-interactivity-to-widgets-and-live-activities)                                                                                                     |
| `LiveActivityIntent` runs in the app's process and launches it without opening it                                                     | same page, [LiveActivityIntent](https://developer.apple.com/documentation/appintents/liveactivityintent)                                                                                                                            |
| Apple prefers one button, and no notification that repeats the activity. Ours adds the sound, which the sleeping app cannot play      | [Design guidelines](https://developer.apple.com/design/human-interface-guidelines/live-activities)                                                                                                                                  |
| Same relevance: first started wins                                                                                                    | [relevanceScore](https://developer.apple.com/documentation/activitykit/activitycontent/relevancescore)                                                                                                                              |
| At `staleDate` the state becomes stale; one developer saw no redraw (2024, no Apple answer)                                           | [staleDate](https://developer.apple.com/documentation/activitykit/activitycontent/staledate), [forum](https://developer.apple.com/forums/thread/759250)                                                                             |
| Interval notifications are meant "to implement timers"; delivered while the app is not running                                        | [Trigger](https://developer.apple.com/documentation/usernotifications/untimeintervalnotificationtrigger), [Scheduling](https://developer.apple.com/documentation/usernotifications/scheduling-a-notification-locally-from-your-app) |
| Time Sensitive breaks through Focus                                                                                                   | [timeSensitive](https://developer.apple.com/documentation/usernotifications/unnotificationinterruptionlevel/timesensitive)                                                                                                          |
| Phone locked and watch worn: the notification goes to the watch                                                                       | [Forwarding](https://developer.apple.com/documentation/watchos-apps/taking-advantage-of-notification-forwarding)                                                                                                                    |
| The activity appears in the Smart Stack; buttons work there but not in CarPlay                                                        | Design guidelines, above                                                                                                                                                                                                            |
| AlarmKit (iOS 26) overrides Focus and silent mode, with its own permission. Too loud for every rest                                   | [AlarmKit](https://developer.apple.com/documentation/alarmkit/scheduling-an-alarm-with-alarmkit)                                                                                                                                    |

Not verified: tap speed when the app was killed, taps after a force quit, exact timing of the notification, whether a workout session on iPhone (iOS 26) keeps the app awake.

## Android

New package `training/` beside `fasting/`: `WorkoutNotifier` (id 4202), `WorkoutActionReceiver`, `WorkoutDraftStore`. Reuse `FastingLiveUpdate.requestsPromotion()`, the dismissal rule, `ReminderAlarms.set`, `ExactAlarmPrompt` and `BootAndTimeChangeReceiver`. `mobile/CLAUDE.md` calls the fast the only Live Update; that line must change. Google names "starting a workout" as a fitting use.

| Part                 | Detail                                                                                                                                                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Ongoing notification | Quiet channel, `setWhen(restEndsAt)`, `setUsesChronometer`, `setChronometerCountDown`. No re-posting to count. After zero the chip timer goes away and the text counts below zero until the alarm posts "Set 3: go" |
| Buttons (3 at most)  | Resting: Done, +30 s, Skip rest. Ready: -1, +1, Done                                                                                                                                                                |
| Rest end             | Alarm, then a second notification on a loud channel, removed on the next tap or after 60 s                                                                                                                          |
| Tap                  | Receiver and screen share one `WorkoutManager` with a lock. The event is saved before the receiver returns. Works with a dead process                                                                               |
| Button identity      | Put `setId` in the intent's data URI. As an extra, `FLAG_UPDATE_CURRENT` would change the button already on screen                                                                                                  |

**What Doze does to a 90 to 180 second timer.** Android's own source shows how soon deep Doze can start with the screen off and the phone lying still (sum of its waiting steps). Makers can change them.

| Android                                                                                                                                         | Earliest deep Doze |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| [14](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-14.0.0_r1/core/res/res/values/config_device_idle.xml)        | about an hour      |
| [15](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-15.0.0_r1/core/res/res/values/config_device_idle.xml)        | about 2 min 45 s   |
| [16](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-16.0.0_r1/core/res/res/values/config_device_idle.xml) and 17 | about 1 minute     |

So on a new phone lying on the bench the rest can end inside Doze. In-app timers, `setExact` and `setWindow` are then held back ([Doze](https://developer.android.com/training/monitoring-device-state/doze-standby)).

| Option                                        | Works                                                                                                                                                                                                                                                                      | Cost                                                                                                                                                                                                                                                                                        |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`setExactAndAllowWhileIdle`** (recommended) | In Doze too. The guide allows one per nine minutes and app; the [source](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/apex/jobscheduler/service/java/com/android/server/alarm/AlarmManagerService.java) allows 72 an hour. Must be measured | User must allow "Alarms & reminders" ([not pre-granted from Android 13 targets on](https://developer.android.com/develop/background-work/services/alarms))                                                                                                                                  |
| Without that permission                       | Up to 75% of the rest late outside Doze, 7 an hour in Doze (source)                                                                                                                                                                                                        | None                                                                                                                                                                                                                                                                                        |
| `setAlarmClock`                               | "The system never adjusts their delivery time"                                                                                                                                                                                                                             | Same permission; shown to the user like an alarm clock                                                                                                                                                                                                                                      |
| Foreground service, type `health`             | Keeps the process alive. The Doze guide says wake locks are ignored in Doze, so a sound in time is not certain here either (not verified)                                                                                                                                  | A sensor or activity permission ([types](https://developer.android.com/develop/background-work/services/fgs/service-types)), Play [declaration and video](https://support.google.com/googleplay/android-developer/answer/13392821), more battery; the manifest removes the permission today |

**Recommendation:** no foreground service. Start with `setExactAndAllowWhileIdle` and explain the permission at the first rest. If the device test misses alarms, change that one call to `setAlarmClock`.

**What still fails.** Force stop cancels all pending intents ([Android 15](https://developer.android.com/about/versions/15/behavior-changes-all)); some makers put apps to sleep ([dontkillmyapp.com](https://dontkillmyapp.com/samsung), unofficial); makers may refuse promotion ([Live Updates](https://developer.android.com/develop/ui/views/notifications/live-update)); on a locked phone "the OS will decide" if a button needs unlocking ([Action.Builder](https://developer.android.com/reference/android/app/Notification.Action.Builder)). The countdown and the saved sets survive all but the first, and the draft survives that too. Not verified: which chip shows when a fast runs as well.

## Web

| Topic                  | Fact                                                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Screen on              | Reuse `createScreenWakeLock` (`src/lib/utils/wake-lock.ts`). Refused on low battery, released when hidden ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Screen_Wake_Lock_API)). In iOS home screen apps since 18.4 ([WebKit](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/)) |
| Sound                  | Web Audio, unlocked by the tap on Done ([Chrome](https://developer.chrome.com/blog/autoplay)). Vibration only in Chromium on Android                                                                                                                                                                   |
| Hidden or locked       | Chrome checks timers once a second, after 5 minutes once a minute ([Chrome](https://developer.chrome.com/blog/timer-throttling-in-chrome-88)). iOS stops the page (not verified). No sound is promised                                                                                                 |
| Scheduled notification | Not available: work on Notification Triggers "has ended" ([Chrome](https://developer.chrome.com/docs/web-platform/notification-triggers))                                                                                                                                                              |

The countdown is recomputed from `restEndsAt` on `visibilitychange`. Two tabs: each event reads the stored draft first, and the `storage` event redraws the other tab. The screen says once: "Keep this page open to hear the end of a rest." No server push for rests; it needs a network and may be late.

## Testing

| Where            | What                                                                                                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linux            | Fixtures in TypeScript and Kotlin; notifier, receiver and alarm tests on Robolectric like `FastingNotifierTest`; Roborazzi and Playwright with a fixed clock; server upsert and key replacement |
| iOS CI only      | Swift fixtures, snapshots of the activity views (add them to `WidgetGallery`), intent `perform()` on a temporary store, one UI workflow                                                         |
| Real iPhone      | Locked taps, tap after force quit, stale redraw, sound in silent mode and Focus, watch forwarding, fast and workout together                                                                    |
| Real Android 16+ | Ten rests of 120 s with the screen off and the phone lying still, with and without the permission; `adb shell dumpsys deviceidle force-idle`; one Pixel, one Samsung                            |

## Decisions only the owner can make

1. **Android:** no foreground service, and ask for "Alarms & reminders" at the first rest? Recommended: yes.
2. **iPhone:** may the rest sound break through Focus? It probably needs a new capability (not verified), and any new capability needs new signing profiles (`mobile/iosApp/CLAUDE.md`). Recommended: yes, can follow later.
3. **Lock Screen buttons:** Done, minus, plus and +30 s, although Apple prefers one? Recommended: yes, Done clearly largest.
4. **Forgotten workout:** ask at the next opening and finish by itself after 24 hours with the time of the last set? Recommended: yes.
5. **Second device:** read only, no takeover? Recommended: yes.
6. **Effort on the Lock Screen:** leave it out at first and ask in the app? Recommended: yes.
