# Security

## Reporting a problem

Please open an issue at https://github.com/codepilots/omarchy-terminal-snow/issues. If the details shouldn't be public, open an issue asking for a private contact first, without the details.

## What the plugin touches

Terminal Snow runs as your user and needs no root access. What it reads, writes, starts and fetches is listed under "Privacy and permissions" in the README. In full:

- **Processes it starts:**
  - Two transient user units: the overlay (Quickshell, with `grim` and `python3 -I -B ledges.py` for captures and `pw-play` for sounds) and the album player (`mpv`). Both have memory limits and core dumps switched off.
  - From the panel, only when you click: `album/get-album.sh` (`curl`, `jq`, `sha256sum`), `album/send-to-phone.py` (`openssl`, `ip`, and `gio` for USB phones), and `xdg-open` for the booklet and the album folder.
- **Screen captures:** it captures terminal windows to find the text, in memory only.
- **Files it writes:**
  - The state file `~/.local/state/terminal-snow.json` (mode 0600; it holds a copy of your settings).
  - In `$XDG_RUNTIME_DIR`: the event file (if you use the shell hooks), the album's control socket, and a throwaway LocalSend identity while a phone search or send runs.
  - The album in `~/.local/share/terminal-snow/album` once you download it, and the album files on your phone when you send them.
- **Network:** two things only, and both only when you ask. The album download comes from this repo's GitHub release. The phone search and send use LocalSend on your local network.

The full attack-surface inventory, with every check and the risk left over, is in [THREAT-MODEL.md](THREAT-MODEL.md).

## Review, December 2026 (0.28.1 to 0.28.3)

A marketplace reviewer found that the shell hooks fell back to a shared `/tmp/terminal-snow-event` when `XDG_RUNTIME_DIR` was unset. On a machine with other users, someone could plant a symlink there and have a long command overwrite one of your files. That was fixed in 0.28.1.

The reviewer's second finding was in sending the album to a phone. The replies to an upload and to a cancel were read with no size limit and no overall time limit, so a hostile device on the Wi-Fi, once picked as the phone, could keep the helper running indefinitely or make it use more and more memory. That was fixed in 0.28.3, together with the other exchanges in the send that had the same gap.

After that, the whole plugin had an independent code review in three parts: the in-shell service, panel and hooks; the download and phone-sending helpers; and the overlay and its capture helper. The reviewers checked for injection, unsafe paths, hostile network peers and tampered downloads. None found an exploitable issue. The hardening and logic fixes below are in 0.28.2, each with a test that fails on the code before the fix.

### Fixed

- **Runtime files.** The hooks, the event file and the album's control socket now live only in `$XDG_RUNTIME_DIR`, with no fallback to `/tmp`. The hooks write only if that directory is yours and isn't a symlink, and the event file must be missing or a regular file you own. Without `XDG_RUNTIME_DIR` they do nothing. (0.28.1)
- **Album download** (`album/get-album.sh`):
  - It uses HTTPS only, redirects included, with TLS 1.2 or later and at most 5 redirects.
  - Each file is cut off at its exact size from `album/album.json`, even when the server sends no length, so a tampered or redirected download can't fill the disk.
  - It gives up on a link that can't connect within 20 seconds, or that stays below 2 KB/s for a minute.
  - Size and SHA-256 are both checked before a file is installed.
  - Cancelling stops curl, and a partial file is always deleted.
  - `--from` checks sizes too.
  - Why no signature: `album.json` ships with the plugin's code and pins every file's size and checksum. Anyone able to change it could also change the script that checks it, so a detached signature would add nothing.
- **Phone search** (`album/send-to-phone.py`). A device on the same Wi-Fi can no longer crash or stall the search:
  - Replies that aren't JSON objects are ignored.
  - An announced port is used only if it's a whole number from 1 to 65535. This covers `Infinity`, NaN, decimals, booleans and long digit strings.
  - A watchdog cuts off a peer that trickles bytes.
  - At most 64 announcing devices are kept, and only those on your own networks.
  - A phone found only through its announcement is now contacted on the port it announced.
- **Sending to a phone** (`album/send-to-phone.py`). Once you pick a phone, every exchange with it is bounded, so a hostile device that answers as a phone can't keep the helper running or grow its memory (0.28.3):
  - Every reply (to the request to send, to each upload and to a cancel) is capped at 64 KB. A bigger one stops the send.
  - Every request has an overall deadline, not just a per-read timeout that a device trickling bytes could dodge: 150 seconds for the request to send (time to tap Accept), each file's size at 256 KB/s plus a minute for its upload, and 10 seconds for a cancel. A reply cut off at the deadline is treated as no answer.
  - The phone's plan for the transfer must be a JSON object with a short text session ID, and a text token for each file it asks for, naming only files we offered. Anything else stops the send with a message instead of a crash.
- **Album after a shell restart** (`Service.qml`):
  - A running album is no longer restarted from track 1.
  - An album started by the snow keeps that link: it waits for the first player check, saves the link and restores your saved settings.
  - The album player stops when the plugin is removed. After a disable it keeps playing until you stop it in the bar.
- **bash hook:**
  - It times commands through `PS0` instead of a DEBUG trap, so time idle at the prompt doesn't count and other tools' DEBUG traps are left alone.
  - It keeps itself first in `PROMPT_COMMAND`, so a prompt theme loaded after it, such as starship, can't hide a failed command.
  - Sourcing it twice is harmless.
- **Ledge data** (`overlay/ledges.py`, `Model.decodeLedges`). After the 40,000-cell cap, a neighbour that was cut off is dropped, so snow can't flow into cells that no longer exist. The decode size limit was raised to fit the largest real output.

## Second review, December 2026 (0.28.4)

A further adversarial review in four parts covered the in-shell service, panel and hooks; the phone search, send and download; the overlay and its capture helper; and the supply chain, history and documentation. Each fix below comes with a test that fails on 0.28.3, unless the note says it doesn't have one. A fresh reviewer then checked the fixes, and its findings were fixed and checked again.

- **Sending to a phone:**
  - The overall deadline now also covers connecting and the TLS handshake. Before this, a device that stalled the handshake past the deadline could get round the 0.28.3 limit and keep the helper running indefinitely.
  - Errors are reported as fixed messages, so a device can't put its own text in the panel.
  - Cancelling while the phone shows Accept now tells the phone.
- **Phone search:**
  - One deeply nested announcement could end the search (Python raises `RecursionError`, not a JSON error). Now it's ignored.
  - Devices off your networks no longer count towards the 64-announcement limit.
  - At most 32 phones are listed.
- **No tracking identity:** the LocalSend identity used to be one certificate kept for ten years, which a device on any network could recognise. Each search and each send now makes a fresh one in a private temporary directory and deletes it at the end.
- **USB phones:**
  - Storage names `.` and `..` and names with control characters are refused.
  - Only real `gio` mount lines count.
  - `gio`'s error text, which can quote the device's own strings, goes to the log instead of the panel.
- **Shell hooks:**
  - With `set -e`, a failing test such as `[ -f x ] && …` closed the terminal. Now it doesn't.
  - Under `set -u` with no `XDG_RUNTIME_DIR`, every prompt printed an error and the rest of `PROMPT_COMMAND` stopped running. That's fixed too.
  - They also cope with an `IFS` containing digits, `promptvars` switched off, a failed write, and a `TERMINAL_SNOW_MIN_SECONDS` that isn't a number. zsh used to evaluate that variable as arithmetic, which can run commands, so it must now be digits.
- **Settings and state file:**
  - Only known settings with short values are saved or accepted over IPC. Before, 16 long values pushed the state file past the 16 KB its readers accept, and the overlay then silently ignored every change.
  - The state file is now readable only by you.
  - Relative `XDG_*` directories are ignored, as the XDG spec says.
- **Album player:** it refuses a runtime directory that isn't yours or that others can write to, so another user can't take over its control socket. It now has memory and CPU limits too.
- **Overlay:**
  - Window title changes, which any app or web page can make, no longer trigger refreshes, and refreshes are throttled.
  - The `visit` IPC can no longer add animals without limit.
  - At most two captures run at once, and window grids share a budget of 2.5 million cells (at most 1 million per window), so very large windows can't run the overlay out of memory.
  - Core dumps are off, so a crash can't write a capture to disk.
  - The capture helper runs in Python's isolated mode.
  - Every text item is plain text.
- **Docs:** this file and the README now list every process, file and network use, the full Remove steps, and that the hooks keep writing when the reactions are off.

Not covered by a test: the QML-only parts (the scan limiter, the budget recorded per scan, the chmod, and the unit limits). These were checked by review and run live in a sandboxed overlay on three test windows: at most two captures ran at once, and the `visit` cap held.

### Remaining items closed (also 0.28.4)

- **Windows on top:** when another window covers a snowy terminal (a floating or pinned window, or the special workspace), that terminal's snow is hidden at once and pauses (it fades back in when uncovered), and a covered terminal gives up any carol it was about to start. Before, the drifts traced the hidden text over the covering window, which showed up in screen shares.
- **Paths:** the overlay's own paths and the booklet and cover links are decoded or percent-encoded, so an install or data path containing spaces, `#`, `?` or `%` works.
- **Hyprland socket:** its path is built only from an absolute runtime directory and a well-formed instance signature; otherwise the cursor isn't tracked.
- **Window-class patterns:** they're matched in linear time on the first 256 characters of a class, so no pattern and class can make matching slow.
- **Focus events:** a focused window changing its title no longer triggers refreshes.
- **Phone names:** control and format characters, bidi overrides included, are removed from device names, models and types.
- **Which networks are searched:** container, VM and VPN interfaces (`docker`, `br-`, `veth`, `virbr`, `wg`, `tun`, `tailscale` and the like) are skipped.
- **Dev tools:**
  - `album_art.py` accepts only `https://` image URLs, with a timeout and a size cap.
  - `el.py` reports a failed `op read`.
  - `album_booklet.py` checks its numbers and slugs.
  - `album_excerpts.py` keeps the cover, booklet and art pins when it rewrites `album.json`.
- **Repository:**
  - `main` can't be force-pushed or deleted, and the `album-*` tags can't be moved or deleted.
  - New releases are immutable.
  - `LICENSE` is plain MIT, with the asset credits in the README.
  - The README and backlog now record that the early ElevenLabs audio was replaced and the history rewritten.

### Outstanding minor issues

These are low-risk items still open, or accepted with a reason. None has a known way to be exploited.

Shell hooks:
- **Pipeline exit codes:** the bash hook resets `PIPESTATUS` before a prompt theme reads it, so a prompt that shows each pipeline command's exit code sees only the last one. `$?` is correct.
- **starship:** with starship 1.27, the bash hook's prompt function runs twice per prompt, and the second run does nothing. The same happens with a bash 5.1+ `PROMPT_COMMAND` array, where only the first element is rearranged.
- **Old hook in open shells:** a shell that loaded the old (0.28.0 and earlier) bash hook keeps its DEBUG trap after re-sourcing, until you open a new shell.

Service and overlay:
- **Album with the snow:** if the first `systemctl is-active` check never completes, the album won't follow the snow for that session.
- **What the cover check can't see:** popup menus, and launcher or notification windows (layer-shell surfaces), aren't in Hyprland's window list, so snow can still be drawn over them. A change of stacking order without a change of focus is only noticed at the next refresh.
- **Memory with many windows:** every snowing window runs its own drawing worker. The capture grids share a budget, but the workers' own memory grows with the number of windows, up to the overlay's 900 MB limit.
- **mpv's reply line:** the album's control-socket reader has no line-length cap, because Quickshell's line parser has no limit setting. Accepted: the socket sits in your private runtime directory, so only your own processes can reach it.
- **File sizes:** the state and event files are read in full before their size limits apply, because Quickshell's FileView can't check a size first. Accepted: both files are yours.

Network:
- **Which networks it scans:** the search sweeps every private network on a real interface (wired or Wi-Fi). Virtual interfaces are skipped by name, so an unusually named bridge or tunnel would still be swept.
- **Older curl:** `--max-filesize` only stops a stream with no stated length on curl 8.4 or later. Older curl still rejects the file, but only after it has fully downloaded.

Repository:
- **Updates follow the release branch:** `omarchy plugin add` and `omarchy plugin update` clone and fast-forward to this repository's default branch, `stable`. Releases are tagged `v<version>` and only reviewed commits are promoted to `stable`; work on `main` isn't installed until promoted. Commits and tags aren't signed.
- **Old commits on GitHub:** two commits from before the audio was re-made (when the carols and effects came from ElevenLabs) are still served by GitHub, though no branch contains them. Removing them needs GitHub Support; a request has been prepared.

## Tests

```sh
for t in tests/*.test.js; do node "$t"; done
python3 -B tests/test_ledges.py
python3 -B tests/test_send_to_phone.py   # local mock peers only
python3 -B tests/test_get_album.py       # local HTTPS mock only
bash tests/test_hooks.sh                 # tests zsh and fish too when installed
```
