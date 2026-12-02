#!/usr/bin/env bash
# Captures the App Store screenshots from a booted simulator. The app is
# launched once per screen with -store_screenshots YES, which makes a Debug
# build run on an in-memory store filled with invented demo data (see
# StoreScreenshotSeed.swift). The screen is chosen through launch arguments
# and a link handed over at launch, so nothing has to be tapped.
#
# Usage: store-screenshots.sh <simulator udid> <output dir>
#
# By default only the store set is captured. REVIEW=1 captures the
# design-review screens instead (every screen the store set does not show);
# LOCALES limits the run to some languages (default "en de"); SHOTS, a
# space-separated list of shot names, captures only those.
set -euo pipefail

DEVICE_ID="$1"
OUT_DIR="$2"
BUNDLE_ID="com.bissbilanz.ios"
SETTLE_SECONDS="${SETTLE_SECONDS:-8}"
LOCALES="${LOCALES:-en de}"
REVIEW="${REVIEW:-}"
SHOTS="${SHOTS:-}"

# shellcheck source=scripts/ios/simctl-limits.sh
source "$(dirname "$0")/simctl-limits.sh"

apply_status_bar() {
  limited "$SIMCTL_LIMIT" xcrun simctl status_bar "$DEVICE_ID" override \
    --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
    --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100
}

# The first launch after an install or a boot is slow enough to be captured
# blank, so start the app once and throw that launch away.
warm_up() {
  # A failure here only warns: the first capture retries and revives the simulator.
  limited "$LAUNCH_LIMIT" xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" -store_screenshots YES -app_mode local >/dev/null ||
    echo "::warning::the warm-up launch failed or hit its time limit" >&2
  sleep 20
}

# Called by revive_simulator once a rebooted simulator is back.
after_reboot() {
  apply_status_bar || echo "::warning::status bar override failed after the reboot" >&2
  warm_up
}

if ! apply_status_bar; then
  echo "::error::the status bar override failed or hit its time limit" >&2
  exit 1
fi

# capture <locale> <name> <appearance> <tabs> <landing tab> [deep link] [insights tab] [sheet to present]
#
# These may be set per call:
# APP_MODE      default local; "none" shows the sign-in screen
# SETTINGS_PAGE a SettingsScreenshotRoute (a settings page, the goals or
#               reminder editor, the chat preview, the sign-in sheet or a
#               blocking screen); with landing tab "settings"
# LOGGING       a StoreScreenshotLoggingHook screen (the day log, the log and
#               entry forms, the food editor and the other logging screens no
#               link reaches); Favorites opens it over itself
# EXPAND        "date" or "time": the date or time rows start with their
#               picker open
# WIDGETS       a WidgetGalleryPage: the debug widget gallery over the app
capture() {
  local locale="$1" name="$2"
  if [ -n "$SHOTS" ] && [[ " $SHOTS " != *" $name "* ]]; then
    return 0
  fi
  # A timestamp per capture, so a slow or stuck run shows which screen it was on.
  echo "$(date -u +%H:%M:%S) $locale/$name" >&2
  with_retry "$locale/$name" "$DEVICE_ID" "$BUNDLE_ID" capture_once "$@"
}

# One attempt at a capture. Runs as a condition (see with_retry), where set -e
# does not apply, so every step returns on failure itself.
capture_once() {
  local locale="$1" name="$2" appearance="$3" tabs="$4" landing="$5" link="${6:-}" insights_tab="${7:-}" present="${8:-}"
  local status=0
  limited "$SIMCTL_LIMIT" xcrun simctl ui "$DEVICE_ID" appearance "$appearance" || return 1
  # Fails when the app is not running, which is fine; only a hang counts.
  limited "$SIMCTL_LIMIT" xcrun simctl terminate "$DEVICE_ID" "$BUNDLE_ID" 2>/dev/null || status=$?
  [ "$status" -ne 124 ] || return 1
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
  if [ -n "$present" ]; then
    args+=(-store_screenshot_present "$present")
  fi
  if [ -n "${SETTINGS_PAGE:-}" ]; then
    args+=(-store_screenshot_settings "$SETTINGS_PAGE")
  fi
  if [ -n "${LOGGING:-}" ]; then
    args+=(-store_screenshot_g1 "$LOGGING")
  fi
  if [ -n "${EXPAND:-}" ]; then
    args+=(-store_screenshot_expand "$EXPAND")
  fi
  if [ -n "${WIDGETS:-}" ]; then
    args+=(-store_screenshot_widgets "$WIDGETS")
  fi
  limited "$LAUNCH_LIMIT" xcrun simctl launch "$DEVICE_ID" "$BUNDLE_ID" "${args[@]}" >/dev/null || return 1
  sleep "$SETTLE_SECONDS"
  mkdir -p "$OUT_DIR/$locale" || return 1
  local file="$OUT_DIR/$locale/$name.png"
  limited "$SIMCTL_LIMIT" xcrun simctl io "$DEVICE_ID" screenshot "$file" || return 1
  # A blank screen compresses to well under this; a real one never does.
  if [ "$(stat -f%z "$file")" -lt 150000 ]; then
    echo "$locale/$name looks blank, waiting and capturing again" >&2
    sleep "$SETTLE_SECONDS"
    limited "$SIMCTL_LIMIT" xcrun simctl io "$DEVICE_ID" screenshot "$file" || return 1
  fi
}

# capture_logging <locale> <name> <appearance> <screen>
capture_logging() {
  LOGGING="$4" capture "$1" "$2" "$3" "foods,favorites,insights" favorites
}

# capture_widgets <locale> <name> <appearance> <gallery page>
capture_widgets() {
  WIDGETS="$4" capture "$1" "$2" "$3" "foods,insights,weight" home
}

store_set() {
  local locale="$1"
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
}

review_set() {
  local locale="$1"
  # Recipes, cooking mode, the recipe sheets and suggestions. A `sheet` query
  # on the recipe link opens that sheet over the recipe (RecipeDetailView).
  capture "$locale" recipes-dark dark "foods,recipes,insights" recipes
  capture "$locale" recipe-dark dark "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl"
  capture "$locale" recipe-cook light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=cook"
  capture "$locale" recipe-cook-step-dark dark "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=cook-step"
  capture "$locale" recipe-edit light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=edit"
  capture "$locale" recipe-edit-dark dark "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=edit"
  capture "$locale" recipe-log light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=log"
  capture "$locale" recipe-share light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=share"
  capture "$locale" recipe-usage light "foods,recipes,insights" recipes "bissbilanz://recipe/demo-recipe-bowl?sheet=usage"
  capture "$locale" recipe-suggestions light "foods,recipe-suggestions,insights" recipe-suggestions

  # Logging and food screens no link reaches.
  capture_logging "$locale" day-log light day-log
  capture_logging "$locale" day-log-dark dark day-log
  capture_logging "$locale" log-form light log-form
  capture_logging "$locale" log-form-dark dark log-form
  capture_logging "$locale" entry-edit light entry-edit
  capture_logging "$locale" quick-entry light quick-entry
  capture_logging "$locale" ai-meal light ai-meal
  capture_logging "$locale" ai-review light ai-review
  capture_logging "$locale" food-edit light food-edit
  capture_logging "$locale" food-edit-dark dark food-edit
  capture_logging "$locale" food-create light food-create
  capture_logging "$locale" food-merge light food-merge
  capture_logging "$locale" enhance-foods light enhance-foods
  capture_logging "$locale" food-edit-bottom light food-edit-bottom
  capture_logging "$locale" label-sweep light label-sweep
  capture_logging "$locale" nutrition-label light nutrition-label
  capture_logging "$locale" photo-review light photo-review
  capture_logging "$locale" image-crop light image-crop
  # The simulator has no camera: granted, the scanner shows its header and
  # frame over black; revoked, the permission screen.
  xcrun simctl privacy "$DEVICE_ID" grant camera "$BUNDLE_ID" || true
  capture "$locale" scanner light "foods,insights,weight" home "bissbilanz://scan"
  xcrun simctl privacy "$DEVICE_ID" revoke camera "$BUNDLE_ID" || true
  capture "$locale" scanner-denied light "foods,insights,weight" home "bissbilanz://scan"

  # Body tracking and the insights sections (dark variants of the main ones).
  capture "$locale" weight-dark dark "foods,insights,weight" weight
  capture "$locale" sleep-dark dark "foods,sleep,insights" sleep
  capture "$locale" calendar-dark dark "foods,calendar,insights" calendar
  capture "$locale" insights-weight-dark dark "foods,insights,weight" insights "" weight
  # "tab:section:days" opens Insights on a section further down, over 30 days of demo data.
  capture "$locale" insights-omega light "foods,insights,weight" insights "" "nutrition:omega_ratio:30"
  capture "$locale" insights-omega-dark dark "foods,insights,weight" insights "" "nutrition:omega_ratio:30"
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

  # Settings, the chat and the sign-in screen.
  capture "$locale" settings light "foods,insights,weight" settings
  capture "$locale" settings-dark dark "foods,insights,weight" settings
  SETTINGS_PAGE=scroll-bottom capture "$locale" settings-bottom light "foods,insights,weight" settings
  SETTINGS_PAGE=goals capture "$locale" settings-goals light "foods,insights,weight" settings
  SETTINGS_PAGE=reminders capture "$locale" settings-reminders light "foods,insights,weight" settings
  SETTINGS_PAGE=reminder-edit capture "$locale" settings-reminder-edit dark "foods,insights,weight" settings
  SETTINGS_PAGE=tabs capture "$locale" settings-tabs light "foods,insights,weight" settings
  SETTINGS_PAGE=chat-preview capture "$locale" chat-preview light "foods,insights,weight" settings
  SETTINGS_PAGE=chat-preview capture "$locale" chat-preview-dark dark "foods,insights,weight" settings
  APP_MODE=none capture "$locale" login light "foods,insights,weight" home
  APP_MODE=none capture "$locale" login-dark dark "foods,insights,weight" home

  # Screens pushed inside a tab (back button, content and bottom bars above
  # the tab bar), open pickers and the dark editors.
  SETTINGS_PAGE=insights capture "$locale" pushed-insights light "foods,weight,sleep" settings
  SETTINGS_PAGE=insights capture "$locale" pushed-insights-end light "foods,weight,sleep" settings "" "nutrition:weekday_weekend:30"
  SETTINGS_PAGE=foods capture "$locale" pushed-foods light "insights,weight,sleep" settings
  SETTINGS_PAGE=fasting capture "$locale" pushed-fasting light "foods,insights,weight" settings
  SETTINGS_PAGE=food capture "$locale" pushed-food light "foods,insights,weight" settings
  SETTINGS_PAGE=food capture "$locale" pushed-food-dark dark "foods,insights,weight" settings
  EXPAND=date capture_logging "$locale" log-form-date light log-form
  EXPAND=time SETTINGS_PAGE=reminder-edit capture "$locale" reminder-time dark "foods,insights,weight" settings
  capture_logging "$locale" entry-edit-dark dark entry-edit
  capture_logging "$locale" quick-entry-dark dark quick-entry

  # The Home Screen and Lock Screen widgets and the fasting Live Activity,
  # from the debug widget gallery (WidgetGallery.swift).
  capture_widgets "$locale" widgets-small light small
  capture_widgets "$locale" widgets-small-dark dark small
  capture_widgets "$locale" widgets-medium light medium
  capture_widgets "$locale" widgets-medium-dark dark medium
  capture_widgets "$locale" widgets-large light large
  capture_widgets "$locale" widgets-large-dark dark large
  capture_widgets "$locale" widgets-lock dark lock
  capture_widgets "$locale" widgets-activity light activity
  capture_widgets "$locale" widgets-activity-dark dark activity

  # Insight windows and rough estimates: every analytics tab at 7 and at 30
  # days, from the top and scrolled to a section further down.
  local days
  for days in 7 30; do
    capture "$locale" "insights-nutrition-${days}d" light "foods,insights,weight" insights "" "nutrition::$days"
    capture "$locale" "insights-nutrition-${days}d-2" light "foods,insights,weight" insights "" "nutrition:tef:$days"
    capture "$locale" "insights-nutrition-${days}d-3" light "foods,insights,weight" insights "" "nutrition:weekday_weekend:$days"
    capture "$locale" "insights-weight-${days}d" light "foods,insights,weight" insights "" "weight::$days"
    capture "$locale" "insights-weight-${days}d-2" light "foods,insights,weight" insights "" "weight:caloric_lag:$days"
    capture "$locale" "insights-weight-${days}d-3" light "foods,insights,weight" insights "" "weight:meal_timing_weight:$days"
    capture "$locale" "insights-sleep-${days}d" light "foods,insights,weight" insights "" "sleep::$days"
    capture "$locale" "insights-sleep-${days}d-2" light "foods,insights,weight" insights "" "sleep:caffeine_sleep:$days"
  done
}

warm_up

for locale in $LOCALES; do
  if [ -n "$REVIEW" ]; then
    review_set "$locale"
  else
    store_set "$locale"
  fi
done

limited "$SIMCTL_LIMIT" xcrun simctl ui "$DEVICE_ID" appearance light || true
limited "$SIMCTL_LIMIT" xcrun simctl status_bar "$DEVICE_ID" clear || true
