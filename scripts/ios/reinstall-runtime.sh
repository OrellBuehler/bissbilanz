#!/usr/bin/env bash
# Installs the iOS 27.0 simulator runtime again where the runner image left it
# in a state the simulator cannot live with.
#
# On GitHub's xcode-27 image 20261216.0451 the runtime was downloaded before
# Xcode 27.3's CoreSimulator came in, which then cannot mount it as a cryptex.
# It falls back to a plain disk image below CoreSimulator/Volumes, and a
# simulator on that overloads the machine until no test ever starts
# (actions/runner-images#15374 and #15553). A runtime that the CoreSimulator in
# use downloaded itself mounts as it should; the next images are built in that
# order (actions/runner-images#15580), and there this script does nothing.
#
# Usage: scripts/ios/reinstall-runtime.sh [auto|download|image|remount|none]
set -euo pipefail

OS_VERSION="27.0"
RUNTIME="com.apple.CoreSimulator.SimRuntime.iOS-${OS_VERSION//./-}"
DEVICE_NAME="iPhone 17"
METHOD="${1:-auto}"

# shellcheck source=scripts/ios/simctl-limits.sh
source "$(dirname "$0")/simctl-limits.sh"

registrations() {
  xcrun simctl runtime list -j | jq -c --arg id "$RUNTIME" '[.[] | select(.runtimeIdentifier == $id)]'
}
describe() {
  registrations | jq -r '.[] | "  \(.build) \(.identifier) \(.kind), \(.state), \(.mountPath // "not mounted")"'
}
on_fallback() {
  registrations | jq -e 'any(.[]; (.kind | contains("Cryptex")) and ((.mountPath // "") | startswith("/Library/Developer/CoreSimulator/Volumes/")))' > /dev/null
}
ready() {
  registrations | jq -e 'length == 1 and .[0].state == "Ready"' > /dev/null
}

# Deletes every registration of the runtime and waits until its download is gone
# too: while that is there, CoreSimulator registers it again.
remove_runtime() {
  local dmg="$1" id tries=0
  while :; do
    if [ "$(registrations | jq length)" = 0 ] && { [ -z "$dmg" ] || ! sudo test -e "$dmg"; }; then
      return 0
    fi
    tries=$((tries + 1))
    if [ "$tries" -gt 30 ]; then
      echo "::warning::The runtime could not be removed completely:" >&2
      describe >&2
      return 1
    fi
    for id in $(registrations | jq -r '.[].identifier'); do
      xcrun simctl runtime delete "$id" >&2 || true
    done
    if [ "$((tries % 4))" = 0 ] && [ "$(registrations | jq length)" = 0 ]; then
      xcrun simctl runtime scan-and-mount >&2 || true
    fi
    sleep 10
  done
}

echo "iOS $OS_VERSION runtime:"
describe
if [ "$METHOD" = auto ]; then
  if on_fallback; then
    METHOD=download
  else
    METHOD=none
  fi
fi
echo "Method: $METHOD"

BUILD=$(registrations | jq -r '.[0].build // empty')
ASSET=$(registrations | jq -r '.[0].path // empty')
DMG=""
if [ -n "$ASSET" ]; then
  DMG=$(sudo find "$ASSET" -name '*.dmg' -size +100M 2> /dev/null | sed -n 1p || true)
fi
echo "Image: ${DMG:-none}"

case "$METHOD" in
  none) ;;
  download)
    remove_runtime "$DMG" || true
    echo "Removed after $SECONDS s"
    limited 1500 xcodebuild -downloadPlatform iOS -buildVersion "$BUILD" -architectureVariant arm64 | tail -3 ||
      limited 1500 xcodebuild -downloadPlatform iOS -buildVersion "$BUILD" -architectureVariant universal | tail -3
    echo "Downloaded after $SECONDS s"
    ;;
  image)
    COPY="$(mktemp -d)/$BUILD.dmg"
    sudo cp -c "$DMG" "$COPY" || sudo cp "$DMG" "$COPY"
    sudo chown "$(id -un)" "$COPY"
    remove_runtime "$DMG" || true
    echo "Removed after $SECONDS s"
    xcrun simctl runtime add "$COPY"
    rm -f "$COPY"
    sudo launchctl kickstart -k system/com.apple.CoreSimulator.simdiskimaged
    ;;
  remount)
    sudo launchctl kickstart -k system/com.apple.CoreSimulator.simdiskimaged
    sleep 10
    xcrun simctl runtime scan-and-mount || true
    ;;
  *)
    echo "usage: $0 [auto|download|image|remount|none]" >&2
    exit 2
    ;;
esac

if [ "$METHOD" != none ]; then
  for _ in $(seq 30); do
    if ready; then
      break
    fi
    sleep 10
  done
  limited 900 xcrun simctl runtime dyld_shared_cache update --all || echo "::warning::The shared cache of the simulator was not updated" >&2
  echo "Ready after $SECONDS s:"
  describe
fi

if ! xcrun simctl list devices available --json | jq -e --arg runtime "$RUNTIME" --arg name "$DEVICE_NAME" \
  '.devices[$runtime] // [] | any(.name == $name)' > /dev/null; then
  xcrun simctl create "$DEVICE_NAME" "com.apple.CoreSimulator.SimDeviceType.${DEVICE_NAME// /-}" "$RUNTIME"
fi
