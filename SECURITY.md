# Security

## Reporting a problem

Use **Security → Report a vulnerability** on GitHub if it is available. Otherwise open an issue
asking for a private contact, without including the details. Never post logs, tokens or
unreviewed screenshots: they can contain private information.

Only the latest version is supported.

## Security evidence — development checkpoint 0.5.0

This is a scoped implementation record, **not the completed Phase 8 audit**.
The extension runs inside GNOME Shell with the user's desktop privileges. A coding
error can affect the whole desktop. Private Shell APIs are verified for the local
51.1 build only; compatibility with other panel/notification extensions is not assured.

Trust boundaries: incoming application notification text and icons, GNOME policy
objects, extension settings and user installation files. Only the latest eligible
notification is referenced. No content history, credentials or telemetry is stored.
All work remains local. The runtime has no subprocess or network-fetch code.

| OWASP 2021 category | Threat | Mitigation | Test | Result |
|---|---|---|---|---|
| A01 Access control | Bypass native notification/lock policy | User-only session mode; native DND/app banners checked; no privileged operations | Metadata, DND and per-app native tests | PASS tested paths; actual lock transition pending |
| A02 Cryptographic failures | Expose stored private contents | No extension content persistence or credentials; no custom cryptography | Runtime source review | No persistence found; full audit pending |
| A03 Injection | Render malicious markup or execute payload | Literal St labels; bounded text; no eval/subprocesses in runtime | Validation unit tests and real notification updates | PASS |
| A04 Insecure design | Flood UI, steal focus or lose notifications | One card/timer; latest wins; no focus on arrival; native history preserved | 20-notification burst, focus/timeout/teardown checks | PASS |
| A05 Misconfiguration | Leave panel hidden or run unsafe defaults | Auto-hide opt-in; transactional restoration; schema ranges | Native recovery/error/animated-disable and schema tests | PASS isolated; user accepted panel behavior |
| A06 Components | Incompatible private APIs | Native GJS/St/Gio only; local 51.1 source evidence | Native Shell integration | PASS local 51.1; other versions unverified |
| A07 Authentication | Display private notifications at login/lock | No authentication code; user session only; session changes clear card | Session metadata/source review | Static checks PASS; live lock test pending |
| A08 Integrity | Ship untested/remote code | Source-based package; no downloads; package bytes checked | Bundle/source comparison and permissions check | PASS; no signed release claim |
| A09 Logging | Leak notification contents | Fixed diagnostic strings; no payload logging | Runtime source/log review | PASS scoped review; full audit pending |
| A10 SSRF | Fetch metadata-controlled icons/URIs | Accept only validated theme icon names; ignore file/remote image icons | URI/name unit tests and native icon fixture | PASS |

The details toggle redacts title/body in the island only. GNOME's native banner has
its own policy and can still show details. Low urgency, DND, disabled app banners,
fullscreen and overview suppress island cards. Actual lock/fullscreen/hardware
coexistence coverage remains pending; no universal privacy guarantee is claimed.

A layout reentrancy bug found in isolated notification testing froze two test
compositors. Both were stopped using their identified test PIDs. The fix avoids
transformed-geometry queries in allocation callbacks; subsequent real notify-send,
update/burst and lifecycle runs passed with no adapter errors. The bad build was
never installed into the active desktop. The harness now directly times out its
own compositor to avoid leaving a stuck test process behind.

Evidence: `tests/integration/run.v9K1q8/result.json`, `shell.log`, and notification
screenshot; `scripts/validate.sh`; the development log. The run folders and log are
kept locally and are not published. Generated test sessions may
contain ordinary desktop-service private diagnostics, so they are excluded from
Git and extension bundles. Do not share raw logs without reviewing their contents.

Recovery: disable the extension with `gnome-extensions disable
fedora-dynamic-island@kevin.local`; use `scripts/panel-autohide.sh off` to restore
panel behavior independently. README.md documents rollback and untested text-console
recovery. Phase 8 will expand this review, and Phase 9 will measure leaks/performance.

## Phase 5 media boundary

MPRIS peers and metadata are untrusted. Text is bounded and literal; discovery is
limited to 16 peers, controls use an allowlist and advertised capabilities, and
calls target unique bus owners with a two-second timeout and one pending command
per player. No player is launched. Signals and asynchronous work are cancelled on
disable. Native private-bus integration passed owner replacement, timeout, capability,
closure and teardown tests in `tests/integration/run.xVRdgS/media.log`.

Media artwork differs from notification icons: only owned regular cache PNG files
are read, with byte and dimension limits, symlink rejection and descriptor identity
checks. No remote fetch or SVG decoding is requested. Parent checks are not an atomic
filesystem sandbox; the same user's writable filesystem remains a trust boundary.
PNG decoding still uses the platform image loader. Unsupported artwork falls back.

The existing OWASP table records earlier notification/panel evidence, not a complete
media audit. Media UI imports pass but graphical behavior is pending: the isolated
compositor currently crashes inside Mutter renderer setup before extension loading.

## 1.0.0 additions (2026-12-25)

- Agent status reads local files only: at most 64 KiB of each Claude session or report file, and
  8 KiB from the start and 128 KiB from the end of recent Codex logs. Codex logs contain
  conversations; only the folder name and turn events are extracted, and nothing is stored,
  logged or sent. The Claude session title is shown in the island.
- Agent text is bounded, single-line and never parsed as markup. Process IDs are integers and
  are used only to check that a process exists and to find its window.
- Reports go to a private (0700) folder under XDG_RUNTIME_DIR. Any program running as the user
  can write there, so a report can show a false status but cannot run anything.
- Notification buttons call the notification's own action, only after an explicit click.
- Battery and network use read-only system D-Bus properties. The connection name is displayed.
- The Shell runs no subprocesses. Earlier statements that native banners are never replaced no
  longer apply; see the replace-banners setting.
