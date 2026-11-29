// Run: node tests/paths.test.js
// Drift drawing: flattens the SVG into polygons and checks the shapes.
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const D0 = load("Drift.js", "rebuild")
const DD = require("../overlay/DriftDraw.mjs")
const D = { rebuild: D0.rebuild, paths: DD.paths }
const V = load("Village.js", "layout, cells, mergeCells")

// Absolute M/L/Q/C/Z -> list of polygons.
function polys(d) {
  const out = []; let cur = null, x = 0, y = 0
  const re = /([MLQCZ])([^MLQCZ]*)/g; let m
  while ((m = re.exec(d))) {
    const a = m[2].trim() ? m[2].trim().split(/[\s,]+/).map(Number) : []
    a.forEach(v => assert(Number.isFinite(v), "number in path"))
    if (m[1] === "M") { cur = [[a[0], a[1]]]; out.push(cur); x = a[0]; y = a[1] }
    else if (m[1] === "L") { cur.push([a[0], a[1]]); x = a[0]; y = a[1] }
    else if (m[1] === "Q") { for (let t = 0.1; t <= 1.0001; t += 0.1) { const u = 1 - t; cur.push([u*u*x + 2*u*t*a[0] + t*t*a[2], u*u*y + 2*u*t*a[1] + t*t*a[3]]) } x = a[2]; y = a[3] }
    else if (m[1] === "C") { for (let t = 0.1; t <= 1.0001; t += 0.1) { const u = 1 - t; cur.push([u*u*u*x + 3*u*u*t*a[0] + 3*u*t*t*a[2] + t*t*t*a[4], u*u*u*y + 3*u*u*t*a[1] + 3*u*t*t*a[3] + t*t*t*a[5]]) } x = a[4]; y = a[5] }
  }
  return out
}
function inside(ps, px, py) {
  let c = false
  for (const p of ps) for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j]
    if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) c = !c
  }
  return c
}
// Vertical extent of snow at x: [top, bottom] or null.
function column(ps, x, y0, y1) {
  let top = null, bot = null
  for (let y = y0; y <= y1; y += 0.25) if (inside(ps, x, y)) { if (top === null) top = y; bot = y }
  return top === null ? null : [top, bot]
}

const w = 60, h = 30, cw = 8, ch = 16
function ledge(rows) {
  const bases = [], nbL = [], nbR = []
  for (const [row, c0, c1] of rows) for (let c = c0; c <= c1; c++) { bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1) }
  return { w, h, bases, nbL, nbR }
}

// 1. A deep drift on a ledge that really ends at both sides: rounded cornice,
//    small lip below the edge, never a block.
{
  const S = D.rebuild(null, ledge([[10, 10, 20]]))
  for (let c = 10; c <= 20; c++) { S.depth[10 * w + c] = 24; S.active.push(10 * w + c) }
  const out = D.paths(S, cw, ch), ps = polys(out.fill)
  const line = 11 * ch, ex = 21 * cw
  const mid = column(ps, 15.5 * cw, 0, 400)
  assert(mid && Math.abs(mid[0] - (line - 24)) < 1.5 && Math.abs(mid[1] - line) < 0.6, "mid column: " + mid)
  const o = Math.min(cw * 0.8, cw * 0.15 + 24 * 0.3), droop = Math.min(ch * 0.45, 24 * 0.28)
  const lipCol = column(ps, ex + o * 0.85, 0, 400)
  assert(lipCol, "overhangs the edge")
  assert(lipCol[1] - lipCol[0] < (mid[1] - mid[0]) * 0.75, "rounded off, not a block: " + lipCol)
  assert(lipCol[1] <= line + droop + 0.5 && lipCol[1] > line, "lip hangs a little below the edge")
  assert(!column(ps, ex + o + 1, 0, 400), "nothing past the lip")
  // mirror on the left
  const left = column(ps, 10 * cw - o * 0.85, 0, 400)
  assert(left && Math.abs(left[0] - lipCol[0]) < 1 && Math.abs(left[1] - lipCol[1]) < 1, "left matches right")
  assert(out.crest.length > 0, "deep drift gets a crest")
}

// 2. Snow that stops partway along a continuing ledge tapers onto it and
//    never hangs below the ledge line.
{
  const S = D.rebuild(null, ledge([[10, 5, 40]]))
  for (let c = 15; c <= 25; c++) { S.depth[10 * w + c] = 12; S.active.push(10 * w + c) }
  const ps = polys(D.paths(S, cw, ch).fill), line = 11 * ch
  for (let x = 10 * cw; x <= 30 * cw; x += 1) { const col = column(ps, x, 0, 400); if (col) assert(col[1] <= line + 0.3, "below a continuing ledge at x=" + x) }
  assert(!column(ps, 26.6 * cw, 0, 400), "taper ends within half a cell")
}

// 3. Thin dusting: no crest outline, still a body, still rounded.
{
  const S = D.rebuild(null, ledge([[10, 10, 14]]))
  for (let c = 10; c <= 14; c++) { S.depth[10 * w + c] = 1.2; S.active.push(10 * w + c) }
  const out = D.paths(S, cw, ch)
  assert(out.fill.length > 0 && out.crest === "")
  const col = column(polys(out.fill), 15 * cw + 0.5, 0, 400)
  assert(!col || col[1] - col[0] <= 1.5, "thin lip")
}

// 4. Roofs: snow sits on the real slope, not on row steps.
{
  const W = 160, H = 60, site = { row: 50, c0: 0, c1: 159 }
  const hs = V.layout(site, 1, 3)[0]
  const cells = V.cells(hs, W, H, cw, ch)
  const L = V.mergeCells({ w: W, h: H, bases: [], nbL: [], nbR: [] }, cells, 0, 0)
  const S = D.rebuild(null, L)
    for (const c of cells) { S.depth[c.i] = 6; S.active.push(c.i) }
  const ps = polys(D.paths(S, cw, ch).fill)
  let checked = 0
  for (const c of cells) {
    const col = c.i % W, x = (col + 0.5) * cw
    const sc = column(ps, x, c.surf - 40, c.surf + 20)
    assert(sc, "snow over cell " + col)
    // underside within half a px of the roof line, never a row step below it
    if (c.nbL >= 0 && c.nbR >= 0) { assert(Math.abs(sc[1] - c.surf) < 1.0, "underside on the slope at col " + col + ": " + sc[1] + " vs " + c.surf); checked++ }
  }
  assert(checked > 10, "checked roof cells: " + checked)
}
// 5. Bands: a second draw with nothing changed sends nothing; a change in
//    one band sends only that band; a band that empties is cleared.
{
  const S = D.rebuild(null, ledge([[2, 5, 20], [25, 5, 20]]))
  for (const r of [2, 25]) for (let c = 5; c <= 20; c++) { S.depth[r * w + c] = 8; S.active.push(r * w + c) }
  const cache = {}
  const a = DD.draw(DD.snapshot(S), cw, ch, cache)
  assert.strictEqual(a.bands.length, 2, "two bands drawn")
  assert.strictEqual(DD.draw(DD.snapshot(S), cw, ch, cache).bands.length, 0, "unchanged: nothing sent")
  S.depth[2 * w + 10] += DD.QUANTUM * 0.3
  assert.strictEqual(DD.draw(DD.snapshot(S), cw, ch, cache).bands.length, 0, "sub-quantum change: nothing sent")
  S.depth[2 * w + 10] += 2
  const c = DD.draw(DD.snapshot(S), cw, ch, cache)
  assert.deepStrictEqual(c.bands.map(x => x.b), [0], "only the band that changed")
  for (let col = 5; col <= 20; col++) S.depth[25 * w + col] = 0
  S.active = S.active.filter(i => S.depth[i] > 0)
  const e = DD.draw(DD.snapshot(S), cw, ch, cache)
  assert(e.bands.length === 1 && e.bands[0].fill === "" && e.bands[0].b === Math.floor(25 / DD.BAND_ROWS), "emptied band cleared")
  // a geometry change redraws everything
  assert.strictEqual(DD.draw(DD.snapshot(S), cw * 2, ch, cache).bands.length, 1)
}
console.log("ok")
