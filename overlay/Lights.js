.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Fairy lights: strings of bulbs hung between neighbouring trees and cabins
// that are within reach of each other. Anchors are points (px) high on a
// tree or at a cabin's eaves; each anchor links to its nearest neighbour to
// the right within `reach` px. Pure JS for node tests.

// Anchors: [{ x, y, kind }] from tree geometries and house geometries.
function anchors(treeGeoms, houseGeoms) {
  var out = []
  for (var t = 0; t < treeGeoms.length; t++) {
    var g = treeGeoms[t]
    // Two thirds of the way up, at the tree's edge on each side.
    var y = g.groundY - g.height * 0.62, hw = g.halfWidth * 0.45
    out.push({ x: g.cx - hw, y: y, kind: "tree", owner: "t" + t })
    out.push({ x: g.cx + hw, y: y, kind: "tree", owner: "t" + t })
  }
  for (var h = 0; h < houseGeoms.length; h++) {
    var r = houseGeoms[h].roof
    out.push({ x: r.leftX + 1, y: r.baseY, kind: "house", owner: "h" + h })
    out.push({ x: r.rightX - 1, y: r.baseY, kind: "house", owner: "h" + h })
  }
  return out.sort(function(a, b) { return a.x - b.x })
}

// Strings between anchors of different owners: [{ x0, y0, x1, y1, sag }].
function strings(points, reach) {
  var out = []
  for (var i = 0; i < points.length; i++) {
    var a = points[i], best = null, bd = 1e9
    for (var j = i + 1; j < points.length; j++) {
      var b = points[j]
      if (b.owner === a.owner) continue
      var dx = b.x - a.x
      if (dx > reach) break
      var d = Math.sqrt(dx * dx + (b.y - a.y) * (b.y - a.y))
      if (d <= reach && Math.abs(b.y - a.y) < Math.max(12, reach * 0.15) && d < bd && dx > 4) { bd = d; best = b }
    }
    // Each anchor is used once on its right side, so strings don't fan out.
    if (best && !best.usedLeft && !a.usedRight) {
      best.usedLeft = true; a.usedRight = true
      out.push({ x0: a.x, y0: a.y, x1: best.x, y1: best.y, sag: 3 + bd * 0.12 })
    }
  }
  return out
}

// Point on a string's curve (quadratic sag), t in 0..1.
function at(s, t) {
  var mx = (s.x0 + s.x1) / 2, my = Math.max(s.y0, s.y1) + s.sag * 2
  var u = 1 - t
  return { x: u * u * s.x0 + 2 * u * t * mx + t * t * s.x1, y: u * u * s.y0 + 2 * u * t * my + t * t * s.y1 }
}

var COLOURS = ["#ff5a5a", "#ffd75a", "#6ee07a", "#5ab4ff", "#ff8ae0"]

// Drawing: { wire: svg, bulbs: [{ group 0..2, colour, path }] }, bulbs every
// `spacing` px along each string, colours cycling, three twinkle groups.
function art(list, spacing, r) {
  var wire = [], buckets = {}
  function f(v) { return Math.round(v * 10) / 10 }
  var n = 0
  for (var k = 0; k < list.length; k++) {
    var s = list[k], mid = { x: (s.x0 + s.x1) / 2, y: Math.max(s.y0, s.y1) + s.sag * 2 }
    wire.push("M" + f(s.x0) + " " + f(s.y0) + "Q" + f(mid.x) + " " + f(mid.y) + " " + f(s.x1) + " " + f(s.y1))
    var len = Math.abs(s.x1 - s.x0) + s.sag, count = Math.max(2, Math.floor(len / spacing))
    for (var b = 1; b < count; b++) {
      var p = at(s, b / count), key = (n % 3) + "|" + COLOURS[n % COLOURS.length]
      var c = "M" + f(p.x - r) + " " + f(p.y + r) + "a" + f(r) + " " + f(r) + " 0 1 0 " + f(2 * r) + " 0a" + f(r) + " " + f(r) + " 0 1 0 " + f(-2 * r) + " 0Z"
      ;(buckets[key] || (buckets[key] = [])).push(c)
      n++
    }
  }
  var bulbs = []
  for (var key2 in buckets) { var parts = key2.split("|"); bulbs.push({ group: Number(parts[0]), colour: parts[1], path: buckets[key2].join("") }) }
  bulbs.sort(function(a, b) { return a.group - b.group || (a.colour < b.colour ? -1 : 1) })
  return { wire: wire.join(""), bulbs: bulbs }
}
