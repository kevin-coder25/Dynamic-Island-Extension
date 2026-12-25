#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# Use native host GJS. This script adds no dependencies or runtime services.
glib-compile-schemas --strict schemas
gjs -m tests/unit/lifecycle.js
gjs -m tests/unit/island.js
gjs -m tests/unit/validation.js
gjs -m tests/unit/media.js
gjs -m tests/unit/agents.js
GSETTINGS_BACKEND=memory gjs -m tests/unit/settings.js
gjs -c 'const {Gio} = imports.gi; const [ok, bytes] = Gio.File.new_for_path("metadata.json").load_contents(null); const m = JSON.parse(new TextDecoder().decode(bytes)); if (!ok || m.uuid !== "fedora-dynamic-island@kevin.local" || m["shell-version"].join() !== "51" || m["session-modes"].join() !== "user") throw Error("Invalid metadata"); print("PASS: metadata identity, target version and session mode");'
printf '%s\n' 'UI and Shell module loading require graphical verification; not tested here.'
