// Run: node tests/drift.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const src = fs.readFileSync(path.join(__dirname, "..", "overlay", "Drift.js"), "utf8").replace(/^\.pragma library\s*/, "")
const DD = new Function(src + "; return { rebuild }")()
const D = new Function(src + "; return { rebuild: null, baseBelow, deposit, hitsDrift, step, runs, indexTall, isLedge, blow, chains, avalanches, takeSpill }")()

// Same structure ledges.py emits, built from a mask, so tests read naturally.
function structure(L) {
  const { w, h, mask } = L, n = w * h, isBase = new Uint8Array(n), bases = [], nbL = [], nbR = []
  for (let i = 0; i < n; i++) if (mask[i] && !(i + w < n && mask[i + w])) { isBase[i] = 1; bases.push(i) }
  for (const i of bases) {
    const x = i % w, y = (i - x) / w
    for (const [side, out] of [[-1, nbL], [1, nbR]]) {
      let f = -1; const nx = x + side
      if (nx >= 0 && nx < w) for (const o of [0, -1, 1, -2, 2]) { const ny = y + o; if (ny >= 0 && ny < h && isBase[ny * w + nx]) { f = ny * w + nx; break } }
      out.push(f)
    }
  }
  return { w, h, bases, nbL, nbR }
}
const rebuildRaw = (prev, L) => DD.rebuild(prev, L.bases ? L : structure(L))

D.rebuild = rebuildRaw

// 10x4 grid; ledge two rows tall (rows 1-2) over columns 2..7.
function ledges(cols, rows) {
  const w = 10, h = 4, mask = new Uint8Array(w * h)
  for (const y of rows) for (const x of cols) mask[y * w + x] = 1
  return { w, h, mask }
}
const L = ledges([2, 3, 4, 5, 6, 7], [1, 2])
let s = D.rebuild(null, L)
assert.strictEqual(s.bases.length, 6, "only the lowest row are bases")
assert.strictEqual(D.baseBelow(s, 4, 1), 2 * 10 + 4, "upper ledge cell resolves to its base")
assert.strictEqual(D.baseBelow(s, 0, 1), -1)
assert(D.isLedge(s, 4, 1) && D.isLedge(s, 4, 2) && !D.isLedge(s, 4, 0) && !D.isLedge(s, 0, 2))

// deposit + cap
for (let i = 0; i < 50; i++) D.deposit(s, 4, 1, 1, 0, 12)
assert.strictEqual(s.depth[24], 12, "capped at maxDepth")

// relaxation spreads into a mound, never steeper than repose
const P = { dt: 0.1, cellW: 4, cellH: 4, repose: 2, melt: 0, wind: 0, maxDepth: 12 }
for (let i = 0; i < 200; i++) D.step(s, P)
const row = [2, 3, 4, 5, 6, 7].map(x => s.depth[20 + x])
for (let i = 1; i < row.length; i++) assert(Math.abs(row[i] - row[i - 1]) <= 2.0001, "slope " + row)
assert(row[2] > row[0], "peak stays near where it fell " + row)

// wind leans the drift downwind
let a = D.rebuild(null, L), b = D.rebuild(null, L)
for (let i = 0; i < 30; i++) { D.deposit(a, 4, 2, 1, 0, 20); D.deposit(b, 4, 2, 1, 1, 20) }
for (let i = 0; i < 200; i++) { D.step(a, P); D.step(b, Object.assign({}, P, { wind: 1, maxDepth: 20 })) }
const mass = (st, xs) => xs.reduce((t, x) => t + st.depth[20 + x], 0)
assert(mass(b, [5, 6, 7]) > mass(a, [5, 6, 7]), "more snow downwind with wind")
const peak = st => [2,3,4,5,6,7].reduce((m, x) => st.depth[20 + x] > st.depth[20 + m] ? x : m, 2)
assert(peak(b) > peak(a), "drift crest moves downwind")
assert(Math.abs(mass(a, [2,3,4,5,6,7]) + 0 - mass(b, [2,3,4,5,6,7])) < 30, "wind does not delete snow wholesale")

// melt removes everything eventually and clears the active list
for (let i = 0; i < 400; i++) D.step(s, Object.assign({}, P, { melt: 5 }))
assert.strictEqual(s.active.length, 0)

// rebuild keeps depth on bases that survive, drops the rest
let k = D.rebuild(null, L); D.deposit(k, 3, 2, 5, 0, 12); D.deposit(k, 6, 2, 5, 0, 12)
k = D.rebuild(k, ledges([2, 3, 4], [1, 2]))
assert.strictEqual(k.depth[23], 5); assert.strictEqual(k.depth[26], 0); assert.strictEqual(k.active.length, 1)

// rebuild hands back snow whose ledge vanished, as orphans
{
  let o = D.rebuild(null, L); D.deposit(o, 6, 2, 4, 0, 12)
  o = D.rebuild(o, ledges([2, 3, 4], [1, 2]))
  assert.deepStrictEqual(o.orphans, [{ col: 6, row: 2, depth: 4 }])
}

// hitsDrift: only tall drifts, and only across their top
let t = D.rebuild(null, L); t.depth[24] = 10; t.active = [24]; t.activeFlag[24] = 1
const ch = 4; D.indexTall(t, ch) // row 2 bottom = 12px, top = 2px
assert.strictEqual(D.hitsDrift(t, 4, 0, 3, ch), 24)
assert.strictEqual(D.hitsDrift(t, 4, 0, 1, ch), -1)
assert.strictEqual(D.hitsDrift(t, 5, 0, 3, ch), -1)

// snow flows across a step between letters of different heights
{
  const w = 6, h = 6, mask = new Uint8Array(w * h)
  for (const x of [0, 1, 2]) mask[1 * w + x] = 1      // tall letters: ledge row 1
  for (const x of [3, 4, 5]) mask[3 * w + x] = 1      // short letters: ledge row 3
  const st = D.rebuild(null, { w, h, mask })
  assert.strictEqual(st.nbR[1 * w + 2], 3 * w + 3, "a step of two rows still connects")
}
{
  const w = 6, h = 6, mask = new Uint8Array(w * h)
  for (const x of [0, 1, 2]) mask[2 * w + x] = 1
  for (const x of [3, 4, 5]) mask[3 * w + x] = 1
  const st = D.rebuild(null, { w, h, mask })
  assert.strictEqual(st.nbR[2 * w + 2], 3 * w + 3, "neighbour one row down")
  for (let i = 0; i < 40; i++) D.deposit(st, 1, 2, 1, 0, 12)
  for (let i = 0; i < 300; i++) D.step(st, P)
  assert(st.depth[3 * w + 4] > 0, "snow reached the lower letters")
}

// snow blower clears near the cursor only, and reports what it threw
{
  const bl = D.rebuild(null, L)
  for (const x of [2, 3, 4, 5, 6, 7]) { bl.depth[20 + x] = 6; bl.active.push(20 + x); bl.activeFlag[20 + x] = 1 }
  let thrown = []
  for (let i = 0; i < 30; i++) thrown = thrown.concat(D.blow(bl, 2.5 * 4, 10, 6, 60, 0.033, 4, 4))
  assert.strictEqual(bl.depth[22], 0, "under the cursor is cleared")
  assert.strictEqual(bl.depth[27], 6, "far away is untouched")
  const total = thrown.reduce((t, o) => t + o.amount, 0)
  assert(total > 5.9 && total < 12.1, "thrown amount matches removed " + total)
  assert.deepStrictEqual(D.blow(null, 0, 0, 5, 1, 1, 4, 4), [])
}

// chains join drifts that step between rows into one shape
{
  const w = 6, h = 6, mask = new Uint8Array(w * h)
  for (const x of [0, 1, 2]) mask[2 * w + x] = 1
  for (const x of [3, 4]) mask[3 * w + x] = 1
  mask[5 * w + 5] = 1 // 2+ rows away from (4,3)? it's 2 rows: still linked
  const st = D.rebuild(null, { w, h, mask })
  for (const i of [2*w+0, 2*w+1, 2*w+2, 3*w+3, 3*w+4]) { st.depth[i] = 3; st.active.push(i); st.activeFlag[i] = 1 }
  const ch = D.chains(st)
  assert.strictEqual(ch.length, 1, "one continuous drift across the step")
  assert.deepStrictEqual(ch[0].map(c => [c.col, c.base]), [[0,3],[1,3],[2,3],[3,4],[4,4]])
  st.depth[2*w+2] = 0
  assert.strictEqual(D.chains(st).length, 2, "a bare cell splits it")
}

// avalanches slide toward the end and pour off it; snow is conserved
{
  const av = D.rebuild(null, L)
  for (const [x, dd] of [[2, 3], [3, 6], [4, 9], [5, 10], [6, 7], [7, 4]]) { av.depth[20 + x] = dd; av.active.push(20 + x); av.activeFlag[20 + x] = 1 }
  const sum = () => [2,3,4,5,6,7].reduce((t, x) => t + av.depth[20 + x], 0)
  assert.deepStrictEqual(D.avalanches(av, 12, 0), [], "not full yet")
  const before = sum()
  const slid = D.avalanches(av, 10, 0)
  assert.strictEqual(slid.length, 1); assert.strictEqual(slid[0].dir, 1, "peak right of centre slides right")
  assert.strictEqual(D.avalanches(av, 10, 0).length, 0, "no second slide while sliding")
  let spilled = 0
  const NP = { dt: 0.066, cellW: 4, cellH: 4, repose: 2.4, melt: 0, wind: 0, maxDepth: 10 }
  for (let i = 0; i < 60; i++) {
    D.step(av, NP)
    for (const sp of D.takeSpill(av)) { assert.strictEqual(sp.dir, 1); assert.strictEqual(sp.col, 7, "pours off the right end"); spilled += sp.amount }
  }
  assert(spilled > before * 0.8, "most of it poured off " + spilled)
  assert(Math.abs(before - sum() - spilled) < 0.4, "snow conserved (bar specks under 0.05 swept up) " + (before - sum() - spilled))
  assert.strictEqual(av.slides.length, 0, "slide finished")
}

// avalanches go downhill, whatever the wind or the nearer end says
{
  const w = 20, h = 10, mask = new Uint8Array(w * h)
  for (let x = 2; x <= 7; x++) mask[3 * w + x] = 1   // high ledge (row 3)
  for (let x = 8; x <= 15; x++) mask[5 * w + x] = 1  // lower ledge (row 5), 2 rows down: linked
  const st = D.rebuild(null, { w, h, mask })
  for (let x = 2; x <= 7; x++) { const i = 3 * w + x; st.depth[i] = x === 3 ? 10 : 6; st.active.push(i); st.activeFlag[i] = 1 }
  const slid = D.avalanches(st, 10, -1) // peak near the left end, wind blowing left
  assert.strictEqual(slid.length, 1); assert.strictEqual(slid[0].dir, 1, "slides right, down the step")
  let spilledLeft = 0, spilledRight = 0
  for (let i = 0; i < 80; i++) {
    D.step(st, { dt: 0.066, cellW: 4, cellH: 4, repose: 2.4, melt: 0, wind: 0, maxDepth: 10 })
    for (const sp of D.takeSpill(st)) { if (sp.dir < 0) spilledLeft += sp.amount; else spilledRight += sp.amount }
  }
  assert(spilledRight > 5, "poured off the low right end " + spilledRight)
}
{
  // a step UP in the middle stops a shallow slide
  const w = 20, h = 10, mask = new Uint8Array(w * h)
  for (let x = 2; x <= 7; x++) mask[5 * w + x] = 1
  for (let x = 8; x <= 12; x++) mask[3 * w + x] = 1   // 2 rows higher
  for (let x = 13; x <= 18; x++) mask[6 * w + x] = 1  // then lower again
  const st = D.rebuild(null, { w, h, mask })
  // flat-ish left part, peak in the middle of it; downhill end is the far right (row 6)
  for (let x = 2; x <= 7; x++) { const i = 5 * w + x; st.depth[i] = x === 5 ? 6 : 3; st.active.push(i); st.activeFlag[i] = 1 }
  const before = [2,3,4,5,6,7].reduce((t, x) => t + st.depth[5 * w + x], 0)
  D.avalanches(st, 6, 0)
  let right = 0
  for (let i = 0; i < 80; i++) {
    D.step(st, { dt: 0.066, cellW: 4, cellH: 4, repose: 2.4, melt: 0, wind: 0, maxDepth: 6 })
    for (const sp of D.takeSpill(st)) if (sp.dir > 0) right += sp.amount
  }
  const onHigh = [8,9,10,11,12].reduce((t, x) => t + st.depth[3 * w + x], 0)
  assert(onHigh < 1.5, "barely any snow climbed onto the higher ledge " + onHigh)
}

// slumping off a ledge end spills instead of vanishing
{
  const sp = D.rebuild(null, L); sp.depth[27] = 10; sp.active.push(27); sp.activeFlag[27] = 1
  D.step(sp, { dt: 0.25, cellW: 4, cellH: 4, repose: 2.4, melt: 0, wind: 0, maxDepth: 10 })
  const out = D.takeSpill(sp)
  assert(out.some(o => o.col === 7 && o.dir === 1 && o.amount > 0), "spilled off the right end")
}

// runs for drawing
let r = D.rebuild(null, L); D.deposit(r, 2, 2, 1, 0, 9); D.deposit(r, 3, 2, 2, 0, 9); D.deposit(r, 6, 2, 3, 0, 9)
assert.deepStrictEqual(D.runs(r), [{ row: 2, x0: 2, depths: [1, 2] }, { row: 2, x0: 6, depths: [3] }])
console.log("ok")
