#!/usr/bin/env python3
"""ElevenLabs helper used for the first versions of Terminal Snow's carols
and sounds. None of its output ships any more: the carols are ACE-Step 1.5
renders, the sound effects Stable Audio Open, and Santa a real recording
(see README credits). Not
needed to run the plugin. The API key comes from the environment (see key())
and is never printed or stored.

  el.py plan  <prompt> <ms> <out.json>          free: composition plan
  el.py compose <plan.json> <out.mp3> [--model music_v2_5]
  el.py sfx   <prompt> <seconds> <out.mp3>
  el.py tts   <voice_id> <text> <out.mp3>
Prints status, size and any cost-related response headers.
"""
import json, os, subprocess, sys, urllib.request, urllib.error

COST_HEADERS = ("character-cost", "x-character-count", "credits", "x-credits", "cost", "song-id", "request-id", "history-item-id")

def key():
    """The API key: $ELEVENLABS_API_KEY, or a secret reference read with the
    1Password CLI from $ELEVENLABS_OP_REF (e.g. op://Vault/Item/credential)."""
    k = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if not k and os.environ.get("ELEVENLABS_OP_REF"):
        r = subprocess.run(["op", "read", os.environ["ELEVENLABS_OP_REF"]], capture_output=True, text=True)
        if r.returncode != 0: sys.exit(f"op read failed: {r.stderr.strip()[:200]}")
        k = r.stdout.strip()
    if len(k) < 20:
        sys.exit("set ELEVENLABS_API_KEY (or ELEVENLABS_OP_REF to read it with the 1Password CLI)")
    return k

def call(path, body, query=""):
    req = urllib.request.Request("https://api.elevenlabs.io" + path + query, data=json.dumps(body).encode(),
                                 headers={"xi-api-key": key(), "Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            data = r.read()
            hdr = {k.lower(): v for k, v in r.headers.items()}
            return r.status, data, hdr
    except urllib.error.HTTPError as e:
        return e.code, e.read(), {k.lower(): v for k, v in e.headers.items()}

def report(st, data, hdr):
    shown = {k: v for k, v in hdr.items() if any(c in k for c in COST_HEADERS)}
    print("status", st, "bytes", len(data), "headers", json.dumps(shown))
    if st != 200:
        print(data[:600].decode(errors="replace"))
        sys.exit(1)

cmd = sys.argv[1]
if cmd == "plan":
    st, data, hdr = call("/v1/music/plan", {"prompt": sys.argv[2], "music_length_ms": int(sys.argv[3]), "model_id": "music_v2_5"})
    report(st, data, hdr)
    open(sys.argv[4], "w").write(json.dumps(json.loads(data), indent=2))
elif cmd == "compose":
    plan = json.load(open(sys.argv[2]))
    model = sys.argv[sys.argv.index("--model") + 1] if "--model" in sys.argv else "music_v2_5"
    st, data, hdr = call("/v1/music", {"composition_plan": plan, "model_id": model}, "?output_format=mp3_44100_128")
    report(st, data, hdr)
    open(sys.argv[3], "wb").write(data)
elif cmd == "sfx":
    st, data, hdr = call("/v1/sound-generation", {"text": sys.argv[2], "duration_seconds": float(sys.argv[3])}, "?output_format=mp3_44100_128")
    report(st, data, hdr)
    open(sys.argv[4], "wb").write(data)
elif cmd == "tts":
    body = {"text": sys.argv[3], "model_id": "eleven_multilingual_v2",
            "voice_settings": {"stability": 0.3, "similarity_boost": 0.8, "style": 0.7, "use_speaker_boost": True}}
    st, data, hdr = call("/v1/text-to-speech/" + sys.argv[2], body, "?output_format=mp3_44100_128")
    report(st, data, hdr)
    open(sys.argv[4], "wb").write(data)
