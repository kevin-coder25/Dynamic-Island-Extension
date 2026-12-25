#!/bin/sh
# Agent detection against temporary folders. Real agent sessions are not read.
set -eu
cd "$(dirname "$0")/.."
glib-compile-schemas --strict schemas
GSETTINGS_BACKEND=memory timeout --signal=KILL 60s gjs -m tests/integration/agents.js
