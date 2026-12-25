#!/bin/sh
# Run in a host terminal after installing version 0.3.0 or later.
set -eu
case "${1:-}" in
    on) value=true ;;
    off) value=false ;;
    status) value= ;;
    *) printf '%s\n' 'Usage: panel-autohide.sh on|off|status' >&2; exit 2 ;;
esac
schema_dir="${XDG_DATA_HOME:-$HOME/.local/share}/gnome-shell/extensions/fedora-dynamic-island@kevin.local/schemas"
if [ ! -f "$schema_dir/gschemas.compiled" ]; then
    printf '%s\n' 'Install Fedora Dynamic Island 0.3.0 or later first.' >&2
    exit 1
fi
if [ "$1" = status ]; then
    gsettings --schemadir "$schema_dir" get org.gnome.shell.extensions.fedora-dynamic-island panel-auto-hide
else
    gsettings --schemadir "$schema_dir" set org.gnome.shell.extensions.fedora-dynamic-island panel-auto-hide "$value"
fi
