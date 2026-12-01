# Security

## Reporting a problem

Please open an issue at https://github.com/codepilots/omarchy-terminal-snow/issues. If the details shouldn't be public, open an issue asking for a private contact first, without the details.

## What the plugin touches

Terminal Snow runs as your user and needs no root access. What it reads, writes, starts and fetches is listed under "Privacy and permissions" in the README. In short:

- **Processes it starts:** two transient user units, the overlay and the album player (mpv).
- **Screen captures:** it captures terminal windows to find the text, in memory only.
- **Files it writes:** a state file in `~/.local/state`, one event file in `$XDG_RUNTIME_DIR` (if you use the shell hooks), and the album in `~/.local/share` once you download it.
- **Network:** two things only, and both only when you ask. The album download comes from this repo's GitHub release. The phone search and send use LocalSend on your local network.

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

### Outstanding minor issues

These are low-risk suggestions from the review, not yet done. None has a known way to be exploited today.

Hooks and service:
- **Pipeline exit codes:** the bash hook resets `PIPESTATUS` before a prompt theme reads it, so a prompt that shows each pipeline command's exit code sees only the last one. `$?` is correct.
- **starship:** with starship 1.27, the bash hook's prompt function runs twice per prompt, and the second run does nothing. The same happens with a bash 5.1+ `PROMPT_COMMAND` array, where only the first element is rearranged.
- **Old hook in open shells:** a shell that loaded the old (0.28.0 and earlier) bash hook keeps its DEBUG trap after re-sourcing, until you open a new shell.
- **Runtime directory permissions:** the hooks check that `$XDG_RUNTIME_DIR` is yours, but not that it isn't group- or world-writable. It is 0700 on standard systems.
- **Album player limits:** the album player unit has no memory or CPU limits, unlike the overlay. mpv is also given file paths without a preceding `--`. Those paths are always absolute.
- **Album with the snow:** if the first `systemctl is-active` check never completes, the album won't follow the snow for that session.
- **Booklet link:** the booklet `file://` URL in `Panel.qml` isn't percent-encoded, so a data directory with `#`, `?` or `%` in its name breaks the link.
- **Setting lengths:** settings set over IPC are capped at 1024 characters. Tighter limits for individual keys would keep `shell.json` small.

Overlay:
- **Window-class patterns:** these are built from your settings but matched against any app's class. Merging repeated `*` and testing only the first 256 characters of a class would rule out slow matching.
- **Speech bubbles:** elf and Santa bubbles, which can show your `elfFriends` names, should set `textFormat: Text.PlainText`.
- **File sizes:** the state and event files are read in full before their size limits apply. Both are yours, so the risk is low.
- **Paths with spaces:** in `overlay/shell.qml`, the overlay's own `file://` paths aren't URL-decoded, so an install path with spaces would break the capture helper and sounds.
- **Hyprland socket path:** it is built from environment variables without the checks `Model.runtimeFile` applies. It fails safely today.
- **Memory with many windows:** every snowing window runs its own drawing worker. Many terminal-like windows could push memory towards the overlay's 900 MB limit.
- **Ledge grid size:** `decodeLedges` could also require whole-number grid sizes.

Phone search and dev tools:
- **Device names:** a phone's name, model and type come from the device itself. They're shown as plain text, but control and bidirectional characters aren't stripped, and with trust on first use a device can name itself after your phone. Only the public album is ever sent.
- **Which networks it scans:** the search sweeps every private network interface, including container bridges and VPNs. It could be limited to the default route or to Wi-Fi.
- **USB phones:** the storage name from the phone goes into the copy path with `/` left unescaped (`quote(..., safe='')` would fix that).
- **Key folder permissions:** the LocalSend key directory isn't re-tightened to 0700 if it already exists. The key itself is created 0600.
- **Older curl:** `--max-filesize` only stops a stream with no stated length on curl 8.4 or later. Older curl still rejects the file, but only after it has fully downloaded.
- **Dev tools:**
  - `tools/album_art.py` should accept only `https://` image URLs and set a timeout.
  - `tools/el.py` drops `op read` errors without a message.
  - `tools/album_booklet.py` could cast the track and bpm numbers with `int()`.

## Tests

```sh
for t in tests/*.test.js; do node "$t"; done
python3 -B tests/test_ledges.py
python3 -B tests/test_send_to_phone.py   # local mock peers only
python3 -B tests/test_get_album.py       # local HTTPS mock only
bash tests/test_hooks.sh                 # tests zsh and fish too when installed
```
