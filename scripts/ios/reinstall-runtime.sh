#!/usr/bin/env bash
# Installs the iOS 27.0 simulator runtime again where the runner image mounts it
# as a plain disk image, which a booted simulator overloads the machine with.
#
# GitHub's xcode-27 image 20261216.0451 downloaded the runtime before Xcode
# 27.3's CoreSimulator came in, which then cannot mount it as a cryptex and
# falls back to a disk image below CoreSimulator/Volumes
# (actions/runner-images#15374 and #15553). A runtime the CoreSimulator in use
# downloaded itself mounts as it should. In a comparison the simulator then
# booted in 2 minutes instead of 4 and opened an app in 7 seconds instead of 25,
# and the machine kept answering. Takes about 3 minutes. Does nothing on an
# image that mounts the runtime as a cryptex, as the next ones do
# (actions/runner-images#15580); remove it once they are everywhere.
set -euo pipefail

RUNTIME="com.apple.CoreSimulator.SimRuntime.iOS-27-0"

# shellcheck source=scripts/ios/simctl-limits.sh
source "$(dirname "$0")/simctl-limits.sh"

registrations() {
  xcrun simctl runtime list -j | jq -c --arg id "$RUNTIME" '[.[] | select(.runtimeIdentifier == $id)]'
}
count() {
  registrations | jq length
}
describe() {
  registrations | jq -r '.[] | "iOS 27.0 runtime \(.build): \(.kind), \(.state), \(.mountPath // "not mounted")"'
}

describe
BUILD=$(registrations | jq -r 'map(select((.mountPath // "") | startswith("/Library/Developer/CoreSimulator/Volumes/"))) | first | .build // empty')
if [ -z "$BUILD" ]; then
  exit 0
fi

# A delete can be deferred, so it is asked for until the runtime is gone.
for _ in $(seq 30); do
  if [ "$(count)" = 0 ]; then
    break
  fi
  for id in $(registrations | jq -r '.[].identifier'); do
    xcrun simctl runtime delete "$id" || true
  done
  sleep 10
done
echo "Removed after $SECONDS seconds"

for try in 1 2 3; do
  if limited 900 xcodebuild -downloadPlatform iOS -buildVersion "$BUILD" -architectureVariant arm64 | tail -1; then
    break
  fi
  echo "::warning::Download $try of the iOS 27.0 runtime failed"
done
for _ in $(seq 30); do
  if registrations | jq -e 'any(.[]; .state == "Ready")' > /dev/null; then
    break
  fi
  sleep 10
done
limited 900 xcrun simctl runtime dyld_shared_cache update --all || true
echo "Ready after $SECONDS seconds"
describe
