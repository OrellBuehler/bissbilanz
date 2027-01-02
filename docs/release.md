# Release process

Cutting a release publishes a Docker image (deployed to production automatically) and,
in the same run, kicks off the Android and iOS store submissions. There is no dry-run —
publishing the GitHub release is the trigger for all three.

## Pre-flight

Before tagging, confirm `main` is actually green:

```bash
gh run list --branch main --limit 10
```

Look for: Quality, Security Scans, CodeQL, CodeQL (Mobile). CodeQL (Swift) runs only once a
week (Mondays, a traced run takes 1-2.5h), so a release does not wait for it. Look into its
last run if that one is red: with steps that failed it is a real signal, with no steps at all
GitHub had no macOS machine for it and it only needs a rerun.

Then locally, from a clean `main`:

```bash
bun install --frozen-lockfile
bun run check                 # svelte-check + prettier, must end "0 ERRORS"
bun run constants:check       # shared analytics constants up to date (also gated in CI)
bun run analytics:check       # analytics golden vectors up to date (also gated in CI)
bun run test                  # unit tests
bun run test:integration-db   # Testcontainers, needs Docker
bun run security              # Semgrep + bun audit + Trivy — fix CRITICAL/HIGH
scripts/api/verify.sh         # generated API artifacts current, no breaking changes (Docker)
```

```bash
cd mobile
./gradlew :shared:ktlintCheck :androidApp:ktlintCheck
./gradlew androidApp:testDebugUnitTest :shared:testDebugUnitTest
```

iOS unit tests run in CI (`mobile-ios.yml`) and are blocking there; there is no practical
way to run the full suite outside macOS CI.

### CloudKit schema

Without an account, the iOS app syncs its SwiftData store through CloudKit. TestFlight and
App Store builds use CloudKit's production schema, and data whose record type or field is
missing there does not sync. `scripts/ios/cloudkit/schema.ckdb` holds the schema:

- `tests/scripts/cloudkit-schema.test.ts` (part of `bun run test`) fails when a model has an
  attribute the file lacks. Add it there in the same PR.
- `mobile-release.yml` compares the file with production before the iOS build and stops when
  something is missing. The Android build goes on.

When a change to the file reaches `main`, the `CloudKit Schema` workflow imports it into
CloudKit's development environment and compares it with production. The run fails until the
change is in production. That last step has no API, so do it by hand before the release:

1. Open the [CloudKit Console](https://icloud.developer.apple.com/), container
   `iCloud.com.bissbilanz.ios`.
2. **Deploy Schema Changes…** to production, and check that it lists only the new record
   types and fields. They can never be removed or change type in production, so keep a field
   in the file when a model drops it.
3. Re-run the failed `CloudKit Schema` run, or start it with
   `gh workflow run "CloudKit Schema"`. If a release was stopped, re-run its failed jobs.

The import replaces the development schema, so a record type that exists only there is lost.

The workflows use a CloudKit management token, stored as
`CLOUDKIT_MANAGEMENT_TOKEN` in the GitHub environment `cloudkit`, which only `main` and `v*`
tags can use. It lasts one year. To replace it, create one in the CloudKit Console and run:

```bash
gh secret set CLOUDKIT_MANAGEMENT_TOKEN --env cloudkit
```

### On-device QA

CI does not exercise these paths end-to-end — check the ones touched by the release on a
real device before or shortly after shipping:

- **iOS fasting Live Activity** — Dynamic Island / lock screen countdown, ~8h refresh cap
- **AI task background upload** — iOS WorkManager-equivalent / Android WorkManager, blind
  spots around large photo uploads and retry
- **Label editors** (Android + iOS food label pickers) — no on-device QA since merge
- **Widgets** (iOS home screen + Apple Watch, Android Glance) — App Group / staging paths
- **iOS widget push updates** (iOS 26+, `APNS_*` set on the server) — log food on the web
  with the iPhone app closed; the widgets should show it within a minute or so. Test with a
  TestFlight or App Store build: a Release build run from Xcode is development-signed and
  gets a sandbox push token, but registers it as `production`, so APNs refuses its pushes
  (`BadDeviceToken`). Then sign out offline and back online: the installation should be gone
  from `widget_installations` after the next launch
- **Wear OS app** — health sync, complications; test a release build, debug builds skip R8

If a release doesn't touch these areas, skip the ones that are clearly unaffected — but
default to checking rather than assuming.

## Tagging and versioning

The git tag is the single source of truth for the version everywhere:

- **`package.json` `version` stays `0.0.1`** — it is not read anywhere at build or deploy
  time. Do not bump it.
- **Docker image**: `docker.yml`'s build job passes `APP_VERSION=${{ github.ref_name }}`
  as a build arg, baked into the client bundle (`VITE_APP_VERSION`) and the runtime
  container (`APP_VERSION` env, read by `GET /api/health`).
- **Android `versionName`** = the tag with a leading `v` stripped (`v1.44.0` → `1.44.0`).
  **`versionCode`** = `(major*10000 + minor*100 + patch) * 1000 + BUILD_NUMBER`, where
  `BUILD_NUMBER` is `github.run_number` — folded in so a re-dispatched build for the same
  tag still gets a strictly increasing `versionCode` (Play rejects a repeat). See
  `mobile/androidApp/build.gradle.kts`.
- **iOS `MARKETING_VERSION`** = the tag with a leading `v` stripped.
  **`CURRENT_PROJECT_VERSION`** (build number) = `github.run_number`, same rationale as
  Android. See `.github/workflows/mobile-release.yml` (the `version` step in each job) and
  `mobile/iosApp/project.yml`.

Tag format is `vX.Y.Z` (semver, no pre-release suffix — a suffix makes
`docker/metadata-action` skip the `latest` tag on the image, which the deployed compose
service tracks).

## Cutting the release

```bash
gh release create v1.45.0 \
  --target main \
  --title v1.45.0 \
  --notes "..."
```

`--target` takes a branch, not a commit SHA — pass `main` (or the release branch), not a
short hash. Publishing the release is what fires both `docker.yml` and
`mobile-release.yml` (both listen for `release: [published]`); creating a draft does not.

## What happens after publish

- **`docker.yml`**: first a **Test gate** job runs `svelte-check` and `bun run test` on the
  tagged commit; nothing is built or deployed unless it passes. Then it builds the image tagged with the exact version, the `major.minor`
  prefix, the commit sha, and (via `docker/metadata-action`'s default `latest=auto`
  flavor) `:latest`, records the release that is currently live (from `/api/health`) and
  pushes all tags to GHCR. Nothing is pushed to the server: `docker-server`'s reconcile
  timer checks `:latest` every five minutes and, when it moved, dumps the database, pulls
  the image and restarts the app (see "App images deploy on their own" in
  `docker-server/docs/gitops.md`). The **Verify rollout** job then polls
  `https://bissbilanz.orellbuehler.ch/api/health` from the runner for up to 15 minutes.
  If the reported `version` never matches the release tag, the job rolls back
  automatically (see Rollback) and still ends red. Rollouts share a `production-deploy`
  concurrency group (queued, never cancelled), so two releases published back to back are
  verified in order.
- **`mobile-release.yml`**: builds and signs the Android AAB and uploads it to Play
  (internal track by default), and archives/exports/uploads the iOS IPA to TestFlight, in
  parallel.

## First production launch (and every release after it)

`mobile-release.yml` only ever reaches internal/TestFlight — its `workflow_dispatch` inputs
are `version` and `platforms` (`both`/`android`/`ios`); there is no `track` input, and the
Android job's `track: internal` is hardcoded. Reaching real users always needs a manual
promotion step in each console, for the first release and for every one after it.

- **Android**: the workflow uploads to Play's **internal** track. Testers currently live on
  a custom **closed track** ("beta-track"), not Play's built-in open-testing track — Play
  Console shows internal, beta-track and production as separate tracks with their own
  release history. For the first production release, promote a build to Production from
  Play Console (internal → beta-track → Production, or directly from internal — Play lets
  you promote from any track). See `store/RELEASE.md` for the console click-path and the
  store-listing/Data Safety checklist.
- **iOS**: the workflow uploads a build to TestFlight only. For the first release, create
  the app's version in App Store Connect, attach the TestFlight build, fill in the
  required metadata/screenshots, choose manual or automatic release, and submit for
  review. See `store/RELEASE.md` for the detailed steps and outstanding asset checklist.

## Reading a failed mobile-release run

- **Android upload rejected citing the "Actions on Google" terms of service** — this is a
  Play Console policy gate, not a code problem; it has to be accepted in the console
  (Play Console → Setup → App content, or wherever Google currently surfaces it) before
  any upload succeeds. Re-dispatch once accepted.
- **iOS "Export IPA" fails with `doesn't include the <entitlement> entitlement`** — a
  capability was added to the App ID (Sign In with Apple, iCloud, App Groups, ...) since
  the provisioning profiles in secrets were generated, invalidating them. Regenerate:

  ```bash
  ASC_KEY_ID=... ASC_ISSUER_ID=... ASC_PRIVATE_KEY_PATH=... \
    node scripts/ios/refresh-provisioning-profiles.mjs --apply
  ```

  The job's first step diffs each profile against its target's entitlements, so this
  surfaces in about a minute rather than after the ~25 minute archive.

- **Transient iOS Archive failure** ("data couldn't be read", single-target flake) — just
  re-dispatch: `gh workflow run mobile-release.yml -f platforms=ios`. `platforms` also
  accepts `android` to retry just that side. A re-dispatch reuses the same tag's version
  string but gets a fresh `BUILD_NUMBER` (`github.run_number`), so it never collides with
  the failed attempt.
- **iOS release certificate cap** — signing fails outright once too many distribution
  certs exist. Revoke old ones with `scripts/ios/revoke-ci-certs.mjs` (a human has to run
  it; it touches an Apple credential the CI classifier blocks).
- **"Verify selected Xcode is the GM, not a beta" fails, or App Store Connect rejects a
  build with "This build is using a beta version of Xcode"** — the `xcode-27` runner image
  carries the next Xcode 27.x betas alongside the current GM, and `xcode-version` in
  `mobile-release.yml`/`mobile-ios.yml` is pinned to an exact GM build for exactly this
  reason (run 36175108021 shipped a beta archive because `latest-stable` picked one). Once
  Apple ships a new Xcode 27.x GM and the `xcode-27` image README lists it as the non-beta
  default, bump the `xcode-version` pin and the `EXPECTED_GM_BUILD`/`KNOWN_BETA_BUILDS` in
  both workflows' guard step together.

## Rollback

The deployed `bissbilanz` service always runs whatever `ghcr.io/orellbuehler/bissbilanz:latest`
currently points to — `docker-compose.yaml` on the server is not pinned to a release tag,
and re-running the release workflow doesn't help because `docker/metadata-action` always
repoints `:latest` at the _newest_ build, never an older one.

**Automatic:** when the release does not report healthy, `docker.yml` retags the previously
running release (the version `/api/health` reported before the push) as `:latest` and waits
for the server to deploy it and report that version healthy. The job is still marked
failed. If no previous version could be read (site down before the push) the job says so
and does nothing.

**Manual:** retag the last known-good image as `:latest` and push it; the server deploys it
within five minutes:

```bash
docker buildx imagetools create \
  --tag ghcr.io/orellbuehler/bissbilanz:latest \
  ghcr.io/orellbuehler/bissbilanz:1.44.0                    # the previous good tag (no "v")
```

Rolling back the image does not roll back the database. Migrations are expand/contract
(`docs/api-stability.md`), so the previous image keeps working against the new schema. A
release whose migration needs reverting requires a hand-written down-migration, or a restore
from the pre-deploy dump.

### Pre-deploy database backup

The new container runs migrations on its first start, so the server takes a restore point
first: before it starts a new image, `docker-server/scripts/reconcile.sh` runs
`pg_dump -Fc` of the app's database into `~/srv/backups/predeploy/bissbilanz-<time>.dump`
and keeps the newest five. If the dump fails the new image is not started and the server
sends an alert; the Verify rollout job then times out and rolls `:latest` back.

## Post-release checklist

- Watch Sentry for new issues tagged with the release version (`bissbilanz` project,
  `de.sentry.io` org `orells-organization`) for the first hour or so. The web app and server
  report as `bissbilanz-web@<version>`; the Docker build uploads that release's source maps
  when the `SENTRY_AUTH_TOKEN` repository secret is set, and skips the upload without it. The tag
  `backend` tells the servers apart ("Errors in Sentry" in `docs/plans/go-backend.md`).
- Check that the steps "Upload dSYMs to Sentry", "Upload AAB to Sentry for its size" and "Upload IPA to
  Sentry for its size" of `mobile-release.yml` passed. They never fail the release, so a broken
  upload shows only there. Without the dSYMs, iOS crash reports of this version name no functions.
- Look at how much the apps grew: Sentry, Releases, "Mobile Builds". Only releases are uploaded
  (two builds each), because the free plan includes 100 builds a month.
- Check TestFlight feedback and crash reports once the iOS build clears review.
- Check Play Console vitals (crash rate, ANR rate) once the Android rollout starts
  serving traffic.
- Confirm the "Verify rollout" job in `docker.yml` actually went green — if the server's
  reconcile timer is down, the image is published but never deployed.
