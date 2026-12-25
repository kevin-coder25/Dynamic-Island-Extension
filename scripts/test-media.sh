#!/bin/sh
# Standalone native GJS / private D-Bus integration; no compositor required.
set -eu
cd "$(dirname "$0")/.."
glib-compile-schemas --strict schemas
run_dir=$(mktemp -d "$(pwd)/tests/integration/run.XXXXXX")
mkdir -p "$run_dir/cache"
printf '%s\n' "$run_dir" > tests/integration/latest-media-run.txt
dbus-run-session -- env GSETTINGS_BACKEND=memory XDG_CACHE_HOME="$run_dir/cache" \
  timeout --signal=KILL 20s gjs -m tests/integration/media-dbus.js > "$run_dir/media.log" 2>&1
cat "$run_dir/media.log"
