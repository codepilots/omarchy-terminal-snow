.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Snow drifts for one window. Landed snow is a depth (logical px) per ledge
// "base" cell: the lowest ledge cell above a run of text/lines. Snow slumps
// sideways until no step is steeper than the angle of repose, slides off the
// ends of a ledge, and melts slowly. Wind carries a little of each cell
// downwind, where it piles against the end of the ledge, and gives drifts
// their shape: a gentle windward slope and a steep lee face. Pure JS so tests
// run under node.

// Ledges {w, h, bases, nbL, nbR} (from ledges.py) -> drift state, keeping
// depth already on bases that still exist (text that scrolled away drops its
// snow). Only O(bases): this runs on the animation process's main thread.
function rebuild(prev, L) {
  var w = L.w, h = L.h, n = w * h, bases = L.bases
  var same = prev && prev.w === w && prev.h === h
  var isBase = same ? prev.isBase : new Uint8Array(n)
  if (same) for (var z = 0; z < prev.bases.length; z++) isBase[prev.bases[z]] = 0
  var nbL = same ? prev.nbL : new Int32Array(n), nbR = same ? prev.nbR : new Int32Array(n)
  // Per-cell grip (extra px of slope snow can hold, e.g. on branches) and
  // depth cap (0 = the global maximum).
  var grip = same && prev.grip ? prev.grip : new Float32Array(n)
  var cap = same && prev.cap ? prev.cap : new Float32Array(n)
  // Optional exact support line in px (e.g. a sloping roof), 0 = the row's
  // ledge line. Drawing only; the physics stays on rows.
  var surf = same && prev.surf ? prev.surf : new Float32Array(n)
  if (same) for (var z2 = 0; z2 < prev.bases.length; z2++) { grip[prev.bases[z2]] = 0; cap[prev.bases[z2]] = 0; surf[prev.bases[z2]] = 0 }
  for (var q = 0; q < bases.length; q++) {
    var i = bases[q]
    isBase[i] = 1; nbL[i] = L.nbL[q]; nbR[i] = L.nbR[q]
    if (L.grip) grip[i] = L.grip[q] || 0
    if (L.cap) cap[i] = L.cap[q] || 0
    if (L.surf) surf[i] = L.surf[q] || 0
  }
  var depth = same ? prev.depth : new Float32Array(n)
  var activeFlag = same ? prev.activeFlag : new Uint8Array(n)
  // Ice: how long snow has lain on each cell (s), which cells are ice, and
  // icicle length (px) hanging under each cell.
  var age = same && prev.age ? prev.age : new Float32Array(n)
  var ice = same && prev.ice ? prev.ice : new Uint8Array(n)
  var icicle = same && prev.icicle ? prev.icicle : new Float32Array(n)
  if (same) for (var z3 = 0; z3 < prev.bases.length; z3++) {
    var gone = prev.bases[z3]
    if (!isBase[gone]) { age[gone] = 0; ice[gone] = 0; icicle[gone] = 0 }
  }
  var s = { w: w, h: h, isBase: isBase, bases: bases, depth: depth, grip: grip, cap: cap, surf: surf,
            nbL: nbL, nbR: nbR, active: [], activeFlag: activeFlag, total: 0,
            age: age, ice: ice, icicle: icicle, pools: [], clock: same && prev.clock ? prev.clock : 0 }
  // Pools survive where all their cells are still ledges.
  if (same && prev.pools) for (var pq = 0; pq < prev.pools.length; pq++) {
    var pool = prev.pools[pq], ok = true
    for (var pc = 0; pc < pool.cells.length && ok; pc++) if (!isBase[pool.cells[pc]]) ok = false
    if (ok) s.pools.push(pool)
    else for (var pc2 = 0; pc2 < pool.cells.length; pc2++) ice[pool.cells[pc2]] = 0
  }
  // Snow whose ledge has gone (text scrolled or changed) is handed back as
  // `orphans` so it can fall onto whatever is below now.
  s.orphans = []
  if (same) {
    for (var k = 0; k < prev.active.length; k++) {
      var j = prev.active[k]
      activeFlag[j] = 0
      if (isBase[j] && depth[j] > 0) markActive(s, j)
      else {
        if (depth[j] > 0.3) { var oc = j % w; s.orphans.push({ col: oc, row: (j - oc) / w, depth: depth[j] }) }
        depth[j] = 0
      }
    }
  }
  return s
}

// Is (cx, cy) a ledge cell: a base or the cell just above one?
function isLedge(s, cx, cy) {
  if (cx < 0 || cx >= s.w || cy < 0 || cy >= s.h) return false
  var i = cy * s.w + cx
  return s.isBase[i] === 1 || (i + s.w < s.w * s.h && s.isBase[i + s.w] === 1)
}

// The most snow cell i can hold.
function capOf(s, i, maxDepth) {
  if (s.ice && s.ice[i]) return 0 // nothing settles on ice
  var c = s.cap ? s.cap[i] : 0
  return c > 0 ? Math.min(c, maxDepth) : maxDepth
}

function markActive(s, i) {
  if (!s.activeFlag[i]) { s.activeFlag[i] = 1; s.active.push(i) }
}

// The base a flake landing at (cx, cy) rests on, or -1.
function baseBelow(s, cx, cy) {
  if (cx < 0 || cx >= s.w || cy < 0 || cy >= s.h) return -1
  var i = cy * s.w + cx
  if (s.isBase[i]) return i
  if (i + s.w < s.w * s.h && s.isBase[i + s.w]) return i + s.w
  return -1
}

// Add a flake's worth of snow. Wind (sign -1..1) nudges it downwind.
function deposit(s, cx, cy, amount, windSign, maxDepth) {
  var i = baseBelow(s, cx, cy)
  if (i < 0) return false
  if (s.ice && s.ice[i]) return true // lands on the ice and is lost (no snow settles)
  var push = windSign > 0.3 ? 1 : windSign < -0.3 ? -1 : 0
  var j = push !== 0 ? i + push : i
  if (push !== 0 && (j % s.w) === (i % s.w) + push && s.isBase[j] && s.depth[j] <= s.depth[i]) i = j
  var room = Math.max(0, capOf(s, i, maxDepth) - s.depth[i])
  s.depth[i] += Math.min(room, amount)
  markActive(s, i)
  return true
}

// Does a flake moving from y0 to y1 (px) in column cx hit a drift's top?
// Only drifts taller than a cell matter; isLedge catches the rest.
function hitsDrift(s, cx, y0, y1, ch) {
  if (cx < 0 || cx >= s.w || !s.tall) return -1
  var col = s.tall[cx]
  if (!col) return -1
  for (var k = 0; k < col.length; k++) {
    var i = col[k]
    if (s.depth[i] <= ch) continue
    var bottom = (Math.floor(i / s.w) + 1) * ch
    var top = bottom - s.depth[i]
    if (y1 >= top && y0 <= bottom) return i
  }
  return -1
}

// Relax slopes and melt. p: { dt (s), cellW, cellH (px), repose (px per
// cell), melt (px/s), wind (-1..1), maxDepth }. Heights compare the snow
// SURFACE (ledge level minus depth), so snow on a capital letter flows down
// onto the lower-case letter beside it. Returns true if anything changed.
function step(s, p) {
  if (s.active.length === 0) return false
  var w = s.w, depth = s.depth, ch = p.cellH || 4
  var changed = false
  var downwind = p.wind > 0.15 ? 1 : p.wind < -0.15 ? -1 : 0
  var lean = Math.min(0.6, Math.abs(p.wind) * 0.6)
  function top(i) { return (Math.floor(i / w) + 1) * ch - depth[i] } // smaller = higher
  var list = s.active.slice()
  for (var k = 0; k < list.length; k++) {
    var i = list[k]
    if (depth[i] <= 0) continue
    for (var side = -1; side <= 1; side += 2) {
      var n = side < 0 ? s.nbL[i] : s.nbR[i]
      // Steeper allowed on the lee (downwind) face, gentler to windward.
      var limit = p.repose * (side === downwind ? 1 + lean : side === -downwind ? 1 - lean : 1)
        + (s.grip ? s.grip[i] : 0)
      // No neighbour: the ledge ends and the drop is the depth itself; snow
      // holds on a little more there (a small cornice).
      var drop = n >= 0 ? top(n) - top(i) : depth[i] * 0.5
      if (drop <= limit) continue
      var move = Math.min(depth[i], (drop - limit) * 0.5)
      if (n >= 0) move = Math.min(move, Math.max(0, capOf(s, n, p.maxDepth) - depth[n])) // no snow lost to the cap
      if (move <= 0) continue
      depth[i] -= move
      if (n >= 0) { depth[n] += move; markActive(s, n) }
      else spill(s, i, side, move) // tumbles off the end of the ledge
      changed = true
    }
  }

  // Wind transport: a share of each cell blows to its downwind neighbour,
  // unless that surface is steeply higher (it does not blow snow off the end).
  if (downwind !== 0) {
    var carry = Math.min(0.5, Math.abs(p.wind) * 0.25 * p.dt)
    var order = s.active.slice().sort(function(a, b) { return downwind > 0 ? (b % w) - (a % w) : (a % w) - (b % w) })
    for (var q = 0; q < order.length; q++) {
      var ci = order[q]
      var to = downwind > 0 ? s.nbR[ci] : s.nbL[ci]
      if (to < 0 || top(ci) - top(to) > p.repose * 2) continue
      var amt = Math.min(depth[ci] * carry, Math.max(0, capOf(s, to, p.maxDepth) - depth[to]))
      if (amt <= 0) continue
      depth[ci] -= amt; depth[to] += amt; markActive(s, to); changed = true
    }
  }

  // Avalanches in progress: snow slides along the chain toward its end, about
  // 25 cells a second, and pours off the end.
  if (s.slides && s.slides.length) {
    var sub = Math.max(1, Math.round(25 * p.dt))
    var still = []
    for (var sl = 0; sl < s.slides.length; sl++) {
      var slide = s.slides[sl], cells = slide.cells, last = cells.length - 1
      for (var r = 0; r < sub; r++) {
        for (var m = last; m >= 0; m--) {
          var ci2 = cells[m], amt2 = depth[ci2] * 0.55
          if (amt2 <= 0.01) continue
          if (m === last) { depth[ci2] -= amt2; spill(s, ci2, slide.dir, amt2); continue }
          // Snow only gets over a step up if it's piled higher than the step:
          // move at most what sits above the next cell's ground.
          var nx2 = cells[m + 1], ground2 = (Math.floor(nx2 / w) + 1) * ch
          var surface = (Math.floor(ci2 / w) + 1) * ch - depth[ci2]
          var above = ground2 - surface
          if (above <= 0) continue
          amt2 = Math.min(amt2, above)
          depth[ci2] -= amt2
          depth[nx2] += amt2; markActive(s, nx2)
        }
      }
      changed = true
      slide.left -= p.dt
      var rest = 0
      for (var q2 = 0; q2 < cells.length; q2++) rest += depth[cells[q2]]
      if (slide.left > 0 && rest > 0.3) still.push(slide)
      else for (var q3 = 0; q3 < cells.length; q3++) s.sliding[cells[q3]] = 0
    }
    s.slides = still
  }

  var melt = p.melt * p.dt
  var keep = []
  var grow = p.icicles ? p.icicleRate * p.dt : 0
  for (var a = 0; a < s.active.length; a++) {
    var c = s.active[a]
    if (melt > 0 && depth[c] > 0) {
      depth[c] = Math.max(0, depth[c] - melt); changed = true
      // Meltwater drips off and freezes into icicles at drip points.
      if (grow > 0 && depth[c] > 0.5 && dripPoint(s, c)) {
        var most = icicleMax(s, c, ch)
        if (s.icicle[c] < most) { s.icicle[c] = Math.min(most, s.icicle[c] + grow); s.icicleDirty = true }
      }
    }
    if (depth[c] > 0.05) keep.push(c)
    else { depth[c] = 0; s.activeFlag[c] = 0; s.age[c] = 0 }
  }
  s.active = keep
  indexTall(s, p.cellH || 4)
  return changed
}

// Per-column lists of drifts taller than a cell, for hitsDrift.
function indexTall(s, ch) {
  var tall = {}
  for (var k = 0; k < s.active.length; k++) {
    var i = s.active[k]
    if (s.depth[i] <= ch) continue
    var x = i % s.w
    ;(tall[x] || (tall[x] = [])).push(i)
  }
  s.tall = tall
}

// Contiguous runs of snowy bases, for drawing:
// [{ row, x0, depths: [..] }] with depths in px, one per cell.
function runs(s) {
  var sorted = s.active.slice().sort(function(a, b) { return a - b })
  var out = [], cur = null
  for (var k = 0; k < sorted.length; k++) {
    var i = sorted[k], row = Math.floor(i / s.w), x = i % s.w
    if (cur && cur.row === row && cur.x0 + cur.depths.length === x) cur.depths.push(s.depth[i])
    else { cur = { row: row, x0: x, depths: [s.depth[i]] }; out.push(cur) }
  }
  return out
}

// Snow blower: within `radius` px of (bx, by) (pane px), drifts lose depth at
// `rate` px/s, more at the centre. Returns where snow was thrown from, as
// [{ x, y, amount }] (px, px of depth), for the spray.
function blow(s, bx, by, radius, rate, dt, cw, ch) {
  var out = []
  if (!s || s.active.length === 0 || radius <= 0) return out
  var r2 = radius * radius
  // Only the cells under the blower's circle (plus a drift's height), not
  // every snowy cell in the window.
  var c0 = Math.max(0, Math.floor((bx - radius) / cw)), c1 = Math.min(s.w - 1, Math.floor((bx + radius) / cw))
  var r0 = Math.max(0, Math.floor((by - radius) / ch) - 1), r1 = Math.min(s.h - 1, Math.floor((by + radius + 32) / ch)) // a drift's middle sits up to 30 px above its row
  if (c0 > c1 || r0 > r1) return out
  var emptied = false
  for (var row = r0; row <= r1; row++) {
    for (var x = c0; x <= c1; x++) {
      var i = row * s.w + x, d = s.depth[i]
      if (!(d > 0)) continue
      var cx = (x + 0.5) * cw, cy = (row + 1) * ch - d * 0.5
      var dx = cx - bx, dy = cy - by, dist2 = dx * dx + dy * dy
      if (dist2 >= r2) continue
      var take = Math.min(d, rate * dt * (1 - 0.6 * Math.sqrt(dist2) / radius))
      s.depth[i] = d - take
      out.push({ x: cx, y: cy, amount: take })
      if (s.depth[i] <= 0.05) emptied = true
    }
  }
  if (emptied) {
    var keep = []
    for (var k = 0; k < s.active.length; k++) {
      var j = s.active[k]
      if (s.depth[j] > 0.05) keep.push(j)
      else { s.depth[j] = 0; s.activeFlag[j] = 0 }
    }
    s.active = keep
  }
  return out
}

// Continuous drifts for drawing: walks right along the same neighbour links
// the physics uses, so a drift that steps between rows (letters of
// different heights) stays one shape. Returns chains, each a list of
// { col, base, depth } with base = the ledge line in cells (row + 1).
function chains(s, minDepth) {
  var min = minDepth || 0.05
  var cols = s.active.filter(function(i) { return s.depth[i] > min })
  cols.sort(function(a, b) { return (a % s.w) - (b % s.w) || a - b })
  var seen = {}
  var out = []
  for (var k = 0; k < cols.length; k++) {
    var i = cols[k]
    if (seen[i]) continue
    var chain = []
    while (i >= 0 && !seen[i] && s.depth[i] > min) {
      seen[i] = true
      var col = i % s.w
      chain.push({ i: i, col: col, base: (i - col) / s.w + 1, depth: s.depth[i] })
      i = s.nbR[i]
    }
    out.push(chain)
  }
  return out
}

// Snow leaving the end of a ledge, collected per end cell until taken.
function spill(s, i, dir, amount) {
  if (!s.spill) s.spill = {}
  var key = i * 2 + (dir > 0 ? 1 : 0)
  s.spill[key] = (s.spill[key] || 0) + amount
}

// What has spilled since last asked: [{ col, row, dir, amount }].
function takeSpill(s) {
  var out = []
  if (!s || !s.spill) return out
  for (var key in s.spill) {
    var k = Number(key), i = Math.floor(k / 2), col = i % s.w
    out.push({ col: col, row: (i - col) / s.w, dir: (k % 2) ? 1 : -1, amount: s.spill[key] })
  }
  s.spill = {}
  return out
}

// Ledge cells from i (exclusive) following nbR (dir 1) or nbL (dir -1).
function walk(s, i, dir, limit) {
  var out = [], seen = {}
  var n = dir > 0 ? s.nbR[i] : s.nbL[i]
  while (n >= 0 && out.length < limit && !seen[n]) { seen[n] = true; out.push(n); n = dir > 0 ? s.nbR[n] : s.nbL[n] }
  return out
}

// Avalanches: any drift that has reached (nearly) `maxDepth` starts to
// slide toward its downwind end, or the nearer end in still air; step()
// moves the snow and spills it off the end. Returns the new slides as
// [{ dir, mass }] (for the rumble).
function avalanches(s, maxDepth, wind) {
  var out = []
  if (!s || s.active.length === 0) return out
  var trigger = maxDepth * 0.97, full = false
  // Only a full cell that isn't already sliding can start a new slide (and
  // only then is it worth walking every chain).
  for (var a = 0; a < s.active.length; a++) {
    var ai = s.active[a]
    if (s.depth[ai] >= trigger && !(s.sliding && s.sliding[ai])) { full = true; break }
  }
  if (!full) return out
  if (!s.slides) s.slides = []
  if (!s.sliding) s.sliding = new Uint8Array(s.w * s.h)
  var list = chains(s, 0.05)
  for (var c = 0; c < list.length; c++) {
    var ch = list[c], peak = -1, busy = false, mass = 0
    var idx = []
    for (var k = 0; k < ch.length; k++) {
      var i = (ch[k].base - 1) * s.w + ch[k].col
      idx.push(i)
      if (s.sliding[i]) busy = true
      mass += ch[k].depth
      if (ch[k].depth >= trigger && (peak < 0 || ch[k].depth > ch[peak].depth)) peak = k
    }
    if (peak < 0 || busy) continue
    // Downhill first: follow the ledge itself (snowy or bare, up to 80
    // cells) from the peak to its real end each way, and slide toward the
    // end that is lower (rows grow downward). Only level ground lets wind,
    // then the nearer end, decide.
    var pk = (ch[peak].base - 1) * s.w + ch[peak].col
    var pathL = walk(s, pk, -1, 80), pathR = walk(s, pk, 1, 80)
    var rowOf = function(i) { return Math.floor(i / s.w) }
    var endL = pathL.length ? rowOf(pathL[pathL.length - 1]) : rowOf(pk)
    var endR = pathR.length ? rowOf(pathR[pathR.length - 1]) : rowOf(pk)
    var dir = endR > endL ? 1 : endL > endR ? -1
      : wind > 0.15 ? 1 : wind < -0.15 ? -1 : (pathL.length < pathR.length ? -1 : 1)
    // Cells behind the peak join while their ground is level or higher (they
    // slide down into it), then the peak, then the path to the end.
    var back = dir > 0 ? pathL : pathR, ahead = dir > 0 ? pathR : pathL
    idx = []
    var prevRow = rowOf(pk), behind = []
    for (var bk = 0; bk < back.length; bk++) {
      if (rowOf(back[bk]) > prevRow || s.depth[back[bk]] <= 0.05) break
      prevRow = rowOf(back[bk]); behind.push(back[bk])
    }
    for (var bb = behind.length - 1; bb >= 0; bb--) idx.push(behind[bb])
    idx.push(pk)
    for (var ah = 0; ah < ahead.length; ah++) idx.push(ahead[ah])
    for (var j = 0; j < idx.length; j++) s.sliding[idx[j]] = 1
    s.slides.push({ cells: idx, dir: dir, left: 2.5 })
    out.push({ dir: dir, mass: mass })
  }
  return out
}


// ---- ice and icicles ------------------------------------------------------------

// A stable per-cell hash in [0, 1) (integer mixing, so neighbouring cells
// are unrelated).
function hash01(i) {
  var x = (i | 0) ^ 0x9e3779b9
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
  x ^= x >>> 16
  return (x >>> 0) / 4294967296
}
// Smooth noise along a row (clusters and gaps rather than an even comb).
function noise1(x, seed) {
  var i = Math.floor(x), f = x - i, a = hash01(i * 7919 + seed), b = hash01((i + 1) * 7919 + seed)
  f = f * f * (3 - 2 * f)
  return a + (b - a) * f
}

// Where meltwater drips and freezes: under a ledge with open air below
// (s.under = rows of ink under the cell, 0 = unknown/none), not on tree
// branches. Patchy: some stretches get several, others none.
function dripPoint(s, i) {
  if (s.grip && s.grip[i] > 0) return false
  if (!s.under || !(s.under[i] > 0)) return false
  var col = i % s.w, row = (i - col) / s.w
  var chance = 0.05 + 0.4 * noise1(col / 6, row * 31)
  if (s.nbL[i] < 0 || s.nbR[i] < 0) chance += 0.3 // ends of a ledge drip most
  return hash01(i) < chance
}

// The longest an icicle at cell i grows (px): mostly short, a few long, and
// never down into the next line of text.
function icicleMax(s, i, ch) {
  var r = hash01(i * 13 + 5)
  var len = ch * (0.6 + 2.6 * r * r)
  var col = i % s.w, top = Math.floor(i / s.w) + 1 + (s.under ? s.under[i] : 0)
  for (var y = top; y < Math.min(s.h, top + 6); y++) if (s.isBase[y * s.w + col]) return Math.min(len, Math.max(0, (y - top + 1) * ch - ch * 0.4))
  return len
}

// Where an icicle at cell i hangs from (px): the underside of the ink.
function icicleTop(s, i, ch) { return (Math.floor(i / s.w) + 1 + (s.under ? s.under[i] : 0)) * ch }

// Snow that has lain on a ledge for `iceSeconds` turns to ice: runs of 4+
// such cells (up to 24) become a pool, where nothing settles; a pool thaws
// after twice that time. At most `iceMax` pools at once.
function freeze(s, dt, iceSeconds, iceMax) {
  var age = s.age, depth = s.depth
  for (var k = 0; k < s.active.length; k++) {
    var i = s.active[k]
    if (depth[i] > 0.8 && !(s.grip && s.grip[i] > 0)) age[i] += dt
    else age[i] = 0
  }
  // Thaw old pools.
  var kept = []
  for (var q = 0; q < s.pools.length; q++) {
    var P = s.pools[q]
    if (s.clock - P.born > iceSeconds * 2) { for (var c = 0; c < P.cells.length; c++) s.ice[P.cells[c]] = 0; s.iceDirty = true }
    else kept.push(P)
  }
  s.pools = kept
  if (s.pools.length >= iceMax) return
  function ripe(j) { return j >= 0 && s.isBase[j] && !s.ice[j] && age[j] >= iceSeconds }
  for (var a = 0; a < s.active.length && s.pools.length < iceMax; a++) {
    var st = s.active[a]
    if (!ripe(st) || ripe(s.nbL[st])) continue // start of a ripe run only
    var run = [], j = st
    while (ripe(j) && run.length < 24) { run.push(j); j = s.nbR[j] }
    if (run.length < 4) continue
    for (var r = 0; r < run.length; r++) { s.ice[run[r]] = 1; age[run[r]] = 0; depth[run[r]] = 0 }
    s.pools.push({ cells: run, born: s.clock, id: run[0] })
    s.iceDirty = true
  }
  if (s.iceDirty) {
    var keep = []
    for (var b = 0; b < s.active.length; b++) {
      var c2 = s.active[b]
      if (depth[c2] > 0.05) keep.push(c2)
      else { depth[c2] = 0; s.activeFlag[c2] = 0 }
    }
    s.active = keep
  }
}

// The ice clock: call once per physics step, snowy or not.
// p: { dt, iceSeconds (0 = no ice), iceMax }. Returns true if pools changed.
function tickIce(s, p) {
  s.clock += p.dt
  s.iceDirty = false
  if (p.iceSeconds > 0) freeze(s, p.dt, p.iceSeconds, p.iceMax || 4)
  else if (s.pools.length) { for (var q = 0; q < s.pools.length; q++) for (var c = 0; c < s.pools[q].cells.length; c++) s.ice[s.pools[q].cells[c]] = 0; s.pools = []; s.iceDirty = true }
  return !!s.iceDirty
}

// Is cell i ice?
function isIce(s, i) { return !!(s && s.ice && i >= 0 && s.ice[i]) }

// Ice pools as drawable segments: [{ x, y, w, h, pool }] (px), one per row
// run of a pool, sitting on the ledge line.
function iceSegments(s, cw, ch) {
  var out = []
  for (var q = 0; q < s.pools.length; q++) {
    var cells = s.pools[q].cells, cur = null
    for (var k = 0; k < cells.length; k++) {
      var i = cells[k], col = i % s.w, row = (i - col) / s.w
      if (cur && cur.row === row && cur.c1 === col - 1) cur.c1 = col
      else { cur = { row: row, c0: col, c1: col }; out.push(cur) }
    }
  }
  return out.map(function(g) {
    return { x: g.c0 * cw, y: (g.row + 1) * ch - ch * 0.45, w: (g.c1 - g.c0 + 1) * cw, h: ch * 0.55 }
  })
}

// Icicles hanging under the ledges, as one SVG path (px). Each is a slim
// spike with a slightly bulged root, hanging from the ledge line.
function iciclePath(s, cw, ch) {
  var out = []
  for (var k = 0; k < s.bases.length; k++) {
    var i = s.bases[k], L = s.icicle[i]
    if (!(L > 0.6)) continue
    var col = i % s.w, y = icicleTop(s, i, ch)
    var half = Math.min(cw * 0.45, 0.5 + L * (0.08 + 0.08 * hash01(i * 11)))
    var x = (col + 0.5) * cw + (hash01(i * 3) - 0.5) * cw * 0.8
    function f(v) { return Math.round(v * 10) / 10 }
    out.push("M" + f(x - half) + " " + f(y) + "Q" + f(x - half * 0.6) + " " + f(y + L * 0.35) + " " + f(x) + " " + f(y + L) +
             "Q" + f(x + half * 0.6) + " " + f(y + L * 0.35) + " " + f(x + half) + " " + f(y) + "Z")
  }
  return out.join("")
}

// Icicles slowly sublimate where there's no snow above them any more.
function shrinkIcicles(s, dt, rate) {
  var any = false
  for (var k = 0; k < s.bases.length; k++) {
    var i = s.bases[k]
    if (s.icicle[i] > 0 && !(s.depth[i] > 0.3)) { s.icicle[i] = Math.max(0, s.icicle[i] - rate * dt); any = true }
  }
  return any
}

// Knock icicles within `radius` px of (bx, by) off; returns [{ x, y, len }].
function knockIcicles(s, bx, by, radius, cw, ch) {
  var out = [], r2 = radius * radius
  var c0 = Math.max(0, Math.floor((bx - radius) / cw)), c1 = Math.min(s.w - 1, Math.floor((bx + radius) / cw))
  var r0 = Math.max(0, Math.floor((by - radius) / ch) - 3), r1 = Math.min(s.h - 1, Math.floor((by + radius) / ch))
  for (var row = r0; row <= r1; row++) for (var col = c0; col <= c1; col++) {
    var i = row * s.w + col, L = s.icicle[i]
    if (!(L > 1)) continue
    var x = (col + 0.5) * cw, y = icicleTop(s, i, ch) + L / 2, dx = x - bx, dy = y - by
    if (dx * dx + dy * dy > r2) continue
    out.push({ x: x, y: y, len: L }); s.icicle[i] = 0; s.icicleDirty = true
  }
  return out
}

// Text that has stayed put: only bases seen for at least `secs` seconds
// count as ledges. `seen` maps base index -> first time seen (ms) and is
// updated in place. Returns { L, waiting, next } (next: ms when the next
// base matures, or 0).
function steadyLedges(L, seen, now, secs) {
  if (!L || !(secs > 0)) return { L: L, waiting: false, next: 0 }
  var fresh = {}, keepIdx = [], next = 0
  for (var q = 0; q < L.bases.length; q++) {
    var b = L.bases[q], t = seen[b] !== undefined ? seen[b] : now
    fresh[b] = t
    if (now - t >= secs * 1000) keepIdx.push(q)
    else { var at = t + secs * 1000; if (!next || at < next) next = at }
  }
  for (var k in seen) delete seen[k]
  for (var k2 in fresh) seen[k2] = fresh[k2]
  if (keepIdx.length === L.bases.length) return { L: L, waiting: false, next: 0 }
  var ok = {}
  for (var a = 0; a < keepIdx.length; a++) ok[L.bases[keepIdx[a]]] = true
  var out = { w: L.w, h: L.h, bases: [], nbL: [], nbR: [], line: L.line }
  var extra = ["grip", "cap", "surf", "under"]
  for (var e = 0; e < extra.length; e++) if (L[extra[e]]) out[extra[e]] = []
  for (var c = 0; c < keepIdx.length; c++) {
    var idx = keepIdx[c]
    out.bases.push(L.bases[idx])
    out.nbL.push(ok[L.nbL[idx]] ? L.nbL[idx] : -1)
    out.nbR.push(ok[L.nbR[idx]] ? L.nbR[idx] : -1)
    for (var e2 = 0; e2 < extra.length; e2++) if (L[extra[e2]]) out[extra[e2]].push(L[extra[e2]][idx])
  }
  return { L: out, waiting: true, next: next }
}
