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
# Boots while the tests build; the first boot of a fresh simulator takes minutes.
if [ "$STATE" != "Booted" ]; then
  xcrun simctl boot "$DEVICE_ID" >&2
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

xcrun simctl bootstatus "$DEVICE_ID" -b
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
status=0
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
  ARCHS=arm64 || status=$?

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
