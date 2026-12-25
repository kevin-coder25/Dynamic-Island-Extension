# Fedora Dynamic Island

A Dynamic Island for the GNOME top bar (Fedora 45, GNOME Shell 51, Wayland). It covers the
clock like a notch and grows when something happens.

- **AI agents**: which agents are working, finished or need you.
- **Notifications**: shown in the island instead of GNOME's banner, with action buttons.
- **Media**: track, artist, previous, play/pause and next for MPRIS players.
- **System**: clock, battery, network, and a message when the charger is connected or removed.

The island is frosted glass: at rest it blurs the wallpaper, and while open it blurs the
windows behind it. With GNOME's High Contrast setting it is solid black.

## Screenshots

Taken in an isolated test session with sample data.

**At rest**, in place of the clock:

![The compact island showing the date and time](docs/screenshots/compact.png)

**An agent needs you:**

![The island showing "Codex needs you"](docs/screenshots/agent-waiting.png)

**AI agents**, with battery and network:

![The open island listing four AI agents and their states](docs/screenshots/agents.png)

**Media controls:**

![The open island with a media player card](docs/screenshots/media.png)

**Notifications** with action buttons:

![A notification with Reply and Dismiss buttons](docs/screenshots/notification.png)

## Requirements

- GNOME Shell 51 on Wayland. Developed and tested only on Fedora 45.
- `gjs`, `gnome-extensions` and `glib-compile-schemas` to install.
- Python 3 for the optional `island-agent` command.

## Use

| Action | Result |
|---|---|
| Hover | Opens; closes when you leave |
| Click the header | Keeps it open; click again or press Escape to close |
| Click an agent | Goes to its window, when one can be identified |
| Click a notification's text | Opens it |
| Ctrl+Alt+Tab | Reaches the island from the keyboard |

The island covers the clock, so use its **Notifications** button (or Super+V) for the
calendar and notification list. It hides in Activities and over fullscreen windows.

## Install or update

```sh
git clone https://github.com/kevin-coder25/Dynamic-Island-Extension.git
cd Dynamic-Island-Extension
sh scripts/install.sh
```

The script runs the unit tests, installs the extension for your user only (no `sudo`),
adds `island-agent` to `~/.local/bin`, and enables the extension for the next login.
To update, run `git pull` and then the script again.

Then **log out and in**: GNOME on Wayland loads extension code only at login.

## AI agents

| Agent | Setup | Source |
|---|---|---|
| Claude Code | None | `~/.claude/sessions/*.json` |
| Codex | None | Turn start/end events in `~/.codex/sessions` |
| Anything else | `island-agent` | See below |

`install.sh` places `island-agent` in `~/.local/bin`. Wrap any command:

```sh
island-agent run --name Ollama -- ollama run llama3 "Summarize this"
```

Or report from a script: `island-agent set my-job working --name "My job"`, then `done`,
`error`, or `waiting`.

Gemini CLI can report through hooks. Merge this into `~/.gemini/settings.json`:

```json
{"hooks": {
  "BeforeAgent":  [{"hooks": [{"type": "command", "command": "~/.local/bin/island-agent hook Gemini"}]}],
  "AfterTool":    [{"hooks": [{"type": "command", "command": "~/.local/bin/island-agent hook Gemini"}]}],
  "Notification": [{"hooks": [{"type": "command", "command": "~/.local/bin/island-agent hook Gemini"}]}],
  "AfterAgent":   [{"hooks": [{"type": "command", "command": "~/.local/bin/island-agent hook Gemini"}]}],
  "SessionEnd":   [{"hooks": [{"type": "command", "command": "~/.local/bin/island-agent hook Gemini"}]}]
}}
```

Limits:

- The Claude and Codex files are internal formats and may change in an update. If so, those
  agents stop appearing; nothing else is affected.
- Codex does not record approval prompts, so it never shows "Needs you".
- Claude's "Needs you" depends on it writing the status `waiting`, which has not been
  observed in a live session yet.
- Codex threads started more than two days ago are not followed.
- Chats in the Claude and ChatGPT desktop apps, and Antigravity, expose no status to read.
- The Gemini hooks were tested with simulated events, not a live Gemini session.

## Settings

Open the island and choose **Settings**, or run
`gnome-extensions prefs fedora-dynamic-island@kevin.local`.

## Privacy and security

- The extension makes no internet requests and has no telemetry.
- To show agent status it reads local Claude Code and Codex session files. Codex logs contain
  conversations; only the folder name and turn events are extracted, and nothing is stored.
- The open island shows your Wi-Fi name, notification text and agent session titles. Check
  screenshots before sharing them, or turn these off in Settings.
- GNOME extensions run with your full desktop privileges. Review the code before installing.

See [SECURITY.md](SECURITY.md) for details, known gaps and how to report a problem.

## A notification does not appear

Check that Do Not Disturb is off and that the app may show banners in GNOME Settings.
Low-urgency notifications go only to the list. When the island cannot show a notification
(Activities, fullscreen), GNOME handles it normally.

## Remove or recover

```sh
gnome-extensions disable fedora-dynamic-island@kevin.local     # takes effect at once
gnome-extensions uninstall fedora-dynamic-island@kevin.local
rm ~/.local/bin/island-agent
```

If the desktop is unusable, press Ctrl+Alt+F3, log in, and run:

```sh
mv ~/.local/share/gnome-shell/extensions/fedora-dynamic-island@kevin.local ~/fdi-disabled
```

## Develop

```sh
sh scripts/validate.sh      # unit tests
sh scripts/test-agents.sh   # agent detection with temporary files
sh scripts/test-media.sh    # media protocol on a private D-Bus
sh scripts/test-shell.sh    # the real UI in an isolated GNOME Shell, with screenshots
```

Results and screenshots go to `tests/integration/run.*`, which Git ignores. Do not share that
folder: it can contain your Wi-Fi name, session cookies and system logs.

| Path | Contents |
|---|---|
| `extension.js`, `prefs.js` | Entry point and settings window |
| `src/` | Island, notifications, media, agents, system status and panel |
| `schemas/` | Settings definitions |
| `scripts/` | Install, tests and `island-agent` |
| `tests/` | Unit and integration tests |

The extension relies on private
GNOME 51 interfaces, so rerun these before adding another version to `metadata.json`.

## License

Copyright (C) 2026 kevin-coder25

This program is free software: you can redistribute it and/or modify it under the terms of the
GNU General Public License as published by the Free Software Foundation, either version 2 of the
License, or (at your option) any later version. It comes with no warranty. See [LICENSE](LICENSE).

SPDX-License-Identifier: GPL-2.0-or-later
