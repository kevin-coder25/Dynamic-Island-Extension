#!/bin/sh
# User-level install. Existing settings are kept.
set -eu
cd "$(dirname "$0")/.."
uuid=fedora-dynamic-island@kevin.local
sh scripts/validate.sh
mkdir -p dist "$HOME/.local/bin"
gnome-extensions pack --force --extra-source=src --out-dir=dist .
gnome-extensions install --force "dist/$uuid.shell-extension.zip"
install -m 755 scripts/island-agent "$HOME/.local/bin/island-agent"
# A newly installed extension is unknown to the running Shell, so enable it for the next login.
# disabled-extensions overrides enabled-extensions, so the UUID must also be removed from there.
gjs -c 'const s = new imports.gi.Gio.Settings({schema_id: "org.gnome.shell"});
const list = s.get_strv("enabled-extensions");
if (!list.includes(ARGV[0])) s.set_strv("enabled-extensions", [...list, ARGV[0]]);
const disabled = s.get_strv("disabled-extensions");
if (disabled.includes(ARGV[0])) s.set_strv("disabled-extensions", disabled.filter(id => id !== ARGV[0]));
imports.gi.Gio.Settings.sync();' "$uuid"
printf '%s\n' 'Installed. Log out and in to start the Dynamic Island.'
