.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Christmas trees and forests for Terminal Snow. Trees stand on ledges that have clear
// space above them (so they never cover the line of text above), and each
// tier's sloping top becomes a run of extra "ledge" cells merged into the
// drift structure, with grip so snow clings to the branches and a small cap
// so trees aren't buried. Pure JS so tests run under node.

var SIZES = { small: 2, medium: 3, large: 4 }
var SCALES = { small: 0.75, medium: 1, large: 1.35 }

function tiersFor(size) { return SIZES[size] || 3 }

// Tree models. Widths/heights are in cells (times the tree's scale):
// n tiers from the bottom, half-width wBottom..wTop, tiers `step` apart,
// each `tierH` tall; `droop` hangs the branch tips; `lean` wobbles tiers
// sideways; `jitter` varies tier widths.
var MODELS = {
  fir:     { n: 6, wBottom: 3.6, wTop: 0.9, step: 1.25, tierH: 2.6, trunk: 1.0, trunkW: 0.9, droop: 0.5, lean: 0,   jitter: 0.10, greens: ["#1f5a36", "#235f3a", "#1b4f30", "#26633d"] },
  spruce:  { n: 8, wBottom: 2.6, wTop: 0.6, step: 1.0,  tierH: 2.0, trunk: 0.6, trunkW: 0.8, droop: 0.8, lean: 0,   jitter: 0.08, greens: ["#1d4a3f", "#20503f", "#173f36", "#1f4b44"] },
  pine:    { n: 4, wBottom: 2.8, wTop: 1.8, step: 1.6,  tierH: 1.3, trunk: 3.2, trunkW: 0.8, droop: 0.2, lean: 1.6, jitter: 0.25, greens: ["#2d5a2c", "#335f2e", "#2a5530"] },
  sapling: { n: 3, wBottom: 1.8, wTop: 0.8, step: 1.1,  tierH: 2.0, trunk: 0.8, trunkW: 0.6, droop: 0.3, lean: 0,   jitter: 0.12, greens: ["#2f6b3a", "#357340", "#2c6436"] }
}
var FOREST = [["fir", 0.4], ["spruce", 0.3], ["pine", 0.15], ["sapling", 0.15]]

function seeded(seed) {
  var x = (seed | 0) || 1
  return function() { x = (x * 16807) % 2147483647; return x / 2147483647 }
}

// A new tree's look: model, scale, colours, all from the seed so it never
// changes once planted.
function design(style, size, seed) {
  var r = seeded(seed)
  if (style !== "forest") return { model: "christmas", scale: 1, tiers: tiersFor(size), green: "#1e6b3c", edge: "#14502b", shade: "" }
  var pick = r(), acc = 0, model = "fir"
  for (var i = 0; i < FOREST.length; i++) { acc += FOREST[i][1]; if (pick <= acc) { model = FOREST[i][0]; break } }
  var M = MODELS[model]
  var green = M.greens[Math.floor(r() * M.greens.length)]
  return { model: model, scale: (SCALES[size] || 1) * (0.8 + r() * 0.45), tiers: M.n,
           green: green, edge: Qt_darker(green, 0.72), shade: Qt_darker(green, 0.8) }
}

// Darken "#rrggbb" by factor f (0..1), without needing Qt.
function Qt_darker(hex, f) {
  var n = parseInt(hex.slice(1), 16)
  var c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function(v) { return Math.round(v * f) })
  return "#" + c.map(function(v) { return (v < 16 ? "0" : "") + v.toString(16) }).join("")
}

// Tree shape in pane px. tree: { col, row, model, scale, tiers, seed }; row
// is the ledge row it stands on (the snow line is (row + 1) * ch).
function geometry(tree, cw, ch) {
  var groundY = (tree.row + 1) * ch
  var cx = (tree.col + 0.5) * cw
  var tiers = []
  var trunkH, trunkW
  if (!tree.model || tree.model === "christmas") {
    trunkH = ch * 1.2; trunkW = Math.max(2, cw * 1.2)
    for (var k = 0; k < tree.tiers; k++) {
      var baseY = groundY - trunkH - k * ch * 1.8
      var halfW = cw * (tree.tiers + 1.5 - k * 0.9)
      tiers.push({ apexX: cx, apexY: baseY - ch * 3, leftX: cx - halfW, rightX: cx + halfW, baseY: baseY, droop: 0 })
    }
  } else {
    var M = MODELS[tree.model], sc = tree.scale || 1, r = seeded(tree.seed + 7)
    trunkH = ch * M.trunk * sc; trunkW = Math.max(1.5, cw * M.trunkW * sc)
    for (var j = 0; j < M.n; j++) {
      var t = M.n > 1 ? j / (M.n - 1) : 0
      var hw = cw * sc * (M.wBottom + (M.wTop - M.wBottom) * t) * (1 + (r() - 0.5) * 2 * M.jitter)
      var by = groundY - trunkH - ch * sc * M.step * j
      var th = ch * sc * M.tierH * (1 - 0.3 * t)
      var ax = cx + (M.lean ? (r() - 0.5) * cw * M.lean * sc : 0)
      tiers.push({ apexX: ax, apexY: by - th, leftX: ax - hw, rightX: ax + hw, baseY: by, droop: ch * sc * M.droop })
    }
  }
  var top = tiers[tiers.length - 1], widest = 0
  for (var q = 0; q < tiers.length; q++) widest = Math.max(widest, cx - tiers[q].leftX, tiers[q].rightX - cx)
  return { cx: cx, groundY: groundY, trunk: { x: cx - trunkW / 2, y: groundY - trunkH - ch * 0.5, w: trunkW, h: trunkH + ch * 0.5 },
           tiers: tiers, height: groundY - top.apexY, halfWidth: widest }
}

function f1(v) { return v.toFixed(1) }

// SVG paths for drawing: { trunk, body, shade, star } (star/shade may be "").
function svg(tree, cw, ch) {
  var g = geometry(tree, cw, ch), t = g.tiers
  var tr = g.trunk
  var out = { trunk: "M" + f1(tr.x) + " " + f1(tr.y) + "h" + f1(tr.w) + "v" + f1(tr.h) + "h" + f1(-tr.w) + "Z", body: "", shade: "", star: "" }
  if (!tree.model || tree.model === "christmas") {
    for (var k = 0; k < t.length; k++)
      out.body += "M" + f1(t[k].leftX) + " " + f1(t[k].baseY)
        + "Q" + f1((t[k].leftX + t[k].apexX) / 2) + " " + f1(t[k].baseY - (t[k].baseY - t[k].apexY) * 0.35) + " " + f1(t[k].apexX) + " " + f1(t[k].apexY)
        + "Q" + f1((t[k].rightX + t[k].apexX) / 2) + " " + f1(t[k].baseY - (t[k].baseY - t[k].apexY) * 0.35) + " " + f1(t[k].rightX) + " " + f1(t[k].baseY) + "Z"
    var top = t[t.length - 1], rr = cw * 1.1
    for (var i = 0; i < 10; i++) {
      var a = -Math.PI / 2 + i * Math.PI / 5, rad = i % 2 ? rr * 0.45 : rr
      out.star += (i ? "L" : "M") + f1(top.apexX + Math.cos(a) * rad) + " " + f1(top.apexY - rr * 0.4 + Math.sin(a) * rad)
    }
    out.star += "Z"
    return out
  }
  // Realistic layers: straight sides with needle tufts, drooping tips and a
  // ragged underside; the right half of each layer shaded.
  var r = seeded(tree.seed + 13), sc = tree.scale || 1
  for (var j = 0; j < t.length; j++) {
    var L = t[j], half = L.rightX - L.apexX
    var tipY = L.baseY + L.droop
    var steps = Math.max(2, Math.round(half / cw))
    var p = "M" + f1(L.leftX) + " " + f1(tipY)
    for (var s1 = 1; s1 <= steps; s1++) { // up the left side
      var fa = s1 / steps, x = L.leftX + (L.apexX - L.leftX) * fa, y = tipY + (L.apexY - tipY) * fa
      if (s1 < steps) p += "L" + f1(x - cw * 0.35) + " " + f1(y + ch * 0.45 * sc)
      p += "L" + f1(x) + " " + f1(y)
    }
    for (var s2 = 1; s2 <= steps; s2++) { // down the right side
      var fb = s2 / steps, x2 = L.apexX + (L.rightX - L.apexX) * fb, y2 = L.apexY + (tipY - L.apexY) * fb
      p += "L" + f1(x2) + " " + f1(y2)
      if (s2 < steps) p += "L" + f1(x2 + cw * 0.35) + " " + f1(y2 + ch * 0.45 * sc)
    }
    var n = Math.max(2, Math.round((L.rightX - L.leftX) / (cw * 1.1)))
    for (var u = n - 1; u >= 1; u--) { // ragged underside back to the left tip
      var xu = L.leftX + (L.rightX - L.leftX) * u / n
      p += "L" + f1(xu) + " " + f1(u % 2 ? L.baseY - ch * 0.5 * sc * (0.6 + r() * 0.5) : L.baseY + L.droop * 0.6)
    }
    out.body += p + "Z"
    out.shade += "M" + f1(L.apexX) + " " + f1(L.apexY) + "L" + f1(L.rightX) + " " + f1(tipY)
      + "L" + f1(L.apexX + half * 0.35) + " " + f1(L.baseY - ch * 0.3 * sc) + "L" + f1(L.apexX + cw * 0.2) + " " + f1(L.baseY - ch * 0.6 * sc) + "Z"
  }
  return out
}

// Snow cells on the tree's tiers: [{ i, nbL, nbR }] (grid indices), each
// tier one chain from its left tip to its right tip.
function cells(tree, w, h, cw, ch) {
  var g = geometry(tree, cw, ch)
  var out = []
  for (var k = 0; k < g.tiers.length; k++) {
    var t = g.tiers[k], half = (t.rightX - t.leftX) / 2
    var c0 = Math.ceil(t.leftX / cw - 0.5), c1 = Math.floor(t.rightX / cw - 0.5)
    var chain = []
    for (var col = c0; col <= c1; col++) {
      if (col < 0 || col >= w) continue
      var x = (col + 0.5) * cw
      var y = t.baseY - (t.baseY - t.apexY) * Math.max(0, 1 - Math.abs(x - t.apexX) / half)
      var row = Math.round(y / ch) - 1
      if (row < 0 || row >= h) continue
      chain.push(row * w + col)
    }
    for (var j = 0; j < chain.length; j++)
      out.push({ i: chain[j], nbL: j > 0 ? chain[j - 1] : -1, nbR: j + 1 < chain.length ? chain[j + 1] : -1 })
  }
  return out
}

function baseMap(L) {
  var m = new Uint8Array(L.w * L.h)
  for (var i = 0; i < L.bases.length; i++) m[L.bases[i]] = 1
  return m
}

// Can a tree stand at (col, row)? Ground under the trunk, and no ledge (so no
// text) anywhere in the space the tree takes up, plus a margin above.
function fits(L, map, tree, cw, ch) {
  var g = geometry(tree, cw, ch), w = L.w, h = L.h
  var halfCols = Math.ceil(g.halfWidth / cw) + 1
  var rows = Math.ceil(g.height / ch) + 4
  if (tree.col - halfCols < 0 || tree.col + halfCols >= w || tree.row - rows < 0) return false
  for (var dc = -1; dc <= 1; dc++) {
    var c = tree.col + dc, ok = false
    for (var dr = -1; dr <= 1 && !ok; dr++) {
      var r = tree.row + dr
      if (r >= 0 && r < h && map[r * w + c]) ok = true
    }
    if (!ok) return false
  }
  for (var y = tree.row - rows; y <= tree.row - 2; y++)
    for (var x = tree.col - halfCols; x <= tree.col + halfCols; x++)
      if (map[y * w + x]) return false
  return true
}

// Keep trees that still fit, then plant more (up to `target`) at random
// spots with room. Returns the same array if nothing changed.
function plant(L, existing, target, size, cw, ch, random, style) {
  random = random || Math.random
  style = style === "forest" ? "forest" : "christmas"
  var map = baseMap(L)
  var kept = []
  for (var e = 0; e < (existing || []).length; e++) {
    var t = existing[e]
    if (t.style === style && t.size === size && kept.length < target && fits(L, map, t, cw, ch)) kept.push(t)
  }
  var changed = kept.length !== (existing || []).length
  // Forest trees may stand close and overlap a little; Christmas trees keep apart.
  var spacing = style === "forest" ? 0.7 : 1
  // Spatial buckets (16x16 cells) so spacing checks stay cheap with hundreds
  // of trees.
  var buckets = {}
  function key(c, r) { return Math.floor(c / 16) + ":" + Math.floor(r / 16) }
  function add(tr) {
    if (tr.hw === undefined) { var gt = geometry(tr, cw, ch); tr.hw = gt.halfWidth / cw; tr.hh = gt.height / ch }
    var k = key(tr.col, tr.row); (buckets[k] || (buckets[k] = [])).push(tr)
  }
  for (var a0 = 0; a0 < kept.length; a0++) add(kept[a0])
  // A fresh window gets a big planting budget; after that only a top-up per
  // rescan, so a window that is simply full doesn't search forever.
  var maxTries = (existing && existing.length) ? 250 : Math.max(400, target * 25)
  var tries = 0
  while (kept.length < target && tries < maxTries && L.bases.length) {
    tries++
    var b = L.bases[Math.floor(random() * L.bases.length)]
    var col = b % L.w, row = (b - col) / L.w
    var seed = 1 + Math.floor(random() * 1e6)
    var d = design(style, size, seed)
    var cand = { col: col, row: row, seed: seed, style: style, size: size, model: d.model, scale: d.scale, tiers: d.tiers,
                 green: d.green, edge: d.edge, shade: d.shade }
    var g = geometry(cand, cw, ch)
    cand.hw = g.halfWidth / cw; cand.hh = g.height / ch
    var clash = false
    var bc = Math.floor(col / 16), br = Math.floor(row / 16)
    for (var dx = -1; dx <= 1 && !clash; dx++) for (var dy = -1; dy <= 1 && !clash; dy++) {
      var list = buckets[(bc + dx) + ":" + (br + dy)]
      if (!list) continue
      for (var k2 = 0; k2 < list.length; k2++) {
        var o = list[k2]
        var need = (cand.hw + o.hw) * spacing + 1
        if (Math.abs(o.col - col) < need && Math.abs(o.row - row) < Math.max(cand.hh, o.hh) + 2) { clash = true; break }
      }
    }
    if (clash || !fits(L, map, cand, cw, ch)) continue
    kept.push(cand)
    add(cand)
    changed = true
  }
  if (!changed) return existing
  // Big trees behind, small ones in front.
  kept.sort(function(a, b) { return (b.scale || 1) * (b.tiers || 1) - (a.scale || 1) * (a.tiers || 1) })
  return kept
}

// All trees as a few colour layers (one Shape each) instead of items per
// tree: [{ fill, stroke, width, path }] back to front, in two depth bands so
// big trees still stand behind small ones. Baubles come back separately as
// three twinkle groups: [[{ fill, path }], [...], [...]].
function batch(trees, cw, ch, lights) {
  var bands = [[], []]
  for (var i = 0; i < trees.length; i++) bands[i < trees.length / 2 ? 0 : 1].push(trees[i])
  var layers = []
  for (var bnd = 0; bnd < 2; bnd++) {
    var trunk = { xmas: "", wild: "" }, bodies = {}, shades = {}, stars = ""
    for (var j = 0; j < bands[bnd].length; j++) {
      var tr = bands[bnd][j], p = svg(tr, cw, ch), xmas = !tr.model || tr.model === "christmas"
      trunk[xmas ? "xmas" : "wild"] += p.trunk
      var bk = (tr.green || "#1e6b3c") + "|" + (tr.edge || "#14502b") + "|" + (xmas ? 1 : 0.6)
      bodies[bk] = (bodies[bk] || "") + p.body
      if (p.shade) shades[tr.shade] = (shades[tr.shade] || "") + p.shade
      stars += p.star
    }
    // Each layer has a stable key, so the drawing can keep one item per key.
    if (trunk.xmas) layers.push({ key: bnd + "/trunk/x", fill: "#5a3a22", stroke: "transparent", width: 0, path: trunk.xmas })
    if (trunk.wild) layers.push({ key: bnd + "/trunk/w", fill: "#4a3020", stroke: "transparent", width: 0, path: trunk.wild })
    for (var k in bodies) { var parts = k.split("|"); layers.push({ key: bnd + "/body/" + k, fill: parts[0], stroke: parts[1], width: Number(parts[2]), path: bodies[k] }) }
    for (var sk in shades) layers.push({ key: bnd + "/shade/" + sk, fill: sk, stroke: "transparent", width: 0, path: shades[sk] })
    if (stars) layers.push({ key: bnd + "/star", fill: "#f5d76e", stroke: "transparent", width: 0, path: stars })
  }
  var groups = [{}, {}, {}]
  if (lights) {
    for (var q = 0; q < trees.length; q++) {
      var t2 = trees[q]
      if (t2.model && t2.model !== "christmas") continue
      var bs = baubles(t2, cw, ch), r = Math.max(1.25, cw * 0.35)
      for (var z = 0; z < bs.length; z++) {
        var gi = (t2.seed + z) % 3, c = bs[z].colour
        groups[gi][c] = (groups[gi][c] || "") + "M" + f1(bs[z].x - r) + " " + f1(bs[z].y)
          + "a" + f1(r) + " " + f1(r) + " 0 1 0 " + f1(2 * r) + " 0a" + f1(r) + " " + f1(r) + " 0 1 0 " + f1(-2 * r) + " 0Z"
      }
    }
  }
  var twinkle = groups.map(function(g, gi) { var out = []; for (var c in g) out.push({ key: "tw" + gi + "/" + c, group: gi, fill: c, path: g[c] }); return out })
  return { layers: layers, twinkle: twinkle }
}

// Ledges plus tree cells, in the shape Drift.rebuild takes. Tree cells
// override ledge cells they coincide with and carry grip and a depth cap.
function merge(L, trees, cw, ch, grip, cap) {
  if (!trees || trees.length === 0) return L
  var tree = {}
  var bases = [], nbL = [], nbR = [], gr = [], cp = []
  for (var t = 0; t < trees.length; t++) {
    var cs = cells(trees[t], L.w, L.h, cw, ch)
    for (var c = 0; c < cs.length; c++) {
      if (tree[cs[c].i]) continue
      tree[cs[c].i] = true
      bases.push(cs[c].i); nbL.push(cs[c].nbL); nbR.push(cs[c].nbR); gr.push(grip); cp.push(cap * Math.min(1, trees[t].scale || 1))
    }
  }
  for (var i = 0; i < L.bases.length; i++) {
    if (tree[L.bases[i]]) continue
    bases.push(L.bases[i])
    nbL.push(tree[L.nbL[i]] ? -1 : L.nbL[i])
    nbR.push(tree[L.nbR[i]] ? -1 : L.nbR[i])
    gr.push(0); cp.push(0)
  }
  return { w: L.w, h: L.h, bases: bases, nbL: nbL, nbR: nbR, grip: gr, cap: cp }
}

// Baubles along each tier's lower edge: [{ x, y, colour, delay }], stable
// per tree (seeded), so they don't jump around on rescans.
function baubles(tree, cw, ch) {
  var g = geometry(tree, cw, ch)
  var colours = ["#e0464e", "#f2c94c", "#5b9df0", "#ffffff", "#e57ad6"]
  var seed = tree.seed || 1
  function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  var out = []
  for (var k = 0; k < g.tiers.length; k++) {
    var t = g.tiers[k], n = 2 + (g.tiers.length - k > 1 ? 1 : 0)
    for (var j = 0; j < n; j++) {
      var f = (j + 0.5 + (rnd() - 0.5) * 0.5) / n
      var x = t.leftX + (t.rightX - t.leftX) * (0.15 + 0.7 * f)
      var edge = t.baseY - (t.baseY - t.apexY) * Math.max(0, 1 - Math.abs(x - t.apexX) / ((t.rightX - t.leftX) / 2))
      out.push({ x: x, y: edge + (t.baseY - edge) * (0.45 + rnd() * 0.4), colour: colours[Math.floor(rnd() * colours.length)], delay: Math.floor(rnd() * 1500) })
    }
  }
  return out
}

// Place keyed layers into persistent slots: `slots` maps key -> index and
// only ever grows, so an index always means the same layer (same colour,
// same depth) and the drawing item for it is never recreated. Slots whose
// layer is absent this time come back as null (hidden).
function assignSlots(slots, layers) {
  var out = []
  for (var i = 0; i < layers.length; i++) {
    var k = layers[i].key
    if (slots[k] === undefined) { var n = 0; for (var x in slots) n++; slots[k] = n }
    out[slots[k]] = layers[i]
  }
  var total = 0; for (var y in slots) total++
  for (var j = 0; j < total; j++) if (!out[j]) out[j] = null
  return out
}
