#!/usr/bin/env python3
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
"""Development only: turn the rendered village album into plugin audio.

    tools/album_excerpts.py ALBUM.json WAV_DIR CHORUS.json RELEASE_DIR

ALBUM.json is the ACE-Step album spec (tracks with slug, title, track),
WAV_DIR holds <slug>.wav as rendered, CHORUS.json maps slug -> {"start": s}
(where the first chorus begins; found with word timestamps). Writes:

  overlay/carols/albumNN.mp3   a 30 s chorus excerpt per song, for the tree
  RELEASE_DIR/<slug>.mp3       the full song, for the GitHub release
  album/album.json             titles, sizes and SHA-256s for album/get-album.sh

Everything is levelled to the original carols' loudness (-17.7 LUFS, true
peak -1.5 dB, two-pass loudnorm), 44.1 kHz stereo MP3 at 128 kb/s.
"""
import hashlib, json, os, re, subprocess, sys

LUFS, TP, LRA = -17.7, -1.5, 11
EXCERPT, LEAD, FADE_IN, FADE_OUT = 30.0, 0.6, 0.4, 2.5
BASE = "https://github.com/codepilots/omarchy-terminal-snow/releases/download/album-1"
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def loudnorm(src, dst, pre=None, post=None, tags=None):
    """Two-pass loudnorm; `pre` input options (seek/length), `post` filters after levelling."""
    pre = pre or []
    first = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", *pre, "-i", src, "-af",
                            f"loudnorm=I={LUFS}:TP={TP}:LRA={LRA}:print_format=json", "-f", "null", "-"],
                           capture_output=True, text=True, check=True).stderr
    m = json.loads(re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", first, re.S).group(0))
    af = (f"loudnorm=I={LUFS}:TP={TP}:LRA={LRA}:linear=true:measured_I={m['input_i']}:"
          f"measured_TP={m['input_tp']}:measured_LRA={m['input_lra']}:measured_thresh={m['input_thresh']}:"
          f"offset={m['target_offset']}")
    if post: af += "," + post
    subprocess.run(["ffmpeg", "-hide_banner", "-v", "error", "-y", *pre, "-i", src, "-af", af,
                    "-ar", "44100", "-ac", "2", "-c:a", "libmp3lame", "-b:a", "128k", "-map_metadata", "-1", "-id3v2_version", "3",
                    *[x for k, v in (tags or {}).items() for x in ("-metadata", f"{k}={v}")], dst],
                   check=True)


def seconds(path):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                                capture_output=True, text=True, check=True).stdout)


def main():
    album_path, wavs, chorus_path, release = sys.argv[1:5]
    album = json.load(open(album_path))
    chorus = json.load(open(chorus_path))
    os.makedirs(release, exist_ok=True)
    listing = {"album": album.get("album", "Terminal Snow Village"), "base": BASE, "licence": "MIT",
               "made_with": "ACE-Step 1.5 (acestep-v15-turbo + acestep-5Hz-lm-0.6B), rendered locally", "tracks": []}
    for t in sorted(album["tracks"], key=lambda t: t["track"]):
        slug, n = t["slug"], t["track"]
        wav = os.path.join(wavs, slug + ".wav")
        start = max(0.0, chorus[slug]["start"] - LEAD)
        exc = os.path.join(root, "overlay", "carols", f"album{n:02d}.mp3")
        loudnorm(wav, exc, pre=["-ss", f"{start:.2f}", "-t", f"{EXCERPT}"],
                 post=f"afade=t=in:d={FADE_IN},afade=t=out:st={EXCERPT - FADE_OUT}:d={FADE_OUT}")
        full = os.path.join(release, slug + ".mp3")
        loudnorm(wav, full, post="afade=t=out:st=%.2f:d=3" % (t["duration"] - 3),
                 tags={"title": t["title"], "artist": "The Terminal Snow Elves", "album": listing["album"],
                       "track": f"{n}/{len(album['tracks'])}", "date": "2026", "comment": "Made with ACE-Step 1.5. MIT."})
        data = open(full, "rb").read()
        listing["tracks"].append({"track": n, "title": t["title"], "file": slug + ".mp3", "bytes": len(data),
                                  "seconds": round(seconds(full), 1), "sha256": hashlib.sha256(data).hexdigest(),
                                  "excerpt": {"file": f"overlay/carols/album{n:02d}.mp3", "from": round(start, 2)}})
        print(f"{n:2d} {slug}: excerpt from {start:.1f}s, full {len(data) / 1e6:.1f} MB", flush=True)
    # keep what album_booklet.py added (cover, booklet, per-song art pins)
    path = os.path.join(root, "album", "album.json")
    try: old = json.load(open(path))
    except (OSError, ValueError): old = {}
    if not isinstance(old, dict): old = {}
    for k, v in old.items():  # extras and credits (artist, art_made_with, lyrics_by)
        if k != "tracks": listing.setdefault(k, v)
    old_tracks = old.get("tracks") if isinstance(old.get("tracks"), list) else []
    arts = {t.get("file"): t["art"] for t in old_tracks if isinstance(t, dict) and "art" in t}
    for t in listing["tracks"]:
        if t["file"] in arts: t["art"] = arts[t["file"]]
    with open(path, "w") as f:
        json.dump(listing, f, indent=1)
        f.write("\n")


if __name__ == "__main__":
    main()
