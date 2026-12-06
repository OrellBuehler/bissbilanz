# Mobile (Kotlin Multiplatform)

The `mobile/` directory contains a Kotlin Multiplatform project with an Android app (Jetpack Compose), a Wear OS app, and an iOS app (SwiftUI) with a companion Apple Watch app.

## Build Commands

```bash
# Android debug build (requires SDKMAN + Android SDK)
source ~/.sdkman/bin/sdkman-init.sh && export ANDROID_HOME=~/android-sdk && cd mobile && ./gradlew androidApp:assembleDebug

# Kotlin lint check
cd mobile && ./gradlew :shared:ktlintCheck :androidApp:ktlintCheck
```

## Conventions

- **Shared module** (`mobile/shared/`): KMP code shared between Android and iOS — models, API client, repositories, auth, DI
- **Android app** (`mobile/androidApp/`): Jetpack Compose UI with Material 3
- **Wear OS app** (`mobile/wearApp/`): Compose for Wear OS, talks to `mobile/wearProtocol` for phone communication
- **iOS app** (`mobile/iosApp/`): SwiftUI, project generated with XcodeGen (`project.yml`); includes widgets and an Apple Watch app target
- Use `expect`/`actual` for platform-specific implementations (HTTP engine, secure storage, SHA-256)
- Use Koin for dependency injection
- Use Ktor for HTTP client, kotlinx.serialization for JSON
- Use SQLDelight for local database on Android/shared; the iOS app uses SwiftData for its local store instead (with CloudKit mirroring in anonymous/local mode)
- Kotlin formatting enforced by ktlint via pre-commit hook
- Android UI must hold up in German on a ~411dp screen: a choice with long or translatable labels uses a menu row (`ChoiceRow` in `ui/components/LedgerRows.kt`), not segmented buttons or tabs; segmented buttons are for short, fixed labels (numbers, "7d", "Aus"). Labels in button rows must be single line (`maxLines = 1`, short wording), paired buttons must stay the same height, and in a row of label + value the label gets `weight(1f)` so it never squeezes the value
- Dates on Android are numeric and localized (`formatShortDate` / `formatIsoDate` / `dayLabel` in `util/DateFormatUtils.kt`) in rows, buttons, pickers and titles; never print an ISO `yyyy-MM-dd` string or a long month name there. The one exception is a header eyebrow naming a single day, which spells it out as the Ledger mockups do: weekday, day and short month, the year only outside the current year ("MONDAY, 30 NOV" / "MONTAG, 30. NOV.", `formatHeaderDay` / `headerDayLabel`)
- Every feature ships on Android and iOS (and Wear OS / Apple Watch where relevant): implement both or say explicitly in the PR which one is deferred
- Log food's "Fits what's left" (root `CLAUDE.md`, "Remaining budget suggestions"): the rule is `shared/.../analytics/BudgetSuggestions.kt`, the candidates `FitSuggestions.kt`, both read only the local mirror (`EntryRepository.loggedAmountsBetween`, a column-only query that decodes no entry JSON, and `FoodRepository.cachedFoods`). `AddFoodViewModel.fits` runs on its `computeDispatcher` (Default; tests pass the test dispatcher) and reports a failed read to `ErrorReporter`. iOS has its own Swift port, so a rule change also touches `BudgetSuggestions.swift` and `tests/fixtures/shared/budget-suggestions.json`. On Android the group sits at the top of the Recent tab's `LazyColumn`, which keeps a keyed first row in view when items are inserted above it; `RecentList` asks for the top again while the list is still there
- Token refresh (iOS `AuthManager`, shared `AuthManager.kt`): single-flight, and after a transient failure (429, 5xx, offline) block further refreshes for `Retry-After` or an exponential backoff. Only a 400/401/403 from the token endpoint ends the session. On iOS a refresh attempt must not publish `authState`: observers of `.authenticated` restart sync and bulk upload, which turned one 401 into hundreds of token requests a minute (BISSBILANZ-49)
- The API is additive-only and the server deploys before the mobile builds that use a new field or endpoint — see `src/routes/api/CLAUDE.md`
- The sync fixture tests in `shared/src/androidUnitTest/.../fixtures/` read the server-generated `tests/fixtures/sync/` payloads: `SyncPayloadFixturesTest` decodes them with the generated DTOs, `SyncRefreshFixturesTest` refreshes the repositories from them and compares every stored field, `SyncWriteFixturesTest` drains every `SyncOperation` through the real `SyncManager` against its fixture (a new operation needs a sample there and a fixture), and `SyncRequestFixturesTest` encodes the shared request fixtures through `BissbilanzApi`. A red one means the app would drop or misread real server data, so fix the model or client, not the fixture ("Sync fixtures" in `docs/api-stability.md`)

## Fasting Live Update (Android)

A running fast is the one Android activity shown as a Live Update (a promoted ongoing notification, the counterpart of the iOS Live Activity). `fasting/FastingNotifier.kt` builds it, `fasting/FastingLiveUpdate.kt` holds the maths, `FastingLiveUpdateReceiver` refreshes it and records a dismissal.

- **Policy:** Live Updates are for ongoing, user-started, time-sensitive activities. The daily budget, reminders, supplements, cooking mode, imports and assistant tasks do not qualify; don't promote them.
- **Promotion rules:** ongoing, a content title, a standard or `ProgressStyle` style, no custom views, not colorized, not a group summary, a channel above `IMPORTANCE_MIN`, `POST_PROMOTED_NOTIFICATIONS` in the manifest and `setRequestPromotedOngoing(true)`. The request and the permission are API 36.1 (Android 16 QPR2), so `FastingLiveUpdate.requestsPromotion()` checks `SDK_INT_FULL >= VERSION_CODES_FULL.BAKLAVA_1`; 36.0 and older get the same content as a plain ongoing progress notification and no Live Updates row. Keep `FastingNotifierTest`'s promotion, manifest and channel tests green when changing the builder.
- **Battery:** the chip and the text tick through the chronometer (`setUsesChronometer` + `setWhen(start)`); only the progress bar is re-posted, on non-wakeup `RTC` `setWindow` alarms at `FastingLiveUpdate.nextRefresh` (a fortieth of the target, 10 to 30 minutes), then once at the midnight after the target so "reached at" gains its date. `show()` posts and arms nothing when notifications, the permission or the channel are off. No foreground service: a Live Update does not need one, and adding one needs a Play Console declaration.
- **State:** the running fast lives in `FastingSessionStore` (device-local, the server only stores finished fasts). Boot, app update, time and timezone changes call `FastingNotifier.restore`, the screens `FastingManager.reconcileLocal`; the app start does not post it, because a swipe while the process is dead cold-starts the app before the dismissal arrives. A dismissal cancels the notification and keeps it away for that fast (Google's guidance); the Fasting screen offers "Show again", a switch to turn it off, rows for blocked notifications, a minimized channel and Live Updates switched off, and reconciles when it comes back with any of them changed. Signing out or "start fresh" (`LocalDataWiper.onWiped`) calls `FastingManager.wipe`. The store screenshot mode sets `FastingNotifier.suppressed`.
- **Robolectric** runs SDK 36+ only on Java 21, so the tests run on SDK 35 or lower and pass `promote` / `sdkInt` to check the Android 16 paths. The real lock screen, chip and Wear bridging are only verifiable on a device.

## App Functions (Android)

On Android 16+ the assistants Android grants `EXECUTE_APP_FUNCTIONS` (Gemini and other authorized system assistants) can call the functions declared in `appfunctions/BaseBissbilanzAppFunctionService.kt` (`androidx.appfunctions`, see the version catalog): today's status, food search, log food, quick log, water, weight, start and end a fast. KSP (`kspAndroid`) generates the `BissbilanzAppFunctionService` the manifest declares and `assets/bissbilanz_app_functions.xml`, the schema the platform indexes. The KDoc is what the assistant reads: the function text, `@param`, `@return` and the result classes' `@property` tags; how the functions work together goes in `res/xml/app_functions_metadata.xml` (`instructions`), not in a function's KDoc.

- **Rules:** the service only delegates. `BissbilanzAppFunctions` reads the local mirror and writes through the repositories, like a widget or watch log, so every function works offline and in Local mode and nothing bypasses the sync queue. It switches to `Dispatchers.IO` (calls arrive on the main thread), refuses with `AppFunctionDisabledException` when the setting is off and `AppFunctionNotSupportedException` before sign-in or Local mode, throws the `AppFunctionException` subclass that fits a bad request, and reports anything else to `ErrorReporter` before answering `AppFunctionAppUnknownException`. Optional parameters are nullable with a `null` default: the library ignores Kotlin defaults and passes null (or 0, false, empty), so defaults are resolved in the body. Dates and times use the supported `java.time` types in the phone's time zone. Only safe, non-destructive actions on today: no deletes, no other days.
- **Add a function:** a KDoc'd `@AppFunctionDeclaration(isDescribedByKDoc = true) suspend fun` in the base service; its logic and tests in `BissbilanzAppFunctions` / `BissbilanzAppFunctionsTest` (the real graph via `SeededApp`); result types as `@AppFunctionSerializable(isDescribedByKDoc = true)` data classes in `AppFunctionResults.kt`; its generated `FUNCTION_ID_*` in `appFunctionIds()`, which the setting switches; and its name in `AppFunctionInventoryTest`, which fails when the generated XML, that list and the expected set differ.
- **Setting:** Settings › Integrations › "Assistant on this phone", shown only where App Functions run (`AppFunctionsAccess.available`: Android 16+, not a work profile). Device-local and on by default. Off sets every function to `APP_FUNCTION_STATE_DISABLED` through `AppFunctionManager` (re-applied at app start, since indexing can lag an install) and the functions refuse as well.
- **Test on a device** (Android 16+, app installed and signed in or in Local mode):

  ```bash
  adb shell cmd app_function list-app-functions --package com.bissbilanz.android
  adb shell "cmd app_function execute-app-function --package com.bissbilanz.android --function 'com.bissbilanz.android.appfunctions.BaseBissbilanzAppFunctionService#getDailyStatus' --parameters '{}'"
  adb shell "cmd app_function execute-app-function --package com.bissbilanz.android --function 'com.bissbilanz.android.appfunctions.BaseBissbilanzAppFunctionService#logWater' --parameters '{\"amountMl\": 250}'"
  ```

  Robolectric runs SDK 36 only on Java 21, so the library's `AppFunctionTestRule` is not used: the JVM tests call `BissbilanzAppFunctions` directly and read the generated XML from the test classpath. How an assistant picks the functions is only verifiable on a device.

## Screenshot tests (Android)

JVM screenshot tests (Roborazzi on Robolectric's native graphics, no emulator) live in `androidApp/src/test/kotlin/com/bissbilanz/android/screenshots/`, their goldens in `androidApp/src/test/screenshots/`: `components/` holds the Ledger building blocks in light and dark, `screens/` the main screens (Today, day log, Foods, Log food, food detail, the four Insights tabs, Settings, Weight, Fasting) in light and dark, six of them also in German. Screens that scroll are shot whole in light (`_full`, a 3600dp or 7000dp tall window) and at phone height in dark.

```bash
cd mobile && ./gradlew androidApp:verifyRoborazziDebug --tests 'com.bissbilanz.android.screenshots.*'   # compare with the goldens
cd mobile && ./gradlew androidApp:recordRoborazziDebug --tests 'com.bissbilanz.android.screenshots.*'   # re-record them
```

- CI runs every Android unit test through `verifyRoborazziDebug`; a changed pixel fails the build and the diffs are uploaded as the `android-screenshot-diffs` artifact (locally `androidApp/build/outputs/roborazzi/*_compare.png`, with an HTML report in `androidApp/build/reports/roborazzi/`). Plain `testDebugUnitTest`, and the Kover coverage job, run the same tests without comparing anything.
- Re-record in the same PR as an intended visual change to a Ledger block or a captured screen, and look at every changed PNG before committing it. A diff you did not mean is a regression, not a reason to re-record. Editing the demo data (`StoreScreenshotSeed`, `StoreScreenshotDiarySeed`) changes the goldens too.
- A screenshot diff on a dependency PR (the weekly Gradle group bumps Compose, Material, Robolectric and Roborazzi): look at the `android-screenshot-diffs` artifact; if the change is rendering only, run the `Update Android Screenshot Goldens` workflow on the PR's branch (it commits the re-recorded goldens; re-run the checks afterwards, its push starts none).
- Record on Linux x86_64 (WSL2 and the ubuntu CI runner render identically) or with that workflow. The tests fix everything else: the screens run the real Koin graph in Local mode on the store screenshot demo diary, with the clock stopped at Monday 30 Nov 2026 20:30 in Europe/Zurich and Open Food Facts stubbed (`SeededApp`); fonts are bundled. A capture waits until its texts show, the semantics tree is stable and two captures in a row are the same pixels.
- A new screen is one `shot(...)` in `ScreenScreenshotTest` with texts that only show together once that screen's data has loaded; `whole = true` fails when the window cuts the screen off. Anything the app sends to `ErrorReporter` or `Failures` fails the test.
- Renaming or deleting a shot leaves its old golden behind: delete it (CI fails on goldens no test captures). The update workflow records from scratch, so it drops them itself.

## Workflow end-to-end tests (Android)

`androidApp/src/androidTest/kotlin/com/bissbilanz/android/workflow/` taps whole user workflows through the Debug app against a real server: log food (then edit and delete the entry), create and edit a food, scan a barcode, build and log a recipe, log offline and sync, weight and fasting, and Local mode with the upload on sign-in. `Android E2E Tests` (`.github/workflows/mobile-android-e2e.yml`) runs them as part of `connectedDebugAndroidTest` on an API 31 emulator, against a server built from the branch with `TEST_MODE`, on PRs that touch `mobile/androidApp`, `mobile/shared` or that workflow. A failed wait prints the whole screen; the reports are the `e2e-test-results` artifact and the server's output is `e2e-server-log`.

- **Run locally:** with the workflow's `env` (`DATABASE_URL` of an empty Postgres database, `TEST_MODE=true`, `TEST_AUTH_TOKEN=test-integration-token`, `TEST_USER_ID`), run `bun run db:migrate` and `bun run test:seed` (the seed creates the test user and the goals `TestServer.goals()` reads), then `bun run build` and start the server on port 4000 (`PORT=4000 ORIGIN=http://localhost:4000 bun run start`), boot an emulator (Debug builds talk to `http://10.0.2.2:4000` with that token), then `./gradlew androidApp:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.package=com.bissbilanz.android.workflow`.
- **Add a flow:** a class extending `WorkflowTest`. Seed through `TestServer` (`seedFood`, plain HTTP with the test token) and register cleanup with `cleanUp { }`; name what you create with `unique(...)`, so tests never share data or depend on their order. Drive the UI with the helpers (`openLogFood`, `chooseMeal`, `logFromSearch`, `openFromMore`, `typeIntoField`) and wait with `waitForNode`/`awaitShown`/`awaitServer`, never `Thread.sleep`. Assert Today against the server's baseline (`awaitDayTotals(baseline + ...)`) and what the app wrote against the server (`awaitServerEntry`).
- **Seams:** `ScannerTestSeam.scan(barcode)` hands the barcode scanner a code as if the camera had read it (collected only behind `BuildConfig.DEBUG`). `setNetwork(false/true)` switches Wi-Fi and mobile data and waits until the app's `ConnectivityProvider` and the server agree. Test tags (`DashboardTestTags`, `RecipeEditTestTags`, `ledgerTabTestTag`) are for nodes no text tells apart.

iOS-specific rules (CI as the compile gate, Swift 6 concurrency, signing, Codable contract tests) live in `mobile/iosApp/CLAUDE.md`.
