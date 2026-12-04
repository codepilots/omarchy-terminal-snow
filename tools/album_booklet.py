#!/usr/bin/env python3
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
"""Development only: build the Terminal Snow Village booklet: lyrics, liner notes, artwork, tags.

    album_booklet.py ALBUM.json ART_DIR RELEASE_DIR [PLUGIN_ALBUM_JSON]

ALBUM.json  the ACE-Step album spec (title, slug, track, bpm, keyscale, ...)
ART_DIR     cover.png and 01.png..12.png (square)
RELEASE_DIR the encoded <slug>.mp3 files (from tools/album_excerpts.py)

Writes into RELEASE_DIR: cover.jpg (with the title set on it), <slug>.jpg,
LYRICS.md, NOTES.md, booklet.html (the notes and lyrics as one offline page,
opened from the panel), and tags every MP3 in place (title, artist, album,
track, year, front cover = the song's art, unsynced lyrics, comment).
With PLUGIN_ALBUM_JSON (the plugin's album/album.json), refreshes every
track's size and SHA-256 and lists the booklet files under "extras".
"""
import hashlib, html, json, os, re, sys
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from mutagen.id3 import APIC, COMM, TEXT, ID3, TALB, TCON, TDRC, TIT2, TPE1, TPE2, TRCK, USLT

ARTIST = "The Terminal Snow Elves"
YEAR = "2026"

PARTS = [("Morning", 1, 3), ("Afternoon", 4, 7), ("Dusk", 8, 9), ("Evening", 10, 12)]

BLURBS = {
 1: "Overnight the sky dropped a mile of white on the village. Before breakfast the elves are out with birch brooms and shovels, sweeping to a stomp-clap beat until the cobbles shine and the screen is clear for a new day.",
 2: "A waltz from the bakery on Cobble Lane, where the ovens wake first and the windows fog with cinnamon. Fingerpicked guitar, felt piano and a choir as soft as icing.",
 3: "Something on the baking tray is moving. A freshly iced gingerbread man leaps off it and leads the whole village on a chase, with horns, Rhodes and a choir shouting \"Stop that biscuit!\"",
 4: "The penguins have been given knitted hats, and they know exactly how good they look. A country-pop strut down the high street, with banjo, pedal steel and stomping boots.",
 5: "As the afternoon light fades on the frozen pond, the skaters draw glowing loops in the ice. The album's dreamiest song: analogue synths, bell arpeggios and a voice that floats.",
 6: "A reindeer calf takes his very first steps on the ice and it does not go well. The village responds the only way it knows: with the biggest, most heartbroken power ballad it can find.",
 7: "Lanterns, a brass compass and a satchel of cocoa. A small expedition heads past the crooked gate into the Terminal Forest, where the pines glow emerald and amber and the fireflies blink like cursors.",
 8: "Walking home at blue hour, under the owls. A lullaby in 6/8 for nylon guitar, wooden flute and a choir that answers every \"hoo\".",
 9: "Out on the meadow the herd comes home with fairy lights strung through their antlers, moving across the dark like constellations. A slow, warm neo-soul song.",
 10: "Everyone squeezes in by the fire to thaw their fingers over cocoa. A sunny, swaying marimba groove, until somebody hears sleigh bells outside.",
 11: "Boots on, out of the door, and down to the gate: the Big Guy is here. A gospel-pop welcome with Hammond organ, brass and the whole village clapping.",
 12: "The finale. The whole village gathers shoulder to shoulder round the great evergreen in the plaza, and every soloist from the day takes a line. This is the song the elves sing in Terminal Snow.",
}


def clean_lyrics(text):
    """Keep the words and the section names; drop production directions."""
    out = []
    for ln in text.splitlines():
        s = ln.strip()
        m = re.match(r"^\[(.+?)(?:\s+-\s+.*)?\]$", s)
        if m:
            name = m.group(1).strip()
            if re.match(r"(?i)^(intro|verse|pre-chorus|chorus|bridge|outro|instrumental)\b", name):
                if out and out[-1] != "": out.append("")
                out.append(f"[{name}]")
            continue  # other stage directions, e.g. "[Village choir enters softly]"
        m = re.match(r"^\((.*)\)$", s)
        if m:
            inner = m.group(1)
            sung = re.match(r"(?i)^(choir|solo)[^:]*:\s*(.+)$", inner)
            if sung:
                out.append(f"({sung.group(2).strip()})")
            elif not re.search(r"(?i)\b(chord|bell|bells|note|guitar|sting|hush|flute|chime|celesta|piano|echo)\b", inner):
                out.append(s)  # a sung aside, e.g. "(Heave it to the side!)"
            continue
        out.append(s)
    # drop sections with no words (instrumental intros and breaks)
    blocks = [b.strip() for b in re.split(r"\n\s*\n", "\n".join(out)) if b.strip()]
    blocks = [b for b in blocks if "\n" in b or not b.startswith("[")]
    return "\n\n".join(blocks) + "\n"


def mmss(sec):
    return f"{int(sec) // 60}:{int(sec) % 60:02d}"


def font(names, size):
    for n in names:
        for d in ("/usr/share/fonts", os.path.expanduser("~/.local/share/fonts")):
            for root, _, files in os.walk(d):
                if n in files: return ImageFont.truetype(os.path.join(root, n), size)
    return ImageFont.load_default(size)


def cover(src, dst, title, sub):
    im = Image.open(src).convert("RGB").resize((1400, 1400), Image.LANCZOS)
    W = im.width
    # soft darkening at the top so the title reads on any sky
    shade = Image.new("L", im.size, 0)
    d = ImageDraw.Draw(shade)
    for y in range(int(W * 0.34)):
        d.line([(0, y), (W, y)], fill=int(150 * (1 - y / (W * 0.34)) ** 1.6))
    im = Image.composite(Image.new("RGB", im.size, (8, 14, 30)), im, shade)
    serif = font(["NotoSerifDisplay-Bold.ttf", "NotoSerif-Bold.ttf", "LiberationSerif-Bold.ttf", "DejaVuSerif-Bold.ttf"], 100)
    mono = font(["JetBrainsMonoNerdFont-Regular.ttf", "NotoSansMono-Regular.ttf", "DejaVuSansMono.ttf"], 34)
    lines = [title.split(" ")[0] + " " + title.split(" ")[1], " ".join(title.split(" ")[2:])]
    glow = Image.new("RGBA", im.size, (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    text = Image.new("RGBA", im.size, (0, 0, 0, 0))
    t = ImageDraw.Draw(text)
    y = 40
    for ln in lines:
        w = t.textlength(ln, font=serif)
        g.text(((W - w) / 2, y), ln, font=serif, fill=(120, 255, 170, 150))
        t.text(((W - w) / 2, y), ln, font=serif, fill=(250, 246, 232, 255))
        y += 108
    w = t.textlength(sub, font=mono)
    t.text(((W - w) / 2, y + 6), sub, font=mono, fill=(150, 255, 185, 240), stroke_width=3, stroke_fill=(6, 18, 22, 200))
    glow = glow.filter(ImageFilter.GaussianBlur(14))
    im = Image.alpha_composite(Image.alpha_composite(im.convert("RGBA"), glow), text).convert("RGB")
    im.save(dst, quality=90, optimize=True, progressive=True)


CREDITS = [
    ("Lyrics", "Gemini 4 Neon (Google)"),
    ("Music and vocals", "ACE-Step 1.5, run locally (acestep-v15-turbo with the acestep-5Hz-lm-0.6B planner)"),
    ("Artwork", "OpenAI GPT Image 2, via OpenRouter; title set by hand"),
    ("Mastering", "two-pass EBU R128 loudnorm, 128 kb/s MP3"),
    ("Licence", "MIT, like the rest of Terminal Snow"),
]

CSS = """
:root { --bg:#0b1020; --card:#121a33; --ink:#f3eee0; --dim:#aab3c8; --glow:#8dffb4; --amber:#ffc36b; }
* { box-sizing: border-box; }
body { margin:0; background: radial-gradient(1200px 600px at 50% -10%, #17305a 0%, var(--bg) 60%) fixed;
  color:var(--ink); font: 17px/1.6 "Noto Serif", Georgia, serif; }
main { max-width: 980px; margin: 0 auto; padding: 48px 24px 96px; }
header { display:grid; grid-template-columns: minmax(0,420px) 1fr; gap: 40px; align-items:center; }
header img { width:100%; border-radius: 14px; box-shadow: 0 20px 60px #000a, 0 0 0 1px #ffffff14; }
h1 { font-size: 2.6rem; line-height:1.1; margin: 0 0 8px; }
.by, .meta, nav, .mono { font-family: "JetBrainsMono Nerd Font", "JetBrains Mono", monospace; }
.by { color: var(--glow); text-shadow: 0 0 12px #8dffb455; margin: 0 0 20px; }
.by::before { content: "> "; }
nav { margin-top: 18px; font-size: .85rem; display: grid; grid-template-columns: 1fr 1fr; gap: 2px 28px; color: var(--dim); }
nav a { color: var(--dim); text-decoration: none; display: flex; gap: 10px; }
nav a span:first-child { width: 1.4em; text-align: right; color: var(--glow); opacity: .7; }
nav a span:nth-child(2) { flex: 1; }
nav a span:last-child { opacity: .6; }
nav a:hover { color: var(--glow); }
h2 { margin: 72px 0 8px; font-size: .95rem; letter-spacing: .3em; text-transform: uppercase; color: var(--amber);
  font-family: "JetBrainsMono Nerd Font", monospace; font-weight: 500; }
section.track { display:grid; grid-template-columns: 260px 1fr; gap: 28px; margin: 28px 0; padding: 24px;
  background: linear-gradient(180deg, #ffffff08, #ffffff03); border: 1px solid #ffffff12; border-radius: 16px; }
section.track img { width:100%; border-radius: 10px; }
h3 { margin: 0 0 4px; font-size: 1.45rem; }
.meta { color: var(--glow); font-size: .82rem; opacity: .85; margin-bottom: 12px; }
details { margin-top: 14px; }
summary { cursor: pointer; color: var(--amber); font-family: "JetBrainsMono Nerd Font", monospace; font-size: .9rem; }
.lyrics { white-space: pre-wrap; color: var(--dim); margin-top: 12px; font-size: .98rem; }
.lyrics b { color: var(--ink); font-weight: 600; font-family: "JetBrainsMono Nerd Font", monospace; font-size: .8rem;
  letter-spacing: .1em; text-transform: uppercase; }
dl { display:grid; grid-template-columns: 180px 1fr; gap: 6px 20px; color: var(--dim); }
dt { color: var(--ink); }
footer { margin-top: 64px; color: var(--dim); font-size: .9rem; }
@media (max-width: 760px) { header, section.track { grid-template-columns: 1fr; } dl { grid-template-columns: 1fr; } }
"""


def booklet(name, tracks, lyrics, total):
    e = html.escape
    def lyr(text):
        return "\n".join(f"<b>{e(l[1:-1])}</b>" if l.startswith("[") else e(l) for l in text.rstrip().splitlines())
    toc = "".join(f'<a href="#t{t["track"]}"><span>{t["track"]}</span><span>{e(t["title"])}</span><span>{mmss(t["duration"])}</span></a>' for t in tracks)
    body = [f'<header><img src="cover.jpg" alt="{e(name)} cover"><div><h1>{e(name)}</h1>'
            f'<p class="by">{e(ARTIST)} · 12 songs · {mmss(total)}</p>'
            '<p>One winter\'s day in the elf village from Terminal Snow, from the morning sweep to the carol round the tree.</p>'
            f'<nav>{toc}</nav></div></header>']
    for part, a, b in PARTS:
        body.append(f"<h2>{part}</h2>")
        for t in tracks[a - 1:b]:
            body.append(
                f'<section class="track" id="t{t["track"]}"><img src="{e(t["slug"])}.jpg" alt="" loading="lazy"><div>'
                f'<h3>{t["track"]}. {e(t["title"])}</h3>'
                f'<div class="meta">{mmss(t["duration"])} · {t["bpm"]} BPM · {e(t["keyscale"])}</div>'
                f'<p>{e(BLURBS[t["track"]])}</p>'
                f'<details><summary>Lyrics</summary><div class="lyrics">{lyr(lyrics[t["track"]])}</div></details>'
                "</div></section>")
    body.append("<h2>Credits</h2><dl>" + "".join(f"<dt>{e(k)}</dt><dd>{e(v)}</dd>" for k, v in CREDITS) + "</dl>")
    body.append("<footer>Everything here is AI-generated, then picked, checked and assembled by people and their agents.</footer>")
    return (f'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
            f'<title>{e(name)}</title><style>{CSS}</style></head><body><main>{"".join(body)}</main></body></html>\n')


def main():
    album_path, art, rel = sys.argv[1:4]
    album = json.load(open(album_path))
    name = album.get("album", "Terminal Snow Village")
    tracks = sorted(album["tracks"], key=lambda t: int(t["track"]))
    for t in tracks:  # these become file names and HTML: plain values only
        t["track"], t["bpm"], t["duration"] = int(t["track"]), int(t["bpm"]), float(t["duration"])
        if not re.fullmatch(r"[a-z0-9-]{1,80}", str(t["slug"])): sys.exit(f"bad slug: {t['slug']!r:.60}")
    total = sum(t["duration"] for t in tracks)

    cover(os.path.join(art, "cover.png"), os.path.join(rel, "cover.jpg"), name, "> 12 songs for a winter day_")
    for t in tracks:
        Image.open(os.path.join(art, f"{t['track']:02d}.png")).convert("RGB").resize((1024, 1024), Image.LANCZOS) \
            .save(os.path.join(rel, t["slug"] + ".jpg"), quality=88, optimize=True, progressive=True)

    lyrics = {t["track"]: clean_lyrics(t["lyrics"]) for t in tracks}

    L = [f"# {name}: lyrics", ""]
    for t in tracks:
        L += [f"## {t['track']}. {t['title']}", "", lyrics[t["track"]].rstrip(), ""]
    open(os.path.join(rel, "LYRICS.md"), "w").write("\n".join(L))

    N = [f"# {name}", "", f"*{ARTIST}* · 12 songs · {mmss(total)}", "", "![Cover](cover.jpg)", "",
         "One winter's day in the elf village from Terminal Snow, the Omarchy plugin that lets it snow on your "
         "terminal windows. It starts before breakfast with the brooms and shovels and ends at night with the "
         "whole village singing round the tree, the song the elves sing on your screen. Each song borrows a "
         "different sound from ten years of the pop charts, from stomp-clap folk to funk, synth-pop, neo-soul "
         "and gospel, and every one of them is sung by the village choir and its soloists.", ""]
    for part, a, b in PARTS:
        N += [f"## {part}", ""]
        for t in tracks[a - 1:b]:
            ts = str(t["timesignature"]).replace("4", "4/4").replace("6", "6/8").replace("3", "3/4") if "/" not in str(t["timesignature"]) else t["timesignature"]
            N += [f"### {t['track']}. {t['title']}  ·  {mmss(t['duration'])}", "",
                  f"![{t['title']}]({t['slug']}.jpg)", "", BLURBS[t["track"]], "",
                  f"*{t['bpm']} BPM · {t['keyscale']} · {ts}*", ""]
    N += ["## How it was made", "",
          "- **Lyrics:** written by Gemini 4 Neon (Google), as structured lyrics with a style brief for each song.",
          "- **Music and vocals:** generated with [ACE-Step 1.5](https://github.com/ace-step/ACE-Step-1.5) "
          "(`acestep-v15-turbo` with the `acestep-5Hz-lm-0.6B` planner), run locally on a laptop GPU, one take per song, "
          "about three minutes each.",
          "- **Mastering:** levelled to a common loudness with a two-pass EBU R128 loudnorm, 128 kb/s MP3.",
          "- **Artwork:** generated with OpenAI GPT Image 2 (`openai/gpt-image-2` via OpenRouter); title set by hand.",
          "- **Everything here is AI-generated**, then picked, checked and assembled by people and their agents.", "",
          "## Licence", "",
          "MIT, like the rest of Terminal Snow: the music, the words, the artwork and these notes. "
          "See the plugin's `LICENSE`.", ""]
    open(os.path.join(rel, "NOTES.md"), "w").write("\n".join(N))
    open(os.path.join(rel, "booklet.html"), "w").write(booklet(name, tracks, lyrics, total))

    for t in tracks:
        mp3 = os.path.join(rel, t["slug"] + ".mp3")
        tags = ID3(mp3)
        tags.delall("APIC"); tags.delall("USLT"); tags.delall("COMM"); tags.delall("TXXX")
        tags.add(TIT2(encoding=3, text=t["title"]))
        tags.add(TPE1(encoding=3, text=ARTIST)); tags.add(TPE2(encoding=3, text=ARTIST))
        tags.add(TALB(encoding=3, text=name)); tags.add(TRCK(encoding=3, text=f"{t['track']}/{len(tracks)}"))
        tags.add(TDRC(encoding=3, text=YEAR)); tags.add(TCON(encoding=3, text="Christmas"))
        tags.add(APIC(encoding=3, mime="image/jpeg", type=3, desc="Cover",
                      data=open(os.path.join(rel, t["slug"] + ".jpg"), "rb").read()))
        tags.add(USLT(encoding=3, lang="eng", desc="", text=lyrics[t["track"]]))
        tags.add(COMM(encoding=3, lang="eng", desc="", text=BLURBS[t["track"]] + " Lyrics by Gemini 4 Neon; music made with ACE-Step 1.5. MIT."))
        tags.delall("TEXT"); tags.add(TEXT(encoding=3, text="Gemini 4 Neon"))
        tags.save(mp3, v2_version=3)
        print(t["track"], t["slug"], "tagged", flush=True)

    if len(sys.argv) > 4:
        lst_path = sys.argv[4]
        lst = json.load(open(lst_path))
        def digest(f):
            data = open(os.path.join(rel, f), "rb").read()
            return {"file": f, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
        for e in lst["tracks"]:
            e.update(digest(e["file"]))
            e["art"] = e["file"][:-4] + ".jpg"
        lst["extras"] = [digest(f) for f in ["cover.jpg", "booklet.html", "NOTES.md", "LYRICS.md"] + [e["art"] for e in lst["tracks"]]]
        lst["artist"] = ARTIST
        lst["art_made_with"] = "OpenAI GPT Image 2 (openai/gpt-image-2 via OpenRouter)"
        lst["lyrics_by"] = "Gemini 4 Neon (Google)"
        with open(lst_path, "w") as f:
            json.dump(lst, f, indent=1); f.write("\n")
        print("updated", lst_path, sum(e["bytes"] for e in lst["tracks"] + lst["extras"]), "bytes in all")


if __name__ == "__main__":
    main()
