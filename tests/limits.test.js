// Run: node tests/limits.test.js
// Resource limits in the overlay: refresh throttling on Hyprland events,
// caps on the `visit` IPC, the per-pane / total landing-cell budget and the
// falling-snow emitter caps.
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const M = load("Model.js", "decodeLedges, refreshEvent, refreshDelay, cellBudget, scanScale, emitBudget, MAX_SCANS, TOTAL_CELLS, PANE_CELLS")
const W = load("Wildlife.js", "visitLimit, visitAllowed")

// ---- O1: which Hyprland events refresh the window list -------------------------
assert.strictEqual(M.refreshEvent("windowtitle"), false, "title changes don't move windows")
assert.strictEqual(M.refreshEvent("windowtitlev2"), false, "title changes don't move windows (v2)")
for (const n of ["openwindow", "closewindow", "movewindow", "movewindowv2", "workspace", "workspacev2", "fullscreen",
                 "changefloatingmode", "activewindowv2", "monitoradded", "focusedmon"])
  assert.strictEqual(M.refreshEvent(n), true, n + " refreshes")
assert.strictEqual(M.refreshEvent(undefined), true, "unknown shape: refresh (safe default)")
assert.strictEqual(M.refreshEvent("activewindow"), false, "v1 always comes with activewindowv2 (tests/overlay.test.js)")

// Throttle: the first event after a quiet spell waits the short settle time;
// a stream of events can't refresh more than once per minimum gap.
assert.strictEqual(M.refreshDelay(10000, 0), 60, "quiet: settle delay")
assert.strictEqual(M.refreshDelay(10000, 9990), 200 - 10, "just refreshed: wait out the gap")
assert.strictEqual(M.refreshDelay(10000, 9900), 100)
assert.strictEqual(M.refreshDelay(10000, 10000), 200)
assert.strictEqual(M.refreshDelay(10000, 20000), 200, "clock went backwards: full gap, never negative")
// Simulate 1 s of title-change-shaped spam at 16/s through a throttle that never
// restarts a running timer: at most ceil(1000/200)+1 refreshes.
{
  let now = 0, last = -1e9, due = -1, refreshes = 0
  for (let t = 0; t <= 1000; t++) {
    now = t
    if (due >= 0 && now >= due) { refreshes++; last = now; due = -1 }
    if (t % 62 === 0 && due < 0) due = now + M.refreshDelay(now, last)
  }
  assert(refreshes <= 6 && refreshes >= 4, "throttled refreshes: " + refreshes)
}

// ---- O2: visit IPC caps --------------------------------------------------------
const cfg = { foxCount: 2, penguinCount: 4, owlCount: 2, explorers: 2 }
assert.strictEqual(W.visitLimit("fox", cfg), 6)
assert.strictEqual(W.visitLimit("fox", { foxCount: 8 }), 12)
assert.strictEqual(W.visitLimit("fox", { foxCount: 0 }), 5, "at least one plus headroom")
assert.strictEqual(W.visitLimit("fox", {}), 5, "missing config")
assert.strictEqual(W.visitLimit("fox", { foxCount: 1e9 }), 12, "absolute cap")
assert.strictEqual(W.visitLimit("penguin", { penguinCount: 12 }), 16)
assert.strictEqual(W.visitLimit("owl", { owlCount: 6 }), 10)
assert.strictEqual(W.visitLimit("explorer", { explorers: 4 }), 6)
assert.strictEqual(W.visitAllowed("fox", 5, cfg), "")
assert.strictEqual(W.visitAllowed("fox", 6, cfg), "enough foxes")
assert.strictEqual(W.visitAllowed("penguin", 99, cfg), "enough penguins")
assert.strictEqual(W.visitAllowed("owl", 6, cfg), "enough owls")
assert.strictEqual(W.visitAllowed("explorer", 6, { explorers: 4 }), "enough explorers")
assert.strictEqual(W.visitAllowed("santa", 0, cfg), "", "santa replaces the one Santa")
// 10000 visits can't grow a herd past the cap.
{
  let foxes = 0
  for (let k = 0; k < 10000; k++) if (W.visitAllowed("fox", foxes, { foxCount: 8 }) === "") foxes++
  assert.strictEqual(foxes, 12)
}

// ---- O3: landing-cell budget ----------------------------------------------------
assert.strictEqual(M.MAX_SCANS, 2)
assert.strictEqual(M.cellBudget(1), 1000000, "one pane: per-pane cap")
assert.strictEqual(M.cellBudget(2), 1000000)
assert.strictEqual(M.cellBudget(5), 500000, "shared total")
assert.strictEqual(M.cellBudget(0), 1000000, "nonsense count")
assert.strictEqual(M.cellBudget(NaN), 1000000)
for (const n of [1, 2, 3, 4, 7, 10, 64, 200]) assert(M.cellBudget(n) * n <= M.TOTAL_CELLS || M.cellBudget(n) * n <= n * 20000, "total budget n=" + n)

// scanScale: normal windows keep one cell per 4 logical px.
assert.strictEqual(M.scanScale(900, 1100, 1, 1), 1 / 4)
assert.strictEqual(M.scanScale(900, 1100, 2, 1), 1 / 8)
assert.strictEqual(M.scanScale(1920, 1080, 1.5, 3), 1 / 6)
// The grid a scale gives (grim -s counts buffer px: logical * monitorScale * s).
function grid(w, h, ms, s) { return [Math.round(w * ms * s), Math.round(h * ms * s)] }
for (const [w, h, ms, n] of [[16000, 16000, 1, 1], [8000, 8000, 2, 1], [7680, 4320, 1, 3], [30000, 400, 1, 1],
                             [3840, 2160, 1.25, 12], [5000, 5000, 1, 64], [400, 30000, 2, 2], [100000, 100000, 1, 1]]) {
  const s = M.scanScale(w, h, ms, n), [gw, gh] = grid(w, h, ms, s)
  assert(s > 0 && isFinite(s), "scale " + s)
  assert(gw * gh <= M.cellBudget(n), `cells ${gw}x${gh} within budget for ${w}x${h}@${ms} n=${n}`)
  assert(gw <= 2000 && gh <= 2000, `sides ${gw}x${gh} within ledges.py MAX_SIDE`)
}
assert.strictEqual(M.scanScale(NaN, 100, 1, 1), 1 / 4, "garbage size: default")
assert.strictEqual(M.scanScale(800, 600, 0, 1), 1 / 4, "garbage monitor scale: 1")

// decodeLedges: integer sides only, and w*h within the cap.
const ok = JSON.stringify({ w: 10, h: 10, bases: [5], nbL: [-1], nbR: [-1] })
assert(M.decodeLedges(ok), "small grid decodes")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 10.5, h: 10, bases: [5], nbL: [-1], nbR: [-1] })), null, "fractional w")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 10, h: "10", bases: [5], nbL: [-1], nbR: [-1] })), null, "string h")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 1001, h: 1000, bases: [5], nbL: [-1], nbR: [-1] })), null, "over the per-pane cap")
assert(M.decodeLedges(JSON.stringify({ w: 1000, h: 1000, bases: [5], nbL: [-1], nbR: [-1] })), "at the per-pane cap")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 800, h: 800, bases: [5], nbL: [-1], nbR: [-1] }), 500000), null, "over a shared cap")
assert(M.decodeLedges(JSON.stringify({ w: 700, h: 700, bases: [5], nbL: [-1], nbR: [-1] }), 500000), "within a shared cap")
assert(M.decodeLedges(ok, "junk"), "bad cap argument falls back to the default")

// Emitter caps: wide windows don't get unbounded particles.
{
  const e = M.emitBudget(900, 2.8, 20000)
  assert.strictEqual(e.rate, 900 / 100 * 2.8, "normal window unchanged")
  assert.strictEqual(e.max, Math.ceil(e.rate * 20) + 20)
  const big = M.emitBudget(100000, 7.5, 60000)
  assert(big.rate <= 300 && big.max <= 8000, "capped: " + JSON.stringify(big))
  assert.strictEqual(M.emitBudget(0, 1.1, 1000).rate, 0.5, "minimum trickle")
  const bad = M.emitBudget(NaN, NaN, NaN)
  assert(bad.rate >= 0.5 && bad.rate <= 300 && bad.max >= 20 && bad.max <= 8000, "garbage: " + JSON.stringify(bad))
}

console.log("limits tests passed")
