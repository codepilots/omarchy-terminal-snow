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

There are no other dependencies, no network access while running, and nothing runs as root.

## Install

```sh
omarchy plugin add https://github.com/codepilots/omarchy-terminal-snow --enable
```

You can also install it from the plugin marketplace. Then:

- Click the snowflake in the bar to open the settings.
- Right-click it to turn the snow on or off.

## Remove

```sh
omarchy plugin remove io.github.codepilots.terminal-snow
rm -f "${XDG_STATE_HOME:-$HOME/.local/state}/terminal-snow.json"   # optional: saved on/off state
```

Disabling or removing the plugin stops the overlay within a few seconds. The overlay runs as a transient systemd user unit, `terminal-snow-overlay.service`, created with `systemd-run` when you switch the snow on. No unit file is written, so nothing is left in `~/.config/systemd`. The plugin only changes its own entry in `shell.json`, and only when you change a setting.

## Privacy and permissions

- **Window capture:** to find where snow can settle, the overlay captures each matching window every few seconds with `grim -T <window>`. It captures at a reduced size of one pixel per 4×4-pixel cell. A local Python helper turns the image into ledge positions.
- **Nothing is saved or sent.** Images go straight from `grim` into that helper and are never written to disk or sent over the network.
- **Which windows:** only windows whose class matches the Windows tab list are captured. The default list covers foot, Alacritty, kitty, Ghostty and Omarchy's TUIs.
- **Mouse pointer:** the snow blower reads the pointer position from Hyprland's socket, and only while the blower is on.
- **Friends' names:** the names the elves gossip about are a setting, kept in your `shell.json`.

## Control

- **Settings:** left-click the bar button for the panel, which has tabs for Snow, Drifts, Extras, Village, Animals and Windows. Right-click toggles the snow.
- **Settings from scripts or keybinds:** `omarchy-shell io.github.codepilots.terminal-snow-config set <key> <value>`, or `get` to read them all.
- **Make something happen now,** for example from a keybind: `quickshell ipc --path <plugin dir>/overlay call terminal-snow <function>`. The functions are:
  - `carol` and `stopCarol`
  - `elves <chat|gym|snowman|angel|sweep|ladder>`
  - `visit <santa|fox|owl|penguin|seal|explorer>`
  - `visit sleigh`, and `pretend "2026-12-24 21:30"` to preview a date and time (`pretend now` to stop)
  - `stats`, which reports per-window counts.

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

- **What counts:** only commands that run for at least 3 seconds. Set `TERMINAL_SNOW_MIN_SECONDS` to change that.
- **How it works:** the hook writes one line, the time, `ok` or `fail`, and the duration, to `$XDG_RUNTIME_DIR/terminal-snow-event`. Nothing else is recorded, and no extra process is started per command.
- **To stop it:** turn off "Cheer commands" on the Village tab, or remove the line from your shell config.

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
| `tools/el.py` | Development only: the ElevenLabs helper used to make the carols. It reads the key from `ELEVENLABS_API_KEY` (or `ELEVENLABS_OP_REF` with the 1Password CLI). |
| `tools/sao.py` | Development only: renders the sound effects with Stable Audio Open on a local GPU (`sao.py <model dir> <out dir> [names]`, needs `diffusers`). |
| `tests/` | Node tests for the JS models, a Python test for the ledge helper |

## Development

```sh
for t in tests/*.test.js; do node "$t"; done
python3 -B tests/test_ledges.py
omarchy plugin validate .
```

- After editing `overlay/`, turn the snow off and on again.
- After editing `Panel.qml` or `Service.qml`, run `omarchy restart shell`.

## Licence and credits

- **Code:** MIT. See `LICENSE`. The manifest says `MIT AND LicenseRef-TerminalSnow-Carols`: MIT for everything except the carols, which have their own terms.
- **Sound effects:** MIT, like the code. The animal calls, thuds, rumble and sparkle (`overlay/sounds/`, `overlay/*.wav`) were made with [Stable Audio Open](https://huggingface.co/stabilityai/stable-audio-open-1.0), run locally with `tools/sao.py`. Santa's "ho ho ho" is a real recording.
- **Carols are not covered by the MIT licence.** The carols (`overlay/carols/`) are AI-generated, made with [ElevenLabs](https://elevenlabs.io).
  - You may use and redistribute them only as part of Terminal Snow, or a modified version of it.
  - You may not use them on their own or in other works, put them on streaming services, or collect them into a music library.
  - See the note at the end of `LICENSE`.
