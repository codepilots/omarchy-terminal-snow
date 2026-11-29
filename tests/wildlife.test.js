// Run: node tests/wildlife.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const D = load("Drift.js", "rebuild, deposit, step, tickIce")
const F = load("Fauna.js", "walkable, rowOf, colOf, surfaceY, findJump, startJump, spawnCell")
const Wl = load("Wildlife.js", "newWalker, stepFox, stepPenguin, stepSanta, santaSpot, holes, stepSeal, perches, newOwl, stepOwl, newExplorer, stepExplorer, ladderUp, pickGoal")
const mk = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647 }
function flat(w, h, rows) {
  const bases = [], nbL = [], nbR = []
  for (const [row, c0, c1] of rows) for (let c = c0; c <= c1; c++) { bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1) }
  return { w, h, bases, nbL, nbR }
}
const W = 200, H = 120, cw = 4, ch = 4
const P = (random) => ({ cw, ch, random, speed: 12, width: W * cw, height: H * ch, jumpUp: 6 })

// fox: pounces nose-first into deep snow and throws some up
{
  const s = D.rebuild(null, flat(W, H, [[60, 10, 150]]))
  for (let c = 10; c <= 150; c++) { const i = 60 * W + c; s.depth[i] = 3; s.active.push(i); s.activeFlag[i] = 1 }
  const rnd = mk(3), fox = Wl.newWalker(F, s, 60 * W + 50, cw, ch, rnd, "fox", 1)
  fox.cool = 0
  const ev = []; let modes = new Set()
  for (let k = 0; k < 3000; k++) { Wl.stepFox(F, s, fox, 0.033, P(rnd), ev); modes.add(fox.mode) }
  assert(["listen", "pounce", "dive", "shake"].every(m => modes.has(m)), "listen, pounce, dive, shake: " + [...modes])
  const p = ev.find(e => e.type === "pounce")
  assert(p && p.amount > 0, "snow thrown up")
  assert(!fox.gone && F.walkable(s, fox.i), "still on the ledge")
}

// penguins: slide on a long run, often off the end, land below; dive into a seal hole and come out of one
{
  const s = D.rebuild(null, flat(W, H, [[40, 20, 80], [70, 10, 190]]))
  const rnd = mk(7), pg = Wl.newWalker(F, s, 40 * W + 30, cw, ch, rnd, "penguin", 2)
  pg.cool = 0; pg.dir = 1; pg.mode = "walk"
  const ev = []; let slid = false, fell = false
  for (let k = 0; k < 4000 && !(slid && fell); k++) {
    Wl.stepPenguin(F, s, pg, 0.033, P(rnd), ev)
    if (pg.mode === "slide") slid = true
    if (slid && pg.mode === "fall") fell = true
    if (pg.mode === "idle" && F.rowOf(s, pg.i) === 40 && Math.random() < 0) break
  }
  assert(slid, "belly-slides")
  assert(ev.some(e => e.type === "whee") || fell, "off the edge")
  for (let k = 0; k < 300 && pg.mode === "fall"; k++) Wl.stepPenguin(F, s, pg, 0.033, P(rnd), ev)
  assert(!pg.gone && F.walkable(s, pg.i), "lands on a ledge below")
  // holes from ice pools; penguin dives into one and pops out of one
  s.pools = [{ cells: [70 * W + 100, 70 * W + 101, 70 * W + 102, 70 * W + 103, 70 * W + 104], id: 1, born: 0 }]
  const hs = Wl.holes(s, cw, ch, 3)
  assert.strictEqual(hs.length, 1); assert.strictEqual(hs[0].i, 70 * W + 102)
  pg.i = 70 * W + 95; pg.x = 95.5 * cw; pg.y = F.surfaceY(s, pg.i, ch); pg.mode = "walk"; pg.cool = 0; pg.dir = 1
  const pp = { ...P(() => 0.01), holes: hs }
  let dived = false, out = false
  for (let k = 0; k < 600 && !out; k++) { Wl.stepPenguin(F, s, pg, 0.033, pp, ev); if (pg.mode === "swim") dived = true; if (dived && pg.mode === "hopout") out = true }
  assert(dived && out, "dives into the seal hole and pops out")
  assert(Math.abs(pg.x - hs[0].x) < 1e-6, "out of a hole")
}

// seals: under, rise, look, then rest or sink, and back under
{
  const rnd = mk(5), seal = { x: 10, y: 10, mode: "under", t: 0.5, phase: 0, rise: 0, dir: 1 }
  const seen = new Set(), ev = []
  for (let k = 0; k < 6000; k++) { Wl.stepSeal(seal, 0.033, { random: rnd }, ev); seen.add(seal.mode); assert(seal.rise >= 0 && seal.rise <= 1) }
  assert(["under", "rise", "look", "sink", "rest"].every(m => seen.has(m)), [...seen].join())
  assert(ev.some(e => e.type === "call" && e.kind === "seal"))
}

// owls: perch on tree tops / roofs, fly between them, hoot
{
  const tg = [{ cx: 100, groundY: 200, height: 50, halfWidth: 20, tiers: [{ apexX: 100, apexY: 150 }] }, { cx: 300, groundY: 200, height: 50, halfWidth: 20, tiers: [{ apexX: 300, apexY: 150 }] }]
  const ps = Wl.perches(tg, [])
  assert.strictEqual(ps.length, 2)
  const rnd = mk(9), owl = Wl.newOwl(rnd, ps, 800, 1), ev = []
  const at = new Set()
  for (let k = 0; k < 8000; k++) { Wl.stepOwl(owl, 0.033, { random: rnd, width: 800 }, ev, ps); if (owl.mode === "perch") at.add(owl.x) }
  assert(at.size >= 2, "flies between perches")
  for (const x of at) assert(ps.some(p => p.x === x), "perches where it lands")
  assert(ev.some(e => e.type === "call" && e.kind === "owl"), "hoots")
}

// Santa: arrives on the village ground, ho-ho-hos at someone nearby, leaves
{
  const s = D.rebuild(null, flat(W, H, [[60, 10, 150]]))
  const rnd = mk(11), site = { row: 60, c0: 20, c1: 140 }
  const i = Wl.santaSpot(F, s, site, rnd)
  assert(i >= 0 && F.rowOf(s, i) === 60)
  assert(Wl.santaSpot(F, D.rebuild(null, flat(W, H, [[60, 10, 14]])), null, rnd) === -1, "needs room to walk")
  const santa = Wl.newWalker(F, s, i, cw, ch, rnd, "santa", 1); santa.cool = 0
  const ev = [], elf = { x: santa.x + cw * 3, y: santa.y, kind: "elf" }
  let ho = false
  for (let k = 0; k < 200; k++) { Wl.stepSanta(F, s, santa, 0.033, { ...P(rnd), life: 30 }, ev, [elf]); if (santa.bubble === "Ho ho ho!") ho = true }
  assert(ho && ev.some(e => e.type === "ho"), "ho ho ho")
  for (let k = 0; k < 2000 && !santa.gone; k++) Wl.stepSanta(F, s, santa, 0.033, { ...P(rnd), life: 30 }, ev, [])
  assert(santa.gone && ev.some(e => e.type === "sparkle"), "leaves in a twinkle")
}
// explorer elves: leave the village, see other ledges, and come home
{
  // village ground on row 60 (cols 60-100) joined to a long ledge; more ledges above and below in reach
  const s = D.rebuild(null, flat(W, H, [[60, 20, 140], [55, 140, 190], [66, 0, 30]]))
  const home = { row: 60, c0: 60, c1: 100, doors: [70 * cw, 90 * cw] }
  let travelled = 0, walkedHome = 0
  for (let seed = 21; seed < 41; seed++) {
    const rnd = mk(seed), a = Wl.newExplorer(F, s, home, cw, ch, rnd, 1)
    assert(a.x === 70 * cw || a.x === 90 * cw, "sets off from a door")
    const rows = new Set(), ev = []
    let leftVillage = false, back = -1
    for (let k = 0; k < 20000 && !a.gone; k++) {
      Wl.stepExplorer(F, s, a, 0.033, { ...P(rnd), others: [] }, ev, home)
      rows.add(Math.floor(a.i / W))
      const c = a.i % W
      if (c < home.c0 || c > home.c1 || Math.floor(a.i / W) !== 60) leftVillage = true
      if (a.gone) back = k
    }
    assert(leftVillage, "goes beyond the village (seed " + seed + ")")
    if (rows.size >= 2) travelled++
    assert(back > 0, "comes home in the end (seed " + seed + ")")
    if (back * 0.033 < a.explore + 150 && a.homeFor <= 120) walkedHome++
  }
  assert(travelled >= 15, "most visit other ledges (" + travelled + "/20)")
  assert(walkedHome >= 12, "most find their own way home (" + walkedHome + "/20)")
}
// explorers climb ladders to ledges too high to jump to, and skate on ice
{
  const s = D.rebuild(null, flat(W, H, [[80, 20, 120], [60, 60, 110]])) // 20 rows up: out of jump reach
  assert.strictEqual(Wl.ladderUp(F, s, 80 * W + 70, 6), 60 * W + 70, "finds the ledge above")
  assert.strictEqual(Wl.ladderUp(F, s, 80 * W + 30, 6), -1, "nothing above")
  const home = { row: 80, c0: 20, c1: 40, doors: [30 * cw] }
  let climbed = 0
  for (let seed = 1; seed <= 10; seed++) {
    const rnd = mk(seed), a = Wl.newExplorer(F, s, home, cw, ch, rnd, 1)
    a.heading = 1; a.dir = 1; a.explore = 200
    const ev = []; let laddered = false, topSeen = Infinity
    for (let k = 0; k < 6000 && !a.gone; k++) {
      Wl.stepExplorer(F, s, a, 0.033, { ...P(rnd), others: [], ladders: true, skating: true }, ev, home)
      if (a.lad) { laddered = true; assert(a.lad.shown >= 0 && a.lad.shown <= 1); topSeen = Math.min(topSeen, a.y) }
      if (Math.floor(a.i / W) === 60) break
    }
    if (laddered && Math.floor(a.i / W) === 60 && ev.some(e => e.type === "climbed")) climbed++
  }
  assert(climbed >= 6, "climb up by ladder (" + climbed + "/10)")
  // ladders off: never
  { const rnd = mk(3), a = Wl.newExplorer(F, s, home, cw, ch, rnd, 1); a.heading = 1; a.explore = 200
    for (let k = 0; k < 4000; k++) { Wl.stepExplorer(F, s, a, 0.033, { ...P(rnd), others: [], ladders: false }, [], home); assert(!a.lad, "no ladders when off") } }
  // skating: ice at cols 60-80 on the village row
  const s2 = D.rebuild(null, flat(W, H, [[80, 20, 150]]))
  for (let c = 60; c <= 80; c++) s2.ice[80 * W + c] = 1
  const rnd = mk(5), a = Wl.newExplorer(F, s2, home, cw, ch, rnd, 1)
  a.heading = 1; a.dir = 1; a.explore = 200
  let kneels = 0, last = "", onIceSkating = true, crossed = false
  for (let k = 0; k < 6000 && a.i % W < 100; k++) {
    Wl.stepExplorer(F, s2, a, 0.033, { ...P(rnd), others: [], ladders: false, skating: true }, [], home)
    if (a.mode === "skates" && last !== "skates") kneels++
    if (s2.ice[a.i] && a.mode === "walk" && !a.skates) onIceSkating = false
    if (a.i % W > 80) crossed = true
    last = a.mode
  }
  assert(crossed && kneels >= 2 && onIceSkating && !a.skates, "skates on for the ice and off after (" + kneels + ")")
}
// goals: explorers out together get different goals and opposite headings;
// each goal does what it says; explorers feed animals they meet
{
  const s = D.rebuild(null, flat(W, H, [[60, 10, 190], [50, 10, 190], [40, 10, 190], [30, 10, 190], [70, 10, 190], [80, 10, 190], [90, 10, 190]]))
  const home = { row: 60, c0: 80, c1: 120, doors: [100 * cw] }
  for (let seed = 1; seed <= 20; seed++) {
    const rnd = mk(seed), out = []
    for (let k = 0; k < 4; k++) out.push(Wl.newExplorer(F, s, home, cw, ch, rnd, k, out.slice()))
    assert.strictEqual(new Set(out.map(a => a.goal)).size, 4, "four different goals")
    assert(out[1].heading === -out[0].heading, "the second heads the other way")
  }
  const run = (goal, seed, others) => {
    const rnd = mk(seed), a = Wl.newExplorer(F, s, home, cw, ch, rnd, 1)
    a.goal = goal; a.explore = 9999
    let minRow = 99, maxRow = 0; const ev = []
    for (let k = 0; k < 3000 && !a.returning; k++) {
      Wl.stepExplorer(F, s, a, 0.033, { ...P(rnd), jumpUp: 12, others: others ? others(a) : [], ladders: true, skating: true, feed: true }, ev, home)
      const r = Math.floor(a.i / W); minRow = Math.min(minRow, r); maxRow = Math.max(maxRow, r)
    }
    return { a, minRow, maxRow, ev }
  }
  let up = 0, down = 0, far = 0
  for (let seed = 1; seed <= 10; seed++) {
    if (run("high", seed).minRow <= 40) up++
    if (run("low", seed).maxRow >= 80) down++
    const f = run("far", seed); if (f.a.returning) far++
  }
  assert(up >= 7, "high goes up (" + up + "/10)")
  assert(down >= 7, "low goes down (" + down + "/10)")
  assert(far >= 7, "far reaches an edge and turns for home (" + far + "/10)")
  // feeding: a reindeer and a penguin on the same line
  const deer = { x: 150 * cw, y: (61) * ch, mode: "walk", dir: -1, kind: "cow" }
  const pen = { x: 30 * cw, y: (61) * ch, mode: "idle", dir: 1, kind: "penguin" }
  const r = run("animals", 4, () => [{ x: deer.x, y: deer.y, kind: "deer", ref: deer }, { x: pen.x, y: pen.y, kind: "penguin", ref: pen }])
  const feeds = r.ev.filter(e => e.type === "feed")
  assert(feeds.length >= 1, "the animal-seeker feeds an animal (" + feeds.length + ")")
  assert(deer.fedFor > 0 || pen.fedFor > 0, "the animal was fed")
  if (deer.fedFor > 0) assert.strictEqual(deer.mode, "fed")
  // feeding off: waves instead
  const d2 = { x: 105 * cw, y: 61 * ch, mode: "walk", dir: -1, kind: "cow" }
  const rnd = mk(9), a = Wl.newExplorer(F, s, home, cw, ch, rnd, 1), ev = []
  for (let k = 0; k < 600; k++) Wl.stepExplorer(F, s, a, 0.033, { ...P(rnd), others: [{ x: d2.x, y: d2.y, kind: "deer", ref: d2 }], feed: false }, ev, home)
  assert(!ev.some(e => e.type === "feed"), "no feeding when it's off")
}
console.log("ok")
