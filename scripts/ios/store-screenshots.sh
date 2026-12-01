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

# capture <locale> <name> <appearance> <tabs> <landing tab> [deep link] [insights tab] [sheet to present]
capture() {
  local locale="$1" name="$2" appearance="$3" tabs="$4" landing="$5" link="${6:-}" insights_tab="${7:-}" present="${8:-}"
  xcrun simctl ui "$DEVICE_ID" appearance "$appearance"
  xcrun simctl terminate "$DEVICE_ID" "$BUNDLE_ID" 2>/dev/null || true
  local args=(
    -store_screenshots YES
    -app_mode local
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
  if [ -n "$present" ]; then
    args+=(-store_screenshot_present "$present")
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
  # Ledger review captures: body tracking and the insights sections (dark variants of the main ones).
  capture "$locale" weight-dark dark "foods,insights,weight" weight
  capture "$locale" sleep-dark dark "foods,sleep,insights" sleep
  capture "$locale" calendar-dark dark "foods,calendar,insights" calendar
  capture "$locale" insights-weight-dark dark "foods,insights,weight" insights "" weight
  # "tab:section:days" opens Insights on a section further down, over 30 days of demo data.
  capture "$locale" insights-nutrition-2 light "foods,insights,weight" insights "" "nutrition:tef:30"
  capture "$locale" insights-nutrition-3 light "foods,insights,weight" insights "" "nutrition:weekday_weekend:30"
  capture "$locale" insights-weight-30 light "foods,insights,weight" insights "" "weight::30"
  capture "$locale" insights-weight-2 light "foods,insights,weight" insights "" "weight:caloric_lag:30"
  capture "$locale" insights-weight-3-dark dark "foods,insights,weight" insights "" "weight:meal_timing_weight:30"
  capture "$locale" insights-sleep-30-dark dark "foods,insights,weight" insights "" "sleep::30"
  capture "$locale" fasting light "foods,fasting,insights" fasting
  capture "$locale" supplements light "foods,supplements,insights" supplements
  capture "$locale" supplements-dark dark "foods,supplements,insights" supplements
  capture "$locale" weight-add light "foods,insights,weight" weight "" "" weight-add
  capture "$locale" sleep-add-dark dark "foods,sleep,insights" sleep "" "" sleep-add
  capture "$locale" supplement-add light "foods,supplements,insights" supplements "" "" supplement-add
  capture "$locale" supplement-history light "foods,supplements,insights" supplements "" "" supplement-history
done

xcrun simctl ui "$DEVICE_ID" appearance light
xcrun simctl status_bar "$DEVICE_ID" clear
