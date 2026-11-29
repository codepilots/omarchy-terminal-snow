// Run: node tests/fauna.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const F = load("Fauna.js", "walkable, spawnCell, findJump, placeMoss, newDeer, stepDeer, growMoss, mossBlobs, surfaceY, clearMoss")
const D = load("Drift.js", "rebuild")

const w = 100, h = 40, cw = 4, ch = 4
function ledges(rows) {
  const bases = [], nbL = [], nbR = []
  for (const [row, c0, c1] of rows) for (let c = c0; c <= c1; c++) {
    bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1)
  }
  return { w, h, bases, nbL, nbR }
}
let seed = 3; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
const P = { cw, ch, speed: 13, random: rnd, width: w * cw, height: h * ch }

// two ledges with a gap of 6 cells on the same row, and one far away
const s = D.rebuild(null, ledges([[20, 5, 30], [20, 37, 60], [5, 80, 95]]))
assert(F.walkable(s, 20 * w + 10) && !F.walkable(s, 20 * w + 33))
assert.strictEqual(F.findJump(s, 20 * w + 30, 1, () => 0.5, false) % w, 37, "jumps the gap to the next ledge")
assert.strictEqual(F.findJump(s, 20 * w + 5, -1, () => 0.5, false), -1, "nothing in reach to the left")

// a deer walks, reaches the end, and jumps (or turns), never leaving ground
const d = F.newDeer(s, 20 * w + 25, cw, ch, rnd, 1)
d.mode = "walk"; d.dir = 1; d.hunger = 0
let jumped = false, landedOnOther = false
const events = []
for (let t = 0; t < 900; t++) {
  F.stepDeer(s, d, [], 0.033, P, events)
  if (d.mode === "jump") jumped = true
  if (d.mode !== "jump" && d.mode !== "fall") assert(F.walkable(s, d.i), "always on walkable ground")
  if (d.i % w >= 37 && Math.floor(d.i / w) === 20) landedOnOther = true
}
assert(jumped && landedOnOther, "crossed the gap by jumping")
assert(events.some(e => e.type === "land"))

// ground vanishing makes it fall to a ledge below
const s2 = D.rebuild(null, ledges([[10, 5, 40], [25, 0, 99]]))
const d2 = F.newDeer(s2, 10 * w + 20, cw, ch, rnd, 2); d2.mode = "walk"
const s3 = D.rebuild(s2, ledges([[25, 0, 99]]))
for (let t = 0; t < 60; t++) F.stepDeer(s3, d2, [], 0.033, P, [])
assert.strictEqual(Math.floor(d2.i / w), 25, "fell onto the lower ledge")
assert(d2.mode !== "fall")

// hungry deer find moss on their ledge, graze it, and it regrows
const s4 = D.rebuild(null, ledges([[20, 0, 99]]))
const moss = F.placeMoss(s4, [], 1, rnd)
assert.strictEqual(moss.length, 1)
const d4 = F.newDeer(s4, 20 * w + 50, cw, ch, rnd, 3); d4.mode = "walk"; d4.hunger = 0.9
const start = moss[0].amount
let ate = false, digs = 0
for (let t = 0; t < 2000 && !ate; t++) {
  const ev = []
  F.stepDeer(s4, d4, moss, 0.033, P, ev)
  digs += ev.filter(e => e.type === "dig").length
  if (d4.mode === "eat") ate = true
}
assert(ate, "found the moss")
for (let t = 0; t < 60; t++) F.stepDeer(s4, d4, moss, 0.033, P, [])
assert(moss[0].amount < start, "ate some")
const eaten = moss[0].amount; F.growMoss(moss, 10); assert(moss[0].amount > eaten, "regrows")

// walks on top of the snow
s4.depth[20 * w + 10] = 6
assert.strictEqual(F.surfaceY(s4, 20 * w + 10, ch), 21 * ch - 6)

// tree branches are not walkable
const tl = ledges([[20, 0, 99]]); tl.grip = tl.bases.map((b, k) => k < 10 ? 5 : 0)
const st = D.rebuild(null, tl)
assert(!F.walkable(st, 20 * w + 3) && F.walkable(st, 20 * w + 50))

assert.strictEqual(F.mossBlobs(s4, moss[0], cw, ch).length, 10)
assert(F.mossBlobs(s4, moss[0], cw, ch)[0].shadow, "shadow first")
// snow is kept off the moss
const mi = moss[0].i
s4.depth[mi] = 8; s4.depth[mi + 2] = 8; s4.depth[mi + 6] = 8
for (let k = 0; k < 5; k++) F.clearMoss(s4, moss, 0.6)
assert(s4.depth[mi] < 0.1 && s4.depth[mi + 2] < 0.1, "cleared round the patch")
assert.strictEqual(s4.depth[mi + 6], 8, "snow further off untouched")
// calves stay near their mother
{
  const sc = D.rebuild(null, ledges([[20, 0, 99]]))
  const mum = F.newDeer(sc, 20 * w + 20, cw, ch, rnd, 10, "cow"); mum.mode = "walk"; mum.hunger = 0
  const calf = F.newDeer(sc, 20 * w + 80, cw, ch, rnd, 11, "calf", mum); calf.mode = "walk"; calf.hunger = 0
  let maxLate = 0
  for (let t = 0; t < 1500; t++) {
    F.stepDeer(sc, mum, [], 0.033, P, []); F.stepDeer(sc, calf, [], 0.033, P, [])
    if (t > 600) maxLate = Math.max(maxLate, Math.abs(mum.x - calf.x) / cw)
  }
  assert(maxLate < 20, "calf caught up and stays close: " + maxLate.toFixed(1) + " cells")
  assert.strictEqual(calf.kind, "calf"); assert.strictEqual(mum.kind, "cow")
}
console.log("ok")
