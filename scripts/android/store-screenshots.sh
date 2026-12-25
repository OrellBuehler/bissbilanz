#!/usr/bin/env bash
# Captures the Play Store phone screenshots from a booted emulator. The Debug app is
# launched once per screen with `--es store_screenshot <screen>`, which makes it run in
# Local mode on invented demo data (see StoreScreenshotSeed.kt) and open that screen, so
# nothing has to be tapped. A capture is only taken once the screen shows text that proves
# it is rendered (and no progress indicator); a blank or half-loaded capture is retried.
#
# Usage: store-screenshots.sh <output dir>
# Needs: adb with exactly one emulator running and the Debug APK installed.
# REVIEW_SHOTS=1 also captures more screens into <output dir>/<locale>/review/ for design
# review; they are not store screenshots. REVIEW_PART=a|b captures one half of them,
# REVIEW_ONLY=1 leaves out the store set, LOCALES picks the languages (default "en de"),
# ONLY limits the run to the named shots (e.g. "review/widgets-today review/widgets-today-dark").
set -euo pipefail

OUT_DIR="$1"
PKG="com.bissbilanz.android"
ACTIVITY="$PKG/.MainActivity"
TAG="StoreScreenshots"
WIDTH=1080
HEIGHT=1920
DENSITY=420
SETTLE_SECONDS="${SETTLE_SECONDS:-2}"
READY_TIMEOUT="${READY_TIMEOUT:-45}"
ATTEMPTS="${ATTEMPTS:-3}"
# A blank or half-loaded 1080x1920 screen compresses to far less than any real one.
MIN_PNG_BYTES=40000

WORK_DIR="$(mktemp -d)"

log() { echo "[store-screenshots] $*" >&2; }

adb_sh() { adb shell "$@" | tr -d '\r'; }

wait_for_boot() {
  adb wait-for-device
  until [ "$(adb_sh getprop sys.boot_completed)" = "1" ]; do sleep 2; done
}

prepare_device() {
  wait_for_boot
  adb shell input keyevent 82 || true
  adb shell wm dismiss-keyguard || true
  adb shell wm size "${WIDTH}x${HEIGHT}"
  adb shell wm density "$DENSITY"
  # Gesture navigation, like current phones, instead of the three buttons.
  adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural || true
  adb shell settings put global window_animation_scale 0
  adb shell settings put global transition_animation_scale 0
  adb shell settings put global animator_duration_scale 0
  adb shell settings put secure show_ime_with_hard_keyboard 0
  # Offline, so the food search only lists the demo foods and never real Open Food Facts products.
  adb shell svc wifi disable || true
  adb shell svc data disable || true
  adb shell cmd uimode night no
  # A new display size or a night mode switch can rebuild System UI, which drops demo
  # mode, so it is switched on last, after things have settled.
  sleep 5
  adb shell settings put global sysui_demo_allowed 1
  demo_mode_on
}

# Fixed clock, full battery, wifi only, no notification icons. Sent again after every night
# mode switch and at the start of each language: System UI can drop demo mode when it
# rebuilds, or miss the first commands while it is still starting.
demo_mode_on() {
  sleep 1
  demo_cmd enter
  demo_cmd clock -e hhmm 0941
  demo_cmd battery -e level 100 -e plugged false
  demo_cmd network -e wifi show -e level 4 -e fully true
  demo_cmd network -e mobile hide
  demo_cmd notifications -e visible false
  demo_cmd status -e volume hide -e bluetooth hide
  sleep 1
}

# set_night yes|no: switches the emulator's night mode and puts demo mode back.
set_night() {
  adb shell cmd uimode night "$1"
  demo_mode_on
}

demo_cmd() {
  local command="$1"
  shift
  adb shell am broadcast -a com.android.systemui.demo -e command "$command" "$@" >/dev/null
}

restore_device() {
  demo_cmd exit || true
  adb shell svc wifi enable || true
  adb shell cmd uimode night no || true
  adb shell wm size reset || true
  adb shell wm density reset || true
}
trap 'restore_device; rm -rf "$WORK_DIR"' EXIT

# The app's own language setting, read when the activity is created. Written with the
# app's identity (the Debug build is debuggable), because nothing in the app can set it
# before its first frame.
set_language() {
  local tag="$1"
  cat >"$WORK_DIR/app_language.xml" <<EOF
<?xml version='1.0' encoding='utf-8' standalone='yes' ?>
<map>
    <string name="language_tag">$tag</string>
</map>
EOF
  adb push "$WORK_DIR/app_language.xml" /data/local/tmp/app_language.xml >/dev/null
  adb shell run-as "$PKG" mkdir -p shared_prefs
  adb shell run-as "$PKG" cp /data/local/tmp/app_language.xml shared_prefs/app_language.xml
}

# Wipes the app, so the next launch seeds the demo data again in the new language.
reset_app() {
  adb shell am force-stop "$PKG"
  adb shell pm clear "$PKG" >/dev/null
  set_language "$1"
}

# launch <screen> [insights tab]; returns once the app has logged that the screen is requested.
launch() {
  local screen="$1" insights_tab="${2:-}" timeout="${3:-$READY_TIMEOUT}"
  local args=(--es store_screenshot "$screen")
  if [ -n "$insights_tab" ]; then
    args+=(--es store_screenshot_insights_tab "$insights_tab")
  fi
  if [ -n "${LAUNCH_QUERY:-}" ]; then
    args+=(--es store_screenshot_query "$LAUNCH_QUERY")
  fi
  adb logcat -c
  adb shell am force-stop "$PKG"
  adb shell am start -W -n "$ACTIVITY" "${args[@]}" >/dev/null
  local waited=0 logs
  while true; do
    logs="$(adb logcat -d -s "$TAG:I")"
    if grep -q "ready $screen" <<<"$logs"; then
      return 0
    fi
    if grep -q "failed $screen" <<<"$logs"; then
      echo "$logs" >&2
      return 1
    fi
    sleep 1
    waited=$((waited + 1))
    if [ "$waited" -ge "$timeout" ]; then
      log "timed out waiting for $screen to be ready"
      return 1
    fi
  done
}

# The accessibility tree of the screen, or nothing when the UI never goes idle.
dump_ui() {
  adb shell uiautomator dump /sdcard/store-screenshot-ui.xml >"$WORK_DIR/dump.log" 2>&1 || return 1
  adb exec-out cat /sdcard/store-screenshot-ui.xml
}

# wait_for_text <timeout> <text>...; true once one of the texts is on screen and no
# progress indicator is. A bar with a description, such as Today's calorie bar, is content.
wait_for_text() {
  local timeout="$1"
  shift
  local waited=0 ui text
  while [ "$waited" -lt "$timeout" ]; do
    if ui="$(dump_ui)"; then
      if ! grep -qE 'class="android.widget.ProgressBar"[^>]*content-desc=""' <<<"$ui"; then
        for text in "$@"; do
          if grep -qF "$text" <<<"$ui"; then
            return 0
          fi
        done
      fi
    fi
    sleep 1
    waited=$((waited + 1))
  done
  return 1
}

# True when a system dialog (crash, ANR, permission) is in front of the app.
system_dialog_showing() {
  local ui
  ui="$(dump_ui)" || return 1
  grep -qE 'package="(com.android.systemui|android)"[^>]*text="[^"]*(isn.t responding|keeps stopping|Allow)' <<<"$ui" ||
    grep -qE 'resource-id="android:id/(alertTitle|aerr_close|button1)"' <<<"$ui"
}

# Keeps what the screen looked like when an attempt failed, next to the screenshots.
save_debug() {
  local locale="$1" name="$2" attempt="$3"
  local dir="$OUT_DIR/failed"
  # A review shot's name holds a folder ("review/food"), so make that one too.
  mkdir -p "$(dirname "$dir/$locale-$name")"
  adb exec-out screencap -p >"$dir/$locale-$name-$attempt.png" || true
  dump_ui >"$dir/$locale-$name-$attempt.xml" || true
  cp "$WORK_DIR/dump.log" "$dir/$locale-$name-$attempt.dump.log" || true
}

png_size() {
  local file="$1"
  local w h
  read -r w h < <(od -An -tu1 -j16 -N8 "$file" | awk '{print $1*16777216+$2*65536+$3*256+$4, $5*16777216+$6*65536+$7*256+$8}')
  echo "${w}x${h}"
}

# shoot <locale> <name> <screen> <insights tab or ""> <ready texts, | separated> [after script]
# Launches the screen, waits until it is rendered, optionally runs a step (typing, scrolling)
# and waits for its result, then takes the capture and checks it.
shoot() {
  local locale="$1" name="$2" screen="$3" insights_tab="$4" ready="$5" after="${6:-}" after_ready="${7:-}"
  if [ -n "${ONLY:-}" ] && [[ " $ONLY " != *" $name "* ]]; then
    return 0
  fi
  local file="$OUT_DIR/$locale/$name.png"
  local attempt texts
  mkdir -p "$(dirname "$file")"
  for attempt in $(seq 1 "$ATTEMPTS"); do
    log "$locale/$name (attempt $attempt)"
    if ! launch "$screen" "$insights_tab"; then
      continue
    fi
    IFS='|' read -r -a texts <<<"$ready"
    if ! wait_for_text 30 "${texts[@]}"; then
      log "$locale/$name: screen never showed '$ready'"
      save_debug "$locale" "$name" "$attempt"
      continue
    fi
    if [ -n "$after" ]; then
      sleep "$SETTLE_SECONDS"
      $after
      IFS='|' read -r -a texts <<<"$after_ready"
      if ! wait_for_text 20 "${texts[@]}"; then
        log "$locale/$name: step never showed '$after_ready'"
        save_debug "$locale" "$name" "$attempt"
        continue
      fi
    fi
    # System UI drops demo mode now and then (more often early in a run), which shows the
    # real clock and notification icons; it is put back before every capture.
    demo_mode_on
    if system_dialog_showing; then
      log "$locale/$name: a system dialog is showing"
      continue
    fi
    adb exec-out screencap -p >"$file"
    local bytes
    bytes="$(stat -c%s "$file")"
    if [ "$bytes" -lt "$MIN_PNG_BYTES" ]; then
      log "$locale/$name looks blank ($bytes bytes), capturing again"
      continue
    fi
    # Still rendered after the capture: nothing finished loading in the meantime.
    if ! wait_for_text 5 "${texts[@]}"; then
      log "$locale/$name changed while it was captured"
      continue
    fi
    log "$locale/$name ok ($bytes bytes, $(png_size "$file"))"
    return 0
  done
  log "$locale/$name FAILED after $ATTEMPTS attempts"
  return 1
}

# Scrolls the food detail down to its nutrient ledgers. Starts above the bottom bar with the
# stepper and log button, which would swallow the drag.
scroll_to_nutrients() {
  adb shell input swipe 540 1500 540 200 1800
}

# --- Review shots: settings, account, sync and tools (Ledger group 3) ---------------------
# g3_scroll <n>: n slow swipes up in the left gutter, clear of the goal sliders.
g3_scroll() {
  local i
  for i in $(seq 1 "$1"); do
    adb shell input swipe 30 1700 30 250 1500
    sleep 1
  done
}

# g3_tap <label>...: taps the centre of the first node whose text or content-desc starts with
# the label, one label after another (a sheet, then a row inside it).
g3_tap() {
  local label ui bounds x1 y1 x2 y2
  for label in "$@"; do
    ui="$(dump_ui)" || return 1
    bounds="$(grep -oE "(text|content-desc)=\"$label[^\"]*\"[^>]*bounds=\"\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]\"" <<<"$ui" |
      head -1 | grep -oE '\[[0-9]+,[0-9]+\]\[[0-9]+,[0-9]+\]')" || return 1
    read -r x1 y1 x2 y2 < <(tr '[],' '   ' <<<"$bounds")
    adb shell input tap $(((x1 + x2) / 2)) $(((y1 + y2) / 2))
    sleep 2
  done
}

g3_texts() {
  if [ "$1" = "en" ]; then
    g3_goals="DAILY GOALS"; g3_personal="PERSONALIZATION"; g3_privacy="Privacy policy"
    g3_sign_in="Sign in to sync"; g3_providers="Choose sign-in method"
    g3_reminders="Reminders"; g3_add="Add reminder"; g3_kind="Remind me to"; g3_time="Time"
    g3_save="Save"; g3_every_day="Every day"; g3_layout="Dashboard layout"; g3_calculate="Calculate"
    g3_connect="Connect an assistant"; g3_package="Choose package file"
    g3_login="Continue with Infomaniak"; g3_update="Update now"
  else
    g3_goals="TAGESZIELE"; g3_personal="PERSONALISIERUNG"; g3_privacy="Datenschutzerklärung"
    g3_sign_in="Zum Synchronisieren anmelden"; g3_providers="Anmeldemethode wählen"
    g3_reminders="Erinnerungen"; g3_add="Erinnerung hinzufügen"; g3_kind="Erinnere mich an"; g3_time="Uhrzeit"
    g3_save="Speichern"; g3_every_day="Jeden Tag"; g3_layout="Dashboard-Layout"; g3_calculate="Berechnen"
    g3_connect="KI-Assistent verbinden"; g3_package="Paketdatei wählen"
    g3_login="Mit Infomaniak fortfahren"; g3_update="Jetzt aktualisieren"
  fi
}

g3_review_light() {
  local locale="$1"
  g3_texts "$locale"
  shoot "$locale" review/settings-goals settings "" "$settings_ready" g3_scroll_goals "$g3_goals" || failed=1
  shoot "$locale" review/settings-personal settings "" "$settings_ready" g3_scroll_personal "$g3_personal" || failed=1
  shoot "$locale" review/settings-end settings "" "$settings_ready" g3_scroll_end "$g3_privacy" || failed=1
  shoot "$locale" review/settings-sign-in settings "" "$settings_ready" g3_sign_in_dialog "$g3_providers" || failed=1
  shoot "$locale" review/reminder-sheet reminders "" "$g3_reminders" g3_open_sheet "$g3_kind" || failed=1
  shoot "$locale" review/reminder-time-picker reminders "" "$g3_reminders" g3_time_picker "OK" || failed=1
  shoot "$locale" review/reminders reminders "" "$g3_reminders" g3_add_reminder "$g3_every_day" || failed=1
  shoot "$locale" review/dashboard-layout dashboard-layout "" "$g3_layout" || failed=1
  shoot "$locale" review/maintenance maintenance "" "$g3_calculate" || failed=1
  shoot "$locale" review/health health "" "Health Connect" || failed=1
  shoot "$locale" review/connect-assistant connect-claude "" "$g3_connect" || failed=1
  shoot "$locale" review/package-import food-package-import "" "$g3_package" || failed=1
  shoot "$locale" review/update-required update-required "" "$g3_update" || failed=1
  # Last: it clears the app mode, which the next launch sets back to Local.
  shoot "$locale" review/login login "" "$g3_login" || failed=1
}

g3_review_dark() {
  local locale="$1"
  g3_texts "$locale"
  shoot "$locale" review/settings-dark settings "" "$settings_ready" || failed=1
  shoot "$locale" review/settings-goals-dark settings "" "$settings_ready" g3_scroll_goals "$g3_goals" || failed=1
  shoot "$locale" review/reminder-sheet-dark reminders "" "$g3_reminders" g3_open_sheet "$g3_kind" || failed=1
  shoot "$locale" review/login-dark login "" "$g3_login" || failed=1
}

g3_scroll_goals() { g3_scroll 1; }
g3_scroll_personal() {
  g3_scroll 2
  adb shell input swipe 30 1500 30 700 1500
  sleep 1
}
g3_scroll_end() { g3_scroll 12; }

g3_open_sheet() {
  g3_tap "$g3_add"
}

g3_sign_in_dialog() {
  g3_scroll 12
  g3_tap "$g3_sign_in"
}

g3_time_picker() {
  g3_tap "$g3_add" "$g3_time"
}

# Saves the default reminder from the sheet, so the list has a row to show.
g3_add_reminder() {
  g3_tap "$g3_add" "$g3_save"
}
# --- end of group 3 review shots -----------------------------------------------------------

# Foods and recipes (Ledger group 1): scroll a form sheet's content, page cooking mode on.
scroll_sheet() {
  adb shell input swipe 540 1450 540 450 1500
}

scroll_sheet_twice() {
  scroll_sheet
  sleep 1
  scroll_sheet
}

next_cook_page() {
  adb shell input swipe 900 1000 150 1000 300
}

# Scrolls a detail screen from inside its content, above the bottom action bar.
scroll_detail() {
  adb shell input swipe 540 1450 540 250 1500
}

# Scrolls the Nutrition tab of Insights until the omega card, the second section, sits near
# the top with all of its rows and notes on screen.
scroll_to_omega() {
  adb shell input swipe 540 1550 540 750 1500
}

# The log sheet's Date and Time rows, where the 1080x1920 capture draws them.
tap_log_date() {
  adb shell input tap 540 1180
}

tap_log_time() {
  adb shell input tap 540 1308
}

# --- The store set and the review shots, per locale ----------------------------------------
# REVIEW_SHOTS=1 adds the review shots; REVIEW_PART=a or b takes only one half of them (the
# workflow runs the halves side by side), REVIEW_ONLY=1 skips the store set.
review_part() {
  [ -n "${REVIEW_SHOTS:-}" ] && { [ -z "${REVIEW_PART:-}" ] || [ "$REVIEW_PART" = "$1" ]; }
}

store_light() {
  shoot "$locale" dashboard home "" "$breakfast" || failed=1
  LAUNCH_QUERY="$SEARCH_QUERY"
  shoot "$locale" log-food log-food "" "$log_food_result" || failed=1
  LAUNCH_QUERY=""
  shoot "$locale" foods foods "" "$foods_ready" || failed=1
  shoot "$locale" weight weight "" "$weight_ready" || failed=1
  shoot "$locale" recipe recipe "" "$recipe_ready" || failed=1
  shoot "$locale" nutrients nutrients "" "$nutrients_ready" scroll_to_nutrients "$vitamins" || failed=1
}

store_dark() {
  shoot "$locale" dashboard-dark home "" "$breakfast" || failed=1
  shoot "$locale" insights-dark insights overview "$insights_ready" || failed=1
}

review_base() {
  shoot "$locale" review/food nutrients "" "$nutrients_ready" || failed=1
  shoot "$locale" review/insights-nutrition insights nutrition "$nutrition_tab" || failed=1
  shoot "$locale" review/insights-omega insights nutrition "$nutrition_tab" scroll_to_omega "$omega_ready" || failed=1
  shoot "$locale" review/settings settings "" "$settings_ready" || failed=1
  shoot "$locale" review/favorites favorites "" "$favorites_ready" || failed=1
  shoot "$locale" review/recipes recipes "" "$recipes_ready" || failed=1
}

# Diary and body tracking (Ledger group 2).
review_g2_light() {
  shoot "$locale" review/daylog daylog "" "$g2_daylog" || failed=1
  shoot "$locale" review/entry-edit entry-edit "" "$g2_entry" || failed=1
  shoot "$locale" review/weight-log weight-log "" "$g2_weight_log" || failed=1
  shoot "$locale" review/sleep sleep "" "$g2_sleep" || failed=1
  shoot "$locale" review/sleep-log sleep-log "" "$g2_sleep_log" || failed=1
  shoot "$locale" review/fasting fasting "" "$g2_fasting" || failed=1
  shoot "$locale" review/fasting-start fasting-start "" "$g2_fasting_start" || failed=1
  shoot "$locale" review/supplements supplements "" "$g2_supplements" || failed=1
  shoot "$locale" review/supplement-add supplement-add "" "$g2_supplement_add" || failed=1
  shoot "$locale" review/supplement-history supplement-history "" "$g2_supplement_history" || failed=1
  shoot "$locale" review/history-date-picker history-from "" "$g2_dialog" || failed=1
  shoot "$locale" review/recipe-suggestions recipe-suggestions "" "$g2_suggestions" || failed=1
  shoot "$locale" review/calendar calendar-previous "" "$g2_calendar" || failed=1
}

# Foods and recipes (Ledger group 1): the forms, the log sheet and cooking mode.
review_g1_light() {
  shoot "$locale" review/food-edit food-edit "" "$food_edit_ready" || failed=1
  shoot "$locale" review/recipe-edit recipe-edit "" "$recipe_edit_ready" || failed=1
  shoot "$locale" review/recipe-log recipe-log "" "$details_ready" || failed=1
  shoot "$locale" review/recipe-cook recipe-cook "" "$cook_ready" || failed=1
  shoot "$locale" review/recipe-cook-step recipe-cook "" "$cook_ready" next_cook_page "$cook_step_ready" || failed=1
  shoot "$locale" review/recipe-ledgers recipe "" "$recipe_ready" scroll_detail "$whole_recipe_ready" || failed=1
  shoot "$locale" review/food-edit-macros food-edit "" "$food_edit_ready" scroll_sheet "$calories_field_ready" || failed=1
  shoot "$locale" review/recipe-edit-ingredients recipe-edit "" "$recipe_edit_ready" scroll_sheet "$ingredient_ready" || failed=1
  shoot "$locale" review/recipe-edit-steps recipe-edit "" "$recipe_edit_ready" scroll_sheet_twice "$step_ready" || failed=1
  shoot "$locale" review/food-picker recipe-picker "" "$picker_ready" || failed=1
  shoot "$locale" review/recipe-source recipe-source "" "$source_ready" || failed=1
  shoot "$locale" review/food-export food-export "" "$export_ready" || failed=1
  shoot "$locale" review/recipe-delete recipe-delete "" "$delete_ready" || failed=1
  shoot "$locale" review/log-date-picker recipe-log "" "$details_ready" tap_log_date 'text="OK"' || failed=1
  shoot "$locale" review/log-time-picker recipe-log "" "$details_ready" tap_log_time 'text="OK"' || failed=1
}

# Screens the groups did not capture: the assistant, AI tasks and the food tools.
review_extra() {
  local chat tasks pending dupes enhance
  if [ "$locale" = "en" ]; then
    chat="Assistant"; tasks="AI Tasks"; pending="Pending changes"; dupes="Duplicate foods"; enhance="Enhance foods"
  else
    chat="Assistent"; tasks="KI-Aufgaben"; pending="Ausstehende Änderungen"; dupes="Doppelte Lebensmittel"; enhance="Lebensmittel anreichern"
  fi
  # Empty states in Local mode: mostly blank ground, under the usual blank-capture threshold.
  MIN_PNG_BYTES=20000 shoot "$locale" review/chat chat "" "$chat" || failed=1
  MIN_PNG_BYTES=20000 shoot "$locale" review/ai-tasks ai-tasks "" "$tasks" || failed=1
  MIN_PNG_BYTES=20000 shoot "$locale" review/pending-sync pending-sync "" "$pending" || failed=1
  MIN_PNG_BYTES=20000 shoot "$locale" review/food-duplicates food-duplicates "" "$dupes" || failed=1
  MIN_PNG_BYTES=20000 shoot "$locale" review/enhance-foods enhance-foods "" "$enhance" || failed=1
  # Log food's header menu, and the quick entry sheet it opens.
  if [ "$locale" = "en" ]; then
    log_tab="All foods"; log_more="More ways to log"; log_quick="Quick entry"; quick_ready="Calories (kcal)"
  else
    log_tab="Alle Lebensmittel"; log_more="Weitere Wege zum Erfassen"; log_quick="Schnelleintrag"; quick_ready="Kalorien (kcal)"
  fi
  shoot "$locale" review/log-food-menu log-food "" "$log_tab" log_food_menu "$log_quick" || failed=1
  shoot "$locale" review/quick-entry log-food "" "$log_tab" log_food_quick "$quick_ready" || failed=1
}

log_food_menu() { g3_tap "$log_more"; }
log_food_quick() { g3_tap "$log_more" "$log_quick"; }

# --- Review shots: home-screen widgets ------------------------------------------------------
# The Debug build's WidgetGalleryActivity draws the widgets from the RemoteViews Glance makes
# (the demo day for the data widgets, fixed data for the other states) and the picker
# previews, on a grey backdrop. It opens over the dashboard, so the demo data is seeded first.
widget_gallery() { adb shell am start -n "$PKG/.widget.WidgetGalleryActivity" --es page "$1" >/dev/null; }
widgets_today() { widget_gallery today; }
widgets_more() { widget_gallery more; }
widgets_logging() { widget_gallery logging; }
widgets_previews() { widget_gallery previews; }
widgets_previews2() { widget_gallery previews2; }

# Each page waits for its first caption (the UI dump only lists what is on screen).
review_widgets() {
  local suffix="${1:-}"
  shoot "$locale" "review/widgets-today$suffix" home "" "$breakfast" widgets_today "Day overview 330x390" || failed=1
  shoot "$locale" "review/widgets-more$suffix" home "" "$breakfast" widgets_more "Macros 330x170" || failed=1
  shoot "$locale" "review/widgets-logging$suffix" home "" "$breakfast" widgets_logging "Quick add 200x120" || failed=1
  shoot "$locale" "review/widgets-previews$suffix" home "" "$breakfast" widgets_previews "Preview: Day overview" || failed=1
  shoot "$locale" "review/widgets-previews2$suffix" home "" "$breakfast" widgets_previews2 "Preview: Quick add" || failed=1
}
# --- end of widget review shots ---------------------------------------------------------------

review_dark() {
  LAUNCH_QUERY="$SEARCH_QUERY"
  shoot "$locale" review/log-food-dark log-food "" "$log_food_result" || failed=1
  LAUNCH_QUERY=""
  shoot "$locale" review/food-dark nutrients "" "$nutrients_ready" || failed=1
  shoot "$locale" review/insights-nutrition-dark insights nutrition "$nutrition_tab" || failed=1
  shoot "$locale" review/insights-omega-dark insights nutrition "$nutrition_tab" scroll_to_omega "$omega_ready" || failed=1
  shoot "$locale" review/daylog-dark daylog "" "$g2_daylog" || failed=1
  shoot "$locale" review/weight-dark weight "" "$weight_ready" || failed=1
  shoot "$locale" review/sleep-dark sleep "" "$g2_sleep" || failed=1
  shoot "$locale" review/fasting-dark fasting "" "$g2_fasting" || failed=1
  shoot "$locale" review/fasting-start-dark fasting-start "" "$g2_fasting_start" || failed=1
  g3_review_dark "$locale"
  shoot "$locale" review/foods-dark foods "" "$foods_ready" || failed=1
  shoot "$locale" review/recipe-dark recipe "" "$recipe_ready" || failed=1
  shoot "$locale" review/food-edit-dark food-edit "" "$food_edit_ready" || failed=1
  shoot "$locale" review/recipe-delete-dark recipe-delete "" "$delete_ready" || failed=1
}

# scroll_pages <n>: n slow 1400px swipes between the top bar and the tab bar, about a screen
# each, slow enough not to fling.
scroll_pages() {
  local i
  for i in $(seq 1 "$1"); do
    adb shell input swipe 540 1550 540 150 1500
    sleep 1
  done
}

# g4_pages <tab> <ready text> <pages>: the top of an Insights tab, then each page below it.
# After a scroll the top bar title proves the screen is still there.
g4_pages() {
  local tab="$1" ready="$2" pages="$3" page
  shoot "$locale" "review/insights-$tab" insights "$tab" "$ready" || failed=1
  for page in $(seq 1 "$pages"); do
    shoot "$locale" "review/insights-$tab-$page" insights "$tab" "$ready" "scroll_pages $page" "$g4_title" || failed=1
  done
}

# Expects night mode on; leaves it off. The assistant only shows its account notice in Local
# mode, so it has no shot.
review_g4() {
  shoot "$locale" review/insights-overview-dark-2 insights overview "$g4_trends" "scroll_pages 2" "$g4_title" || failed=1
  shoot "$locale" review/insights-weight-dark insights weight "$g4_weight" || failed=1
  shoot "$locale" review/insights-sleep-dark insights sleep "$g4_sleep" || failed=1
  set_night no
  g4_pages overview "$g4_trends" 3
  g4_pages weight "$g4_weight" 3
  g4_pages sleep "$g4_sleep" 2
}

# --- Review shots: insight windows and rough estimates per range ---------------------------
# range_pages <days> <tab> <ready text> <pages>: an Insights tab at a given range, then each
# page below it ("review/insights-weight-7d", "review/insights-weight-7d-1", ...).
range_pages() {
  local days="$1" tab="$2" ready="$3" pages="$4" page
  shoot "$locale" "review/insights-$tab-${days}d" insights "$tab:$days" "$ready" || failed=1
  for page in $(seq 1 "$pages"); do
    shoot "$locale" "review/insights-$tab-${days}d-$page" insights "$tab:$days" "$ready" "scroll_pages $page" "$g4_title" || failed=1
  done
}

# Light mode. Every analytics tab at 7 and at 30 days.
review_ranges() {
  local days
  for days in 7 30; do
    range_pages "$days" nutrition "$nutrition_tab" 5
    range_pages "$days" weight "$g4_weight" 3
    range_pages "$days" sleep "$g4_sleep" 2
  done
}
# --- end of the insight window review shots ------------------------------------------------

prepare_device
failed=0

for locale in ${LOCALES:-en de}; do
  if [ "$locale" = "en" ]; then
    # Meal names are section headers, which are set in capitals.
    breakfast="BREAKFAST"
    log_food_result="Basmati rice"
    foods_ready="Almonds"
    insights_ready="Overview"
    weight_ready="Weight trend chart"
    nutrients_ready="Salmon fillet"
    vitamins="VITAMINS"
    recipe_ready="Start cooking"
    SEARCH_QUERY="rice"
    nutrition_tab="Nutrition"
    # The omega card's notes, which only show once the card is scrolled fully into view.
    omega_ready="Sources: FAO/WHO 2010"
    settings_ready="Settings"
    favorites_ready="Favorites"
    recipes_ready="Recipes"
    # Foods and recipes (Ledger group 1); section headers are set in capitals.
    food_edit_ready="Edit Food"
    recipe_edit_ready="Edit Recipe"
    details_ready="DETAILS"
    cook_ready="Next"
    cook_step_ready="Step 1 of 3"
    whole_recipe_ready="WHOLE RECIPE"
    calories_field_ready="Calories (kcal) *"
    ingredient_ready="Rolled oats"
    step_ready="STEP 1"
    picker_ready="Add Ingredient"
    source_ready="Search recipes"
    export_ready="Export and share"
    delete_ready="Delete Recipe"
  else
    breakfast="FRÜHSTÜCK"
    log_food_result="Basmatireis"
    foods_ready="Apfel"
    insights_ready="Übersicht"
    weight_ready="Diagramm des Gewichtsverlaufs"
    nutrients_ready="Lachsfilet"
    vitamins="VITAMINE"
    recipe_ready="Kochen starten"
    SEARCH_QUERY="reis"
    nutrition_tab="Ernährung"
    omega_ready="Quellen: FAO/WHO 2010"
    settings_ready="Einstellungen"
    favorites_ready="Favoriten"
    recipes_ready="Rezepte"
    food_edit_ready="Lebensmittel bearbeiten"
    recipe_edit_ready="Rezept bearbeiten"
    details_ready="DETAILS"
    cook_ready="Weiter"
    cook_step_ready="Schritt 1 von 3"
    whole_recipe_ready="GANZES REZEPT"
    calories_field_ready="Kalorien (kcal) *"
    ingredient_ready="Haferflocken"
    step_ready="SCHRITT 1"
    picker_ready="Zutat hinzufügen"
    source_ready="Rezepte suchen"
    export_ready="Exportieren und teilen"
    delete_ready="Rezept löschen"
  fi

  # Diary and body tracking (Ledger G2). Ready texts are ones only that screen shows;
  # content descriptions count too, since the whole accessibility dump is searched.
  if [ "$locale" = "en" ]; then
    g2_daylog="Quick add"
    g2_entry="EDIT ENTRY"
    g2_weight_log="Log Weight"
    g2_sleep="LAST NIGHT"
    g2_sleep_log="Wake-ups"
    g2_fasting="THIS FAST"
    g2_supplements="taken today"
    g2_supplement_add="SCHEDULE"
    g2_supplement_history="PERIOD"
    g2_suggestions="WHAT FITS TODAY"
    g2_calendar="HISTORY"
    g2_fasting_start="Adjust start"
    g2_dialog="Cancel"
  else
    g2_daylog="Schnell hinzufügen"
    g2_entry="EINTRAG BEARBEITEN"
    g2_weight_log="Gewicht erfassen"
    g2_sleep="LETZTE NACHT"
    g2_sleep_log="Aufwachvorgänge"
    g2_fasting="DIESES FASTEN"
    g2_supplements="heute eingenommen"
    g2_supplement_add="ZEITPLAN"
    g2_supplement_history="ZEITRAUM"
    g2_suggestions="WAS HEUTE NOCH PASST"
    g2_calendar="VERLAUF"
    g2_fasting_start="Start anpassen"
    g2_dialog="Abbrechen"
  fi
  # Ready texts are the first section of each tab: the UI dump only lists what is on screen.
  if [ "$locale" = "en" ]; then
    g4_title="Insights"
    g4_trends="TRENDS"
    g4_weight="ADAPTIVE TDEE|PLATEAU DETECTION|WEIGHT FORECAST"
    g4_sleep="SLEEP"
  else
    g4_title="Auswertungen"
    g4_trends="TRENDS"
    g4_weight="ADAPTIVER GESAMTENERGIEBEDARF|PLATEAU-ERKENNUNG|GEWICHTSPROGNOSE"
    g4_sleep="SCHLAF"
  fi

  reset_app "$locale"
  set_night no
  # The first launch after the wipe seeds the demo data, which takes a while.
  launch home "" 240 || failed=1
  wait_for_text 60 "$breakfast" || failed=1

  [ -n "${REVIEW_ONLY:-}" ] || store_light
  if review_part a; then
    review_base
    review_g2_light
    g3_review_light "$locale"
  fi
  if review_part b; then
    review_g1_light
    review_extra
    review_widgets
  fi

  set_night yes
  [ -n "${REVIEW_ONLY:-}" ] || store_dark
  if review_part b; then
    review_dark
    review_widgets -dark
  fi
  # Insights overview, weight and sleep (Ledger group 4): the dark ones first, then light.
  if review_part a; then
    review_g4
    review_ranges
  fi
done

exit "$failed"
