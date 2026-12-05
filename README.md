# Terminal Snow

![Terminal Snow](preview.png)

Your ultimate Omarchy shell plugin for festive cheer. It starts with snowfall over your terminal and TUI windows. The snow settles on text, lines or a colour you choose. The drifts slump, blow in the wind, slide off in small avalanches and slowly melt. Snow that lies long enough turns to ice, and icicles grow underneath as it melts.

All of these extras can be switched on or off:

- A Christmas-tree forest with fairy lights.
- Reindeer that graze moss.
- An elf village of log cabins. The elves chat, sing carols, build snowmen, make snow angels, sweep their doorsteps, climb ladders, skate, feed the reindeer, and go off exploring.
- Arctic foxes, snowy owls, penguins and seals.
- Visits from Santa, and his sleigh on Christmas Eve.
- Day and night, changing weather, and a Christmas countdown through December. After dark the elves carry torches, the reindeer wear fairy lights in their antlers, and owls' and foxes' eyes shine.
- A snow blower that follows your mouse pointer, because sometimes you need to see what you are working on.
- Sounds, no really, sound effects and music.

It is a click-through overlay, so you can even try it on other applications if you want to. Oh and if your turn the settings up to 11, it turns your computer into a space heater.

## Requirements

- Omarchy Quattro (Quickshell shell, Hyprland), with a systemd user session.
- `grim`, to read window contents. Omarchy includes it.
- `python3`, to find ledges in the window image. Standard library only.
- PipeWire's `pw-play`, for the animal and Santa sounds. Omarchy includes it. Without it, those sounds are simply skipped.
- `mpv`, only for the optional village album. Omarchy includes it, and its `mpv-mpris` script, which puts the album in the bar's media controls.

There are no other dependencies and nothing runs as root. It goes on the network only when you ask: Download and Send to a phone on the Album tab.

## Install

```sh
omarchy plugin add https://github.com/codepilots/omarchy-terminal-snow --enable
```

You can also install it from the plugin marketplace. Installs and updates follow this repository's current release rather than work in progress on `main`.

Then:

- Click the snowflake in the bar to open the settings.
- Right-click it to turn the snow on or off.

## Remove

```sh
omarchy plugin remove io.github.codepilots.terminal-snow
```

To remove everything it left behind as well (all optional):

```sh
systemctl --user stop terminal-snow-album.service                  # if the album is still playing
rm -rf "${XDG_DATA_HOME:-$HOME/.local/share}/terminal-snow"        # the downloaded album
rm -f "${XDG_STATE_HOME:-$HOME/.local/state}/terminal-snow.json"   # on/off state and a copy of your settings
rm -rf "${XDG_STATE_HOME:-$HOME/.local/state}/terminal-snow"       # LocalSend identity from 0.28.3 and earlier (no longer used)
```

Then delete the `source …/hooks/terminal-snow.*` line from your shell config if you added one; otherwise every new shell reports the missing file.

Disabling or removing the plugin stops the overlay within a few seconds. The album, if it's playing, stops when you remove the plugin while it's enabled; after a disable it keeps playing until you stop it from the bar's media controls (or `systemctl --user stop terminal-snow-album.service`). The overlay runs as a transient systemd user unit, `terminal-snow-overlay.service`, created with `systemd-run` when you switch the snow on. No unit file is written, so nothing is left in `~/.config/systemd`. The plugin only changes its own entry in `shell.json`, and only when you change a setting.

## Privacy and permissions

- **Window capture:** to find where snow can settle, the overlay captures each matching window every few seconds with `grim -T <window>`. It captures at a reduced size of one pixel per 4×4-pixel cell. A local Python helper turns the image into ledge positions.
- **Nothing is saved or sent.** Images go straight from `grim` into that helper and are never written to disk or sent over the network. Core dumps are switched off for the overlay and the helper, so a crash can't write a capture to disk either.
- **Which windows:** only windows whose class matches the Windows tab list are captured. The default list covers foot, Alacritty, kitty, Ghostty and Omarchy's TUIs. An app chooses its own class, so an app that calls itself `foot` is captured too.
- **Mouse pointer:** the snow blower reads the pointer position from Hyprland's socket, and only while the blower is on.
- **Friends' names:** the names the elves gossip about are a setting, kept in your `shell.json` and copied, with the other settings, into the overlay's state file (`~/.local/state/terminal-snow.json`, readable only by you).
- **Send to a phone only talks to your local network when you ask.** The search button sends one LocalSend announcement to the multicast group and one request to each address on your private local networks, up to a /22 (1,022 addresses) each (not the tailnet), and lists the phones that answer (at most 32). Nothing is sent until you pick a phone and it accepts. Each search or send uses a throwaway LocalSend identity, made fresh and deleted when it finishes, so phones and other devices can't recognise the laptop from one network to the next.
- **The village album is the only download, and only on request.** Nothing is fetched until you click Download on the Album tab (or run `album/get-album.sh`). It then fetches twelve MP3s plus cover art, lyrics and liner notes, about 66 MB, from this plugin's GitHub release with `curl`, over HTTPS only. Each file is checked against the size and SHA-256 in `album/album.json` before it is used, and a download that runs past its expected size, stalls, or is redirected off HTTPS is stopped and deleted. `album.json` ships with the plugin's code, so a swapped file on the release or in transit is rejected. They go in `~/.local/share/terminal-snow/album`. To delete them, run `album/get-album.sh --remove`.

Security review notes, what was fixed and the minor issues still open: [SECURITY.md](SECURITY.md).

## Control

- **Settings:** left-click the bar button for the panel, which has tabs for Snow, Drifts, Extras, Village, Album, Animals and Windows. Right-click toggles the snow.
- **Settings from scripts or keybinds:** `omarchy-shell io.github.codepilots.terminal-snow-config set <key> <value>`, or `get` to read them all.
- **The album from a keybind:** `omarchy-shell io.github.codepilots.terminal-snow album <play|pause|next|prev|stop|status>`. It works with the snow on or off.
- **Make something happen now,** for example from a keybind: `quickshell ipc --path <plugin dir>/overlay call terminal-snow <function>`. The functions are:
  - `carol` and `stopCarol`
  - `album`, which says whether the album is playing (the tree carols wait while it does)
  - `elves <chat|gym|snowman|angel|sweep|ladder>`
  - `visit <santa|fox|owl|penguin|seal|explorer>`
  - `visit sleigh`, and `pretend "2026-12-24 21:30"` to preview a date and time (`pretend now` to stop)
  - `stats`, which reports per-window counts.

## The village album

The elves have an album: *Terminal Snow Village*, twelve songs and an hour long, following one winter's day in the village from the morning sweep to the carol round the tree. It comes with cover art for every song, lyrics and liner notes. A 30-second chorus from each song is part of the carol rotation round the village tree, alongside the three original carols. To hear the full songs:

1. Open the Album tab and click Download (about 66 MB, see Privacy above).
2. Press play, or click a song to play from there.

The Album tab has the cover (it follows the song that's playing), play/pause, previous, next and stop, the twelve songs with their lengths, and its own volume. The book button opens the album booklet (`booklet.html`: liner notes, art and lyrics, offline) in your browser; `NOTES.md` and `LYRICS.md` sit beside it.

**Send to a phone** (on the Album tab) copies the 12 songs (art and lyrics embedded) and the cover to a phone:

- **iPhone or Android, over Wi-Fi:** open the free [LocalSend](https://localsend.org) app on the phone, on the same network, and click the search button. Pick the phone, then tap Accept on it. On an iPhone the songs land in Files › On My iPhone › LocalSend; on Android, in Downloads. The plugin speaks LocalSend's open protocol itself (`album/send-to-phone.py`, Python standard library only), so the laptop doesn't need the LocalSend app. It finds phones by LocalSend's multicast announcement and by asking each address on your private local networks (up to a /22 each) on port 53317. The phone's self-signed certificate is pinned between finding it and sending.
- **Android over USB:** plug it in, unlock it and choose File transfer; the songs go to Music/Terminal Snow Village through GIO (gvfs-mtp).

iPhones can't take music over USB without Apple's own sync, so for an iPhone it's LocalSend.

The songs play in order, on a loop, in `mpv` with no window, as the user unit `terminal-snow-album.service`. So they also show in the bar's media controls, with each song's title and art, and keep playing across shell restarts. Play it whenever you like: it doesn't need the snow. To have it start with the snow instead, turn on "Start the album when the snow starts"; then it also stops when the snow stops. The tree carols wait while the album plays.

## Elves that react to your commands

The elves can cheer when a long command succeeds, and groan when one fails. They need a small hook in your shell. Nothing is installed automatically, so add the line for your shell yourself:

```sh
# bash (~/.bashrc)
source ~/.config/omarchy/plugins/io.github.codepilots.terminal-snow/hooks/terminal-snow.bash
# zsh (~/.zshrc)
source ~/.config/omarchy/plugins/io.github.codepilots.terminal-snow/hooks/terminal-snow.zsh
# fish (~/.config/fish/config.fish)
source ~/.config/omarchy/plugins/io.github.codepilots.terminal-snow/hooks/terminal-snow.fish
```

- **What counts:** only commands that run for at least 3 seconds (bash needs 4.4 or later; the bash hook times commands through `PS0`, so a prompt theme that replaces `PS0` after it turns the bash timing off). Set `TERMINAL_SNOW_MIN_SECONDS` to change that.
- **How it works:** the hook writes one line, the time, `ok` or `fail`, and the duration, to `$XDG_RUNTIME_DIR/terminal-snow-event`. Nothing else is recorded, and no extra process is started per command. It writes only inside that private runtime directory (it must be yours), never follows a symlink, and does nothing if `XDG_RUNTIME_DIR` isn't set.
- **To stop it:** remove the line from your shell config. Turning off "Cheer commands" on the Village tab only stops the elves reacting; the hook still writes the line.
- **It stays out of the way:** it works under `set -e`, `set -u` (zsh: `errexit`, `nounset`) and any `IFS`, never closes the shell if the write fails, and with `shopt -u promptvars` it simply does nothing.

## CPU

Expect roughly 20–65% of one CPU core while it snows, less while you're typing (the window you type in stops snowing). It depends on how many windows, trees and animals you have. The Animation rate setting (Snow tab) trades smoothness of the elves and animals for CPU. Turn down the tree count, animals or flake size on a slow machine. The overlay runs in its own process with a 900 MB memory limit, so it can't stall the bar.

**Refresh rate** (Extras tab) caps how often the whole overlay redraws: Display, 60, 30 or 20 fps. Qt Quick has no frame cap of its own, so a capped overlay draws offscreen at that rate and the window shows the latest snapshot. Measured on a 4K laptop screen with one busy terminal, the overlay used about 55% CPU at Display, 49% at 30 and 43% at 20. Lower rates look a little choppier.


## Layout

| Path | What |
|------|------|
| `manifest.json` | Plugin manifest: kinds, settings schema, defaults |
| `Service.qml` | Thin in-shell service: on/off state, starts and stops the overlay |
| `Panel.qml` | Bar button, settings panel, config IPC |
| `overlay/` | Standalone Quickshell config that draws everything: `shell.qml`, `SnowPane.qml`, one QML file per character, and the pure-JS models (`Drift`, `Fauna`, `Village`, `Wildlife`, `Lights`, `Trees`). Drifts are drawn on a worker thread (`DriftDraw.mjs`, `drawWorker.mjs`). Also `ledges.py`, sounds and carols. |
| `i18n/en.json` | Panel strings |
| `tools/el.py` | Development only: the ElevenLabs helper that made the original carol plans (lyrics and styles). It reads the key from `ELEVENLABS_API_KEY` (or `ELEVENLABS_OP_REF` with the 1Password CLI). Nothing shipped is made with it now. |
| `tools/acestep_carols.py` | Development only: renders the carols with ACE-Step 1.5 on a local GPU from `overlay/carols/*.plan.json` (run from an ACE-Step checkout; see the script's header). |
| `album/` | `album.json` (song list, sizes, SHA-256s, release URL), `get-album.sh`, which downloads and checks the full album, and `send-to-phone.py`, which sends it to a phone (LocalSend or Android USB) |
| `tools/album_art.py`, `tools/album_booklet.py` | Development only: generate the album artwork through OpenRouter (`OPENROUTER_API_KEY`, `ART_MODEL=openai/gpt-image-2`), then set the cover title, write `booklet.html`, `NOTES.md` and `LYRICS.md`, tag the MP3s (art, lyrics) and refresh `album/album.json` |
| `tools/album_excerpts.py` | Development only: levels the rendered album, cuts the 30 s chorus excerpts (`overlay/carols/albumNN.mp3`), encodes the full songs for the release and writes `album/album.json` |
| `tools/sao.py` | Development only: renders the sound effects with Stable Audio Open on a local GPU (`sao.py <model dir> <out dir> [names]`, needs `diffusers`). |
| `tests/` | Node tests for the JS models, a Python test for the ledge helper, a shell test for the command hooks, and mock-server tests for the album download and the phone search and send |

## Development

```sh
for t in tests/*.test.js; do node "$t"; done
python3 -B tests/test_ledges.py
bash tests/test_hooks.sh
python3 -B tests/test_send_to_phone.py   # local mock phones only (search and send)
python3 -B tests/test_get_album.py       # local HTTPS mock only
omarchy plugin validate .
```

- After editing `overlay/`, turn the snow off and on again.
- After editing `Panel.qml` or `Service.qml`, run `omarchy restart shell`.

## Licence and credits

- **Code:** MIT. See `LICENSE`.
- **Sound effects:** MIT, like the code. The animal calls, thuds, rumble and sparkle (`overlay/sounds/`, `overlay/*.wav`) were made with [Stable Audio Open](https://huggingface.co/stabilityai/stable-audio-open-1.0), run locally with `tools/sao.py`. Santa's "ho ho ho" is a real recording.
- **History:** the first sound effects and carols were made with ElevenLabs. On 29–30 November 2026 the history was rewritten so that every commit on `main` carries the re-made audio instead; older commit messages and backlog notes still mention the earlier sounds.
- **Carols and album:** MIT, like the code. The three carols and the *Terminal Snow Village* album (the excerpts in `overlay/carols/` and the full songs on the release) were made with [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5), run locally. The carols were made with `tools/acestep_carols.py`.
- **Album lyrics:** MIT. Written by Gemini 4 Neon (Google), whose terms don't claim ownership of generated content.
- **Album artwork:** MIT. AI-generated with OpenAI GPT Image 2 (via OpenRouter); OpenAI's terms assign the output to the customer. The title is set by hand.
