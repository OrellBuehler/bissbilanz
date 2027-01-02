# shellcheck shell=bash
# Time limits for the simulator commands of the screenshot scripts, sourced by
# store-screenshots.sh, store-screenshots-watch.sh and snapshot-tests.sh.
#
# A simctl call that hangs (the simulator or CoreSimulator stops answering)
# used to hang the whole capture until the job hit its time limit, which also
# discards the log. Every call now has a limit; a capture that fails or hits
# one is retried once after relaunching the app, or rebooting the simulator
# when it does not answer, and a second failure stops the script with the
# capture's name.

# limited <seconds> <command...>: runs the command; kills it, and anything it
# started, and returns 124 when it is still running after <seconds>. macOS has
# no timeout(1). The alarm costs nothing when the command finishes in time.
limited() {
  perl -e '
    my $limit = shift @ARGV;
    my $pid = fork();
    die "fork: $!\n" unless defined $pid;
    if ($pid == 0) { setpgrp(0, 0); exec { $ARGV[0] } @ARGV; die "exec $ARGV[0]: $!\n" }
    $SIG{ALRM} = sub { kill "TERM", -$pid; sleep 2; kill "KILL", -$pid; waitpid($pid, 0); exit 124 };
    alarm $limit;
    waitpid($pid, 0);
    exit(($? & 127) ? 128 + ($? & 127) : $? >> 8);
  ' "$@"
}

# Limits in seconds. A healthy call takes a few seconds; launch includes the
# app process starting, the first one after an install included.
SIMCTL_LIMIT="${SIMCTL_LIMIT:-60}"
LAUNCH_LIMIT="${LAUNCH_LIMIT:-120}"
BOOT_LIMIT="${BOOT_LIMIT:-600}"

# revive_simulator <udid> <bundle id>: after a failed capture, stops the app;
# when the simulator itself does not answer, shuts it down and boots it again
# (the app stays installed). Runs the caller's after_reboot hook, if defined,
# once the simulator is back. Exits the script when the simulator cannot be
# brought back.
revive_simulator() {
  local device="$1" bundle="$2"
  limited "$SIMCTL_LIMIT" xcrun simctl terminate "$device" "$bundle" >/dev/null 2>&1 || true
  if limited 30 xcrun simctl getenv "$device" HOME >/dev/null 2>&1; then
    return 0
  fi
  echo "::warning::simulator $device does not answer, booting it again" >&2
  limited "$SIMCTL_LIMIT" xcrun simctl shutdown "$device" >/dev/null 2>&1 || true
  if ! limited "$BOOT_LIMIT" xcrun simctl boot "$device" ||
    ! limited "$BOOT_LIMIT" xcrun simctl bootstatus "$device" -b >/dev/null; then
    echo "::error::simulator $device could not be booted again" >&2
    exit 1
  fi
  if declare -F after_reboot >/dev/null; then
    after_reboot
  fi
}

# with_retry <label> <device> <bundle id> <command...>: runs a capture command;
# when it fails (or hits a limit), revives the simulator and runs it once more.
# A second failure stops the script, naming the capture.
with_retry() {
  local label="$1" device="$2" bundle="$3"
  shift 3
  if "$@"; then
    return 0
  fi
  echo "::warning::$label failed or hit a time limit, relaunching for one more try" >&2
  revive_simulator "$device" "$bundle"
  if "$@"; then
    return 0
  fi
  echo "::error::$label failed twice" >&2
  exit 1
}
