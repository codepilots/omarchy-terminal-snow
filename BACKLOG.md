# Backlog

The ideas list Terminal Snow was built from, grouped by theme. Wording is kept close to the original; notes in *italics* are implementation remarks. Tick an item and add the version when it ships.

## Elves

- [x] **E1 Elf conversations.** *(0.19.0: elvish chats with speech bubbles about a friend from `elfFriends` (empty = the reindeer), naughty/nice verdict, the nice verdict sends one elf home for a present.)* When two elves meet, they chat in speech bubbles in a new elvish language about one of the user's friends, decide whether they're naughty or nice, and pick a present.
  *The friends' names should be a setting kept in `shell.json`, not committed to this repo.*
- [x] **E2 Gymnastics.** *(0.19.0: pyramid on two elves' shoulders, a flip off, bows and cartwheels.)* When three elves meet, they put on an impromptu gymnastics display.
- [x] **E3 Carol singing.** *(0.18.0: three ~30 s carols (first made with ElevenLabs, since re-made with ACE-Step 1.5; see README credits) in `overlay/carols/`, village tree in a plaza by the workshop, settings on the Village tab; `quickshell ipc --path overlay call terminal-snow carol` sings one now.)* Every so often the elves gather round a tree in the village and sing one of three songs composed with ElevenLabs. *(0.26.0: carols re-made locally with ACE-Step 1.5, now MIT.)* *(0.27.0: plus a 30 s chorus from each of the 12 songs on the ACE-Step album* Terminal Snow Village*; the full album, with cover art per song, lyrics and liner notes, is an optional, checksummed download from the GitHub release, played in mpv from its own Album tab (play any time, or start with the snow), and Send to a phone (LocalSend over Wi-Fi for iPhone and Android, or Android over USB).)*
  *Needs a village tree (trees are currently kept off the village site) and audio assets.*
- [x] **E4 Snowmen.** *(0.19.0: built from the village ground's snow (conserved), up to two, melt after 8 min.)* Elves occasionally build a snowman when they find a snowdrift.
  *Should use up drift snow, so material is conserved.*
- [x] **E5 Snow angels.** *(0.19.0: lie down, flap, leave an imprint that fades over 2 min.)* Elves can make snow angels.
- [x] **E6 Sweeping.** *(0.19.0: the doorstep snow is brushed 4 cells to each side, none lost.)* Elves occasionally brush snow away from in front of their house.
  *Builds on the trodden-ground cap; the swept snow should go somewhere.*
- [x] **E7 Feeding reindeer.** *(0.19.0: elf holds out a carrot; the reindeer stops, faces it and gets less hungry.)* Elves feed any reindeer they meet.
- [x] **E8 Ladders.** *(0.19.0: to a ledge above the village, or a cabin's eaves (brushing that side of the roof clear, the snow falls as clumps).)* Elves occasionally get out a ladder and climb up to a ledge.
- [x] **E9 Ice skating.** *(0.19.0: kneel to put skates on at the edge, glide across faster, take them off at the far side.)* Elves put on skates to cross an ice pool and take them off at the other end. *Depends on I1.*

- [x] **E10 Explorers.** *(0.19.1: `explorers` (0-4, default 2) elves leave the village one at a time, keep heading one way, leap off ledge ends to other ledges, stop to look about and wave at animals and Santa; after 1-2.5 min they work their way back (hopping toward the village row) and go in through a door, or pop home if lost for 2 min. 0.20.2: they jump about one line (not the reindeer's height), climb ladders to ledges too high to jump to (also to get home), and skate across ice when those elf settings are on. 0.20.3: each explorer out at once has its own goal (high: climb to the top; low: work downward; far: to the end of the line and back; animals: seek out and feed reindeer, foxes and penguins), and they set off in opposite directions; any explorer feeds animals it meets (carrot for reindeer, fish for foxes and penguins) when Feed reindeer is on.)* Let a couple of elves explore the screen beyond the village.

## Reindeer

- [x] **R1 Reindeer sounds.** *(0.19.0: grunts (3 takes; first ElevenLabs, since re-made with Stable Audio Open), now and then and when fed; `reindeerSounds`.)*
- [x] **R2 Jump height setting.** *(0.19.0: `reindeerJump` in text lines (1-10); line height is estimated from the window's ledges.)* A setting for how many lines the reindeer can jump up.
- [x] **R3 Calves slipping.** *(0.19.0: calves on ice sometimes slip, slide splay-legged and wobble.)* Calves now and then lose their footing on an ice pool. *Depends on I1.*

## Santa

- [x] **S1 Santa visits.** *(0.19.0: every `santaMinutes` (+-1/3) Santa twinkles in (village first), says Ho ho ho (TTS) to elves/animals he meets, twinkles out after ~50 s.)* Santa appears occasionally and, holding his belly, says "ho ho ho" to any animals or elves he meets.

## New animals

- [x] **A1 Arctic foxes.** *(0.19.0: trot, listen, pounce nose-first into deep snow (throws it up), shake off; yips.)*
- [x] **A2 Snowy owls.** *(0.19.0: perch on tree tops, cabin roofs and chimneys, fly curved paths between them, hoot.)* They fly around, perch on trees, and have owl calls.
- [x] **A3 Seals (option).** *(0.19.0 (option `seals`): one breathing hole per ice pool; seals rise, look about, bark, sometimes haul out to rest.)* Seals come up out of holes in the ice.
- [x] **A4 Penguins (option).** *(0.19.0 (option `penguins`): waddle; belly-slide on long runs, often off the end of the ledge.)* Penguins occasionally slide on their bellies at speed, often off the edge of a ledge.
- [x] **A5 Penguin hats (option).** *(0.19.0: five knitted designs (stripes, snowflake, ear flaps), `penguinHats`.)* Cute knitted hats in different designs.
- [x] **A6 Penguin dives.** *(0.19.0: a penguin near a seal hole dives in and pops out of a hole a few seconds later.)* Penguins can dive into a seal's breathing hole. *Depends on A3 and A4.*

## Ice and snow

- [x] **I1 Ice pools.** *(0.19.0: snow lying `iceMinutes` turns to ice (runs of 4-24 cells, up to 4 pools, thaw after twice that); nothing settles or slumps onto it.)* Snow that has sat on a ledge for x minutes may turn into an ice pool, where no snow settles.
- [x] **I2 Icicles.** *(0.19.0: hang from the underside of text and lines (ledges.py measures the ink below each ledge) in patchy clusters, as snow melts; `icicleLength` (4-60 px, default 24) sets how long the longest grow, most are shorter (0.20.1), sublimate when bare, the blower knocks them off; `iciclesTop` for the window top.)* As snow melts, icicles grow under ledges and, as an option, along the top of the window.

## Scenery

- [x] **D1 Fairy lights.** *(0.19.0: catenary strings with twinkling bulbs between trees/cabins within `lightsDistance`, only between things at about the same height.)* Strings of lights between trees and elf houses that are within a set distance of each other.

## Sound

- [x] **N1 Better sound effects.** *(0.19.0: new thuds and avalanche rumble (first ElevenLabs, since re-made with Stable Audio Open); plus fox, owl, seal, penguin, sparkle and Santa sounds (`animalVolume`).)* Use ElevenLabs to make more realistic sound effects.
  *The first sounds were made with `tools/el.py` (ElevenLabs). None of that audio ships now: the effects are Stable Audio Open (`tools/sao.py`), the carols ACE-Step 1.5 (`tools/acestep_carols.py`), and Santa's "ho ho ho" a real recording.*

## Settling

- [x] **L1 Static-text ledges.** *(0.19.0: `steadySeconds` (0-60): text must stay put that long before it holds snow.)* A setting so text only counts as a ledge once it has stayed put for n seconds.

## Round 2 (suggested 2026-11-29)

- [x] **P1 Performance pass.** *(0.21.0: elves and animals update at `animationRate` (10-30/s, default 20, was 30) — the biggest lever, 78% → 63% of a core here; the landing check runs every second frame with the ledge test inlined; the sparkle particle system sleeps when idle.)*
- [x] **P2 Pause when busy.** *(0.21.0: no snow while a window is fullscreen (`snowFullscreen` to allow it); `whileTyping` stops new snow in the focused window while its text is changing.)*
- [x] **P3 Readability guard.** *(0.21.0: `whileTyping` = fade (default) also fades that window's snow, drifts, icicles and animals to 30% until the text has been still for 5 s. Drift height over text was already capped by `driftHeight`.)*
- [x] **W1 Day and night.** *(0.22.0: `dayNight` auto/day/night; sunset from the clock and `latitude` (default 52°, no network). After dark drifts and flakes turn blue, trees and cabins darken, windows glow and lights brighten, owls hoot more; 23:00-06:00 elves go to bed (no chats, carols or explorers).)*
- [x] **W2 Changing weather.** *(0.22.0: `weather` = changing: a 20-minute cycle with a calm spell, blending smoothly from flurry to blizzard and back.)*
- [x] **W3 Christmas countdown.** *(0.22.0: `christmas`: through December presents pile up by the doors (1-5 each), lights reach further, elves are out more; on the 24th and 25th Santa's sleigh crosses every few minutes. Overlay IPC `pretend "2026-12-24 21:30"` previews a date; `visit sleigh`.)*
- [x] **E11 Elves react to your terminal.** *(0.23.0: hooks/terminal-snow.{bash,zsh,fish} write one line to $XDG_RUNTIME_DIR/terminal-snow-event for commands ≥ 3 s; elves who are out cheer (jump, "Hurra!") or groan (head shake, "Ai…"); `terminalReactions`.)* A shell hook (instructions only) tells the elves when a command succeeds or fails.
- [x] **E12 Snowball fights.** *(0.23.0: two elves 5-16 cells apart scoop snow and take turns throwing; snowballs arc, burst in a puff, the target ducks; the snow moves with the ball. `snowballs`.)*
- [x] **E13 Sledging.** *(0.23.0: on the cabin roofs: ladder up the wall, walk to the ridge, sit on a sledge, accelerate down the slope, fly off the eaves, land in a puff, put the ladder away. Penguins already belly-slide. `sledging`.)* Elves and penguins sledge down long slopes.
- [x] **E14 Footprints** *(0.23.0: elves, explorers, reindeer, foxes and penguins leave prints on snow deeper than a third of a row; three fading bands over 90 s. `footprints`.)* in deep snow, filling in again.
- [ ] **M1 Animated preview** (GIF/MP4) for the README.

## Suggested order (done)

These are dependencies and cheap wins first, not priorities:

1. R2 and L1 (small settings)
2. I1 (unlocks E9, R3 and A6)
3. E4 to E7, D1, A1 and A2
4. The rest

