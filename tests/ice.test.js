// Run: node tests/ice.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const D = load("Drift.js", "rebuild, deposit, step, tickIce, isIce, iceSegments, iciclePath, shrinkIcicles, knockIcicles, steadyLedges, capOf")
const F = load("Fauna.js", "lineCells, findJump, walkable")

// A flat ledge: row 10, columns 5..44, linked left/right.
function flat(w, h, row, c0, c1) {
  const bases = [], nbL = [], nbR = []
  for (let c = c0; c <= c1; c++) { bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1) }
  return { w, h, bases, nbL, nbR }
}
const W = 60, H = 30
let s = D.rebuild(null, flat(W, H, 10, 5, 44))
for (let c = 5; c <= 44; c++) for (let k = 0; k < 5; k++) D.deposit(s, c, 10, 1, 0, 10)
const P = { dt: 0.25, cellW: 4, cellH: 4, repose: 2.4, wind: 0, melt: 0.001, maxDepth: 10, icicles: true, icicleRate: 0.5 }
const IP = { dt: 0.25, iceSeconds: 30, iceMax: 3 }
let t = 0, formed = -1
for (; t < 200; t++) { D.step(s, P); D.tickIce(s, IP); if (s.pools.length && formed < 0) formed = t }
assert(formed >= 0, "snow that lies long enough turns to ice")
assert(formed * 0.25 >= 29, "not before iceSeconds (" + formed * 0.25 + " s)")
const pool = s.pools[0]
assert(pool.cells.length >= 4 && pool.cells.length <= 24, "pool size in range")
for (const i of pool.cells) assert.strictEqual(s.depth[i], 0, "ice has no snow on it")
assert(s.pools.length <= 3, "pool cap")
// nothing settles on ice
const ic = pool.cells[2], col = ic % W
assert.strictEqual(D.deposit(s, col, 10, 5, 0, 10), true, "a flake landing on ice is used up")
assert.strictEqual(s.depth[ic], 0, "...and leaves no snow")
// slumping doesn't move snow onto ice
const nb = s.nbL[pool.cells[0]]
if (nb >= 0) { s.depth[nb] = 9; for (let k = 0; k < 20; k++) D.step(s, P); assert.strictEqual(s.depth[pool.cells[0]], 0, "no slump onto ice") }
// segments sit on the ledge line
const seg = D.iceSegments(s, 4, 4)
assert(seg.length >= 1 && Math.abs(seg[0].y + seg[0].h - (11 * 4 + 4 * 0.1)) < 1e-6)
// thaw after 2x iceSeconds
for (let k = 0; k < 2 * 30 / 0.25 + 4; k++) D.tickIce(s, { dt: 0.25, iceSeconds: 30, iceMax: 0 })
assert(!s.pools.some(p => p === pool), "pools thaw")
assert(!D.isIce(s, ic), "thawed cell is ledge again")
// switching ice off clears pools
s.pools = [{ cells: [ic], born: s.clock, id: ic }]; s.ice[ic] = 1
D.tickIce(s, { dt: 0.25, iceSeconds: 0 })
assert(!D.isIce(s, ic) && s.pools.length === 0, "ice off clears it")
// a pool disappears with its ledge
s.pools = [{ cells: [ic], born: s.clock, id: ic }]; s.ice[ic] = 1
s = D.rebuild(s, flat(W, H, 10, 5, col - 1))
assert(s.pools.length === 0 && !D.isIce(s, ic), "pool goes with its ledge")

// icicles: hang from the underside of the ink (s.under rows below the ledge
// line), only where there's ink with air below, patchy rather than evenly
// spaced, never down into the next line; shrink when bare; the blower knocks
// them off.
s = D.rebuild(null, flat(W, H, 10, 5, 44))
s.under = new Uint8Array(W * H)
for (let c = 5; c <= 44; c++) s.under[10 * W + c] = c < 40 ? 3 : 0 // cols 40-44: no ink below (unknown)
for (let c = 5; c <= 44; c++) for (let k = 0; k < 5; k++) D.deposit(s, c, 10, 1, 0, 10)
for (let k = 0; k < 160; k++) D.step(s, { ...P, melt: 0.02 })
const grown = s.bases.filter(i => s.icicle[i] > 0)
assert(grown.length >= 4, "icicles grew (" + grown.length + ")")
assert(grown.every(i => i % W < 40), "only under ink with air below")
assert(grown.length < 35 * 0.7, "not under every cell")
assert(grown.every(i => s.icicle[i] <= 12 + 1e-6), "capped length")
const cols = grown.map(i => i % W).sort((a, b) => a - b), gaps = cols.slice(1).map((c, k) => c - cols[k])
assert(new Set(gaps).size >= 3, "irregular spacing (gaps " + gaps + ")")
const ipath = D.iciclePath(s, 4, 4)
const tops = [...ipath.matchAll(/M[\d.]+ ([\d.]+)Q/g)].map(m => Number(m[1]))
assert(tops.length && tops.every(y => Math.abs(y - (11 + 3) * 4) < 1e-6), "hang from the underside (y " + tops[0] + ")")
// the length setting: the longest reach it, most are shorter
for (const most of [8, 40]) {
  const s2 = D.rebuild(null, flat(W, H, 10, 5, 44))
  s2.under = new Uint8Array(W * H); for (let c = 5; c <= 44; c++) s2.under[10 * W + c] = 3
  for (let k = 0; k < 3000; k++) { for (let c = 5; c <= 44; c++) { const i = 10 * W + c; s2.depth[i] = 5; if (!s2.activeFlag[i]) { s2.activeFlag[i] = 1; s2.active.push(i) } } D.step(s2, { ...P, melt: 0.02, icicleLength: most, icicleRate: most / 150 }) }
  const L = s2.bases.map(i => s2.icicle[i]).filter(v => v > 0)
  assert(L.length >= 4 && Math.max(...L) <= most + 1e-6 && Math.max(...L) >= most * 0.6, "longest near the setting (" + most + ": " + Math.max(...L).toFixed(1) + ")")
  assert(L.filter(v => v < most * 0.6).length >= L.length * 0.4, "most are shorter")
}
for (const i of s.bases) s.depth[i] = 0
assert(D.shrinkIcicles(s, 60, 0.05))
const knocked = D.knockIcicles(s, 25 * 4, 14 * 4 + 2, 40, 4, 4)
for (const k of knocked) assert(Math.abs(k.x - 25 * 4) <= 44)

// steady ledges: new text counts only after `secs`, links to new cells cut
const L = flat(W, H, 10, 5, 14), seen = {}
let r = D.steadyLedges(L, seen, 1000, 5)
assert(r.waiting && r.L.bases.length === 0 && r.next === 6000, "nothing is steady yet")
r = D.steadyLedges(L, seen, 6000, 5)
assert(!r.waiting && r.L === L, "all steady after 5 s")
const L2 = flat(W, H, 10, 5, 20) // text grew to col 20
r = D.steadyLedges(L2, seen, 7000, 5)
assert(r.waiting && r.L.bases.length === 10, "old part kept, new part waits")
assert.strictEqual(r.L.nbR[r.L.bases.indexOf(10 * W + 14)], -1, "link into the new part is cut")
assert.strictEqual(r.next, 12000)
assert.strictEqual(D.steadyLedges(L2, seen, 7000, 0).L, L2, "0 = off")
r = D.steadyLedges(flat(W, H, 10, 5, 8), seen, 13000, 5)
assert(!("" + (10 * W + 14) in seen), "forgets cells that went away")

// line height estimate and jump reach
const lines = { w: 80, h: 60, bases: [], nbL: [], nbR: [] }
for (let row = 4; row < 60; row += 5) { const f = flat(80, 60, row, 2, 70); lines.bases.push(...f.bases); lines.nbL.push(...f.nbL); lines.nbR.push(...f.nbR) }
const S = D.rebuild(null, lines)
assert.strictEqual(F.lineCells(S, 5), 5, "the measured line height")
assert.strictEqual(F.lineCells(S, 0), 4.25, "default when not measured")
assert.strictEqual(F.lineCells(S, 2), 4.25, "implausible measurements ignored")
// a ledge 9 rows up, one column across: out of reach at 6 rows, in reach at 10
const two = { w: 40, h: 40, bases: [], nbL: [], nbR: [] }
for (const [row, c0, c1] of [[30, 2, 12], [21, 14, 30]]) { const f = flat(40, 40, row, c0, c1); two.bases.push(...f.bases); two.nbL.push(...f.nbL); two.nbR.push(...f.nbR) }
const T = D.rebuild(null, two), rnd = () => 0.5
assert.strictEqual(F.findJump(T, 30 * 40 + 12, 1, rnd, false, 6), -1, "too high at 6 rows")
assert(F.findJump(T, 30 * 40 + 12, 1, rnd, false, 10) >= 0, "reachable at 10 rows")
console.log("ok")
