#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 4 || ( $2 != demo && $2 != stage && $2 != local ) ]]; then
  printf 'Usage: %s APK {demo|stage} EVIDENCE_DIR {28|35}\n       %s APK local EVIDENCE_DIR {24|28}\n' "$0" "$0" >&2
  exit 2
fi
apk=$1
profile=$2
evidence_dir=$3
api=$4
if [[ "$profile" == local && "$api" != 28 && "$api" != 24 ]] || [[ "$api" == 24 && "$profile" != local ]]; then
  printf 'API 24 is for connected checkout. Connected checkout supports API 24 and 28.\n' >&2
  exit 2
fi
case "$api" in
  24) image='system-images;android-24;google_apis;x86' ;;
  28) image='system-images;android-28;google_apis;x86_64' ;;
  35) image='system-images;android-35;default;x86_64' ;;
  *) printf 'Unsupported smoke API level %s.\n' "$api" >&2; exit 2 ;;
esac

android_tools="$ANDROID_HOME/cmdline-tools/latest/bin"
emulator="$ANDROID_HOME/emulator/emulator"
export ANDROID_AVD_HOME="$RUNNER_TEMP/crustcaper-android-avds"
export ANDROID_SERIAL=emulator-5554
export PATH="$ANDROID_HOME/platform-tools:$PATH"
mkdir -p "$evidence_dir" "$ANDROID_AVD_HOME"
exec > >(tee "$evidence_dir/runner.log") 2>&1

receipt="$evidence_dir/runner.txt"
emulator_pid=
cleanup() {
  local result=$?
  trap - EXIT
  if [[ -n "$emulator_pid" ]]; then
    timeout --kill-after=2s 8s adb emu kill >/dev/null 2>&1 || true
    kill "$emulator_pid" 2>/dev/null || true
    wait "$emulator_pid" 2>/dev/null || true
    if [[ "$profile" == local ]]; then
      local attempt devices emulator_stopped=false
      for ((attempt = 1; attempt <= 5; attempt++)); do
        if devices=$(timeout --kill-after=1s 2s adb devices) &&
          ! grep -Eq "^${ANDROID_SERIAL}[[:space:]]" <<< "$devices"; then
          emulator_stopped=true
          break
        fi
        if (( attempt < 5 )); then sleep 1; fi
      done
      printf 'emulator_stopped=%s\n' "$emulator_stopped" >> "$receipt"
      if [[ "$emulator_stopped" != true ]]; then
        printf 'Could not confirm the connected smoke emulator stopped.\n' >&2
        if (( result == 0 )); then result=1; fi
      fi
    fi
  fi
  printf 'smoke_exit_status=%s\n' "$result" >> "$receipt"
  exit "$result"
}
trap cleanup EXIT
if [[ "$profile" == local ]]; then
  trap 'exit 130' INT
  trap 'exit 143' TERM
fi
candidate="$(git rev-parse HEAD)"
printf 'source_sha=%s\nprofile=%s\nsystem_image=%s\n' "$candidate" "$profile" "$image" > "$receipt"
test -s "$apk"
sha256sum "$apk" >> "$receipt"
test "$candidate" = "$GITHUB_SHA"
test "$(uname -m)" = x86_64
test -c /dev/kvm
sudo setfacl -m "u:$(id -u):rw" /dev/kvm
[[ -r /dev/kvm && -w /dev/kvm ]]

# QEMU loads the PulseAudio client library even with -no-audio.
if ! ldconfig -p | grep -F 'libpulse.so.0' >/dev/null; then
  timeout --kill-after=5s 2m sudo apt-get -o Acquire::Retries=2 update
  timeout --kill-after=5s 2m sudo apt-get -o Acquire::Retries=2 install -y --no-install-recommends libpulse0
fi
ldconfig -p | grep -F 'libpulse.so.0' >> "$receipt"

# Use the runner's existing SDK licenses, with no interactive acceptance.
timeout --kill-after=5s 6m "$android_tools/sdkmanager" --sdk_root="$ANDROID_HOME" --install emulator "$image" </dev/null
image_path="${image//;/\/}"
test -f "$ANDROID_HOME/$image_path/source.properties"
"$emulator" -version
"$emulator" -accel-check
printf 'no\n' | timeout --kill-after=2s 30s "$android_tools/avdmanager" create avd -n crustcaper-smoke -k "$image" --device pixel_5
timeout --kill-after=2s 15s adb start-server
timeout --kill-after=5s 12m "$emulator" -avd crustcaper-smoke -port 5554 \
  -accel on -gpu swiftshader -no-window -no-snapshot -no-audio -no-boot-anim \
  -cores 2 -memory 2048 > "$evidence_dir/emulator.log" 2>&1 &
emulator_pid=$!

boot_deadline=$((SECONDS + 180))
until [[ "$(timeout --kill-after=2s 8s adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; do
  if ! kill -0 "$emulator_pid" 2>/dev/null || (( SECONDS >= boot_deadline )); then
    printf 'The Android emulator failed to boot within 180 seconds.\n' >&2
    tail -n 60 "$evidence_dir/emulator.log"
    exit 1
  fi
  sleep 2
done
observed_api="$(timeout --kill-after=2s 8s adb shell getprop ro.build.version.sdk | tr -d '\r')"
observed_abi=$(timeout --kill-after=2s 8s adb shell getprop ro.product.cpu.abi | tr -d '\r')
memory_kib=$(timeout --kill-after=2s 8s adb shell cat /proc/meminfo | awk '/^MemTotal:/ {print $2}')
printf 'runtime_api=%s\nruntime_abi=%s\nmemory_total_kib=%s\n' "$observed_api" "$observed_abi" "$memory_kib" >> "$receipt"
# Android reports the provider and version on one public line; some images omit it.
timeout --kill-after=2s 8s adb shell dumpsys webviewupdate | tr -d '\r' \
  | sed -n 's/^[[:space:]]*Current WebView package (name, version): /webview_provider=/p' >> "$receipt" || true
test "$observed_api" = "$api"
timeout --kill-after=2s 12s adb shell input keyevent KEYCODE_WAKEUP
if [[ "$api" == 24 ]]; then
  timeout --kill-after=2s 12s adb shell input keyevent KEYCODE_MENU
  test "$observed_abi" = x86
else
  timeout --kill-after=2s 12s adb shell wm dismiss-keyguard
fi
if [[ "$api" == 35 ]]; then
  # boot_completed can precede the Pixel 5 overlay and SystemUI relayout.
  # Open a system activity first and wait for the real bar to cover the cutout.
  timeout --kill-after=2s 18s adb shell am start -W -a android.settings.SETTINGS > "$evidence_dir/status-bar-settings.txt"
  bar_deadline=$((SECONDS + 45))
  until timeout --kill-after=2s 8s adb shell dumpsys window displays \
      | python3 tooling/check-android-15-status-bar.py geometry > "$evidence_dir/status-bar-before-app.txt" 2>&1; do
    if (( SECONDS >= bar_deadline )); then
      cat "$evidence_dir/status-bar-before-app.txt" >&2
      exit 1
    fi
    sleep 1
  done
  cat "$evidence_dir/status-bar-before-app.txt"
  timeout --kill-after=2s 8s adb exec-out screencap -p > "$evidence_dir/status-bar-system.png"
  timeout --kill-after=2s 8s adb shell input keyevent KEYCODE_HOME
  export CRUSTCAPER_VERIFY_ANDROID15_STATUS_BAR=1
fi
if [[ "$profile" == local ]]; then
  printf 'checkout_transport=emulator-host-alias\n' >> "$receipt"
  timeout --signal=INT --kill-after=55s 7m python3 tooling/android-connected-checkout.py \
    "$apk" "$evidence_dir/checkout" --check-payment-return --check-session-end
else
  timeout --kill-after=55s 7m bash tooling/android-emulator-smoke.sh "$apk" "$profile" "$evidence_dir"
fi
