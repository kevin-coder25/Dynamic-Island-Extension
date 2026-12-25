#!/bin/sh
# Run on the host. Uses its own D-Bus, settings, extension directory and compositor.
set -eu
cd "$(dirname "$0")/.."
project=$(pwd)
run_dir=$(mktemp -d "$project/tests/integration/run.XXXXXX")
ext_dir="$run_dir/data/gnome-shell/extensions/fedora-dynamic-island@kevin.local"
mkdir -p "$ext_dir" "$run_dir/config" "$run_dir/cache"
cp scripts/panel-autohide.sh "$run_dir/"
cp metadata.json stylesheet.css "$ext_dir/"
cp -R src schemas "$ext_dir/"
cp extension.js "$ext_dir/implementation.js"
cp tests/integration/notification-tests.js tests/integration/island-tests.js "$ext_dir/"
cp tests/integration/shell-test.js "$ext_dir/extension.js"
printf '%s\n' "$run_dir" > tests/integration/latest-run.txt
set +e
dbus-run-session -- \
    env -u DISPLAY -u WAYLAND_DISPLAY \
    XDG_DATA_HOME="$run_dir/data" XDG_CONFIG_HOME="$run_dir/config" \
    XDG_CACHE_HOME="$run_dir/cache" CLAUDE_CONFIG_DIR="$run_dir/claude" CODEX_HOME="$run_dir/codex" GSETTINGS_BACKEND=keyfile \
    LIBGL_ALWAYS_SOFTWARE="${FDI_SOFTWARE_RENDERER:-1}" FDI_TEST_OUTPUT="$run_dir" \
    sh -c 'gsettings set org.gnome.desktop.notifications show-banners false; gsettings set org.gnome.shell welcome-dialog-last-shown-version "51.2"; gsettings set org.gnome.shell enabled-extensions "['\''fedora-dynamic-island@kevin.local'\'']"; exec timeout --signal=KILL 75s gnome-shell --headless --wayland --no-x11 --virtual-monitor=1280x800' \
    > "$run_dir/shell.log" 2>&1
result=$?
set -e
printf 'Isolated compositor exit code: %s (124/137 means test time limit)\n' "$result"
if [ -f "$run_dir/result.json" ]; then
    cat "$run_dir/result.json"
    grep -q '"status": "PASS"' "$run_dir/result.json"
else
    printf 'No test result; inspect %s/shell.log\n' "$run_dir"
    exit 1
fi
