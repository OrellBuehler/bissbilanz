#!/usr/bin/env bash
# Runs the iOS snapshot tests (BissbilanzSnapshotTests) on the simulator their
# reference images come from: an iPhone 17 with iOS 27.0, English with the
# Swiss region, in Europe/Zurich. The tests check all of this themselves and
# fail on anything else (SnapshotEnvironment in SnapshotSupport.swift), so
# change both together.
#
# Usage: scripts/ios/snapshot-tests.sh [never|failed|all|device]
#   never   compare only; a missing reference fails (the default, and CI)
#   failed  re-record the references that differ or are missing
#   all     re-record every reference
#   device  only erase the simulator (see below) and print its id
# A recording run fails on purpose: rerun with "never" to check the result.
#
# Needs macOS with the pinned Xcode, the shared framework staged and the
# project generated (the steps before it in .github/workflows/mobile-ios.yml).
# Images that do not match land in $SNAPSHOT_ARTIFACTS (default
# mobile/iosApp/build/snapshot-failures), with the reference, failure and
# difference images exported from the result bundle ($SNAPSHOT_RESULT,
# default mobile/iosApp/build/SnapshotResults.xcresult) under attachments/.
# The simulator is erased first on CI, or with SNAPSHOT_ERASE=1; a simulator
# the app has been used on carries settings that change the screens.
# SNAPSHOT_BUILD=0 reuses the products of an earlier build-for-testing, and
# SNAPSHOT_ITERATIONS=3 runs every test three times, relaunching the app each
# time, so an image that depends on the launch shows up.
# SNAPSHOT_ONLY limits the run to these tests of SnapshotTests, separated by
# spaces: "Screens/foods() LedgerComponents". It fails when none matches.
set -euo pipefail

DEVICE_NAME="iPhone 17"
OS_VERSION="27.0"
MODE="${1:-never}"

case "$MODE" in
  never | failed | all | device) ;;
  *)
    echo "usage: $0 [never|failed|all|device]" >&2
    exit 2
    ;;
esac

# shellcheck source=scripts/ios/simctl-limits.sh
source "$(dirname "$0")/simctl-limits.sh"
cd "$(dirname "$0")/../../mobile/iosApp"
ARTIFACTS="${SNAPSHOT_ARTIFACTS:-$PWD/build/snapshot-failures}"
RESULT="${SNAPSHOT_RESULT:-$PWD/build/SnapshotResults.xcresult}"
ERASE="${SNAPSHOT_ERASE:-${CI:-false}}"
BUILD="${SNAPSHOT_BUILD:-1}"
ITERATIONS="${SNAPSHOT_ITERATIONS:-1}"
RUNTIME="com.apple.CoreSimulator.SimRuntime.iOS-${OS_VERSION//./-}"

DEVICE_ID=$(xcrun simctl list devices available --json | jq -r --arg runtime "$RUNTIME" --arg name "$DEVICE_NAME" \
  '.devices[$runtime] // [] | map(select(.name == $name)) | first | .udid // empty')
if [ -z "$DEVICE_ID" ]; then
  echo "::error::No $DEVICE_NAME simulator with iOS $OS_VERSION, the one the snapshot references were recorded on. Available:" >&2
  xcrun simctl list devices available >&2
  exit 1
fi
echo "Snapshot simulator: $DEVICE_NAME, iOS $OS_VERSION ($DEVICE_ID)" >&2

STATE=$(xcrun simctl list devices --json | jq -r --arg id "$DEVICE_ID" '.devices[][] | select(.udid == $id) | .state')
if [ "$ERASE" = "true" ] || [ "$ERASE" = "1" ]; then
  if [ "$STATE" = "Booted" ]; then
    xcrun simctl shutdown "$DEVICE_ID" >&2
  fi
  xcrun simctl erase "$DEVICE_ID" >&2
  STATE="Shutdown"
fi
if [ "$MODE" = "device" ]; then
  echo "$DEVICE_ID"
  exit 0
fi

# Services of the simulator no view needs, left out on CI: GitHub's xcode-27
# runner (3 cores, 7 GB) chokes on a fully booted simulator until no test ever
# starts (actions/runner-images#15553). Nothing of this outlasts the boot. The
# labels are from github.com/mobai-app/simslim (MIT), without its groups for
# health, devices and assets; gamed, assistantd and sharingd have to stay for
# the tests to start.
UNUSED_JOBS=(
  PosterBoard chronod liveactivitiesd navd
  assistant_cdmd assistant_service siriactionsd siriinferenced siriknowledged sirittsd
  siri.context.service siri.acousticsignature corespeechd voiced voicebankingd speechmodeltrainingd
  intelligenceplatformd intelligencecontextd intelligenceflowd intelligencetasksd
  generativeexperiencesd knowledgeconstructiond naturallanguaged textunderstandingd
  modelcatalogd modelmanagerd mlhostd mlruntimed suggestd parsecd parsec-fbf proactiveeventtrackerd
  searchd searchtoold spotlightknowledged spotlightknowledged.updater corespotlightservice
  appleaccountd appleidsetupd akd cloudd cloudphotod ckdiscretionaryd cloudsettingssyncagent bird
  syncdefaultsd cdpd sosd SecureBackupDaemon TrustedPeersHelper icloudmailagent
  appstored appstorecomponentsd apsd itunescloudd itunesstored storekitd amsaccountsd
  amsengagementd amsondevicestoraged passd financed videosubscriptionsd musicd
  email.maild exchangesyncd dataaccess.dataaccessd calaccessd remindd contactsd
  contacts.postersyncd peopled
  SafariBookmarksSyncAgent Safari.History Safari.passwordbreachd Safari.SafeBrowsing.Service
  safarifetcherd WebBookmarks.webbookmarksd webkit.webpushd webprivacyd swcd
  familycircled FamilyControlsAgent ScreenTimeAgent UsageTrackingAgent
  photoanalysisd photosface mediaanalysisd mediaanalysisd.service mediastream.mstreamd
  medialibraryd assetsd
  newsd weatherd Maps.mapssyncd Maps.mapspushd maps.destinationd tipsd gamesaved
  identityservicesd imdpersistence.IMDPersistenceAgent telephonyutilities.callservicesd
  ap.adprivacyd ap.promotedcontentd feedbackd rtcreportingd geoanalyticsd triald followupd
)
SLIM=0
boot_simulator() {
  SLIM=0
  if [ "${CI:-false}" = "true" ]; then
    if xcrun simctl boot "$DEVICE_ID" "${UNUSED_JOBS[@]/#/--disabled-job=com.apple.}" >&2; then
      SLIM=1
      echo "Booted without ${#UNUSED_JOBS[@]} unused services" >&2
      return
    fi
    xcrun simctl help boot >&2 || true
    xcrun simctl shutdown "$DEVICE_ID" >&2 || true
  fi
  xcrun simctl boot "$DEVICE_ID" >&2
}
# For a simulator that booted with all its services.
stop_unused_services() {
  local root job plist plists=()
  root=$(xcrun simctl list runtimes --json | jq -r --arg id "$RUNTIME" '.runtimes[] | select(.identifier == $id) | .runtimeRoot')
  for job in "${UNUSED_JOBS[@]}"; do
    for plist in "$root"/System/Library/Launch{Daemons,Agents}/"com.apple.$job.plist"; do
      if [ -f "$plist" ]; then
        plists+=("$plist")
      fi
    done
  done
  echo "Stopping ${#plists[@]} unused services of $(ps -A | wc -l) processes" >&2
  if [ "${#plists[@]}" -gt 0 ]; then
    limited 180 xcrun simctl spawn "$DEVICE_ID" launchctl unload "${plists[@]}" >&2 || echo "launchctl ended with $?" >&2
    echo "$(ps -A | wc -l) processes left" >&2
  fi
}
wait_for_boot() {
  if ! limited "$BOOT_LIMIT" xcrun simctl bootstatus "$DEVICE_ID" -b; then
    echo "::warning::The simulator did not finish booting, so it boots again with all its services" >&2
    limited "$SIMCTL_LIMIT" xcrun simctl shutdown "$DEVICE_ID" >&2 || true
    SLIM=0
    xcrun simctl boot "$DEVICE_ID" >&2
    xcrun simctl bootstatus "$DEVICE_ID" -b
  fi
  if [ "${CI:-false}" = "true" ] && [ "$SLIM" = 0 ]; then
    stop_unused_services
  fi
}
# Boots while the tests build; the first boot of a fresh simulator takes minutes.
if [ "$STATE" != "Booted" ]; then
  if [ "${CI:-false}" = "true" ]; then
    sudo -n mdutil -a -i off >&2 || true
  fi
  boot_simulator
fi

if [ "$BUILD" = "1" ]; then
  xcodebuild build-for-testing \
    -project Bissbilanz.xcodeproj \
    -scheme Bissbilanz \
    -destination "id=$DEVICE_ID" \
    -configuration Debug \
    CODE_SIGNING_ALLOWED=NO \
    ARCHS=arm64
fi

wait_for_boot
rm -rf "$RESULT" "$ARTIFACTS"
mkdir -p "$ARTIFACTS"
REPEAT=()
if [ "$ITERATIONS" -gt 1 ]; then
  REPEAT=(-test-iterations "$ITERATIONS" -test-repetition-relaunch-enabled YES)
fi
ONLY=(-only-testing:BissbilanzSnapshotTests)
if [ -n "${SNAPSHOT_ONLY:-}" ]; then
  read -ra names <<< "$SNAPSHOT_ONLY"
  ONLY=("${names[@]/#/-only-testing:BissbilanzSnapshotTests/SnapshotTests/}")
fi

# TEST_RUNNER_ hands each variable (without the prefix) to the test host.
run_tests() {
  TEST_RUNNER_TZ="Europe/Zurich" \
    TEST_RUNNER_SNAPSHOT_TESTING_RECORD="$MODE" \
    TEST_RUNNER_SNAPSHOT_ARTIFACTS="$ARTIFACTS" \
    xcodebuild test-without-building \
    -project Bissbilanz.xcodeproj \
    -scheme Bissbilanz \
    -destination "id=$DEVICE_ID" \
    -configuration Debug \
    "${ONLY[@]}" \
    -parallel-testing-enabled NO \
    ${REPEAT[@]+"${REPEAT[@]}"} \
    -testLanguage en \
    -testRegion CH \
    -resultBundlePath "$RESULT" \
    CODE_SIGNING_ALLOWED=NO \
    ARCHS=arm64
}

# Runs the tests, but gives up with 124 when none has started in time ($1
# seconds). The slowest run that got through needed ten minutes for that.
run_tests_or_give_up() {
  local log tests tail limit=$((SECONDS + $1)) report=$((SECONDS + 120)) hung=0 result=0
  log=$(mktemp)
  run_tests > "$log" 2>&1 &
  tests=$!
  tail -n +1 -f "$log" &
  tail=$!
  while kill -0 "$tests" 2>/dev/null && ! grep -q "Test run started" "$log"; do
    if [ "$SECONDS" -ge "$limit" ]; then
      hung=1
      pkill -9 -x xcodebuild || true
      break
    fi
    if [ "$SECONDS" -ge "$report" ]; then
      report=$((SECONDS + 120))
      uptime >&2
      ps -A -r -c -o %cpu,comm | sed -n 1,12p >&2
    fi
    sleep "${SNAPSHOT_POLL:-5}"
  done
  wait "$tests" || result=$?
  sleep 1
  kill "$tail"
  wait "$tail" 2>/dev/null || true
  rm -f "$log"
  [ "$hung" = 0 ] || return 124
  return "$result"
}

# On GitHub's xcode-27 runner a booted simulator can use up the machine until no
# test ever starts (actions/runner-images#15553). Started again without an erase
# it has the work of its first boot behind it, so it gets a second try.
status=0
if [ "${CI:-false}" = "true" ]; then
  run_tests_or_give_up "${SNAPSHOT_START_LIMIT:-720}" || status=$?
  if [ "$status" -eq 124 ]; then
    echo "::warning::No snapshot test started in time, so the simulator is started again" >&2
    xcrun simctl shutdown "$DEVICE_ID" >&2 || true
    boot_simulator || true
    wait_for_boot
    rm -rf "$RESULT"
    status=0
    run_tests || status=$?
  fi
else
  run_tests || status=$?
fi

# A booted simulator overloads GitHub's xcode-27 runner more and more
# (actions/runner-images#15553), until the uploads after the tests hang too.
if [ "${CI:-false}" = "true" ]; then
  xcrun simctl shutdown "$DEVICE_ID" >&2 || true
fi

# xcodebuild passes when the names match no test.
if [ -n "${SNAPSHOT_ONLY:-}" ] && [ "$(xcrun xcresulttool get test-results summary --path "$RESULT" | jq .totalTestCount)" = "0" ]; then
  echo "::error::No snapshot test matches SNAPSHOT_ONLY=$SNAPSHOT_ONLY" >&2
  exit 1
fi

if [ "$status" -ne 0 ] && [ "$MODE" = "never" ] && [ -d "$RESULT" ]; then
  if ! xcrun xcresulttool export attachments --path "$RESULT" --output-path "$ARTIFACTS/attachments"; then
    echo "::warning::Could not export the reference, failure and difference images from $RESULT" >&2
  fi
fi
exit "$status"
