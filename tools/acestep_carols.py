#!/usr/bin/env python3
"""Development only: re-make Terminal Snow's carols with ACE-Step 1.5, locally.

ACE-Step 1.5 is MIT licensed and its output is free for commercial use, so
carols made this way can ship under MIT with the rest of the plugin.

Run from an ACE-Step 1.5 checkout (it uses that project's environment):

  cd ACE-Step-1.5 && uv run python <plugin>/tools/acestep_carols.py <out dir> [carol1 ...]

Each carol's lyrics, tempo and style come from overlay/carols/<name>.plan.json
(the composition plans the ElevenLabs carols were made from). Writes
<out>/<name>.cand<k>.wav (44.1 kHz) for auditioning. Settings for an 8 GB
GPU: 2B turbo DiT with INT8 weights and CPU offload, 0.6B planning LM on the
PyTorch backend.
"""
import json, os, re, shutil, sys

from acestep.handler import AceStepHandler
from acestep.llm_inference import LLMHandler
from acestep.inference import GenerationParams, GenerationConfig, generate_music

HERE = os.path.dirname(os.path.abspath(__file__))
CAROLS = os.path.join(HERE, "..", "overlay", "carols")
CANDIDATES = int(os.environ.get("ACE_CANDIDATES", "3"))
SEED0 = int(os.environ.get("ACE_SEED", "1000"))


def from_plan(name):
    plan = json.load(open(os.path.join(CAROLS, name + ".plan.json")))
    chunks = plan["chunks"]
    lyrics = "\n\n".join(c["text"].strip() for c in chunks)
    styles = []
    bpm = None
    for c in chunks:
        for s in c["positive_styles"]:
            m = re.match(r"^(\d+)\s*BPM$", s.strip(), re.I)
            if m:
                bpm = int(m.group(1))
            elif s not in styles:
                styles.append(s)
    caption = ", ".join(["festive Christmas song", "cozy", "English vocals"] + styles)[:500]
    seconds = sum(c.get("duration_ms", 0) for c in chunks) / 1000 or 30
    return lyrics, caption, bpm, seconds


def main():
    out = os.path.abspath(sys.argv[1])
    names = sys.argv[2:] or ["carol1", "carol2", "carol3"]
    os.makedirs(out, exist_ok=True)
    root = os.getcwd()
    dit, lm = AceStepHandler(), LLMHandler()
    print(dit.initialize_service(project_root=root, config_path="acestep-v15-turbo", device="cuda",
                                 offload_to_cpu=True, offload_dit_to_cpu=True,
                                 quantization="int8_weight_only"), flush=True)
    ckpt = os.environ.get("ACESTEP_CHECKPOINTS_DIR", os.path.join(root, "checkpoints"))
    print(lm.initialize(checkpoint_dir=ckpt, lm_model_path="acestep-5Hz-lm-0.6B", backend="pt",
                        device="cuda", offload_to_cpu=True), flush=True)
    for name in names:
        lyrics, caption, bpm, seconds = from_plan(name)
        print(f"== {name}: {seconds:.0f}s at {bpm} BPM\n   {caption[:120]}...", flush=True)
        for k in range(CANDIDATES):
            params = GenerationParams(caption=caption, lyrics=lyrics, bpm=bpm, duration=seconds,
                                      vocal_language="en", shift=3.0, seed=SEED0 + k)
            config = GenerationConfig(batch_size=1, use_random_seed=False, seeds=[SEED0 + k], audio_format="wav")
            tmp = os.path.join(out, f".tmp-{name}-{k}")
            res = generate_music(dit, lm, params, config, save_dir=tmp)
            if not res.success:
                print(f"   cand{k}: FAILED {res.error}", flush=True)
                continue
            dst = os.path.join(out, f"{name}.cand{k}.wav")
            shutil.move(res.audios[0]["path"], dst)
            shutil.rmtree(tmp, ignore_errors=True)
            print(f"   cand{k}: {dst} (key {res.audios[0].get('key')})", flush=True)


if __name__ == "__main__":
    main()
