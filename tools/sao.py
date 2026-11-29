#!/usr/bin/env python3
"""Development only: make Terminal Snow's sound effects with Stable Audio Open.

Runs locally (diffusers StableAudioPipeline, about 1.2B parameters, fits an 8 GB
GPU). Output is ours to license (Stability AI Community License, section
IV(c)(iii)), so the sound effects ship under MIT. Santa's "ho ho ho" in the
plugin is a real recording, not one of these.

  sao.py <model dir> <out dir> [name ...]

For each sound it renders a few candidates, trims leading and trailing
silence, matches the length to the target, fades the ends, normalises the
level and writes <name>.wav (44.1 kHz mono) plus <name>.cand<k>.wav for
auditioning. Re-running with names only remakes those.
"""
import json, os, sys

import numpy as np
import soundfile as sf
import torch
from diffusers import StableAudioPipeline

NEG = "music, melody, speech, talking, low quality, distorted, noise, hiss, clipping"
# name: (prompt, target seconds, seed)
SOUNDS = {
    "thud0":     ("a heavy clump of wet snow falling off a roof and landing with a soft thud on snow, close, dry", 1.25, 11),
    "thud1":     ("a pile of snow sliding and dropping onto deep snow, muffled whump, close", 1.3, 12),
    "thud2":     ("a snowball sized chunk of snow landing on snow, soft short thump", 1.0, 13),
    "rumble":    ("a small snow avalanche sliding off a cabin roof, rumbling whoosh then settling", 3.0, 14),
    "reindeer0": ("a single reindeer grunt, short low snort, close, outdoors in snow", 1.45, 21),
    "reindeer1": ("a reindeer snorting and huffing breath, short, close", 1.5, 22),
    "reindeer2": ("a reindeer bell jingle as it shakes its head, small sleigh bells, short", 1.4, 23),
    "owl0":      ("a tawny owl hooting twice at night, hoo hoo, distant woods", 1.15, 31),
    "owl1":      ("a single soft owl hoot at night", 0.75, 32),
    "fox0":      ("a red fox short sharp bark, single yip, night", 0.45, 41),
    "fox1":      ("a red fox yipping call, two short barks, outdoors in winter", 0.95, 42),
    "seal0":     ("a harbour seal barking, short honk, close", 1.6, 51),
    "seal1":     ("a seal grunting and barking once, on ice", 1.55, 52),
    "penguin0":  ("a penguin squawking call, short honking bray", 1.35, 61),
    "penguin1":  ("a small penguin chirping squawk, short", 1.3, 62),
    "santa0":    ("jolly deep male laugh, ho ho ho, with sleigh bells", 1.2, 71),
    "sparkle0":  ("magical twinkling chime sparkle, glockenspiel glissando, fairy dust shimmer", 1.5, 81),
}
CANDIDATES = int(os.environ.get("SAO_CANDIDATES", "3"))
SEED_OFFSET = int(os.environ.get("SAO_SEED_OFFSET", "0"))   # a fresh batch of candidates
# Second tries, with prompts reworded where the first batch missed.
RETRY = {
    "reindeer0": ("a deer grunting, one low guttural grunt, animal vocalisation, close microphone, outdoors", 1.45, 121),
    "reindeer2": ("a reindeer calling, short throaty grunting bellow, animal vocalisation, no bells, close", 1.4, 133),
    "penguin1":  ("a single penguin call, short nasal squawk, bird in a colony, close", 1.3, 162),
    "santa0":    ("a jolly old man laughing heartily, ho ho ho, three deep belly laughs, cheerful, close", 2.2, 171),
}
if os.environ.get("SAO_RETRY") == "1":
    SOUNDS.update(RETRY)


def trim(x, sr, thresh_db=-42.0):
    """Cut leading/trailing quiet parts (relative to the peak)."""
    env = np.abs(x)
    win = max(1, int(sr * 0.01))
    env = np.convolve(env, np.ones(win) / win, mode="same")
    peak = env.max() if env.size else 0
    if peak <= 0:
        return x
    loud = np.where(env > peak * 10 ** (thresh_db / 20))[0]
    if loud.size == 0:
        return x
    a = max(0, loud[0] - int(sr * 0.01))
    b = min(len(x), loud[-1] + int(sr * 0.05))
    return x[a:b]


def finish(x, sr, target):
    x = trim(x, sr)
    n = int(target * sr * 1.15)  # allow a little over the old length
    if len(x) > n:
        x = x[:n]
    fi, fo = int(sr * 0.005), int(sr * min(0.12, len(x) / sr / 4))
    if len(x) > fi + fo:
        x[:fi] *= np.linspace(0, 1, fi)
        x[-fo:] *= np.linspace(1, 0, fo)
    rms = np.sqrt(np.mean(x ** 2)) or 1e-9
    x = x * (10 ** (-20 / 20) / rms)            # about -20 dBFS RMS
    peak = np.abs(x).max()
    if peak > 0.89:
        x *= 0.89 / peak                         # keep 1 dB headroom
    return x.astype(np.float32)


def score(x, sr, target):
    """Prefer candidates near the target length with a clear onset."""
    d = len(trim(x, sr)) / sr
    return -abs(d - target) / target


def main():
    model, out = sys.argv[1], sys.argv[2]
    names = sys.argv[3:] or list(SOUNDS)
    os.makedirs(out, exist_ok=True)
    pipe = StableAudioPipeline.from_pretrained(model, torch_dtype=torch.float16)
    pipe.enable_model_cpu_offload()  # 8 GB GPUs: keep only the active part on the GPU
    sr = pipe.vae.sampling_rate
    report = {}
    for name in names:
        prompt, target, seed = SOUNDS[name]
        audio = []
        for k in range(CANDIDATES):  # one at a time: decoding several at once runs out of memory
            g = torch.Generator("cpu").manual_seed(seed * 10 + k + SEED_OFFSET)
            audio += list(pipe(prompt, negative_prompt=NEG, num_inference_steps=100,
                               audio_end_in_s=max(2.0, target * 2.5), generator=g).audios)
        cands = []
        for k, a in enumerate(audio):
            mono = a.float().cpu().numpy().mean(axis=0)
            cands.append((score(mono, sr, target), k, mono))
            sf.write(os.path.join(out, f"{name}.cand{k}.wav"), finish(mono.copy(), sr, target), sr)
        best = max(cands, key=lambda c: c[0])
        x = finish(best[2].copy(), sr, target)
        if sr != 44100:
            import torchaudio.functional as F
            x = F.resample(torch.from_numpy(x), sr, 44100).numpy()
        sf.write(os.path.join(out, f"{name}.wav"), x, 44100, subtype="PCM_16")
        report[name] = {"prompt": prompt, "seed": seed, "picked": best[1], "seconds": round(len(x) / 44100, 2)}
        print(name, report[name], flush=True)
    with open(os.path.join(out, "report.json"), "w") as f:
        json.dump(report, f, indent=2)


if __name__ == "__main__":
    main()
