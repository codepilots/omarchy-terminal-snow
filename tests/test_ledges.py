# Run: /usr/bin/python3 -B tests/test_ledges.py
import io, json, os, sys, tempfile, contextlib
sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "overlay"))
import ledges as L

W, H = 6, 5
def img():
    px = bytearray([16, 16, 20] * (W * H))
    def put(x, y, c): px[(y * W + x) * 3:(y * W + x) * 3 + 3] = bytes(c)
    for x, y in [(2, 3), (3, 3), (2, 4), (3, 4)]: put(x, y, (220, 220, 220))
    put(5, 4, (220, 30, 30))
    return bytes(px)

def cells(runs):
    out = set()
    for i in range(0, len(runs), 3):
        y, x, n = runs[i:i + 3]
        out |= {(x + k, y) for k in range(n)}
    return out

px = img()
c = cells(L.ledge_runs(L.holds(px, W, H, "text", None, 25), W, H, False))
assert c == {(2, 2), (3, 2), (2, 1), (3, 1), (5, 3), (5, 2)}, c
c = cells(L.ledge_runs(L.holds(px, W, H, "colour", (255, 255, 255), 25), W, H, False))
assert (5, 3) not in c and (2, 2) in c
c = cells(L.ledge_runs(L.holds(px, W, H, "colour", (220, 30, 30), 10), W, H, False))
assert c == {(5, 3), (5, 2)}
c = cells(L.ledge_runs(L.holds(px, W, H, "colour", (0, 255, 0), 10), W, H, True))
assert c == {(x, y) for x in range(W) for y in (3, 4)}
assert L.dominant(px, W, H) == (16, 16, 20)

# bridging joins letters a small gap apart, not ones far apart
row = bytearray([1, 0, 0, 1, 0, 0, 0, 0, 0, 1])
assert list(L.bridge(row, 10, 1, 1)) == [1, 1, 1, 1, 1, 0, 0, 0, 1, 1]
assert list(L.bridge(row, 10, 1, 0)) == list(row)

# end to end through main() with a ppm file
with tempfile.NamedTemporaryFile(suffix=".ppm", delete=False) as f:
    f.write(b"P6\n%d %d\n255\n" % (W, H) + px)
buf = io.StringIO()
with contextlib.redirect_stdout(buf):
    L.main(["--toplevel", "abc", "--ppm", f.name, "--mode", "text", "--bridge", "0"])
out = json.loads(buf.getvalue())
assert out["w"] == W and out["h"] == H
# bases: lowest ledge cells: (2,2),(3,2) above the glyph, (5,3) above red
assert out["bases"] == [2 * W + 2, 2 * W + 3, 3 * W + 5], out["bases"]
assert out["nbL"] == [-1, 2 * W + 2, -1] and out["nbR"] == [2 * W + 3, -1, -1], (out["nbL"], out["nbR"])
os.unlink(f.name)

# line spacing: text rows every 5 cells (2 rows of ink each) -> about 5
Wd, Hd = 60, 60
hold = [0] * (Wd * Hd)
for y0 in range(2, Hd - 2, 5):
    for y in (y0, y0 + 1):
        for x in range(4, 50):
            if (x * 7 + y) % 3: hold[y * Wd + x] = 1
lh = L.line_height(hold, Wd, Hd)
assert lh is not None and abs(lh - 5) < 0.3, lh
assert L.line_height([0] * (Wd * Hd), Wd, Hd) is None, "nothing to measure"

# ink below each base: a 3-row bar under a ledge cell, then air
hold = [0] * (10 * 10)
for y in (4, 5, 6):
    hold[y * 10 + 3] = 1
assert L.ink_below(hold, 10, 10, [3 * 10 + 3]) == [3]
assert L.ink_below(hold, 10, 10, [3 * 10 + 5]) == [0], "no ink, nothing to hang from"

# hostile inputs
for bad in [b"P5\n1 1\n255\n\0", b"P6\n9999 9999\n255\n", b"P6\n2 2\n255\n\0\0"]:
    try: L.parse_ppm(bad); raise AssertionError("accepted bad ppm")
    except ValueError: pass
try:
    L.main(["--toplevel", "1; rm -rf ~", "--ppm", "/dev/null"]); raise AssertionError
except SystemExit as e:
    assert "bad toplevel" in str(e)
# a dense screen with more ledge cells than the 40000 cap: every kept
# neighbour must itself be a kept base, and the output must fit decodeLedges
W2, H2 = 960, 540
px2 = bytearray([16, 16, 20] * (W2 * H2))
for y in range(1, H2, 3):
    for x in (x for x in range(W2) if x % 8 != 7):
        px2[(y * W2 + x) * 3:(y * W2 + x) * 3 + 3] = b"\xdc\xdc\xdc"
with tempfile.NamedTemporaryFile(suffix=".ppm") as f:
    f.write(b"P6\n%d %d\n255\n" % (W2, H2) + bytes(px2)); f.flush()
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        L.main(["--toplevel", "abc123", "--ppm", f.name, "--bridge", "0"])
text = buf.getvalue()
d = json.loads(text)
assert len(d["bases"]) == 40000, len(d["bases"])
kept = set(d["bases"])
assert all(v == -1 or v in kept for v in d["nbL"] + d["nbR"]), "dangling neighbour after the cap"
assert len(text) <= 1200000, len(text)
print("ok")
