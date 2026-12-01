#!/usr/bin/env bash
# Captures the App Store screenshots from a booted simulator. The app is
# launched once per screen with -store_screenshots YES, which makes a Debug
# build run on an in-memory store filled with invented demo data (see
# StoreScreenshotSeed.swift). The screen is chosen through launch arguments
# and a link handed over at launch, so nothing has to be tapped.
#
# Usage: store-screenshots.sh <simulator udid> <output dir>
set -euo pipefail

DEVICE_ID="$1"
OUT_DIR="$2"
BUNDLE_ID="com.bissbilanz.ios"
SETTLE_SECONDS="${SETTLE_SECONDS:-8}"

xcrun simctl status_bar "$DEVICE_ID" override \
  --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
  --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100

# capture <locale> <name> <appearance> <tabs> <landing tab> [deep link] [insights tab]
# APP_MODE (default local; "none" shows the sign-in screen) and SETTINGS_PAGE
# (a SettingsScreenshotRoute, with landing tab "settings") may be set per call.
capture() {
  local locale="$1" name="$2" appearance="$3" tabs="$4" landing="$5" link="${6:-}" insights_tab="${7:-}"
  xcrun simctl ui "$DEVICE_ID" appearance "$appearance"
  xcrun simctl terminate "$DEVICE_ID" "$BUNDLE_ID" 2>/dev/null || true
  local args=(
    -store_screenshots YES
    -app_mode "${APP_MODE:-local}"
    -app_locale "$locale"
    -AppleLanguages "($locale)"
    -AppleLocale "${locale}_CH"
    -selected_tabs "$tabs"
    -landing_tab "$landing"
  )
  if [ -n "$link" ]; then
    args+=(-store_screenshot_link "$link")
  fi
  if [ -n "$insights_tab" ]; then
    args+=(-store_screenshot_insights_tab "$insights_tab")
  fi
  if [ -n "${SETTINGS_PAGE:-}" ]; then
    args+=(-store_screenshot_settings "$SETTINGS_PAGE")
  fi
  xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" "${args[@]}" >/dev/null
  sleep "$SETTLE_SECONDS"
  mkdir -p "$OUT_DIR/$locale"
  local file="$OUT_DIR/$locale/$name.png"
  xcrun simctl io "$DEVICE_ID" screenshot "$file"
  # A blank screen compresses to well under this; a real one never does.
  if [ "$(stat -f%z "$file")" -lt 150000 ]; then
    echo "$locale/$name looks blank, waiting and capturing again" >&2
    sleep "$SETTLE_SECONDS"
    xcrun simctl io "$DEVICE_ID" screenshot "$file"
  fi
}

# The first launch after an install is slow enough to be captured blank, so
# start the app once and throw that launch away.
xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" -store_screenshots YES -app_mode local >/dev/null
sleep 20

for locale in en de; do
  capture "$locale" dashboard light "foods,insights,weight" home
  capture "$locale" dashboard-dark dark "foods,insights,weight" home
  capture "$locale" log-food light "foods,insights,weight" home "bissbilanz://log"
  capture "$locale" foods light "foods,insights,weight" foods
  capture "$locale" insights light "foods,insights,weight" insights "" nutrition
  capture "$locale" insights-dark dark "foods,insights,weight" insights "" nutrition
  capture "$locale" insights-weight light "foods,insights,weight" insights "" weight
  capture "$locale" insights-sleep light "foods,insights,weight" insights "" sleep
  capture "$locale" insights-overview light "foods,insights,weight" insights
  capture "$locale" weight light "foods,insights,weight" weight
  capture "$locale" recipes light "foods,recipes,insights" recipes
  capture "$locale" recipe light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl"
  capture "$locale" food light "foods,insights,weight" foods "bissbilanz://food/demo-food-yogurt"
  capture "$locale" calendar light "foods,calendar,insights" calendar
  capture "$locale" sleep light "foods,sleep,insights" sleep
  capture "$locale" favorites light "foods,favorites,insights" favorites
  # Settings, sign-in and system screens (review captures).
  capture "$locale" settings light "foods,insights,weight" settings
  capture "$locale" settings-dark dark "foods,insights,weight" settings
  SETTINGS_PAGE=scroll-bottom capture "$locale" settings-bottom light "foods,insights,weight" settings
  SETTINGS_PAGE=scroll-center capture "$locale" settings-center-dark dark "foods,insights,weight" settings
  SETTINGS_PAGE=goals capture "$locale" settings-goals light "foods,insights,weight" settings
  SETTINGS_PAGE=reminders capture "$locale" settings-reminders light "foods,insights,weight" settings
  SETTINGS_PAGE=reminder-edit capture "$locale" settings-reminder-edit dark "foods,insights,weight" settings
  SETTINGS_PAGE=tabs capture "$locale" settings-tabs light "foods,insights,weight" settings
  SETTINGS_PAGE=layout capture "$locale" settings-layout dark "foods,insights,weight" settings
  SETTINGS_PAGE=health capture "$locale" settings-health light "foods,insights,weight" settings
  SETTINGS_PAGE=maintenance capture "$locale" settings-maintenance light "foods,insights,weight" settings
  SETTINGS_PAGE=assistant capture "$locale" settings-assistant dark "foods,insights,weight" settings
  SETTINGS_PAGE=nutrients capture "$locale" settings-nutrients light "foods,insights,weight" settings
  SETTINGS_PAGE=chat capture "$locale" settings-chat light "foods,insights,weight" settings
  SETTINGS_PAGE=chat-preview capture "$locale" chat-preview light "foods,insights,weight" settings
  SETTINGS_PAGE=chat-preview capture "$locale" chat-preview-dark dark "foods,insights,weight" settings
  SETTINGS_PAGE=sign-in capture "$locale" sign-in-sheet light "foods,insights,weight" settings
  SETTINGS_PAGE=update-required capture "$locale" update-required light "foods,insights,weight" settings
  SETTINGS_PAGE=store-unavailable capture "$locale" store-unavailable dark "foods,insights,weight" settings
  APP_MODE=none capture "$locale" login light "foods,insights,weight" home
  APP_MODE=none capture "$locale" login-dark dark "foods,insights,weight" home
done

xcrun simctl ui "$DEVICE_ID" appearance light
xcrun simctl status_bar "$DEVICE_ID" clear
