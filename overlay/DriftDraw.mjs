// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Drift drawing for Terminal Snow, as an ES module so it can run in a
// WorkerScript thread (drawWorker.mjs) as well as in node tests.
//
// The main thread takes a compact `snapshot` of the snowy cells; `draw`
// turns it into SVG paths, one pair (fill, crest) per horizontal band of
// rows. Depths are quantised, and a band whose quantised content hasn't
// changed is skipped, so slow melt or a flake landing elsewhere doesn't make
// the whole drift layer re-triangulate.

export const QUANTUM = 0.25   // px of depth; smaller changes aren't drawn
export const BAND_ROWS = 16   // rows of cells per drawing band

// Snowy cells of a drift state, flat: [i, depthQ, nbL, nbR, surf, ...].
// depthQ is depth in QUANTUM steps (integer).
export function snapshot(s, minDepth) {
  const min = minDepth || 0.05, out = []
  if (!s) return { w: 0, h: 0, cells: out }
  const act = s.active
  for (let k = 0; k < act.length; k++) {
    const i = act[k], d = s.depth[i]
    if (!(d > min)) continue
    out.push(i, Math.round(d / QUANTUM), s.nbL[i], s.nbR[i], s.surf ? s.surf[i] : 0)
  }
  return { w: s.w, h: s.h, cells: out }
}

// Chains from a snapshot: lists of { i, col, base, depth, nbL, nbR, surf },
// walking right along nbR through snowy cells, as the physics does.
function chainsOf(snap) {
  const w = snap.w, c = snap.cells, byIdx = new Map(), order = []
  for (let k = 0; k < c.length; k += 5) {
    const i = c[k]
    if (c[k + 1] <= 0) continue
    byIdx.set(i, k); order.push(i)
  }
  order.sort((a, b) => (a % w) - (b % w) || a - b)
  const seen = new Set(), out = []
  for (const start of order) {
    if (seen.has(start)) continue
    const chain = []
    let i = start
    while (i >= 0 && !seen.has(i) && byIdx.has(i)) {
      seen.add(i)
      const k = byIdx.get(i), col = i % w
      chain.push({ i, col, base: (i - col) / w + 1, depth: c[k + 1] * QUANTUM, q: c[k + 1], nbL: c[k + 2], nbR: c[k + 3], surf: c[k + 4] })
      i = c[k + 3]
    }
    out.push(chain)
  }
  return out
}

// One decimal, without toFixed (much cheaper in V4).
function f(v) { return Math.round(v * 10) / 10 }
function P(x, y) { return f(x) + " " + f(y) }
const K = 0.5523 // cubic quarter-ellipse

// SVG for one chain: { fill, crest } (crest "" when shallower than crestMin).
//  - the crest is a smooth curve through every cell's top;
//  - where the ledge really ends (no neighbour), the snow rounds over in a
//    quarter-ellipse that starts inside the edge (wider for deeper snow),
//    juts a little past it, hangs a lip just below the edge and tucks back
//    under to the corner;
//  - where the snow just stops on a continuing ledge, it tapers down;
//  - cells with an exact support line (`surf`, e.g. a roof slope) sit on it,
//    so the underside follows the slope instead of stepping row by row.
export function chainPath(c, cw, ch, crestMin) {
  const n = c.length
  if (n === 1 && c[0].depth < 0.6) return null // invisible specks
  const X = [], Y = [], T = [], sloped = []
  for (let k = 0; k < n; k++) {
    const sv = c[k].surf
    X.push((c[k].col + 0.5) * cw)
    Y.push(sv > 0 ? sv : c[k].base * ch)
    T.push(Y[k] - c[k].depth)
    sloped.push(sv > 0)
  }
  const slopeAt = (a, b) => sloped[a] && sloped[b] && X[b] !== X[a] ? (Y[b] - Y[a]) / (X[b] - X[a]) : 0
  // Crest height at any x, between cell centres.
  const topAt = (x) => {
    if (x <= X[0]) return T[0]
    for (let q = 0; q < n - 1; q++) if (x <= X[q + 1]) { const u = (x - X[q]) / (X[q + 1] - X[q]); return T[q] + (T[q + 1] - T[q]) * u }
    return T[n - 1]
  }
  const sL = n > 1 ? slopeAt(0, 1) : 0, sR = n > 1 ? slopeAt(n - 2, n - 1) : 0
  const x0 = c[0].col * cw, y0 = Y[0] - sL * (X[0] - x0)
  const ex = (c[n - 1].col + 1) * cw, ey = Y[n - 1] + sR * (ex - X[n - 1])
  const openL = c[0].nbL < 0, openR = c[n - 1].nbR < 0
  const span = ex - x0
  const end = (d) => ({ o: Math.min(cw * 0.8, cw * 0.15 + d * 0.3), droop: Math.min(ch * 0.45, d * 0.28),
                        rin: Math.min(Math.max(cw * 0.5, d * 0.9), cw * 2.5, span * (openL && openR ? 0.5 : 0.9)) })
  const dL = c[0].depth, dR = c[n - 1].depth
  const eL = end(dL), eR = end(dR)

  // Crest vertices between the shoulders.
  const ax = openL ? x0 + eL.rin : x0 - cw * 0.5
  const bx = openR ? ex - eR.rin : ex + cw * 0.5
  const verts = []
  if (openL) verts.push([ax, topAt(ax)])
  else verts.push([X[0], T[0]])
  for (let k = 0; k < n; k++) if (X[k] > verts[0][0] + 0.5 && X[k] < (openR ? bx : X[n - 1]) - 0.5) verts.push([X[k], T[k]])
  if (openR) verts.push([bx, topAt(bx)])
  else if (n > 1 || openL) verts.push([X[n - 1], T[n - 1]])
  let mids = ""
  for (let v = 1; v < verts.length - 1; v++)
    mids += "Q" + P(verts[v][0], verts[v][1]) + " " + P((verts[v][0] + verts[v + 1][0]) / 2, (verts[v][1] + verts[v + 1][1]) / 2)
  const vl = verts[verts.length - 1]
  if (verts.length > 1) mids += "L" + P(vl[0], vl[1])
  const A = verts[0], B = vl

  // Left end.
  let start, crestStart, head
  if (openL) {
    const lx = x0 - eL.o, ly = y0 - dL * 0.2 - sL * eL.o, ry = Math.max(1, ly - A[1])
    start = "M" + P(x0, y0) + "Q" + P(x0, y0 + eL.droop) + " " + P(x0 - eL.o * 0.45, y0 + eL.droop)
    crestStart = "M" + P(x0 - eL.o * 0.45, y0 + eL.droop)
    head = "Q" + P(lx, y0 + eL.droop) + " " + P(lx, ly)
      + "C" + P(lx, ly - ry * K) + " " + P(A[0] - (A[0] - lx) * K, A[1] - (A[0] - lx) * K * sL) + " " + P(A[0], A[1])
  } else {
    start = "M" + P(x0 - cw * 0.5, y0); crestStart = start
    head = "Q" + P(x0 - cw * 0.1, A[1]) + " " + P(A[0], A[1])
  }
  // Right end.
  let tail, after
  if (openR) {
    const rx = ex + eR.o, rY = ey - dR * 0.2 + sR * eR.o, ry2 = Math.max(1, rY - B[1])
    tail = "C" + P(B[0] + (rx - B[0]) * K, B[1] + (rx - B[0]) * K * sR) + " " + P(rx, rY - ry2 * K) + " " + P(rx, rY)
      + "Q" + P(rx, ey + eR.droop) + " " + P(ex + eR.o * 0.45, ey + eR.droop)
    after = "Q" + P(ex, ey + eR.droop) + " " + P(ex, ey)
  } else {
    tail = "Q" + P(ex + cw * 0.1, B[1]) + " " + P(ex + cw * 0.5, ey)
    after = "L" + P(ex, ey)
  }
  let deepest = 0
  for (let q = 0; q < n; q++) deepest = Math.max(deepest, c[q].depth)
  // Underside, right to left: along sloped supports, stepping between rows
  // at cell edges on flat ones.
  let bottom = after
  for (let m = n - 1; m >= 0; m--) {
    if (sloped[m]) { bottom += "L" + P(X[m], Y[m]); continue }
    bottom += "L" + P(Math.min((c[m].col + 1) * cw, ex), Y[m]) + "L" + P(c[m].col * cw, Y[m])
  }
  bottom += "L" + P(x0, y0) + "Z"
  return { fill: start + head + mids + tail + bottom, crest: deepest >= crestMin ? crestStart + head + mids + tail : "" }
}

// Draw a snapshot into bands. `cache` (an object kept between calls) holds
// each band's signature and paths. Returns { bands: [{ b, fill, crest }],
// count } with only the bands that changed since the last call.
export function draw(snap, cw, ch, cache, opts) {
  opts = opts || {}
  const crestMin = opts.crestMin === undefined ? 2 : opts.crestMin
  const rows = opts.bandRows || BAND_ROWS
  const geomKey = cw + "x" + ch + "/" + snap.w + "x" + snap.h
  if (cache.geomKey !== geomKey) { cache.sig = cache.sig || {}; for (const b in cache.sig) if (cache.sig[b] !== "") cache.sig[b] = "!"; cache.geomKey = geomKey }
  cache.sig = cache.sig || {}
  const groups = {}
  for (const chain of chainsOf(snap)) {
    const b = Math.floor((chain[0].base - 1) / rows)
    ;(groups[b] || (groups[b] = [])).push(chain)
  }
  const changed = []
  // Bands with snow: rebuild when their quantised content differs.
  for (const b in groups) {
    let sig = ""
    for (const chain of groups[b]) {
      sig += chain[0].i + ":" + (chain[0].nbL < 0 ? "o" : "") + (chain[chain.length - 1].nbR < 0 ? "o" : "")
      for (const c of chain) sig += "," + c.q + (c.surf > 0 ? "s" + c.surf : "")
      sig += ";"
    }
    if (cache.sig[b] === sig) continue
    cache.sig[b] = sig
    let fill = "", crest = ""
    for (const chain of groups[b]) {
      const p = chainPath(chain, cw, ch, crestMin)
      if (!p) continue
      fill += p.fill; crest += p.crest
    }
    changed.push({ b: Number(b), fill, crest })
  }
  // Bands that lost all their snow.
  for (const b in cache.sig) {
    if (groups[b] || cache.sig[b] === "") continue
    cache.sig[b] = ""
    changed.push({ b: Number(b), fill: "", crest: "" })
  }
  return { bands: changed, count: Math.ceil(snap.h / rows) }
}

// Everything in one go (tests, benchmarks): { fill, crest }.
export function paths(s, cw, ch, opts) {
  const r = draw(snapshot(s, 0.05), cw, ch, {}, opts)
  r.bands.sort((a, b) => a.b - b.b)
  return { fill: r.bands.map(x => x.fill).join(""), crest: r.bands.map(x => x.crest).join("") }
}
