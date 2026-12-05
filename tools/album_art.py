#!/usr/bin/env python3
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
"""Development only: album art for Terminal Snow Village via OpenRouter's Image API.

Model: $ART_MODEL (default black-forest-labs/flux.2-klein-4b); the album uses openai/gpt-image-2.
Usage: album_art.py OUTDIR [cover|NN ...] [--seed N] [--ref PATH]
Key: OPENROUTER_API_KEY from the environment (never printed).
Writes OUTDIR/<name>.png and OUTDIR/<name>.json (prompt, seed, model, cost).
"""
import base64, json, os, re, sys, time, urllib.request

MODEL = os.environ.get("ART_MODEL", "black-forest-labs/flux.2-klein-4b")
STYLE = ("Cozy hand-painted storybook illustration in gouache with soft grain, square album artwork. "
         "A tiny snowy village of round-roofed log cabins where little elves live; the elves are small and round "
         "with rosy cheeks, pointed ears and chunky knitted hats in cranberry red, pine green and cream. "
         "Palette: deep midnight blue and indigo shadows, fresh white snow, warm amber lantern light, "
         "with a soft phosphor-green glow like an old computer terminal hidden in the scene. "
         "Gentle falling snow, warm and whimsical, painterly, rich detail, centred composition. "
         "No text, no letters, no words, no signs, no watermark, no border, no frame.")

SCENES = {
 "cover": "Wide view of the whole elf village at twilight on a snowy hillside: cabins with glowing amber windows, "
          "chimney smoke curling up, a big evergreen tree in the plaza strung with lights, a choir of elves singing "
          "round it holding carol books, and above the hill the night sky softly glowing green like a terminal screen "
          "with snowflakes falling like pixels. Leave calm open sky in the upper third.",
 "01": "Early morning after a heavy snowfall. Cheerful elves in scarves sweep deep drifts off cobblestones with "
       "birch-twig brooms and shovels, clearing a path between cabins, snow flying from their brooms, pale gold dawn light.",
 "02": "A warm little bakery on a cobbled lane at dusk, steam rising from cinnamon buns and mulled cider, "
       "an elf baker in an apron at the frosted window, cloves and cinnamon sticks on the counter, waltzing snowflakes.",
 "03": "A cheeky gingerbread man with icing buttons sprinting down a snowy village street, grinning over his shoulder, "
       "with a crowd of laughing elves chasing him, scattered sleigh bells and gumdrops, playful motion.",
 "04": "A row of proud penguins in chunky knitted bobble hats and scarves strutting and waddling through the snowy village "
       "like a parade, elves clapping along by the cabins, a jaunty confident swagger.",
 "05": "Elves ice skating on a frozen pond at night, carving glowing figure-eight trails in the ice that shimmer like "
       "light, lanterns around the pond, stars reflected on the glassy surface, dreamy and sparkling.",
 "06": "A young reindeer taking wobbly first steps across slippery ice on a frozen pond, legs splayed, while elves "
       "hold their breath and cheer him on from the bank, dramatic soft spotlight of lantern light, tender and brave.",
 "07": "A small expedition of elves with lanterns, satchels and a brass compass walking into a tall snowy pine forest, "
       "the trees glowing faintly emerald and amber, a trail of tiny blinking lights like fireflies leading the way.",
 "08": "Twilight in snowy pine trees glowing softly phosphor green; round fluffy snowy owls perched on branches with big "
       "golden eyes, watching a few elves walk home below carrying lanterns, hushed lullaby mood, blue hour.",
 "09": "Close view of three gentle reindeer at night, each with big branching antlers wrapped in strings of tiny glowing "
       "golden fairy lights, the lit antlers shining like constellations against the dark sky, two small elves "
       "gazing up at them in wonder, velvety deep blue night, soft glow reflected on the snow.",
 "10": "Indoors, inside a cosy log cabin: a big stone fireplace with a crackling fire and stockings on the mantel, "
       "elves sitting on a rug and an armchair in front of it raising big mugs of steaming cocoa in a toast, laughing, "
       "a guitar leaning on the wall, a frosty window showing snow outside, warm orange firelight filling the room.",
 "11": "Santa arriving at the village gate on a sleigh pulled by reindeer, big jolly laugh, red woollen coat, "
       "elves rushing out in their boots through the snow, throwing mittens in the air, joyful celebration, lanterns everywhere.",
 "12": "All the villagers gathered shoulder to shoulder round the great evergreen tree in the plaza at night, "
       "the tree glowing with lights and a star on top, elves singing with carol books, reindeer, penguins, owls and the "
       "gingerbread man all joining in, Santa's sleigh nearby, heartfelt finale, snow falling softly.",
}


def key():
    k = os.environ.get("OPENROUTER_API_KEY")
    if k: return k
    sys.exit("no OPENROUTER_API_KEY")


def gen(name, out, seed, ref=None):
    body = {"model": MODEL, "prompt": STYLE + " Scene: " + SCENES[name], "aspect_ratio": "1:1",
            "seed": seed, "output_format": "png", "n": 1}
    if MODEL.startswith("openai/"):
        del body["seed"]; body["quality"] = "high"
    if ref:
        data = base64.b64encode(open(ref, "rb").read()).decode()
        body["input_references"] = [{"type": "image_url", "image_url": {"url": "data:image/png;base64," + data}}]
        body["prompt"] = ("Match the painting style, palette and character design of the reference image exactly, "
                          "but paint a completely new scene. ") + body["prompt"]
    req = urllib.request.Request("https://openrouter.ai/api/v1/images", data=json.dumps(body).encode(),
                                 headers={"Authorization": "Bearer " + key(), "Content-Type": "application/json"})
    t = time.time()
    with urllib.request.urlopen(req, timeout=600) as r:
        res = json.load(r)
    img = res["data"][0]
    if img.get("b64_json"):
        raw = base64.b64decode(img["b64_json"])
    else:
        url = str(img.get("url", ""))
        if not url.startswith("https://"): sys.exit(f"refusing a non-https image URL: {url[:80]!r}")
        class HttpsOnly(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, req, fp, code, msg, hdrs, newurl):
                if not newurl.startswith("https://"): sys.exit(f"refusing a redirect to {newurl[:80]!r}")
                return super().redirect_request(req, fp, code, msg, hdrs, newurl)
        with urllib.request.build_opener(HttpsOnly).open(url, timeout=120) as r: raw = r.read((64 << 20) + 1)
        if len(raw) > 64 << 20: sys.exit("image over 64 MB; refusing it")
    open(os.path.join(out, name + ".png"), "wb").write(raw)
    meta = {"name": name, "model": MODEL, "seed": seed, "ref": os.path.basename(ref) if ref else None,
            "prompt": body["prompt"], "seconds": round(time.time() - t, 1), "usage": res.get("usage")}
    json.dump(meta, open(os.path.join(out, name + ".json"), "w"), indent=1)
    print(name, "ok", meta["seconds"], "s", json.dumps(res.get("usage")), flush=True)


if __name__ == "__main__":
    args = sys.argv[1:]
    out = args.pop(0); os.makedirs(out, exist_ok=True)
    seed, ref = 7, None
    if "--seed" in args: i = args.index("--seed"); seed = int(args[i + 1]); del args[i:i + 2]
    if "--ref" in args: i = args.index("--ref"); ref = args[i + 1]; del args[i:i + 2]
    for n in args or list(SCENES):
        try: gen(n, out, seed, ref)
        except urllib.error.HTTPError as e: print(n, "HTTP", e.code, e.read()[:400].decode(errors="replace"), flush=True)
