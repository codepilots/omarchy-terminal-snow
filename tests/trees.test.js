// Run: node tests/trees.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const T = load("Trees.js", "geometry, cells, plant, merge, fits, baseMap, baubles, svg, design, batch, assignSlots")
const D = load("Drift.js", "rebuild, deposit, step")

// 120x60 grid, cell 4px. A long text ledge on row 50 with empty space above,
// and a crowded ledge on row 20 with another ledge just above it (row 14).
const w = 120, h = 60, cw = 4, ch = 4
function L(rows) {
  const bases = [], nbL = [], nbR = []
  for (const [row, c0, c1] of rows) for (let c = c0; c <= c1; c++) {
    bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1)
  }
  return { w, h, bases, nbL, nbR }
}
const ledges = L([[50, 5, 110], [20, 5, 110], [14, 5, 110]])
const map = T.baseMap(ledges)
assert(T.fits(ledges, map, { col: 40, row: 50, tiers: 3 }, cw, ch), "open space fits")
assert(!T.fits(ledges, map, { col: 40, row: 20, tiers: 3 }, cw, ch), "text just above: no tree")
assert(!T.fits(ledges, map, { col: 40, row: 35, tiers: 3 }, cw, ch), "no ground: no tree")

let seed = 1; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const trees = T.plant(ledges, [], 4, "medium", cw, ch, rnd)
assert(trees.length >= 2, "planted some " + trees.length)
for (const t of trees) assert(t.row === 50 || t.row === 14, "only on ledges with room above, never row 20: " + t.row)
for (let a = 0; a < trees.length; a++) for (let b = a + 1; b < trees.length; b++) assert(Math.abs(trees[a].col - trees[b].col) > 8, "spaced")
assert.strictEqual(T.plant(ledges, trees, trees.length, "medium", cw, ch, rnd), trees, "stable when nothing changed")
{ const after = T.plant(L([[20, 5, 110]]), trees, 4, "medium", cw, ch, rnd); for (const t of after) assert(trees.indexOf(t) < 0 && t.row === 20, "old trees go when their ground goes") }

// tree cells form tier chains above the ground, inside the grid
const cs = T.cells(trees[0], w, h, cw, ch)
assert(cs.length > 10)
for (const c of cs) { const r = Math.floor(c.i / w); assert(r < trees[0].row && r > trees[0].row - 12, "tier cells sit above the tree's ground " + r) }
const merged = T.merge(ledges, trees, cw, ch, 5, 9)
assert.strictEqual(merged.bases.length, merged.nbL.length); assert.strictEqual(merged.grip.length, merged.bases.length)

// snow settles and stays on a tree (grip), capped
const s = D.rebuild(null, merged)
const apexCell = cs[Math.floor(cs.length / 2)]
const col = apexCell.i % w, row = Math.floor(apexCell.i / w)
for (let i = 0; i < 40; i++) D.deposit(s, col, row, 1, 0, 40)
assert(s.depth[apexCell.i] <= 9.0001, "capped on branches")
for (let i = 0; i < 100; i++) D.step(s, { dt: 0.25, cellW: cw, cellH: ch, repose: 2.4, melt: 0, wind: 0, maxDepth: 40 })
const onTree = cs.reduce((t, c) => t + s.depth[c.i], 0)
assert(onTree > 5, "snow clings to the tree " + onTree)

assert(T.baubles(trees[0], cw, ch).length >= 6)
assert.deepStrictEqual(T.baubles(trees[0], cw, ch), T.baubles(trees[0], cw, ch), "baubles stable")
// forest: several models, stable designs, realistic paths, snow settles
{
  let sd = 7; const r2 = () => (sd = (sd * 16807) % 2147483647) / 2147483647
  const wide = L([[55, 2, 117]])
  const forest = T.plant(wide, [], 30, "medium", cw, ch, r2, "forest")
  assert(forest.length >= 6, "a forest " + forest.length)
  const models = new Set(forest.map(t => t.model))
  assert(models.size >= 2, "several models " + [...models])
  for (const t of forest) assert(["fir", "spruce", "pine", "sapling"].includes(t.model))
  assert.deepStrictEqual(T.design("forest", "medium", 42), T.design("forest", "medium", 42), "design is seeded")
  for (let i = 1; i < forest.length; i++) assert(forest[i - 1].scale * forest[i - 1].tiers >= forest[i].scale * forest[i].tiers, "big behind, small in front")
  const p = T.svg(forest[0], cw, ch)
  assert(p.body.length > 50 && p.shade.length > 10 && p.star === "")
  assert(/^M[0-9. MLZ-]+$/.test(p.body) && !/NaN/.test(p.body), "only M/L/Z commands, no NaN")
  assert(T.svg({ col: 40, row: 50, tiers: 3, model: "christmas" }, cw, ch).star.length > 0, "christmas keeps its star")
  // switching style replants
  const xmas = T.plant(wide, forest, 4, "medium", cw, ch, r2, "christmas")
  for (const t of xmas) assert.strictEqual(t.model, "christmas")
  // snow settles on forest branches
  const fm = T.merge(wide, forest, cw, ch, 5, 9)
  const fs2 = D.rebuild(null, fm)
  const fc = T.cells(forest[0], w, h, cw, ch)
  const mid = fc[Math.floor(fc.length / 2)]
  for (let i = 0; i < 30; i++) D.deposit(fs2, mid.i % w, Math.floor(mid.i / w), 1, 0, 40)
  assert(fs2.depth[mid.i] > 0, "snow on a fir branch")
}
// big forests: up to 100, fast enough, still spaced and off the text
{
  let sd = 11; const r3 = () => (sd = (sd * 16807) % 2147483647) / 2147483647
  const big = { w: 480, h: 300, bases: [], nbL: [], nbR: [] }
  for (const row of [140, 220, 298]) for (let c = 0; c < 480; c++) { big.bases.push(row * 480 + c); big.nbL.push(c ? row * 480 + c - 1 : -1); big.nbR.push(c < 479 ? row * 480 + c + 1 : -1) }
  const t0 = Date.now()
  const many = T.plant(big, [], 100, "small", cw, ch, r3, "forest")
  const ms = Date.now() - t0
  assert(many.length > 30 && many.length <= 100, "a big forest " + many.length)
  assert(ms < 1500, "planting took " + ms + " ms")
  const t1 = Date.now(); T.plant(big, many, 100, "small", cw, ch, r3, "forest"); assert(Date.now() - t1 < 800, "re-checking is quick")
  // 500: bounded time, and a full window only gets a small top-up per rescan
  const t2 = Date.now(); const lots = T.plant(big, [], 500, "small", cw, ch, r3, "forest"); const plantMs = Date.now() - t2
  assert(plantMs < 3000, "500-tree planting took " + plantMs + " ms")
  const t3 = Date.now(); T.plant(big, lots, 500, "small", cw, ch, r3, "forest"); assert(Date.now() - t3 < 400, "top-up is quick: " + (Date.now() - t3))
  // batched drawing: a handful of layers, not one per tree
  const art = T.batch(lots, cw, ch, true)
  assert(art.layers.length < 40, "layers " + art.layers.length)
  for (const l of art.layers) assert(!/NaN/.test(l.path))
  const xm = T.plant(big, [], 40, "medium", cw, ch, r3, "christmas")
  const xart = T.batch(xm, cw, ch, true)
  assert(xart.twinkle.reduce((n, g) => n + g.length, 0) > 0, "baubles batched into twinkle groups")
  // slots are stable: the same key keeps its index as trees change
  const slots = {}
  const first = T.assignSlots(slots, art.layers)
  const fewer = T.batch(lots.slice(0, 20), cw, ch, false)
  const second = T.assignSlots(slots, fewer.layers)
  for (const l of fewer.layers) assert.strictEqual(second.indexOf(l), slots[l.key], "key keeps its slot")
  assert(second.length >= first.length, "slots never shrink")
  assert(second.some(x => x === null), "absent layers are hidden, not removed")
  console.log("planted", lots.length, "of 500 in", plantMs, "ms;", art.layers.length, "layers")
}
console.log("ok")
