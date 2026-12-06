#!/usr/bin/env bash
# Captures the Apple Watch App Store screenshots from a booted watch
# simulator. The watch app is launched once per screen with
# -store_screenshots YES, which makes a Debug build show invented demo data
# instead of waiting for a phone (see WatchScreenshotSeed.swift). The screen
# is chosen with -store_screenshot_screen, so nothing has to be tapped.
#
# Usage: store-screenshots-watch.sh <watch simulator udid> <output dir>
#
# REVIEW=1 captures the design-review screens instead: the meal breakdown,
# the loggers, the voice estimate review and the complication faces.
set -euo pipefail

DEVICE_ID="$1"
OUT_DIR="$2"
BUNDLE_ID="com.bissbilanz.ios.watchkitapp"
SETTLE_SECONDS="${SETTLE_SECONDS:-8}"
MIN_BYTES="${MIN_BYTES:-15000}"
ATTEMPTS=4

# shellcheck source=scripts/ios/simctl-limits.sh
source "$(dirname "$0")/simctl-limits.sh"

apply_status_bar() {
  if ! limited "$SIMCTL_LIMIT" xcrun simctl status_bar "$DEVICE_ID" override --time "9:41"; then
    echo "warning: this watch simulator does not take a status bar override, the real clock stays in the captures" >&2
  fi
}

# The first launch after an install or a boot is slow enough to be captured
# blank, so start the app once and throw that launch away.
warm_up() {
  # A failure here only warns: the first capture retries and revives the simulator.
  limited "$LAUNCH_LIMIT" xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" -store_screenshots YES >/dev/null ||
    echo "::warning::the warm-up launch failed or hit its time limit" >&2
  sleep 20
}

# Called by revive_simulator once a rebooted simulator is back.
after_reboot() {
  apply_status_bar
  warm_up
}

# capture <locale> <name> <screen>
capture() {
  local locale="$1" name="$2"
  echo "$(date -u +%H:%M:%S) $locale/$name" >&2
  with_retry "$locale/$name" "$DEVICE_ID" "$BUNDLE_ID" capture_once "$@"
}

# One attempt at a capture. Runs as a condition (see with_retry), where set -e
# does not apply, so every step returns on failure itself.
capture_once() {
  local locale="$1" name="$2" screen="$3"
  local status=0
  # Fails when the app is not running, which is fine; only a hang counts.
  limited "$SIMCTL_LIMIT" xcrun simctl terminate "$DEVICE_ID" "$BUNDLE_ID" 2>/dev/null || status=$?
  [ "$status" -ne 124 ] || return 1
  limited "$LAUNCH_LIMIT" xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" \
    -store_screenshots YES \
    -app_locale "$locale" \
    -AppleLanguages "($locale)" \
    -AppleLocale "${locale}_CH" \
    -store_screenshot_screen "$screen" >/dev/null || return 1
  mkdir -p "$OUT_DIR/$locale" || return 1
  local file="$OUT_DIR/$locale/$name.png"
  local attempt
  for attempt in $(seq 1 "$ATTEMPTS"); do
    sleep "$SETTLE_SECONDS"
    limited "$SIMCTL_LIMIT" xcrun simctl io "$DEVICE_ID" screenshot "$file" || return 1
    # A blank screen compresses to well under this; a real one never does.
    if [ "$(stat -f%z "$file")" -ge "$MIN_BYTES" ]; then
      local width height
      width=$(sips -g pixelWidth "$file" | awk '/pixelWidth/ {print $2}')
      height=$(sips -g pixelHeight "$file" | awk '/pixelHeight/ {print $2}')
      echo "$locale/$name: ${width}x${height}"
      return 0
    fi
    echo "$locale/$name looks blank (attempt $attempt of $ATTEMPTS), capturing again" >&2
  done
  echo "$locale/$name stayed blank after $ATTEMPTS attempts" >&2
  return 1
}

apply_status_bar
warm_up

for locale in en de; do
  if [ -n "${REVIEW:-}" ]; then
    capture "$locale" meals meals
    capture "$locale" log-detail log-detail
    capture "$locale" voice voice
    capture "$locale" voice-confirm voice-confirm
    capture "$locale" weight-log weight-log
    capture "$locale" sleep-log sleep-log
    capture "$locale" complications complications
    capture "$locale" complications-protein complications-protein
    capture "$locale" complications-macros complications-macros
    capture "$locale" complications-weight complications-weight
  else
    capture "$locale" today insights
    capture "$locale" log log
    capture "$locale" weight weight
    capture "$locale" sleep sleep
  fi
done

limited "$SIMCTL_LIMIT" xcrun simctl terminate "$DEVICE_ID" "$BUNDLE_ID" 2>/dev/null || true
