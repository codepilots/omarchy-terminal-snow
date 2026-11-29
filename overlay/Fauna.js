.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Reindeer and reindeer moss for Terminal Snow. Reindeer walk along ledges
// (on top of the snow), jump to ledges within reach, graze moss patches and
// dig the snow off them. Works on the drift state from Drift.js; tree
// branches (cells with grip) are not walkable. Pure JS for node tests.

function walkable(s, i) {
  return i >= 0 && i < s.w * s.h && s.isBase[i] === 1 && !(s.grip && s.grip[i] > 0)
}

function rowOf(s, i) { return Math.floor(i / s.w) }
function colOf(s, i) { return i % s.w }

// Feet height on cell i: the ledge line, raised by the snow on it.
function surfaceY(s, i, ch) { return (rowOf(s, i) + 1) * ch - (s.depth ? s.depth[i] : 0) }

// A random walkable cell with walkable ground either side, or -1.
function spawnCell(s, random) {
  if (!s.bases || s.bases.length === 0) return -1
  for (var t = 0; t < 200; t++) {
    var i = s.bases[Math.floor(random() * s.bases.length)]
    if (walkable(s, i) && walkable(s, s.nbL[i]) && walkable(s, s.nbR[i])) return i
  }
  return -1
}

// A ledge to jump to from cell i heading `dir`: up to 14 cells across, 6
// rows up or 14 down. `hop` looks for a different ledge above/below nearby
// rather than across a gap. Needs a walkable cell beside the landing.
function findJump(s, i, dir, random, hop, up) {
  var c = colOf(s, i), r = rowOf(s, i), best = -1, bestScore = 1e9
  var dx0 = hop ? 0 : 2, dx1 = hop ? 8 : 14
  var rise = up > 0 ? up : 6
  for (var dx = dx0; dx <= dx1; dx++) {
    var x = c + dir * dx
    if (x < 0 || x >= s.w) continue
    for (var dy = -rise; dy <= 14; dy++) {
      if (hop && Math.abs(dy) < 2) continue
      var y = r + dy
      if (y < 0 || y >= s.h) continue
      var j = y * s.w + x
      if (j === i || !walkable(s, j)) continue
      if (!walkable(s, s.nbL[j]) && !walkable(s, s.nbR[j])) continue
      var score = dx + Math.abs(dy) * 0.7 + random() * 3
      if (score < bestScore) { bestScore = score; best = j }
    }
  }
  return best
}

// Moss: keep patches still on walkable ground, add more up to `target`,
// spread out. Patch: { i, amount 0..1, seed }.
function placeMoss(s, existing, target, random) {
  var kept = []
  for (var e = 0; e < (existing || []).length; e++)
    if (kept.length < target && walkable(s, existing[e].i)) kept.push(existing[e])
  var changed = kept.length !== (existing || []).length
  for (var t = 0; t < 200 && kept.length < target; t++) {
    var i = spawnCell(s, random)
    if (i < 0) break
    var far = true
    for (var k = 0; k < kept.length; k++)
      if (Math.abs(colOf(s, kept[k].i) - colOf(s, i)) < 12 && Math.abs(rowOf(s, kept[k].i) - rowOf(s, i)) < 4) { far = false; break }
    if (!far) continue
    kept.push({ i: i, amount: 0.6 + random() * 0.4, seed: 1 + Math.floor(random() * 1e6) })
    changed = true
  }
  return changed ? kept : existing
}

// kind: "bull" (big antlers), "cow" (smaller antlers, lighter coat) or
// "calf" (no antlers, follows `mother`).
function newDeer(s, i, cw, ch, random, id, kind, mother) {
  return { id: id, kind: kind || "bull", mother: mother || null, i: i, x: (colOf(s, i) + 0.5) * cw, y: surfaceY(s, i, ch), dir: random() < 0.5 ? -1 : 1,
           mode: "idle", t: 0.5 + random(), phase: random() * 6.28, hunger: random() * 0.5, vy: 0, jump: null, alpha: 0 }
}

// Moss within reach on this ledge row (+-2 rows), nearest first, or null.
function nearMoss(s, d, moss) {
  var best = null, bestD = 1e9, c = colOf(s, d.i), r = rowOf(s, d.i)
  for (var k = 0; k < moss.length; k++) {
    var m = moss[k]
    if (m.amount < 0.1) continue
    var dc = colOf(s, m.i) - c, dr = rowOf(s, m.i) - r
    if (Math.abs(dr) > 2 || Math.abs(dc) > 80) continue
    if (Math.abs(dc) < bestD) { bestD = Math.abs(dc); best = m }
  }
  return best
}

function startJump(s, d, target, cw, ch) {
  var x1 = (colOf(s, target) + 0.5) * cw, y1 = surfaceY(s, target, ch)
  var dist = Math.abs(x1 - d.x) + Math.abs(y1 - d.y)
  var rise = Math.max(0, d.y - y1)
  // Higher leaps take longer (a parabola h high lasts ~sqrt(h)).
  d.jump = { x0: d.x, y0: d.y, x1: x1, y1: y1, el: 0, dur: Math.min(1.6, 0.35 + dist / 160 + Math.sqrt(rise) * 0.03), h: rise + ch * 2.5, target: target }
  d.dir = x1 >= d.x ? 1 : -1
  d.mode = "jump"
}

// Advance one reindeer by dt seconds. p: { cw, ch, speed (px/s), random,
// width, height }. Pushes { type: "land"|"dig", x, y, i } onto `events`.
function stepDeer(s, d, moss, dt, p, events) {
  var cw = p.cw, ch = p.ch, random = p.random
  d.alpha = Math.min(1, d.alpha + dt)
  d.hunger = Math.min(1, d.hunger + dt * 0.02)
  if (d.mode !== "jump" && d.mode !== "fall" && !walkable(s, d.i)) { d.mode = "fall"; d.vy = 0 }

  if (d.mode === "jump") {
    var J = d.jump
    J.el += dt
    var f = Math.min(1, J.el / J.dur)
    d.x = J.x0 + (J.x1 - J.x0) * f
    d.y = J.y0 + (J.y1 - J.y0) * f - J.h * 4 * f * (1 - f)
    if (f >= 1) {
      d.jump = null
      if (walkable(s, J.target)) { d.i = J.target; d.y = surfaceY(s, d.i, ch); d.mode = "idle"; d.t = 0.3 + random() * 0.5 }
      else { d.mode = "fall"; d.vy = 0 }
      events.push({ type: "land", x: d.x, y: d.y })
    }
    return
  }
  if (d.mode === "fall") {
    var y0 = d.y
    d.vy += 900 * dt
    d.y += d.vy * dt
    var col = Math.floor(d.x / cw)
    for (var row = Math.max(0, Math.floor(y0 / ch) - 1); row <= Math.min(s.h - 1, Math.floor(d.y / ch)); row++) {
      var j = row * s.w + col
      if (col >= 0 && col < s.w && walkable(s, j) && surfaceY(s, j, ch) >= y0 - 1) {
        d.i = j; d.y = surfaceY(s, j, ch); d.mode = "idle"; d.t = 0.6; d.vy = 0
        events.push({ type: "land", x: d.x, y: d.y })
        return
      }
    }
    if (d.y > p.height + 40) { d.gone = true }
    return
  }
  if (d.mode === "fed") {
    // An elf is feeding it: stand still, facing the elf, getting less hungry.
    d.t -= dt
    d.hunger = Math.max(0, d.hunger - dt * 0.2)
    if (d.t <= 0) { d.mode = "walk"; d.dir = random() < 0.5 ? -1 : 1 }
    d.y = surfaceY(s, d.i, ch)
    return
  }
  if (d.mode === "slip") {
    // A calf that lost its footing on ice: slides on, splay-legged, slowing.
    d.t -= dt
    d.phase += dt * 14
    var sx = d.x + d.slipV * dt
    d.slipV *= Math.max(0, 1 - 2.2 * dt)
    var sc = Math.floor(sx / cw)
    if (sc !== colOf(s, d.i)) {
      var sn = d.slipV > 0 ? s.nbR[d.i] : s.nbL[d.i]
      if (walkable(s, sn) && colOf(s, sn) === sc) d.i = sn
      else { d.slipV = 0; sx = d.x }
    }
    d.x = sx
    d.y = surfaceY(s, d.i, ch)
    if (d.t <= 0) { d.mode = "idle"; d.t = 0.8 + random() }
    return
  }
  if (d.mode === "idle") {
    d.t -= dt
    // Calves rest only briefly while their mother is moving off.
    if (d.mother && !d.mother.gone && Math.abs(d.mother.x - d.x) > 5 * cw) d.t -= dt * 3
    if (d.t <= 0) { d.mode = "walk"; if (random() < 0.3) d.dir = -d.dir }
    d.y = surfaceY(s, d.i, ch)
    return
  }
  if (d.mode === "eat") {
    d.t -= dt
    var m = d.food
    if (m) {
      m.amount = Math.max(0, m.amount - dt * 0.12)
      d.hunger = Math.max(0, d.hunger - dt * 0.25)
      events.push({ type: "dig", i: m.i, x: d.x, y: d.y })
    }
    if (d.t <= 0 || !m || m.amount <= 0 || d.hunger <= 0) { d.mode = "walk"; d.food = null; d.dir = random() < 0.5 ? -1 : 1 }
    d.y = surfaceY(s, d.i, ch)
    return
  }

  // walking
  // Calves keep close to their mother: head her way when more than a few
  // cells off on (about) the same ledge, or follow her jump.
  var mum = d.mother, behind = false
  if (mum && !mum.gone) {
    var gap = (mum.x - d.x) / cw, sameLedge = Math.abs(rowOf(s, mum.i) - rowOf(s, d.i)) <= 2
    if (sameLedge && Math.abs(gap) > 5) { d.dir = gap > 0 ? 1 : -1; behind = true }
    else if (!sameLedge && mum.mode !== "jump" && mum.mode !== "fall" && random() < dt * 0.8) {
      var toward = mum.x > d.x ? 1 : -1, catchUp = findJump(s, d.i, toward, random, true, p.jumpUp)
      if (catchUp >= 0) { startJump(s, d, catchUp, cw, ch); return }
    }
  }
  if (d.hunger > 0.55) {
    var food = nearMoss(s, d, moss)
    if (food) {
      var fc = colOf(s, food.i), dc = fc - colOf(s, d.i)
      if (Math.abs(dc) <= 1 && Math.abs(rowOf(s, food.i) - rowOf(s, d.i)) <= 2) {
        d.mode = "eat"; d.food = food; d.t = 3 + random() * 4; d.dir = dc >= 0 ? 1 : -1
        return
      }
      d.dir = dc > 0 ? 1 : -1
    }
  }
  // A calf that has fallen behind trots to catch up.
  var speed = p.speed * (behind ? 1.7 : 1)
  // Calves now and then lose their footing on ice.
  if (d.kind === "calf" && s.ice && s.ice[d.i] && random() < dt * 0.7) {
    d.mode = "slip"; d.t = 1.3; d.slipV = d.dir * speed * 1.6
    events.push({ type: "slip", x: d.x, y: d.y })
    return
  }
  d.phase += dt * speed * 0.45
  var nx = d.x + d.dir * speed * dt
  var curCol = colOf(s, d.i), newCol = Math.floor(nx / cw)
  if (newCol !== curCol) {
    var n = d.dir > 0 ? s.nbR[d.i] : s.nbL[d.i]
    if (walkable(s, n) && colOf(s, n) === newCol) d.i = n
    else {
      // End of the ledge: jump if something is in reach, else turn round.
      var target = findJump(s, d.i, d.dir, random, false, p.jumpUp)
      if (target >= 0 && random() < 0.85) startJump(s, d, target, cw, ch)
      else { d.dir = -d.dir; d.mode = "idle"; d.t = 0.4 + random() * 1.2 }
      return
    }
  }
  d.x = nx
  d.y = surfaceY(s, d.i, ch)
  if (!behind && random() < dt * 0.12) { d.mode = "idle"; d.t = 0.8 + random() * 2.5; return }
  if (random() < dt * 0.05) {
    var hop = findJump(s, d.i, d.dir, random, true, p.jumpUp)
    if (hop >= 0) startJump(s, d, hop, cw, ch)
  }
}

// Moss regrows slowly.
function growMoss(moss, dt) {
  for (var k = 0; k < moss.length; k++) moss[k].amount = Math.min(1, moss[k].amount + dt * 0.008)
}

// Lichen blobs for one patch: [{ x, y, r, colour }] (pane px), a dark
// shadow first so it reads on both dark terminals and white snow; stable
// per patch and sized by how much is left.
function mossBlobs(s, m, cw, ch) {
  var seed = m.seed || 1
  function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647 }
  var colours = ["#a8c46a", "#c3d68a", "#8fae5a", "#d7e3a3", "#b5cf78"]
  var gx = (colOf(s, m.i) + 0.5) * cw, gy = (rowOf(s, m.i) + 1) * ch
  var size = (0.35 + 0.65 * m.amount) * 0.65   // a small tuft, not a bush
  var out = [{ x: gx, y: gy - cw * 0.15, r: cw * 2.4 * size, colour: "#3d4a2a", shadow: true }]
  for (var k = 0; k < 9; k++) {
    var r = cw * (0.6 + rnd() * 0.5) * size
    out.push({ x: gx + (rnd() - 0.5) * cw * 4 * size, y: gy - r * 0.75 - rnd() * ch * 0.5 * size, r: r,
               colour: colours[Math.floor(rnd() * colours.length)] })
  }
  return out
}

// Keep a little bare ground round each patch (reindeer have pawed it).
function clearMoss(s, moss, share) {
  for (var k = 0; k < moss.length; k++) {
    var c = colOf(s, moss[k].i), row = rowOf(s, moss[k].i)
    for (var dc = -3; dc <= 3; dc++) {
      if (c + dc < 0 || c + dc >= s.w) continue
      var j = row * s.w + c + dc
      if (s.depth[j] > 0) s.depth[j] = Math.max(0, s.depth[j] * (1 - share))
    }
  }
}


// Typical text line height in cells: ledges.py's measurement of the
// window's line spacing when it found a clear one (3.5-9 cells), else 4.25
// (17 px, the usual Omarchy terminal line at 4 px per cell).
function lineCells(s, hint) {
  return hint >= 3.5 && hint <= 9 ? hint : 4.25
}
