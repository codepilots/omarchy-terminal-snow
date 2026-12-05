# Terminal Snow: attack surfaces, checks and mitigations

Adversarial review of 0.28.3, 4 December 2026. The tables below describe the code as it was reviewed. What 0.28.4 changed for each finding is in the next section, and SECURITY.md has the summary. Four independent reviewers each took one surface: the in-shell service, panel and hooks; the network helpers; the overlay and capture parser; and supply chain, history and docs. Every finding below was checked against the code, and the main ones were reproduced. 

## Status in 0.28.4

| Finding | Status |
|---|---|
| N2: deadline dodged during connect or handshake | Fixed. The deadline covers connect, handshake, request and reply; the watchdog shuts the raw socket |
| N1: nested-JSON datagram ends the search | Fixed. Caught per datagram |
| N3: cap filled before the network filter | Fixed |
| N4: peer text in the panel | Fixed. Fixed messages; details go to stderr only (gio's too) |
| N5: uncapped phone list | Fixed. At most 32 |
| N6, N7: stable 10-year fingerprint; key mode | Fixed. A throwaway identity per run in a private temp dir (owner, not a symlink, not group/world-writable), deleted at exit |
| N8: cancel before Accept | Fixed. A bounded /cancel is sent |
| H1–H4, zsh arithmetic, empty EPOCHREALTIME | Fixed. A failed event write is silent and can't trip errexit either |
| S3: state file growth | Fixed. Allow-listed keys and short values only; worst case about 3 KB |
| S4: album socket in an unchecked runtime dir | Fixed for the directory (owner, not a symlink, mode). The reply line has no cap: accepted, since Quickshell's SplitParser has no limit and only same-UID processes can reach the socket |
| S5, S6, S7: undecoded paths, `$&` in names, relative XDG dirs | Fixed everywhere: panel, service, helpers and overlay; booklet and cover URLs encoded |
| O1: title-change refresh storm | Fixed. Title events ignored, activewindowv2 only when the address changes, refreshes at least 200 ms apart |
| O2: uncapped visit() | Fixed. Per-kind caps |
| O3: memory with window area | Fixed. At most 2 scans at once; a 2.5M-cell total budget and 1M per window, recorded per scan; integer grid sizes; emitter caps |
| O4: drawing over covering windows | Fixed. Panes under a floating, pinned or special-workspace window are hidden at once and pause (checked live). A dialog Hyprland shows over a fullscreen terminal counts as covering it. Popups and layer-shell surfaces aren't visible to the check (open, info) |
| O5: core dumps | Fixed. LimitCORE=0 on both units and RLIMIT_CORE 0 in ledges.py; the helper runs `python3 -I -B` |
| Speech bubbles as rich text | Fixed. Every overlay Text is plain text |
| Hyprland socket path, class-pattern matching cost | Fixed. Validated path; linear-time glob on the first 256 characters |
| Device names with control or bidi characters; virtual interfaces swept | Fixed. Stripped; virtual interfaces skipped by name |
| Dev-tool items (album_art, el.py, album_booklet, album_excerpts) | Fixed |
| File sizes read before limits | Accepted. FileView can't check size first; same-user files |
| Album unit limits | Fixed. MemoryMax=512M, CPUQuota=100%, PartOf the session |
| State file mode | Fixed. chmod 600 after each save burst |
| D1–D3: docs | Fixed in README, SECURITY.md and manifest.json |
| X0: fix not on public main | Fixed in 0.28.4: promoted to the default `stable` branch; updates follow it |
| X1: mutable-HEAD installs, no branch protection | Partly fixed. Rulesets block force-push and deletion of main and changes to album-* tags. Installs and updates follow the promoted `stable` release branch (the repository default), not work on `main`. Commits and tags aren't signed |
| X2: old ElevenLabs commits still served | Open. Needs GitHub Support; the request is drafted |
| X3: provenance notes in BACKLOG and history | Fixed. README credits, BACKLOG and el.py record the replacement and the rewrite |
| X4, X5: licence trailer, mutable release | Fixed. LICENSE is plain MIT; new releases are immutable (album-1 predates the setting, and its SHA pins still protect it) |

## Threat model

| Who | In scope? | What they control |
|---|---|---|
| Hostile device on the LAN (Wi-Fi, VPN, container bridge) | Yes | Multicast announcements, HTTPS replies to the sweep, and, once picked as "the phone", the whole send exchange |
| Hostile network path for the album download | Yes | Redirects, sizes, speed, the bytes themselves |
| Other apps' windows | Yes | Their class (app_id is chosen by the app itself), title, size and position, and the pixels a matching window shows (a terminal displays remote text) |
| Hostile USB/MTP device | Yes | Storage names and gio output |
| Other local users | Yes | Shared paths such as `/tmp` and a misconfigured `XDG_RUNTIME_DIR` |
| Upstream repo or account compromise | Yes | What `omarchy plugin add/update` installs (the promoted `stable` release branch, not commits as they land on `main`) |
| Same-UID processes | Mostly out of scope | They can already call the shell IPC, edit `shell.json` and capture the screen. Listed only where the plugin makes things worse |

## Attack surfaces, checks and what's left

### 1. In-shell service and panel (`Service.qml`, `Panel.qml`)

| Surface | Untrusted input | Checks and mitigations in place | Residual risk |
|---|---|---|---|
| Overlay unit start: `sh -c` → `systemd-run` → quickshell (Service.qml:113-124) | Install path | Constant unit name. Path and name passed as quoted positional `$1`/`$2`, never spliced into the script. `overlayDir` is percent-decoded. Unit limits: MemoryMax=900M, CPUQuota=200%, StartLimitBurst=3, PartOf=graphical-session.target | None found |
| Stop on disable or remove (Service.qml:132-135) | Hot-reload timing | 4 s grace; a reloaded copy answering `status` keeps the overlay. The album stops only if the plugin directory is gone | Reliability only: a slow (>4 s) shell restart stops the overlay with nothing to restart it. Disable, then a later remove, leaves mpv looping |
| Album unit start (mpv) (Service.qml:199-223) | Track and art names from `album.json` in the data directory, volume, index | Names must match `^NN-slug.mp3/.jpg` (Model.albumTracks), at most 32 tracks, 64 KB file cap. Volume and index clamped. All values positional and quoted | No MemoryMax and no `--` before file names (already in SECURITY.md) |
| mpv JSON IPC socket: commands (Service.qml:241-284) | n/a (we send) | A fixed verb set: pause, volume, cycle, next/prev, playlist-play-index, observe_property. Never `run` or `loadfile`. JSON.stringify | mpv accepts `run` from anyone who can connect; protected only by the runtime directory's permissions |
| mpv socket: replies (Service.qml:276-299) | Whatever listens at the path | try/catch JSON.parse. Only playlist-pos (a number, bounds-checked) and pause (=== true) are used | **No line-length cap** in the in-shell SplitParser, and **no ownership check on `$XDG_RUNTIME_DIR`** (finding S4) |
| State file `~/.local/state/terminal-snow.json` | Settings from shell.json and the IPC | Readers skip files over 16 KB, use try/catch and coerce every field | **save() writes raw settings, not the validated config, with no size cap** (S3). Mode 0644, and it holds the elfFriends names (D2) |
| IPC `…-config set/get/page/phones/heights` (Panel.qml:74-97) | Same-UID callers | Key allow-list (`__proto__` impossible). Value is a boolean, a strict decimal or a string of at most 1024 characters. Every key re-clamped in Model.buildConfig. Page names allow-listed | `phones()` starts a LAN sweep with no click. `get` returns the friends' names |
| `python3 send-to-phone.py` and `sh get-album.sh` (Panel.qml:105-194) | Peer-controlled names and error text in the helper's stdout | argv arrays. One JSON object per line, in try/catch. Shown as Text.PlainText. Sending starts only from a click. Device id re-validated by regex in the helper | Script paths aren't URL-decoded (S5). Peer text reaches the status line (N4). `String.replace` expands `$&` in a phone name (S6, cosmetic) |
| `xdg-open` for the booklet and the folder (Panel.qml:777,783) | Data directory contents | Fixed file name. booklet.html is SHA-pinned. Runs only on click | URL not percent-encoded (already in SECURITY.md) |
| Cover image `file://` (Panel.qml:721-728) | Art name | Regex-checked. sourceSize ≤ 256 | Same encoding issue |

### 2. Shell hooks (`hooks/terminal-snow.{bash,zsh,fish}`)

| Surface | Untrusted input | Checks and mitigations in place | Residual risk |
|---|---|---|---|
| Event-file write `$XDG_RUNTIME_DIR/terminal-snow-event` | Environment, other local users (shared directories) | No `/tmp` fallback. The directory must be absolute, a real directory, not a symlink and owned by you. The file must be missing, or a regular file you own and not a symlink. A fixed-format line (time, ok/fail, seconds), with no command text and no `$PWD`. All builtins | Check-then-write race open only to the same UID or root |
| bash prompt integration (PS0 timer, PROMPT_COMMAND reordering) | User shell options | Re-sourcing is idempotent. Keeps itself first so `$?` is right under starship | **`set -e`: closes the terminal** after `[ -f x ] && …` (H1). **`set -u` with no XDG_RUNTIME_DIR: errors at every prompt and blocks later PROMPT_COMMAND entries** (H2). `promptvars` off: PS0 printed literally (H3). IFS containing digits breaks it (H4) |
| zsh hook | `TERMINAL_SNOW_MIN_SECONDS` | Same path checks as bash | The variable is evaluated as arithmetic inside `(( ))`; validate it as digits. Same `set -u` pattern as bash. Not run (zsh not installed) |
| fish hook | The same variable | Same path checks | A non-numeric value prints a test error after every command. Not run (fish not installed) |

### 3. Network: phone search and send (`album/send-to-phone.py`)

| Surface | Untrusted input | Checks and mitigations in place | Residual risk |
|---|---|---|---|
| UDP 53317 multicast listener (2.5 s per search) (:154-177) | Any host that can reach the port; source IP spoofable | 64 KB datagram cap. try/except ValueError. Dict-only. Our own fingerprint skipped. At most 64 entries. Hard 2.5 s deadline | **Deeply nested JSON raises RecursionError, which isn't caught: one packet aborts the whole search** (N1). **The cap of 64 fills before the own-network filter**, so junk senders can crowd out a real phone (N3) |
| Outbound announcement (:163-164) | n/a | TTL 1. No hostname or user name | **A stable 10-year fingerprint is a tracking id** on every network searched (N6) |
| HTTPS sweep of private networks, /22 per interface, 256 threads (:100-144, 186-192) | Every LAN host's TLS session and reply | 0.8 s per operation, 2.4 s watchdog. Body ≤ 64 KB. Status must be 200 and the body a JSON object. All errors swallowed. 100.64/10 excluded | **No cap on the number of phones listed** (N5). Sweeps VPN and container bridges too (already in SECURITY.md) |
| Follow-up probes to announced-only devices (:194-198) | Announced port and source IP | Port is an int from 1 to 65535. IP must be on one of our networks. 2 s per operation, 6 s watchdog | Spoofed announcements can aim up to 64 fixed-body POSTs at LAN ip:port pairs (minor) |
| Identity key and cert (openssl) (:71-89) | Pre-existing files | New directory 0700. umask 077 during generation. EC P-256 | **A regenerated key keeps an existing file's loose mode**, and the directory mode isn't re-tightened (N7). A truncated cert breaks every later run |
| Send exchange: prepare-upload, upload, cancel (:207-273) | The picked peer | Cert pinned on every connection (the handshake proves key possession). 64 KB reply cap. Total-deadline watchdog. A truncated reply counts as no answer. The transfer plan is validated (dict, short sid, tokens only for offered ids). urlencode. No redirects followed | **Medium: the watchdog is a no-op while connect() or the TLS handshake is still running.** If the 150 s deadline passes there, nothing re-checks it and the 0.28.3 bound is bypassed (N2, reproduced with real constants: still running at 260 s). **Raw peer bytes from http.client errors reach the panel** (N4). Cancelling before Accept doesn't tell the phone (N8) |
| What we send | n/a | Only SAFE-named album files that pass the SHA-256 check. No hostname or user name | Fingerprint (N6) |
| stdout to the panel | Peer strings | json.dumps (ASCII-escaped, so no newline injection). Fixed keys. PlainText display | See N4 |
| USB/MTP via gio (:295-324) | Device strings and storage names | argv arrays, `--` before paths. Root must match `^mtp://[^/\s]+/$`. Timeouts. Storage name quoted | `/` (already in SECURITY.md) and `.`/`..` not rejected (device-local only). A volume label containing `activation_root=mtp://` adds a fake entry |
| SIGTERM from the panel | n/a | Becomes KeyboardInterrupt. A bounded cancel during uploads. Timers cancelled. gio children killed | A cancel during the sweep waits for every queued probe (no `cancel_futures`) |

### 4. Network: album download (`album/get-album.sh`, `album/album.json`)

| Surface | Untrusted input | Checks and mitigations in place | Residual risk |
|---|---|---|---|
| curl from the GitHub release | Release host or a MITM path | Base must start with https://github.com/ and is pinned to the `album-1` tag. `--proto =https --proto-redir =https --tlsv1.2 --max-redirs 5`, connect timeout 20 s, under 2 KB/s for 60 s aborts, max-time 1800, `--max-filesize` = the pinned size, a fixed `-o` name. Exact size and SHA-256 checked before `mv`. `.part` always deleted. album.json installed last. Verified: all 28 release assets match the pins | `~/.curlrc`, proxy settings and SSLKEYLOGFILE still apply (add `-q`). Two concurrent runs share `$out.part` and can install a file swapped after verification (use flock or mktemp). No overall time budget across files |
| File names and paths | album.json (ships with the code) | Name allow-list, no `/` or `..`, size ≤ 50 MB | Downloaded content can never choose its own name or path |
| Release integrity | Account or release tampering | SHA pins live in the same reviewed commit, so a swapped asset is rejected | Changed or deleted assets break the download (DoS). Release isn't immutable (X5) |

### 5. Overlay (`overlay/shell.qml`, `SnowPane.qml`, `ledges.py`, `Model.js`)

| Surface | Untrusted input | Checks and mitigations in place | Residual risk |
|---|---|---|---|
| Which windows get captured (Model.panesFor, compilePatterns) | Any app's self-chosen class, geometry, stableId | Patterns anchored with every metachar except `*` escaped, ≤ 32 × 128 chars. Finite geometry only. ≤ 64 panes per monitor. stableId must be hex (checked twice). Fullscreen suppresses capture | Any app can claim `foot` or `org.omarchy.*` to be captured (opt-in, low value). No stacking check: **drifts shaped by a covered terminal's text are drawn over the window covering it** (O4, visible in screen shares) |
| Capture: `nice python3 ledges.py` → `grim -T <hex id> -t ppm` | Window pixels | argv only. Scale, rgb, tolerance and bridge clamped. grim 3 s timeout. One scan per pane at a time. Pixels stay in memory. stderr dropped | No `-I` (user site-packages apply; same UID). **Core dumps could write captured pixels to disk** (no LimitCORE=0) (O5) |
| PPM parser | Window size and content | P6 only, maxval 255, 0 < w,h ≤ 2000 checked before allocating, exact byte length, comments rejected. 2000×2000 adversarial input measured at 2.8 s and 216 MB. Bases capped at 40000 with dangling neighbours dropped | **No total-cell cap and no global scan limit; drift arrays are ~37 B per cell.** Several big matching windows can hit the 900 MB limit, and three OOM restarts in a minute leave snow off (O3) |
| Ledge JSON decode | ledges.py output | 1.2 MB cap. w,h ≤ 2000. Equal-length int32 arrays ≤ 40000 elements, index bounds checked. `__proto__` keys can't pollute (values are read, never merged) | Non-integer w/h and unsorted bases accepted (already in SECURITY.md, defence in depth) |
| Hyprland events | Any client (a web page through document.title) | Active only while snowing. 60 ms debounce | **Title changes alone force full refreshes at up to ~16/s; titles are never used** (O1) |
| Hyprland request socket (cursor) | Socket reply | Only while the blower is on. Reply ≤ 64 chars, strict regex | Path not validated (already in SECURITY.md) |
| Event file | Hook output | runtimeFile path checks. Trim, 100 chars, only ok/fail matter | Read before slicing (already in SECURITY.md) |
| IPC: carol, album, elves(kind), pretend(when), stats, visit(kind) | Same-UID callers | Kinds compared with literals only. Dates validated. stats has counts only, no titles or pixels | **visit() adds foxes, penguins, owls and explorers without a cap** until the next resync (O2, same-UID CPU and memory DoS) |
| Rendered text | elfFriends names | Names ≤ 24 chars, field ≤ 600. No window title, class, device name or IPC argument is ever rendered | Elf and Santa bubbles still have no `textFormat: Text.PlainText`. Confirmed: Qt treats a `<` anywhere as rich text (already in SECURITY.md; source is your own setting) |
| Sounds (pw-play, carols) | Kind strings | Kind must be a soundTakes key. Fixed bundled files. Volume clamped. One pw-play at a time | None |
| Layer surface | n/a | Click-through (empty mask), no keyboard focus, clipped to each terminal. The lock screen draws above it | See O4 |
| Logging | n/a | No titles or pixels logged | None |

### 6. Supply chain and distribution

| Surface | Checks and mitigations in place | Residual risk |
|---|---|---|
| What users install | Nothing runs at install time; the manifest declares two QML entry points only. Hooks need a manual `source` line | Omarchy installs and updates from the repository's default branch, `stable`, which receives only reviewed release commits; `main` is development. Neither branch can be force-pushed or deleted. Tags and commits aren't signed (X1). An update changes code sourced by every shell that uses the hook |
| The marketplace reviewer's second finding | Fixed in 50b7804 | **Not pushed: public main (32bcc26) is still affected** (X0) |
| Git history | No secrets, personal emails, home paths or hostnames, in reachable history or the pre-rewrite bundles. All commits use the noreply address. Media metadata is clean | **GitHub still serves the pre-rewrite ElevenLabs-audio commits** c5844c7 and 66d18c9, discoverable through the public Events API (X2). BACKLOG.md and old commit messages still credit ElevenLabs, though the audio was genuinely re-made (X3) |
| Dev tools `tools/`, tests | No shell=True. Keys come from the environment and are never printed | Shipped but never run (review noise). Minor: album_booklet slugs unvalidated (`../`), album_excerpts drops the art and booklet pins when re-run, a stale el.py docstring, missing SPDX headers |

## Findings by priority

Medium
- **N2** send-to-phone.py:226-235: the prepare-upload deadline can be dodged by stalling connect or the TLS handshake past 150 s. Fix: check `timed_out` right after `c.connect()`, and bound connect and handshake by the time left. Add a stalled-handshake test.
- **X0** The 0.28.3 fix isn't on public main. Fix: push and merge, then point issue #16248 at the new commit.

Low
- **N1** A RecursionError from one nested-JSON datagram kills the search. Fix: catch RecursionError, and never let one datagram end listen().
- **N3** The 64-entry cap is applied before the own-network filter. Fix: filter by network first.
- **N4** Peer error text reaches the panel. Fix: map http.client and OSError failures to fixed messages and send the details to stderr.
- **N5** No cap on listed phones. Fix: cap at about 32 and sort by name.
- **N6** Stable 10-year fingerprint. Fix: a fresh key per search, or rotate it often (pinning works within a session).
- **H1, H2** bash hook under `set -e` or `set -u`. Fix: `case $- in *e*) return 0;; esac` before `return $st`, and `${XDG_RUNTIME_DIR-}` / `${PROMPT_COMMAND-}` (in zsh too). Add test cases.
- **S3** Unbounded state-file growth silently disables updates. Fix: persist the validated config only, with a size cap.
- **S4** Album socket in an unchecked runtime directory, and no line cap on replies. Fix: the same owner, symlink and mode checks as the hooks; reset the parser past 64 KB.
- **O1** Title-change refresh storm. Fix: ignore `windowtitle*` events, and throttle rather than debounce.
- **O2** Uncapped visit(). Fix: a hard cap per kind.
- **O3** Memory grows with window area, ending in OOM and the unit giving up. Fix: a total-cell budget across panes, one scan at a time globally, and a cap on emitters.
- **D1–D3 Docs:** "friends' names kept in shell.json only" is false (they're also in the 0644 state file). The Remove steps miss the album, the LocalSend key, runtime files and the hook line. SECURITY.md's lists of processes and files are incomplete, and "each with a test" overstates coverage (the Service.qml fixes and some download limits have no test).
- **X1–X3:** branch protection and signed tags; ask GitHub Support to purge the old commits (or accept them); record audio provenance in BACKLOG and a NOTICE file.

Info
- N7 key file mode on regeneration. N8 cancel before Accept. S5 Panel script paths not URL-decoded. S6 `$` in phone names. S7 data/state paths not checked to be absolute. H3 promptvars. H4 IFS. O4 drawing over covering windows. O5 core dumps (add `-p LimitCORE=0`). X4 the LICENSE trailer makes GitHub report NOASSERTION. X5 make the album release immutable. Manifest homepage/repository are empty, and the category differs from the issue's.

## What the reviewers confirmed is sound
- No shell injection anywhere: every process launch is an argv array or quoted positional `sh -c`, and unit names are constants.
- The mpv command set can't load files or run commands.
- Cert pinning is checked on every connection; the stdout protocol can't be injected into.
- Download integrity: tag-pinned, HTTPS-only, size-capped, SHA-256-checked, and downloaded data can't pick its own name. All 28 live release assets match.
- The PPM parser and ledge decoder bound every size before allocating. No prototype pollution.
- No window titles or pixels are rendered, logged or written to disk (core dumps aside).
- No secrets or personal data anywhere in the git history.
