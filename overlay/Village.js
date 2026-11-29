.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Elf village for Terminal Snow: finds the longest open ledge with clear
// space above, lays out cottages and a workshop along it, turns their roofs
// into snow-holding ledges, and moves elves between the doors. Pure JS for
// node tests.

function seeded(seed) {
  var x = (seed | 0) || 1
  return function() { x = (x * 16807) % 2147483647; return x / 2147483647 }
}

function baseMap(L) {
  var m = new Uint8Array(L.w * L.h)
  for (var i = 0; i < L.bases.length; i++) m[L.bases[i]] = 1
  return m
}

// The best stretch of ground: { row, c0, c1 } with `room` rows clear above
// every column, at least `minLen` long; longest wins, lower breaks ties.
// Gaps of up to 2 cells in a ledge are bridged.
function findSite(L, room, minLen) {
  var map = baseMap(L), w = L.w, h = L.h
  var rows = {}
  for (var i = 0; i < L.bases.length; i++) { var b = L.bases[i], r = Math.floor(b / w); (rows[r] || (rows[r] = [])).push(b % w) }
  var best = null
  for (var rk in rows) {
    var row = Number(rk)
    if (row - room - 1 < 0) continue
    var cols = rows[rk].sort(function(a, b) { return a - b })
    var start = -1, last = -10
    function consider(c0, c1) {
      // Split at columns without headroom.
      var s0 = -1
      for (var c = c0; c <= c1 + 1; c++) {
        var clear = c <= c1
        for (var y = row - room; clear && y <= row - 1; y++) if (map[y * w + c]) clear = false
        if (clear && s0 < 0) s0 = c
        if (!clear && s0 >= 0) {
          var len = c - s0
          if (len >= minLen && (!best || len > best.c1 - best.c0 + 1 || (len === best.c1 - best.c0 + 1 && row > best.row)))
            best = { row: row, c0: s0, c1: c - 1 }
          s0 = -1
        }
      }
    }
    for (var k = 0; k < cols.length; k++) {
      var col = cols[k]
      if (start < 0) start = col
      else if (col - last > 3) { consider(start, last); start = col }
      last = col
    }
    if (start >= 0) consider(start, last)
  }
  return best
}

// Houses along the site: the workshop near the middle, cottages either
// side. House: { col, w, wallH, roofH, workshop, wall, roof, door, windows }.
function layout(site, count, seed) {
  var r = seeded(seed)
  // Log tones (weathered pine to dark spruce) and shingle roofs.
  var walls = ["#7a4b2a", "#8a5a33", "#6b4226", "#94633a", "#5e3b22"]
  var roofs = ["#3b2f2a", "#4a3a2e", "#2f3b33", "#45332b"]
  var span = site.c1 - site.c0 + 1
  var plan = []
  for (var n = 0; n < count; n++) {
    var workshop = n === 0
    plan.push({ w: workshop ? 13 : 7 + Math.floor(r() * 3), gap: 3 + Math.floor(r() * 4), workshop: workshop })
  }
  // A plaza for the village tree, just right of the workshop (the gap
  // before the house that follows it, or room at the end).
  var PLAZA = 12
  // Drop cottages until it fits.
  function width() { var t = PLAZA; for (var i = 0; i < plan.length; i++) t += plan[i].w + (i ? plan[i].gap : 0); return t }
  while (plan.length > 1 && width() > span - 2) plan.pop()
  if (width() > span - 2) return []
  // Workshop in the middle of the order.
  var order = plan.slice(1)
  order.splice(Math.floor(order.length / 2), 0, plan[0])
  var x = site.c0 + Math.floor((span - width()) / 2)
  var houses = []
  for (var j = 0; j < order.length; j++) {
    var p = order[j]
    if (j) x += p.gap
    if (j && order[j - 1].workshop) x += PLAZA
    houses.push({
      col: x + Math.floor(p.w / 2), w: p.w, row: site.row,
      wallH: p.workshop ? 6 : 4 + Math.floor(r() * 2), roofH: p.workshop ? 4 : 3 + Math.floor(r() * 2),
      workshop: p.workshop,
      wall: p.workshop ? "#8e2f26" : walls[Math.floor(r() * walls.length)],
      roof: p.workshop ? "#1f5a36" : roofs[Math.floor(r() * roofs.length)],
      chimney: r() < 0.5 ? -1 : 1,
      windows: p.workshop ? 3 : 1 + Math.floor(r() * 2),
      seed: 1 + Math.floor(r() * 1e6)
    })
    x += p.w
  }
  return houses
}

// House shape in pane px.
function geometry(hs, cw, ch) {
  var G = (hs.row + 1) * ch, cx = (hs.col + 0.5) * cw
  var W = hs.w * cw, H = hs.wallH * ch, ov = cw * 0.9
  var roofBase = G - H, apex = roofBase - hs.roofH * ch
  var left = cx - W / 2 - ov, right = cx + W / 2 + ov
  var chX = cx + hs.chimney * W * 0.26, chW = Math.max(3, cw * 1.3)
  // Roof height at the chimney's x, so the chimney rises out of the slope.
  var half = right - cx
  var roofAtCh = roofBase - (roofBase - apex) * Math.max(0, 1 - Math.abs(chX - cx) / half)
  var chTop = Math.min(roofAtCh - ch * 2.2, apex + ch * 0.6)
  var doorW = cw * (hs.workshop ? 2.6 : 1.8), doorH = ch * (hs.workshop ? 3.4 : 2.6)
  var doorX = cx - doorW / 2 + (hs.workshop ? 0 : (hs.seed % 2 ? -1 : 1) * W * 0.18)
  // Windows go in the clear wall either side of the door. Each needs its
  // glass, frame and sill (winOut px past the glass each side) inside the
  // wall, clear of the door frame (and the workshop's pole); ones that don't
  // fit are left out rather than hung off the edge.
  var ww = cw * 1.6, wh = ch * 1.4, winOut = cw * 0.5, gap = cw * 0.6
  var wallL = cx - W / 2, wallR = cx + W / 2
  var doorR = doorX + doorW + (hs.workshop ? cw * 1.3 : 0)
  var spans = [{ a: wallL + winOut + gap * 0.5, b: doorX - winOut - gap, n: 0 },
               { a: doorR + winOut + gap, b: wallR - winOut - gap * 0.5, n: 0 }]
  var pitch = ww + 2 * winOut + gap
  function fits(sp, k) { return k * ww + (k - 1) * (pitch - ww) <= sp.b - sp.a + 1e-6 }
  for (var k = 0; k < hs.windows; k++) {
    // Next window goes in the span with the most room per window.
    var best = -1, room = -1
    for (var q = 0; q < spans.length; q++) {
      var sp = spans[q]
      if (!fits(sp, sp.n + 1)) continue
      var per = (sp.b - sp.a) / (sp.n + 1)
      if (per > room) { room = per; best = q }
    }
    if (best < 0) break
    spans[best].n++
  }
  var wins = []
  for (var q2 = 0; q2 < spans.length; q2++) {
    var s2 = spans[q2]
    if (!s2.n) continue
    var used = s2.n * ww + (s2.n - 1) * (pitch - ww), x0 = s2.a + (s2.b - s2.a - used) / 2
    for (var j = 0; j < s2.n; j++) wins.push({ x: x0 + j * pitch, y: G - H * 0.72, w: ww, h: wh })
  }
  return { cx: cx, ground: G, wall: { x: cx - W / 2, y: roofBase, w: W, h: H },
           roof: { apexX: cx, apexY: apex, leftX: left, rightX: right, baseY: roofBase },
           chimney: { x: chX - chW / 2, y: chTop, w: chW, h: roofAtCh - chTop + ch * 0.5 },
           door: { x: doorX, y: G - doorH, w: doorW, h: doorH }, windows: wins }
}

// Log-cabin drawing for a house, as SVG path strings in pane px (one string
// per fill/stroke style, so House.qml needs only a handful of ShapePaths).
function cabin(hs, cw, ch) {
  var g = geometry(hs, cw, ch), wl = g.wall, t = g.roof
  function f(v) { return v.toFixed(1) }
  function rect(x, y, w, h) { return "M" + f(x) + " " + f(y) + "h" + f(w) + "v" + f(h) + "h" + f(-w) + "Z" }
  function stadium(x, y, w, h) {
    var r = h / 2
    return "M" + f(x + r) + " " + f(y) + "H" + f(x + w - r) + "A" + f(r) + " " + f(r) + " 0 0 1 " + f(x + w - r) + " " + f(y + h)
      + "H" + f(x + r) + "A" + f(r) + " " + f(r) + " 0 0 1 " + f(x + r) + " " + f(y) + "Z"
  }
  function circle(cx, cy, r) {
    return "M" + f(cx - r) + " " + f(cy) + "a" + f(r) + " " + f(r) + " 0 1 0 " + f(2 * r) + " 0a" + f(r) + " " + f(r) + " 0 1 0 " + f(-2 * r) + " 0Z"
  }
  function line(x0, y0, x1, y1) { return "M" + f(x0) + " " + f(y0) + "L" + f(x1) + " " + f(y1) }

  // Walls: stacked logs over dark chinking; corners alternate how far the
  // log ends stick out, like notched corners.
  var n = Math.max(3, Math.round(wl.h / (ch * 0.8))), lh = wl.h / n
  var logs = "", hi = "", ends = "", rings = ""
  for (var i = 0; i < n; i++) {
    var y = wl.y + i * lh, p = cw * (i % 2 ? 0.6 : 0.3), th = lh * 0.9
    var x0 = wl.x - p, x1 = wl.x + wl.w + p
    logs += stadium(x0, y + (lh - th) / 2, x1 - x0, th)
    hi += line(x0 + th, y + lh * 0.3, x1 - th, y + lh * 0.3)
    var er = th * 0.45, ey = y + lh / 2
    ends += circle(x0 + th / 2, ey, er) + circle(x1 - th / 2, ey, er)
    rings += circle(x0 + th / 2, ey, er * 0.45) + circle(x1 - th / 2, ey, er * 0.45)
  }

  // Gable: vertical boards inside a thick roof edge.
  var k = Math.max(ch * 0.9, (t.baseY - t.apexY) * 0.28)
  var gx0 = wl.x, gx1 = wl.x + wl.w, gay = t.apexY + k
  var gable = "M" + f(gx0) + " " + f(t.baseY) + "L" + f(t.apexX) + " " + f(gay) + "L" + f(gx1) + " " + f(t.baseY) + "Z"
  var boards = ""
  var bw = Math.max(2, cw * 0.9)
  for (var bx = gx0 + bw; bx < gx1 - bw * 0.5; bx += bw) {
    var top = t.baseY - (t.baseY - gay) * Math.max(0, 1 - Math.abs(bx - t.apexX) / (t.apexX - gx0))
    if (t.baseY - top > 1) boards += line(bx, t.baseY, bx, top + 0.6)
  }
  // Round vent in the gable, if there's room.
  var ventR = Math.min(cw * 0.55, (t.baseY - gay) * 0.22)
  var vent = ventR > 1.2 ? circle(t.apexX, t.baseY - (t.baseY - gay) * 0.45, ventR) : "M0 0"
  var eave = "M" + f(t.leftX) + " " + f(t.baseY) + "L" + f(t.apexX) + " " + f(t.apexY) + "L" + f(t.rightX) + " " + f(t.baseY)
  // Shingle courses on the roof band: short ticks along each slope.
  var shingles = ""
  var len = Math.hypot(t.apexX - t.leftX, t.baseY - t.apexY), steps = Math.max(2, Math.floor(len / (cw * 1.1)))
  for (var sgn = -1; sgn <= 1; sgn += 2) {
    var ex = sgn < 0 ? t.leftX : t.rightX
    for (var q = 1; q < steps; q++) {
      var u = q / steps, sx = ex + (t.apexX - ex) * u, sy = t.baseY + (t.apexY - t.baseY) * u
      shingles += line(sx, sy + 0.8, sx, sy + k * 0.8)
    }
  }

  // Stone chimney: mortar courses, staggered joints.
  var c = g.chimney, stones = "", rows = Math.max(2, Math.round(c.h / (ch * 0.7))), sh = c.h / rows
  for (var r = 1; r < rows; r++) stones += line(c.x, c.y + r * sh, c.x + c.w, c.y + r * sh)
  for (var r2 = 0; r2 < rows; r2++) { var jx = c.x + c.w * (r2 % 2 ? 0.35 : 0.65); stones += line(jx, c.y + r2 * sh, jx, c.y + (r2 + 1) * sh) }
  var cap = rect(c.x - cw * 0.25, c.y - ch * 0.25, c.w + cw * 0.5, ch * 0.35)

  // Plank door with a Z brace, set in a frame.
  var d = g.door, fr = Math.max(1, cw * 0.25)
  var frame = rect(d.x - fr, d.y - fr, d.w + 2 * fr, d.h + fr)
  var door = rect(d.x, d.y, d.w, d.h)
  var planks = ""
  var pn = hs.workshop ? 4 : 3
  for (var pk = 1; pk < pn; pk++) planks += line(d.x + d.w * pk / pn, d.y, d.x + d.w * pk / pn, d.y + d.h)
  var by0 = d.y + d.h * 0.22, by1 = d.y + d.h * 0.78
  var brace = line(d.x, by0, d.x + d.w, by0) + line(d.x, by1, d.x + d.w, by1) + line(d.x + d.w, by0, d.x, by1)
  var knob = circle(d.x + d.w * (hs.workshop ? 0.5 : 0.8), d.y + d.h * 0.5, Math.max(0.8, cw * 0.15))
  if (hs.workshop) knob = circle(d.x + d.w * 0.44, d.y + d.h * 0.52, Math.max(0.8, cw * 0.13)) + circle(d.x + d.w * 0.56, d.y + d.h * 0.52, Math.max(0.8, cw * 0.13))
  var wreath = hs.workshop ? { x: d.x + d.w / 2, y: d.y + d.h * 0.28, r: Math.min(d.w * 0.26, ch * 0.75) } : null

  // Firewood stacked against the wall, on the side away from the door.
  var side = d.x + d.w / 2 < g.cx ? 1 : -1
  var pr = Math.max(1.2, Math.min(cw, ch) * 0.32), pile = "", pileRings = ""
  var px = side > 0 ? wl.x + wl.w - pr * 7.2 : wl.x + pr * 1.2
  var counts = [3, 2, 1]
  for (var lr = 0; lr < counts.length; lr++)
    for (var m = 0; m < counts[lr]; m++) {
      var ccx = px + pr + lr * pr + m * pr * 2, ccy = g.ground - pr - lr * pr * 1.7
      pile += circle(ccx, ccy, pr); pileRings += circle(ccx, ccy, pr * 0.4)
    }
  // Skip the pile if it would cover a window or the door.
  var pileBox = { x: px, y: g.ground - pr * 5.4, w: pr * 6, h: pr * 5.4 }
  function hit(a, b) { return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h }
  var blocked = hit(pileBox, { x: d.x - fr, y: d.y, w: d.w + 2 * fr, h: d.h })
  for (var wi = 0; wi < g.windows.length; wi++) if (hit(pileBox, g.windows[wi])) blocked = true
  if (blocked || hs.workshop) { pile = "M0 0"; pileRings = "M0 0" }
  if (!boards) boards = "M0 0"

  return { chink: rect(wl.x, wl.y, wl.w, wl.h), logs: logs, logHi: hi, ends: ends, rings: rings, logH: lh,
           gable: gable, boards: boards, vent: vent, eave: eave, shingles: shingles,
           stones: stones, chimneyCap: cap, frame: frame, door: door, planks: planks, brace: brace, knob: knob,
           wreath: wreath, pile: pile, pileRings: pileRings }
}

// Snow cells on a house: the roof (one chain, eave to eave) and the chimney
// top. [{ i, nbL, nbR }]
function cells(hs, w, h, cw, ch) {
  var g = geometry(hs, cw, ch), t = g.roof, half = (t.rightX - t.leftX) / 2
  var out = [], chain = [], lines = []
  for (var col = Math.ceil(t.leftX / cw - 0.5); col <= Math.floor(t.rightX / cw - 0.5); col++) {
    if (col < 0 || col >= w) continue
    var x = (col + 0.5) * cw
    var y = t.baseY - (t.baseY - t.apexY) * Math.max(0, 1 - Math.abs(x - t.apexX) / half)
    var row = Math.round(y / ch) - 1
    if (row >= 0 && row < h) { chain.push(row * w + col); lines.push(y) }
  }
  for (var j = 0; j < chain.length; j++) out.push({ i: chain[j], nbL: j ? chain[j - 1] : -1, nbR: j + 1 < chain.length ? chain[j + 1] : -1, surf: lines[j] })
  var cc0 = Math.ceil(g.chimney.x / cw - 0.5), cc1 = Math.floor((g.chimney.x + g.chimney.w) / cw - 0.5)
  var crow = Math.round(g.chimney.y / ch) - 1, prev = -1
  for (var c = cc0; c <= cc1; c++) {
    if (c < 0 || c >= w || crow < 0) continue
    var ci = crow * w + c
    out.push({ i: ci, nbL: prev, nbR: c < cc1 ? ci + 1 : -1, surf: g.chimney.y - ch * 0.25 })
    prev = ci
  }
  return out
}

// Add extra snow cells (with grip and cap) to a ledge structure.
function mergeCells(L, extra, grip, cap) {
  if (!extra.length) return L
  var taken = {}
  var bases = [], nbL = [], nbR = [], gr = [], cp = [], sf = []
  for (var e = 0; e < extra.length; e++) {
    if (taken[extra[e].i]) continue
    taken[extra[e].i] = true
    bases.push(extra[e].i); nbL.push(extra[e].nbL); nbR.push(extra[e].nbR); gr.push(grip); cp.push(cap); sf.push(extra[e].surf || 0)
  }
  for (var i = 0; i < L.bases.length; i++) {
    if (taken[L.bases[i]]) continue
    bases.push(L.bases[i])
    nbL.push(taken[L.nbL[i]] ? -1 : L.nbL[i])
    nbR.push(taken[L.nbR[i]] ? -1 : L.nbR[i])
    gr.push(L.grip ? L.grip[i] : 0); cp.push(L.cap ? L.cap[i] : 0); sf.push(L.surf ? L.surf[i] || 0 : 0)
  }
  return { w: L.w, h: L.h, bases: bases, nbL: nbL, nbR: nbR, grip: gr, cap: cp, surf: sf }
}

// Ledges with the village's ground (and the space over it) taken out, for
// planting trees around it rather than on it.
function withoutSite(L, site, margin) {
  if (!site) return L
  var bases = [], nbL = [], nbR = []
  for (var i = 0; i < L.bases.length; i++) {
    var b = L.bases[i], c = b % L.w, r = Math.floor(b / L.w)
    if (c >= site.c0 - margin && c <= site.c1 + margin && r >= site.row - 16 && r <= site.row + 1) continue
    bases.push(b); nbL.push(L.nbL[i]); nbR.push(L.nbR[i])
  }
  return { w: L.w, h: L.h, bases: bases, nbL: nbL, nbR: nbR }
}

// Limit snow depth on the village ground (the site row, one row either side)
// to `cap` px: trodden paths. Links between cells are kept, so snow from
// outside can still flow in, but only up to the cap.
function capSite(L, site, cap) {
  if (!site) return L
  var cp = []
  for (var i = 0; i < L.bases.length; i++) {
    var b = L.bases[i], c = b % L.w, r = Math.floor(b / L.w)
    var inSite = c >= site.c0 && c <= site.c1 && r >= site.row - 1 && r <= site.row + 1
    cp.push(inSite ? cap : (L.cap ? L.cap[i] || 0 : 0))
  }
  return { w: L.w, h: L.h, bases: L.bases, nbL: L.nbL, nbR: L.nbR, grip: L.grip, cap: cp, surf: L.surf }
}

// Is the site still good ground? (Most of its columns still have a ledge.)
function siteValid(L, site) {
  if (!site) return false
  var map = baseMap(L), ok = 0, n = site.c1 - site.c0 + 1
  for (var c = site.c0; c <= site.c1; c++) {
    var hit = false
    for (var dr = -1; dr <= 1 && !hit; dr++) { var r = site.row + dr; if (r >= 0 && r < L.h && map[r * L.w + c]) hit = true }
    if (hit) ok++
  }
  return ok >= n * 0.8
}

// ---- elves -------------------------------------------------------------------

function newElf(site, houses, cw, ch, random, id) {
  var hs = houses[Math.floor(random() * houses.length)]
  var x = (hs.col + 0.5) * cw
  return { id: id, x: x, dir: random() < 0.5 ? -1 : 1, mode: "inside", t: random() * 4, phase: 0,
           alpha: 0, target: null, present: null, hat: random() < 0.5 ? "#c0392b" : "#1e8449",
           home: houses.indexOf(hs), act: null, cool: 5 + random() * 10, spin: 0, lift: 0, pose: "", bubble: "",
           skates: false, skating: false }
}

// Door centre of a house, px.
function doorX(hs, cw, ch) { var g = geometry(hs, cw, ch); return g.door.x + g.door.w / 2 }

// p: { cw, ch, random, speed }. groundY(x) gives the snow surface there.
function stepElf(e, site, houses, dt, p, groundY) {
  var random = p.random
  if (e.cool > 0) e.cool -= dt
  if (e.carol) {
    e.act = null; e.spin = 0; e.lift = 0; e.pose = ""; e.bubble = ""
    stepCarol(e, dt, p)
  } else if (e.act) {
    stepAct(e, dt, p, groundY)
    return
  } else if (e.mode === "inside") {
    e.alpha = Math.max(0, e.alpha - dt * 3)
    e.t -= dt
    if (e.t <= 0 && p.bedtime && random() < 0.85) e.t = 30 + random() * 60 // still asleep
    if (e.t <= 0) {
      e.mode = "idle"; e.t = 0.6 + random()
      e.present = random() < 0.35 ? ["#e74c3c", "#3498db", "#f1c40f", "#9b59b6"][Math.floor(random() * 4)] : null
    }
  } else if (e.mode === "idle") {
    e.alpha = Math.min(1, e.alpha + dt * 3)
    e.t -= dt
    if (e.t <= 0) {
      var tgt = houses[Math.floor(random() * houses.length)]
      e.target = doorX(tgt, p.cw, p.ch) + (random() - 0.5) * p.cw * 0.6
      e.dir = e.target > e.x ? 1 : -1
      e.mode = "walk"
    }
  } else if (e.mode === "skates") {
    // Putting skates on (or taking them off) at the edge of the ice.
    e.t -= dt
    if (e.t <= 0) { e.mode = "walk"; e.skates = !e.skates; e.skating = e.skates }
  } else if (e.mode === "walk") {
    e.alpha = Math.min(1, e.alpha + dt * 3)
    // Ice ahead: stop at the edge to put skates on; off the ice, take them off.
    if (p.isIce && p.skating) {
      var ahead = p.isIce(e.x + e.dir * p.cw * 0.8), under = p.isIce(e.x)
      if (!e.skates && ahead && !under) { e.mode = "skates"; e.t = 0.9; e.pose = "kneel"; e.y = groundY(e.x); return }
      if (e.skates && !under && !ahead) { e.mode = "skates"; e.t = 0.9; e.pose = "kneel"; e.y = groundY(e.x); return }
    }
    e.pose = e.skates ? "skate" : ""
    e.phase += dt * (e.skates ? 4 : 9)
    var step = p.speed * dt * (e.skates ? 1.8 : 1)
    if (Math.abs(e.target - e.x) <= step) {
      e.x = e.target
      // Late at night they go to bed; in December they're out and about more.
      if (random() < (p.bedtime ? 0.95 : 0.55)) {
        e.mode = "inside"; e.present = null
        e.t = p.bedtime ? 60 + random() * 120 : (3 + random() * 6) * (1 - Math.min(24, p.advent || 0) / 40)
      }
      else { e.mode = "idle"; e.t = 1 + random() * 3 }
    } else e.x += e.dir * step
  }
  var lo = site.c0 * p.cw, hi = (site.c1 + 1) * p.cw
  e.x = Math.max(lo, Math.min(hi, e.x))
  e.y = groundY(e.x)
}


// ---- the village tree and carols ----------------------------------------------

// The plaza beside the workshop: { col, c0, c1, row } in cells. The tree
// stands at `col`; singers stand across c0..c1 (and spill along the street
// when there are many of them).
function plaza(site, houses) {
  if (!site || !houses.length) return null
  var wi = 0
  for (var k = 0; k < houses.length; k++) if (houses[k].workshop) wi = k
  var ws = houses[wi], left = ws.col + Math.ceil(ws.w / 2) + 1
  var right = wi + 1 < houses.length ? houses[wi + 1].col - Math.floor(houses[wi + 1].w / 2) - 1 : Math.min(site.c1, left + 12)
  if (right - left < 4) return null
  return { col: Math.round((left + right) / 2), c0: left, c1: right, row: site.row }
}

// A large decorated Christmas tree for the plaza, in Trees.js's format.
function villageTree(pz, seed) {
  if (!pz) return null
  return { col: pz.col, row: pz.row, seed: seed || 4242, style: "christmas", size: "large", model: "christmas",
           scale: 1.1, tiers: 4, green: "#1e6b3c", edge: "#14502b", shade: "", village: true }
}

// Where each of n singers stands, px: alternating either side of the tree,
// nearest first, `gap` px apart, all inside the site.
function carolSpots(pz, site, n, cw) {
  var cx = (pz.col + 0.5) * cw, gap = cw * 2.3, first = cw * 2.6, out = []
  var lo = site.c0 * cw + cw, hi = (site.c1 + 1) * cw - cw
  for (var i = 0; i < n; i++) {
    var side = i % 2 ? 1 : -1, rank = Math.floor(i / 2)
    var x = cx + side * (first + rank * gap)
    out.push(Math.max(lo, Math.min(hi, x)))
  }
  return out
}

// Start a carol: every elf heads for its spot (coming out of doors first).
function startCarol(elves, pz, site, cw) {
  var spots = carolSpots(pz, site, elves.length, cw)
  // Nearest elf to each spot, so they don't cross paths more than needed.
  var free = elves.slice()
  for (var i = 0; i < spots.length; i++) {
    var best = 0
    for (var j = 1; j < free.length; j++) if (Math.abs(free[j].x - spots[i]) < Math.abs(free[best].x - spots[i])) best = j
    var e = free.splice(best, 1)[0]
    e.carol = { x: spots[i], treeX: (pz.col + 0.5) * cw }
    e.present = null
    if (e.mode === "inside") { e.mode = "idle"; e.t = 0.2 }
    e.target = spots[i]
  }
}

// Has (nearly) everyone arrived and started singing?
function carolReady(elves) {
  var n = 0, singing = 0
  for (var i = 0; i < elves.length; i++) if (elves[i].carol) { n++; if (elves[i].mode === "sing") singing++ }
  return n > 0 && singing >= Math.ceil(n * 0.8)
}

// The carol is over: everyone goes back to their business.
function endCarol(elves, random) {
  for (var i = 0; i < elves.length; i++) {
    var e = elves[i]
    if (!e.carol) continue
    e.carol = null
    e.mode = "idle"; e.t = 0.5 + random() * 2
  }
}

// Carol step for one elf (called by stepElf while e.carol is set).
function stepCarol(e, dt, p) {
  e.alpha = Math.min(1, e.alpha + dt * 3)
  var tgt = e.carol.x, step = p.speed * 1.3 * dt
  if (e.mode !== "sing") {
    e.mode = "walk"
    e.dir = tgt > e.x ? 1 : -1
    e.phase += dt * 11
    if (Math.abs(tgt - e.x) <= step) { e.x = tgt; e.mode = "sing"; e.phase = Math.random() * 6 }
    else e.x += e.dir * step
  } else {
    // Face the tree and sway with the music.
    e.dir = e.carol.treeX >= e.x ? 1 : -1
    e.phase += dt * 4
  }
}


// ---- elf life: chats, gymnastics, snowmen, angels, sweeping, feeding, ladders --

var ELVISH = ["ael", "lin", "thë", "quor", "mír", "sil", "van", "dor", "ië", "nal", "wen", "ros", "tal", "fin", "yul", "ëth", "lor", "ná", "sí", "omë"]
var DEFAULT_FRIENDS = ["Dasher", "Dancer", "Prancer", "Vixen", "Comet", "Cupid", "Donner", "Blitzen", "Rudolph"]

function friendList(text) {
  var out = []
  String(text || "").split(",").forEach(function(n) { n = n.trim().slice(0, 24); if (n) out.push(n) })
  return out.length ? out : DEFAULT_FRIENDS
}

// A line of elvish, `n` words, maybe ending in a question.
function elvish(random, n, ask) {
  var w = []
  for (var i = 0; i < n; i++) {
    var word = ELVISH[Math.floor(random() * ELVISH.length)]
    if (random() < 0.5) word += ELVISH[Math.floor(random() * ELVISH.length)]
    w.push(word)
  }
  var line = w.join(" ")
  return line.charAt(0).toUpperCase() + line.slice(1) + (ask ? "?" : random() < 0.3 ? "!" : ".")
}

function visibleOut(e) { return !e.act && !e.carol && (e.mode === "walk" || e.mode === "idle") && e.alpha >= 0.99 }

// Village world state for the director.
function newWorld() { return { snowmen: [], angels: [], ladders: [], events: [], snowballs: [], prints: [] } }

// Snow on the site row at column col (a base, not ice), or -1.
function siteCell(S, site, col) {
  if (!S || col < site.c0 || col > site.c1) return -1
  var i = site.row * S.w + col
  return S.isBase[i] && !(S.ice && S.ice[i]) ? i : -1
}
function touch(S, i) { if (!S.activeFlag[i]) { S.activeFlag[i] = 1; S.active.push(i) } }

// Take up to `amount` px of snow from the cells within `reach` of col,
// nearest first; returns how much was taken.
function takeSnow(S, site, col, reach, amount) {
  var got = 0
  for (var d = 0; d <= reach && got < amount; d++) {
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      if (d === 0 && sgn > 0) continue
      var i = siteCell(S, site, col + sgn * d)
      if (i < 0) continue
      var t = Math.min(S.depth[i], amount - got)
      if (t > 0) { S.depth[i] -= t; got += t; touch(S, i) }
    }
  }
  return got
}
function snowNear(S, site, col, reach) {
  var t = 0
  for (var d = -reach; d <= reach; d++) { var i = siteCell(S, site, col + d); if (i >= 0) t += S.depth[i] }
  return t
}

// Columns kept clear for objects: doors, the tree, other snowmen.
function freeSpot(site, houses, world, pz, col, cw, ch) {
  for (var k = 0; k < houses.length; k++) {
    var g = geometry(houses[k], cw, ch), dc = (g.door.x + g.door.w / 2) / cw
    if (Math.abs(col - dc) < 3) return false
  }
  if (pz && Math.abs(col - pz.col) < 5) return false
  for (var m = 0; m < world.snowmen.length; m++) if (Math.abs(world.snowmen[m].x / cw - col) < 6) return false
  return col > site.c0 + 2 && col < site.c1 - 2
}

// A ledge above the site an elf could reach with a ladder: the first
// walkable base 4-40 rows up within 2 columns, as { col, row }, or null.
// No ledge above? A cabin's eaves: the wall top at the end nearer col.
function eaveTarget(houses, col, cw, ch) {
  var best = null, bd = 1e9
  for (var k = 0; k < houses.length; k++) {
    var g = geometry(houses[k], cw, ch)
    var ends = [g.wall.x + cw * 0.6, g.wall.x + g.wall.w - cw * 0.6]
    for (var q = 0; q < 2; q++) {
      var d = Math.abs(ends[q] / cw - col)
      if (d < bd) { bd = d; best = { x: ends[q], top: g.wall.y, house: k, side: q ? 1 : -1 } }
    }
  }
  return best
}

function ladderTarget(S, site, col) {
  for (var up = 4; up <= 40; up++) {
    var row = site.row - up
    if (row < 0) break
    for (var dc = 0; dc <= 2; dc++) for (var sg = -1; sg <= 1; sg += 2) {
      var c = col + sg * dc
      if (c < 0 || c >= S.w) continue
      var i = row * S.w + c
      if (S.isBase[i] && !(S.grip && S.grip[i] > 0) && (S.nbL[i] >= 0 || S.nbR[i] >= 0)) return { col: c, row: row, i: i }
    }
  }
  return null
}

// Decide who starts what. ctx: { S, site, houses, plaza, deer, cfg, cw, ch,
// random, friends, groundY }. Call once per tick before stepping the elves.
function director(elves, world, dt, ctx) {
  var cfg = ctx.cfg, random = ctx.random, cw = ctx.cw, ch = ctx.ch
  var free = elves.filter(function(e) { return visibleOut(e) && e.cool <= 0 })
  // Three together: gymnastics.
  if (cfg.elfGym && free.length >= 3) {
    for (var a = 0; a < free.length; a++) {
      var near = free.filter(function(o) { return Math.abs(o.x - free[a].x) < cw * 4 })
      if (near.length >= 3 && random() < dt * 0.5) { startGym(near.slice(0, 3), ctx); return }
    }
  }
  // Two a little apart, with snow about: a snowball fight.
  if (cfg.snowballs && free.length >= 2 && random() < dt * 0.25) {
    for (var sa = 0; sa < free.length; sa++) for (var sb = sa + 1; sb < free.length; sb++) {
      var gap = Math.abs(free[sa].x - free[sb].x) / cw
      if (gap >= 5 && gap <= 16 && snowNear(ctx.S, ctx.site, Math.floor(free[sa].x / cw), 3) > ch * 0.6) {
        var fight = { volleys: 3 + Math.floor(random() * 3) }
        startAct(free[sa], { kind: "snowball", t: 0, dur: 99, foe: free[sb], fight: fight, turn: true, wait: 0.3 })
        startAct(free[sb], { kind: "snowball", t: 0, dur: 99, foe: free[sa], fight: fight, turn: false, wait: 1.0 })
        return
      }
    }
  }
  // Two meeting: a chat.
  if (cfg.elfChat && free.length >= 2) {
    for (var i = 0; i < free.length; i++) for (var j = i + 1; j < free.length; j++) {
      var A = free[i], B = free[j]
      if (Math.abs(A.x - B.x) < cw * 2.4 && (A.mode === "walk" || B.mode === "walk") && random() < 0.35) { startChat(A, B, ctx); return }
      else if (Math.abs(A.x - B.x) < cw * 2.4) { A.cool = Math.max(A.cool, 3); B.cool = Math.max(B.cool, 3) }
    }
  }
  for (var k = 0; k < free.length; k++) {
    var e = free[k], col = Math.floor(e.x / cw)
    // A reindeer close by: feed it.
    if (cfg.feedReindeer && ctx.deer) {
      for (var d = 0; d < ctx.deer.length; d++) {
        var R = ctx.deer[d]
        if (R.gone || R.mode === "jump" || R.mode === "fall" || R.mode === "fed") continue
        var rrow = Math.floor(R.i / ctx.S.w)
        if (Math.abs(rrow - ctx.site.row) <= 2 && Math.abs(R.x - e.x) < cw * 6 && Math.abs(R.x - e.x) > cw * 1.5 && random() < dt * 0.6) {
          startAct(e, { kind: "feed", t: 0, dur: 5, deer: R }); e.dir = R.x > e.x ? 1 : -1
          R.mode = "fed"; R.t = 5; R.dir = e.x > R.x ? 1 : -1
          world.events.push({ type: "feed", x: e.x })
          break
        }
      }
      if (e.act) continue
    }
    if (e.mode !== "idle") continue
    var r = random()
    // A half-built snowman nearby: carry on with it once there's snow again.
    var unfinished = null
    for (var u2 = 0; u2 < world.snowmen.length; u2++) { var w2 = world.snowmen[u2]; if (w2.mass < w2.need && !w2.melt && Math.abs(w2.x - e.x) < cw * 30) unfinished = w2 }
    if (cfg.snowmen && unfinished && r < dt * 0.05 && snowNear(ctx.S, ctx.site, Math.floor(unfinished.x / cw), 14) > ch * 1.5) {
      startAct(e, { kind: "snowman", t: 0, dur: 14, man: unfinished })
      continue
    }
    if (cfg.snowmen && world.snowmen.length < 2 && r < dt * 0.02 && freeSpot(ctx.site, ctx.houses, world, ctx.plaza, col, cw, ch) && snowNear(ctx.S, ctx.site, col, 8) > ch * 4) {
      var sm = { x: e.x + e.dir * cw * 1.6, mass: 0, need: ch * 6, hat: random() < 0.5, scarf: ["#c0392b", "#2980b9", "#27ae60", "#8e44ad"][Math.floor(random() * 4)], age: 0, melt: 0 }
      world.snowmen.push(sm)
      startAct(e, { kind: "snowman", t: 0, dur: 14, man: sm })
    } else if (cfg.snowAngels && r < dt * 0.032 && r >= dt * 0.02 && snowNear(ctx.S, ctx.site, col, 3) > ch * 1.2 && freeSpot(ctx.site, ctx.houses, world, ctx.plaza, col, cw, ch)) {
      startAct(e, { kind: "angel", t: 0, dur: 4.2 })
    } else if (cfg.sweeping && r < dt * 0.05 && r >= dt * 0.032 && e.home >= 0 && ctx.houses[e.home]) {
      var dx = doorX(ctx.houses[e.home], cw, ch)
      if (snowNear(ctx.S, ctx.site, Math.floor(dx / cw), 2) > ch * 0.8) { e.target = dx; startAct(e, { kind: "sweep", t: 0, dur: 6, door: dx, walking: true }) }
    } else if (cfg.sledging && r < dt * 0.066 && r >= dt * 0.058 && ctx.houses.length && world.ladders.length < 2) {
      var hk = 0, hd = 1e9
      for (var hq = 0; hq < ctx.houses.length; hq++) { var hx = geometry(ctx.houses[hq], cw, ch).cx; if (Math.abs(hx - e.x) < hd) { hd = Math.abs(hx - e.x); hk = hq } }
      startSledge(e, world, ctx.houses, hk, random() < 0.5 ? -1 : 1, cw, ch, ctx.groundY)
    } else if (cfg.ladders && r < dt * 0.058 && r >= dt * 0.05) {
      var tg = ladderTarget(ctx.S, ctx.site, col)
      var lad = tg ? { x: (tg.col + 0.5) * cw, top: (tg.row + 1) * ch - ctx.S.depth[tg.i], shown: 0 } : null
      if (!lad) { var ev2 = eaveTarget(ctx.houses, col, cw, ch); if (ev2) lad = { x: ev2.x, top: ev2.top, shown: 0, eave: ev2 } }
      if (lad && world.ladders.length < 2) {
        lad.bottom = ctx.groundY(lad.x)
        world.ladders.push(lad)
        startAct(e, { kind: "ladder", t: 0, ladder: lad, stage: "carry" })
      }
    }
  }
}

function startAct(e, act) { e.act = act; e.mode = "act"; e.pose = ""; e.bubble = ""; e.spin = 0; e.lift = 0; e.present = act.kind === "chat" ? e.present : null }
function endAct(e, random, cool) {
  e.act = null; e.mode = "idle"; e.t = 0.8 + random() * 2; e.pose = ""; e.bubble = ""; e.spin = 0; e.lift = 0
  e.cool = cool
}

function startChat(A, B, ctx) {
  var random = ctx.random, friends = ctx.friends
  var name = friends[Math.floor(random() * friends.length)]
  var nice = random() < 0.72
  var lines = [
    { who: 0, text: elvish(random, 2, false) + " " + name + "?" },
    { who: 1, text: elvish(random, 3, false) },
    { who: 0, text: elvish(random, 2, true) },
    { who: 1, text: name + ": " + (nice ? "nice ★" : "naughty…") },
    { who: 0, text: nice ? elvish(random, 1, false) + " 🎁" : elvish(random, 1, false) + " (coal)" }
  ]
  var mid = (A.x + B.x) / 2, gap = ctx.cw * 1.3
  var left = A.x <= B.x ? A : B, right = left === A ? B : A
  var shared = { lines: lines, nice: nice, name: name }
  startAct(left, { kind: "chat", t: 0, dur: lines.length * 2 + 0.6, chat: shared, me: left === A ? 0 : 1, spot: mid - gap, face: 1 })
  startAct(right, { kind: "chat", t: 0, dur: lines.length * 2 + 0.6, chat: shared, me: right === A ? 0 : 1, spot: mid + gap, face: -1 })
}

function startGym(trio, ctx) {
  var mid = (trio[0].x + trio[1].x + trio[2].x) / 3, u = ctx.cw * 0.62
  var roles = [{ spot: mid - u * 1.0, role: "base" }, { spot: mid + u * 1.0, role: "base" }, { spot: mid, role: "top" }]
  for (var k = 0; k < 3; k++) startAct(trio[k], { kind: "gym", t: 0, dur: 9.6, role: roles[k].role, spot: roles[k].spot, side: k === 0 ? -1 : 1, u: u })
}

// Walk toward x; true when there.
function walkTo(e, x, dt, p) {
  var step = p.speed * dt
  if (Math.abs(x - e.x) <= step) { e.x = x; return true }
  e.dir = x > e.x ? 1 : -1; e.x += e.dir * step; e.phase += dt * 9; e.pose = "walking"
  return false
}

// Advance an elf's activity. p as for stepElf, plus p.world, p.S, p.site.
function stepAct(e, dt, p, groundY) {
  var A = e.act, random = p.random, W = p.world
  A.t += dt
  e.alpha = Math.min(1, e.alpha + dt * 3)
  var lo = p.site.c0 * p.cw, hi = (p.site.c1 + 1) * p.cw
  if (A.kind === "chat") {
    if (!walkTo(e, Math.max(lo, Math.min(hi, A.spot)), dt, p) && A.t < 2) { e.y = groundY(e.x); return }
    e.pose = ""; e.dir = A.face
    var k = Math.min(A.chat.lines.length - 1, Math.floor(Math.max(0, A.t - 0.5) / 2))
    var line = A.chat.lines[k]
    e.bubble = line.who === A.me && (A.t - 0.5) % 2 < 1.75 ? line.text : ""
    e.phase += dt * 3
    if (A.t >= A.dur) {
      // The nice verdict: one of them fetches a present from home.
      var fetch = A.me === 1 && A.chat.nice
      endAct(e, random, 20 + random() * 20)
      if (fetch && p.houses.length) { var h = p.houses[e.home >= 0 ? e.home : 0]; e.target = doorX(h, p.cw, p.ch); e.dir = e.target > e.x ? 1 : -1; e.mode = "walk" }
    }
  } else if (A.kind === "gym") {
    var u = A.u, T = A.t
    if (T < 1.6) { if (!walkTo(e, A.spot, dt, p)) { e.y = groundY(e.x); return } e.pose = ""; e.dir = A.role === "top" ? 1 : -A.side }
    else if (A.role === "base") {
      e.dir = -A.side
      if (T < 6.4) e.pose = T > 3 ? "brace" : ""
      else if (T < 7.4) e.pose = "bow"
      else if (T < 8.8) { e.pose = "up"; var f = (T - 7.4) / 1.4; e.spin = A.side * 360 * f; e.x = A.spot + A.side * u * 3 * f; e.lift = Math.sin(f * Math.PI) * u * 1.5 }
      else { e.spin = 0; e.lift = 0; e.pose = "up" }
    } else {
      e.dir = 1
      if (T < 3) { e.pose = "climb"; e.lift = (T - 1.6) / 1.4 * u * 3.5 }
      else if (T < 5.4) { e.pose = "up"; e.lift = u * 3.5 }
      else if (T < 6.4) { var g = T - 5.4; e.pose = "tuck"; e.spin = -360 * g; e.x = A.spot + u * 3.2 * g; e.lift = u * 3.5 * (1 - g) + Math.sin(g * Math.PI) * u * 2.5 }
      else if (T < 7.4) { e.spin = 0; e.lift = 0; e.pose = "bow" }
      else { e.pose = "up" }
    }
    if (T >= A.dur) { endAct(e, random, 60 + random() * 40); return }
  } else if (A.kind === "snowman") {
    var man = A.man
    e.dir = man.x > e.x ? 1 : -1
    if (Math.abs(man.x - e.x) > p.cw * 1.8) { walkTo(e, man.x - e.dir * p.cw * 1.6, dt, p); e.y = groundY(e.x); return }
    e.pose = "pack"; e.phase += dt * 8
    if (man.mass < man.need) {
      var got = takeSnow(p.S, p.site, Math.floor(man.x / p.cw), 14, Math.min(man.need - man.mass, p.ch * 1.4 * dt))
      man.mass += got
      if (got > 0 && random() < dt * 6) W.events.push({ type: "puff", x: man.x - e.dir * p.cw * 0.6, y: groundY(man.x) - p.ch })
    }
    if (A.t >= A.dur || man.mass >= man.need) endAct(e, random, 30 + random() * 30)
  } else if (A.kind === "angel") {
    var T2 = A.t
    if (T2 < 0.5) { e.pose = "lie"; e.spin = -90 * (T2 / 0.5) * e.dir }
    else if (T2 < 3.4) { e.pose = "angel"; e.spin = -90 * e.dir; e.phase += dt * 9 }
    else if (T2 < 3.9) { e.pose = "lie"; e.spin = -90 * e.dir * (1 - (T2 - 3.4) / 0.5) }
    else {
      if (!A.left) { A.left = true; W.angels.push({ x: e.x - e.dir * p.cw * 0.62 * 3.4, dir: e.dir, age: 0 }) }
      e.spin = 0; e.pose = ""
    }
    if (T2 >= A.dur) endAct(e, random, 30 + random() * 30)
  } else if (A.kind === "sweep") {
    if (A.walking) { if (walkTo(e, A.door, dt, p)) { A.walking = false; A.t = 0 } e.y = groundY(e.x); return }
    e.pose = "sweep"; e.phase += dt * 7
    // Brush the doorstep out to both sides.
    var dc = Math.floor(A.door / p.cw), side = Math.sin(e.phase) > 0 ? 1 : -1
    e.dir = side
    for (var c = dc - 1; c <= dc + 1; c++) {
      var i = siteCell(p.S, p.site, c), j = siteCell(p.S, p.site, dc + side * 4)
      if (i < 0 || j < 0) continue
      var mv = Math.min(p.S.depth[i], p.ch * 0.6 * dt)
      if (mv > 0) { p.S.depth[i] -= mv; p.S.depth[j] += mv; touch(p.S, i); touch(p.S, j); if (random() < dt * 5) W.events.push({ type: "puff", x: (dc + side * 2) * p.cw, y: groundY(e.x) - p.ch * 0.5 }) }
    }
    if (A.t >= A.dur) endAct(e, random, 40 + random() * 30)
  } else if (A.kind === "sledge") {
    stepSledge(e, A, dt, p, groundY)
    return
  } else if (A.kind === "snowball") {
    // Take turns: scoop snow, throw, and duck when one comes your way.
    var foe = A.foe
    if (!foe || foe.act !== null && foe.act.kind !== "snowball") { endAct(e, random, 20); return }
    e.dir = foe.x > e.x ? 1 : -1
    if (A.hit > 0) { A.hit -= dt; e.pose = "bow"; e.spin = -12 * e.dir }
    else if (A.turn) {
      A.wait -= dt
      if (A.wait > 0.5) { e.pose = "pack"; e.phase += dt * 10; e.spin = 0 }
      else if (A.wait > 0) { e.pose = "up"; e.spin = 0 }
      else {
        // Throw: the snow comes off the ground here and lands by the foe.
        var gotB = p.S ? takeSnow(p.S, p.site, Math.floor(e.x / p.cw), 3, p.ch * 0.25) : 0
        W.snowballs.push({ x0: e.x + e.dir * p.cw * 0.5, y0: groundY(e.x) - p.cw * 0.62 * 4.5, x1: foe.x, y1: groundY(foe.x) - p.cw * 0.62 * 3, t: 0, dur: 0.55 + Math.abs(foe.x - e.x) / (p.cw * 40), mass: gotB, target: foe })
        A.turn = false; A.fight.volleys--
        if (foe.act && foe.act.kind === "snowball") { foe.act.turn = A.fight.volleys > 0; foe.act.wait = 1.1 + random() * 0.6 }
        e.pose = ""
      }
    } else { e.pose = ""; e.spin = 0 }
    if (A.fight.volleys <= 0 && !A.turn && A.t > 1 && W.snowballs.every(function(b) { return b.target !== e })) { e.spin = 0; endAct(e, random, 50 + random() * 40); return }
  } else if (A.kind === "cheer") {
    var c1 = Math.max(0, A.t)
    e.pose = "up"
    e.lift = Math.abs(Math.sin(c1 * 5.5)) * p.ch * 1.1 * (c1 < 1.7 ? 1 : 0)
    e.bubble = c1 > 0.2 && c1 < 1.6 ? "Hurra!" : ""
    if (A.t >= A.dur) { endAct(e, random, 4); return }
  } else if (A.kind === "groan") {
    var c2 = Math.max(0, A.t)
    e.pose = "bow"
    e.dir = Math.sin(c2 * 9) > 0 ? 1 : -1 // shaking its head
    e.bubble = c2 > 0.2 && c2 < 1.8 ? "Ai…" : ""
    if (A.t >= A.dur) { endAct(e, random, 4); return }
  } else if (A.kind === "feed") {
    var R = A.deer
    e.pose = "feed"
    if (R && !R.gone) e.dir = R.x > e.x ? 1 : -1
    if (A.t >= A.dur || !R || R.gone || R.mode !== "fed") endAct(e, random, 30 + random() * 20)
  } else if (A.kind === "ladder") {
    var L = A.ladder
    if (A.stage === "carry") {
      e.pose = "carry"
      if (walkTo(e, L.x - p.cw * 0.2, dt, p)) { A.stage = "lean"; A.t = 0 }
      e.pose = "carry"; e.y = groundY(e.x); return
    }
    if (A.stage === "lean") { L.shown = Math.min(1, A.t / 0.8); e.pose = "up"; if (A.t >= 0.8) { A.stage = "up"; A.t = 0 } e.y = groundY(e.x); return }
    var height = L.bottom - L.top, speed = p.ch * 3
    if (A.stage === "up") {
      e.pose = "climb"; e.phase += dt * 6
      e.lift = Math.min(height, A.t * speed)
      if (e.lift >= height) { A.stage = "top"; A.t = 0; A.stay = 3 + random() * 5 }
    } else if (A.stage === "top") {
      if (L.eave) {
        // Brushing the snow off the roof edge.
        e.dir = -L.eave.side; e.pose = "sweep"; e.phase += dt * 7
        if (!A.knocked && A.t > 1) { A.knocked = true; W.events.push({ type: "roof", house: L.eave.house, side: L.eave.side }) }
      } else { e.pose = A.t % 2 < 1 ? "" : "up"; e.dir = A.t % 3 < 1.5 ? 1 : -1 }
      e.lift = height
      if (A.t >= A.stay) { A.stage = "down"; A.t = 0 }
    } else if (A.stage === "down") {
      e.pose = "climb"; e.phase += dt * 6
      e.lift = Math.max(0, height - A.t * speed)
      if (e.lift <= 0) { A.stage = "away"; A.t = 0 }
    } else {
      L.shown = Math.max(0, 1 - A.t / 0.6)
      if (A.t >= 0.6) { var at = W.ladders.indexOf(L); if (at >= 0) W.ladders.splice(at, 1); endAct(e, random, 80 + random() * 60) }
    }
    e.x = L.x - p.cw * 0.2
    e.y = groundY(e.x) - e.lift
    return
  }
  e.x = Math.max(lo, Math.min(hi, e.x))
  e.y = groundY(e.x) - e.lift
}

// Snowmen age and eventually melt (over a minute); angels fade.
function stepWorld(world, dt, life) {
  for (var k = world.snowmen.length - 1; k >= 0; k--) {
    var m = world.snowmen[k]
    m.age += dt
    if (m.age > life) { m.melt = Math.min(1, m.melt + dt / 60); if (m.melt >= 1) world.snowmen.splice(k, 1) }
  }
  for (var a = world.angels.length - 1; a >= 0; a--) { world.angels[a].age += dt; if (world.angels[a].age > 120) world.angels.splice(a, 1) }
}

// A snowman's look: ball radii in px from its mass (0 while not started).
function snowmanBalls(m, u) {
  var f = Math.sqrt(Math.max(0, m.mass) / m.need) * (1 - m.melt * 0.7)
  return { bottom: 2.3 * u * Math.min(1, f * 1.6), middle: f > 0.45 ? 1.7 * u * Math.min(1, (f - 0.45) * 2.2 + 0.3) : 0,
           head: f > 0.75 ? 1.2 * u * Math.min(1, (f - 0.75) * 4 + 0.3) : 0, done: f >= 0.99 && m.melt < 0.2 }
}

// Start an activity now (IPC / testing): picks visible elves, ignoring
// chance and cooldowns. Returns "ok" or why not.
function forceAct(elves, world, kind, ctx) {
  var want = kind === "gym" ? 3 : kind === "chat" || kind === "snowball" ? 2 : 1
  var free = elves.filter(function(e) { return !e.act && !e.carol && e.mode !== "inside" })
  // Call elves out of their houses if there aren't enough about.
  for (var k = 0; k < elves.length && free.length < want; k++)
    if (!elves[k].act && !elves[k].carol && elves[k].mode === "inside") { elves[k].mode = "idle"; elves[k].alpha = 1; elves[k].t = 9; free.push(elves[k]) }
  var cw = ctx.cw, ch = ctx.ch
  if (kind === "chat") {
    if (free.length < 2) return "needs 2 elves"
    free[1].x = free[0].x + cw * 2; startChat(free[0], free[1], ctx); return "ok"
  }
  if (kind === "gym") {
    if (free.length < 3) return "needs 3 elves"
    free[1].x = free[0].x + cw * 2; free[2].x = free[0].x - cw * 2
    startGym(free.slice(0, 3), ctx); return "ok"
  }
  var e = free[0]
  if (!e) return "no elf free"
  e.alpha = 1
  var col = Math.floor(e.x / cw)
  if (kind === "snowman") {
    if (world.snowmen.length >= 2) world.snowmen.shift()
    for (var c = ctx.site.c0 + 3; c < ctx.site.c1 - 3; c++) if (freeSpot(ctx.site, ctx.houses, world, ctx.plaza, c, cw, ch)) { col = c; break }
    e.x = col * cw
    var sm = { x: e.x + cw * 1.6, mass: 0, need: ch * 6, hat: true, scarf: "#c0392b", age: 0, melt: 0 }
    world.snowmen.push(sm); startAct(e, { kind: "snowman", t: 0, dur: 14, man: sm }); return "ok"
  }
  if (kind === "angel") { startAct(e, { kind: "angel", t: 0, dur: 4.2 }); return "ok" }
  if (kind === "sweep") {
    var h = ctx.houses[e.home >= 0 ? e.home : 0], dx = doorX(h, cw, ch)
    startAct(e, { kind: "sweep", t: 0, dur: 6, door: dx, walking: true }); return "ok"
  }
  if (kind === "ladder") {
    var lad = null
    for (var c2 = ctx.site.c0; c2 <= ctx.site.c1 && !lad; c2++) {
      var tg = ladderTarget(ctx.S, ctx.site, c2)
      if (tg) lad = { x: (tg.col + 0.5) * cw, top: (tg.row + 1) * ch - ctx.S.depth[tg.i], shown: 0 }
    }
    if (!lad) { var ev2 = eaveTarget(ctx.houses, col, cw, ch); if (ev2) lad = { x: ev2.x, top: ev2.top, shown: 0, eave: ev2 } }
    if (!lad) return "nowhere to climb"
    lad.bottom = ctx.groundY(lad.x)
    world.ladders.push(lad); startAct(e, { kind: "ladder", t: 0, ladder: lad, stage: "carry" }); return lad.eave ? "ok (cabin eaves)" : "ok"
  }
  if (kind === "sledge") {
    var hk2 = 0, hd2 = 1e9
    for (var hq2 = 0; hq2 < ctx.houses.length; hq2++) { var hx2 = geometry(ctx.houses[hq2], cw, ch).cx; if (Math.abs(hx2 - e.x) < hd2) { hd2 = Math.abs(hx2 - e.x); hk2 = hq2 } }
    if (!ctx.houses.length) return "no cabins"
    startSledge(e, world, ctx.houses, hk2, Math.random() < 0.5 ? -1 : 1, cw, ch, ctx.groundY); return "ok"
  }
  if (kind === "snowball") {
    if (free.length < 2) return "needs 2 elves"
    free[1].x = free[0].x + cw * 9
    var fight = { volleys: 4 }
    startAct(free[0], { kind: "snowball", t: 0, dur: 99, foe: free[1], fight: fight, turn: true, wait: 0.3 })
    startAct(free[1], { kind: "snowball", t: 0, dur: 99, foe: free[0], fight: fight, turn: false, wait: 1.0 })
    return "ok"
  }
  return "kinds: chat gym snowman angel sweep ladder sledge snowball"
}

// ---- reacting to the terminal ------------------------------------------------------

// A command finished in the terminal: elves who are out cheer (jump, arms
// up) for success, or slump and shake their heads for a failure.
function react(elves, ok, random) {
  var n = 0
  for (var i = 0; i < elves.length; i++) {
    var e = elves[i]
    if (e.act || e.carol || e.mode === "inside" || e.alpha < 0.5) continue
    startAct(e, { kind: ok ? "cheer" : "groan", t: -random() * 0.3, dur: ok ? 2.2 : 2.4 })
    e.bubble = ""
    n++
  }
  return n
}

// Snowballs in flight: arc to the target, burst into a puff, and leave
// their snow on the ground there.
function stepSnowballs(world, dt, S, site, cw) {
  var keep = []
  for (var k = 0; k < world.snowballs.length; k++) {
    var b = world.snowballs[k]
    b.t += dt
    if (b.t < b.dur) { keep.push(b); continue }
    world.events.push({ type: "puff", x: b.x1, y: b.y1 })
    if (b.target && b.target.act && b.target.act.kind === "snowball") b.target.act.hit = 0.5
    if (S && b.mass > 0) {
      var i = siteCell(S, site, Math.floor(b.x1 / cw))
      if (i >= 0) { S.depth[i] += b.mass; touch(S, i) }
    }
  }
  world.snowballs = keep
}
function snowballAt(b) {
  var f = Math.min(1, b.t / b.dur)
  var h = Math.abs(b.x1 - b.x0) * 0.35
  return { x: b.x0 + (b.x1 - b.x0) * f, y: b.y0 + (b.y1 - b.y0) * f - h * 4 * f * (1 - f) }
}

// Footprints: walkers on deep snow leave prints that fill in again.
// walkers: [{ x, y, mode, id, kind }]; adds to world.prints [{ x, y, age, big }].
function stepPrints(world, dt, walkers, depthAt, minDepth) {
  for (var k = world.prints.length - 1; k >= 0; k--) {
    world.prints[k].age += dt
    if (world.prints[k].age > 90) world.prints.splice(k, 1)
  }
  for (var w = 0; w < walkers.length; w++) {
    var a = walkers[w]
    if (a.mode !== "walk" || !(depthAt(a.x, a) >= minDepth)) continue
    var last = world.lastPrint || (world.lastPrint = {})
    var key = a.kind + a.id, lp = last[key]
    var step = a.kind === "elf" ? 3 : 5
    if (lp !== undefined && Math.abs(a.x - lp) < step) continue
    last[key] = a.x
    world.prints.push({ x: a.x, y: a.y, age: 0, big: a.kind !== "elf", side: world.prints.length % 2 })
    if (world.prints.length > 240) world.prints.shift()
  }
}

// The prints as SVG: small ovals, in three age bands (fading as they fill in).
function printPaths(world, u) {
  var out = ["", "", ""]
  function f(v) { return Math.round(v * 10) / 10 }
  for (var k = 0; k < world.prints.length; k++) {
    var p = world.prints[k], band = p.age < 30 ? 0 : p.age < 60 ? 1 : 2
    var rx = (p.big ? 0.5 : 0.32) * u, ry = rx * 0.45, x = p.x + (p.side ? 0.35 : -0.35) * u, y = p.y - ry * 0.6
    out[band] += "M" + f(x - rx) + " " + f(y) + "a" + f(rx) + " " + f(ry) + " 0 1 0 " + f(2 * rx) + " 0a" + f(rx) + " " + f(ry) + " 0 1 0 " + f(-2 * rx) + " 0Z"
  }
  return out
}

// ---- sledging off the cabin roofs -----------------------------------------------

function roofY(g, x) {
  var t = g.roof, half = (t.rightX - t.leftX) / 2
  return t.baseY - (t.baseY - t.apexY) * Math.max(0, 1 - Math.abs(x - t.apexX) / half)
}

// Start a sledge run on house k, down its `side` (-1 left, 1 right).
function startSledge(e, world, houses, k, side, cw, ch, groundY) {
  var g = geometry(houses[k], cw, ch)
  var lx = side < 0 ? g.wall.x + cw * 0.6 : g.wall.x + g.wall.w - cw * 0.6
  var lad = { x: lx, top: g.wall.y, bottom: groundY(lx), shown: 0 }
  world.ladders.push(lad)
  startAct(e, { kind: "sledge", t: 0, stage: "carry", house: k, side: side, ladder: lad, v: 0 })
  e.sledgeOn = false
}

function stepSledge(e, A, dt, p, groundY) {
  var W = p.world, g = geometry(p.houses[A.house], p.cw, p.ch), L = A.ladder, random = p.random
  var t = g.roof, half = (t.rightX - t.leftX) / 2, slope = Math.atan2(t.baseY - t.apexY, half)
  if (A.stage === "carry") {
    e.pose = "carry"
    if (walkTo(e, L.x, dt, p)) { A.stage = "lean"; A.t = 0 }
    e.pose = "carry"; e.y = groundY(e.x); return
  }
  if (A.stage === "lean") { L.shown = Math.min(1, A.t / 0.7); e.pose = "up"; e.y = groundY(e.x); if (A.t >= 0.7) { A.stage = "up"; A.t = 0 } return }
  if (A.stage === "up") {
    e.pose = "climb"; e.phase += dt * 6
    var top = roofY(g, L.x)
    e.y = Math.max(top, groundY(e.x) - A.t * p.ch * 3)
    if (e.y <= top) { A.stage = "roof"; A.t = 0 }
    return
  }
  if (A.stage === "roof") {
    // Up the roof to the ridge, sledge under one arm.
    e.pose = "carry"; e.dir = -A.side; e.phase += dt * 7
    e.x += e.dir * p.speed * 0.6 * dt
    if ((A.side < 0 && e.x >= t.apexX) || (A.side > 0 && e.x <= t.apexX)) { e.x = t.apexX; A.stage = "sit"; A.t = 0 }
    e.y = roofY(g, e.x)
    e.spin = 0
    return
  }
  if (A.stage === "sit") {
    e.sledgeOn = true; e.pose = "sit"; e.dir = A.side; e.y = roofY(g, e.x); e.spin = 0
    if (A.t > 0.7) { A.stage = "slide"; A.t = 0; A.v = p.cw * 2 }
    return
  }
  if (A.stage === "slide") {
    A.v += 260 * Math.sin(slope) * dt
    e.x += A.side * A.v * Math.cos(slope) * dt
    e.spin = A.side * slope * 180 / Math.PI
    var edge = A.side < 0 ? t.leftX : t.rightX
    if ((A.side < 0 && e.x <= edge) || (A.side > 0 && e.x >= edge)) {
      e.x = edge; A.stage = "fly"; A.vx = A.side * A.v * Math.cos(slope); A.vy = A.v * Math.sin(slope)
    }
    e.y = roofY(g, e.x)
    return
  }
  if (A.stage === "fly") {
    A.vy += 500 * dt
    e.x += A.vx * dt; e.y += A.vy * dt
    e.spin = Math.atan2(A.vy, Math.abs(A.vx)) * 180 / Math.PI * A.side
    var lo = p.site.c0 * p.cw, hi = (p.site.c1 + 1) * p.cw
    if (e.x < lo || e.x > hi) { A.vx = -A.vx * 0.3; e.x = Math.max(lo, Math.min(hi, e.x)) }
    if (e.y >= groundY(e.x)) {
      e.y = groundY(e.x); e.spin = 0; A.stage = "landed"; A.t = 0
      W.events.push({ type: "puff", x: e.x, y: e.y - p.ch }); W.events.push({ type: "puff", x: e.x + A.side * p.cw, y: e.y - p.ch * 0.5 })
    }
    return
  }
  if (A.stage === "landed") {
    e.pose = A.t < 0.8 ? "sit" : "up"; e.y = groundY(e.x)
    if (A.t > 1.6) { e.sledgeOn = false; A.stage = "fetch"; A.t = 0 }
    return
  }
  if (A.stage === "fetch") {
    // Back to the ladder and put it away.
    e.pose = "carry"
    if (walkTo(e, L.x, dt, p)) { A.stage = "away"; A.t = 0 }
    e.pose = "carry"; e.y = groundY(e.x); return
  }
  L.shown = Math.max(0, 1 - A.t / 0.6)
  if (A.t >= 0.6) { var at = W.ladders.indexOf(L); if (at >= 0) W.ladders.splice(at, 1); endAct(e, random, 60 + random() * 60) }
  e.y = groundY(e.x)
}
