#!/usr/bin/python3
# Copyright (c) 2026 Autumn Thomson
# SPDX-License-Identifier: MIT
#
# Terminal Snow ledge finder. Captures ONE window (grim -T, so the snow overlay
# is never in the picture), already scaled down to one pixel per landing cell,
# and prints where snow can rest as one JSON line:
#   {"w": W, "h": H, "bases": [i, ...], "nbL": [i|-1, ...], "nbR": [...]}
# A cell is a ledge when it is empty space directly above (up to 2 cells) a
# pixel that "holds snow" (after bridging gaps of up to --bridge cells):
#   text   - differs from the window's background by more than the tolerance
#   colour - is within the tolerance of --rgb
# The capture only ever lives in this process's memory. Stdlib only.

import argparse
import json
import math
import re
import resource
import subprocess
import sys

MAX_SIDE = 2000
MAX_CELLS = 1000000  # w * h; the overlay's Model.PANE_CELLS


def parse_ppm(data):
    m = re.match(rb"P6\s+(\d+)\s+(\d+)\s+(\d+)\s", data)
    if not m:
        raise ValueError("not a P6 ppm")
    w, h, maxval = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if maxval != 255 or not (0 < w <= MAX_SIDE and 0 < h <= MAX_SIDE and w * h <= MAX_CELLS):
        raise ValueError("unsupported ppm")
    px = data[m.end():m.end() + w * h * 3]
    if len(px) != w * h * 3:
        raise ValueError("truncated ppm")
    return w, h, px


def dominant(px, w, h):
    counts = {}
    best, best_n = (0, 0, 0), 0
    for i in range(0, w * h * 3, 21):  # every 7th pixel
        key = (px[i] >> 4, px[i + 1] >> 4, px[i + 2] >> 4)
        n = counts.get(key, 0) + 1
        counts[key] = n
        if n > best_n:
            best_n, best = n, (px[i], px[i + 1], px[i + 2])
    return best


def holds(px, w, h, mode, rgb, tolerance):
    thr = max(1, min(100, tolerance)) * 2.55
    ref = dominant(px, w, h) if mode == "text" else rgb
    r0, g0, b0 = ref
    out = bytearray(w * h)
    for i in range(w * h):
        o = i * 3
        d = max(abs(px[o] - r0), abs(px[o + 1] - g0), abs(px[o + 2] - b0))
        out[i] = (d > thr) if mode == "text" else (d <= thr)
    return out


def bridge(hold, w, h, b):
    """Horizontal dilation by b cells: letters in a word (and words a space
    apart) become one shelf, the way snow bridges small gaps."""
    if b <= 0:
        return hold
    out = bytearray(w * h)
    for y in range(h):
        row = y * w
        last = -10 ** 9
        # forward pass marks cells within b after a hit, backward within b before
        for x in range(w):
            if hold[row + x]:
                last = x
            if x - last <= b:
                out[row + x] = 1
        last = 10 ** 9
        for x in range(w - 1, -1, -1):
            if hold[row + x]:
                last = x
            if last - x <= b:
                out[row + x] = 1
    return out


def ledge_runs(hold, w, h, ground):
    mask = bytearray(w * h)
    for y in range(1, h):
        row, above = y * w, (y - 1) * w
        for x in range(w):
            if hold[row + x] and not hold[above + x]:
                for k in (1, 2):
                    if y - k < 0:
                        break
                    j = (y - k) * w + x
                    if hold[j]:
                        break
                    mask[j] = 1
    if ground:
        for y in range(max(0, h - 2), h):
            for x in range(w):
                mask[y * w + x] = 1
    runs = []
    for y in range(h):
        x = 0
        while x < w:
            if mask[y * w + x]:
                start = x
                while x < w and mask[y * w + x]:
                    x += 1
                runs += [y, start, x - start]
            else:
                x += 1
    return runs


def drift_structure(mask_runs, w, h):
    mask = bytearray(w * h)
    for k in range(0, len(mask_runs), 3):
        y, x, n = mask_runs[k:k + 3]
        mask[y * w + x:y * w + x + n] = b"\x01" * n
    is_base = bytearray(w * h)
    bases = []
    for i in range(w * h):
        if mask[i] and not (i + w < w * h and mask[i + w]):
            is_base[i] = 1
            bases.append(i)
    nbl, nbr = [], []
    for i in bases:
        x, y = i % w, i // w
        for side, out in ((-1, nbl), (1, nbr)):
            found = -1
            nx = x + side
            if 0 <= nx < w:
                for off in (0, -1, 1, -2, 2):
                    ny = y + off
                    if 0 <= ny < h and is_base[ny * w + nx]:
                        found = ny * w + nx
                        break
            out.append(found)
    return bases, nbl, nbr


def ink_below(hold, w, h, bases):
    """For each base (the cell just above the ink), how many rows of ink
    sit under it before open air (0-12): the underside icicles hang from."""
    out = []
    for i in bases:
        x, y = i % w, i // w
        m = 0
        while m < 12 and y + 1 + m < h and hold[(y + 1 + m) * w + x]:
            m += 1
        out.append(m if y + 1 + m < h else 0)
    return out


def line_height(hold, w, h):
    """Text line spacing in cells, from the ink profile's autocorrelation
    (the smallest strong period between 3 and 12 rows, refined to a
    fraction), or None when there's no clear periodicity."""
    prof = [sum(hold[y * w:(y + 1) * w]) for y in range(h)]
    n = len(prof)
    if n < 16 or sum(prof) < 20:
        return None
    mean = sum(prof) / n
    d = [p - mean for p in prof]
    a0 = sum(v * v for v in d) or 1
    ac = [sum(d[i] * d[i + lag] for i in range(n - lag)) / a0 for lag in range(0, 14)]
    peaks = [lag for lag in range(3, 13) if ac[lag] >= ac[lag - 1] and ac[lag] >= ac[lag + 1] and ac[lag] > 0.2]
    if not peaks:
        return None
    best = max(ac[p] for p in peaks)
    lag = min(p for p in peaks if ac[p] >= 0.6 * best)
    y0, y1, y2 = ac[lag - 1], ac[lag], ac[lag + 1]
    den = y0 - 2 * y1 + y2
    off = 0.5 * (y0 - y2) / den if den else 0.0
    return round(lag + max(-0.5, min(0.5, off)), 2)


def no_core_dumps():
    """A crash must never write the captured pixels to disk."""
    try:
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    except (ValueError, OSError):
        pass


def clamp_scale(v):
    """grim -s, 0.01-1. The overlay picks coarse scales for huge windows."""
    if math.isnan(v):
        return 1 / 6
    return max(0.01, min(1.0, v))


def main(argv=None):
    no_core_dumps()
    ap = argparse.ArgumentParser()
    ap.add_argument("--toplevel", required=True, help="Hyprland stableId (hex)")
    ap.add_argument("--scale", type=float, default=1 / 6)
    ap.add_argument("--mode", choices=["text", "colour"], default="text")
    ap.add_argument("--rgb", default="255,255,255")
    ap.add_argument("--tolerance", type=int, default=25)
    ap.add_argument("--ground", action="store_true")
    ap.add_argument("--bridge", type=int, default=2, help="gap (cells) snow bridges")
    ap.add_argument("--ppm", help="read this file instead of capturing (tests)")
    a = ap.parse_args(argv)

    if not re.fullmatch(r"[0-9a-fA-F]{1,16}", a.toplevel):
        sys.exit("bad toplevel id")
    try:
        rgb = tuple(max(0, min(255, int(v))) for v in a.rgb.split(",")[:3])
        assert len(rgb) == 3
    except Exception:
        rgb = (255, 255, 255)
    scale = clamp_scale(a.scale)

    if a.ppm:
        data = open(a.ppm, "rb").read()
    else:
        data = subprocess.run(
            ["grim", "-T", a.toplevel, "-t", "ppm", "-s", f"{scale:.6f}", "-"],
            capture_output=True, timeout=3, check=True).stdout
    w, h, px = parse_ppm(data)
    hold = bridge(holds(px, w, h, a.mode, rgb, a.tolerance), w, h, max(0, min(8, a.bridge)))
    runs = ledge_runs(hold, w, h, a.ground)
    bases, nbl, nbr = drift_structure(runs, w, h)
    under = ink_below(hold, w, h, bases)
    cap = 40000
    if len(bases) > cap:
        # neighbours must be kept bases too, or snow flows into dropped cells
        keep = set(bases[:cap])
        nbl = [v if v in keep else -1 for v in nbl[:cap]]
        nbr = [v if v in keep else -1 for v in nbr[:cap]]
    print(json.dumps({"w": w, "h": h, "bases": bases[:cap], "nbL": nbl[:cap], "nbR": nbr[:cap],
                      "under": under[:cap], "line": line_height(hold, w, h)},
                     separators=(",", ":")))


if __name__ == "__main__":
    try:
        main()
    except Exception as e:  # one line on stderr, nothing on stdout
        print(f"ledges: {e}", file=sys.stderr)
        sys.exit(1)
