.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Wildlife and visitors for Terminal Snow: arctic foxes that pounce into the
// snow, snowy owls that fly between perches and call, penguins that waddle
// and belly-slide (often off the end of a ledge), seals that come up through
// holes in the ice pools (and penguins that dive into them), and Santa, who
// turns up now and then and says "ho ho ho" to whoever he meets.
// Walking reuses Fauna.js (passed in as F) so the ledge rules are the same.
// Pure JS for node tests.

function rnd(random, a, b) { return a + random() * (b - a) }

// ---- the visit IPC -------------------------------------------------------------
// `visit <kind>` adds one more; the next sync() trims back to the setting,
// but until then the herd is capped so a loop of IPC calls can't pile up
// animals (each one is stepped every frame).
var VISIT_CAPS = { fox: ["foxCount", 12, "foxes"], penguin: ["penguinCount", 16, "penguins"],
                   owl: ["owlCount", 10, "owls"], explorer: ["explorers", 6, "explorers"] }
function visitLimit(kind, cfg) {
  var c = VISIT_CAPS[kind]
  if (!c) return Infinity
  var n = Math.floor(Number(cfg && cfg[c[0]]))
  if (!(n >= 1)) n = 1
  return Math.min(c[1], n + 4)
}
// "" when one more `kind` may visit now, else the reply ("enough foxes").
function visitAllowed(kind, current, cfg) {
  var c = VISIT_CAPS[kind]
  if (!c) return ""
  return Number(current) < visitLimit(kind, cfg) ? "" : "enough " + c[2]
}

// ---- walkers (fox, penguin, Santa) --------------------------------------------

function newWalker(F, s, i, cw, ch, random, kind, id) {
  return { id: id, kind: kind, i: i, x: (F.colOf(s, i) + 0.5) * cw, y: F.surfaceY(s, i, ch), dir: random() < 0.5 ? -1 : 1,
           mode: "idle", t: 0.5 + random(), phase: random() * 6.28, alpha: 0, vy: 0, jump: null, cool: 3 + random() * 6,
           hat: Math.floor(random() * 5), bubble: "" }
}

// Shared moves: jump, fall, idle, walk along the ledge (turning or jumping at
// its end). Returns true if the walker moved this step in a basic mode.
function walkBasic(F, s, a, dt, p, events, speed) {
  var cw = p.cw, ch = p.ch, random = p.random
  if (a.mode !== "jump" && a.mode !== "fall" && !F.walkable(s, a.i)) { a.mode = "fall"; a.vy = 0 }
  if (a.mode === "jump") {
    var J = a.jump
    J.el += dt
    var f = Math.min(1, J.el / J.dur)
    a.x = J.x0 + (J.x1 - J.x0) * f
    a.y = J.y0 + (J.y1 - J.y0) * f - J.h * 4 * f * (1 - f)
    if (f >= 1) {
      a.jump = null
      if (F.walkable(s, J.target)) { a.i = J.target; a.y = F.surfaceY(s, a.i, ch); a.mode = J.then || "idle"; a.t = J.thenT || 0.3 + random() * 0.5 }
      else { a.mode = "fall"; a.vy = 0 }
      events.push({ type: "land", x: a.x, y: a.y, kind: a.kind })
    }
    return true
  }
  if (a.mode === "fall") {
    var y0 = a.y
    a.vy += 900 * dt
    a.y += a.vy * dt
    var col = Math.floor(a.x / cw)
    if (a.kind === "penguin" && a.slideV) a.x += a.slideV * dt // keeps going while it falls
    for (var row = Math.max(0, Math.floor(y0 / ch) - 1); row <= Math.min(s.h - 1, Math.floor(a.y / ch)); row++) {
      var j = row * s.w + col
      if (col >= 0 && col < s.w && F.walkable(s, j) && F.surfaceY(s, j, ch) >= y0 - 1) {
        a.i = j; a.y = F.surfaceY(s, j, ch); a.mode = "idle"; a.t = 0.8; a.vy = 0; a.slideV = 0
        events.push({ type: "land", x: a.x, y: a.y, kind: a.kind })
        return true
      }
    }
    if (a.y > p.height + 40) a.gone = true
    return true
  }
  if (a.mode === "idle") {
    a.t -= dt
    if (a.t <= 0) { a.mode = "walk"; if (random() < 0.3) a.dir = -a.dir }
    a.y = F.surfaceY(s, a.i, ch)
    return true
  }
  if (a.mode === "walk") {
    a.phase += dt * speed * 0.45
    var nx = a.x + a.dir * speed * dt
    if (Math.floor(nx / cw) !== F.colOf(s, a.i)) {
      var n = a.dir > 0 ? s.nbR[a.i] : s.nbL[a.i]
      if (F.walkable(s, n) && F.colOf(s, n) === Math.floor(nx / cw)) a.i = n
      else {
        var target = F.findJump(s, a.i, a.dir, random, false, p.jumpUp)
        if (target >= 0 && random() < (a.leap || 0.7)) F.startJump(s, a, target, cw, ch)
        else { a.dir = -a.dir; a.mode = "idle"; a.t = 0.4 + random() * 1.2 }
        return true
      }
    }
    a.x = nx
    a.y = F.surfaceY(s, a.i, ch)
    if (random() < dt * 0.15) { a.mode = "idle"; a.t = 0.8 + random() * 2.5 }
    return true
  }
  return false
}

// Fox: trots, stops to listen, then pounces nose-first into deep snow
// ("mousing"), which throws snow up; shakes it off.
function stepFox(F, s, a, dt, p, events) {
  var random = p.random
  a.alpha = Math.min(1, a.alpha + dt)
  if (a.cool > 0) a.cool -= dt
  if (a.mode === "listen") {
    a.t -= dt; a.phase += dt * 10
    if (a.t <= 0) {
      // Pounce 3-5 cells ahead onto snow, if there's a ledge there.
      var tgt = -1, k = a.i
      for (var c = 0; c < 5; c++) { var n = a.dir > 0 ? s.nbR[k] : s.nbL[k]; if (!F.walkable(s, n)) break; k = n; if (c >= 2) tgt = k }
      if (tgt >= 0) { F.startJump(s, a, tgt, p.cw, p.ch); a.jump.h = p.ch * 5; a.jump.dur = 0.7; a.jump.then = "dive"; a.jump.thenT = 0.9; a.mode = "pounce" }
      else { a.mode = "walk" }
    }
    a.y = F.surfaceY(s, a.i, p.ch)
    return
  }
  if (a.mode === "pounce") {
    var J = a.jump
    J.el += dt
    var f = Math.min(1, J.el / J.dur)
    a.x = J.x0 + (J.x1 - J.x0) * f
    a.y = J.y0 + (J.y1 - J.y0) * f - J.h * 4 * f * (1 - f)
    if (f >= 1) {
      a.jump = null; a.i = J.target; a.y = F.surfaceY(s, a.i, p.ch); a.mode = "dive"; a.t = 0.9
      var took = 0
      for (var d = -1; d <= 1; d++) {
        var j = d < 0 ? s.nbL[a.i] : d > 0 ? s.nbR[a.i] : a.i
        if (j >= 0 && s.depth[j] > 0) { var tk = s.depth[j] * 0.6; s.depth[j] -= tk; took += tk }
      }
      events.push({ type: "pounce", x: a.x, y: a.y, amount: took, kind: "fox" })
    }
    return
  }
  if (a.mode === "dive") { a.t -= dt; if (a.t <= 0) { a.mode = "shake"; a.t = 0.6 } a.y = F.surfaceY(s, a.i, p.ch); return }
  if (a.mode === "shake") { a.t -= dt; a.phase += dt * 30; if (a.t <= 0) { a.mode = "idle"; a.t = 0.5 + random(); a.cool = 6 + random() * 10 } a.y = F.surfaceY(s, a.i, p.ch); return }
  if (a.mode === "walk" && a.cool <= 0 && s.depth[a.i] > p.ch * 0.4 && random() < dt * 0.6) {
    a.mode = "listen"; a.t = 1 + random() * 1.2; return
  }
  if (a.mode === "walk" && random() < dt * 0.04) events.push({ type: "call", kind: "fox", x: a.x, y: a.y })
  walkBasic(F, s, a, dt, p, events, p.speed * 1.2)
}

// Penguin: waddles; on a long clear run ahead it belly-slides at speed and
// often shoots off the end of the ledge. Near a seal hole it may dive in and
// pop out of another hole later.
function stepPenguin(F, s, a, dt, p, events) {
  var random = p.random, cw = p.cw, ch = p.ch
  a.alpha = Math.min(1, a.alpha + dt)
  if (a.cool > 0) a.cool -= dt
  if (a.mode === "swim") {
    a.t -= dt
    if (a.t <= 0) {
      var holes = p.holes || []
      if (!holes.length) { a.mode = "fall"; a.vy = 0; a.alpha = 1; return }
      var h = holes[Math.floor(random() * holes.length)]
      a.i = h.i; a.x = h.x; a.y = h.y; a.mode = "hopout"; a.t = 0.6
      events.push({ type: "splash", x: a.x, y: a.y, kind: "penguin" })
    }
    return
  }
  if (a.mode === "hopout") { a.t -= dt; a.alpha = 1; a.y = F.surfaceY(s, a.i, ch) - Math.sin((0.6 - a.t) / 0.6 * Math.PI) * ch * 2; if (a.t <= 0) { a.mode = "idle"; a.t = 1; a.cool = 15 } return }
  if (a.mode === "dive") {
    var J = a.jump
    J.el += dt
    var f = Math.min(1, J.el / J.dur)
    a.x = J.x0 + (J.x1 - J.x0) * f
    a.y = J.y0 + (J.y1 - J.y0) * f - J.h * 4 * f * (1 - f)
    a.alpha = f > 0.8 ? Math.max(0, 1 - (f - 0.8) * 5) : 1
    if (f >= 1) { a.jump = null; a.mode = "swim"; a.t = rnd(random, 3, 8); a.alpha = 0; events.push({ type: "splash", x: a.x, y: J.y1, kind: "penguin" }) }
    return
  }
  if (a.mode === "slide") {
    a.phase += dt * 4
    var nx = a.x + a.slideV * dt
    a.slideV *= Math.max(0, 1 - 0.25 * dt)
    if (Math.floor(nx / cw) !== F.colOf(s, a.i)) {
      var n = a.slideV > 0 ? s.nbR[a.i] : s.nbL[a.i]
      if (F.walkable(s, n) && F.colOf(s, n) === Math.floor(nx / cw)) a.i = n
      else { a.mode = "fall"; a.vy = -40; a.x = nx; events.push({ type: "whee", x: a.x, y: a.y, kind: "penguin" }); return }
    }
    a.x = nx
    a.y = F.surfaceY(s, a.i, ch)
    if (Math.abs(a.slideV) < p.speed * 0.6) { a.mode = "idle"; a.t = 1 + random(); a.slideV = 0; a.cool = 8 + random() * 8 }
    return
  }
  if (a.mode === "walk" && a.cool <= 0) {
    // A seal hole close by on this ledge: dive in.
    var holes2 = p.holes || []
    for (var q = 0; q < holes2.length; q++) {
      var H = holes2[q]
      if (Math.abs(F.rowOf(s, H.i) - F.rowOf(s, a.i)) <= 1 && Math.abs(H.x - a.x) < cw * 8 && random() < dt * 0.8) {
        a.dir = H.x > a.x ? 1 : -1
        a.jump = { x0: a.x, y0: a.y, x1: H.x, y1: H.y + ch, el: 0, dur: 0.6, h: ch * 3, target: H.i }
        a.mode = "dive"; return
      }
    }
    // A long run ahead: belly-slide.
    var run = 0, k = a.i
    for (var c = 0; c < 14; c++) { var m = a.dir > 0 ? s.nbR[k] : s.nbL[k]; if (!F.walkable(s, m)) break; k = m; run++ }
    if (run >= 8 && random() < dt * 0.35) { a.mode = "slide"; a.slideV = a.dir * p.speed * 4.5; events.push({ type: "call", kind: "penguin", x: a.x, y: a.y }); return }
  }
  walkBasic(F, s, a, dt, p, events, p.speed * 0.55)
  if (a.mode === "walk") a.phase += dt * 6
}

// Santa: walks slowly, stops to "ho ho ho" at anyone nearby (`others`:
// [{ x, y }]), and leaves after `life` seconds in a twinkle.
function stepSanta(F, s, a, dt, p, events, others) {
  a.age = (a.age || 0) + dt
  if (a.leaving) { a.alpha = Math.max(0, a.alpha - dt * 1.2); if (a.alpha <= 0) a.gone = true; return }
  a.alpha = Math.min(1, a.alpha + dt * 1.2)
  if (a.cool > 0) a.cool -= dt
  if (a.mode === "ho") {
    a.t -= dt; a.phase += dt * 14
    a.bubble = "Ho ho ho!"
    if (a.t <= 0) { a.mode = "walk"; a.bubble = ""; a.cool = 6 }
    a.y = F.surfaceY(s, a.i, p.ch)
    return
  }
  if (a.age > p.life) { a.leaving = true; events.push({ type: "sparkle", x: a.x, y: a.y }); return }
  if (a.cool <= 0 && a.mode !== "jump" && a.mode !== "fall") {
    for (var k = 0; k < others.length; k++) {
      var o = others[k]
      if (Math.abs(o.x - a.x) < p.cw * 6 && Math.abs(o.y - a.y) < p.ch * 6) {
        a.mode = "ho"; a.t = 2.6; a.dir = o.x > a.x ? 1 : -1
        events.push({ type: "ho", x: a.x, y: a.y, who: o.kind || "" })
        return
      }
    }
  }
  walkBasic(F, s, a, dt, p, events, p.speed * 0.6)
}

// Where Santa arrives: the village ground if there is one, else the longest
// walkable run. Returns a cell or -1.
function santaSpot(F, s, site, random) {
  if (site) {
    for (var t = 0; t < 40; t++) {
      var c = site.c0 + 4 + Math.floor(random() * Math.max(1, site.c1 - site.c0 - 8)), i = site.row * s.w + c
      if (F.walkable(s, i)) return i
    }
  }
  var best = -1, bestLen = 0
  for (var q = 0; q < s.bases.length; q += Math.max(1, Math.floor(s.bases.length / 400))) {
    var b = s.bases[q]
    if (!F.walkable(s, b)) continue
    var len = 0, k = b
    while (len < 60 && F.walkable(s, s.nbR[k])) { k = s.nbR[k]; len++ }
    if (len > bestLen) { bestLen = len; best = s.nbR[b] >= 0 ? s.nbR[b] : b }
  }
  return bestLen >= 10 ? best : -1
}

// ---- seals and holes --------------------------------------------------------------

// One breathing hole per ice pool (its middle cell), up to `max`:
// [{ i, x, y, pool }].
function holes(s, cw, ch, max) {
  var out = []
  for (var q = 0; q < s.pools.length && out.length < max; q++) {
    var cells = s.pools[q].cells, i = cells[Math.floor(cells.length / 2)], col = i % s.w
    out.push({ i: i, x: (col + 0.5) * cw, y: (Math.floor(i / s.w) + 1) * ch, pool: s.pools[q].id })
  }
  return out
}

// Seal at a hole: hidden, then rises, looks about (barks), sometimes hauls
// out onto the ice for a rest, then slips back down.
function stepSeal(a, dt, p, events) {
  var random = p.random
  a.t -= dt; a.phase += dt * 2
  if (a.mode === "under") {
    a.rise = 0
    if (a.t <= 0) { a.mode = "rise"; a.t = 0.6 }
  } else if (a.mode === "rise") {
    a.rise = 1 - a.t / 0.6
    if (a.t <= 0) { a.mode = "look"; a.t = rnd(random, 3, 6); a.rise = 1 }
  } else if (a.mode === "look") {
    a.dir = Math.sin(a.phase) > 0 ? 1 : -1
    if (random() < dt * 0.25) events.push({ type: "call", kind: "seal", x: a.x, y: a.y })
    if (a.t <= 0) { if (random() < 0.35) { a.mode = "rest"; a.t = rnd(random, 6, 12) } else { a.mode = "sink"; a.t = 0.6 } }
  } else if (a.mode === "rest") {
    a.rise = 1
    if (a.t <= 0) { a.mode = "sink"; a.t = 0.6 }
  } else if (a.mode === "sink") {
    a.rise = a.t / 0.6
    if (a.t <= 0) { a.mode = "under"; a.t = rnd(random, 15, 50); a.rise = 0; events.push({ type: "splash", x: a.x, y: a.y, kind: "seal" }) }
  }
}

// ---- owls ------------------------------------------------------------------------

// Perches: tree tops, cabin roof apexes and chimneys: [{ x, y }] (px, where
// the owl's feet go).
function perches(treeGeoms, houseGeoms) {
  var out = []
  for (var t = 0; t < treeGeoms.length; t++) { var top = treeGeoms[t].tiers[treeGeoms[t].tiers.length - 1]; out.push({ x: top.apexX, y: top.apexY + 1 }) }
  for (var h = 0; h < houseGeoms.length; h++) {
    var g = houseGeoms[h]
    out.push({ x: g.roof.apexX, y: g.roof.apexY + 1 })
    out.push({ x: g.chimney.x + g.chimney.w / 2, y: g.chimney.y })
  }
  return out
}

function newOwl(random, perchList, w, id) {
  var P = perchList.length ? perchList[Math.floor(random() * perchList.length)] : { x: random() * w, y: -30 }
  return { id: id, kind: "owl", x: P.x, y: P.y, dir: random() < 0.5 ? -1 : 1, mode: "perch", t: rnd(random, 4, 12), phase: 0, alpha: 0, flight: null, perch: P }
}

// Perch, hoot now and then, and fly to another perch (or once round the
// window and back if there's only one) on a curved path, wings flapping.
function stepOwl(a, dt, p, events, perchList) {
  var random = p.random
  a.alpha = Math.min(1, a.alpha + dt)
  if (a.mode === "fly") {
    var F = a.flight
    F.el += dt
    var f = Math.min(1, F.el / F.dur), u = 1 - f
    a.x = u * u * F.x0 + 2 * u * f * F.cx + f * f * F.x1
    a.y = u * u * F.y0 + 2 * u * f * F.cy + f * f * F.y1
    a.dir = F.x1 >= F.x0 ? 1 : -1
    a.phase += dt * (f > 0.75 ? 9 : 16)
    if (f >= 1) { a.mode = "perch"; a.t = rnd(random, 6, 20); a.perch = F.to; a.flight = null }
    return
  }
  a.t -= dt
  if (a.mode === "hoot") { a.phase += dt * 8; if (a.t <= 0) { a.mode = "perch"; a.t = rnd(random, 5, 15) } return }
  if (a.t <= 0) {
    if (random() < 0.3 + 0.5 * (p.night || 0)) { a.mode = "hoot"; a.t = 1.6; events.push({ type: "call", kind: "owl", x: a.x, y: a.y }); return }
    // Fly somewhere else (a different perch if possible).
    var choices = perchList.filter(function(q) { return Math.abs(q.x - a.x) > 20 || Math.abs(q.y - a.y) > 20 })
    var to = choices.length ? choices[Math.floor(random() * choices.length)] : { x: Math.max(20, Math.min(p.width - 20, a.x + (random() - 0.5) * 300)), y: a.y }
    var dist = Math.abs(to.x - a.x) + Math.abs(to.y - a.y)
    a.flight = { x0: a.x, y0: a.y, x1: to.x, y1: to.y, cx: (a.x + to.x) / 2, cy: Math.min(a.y, to.y) - 40 - dist * 0.25, el: 0, dur: 1.2 + dist / 220, to: to }
    a.mode = "fly"
    return
  }
  // Perched: turn the head now and then (drawn from phase).
  if (random() < dt * 0.3) a.dir = -a.dir
}

// ---- explorer elves ---------------------------------------------------------------

// An elf who sets off from the village to see the rest of the window, then
// finds its way home. home: { row, c0, c1, doors: [x px] }.
// What an explorer sets out to do. Each one out at the same time gets a
// different goal (and "far" ones go opposite ways), so they spread out:
//   high    climb: jump up and use ladders to reach the top of the window
//   low     work downward, hopping to lower lines
//   far     walk to the far edge of the window and back
//   animals seek out reindeer, foxes and penguins to feed them
var GOALS = ["animals", "high", "far", "low"]
function pickGoal(random, taken) {
  var free = GOALS.filter(function(g) { return taken.indexOf(g) < 0 })
  var from = free.length ? free : GOALS
  return from[Math.floor(random() * from.length)]
}

function newExplorer(F, s, home, cw, ch, random, id, others) {
  var door = home.doors[Math.floor(random() * home.doors.length)]
  var col = Math.max(home.c0, Math.min(home.c1, Math.floor(door / cw)))
  var i = home.row * s.w + col
  if (!F.walkable(s, i)) i = F.spawnCell(s, random)
  var a = newWalker(F, s, i, cw, ch, random, "explorer", id)
  a.x = door; a.mode = "walk"; a.alpha = 0
  // Head for the nearer end of the village, and beyond.
  a.dir = col - home.c0 < home.c1 - col ? -1 : 1
  var out = others || []
  a.goal = pickGoal(random, out.map(function(o) { return o.goal }))
  // Head away from the others already out (the other way from the last one).
  if (out.length) a.dir = -out[out.length - 1].heading
  a.heading = a.dir; a.leap = 1; a.fed = 0
  a.explore = rnd(random, 60, 150); a.returning = false; a.homeFor = 0
  a.hat = random() < 0.5 ? "#c0392b" : "#1e8449"; a.pose = ""
  return a
}

function atHome(s, a, home) {
  var r = Math.floor(a.i / s.w), c = a.i % s.w
  return Math.abs(r - home.row) <= 1 && c >= home.c0 && c <= home.c1
}

// A ledge straight above cell i that's too high to jump to (more than
// `reach` rows, up to 40), as a walkable cell, or -1. `want` (optional)
// filters candidate rows.
function ladderUp(F, s, i, reach, want) {
  var col = i % s.w, row = Math.floor(i / s.w)
  for (var up = Math.max(3, reach + 1); up <= 40; up++) {
    var r = row - up
    if (r < 0) break
    for (var dc = 0; dc <= 1; dc++) for (var sg = -1; sg <= 1; sg += 2) {
      var c = col + sg * dc
      if (c < 0 || c >= s.w) continue
      var j = r * s.w + c
      if (F.walkable(s, j) && (s.nbL[j] >= 0 || s.nbR[j] >= 0) && (!want || want(r))) return j
    }
  }
  return -1
}

// Explorer ladder: fetch it (lean it against the ledge), climb, step off at
// the top, and the ladder fades away. a.lad = { x, top, bottom, shown, stage, target }.
function stepLadder(F, s, a, dt, p, events) {
  var L = a.lad, ch = p.ch
  L.t = (L.t || 0) + dt
  if (L.stage === "lean") {
    a.pose = "up"; L.shown = Math.min(1, L.t / 0.8)
    if (L.t >= 0.8) { L.stage = "up"; L.t = 0 }
  } else if (L.stage === "up") {
    a.pose = "climb"; a.phase += dt * 6
    a.y = Math.max(L.top, L.bottom - L.t * ch * 3)
    if (a.y <= L.top) {
      a.i = L.target; a.x = (F.colOf(s, a.i) + 0.5) * p.cw; a.y = F.surfaceY(s, a.i, ch)
      L.stage = "away"; L.t = 0; a.mode = "walk"; a.pose = ""
      events.push({ type: "climbed", x: a.x, y: a.y })
    }
    return
  }
  if (L.stage === "away") { L.shown = Math.max(0, 1 - L.t / 0.8); if (L.shown <= 0) a.lad = null }
}

function stepExplorer(F, s, a, dt, p, events, home) {
  var random = p.random, cw = p.cw, ch = p.ch
  if (a.mode === "inside") { a.alpha = Math.max(0, a.alpha - dt * 3); if (a.alpha <= 0) a.gone = true; return }
  a.alpha = Math.min(1, a.alpha + dt * 2)
  if (a.lad && a.lad.stage !== "away") { stepLadder(F, s, a, dt, p, events); return }
  if (a.lad) stepLadder(F, s, a, dt, p, events) // ladder fading behind it
  if (a.mode === "feed") {
    // Holding out food until the animal has eaten.
    a.t -= dt; a.pose = "feed"
    if (a.t <= 0) { a.mode = "walk"; a.pose = ""; a.food = "" }
    a.y = F.surfaceY(s, a.i, ch)
    return
  }
  if (a.mode === "skates") {
    // Kneeling at the edge of the ice to put skates on or take them off.
    a.t -= dt; a.pose = "kneel"
    if (a.t <= 0) { a.skates = !a.skates; a.mode = "walk"; a.pose = "" }
    a.y = F.surfaceY(s, a.i, ch)
    return
  }
  a.explore -= dt
  if (!a.returning && a.explore <= 0) { a.returning = true; a.homeFor = 0 }
  if (a.returning) {
    a.homeFor += dt
    var homeX = (home.c0 + home.c1) / 2 * cw
    if (atHome(s, a, home) && a.mode !== "jump" && a.mode !== "fall") {
      // Back in the village: in through the nearest door.
      var best = home.doors[0]
      for (var d = 1; d < home.doors.length; d++) if (Math.abs(home.doors[d] - a.x) < Math.abs(best - a.x)) best = home.doors[d]
      if (Math.abs(best - a.x) < p.speed * dt * 1.5) { a.mode = "inside"; a.pose = ""; events.push({ type: "home", x: a.x, y: a.y }); return }
      a.dir = best > a.x ? 1 : -1
      if (a.mode === "idle" || a.mode === "look") a.mode = "walk"
    } else if (a.mode === "walk" || a.mode === "idle") {
      a.dir = homeX > a.x ? 1 : -1
      // Hop up or down toward the village's row when a ledge is in reach.
      var row = Math.floor(a.i / s.w)
      if (row !== home.row && random() < dt * 1.5) {
        var hop = F.findJump(s, a.i, a.dir, random, true, p.jumpUp)
        if (hop < 0) hop = F.findJump(s, a.i, -a.dir, random, true, p.jumpUp)
        if (hop >= 0 && Math.abs(Math.floor(hop / s.w) - home.row) < Math.abs(row - home.row)) { F.startJump(s, a, hop, cw, ch); a.pose = "up"; return }
        // Home is higher up than a jump: get the ladder out.
        if (p.ladders && row > home.row && !a.skates) {
          var up = ladderUp(F, s, a.i, p.jumpUp || 6, function(r) { return r >= home.row - 1 })
          if (up >= 0) { startLadder(F, s, a, up, p); return }
        }
      }
    }
    // Lost for too long: give up and pop home.
    if (a.homeFor > 120 && a.mode !== "jump" && a.mode !== "fall") { a.mode = "inside"; events.push({ type: "home", x: a.x, y: a.y }); return }
  }
  if (a.mode === "look") {
    a.t -= dt; a.pose = "look"
    if (a.t <= 0) { a.mode = "walk"; a.pose = "" }
    a.y = F.surfaceY(s, a.i, ch)
    return
  }
  // Exploring: stop now and then to look about, wave at whoever is near.
  if (a.mode === "walk" && !a.returning && random() < dt * 0.12) { a.mode = "look"; a.t = rnd(random, 1, 2.5); return }
  var others = p.others || []
  if (a.mode === "walk" && (a.cool || 0) <= 0) {
    for (var k = 0; k < others.length; k++) {
      var o = others[k]
      if (Math.abs(o.x - a.x) < cw * 5 && Math.abs(o.y - a.y) < ch * 4) {
        a.dir = o.x > a.x ? 1 : -1
        if (p.feed && canFeed(o)) { feed(a, o, events); return }
        a.mode = "look"; a.t = 1.5; a.pose = "up"; a.cool = 10; events.push({ type: "wave", x: a.x, y: a.y, who: o.kind }); return
      }
    }
  }
  if (a.cool > 0) a.cool -= dt
  if (!a.returning && (a.mode === "walk" || a.mode === "idle") && steerGoal(F, s, a, dt, p, home)) return
  // Now and then, a ledge high above that's out of jumping reach: ladder.
  if (p.ladders && !a.returning && a.mode === "walk" && !a.skates && (a.ladCool || 0) <= 0 && random() < dt * (a.goal === "high" ? 0.8 : a.goal === "low" ? 0 : 0.15)) {
    a.ladCool = 6
    var hi = ladderUp(F, s, a.i, p.jumpUp || 6)
    if (hi >= 0) { startLadder(F, s, a, hi, p); a.ladCool = 40; return }
  }
  if (a.ladCool > 0) a.ladCool -= dt
  // Ice ahead: skates on at the edge; off the ice, skates off.
  if (a.mode === "walk" && s.ice) {
    var nx = a.dir > 0 ? s.nbR[a.i] : s.nbL[a.i]
    var under = s.ice[a.i] === 1, ahead = nx >= 0 && s.ice[nx] === 1
    if (p.skating && !a.skates && ahead && !under) { a.mode = "skates"; a.t = 0.9; return }
    if (a.skates && !under && !ahead) { a.mode = "skates"; a.t = 0.9; return }
  }
  // Explorers keep going the way they're heading; only the end of a ledge
  // with nowhere to jump turns them round.
  if (!a.returning && (a.mode === "walk" || a.mode === "idle")) a.dir = a.heading
  var before = a.mode
  walkBasic(F, s, a, dt, p, events, p.speed * 0.75 * (a.skates ? 1.8 : 1))
  if (!a.returning && before === "walk" && a.mode === "idle" && a.dir !== a.heading) {
    // Nowhere further to go this way: a "far" explorer has arrived.
    if (a.goal === "far") { a.returning = true; a.homeFor = 0 }
    a.heading = a.dir
  }
  if (!a.returning && a.mode === "idle") a.t = Math.min(a.t, 0.6)
  if (a.skates && a.mode === "walk") a.phase -= dt * 0.75 * p.speed * 0.25 // long glides, not quick steps
  a.pose = a.mode === "jump" ? "up" : a.mode === "fall" ? "tuck" : a.skates && a.mode === "walk" ? "skate" : ""
}

function startLadder(F, s, a, target, p) {
  var x = (F.colOf(s, target) + 0.5) * p.cw
  a.x = x; a.dir = 1; a.mode = "ladder"
  a.lad = { x: x, top: F.surfaceY(s, target, p.ch), bottom: a.y, shown: 0, stage: "lean", t: 0, target: target }
}

// Animals an explorer can feed: reindeer (a carrot), foxes and penguins (a
// fish), when they're standing about rather than mid-jump.
function canFeed(o) {
  var r = o.ref
  if (!r || r.gone || r.fedFor > 0) return false
  if (o.kind === "fox" || o.kind === "penguin") return r.mode === "walk" || r.mode === "idle"
  return (o.kind === "" || o.kind === "calf" || o.kind === "cow" || o.kind === "bull" || o.kind === "deer") && r.mode !== "jump" && r.mode !== "fall" && r.mode !== "slip"
}
function feed(a, o, events) {
  var r = o.ref, fish = o.kind === "fox" || o.kind === "penguin"
  a.mode = "feed"; a.t = 4; a.pose = "feed"; a.food = fish ? "fish" : "carrot"; a.cool = 12; a.fed++
  r.dir = a.x > r.x ? 1 : -1
  if (fish) { r.mode = "idle"; r.t = 4.2 } else { r.mode = "fed"; r.t = 4.2 }
  r.fedFor = 20 // don't feed the same animal again straight away
  events.push({ type: "feed", x: a.x, y: a.y, who: o.kind || "reindeer" })
  // The animal-seeker heads home after feeding a few.
  if (a.goal === "animals" && a.fed >= 3) { a.returning = true; a.homeFor = 0 }
}

// Steer toward the explorer's goal; true if it started a move this step.
function steerGoal(F, s, a, dt, p, home) {
  var random = p.random, cw = p.cw, ch = p.ch, row = Math.floor(a.i / s.w)
  function hopToward(better) {
    var j = F.findJump(s, a.i, a.dir, random, true, p.jumpUp)
    if (j < 0 || !better(Math.floor(j / s.w))) j = F.findJump(s, a.i, -a.dir, random, true, p.jumpUp)
    if (j >= 0 && better(Math.floor(j / s.w))) { F.startJump(s, a, j, cw, ch); a.pose = "up"; return true }
    return false
  }
  if (a.goal === "high") {
    if (random() < dt * 1.2 && hopToward(function(r) { return r < row })) return true
    if (row < 6) { a.returning = true; a.homeFor = 0 } // reached the top
  } else if (a.goal === "low") {
    if (random() < dt * 1.2 && hopToward(function(r) { return r > row })) return true
    if (row > s.h - 6) { a.returning = true; a.homeFor = 0 }
  } else if (a.goal === "far") {
    var c = a.i % s.w
    if ((a.heading < 0 && c < 4) || (a.heading > 0 && c > s.w - 5)) { a.returning = true; a.homeFor = 0 }
  } else if (a.goal === "animals") {
    // Make for the nearest animal that can be fed, hopping toward its line.
    var best = null, bd = 1e9, list = p.others || []
    for (var k = 0; k < list.length; k++) {
      if (!canFeed(list[k])) continue
      var d = Math.abs(list[k].x - a.x) + Math.abs(list[k].y - a.y) * 2
      if (d < bd) { bd = d; best = list[k] }
    }
    if (best) {
      a.heading = best.x > a.x ? 1 : -1
      var trow = Math.floor(best.y / ch) - 1
      if (Math.abs(trow - row) > 1 && random() < dt * 1.5 && hopToward(function(r) { return Math.abs(r - trow) < Math.abs(row - trow) })) return true
    }
  }
  return false
}
