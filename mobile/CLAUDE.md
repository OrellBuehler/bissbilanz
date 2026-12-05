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
- Token refresh (iOS `AuthManager`, shared `AuthManager.kt`): single-flight, and after a transient failure (429, 5xx, offline) block further refreshes for `Retry-After` or an exponential backoff. Only a 400/401/403 from the token endpoint ends the session. On iOS a refresh attempt must not publish `authState`: observers of `.authenticated` restart sync and bulk upload, which turned one 401 into hundreds of token requests a minute (BISSBILANZ-49)
- The API is additive-only and the server deploys before the mobile builds that use a new field or endpoint — see `src/routes/api/CLAUDE.md`
- The sync fixture tests in `shared/src/androidUnitTest/.../fixtures/` read the server-generated `tests/fixtures/sync/` payloads: `SyncPayloadFixturesTest` decodes them with the generated DTOs, `SyncRefreshFixturesTest` refreshes the repositories from them and compares every stored field, `SyncWriteFixturesTest` drains every `SyncOperation` through the real `SyncManager` against its fixture (a new operation needs a sample there and a fixture), and `SyncRequestFixturesTest` encodes the shared request fixtures through `BissbilanzApi`. A red one means the app would drop or misread real server data, so fix the model or client, not the fixture ("Sync fixtures" in `docs/api-stability.md`)

iOS-specific rules (CI as the compile gate, Swift 6 concurrency, signing, Codable contract tests) live in `mobile/iosApp/CLAUDE.md`.
