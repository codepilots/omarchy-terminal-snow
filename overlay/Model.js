.pragma library
// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Pure helpers for Terminal Snow, kept free of QML types so they can be
// exercised under node (see tests/model.test.js).

var LEVELS = ["flurry", "steady", "blizzard"]

// Per 100 logical px of window width: flakes per second, fall speed (px/s),
// extra wind on top of the user's setting (0-100 scale), and flake size in px.
var PRESETS = {
  flurry:   { rate: 1.1, speed: 45,  wind: 0,  size: 7 },
  steady:   { rate: 2.8, speed: 70,  wind: 5,  size: 6 },
  blizzard: { rate: 7.5, speed: 150, wind: 20, size: 5 }
}

var SETTLE_MODES = ["off", "text", "colour"]
var WIND_DIRECTIONS = ["right", "left", "variable"]

var DEFAULT_CLASSES = "foot, Alacritty, kitty, com.mitchellh.ghostty, org.omarchy.*"

function normalizeLevel(level) {
  return LEVELS.indexOf(level) >= 0 ? level : "flurry"
}

function nextLevel(level) {
  var i = LEVELS.indexOf(normalizeLevel(level))
  return LEVELS[(i + 1) % LEVELS.length]
}

function preset(level) {
  return PRESETS[normalizeLevel(level)]
}

// "foot, org.omarchy.*" -> glob matchers. Only * is a wildcard (repeats
// merged into one); every other character is matched literally. Capped so a
// pasted essay in settings cannot build hundreds of patterns. Matching is a
// linear-time glob walk, never a backtracking regex, and sees only the first
// MAX_CLASS characters of a class, so no pattern and class pair can be slow
// (a regex for "*a*a*a*a*b" against a long class an app chose took minutes).
var MAX_CLASS = 256

function globMatch(pat, s) {
  var p = 0, i = 0, star = -1, mark = 0
  while (i < s.length) {
    if (p < pat.length && pat.charAt(p) === "*") { star = p++; mark = i }
    else if (p < pat.length && pat.charAt(p) === s.charAt(i)) { p++; i++ }
    else if (star >= 0) { p = star + 1; i = ++mark }
    else return false
  }
  while (p < pat.length && pat.charAt(p) === "*") p++
  return p === pat.length
}

function compilePatterns(spec) {
  var text = typeof spec === "string" ? spec : DEFAULT_CLASSES
  var parts = text.split(",")
  var out = []
  for (var i = 0; i < parts.length && out.length < 32; i++) {
    var p = parts[i].trim().slice(0, 128).replace(/\*+/g, "*")
    if (p === "") continue
    out.push({ glob: p, test: (function(g) { return function(cls) { return globMatch(g, String(cls).slice(0, MAX_CLASS)) } })(p) })
  }
  return out
}

function matches(patterns, cls) {
  if (typeof cls !== "string" || cls === "") return false
  if (cls.length > MAX_CLASS) return false  // real classes are short: fail closed
  for (var i = 0; i < patterns.length; i++) if (globMatch(patterns[i].glob, cls)) return true
  return false
}

function num(v) {
  var n = Number(v)
  return isFinite(n) ? n : NaN
}

// Snow panes for one monitor, in that monitor's local logical coordinates.
// `clients` are Hyprland IPC window objects (lastIpcObject), `monitorIpc`
// the monitor's IPC object.
function panesFor(clients, monitorIpc, patterns, snowFullscreen) {
  if (!monitorIpc) return []
  var mx = num(monitorIpc.x) || 0
  var my = num(monitorIpc.y) || 0
  var ws = monitorIpc.activeWorkspace ? num(monitorIpc.activeWorkspace.id) : NaN
  var special = monitorIpc.specialWorkspace ? num(monitorIpc.specialWorkspace.id) : 0
  var out = []
  // A fullscreen window hides the rest of its workspace: only it can show
  // snow, and only if snowFullscreen.
  var full = null
  for (var f = 0; f < clients.length; f++) {
    var fc = clients[f]
    if (fc && fc.fullscreen > 0 && fc.workspace && num(fc.workspace.id) === ws && fc.mapped !== false) full = fc
  }
  if (full && !snowFullscreen) return []
  for (var i = 0; i < clients.length && out.length < 64; i++) {
    var c = clients[i]
    if (full && c !== full) continue
    if (!c || typeof c !== "object") continue
    if (c.mapped === false || c.hidden === true) continue
    var w = c.workspace ? num(c.workspace.id) : NaN
    if (!(w === ws || (special && w === special))) continue
    if (!matches(patterns, c["class"])) continue
    if (!c.at || !c.size) continue
    var x = num(c.at[0]), y = num(c.at[1]), width = num(c.size[0]), height = num(c.size[1])
    if (!(width > 0 && height > 0) || isNaN(x) || isNaN(y)) continue
    var sid = String(c.stableId || "")
    out.push({
      address: String(c.address || ("w" + i)).slice(0, 64),
      stableId: /^[0-9a-fA-F]{1,16}$/.test(sid) ? sid : "",
      x: Math.round(x - mx),
      y: Math.round(y - my),
      w: Math.round(width),
      h: Math.round(height),
      covered: coveredBy(clients, c, ws, special, monitorIpc.id)
    })
  }
  return out
}

// ---- what's stacked above a window (O4) ----------------------------------------
// A terminal's snow is shaped by its text, so it must not be drawn over a
// window that covers that terminal (it would show through, e.g. in a screen
// share). Hyprland draws a shown special workspace above the regular one,
// pinned windows above the rest, and floating windows above tiled ones;
// among floating windows the more recently focused (lower focusHistoryID)
// is the best available guess for which is on top.
function stackRank(c, special) {
  var w = c.workspace ? num(c.workspace.id) : NaN
  return (special && w === special ? 4 : 0) + (c.pinned === true ? 2 : 0) + (c.floating === true || c.pinned === true ? 1 : 0)
}

// Is `o` drawn above `p`? Unknown focus order between two windows of the
// same floating level counts as above (fail closed: fade rather than leak).
function stackedAbove(o, p, special) {
  var ro = stackRank(o, special), rp = stackRank(p, special)
  if (ro !== rp) return ro > rp
  if ((ro & 1) === 0) return false            // two tiled windows don't overlap on purpose
  var fo = num(o.focusHistoryID), fp = num(p.focusHistoryID)
  if (!(fo >= 0) || !(fp >= 0)) return true
  return fo <= fp                             // a tie counts as above (fail closed)
}

function overlapArea(a, b) {
  var ax = num(a.at[0]), ay = num(a.at[1]), aw = num(a.size[0]), ah = num(a.size[1])
  var bx = num(b.at[0]), by = num(b.at[1]), bw = num(b.size[0]), bh = num(b.size[1])
  var w = Math.min(ax + aw, bx + bw) - Math.max(ax, bx)
  var h = Math.min(ay + ah, by + bh) - Math.max(ay, by)
  return w > 0 && h > 0 ? w * h : 0
}

// Does any other mapped, visible window shown with pane window `c` (same
// workspace, the shown special workspace, or pinned on this monitor) sit
// above it and overlap it?
function coveredBy(clients, c, ws, special, monitorId) {
  var addr = String(c.address || "")
  var mon = num(monitorId)
  for (var i = 0; i < clients.length; i++) {
    var o = clients[i]
    if (!o || typeof o !== "object" || o === c) continue
    if (addr !== "" && String(o.address || "") === addr) continue
    if (o.mapped === false || o.hidden === true) continue
    if (!o.at || !o.size) continue
    var w = o.workspace ? num(o.workspace.id) : NaN
    var shown = w === ws || (special && w === special) || (o.pinned === true && num(o.monitor) === mon && mon === mon)
    if (!shown) continue
    // A true-fullscreen window is drawn over ordinary floaters; only pinned
    // windows and the shown special workspace stay above it.
    // (Hyprland reports allowedOverFullscreen for dialogs shown over it; a
    // missing field keeps the fail-closed ranking.)
    if (num(c.fullscreen) >= 2 && o.pinned !== true && o.allowedOverFullscreen === false && !(special && w === special)) continue
    if (!stackedAbove(o, c, special)) continue
    if (overlapArea(o, c) > 0) return true
  }
  return false
}

function clampInt(v, lo, hi, fallback) {
  var n = Number(v)
  if (!isFinite(n)) return fallback
  return Math.max(lo, Math.min(hi, Math.round(n)))
}

function oneOf(v, list, fallback) {
  return list.indexOf(v) >= 0 ? v : fallback
}

// Emission angle in degrees for QtQuick.Particles (0 = right, 90 = down).
// strength 0-100 tilts up to 60 degrees off vertical; sign +1 blows right.
function windAngle(strength, sign) {
  var s = Math.max(0, Math.min(100, Number(strength) || 0))
  var dir = Math.max(-1, Math.min(1, Number(sign) || 0))
  return 90 - dir * s * 0.6
}

// "#rgb" / "#rrggbb" -> [r, g, b]; anything else -> null.
function parseHex(text) {
  if (typeof text !== "string") return null
  var m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())
  if (!m) return null
  var h = m[1]
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2]
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}


// Validate the bar widget's settings (from shell.json) into what the overlay
// reads. `themeRgb` maps "foreground" / "accent" / "muted" to [r, g, b].
function buildConfig(s, themeRgb) {
  s = s && typeof s === "object" ? s : {}
  var colourText = typeof s.settleColour === "string" ? s.settleColour.trim().slice(0, 32) : "foreground"
  var rgb = parseHex(colourText)
  if (!rgb) {
    var t = themeRgb && themeRgb[colourText] ? themeRgb[colourText] : (themeRgb && themeRgb.foreground)
    rgb = Array.isArray(t) && t.length === 3 ? t.map(function(v) { return clampInt(v, 0, 255, 255) }) : [255, 255, 255]
  }
  return {
    classSpec: typeof s.terminalClasses === "string" ? s.terminalClasses.slice(0, 1024) : DEFAULT_CLASSES,
    flakeScale: clampInt(s.flakeScale, 50, 200, 100) / 100,
    settle: oneOf(s.settle, SETTLE_MODES, "off"),
    settleRgb: rgb,
    settleTolerance: clampInt(s.settleTolerance, 1, 100, 25),
    settleSeconds: clampInt(s.settleSeconds, 3, 300, 20),
    settleOnBottom: s.settleOnBottom !== false,
    driftHeight: clampInt(s.driftHeight, 2, 60, 10),
    trees: s.trees === true,
    treeStyle: oneOf(s.treeStyle, ["christmas", "forest"], "christmas"),
    treeCount: clampInt(s.treeCount, 1, 100, 4),
    treeSize: oneOf(s.treeSize, ["small", "medium", "large"], "medium"),
    treeLights: s.treeLights !== false,
    reindeer: s.reindeer === true,
    reindeerCount: clampInt(s.reindeerCount, 1, 30, 3),
    reindeerScale: oneOf(s.reindeerSize, ["small", "medium", "large"], "medium") === "small" ? 0.75
      : oneOf(s.reindeerSize, ["small", "medium", "large"], "medium") === "large" ? 1.3 : 1,
    reindeerSize: oneOf(s.reindeerSize, ["small", "medium", "large"], "medium"),
    rudolph: s.rudolph !== false,
    mossCount: clampInt(s.mossCount, 1, 12, 4),
    village: s.village === true,
    villageHouses: clampInt(s.villageHouses, 2, 10, 5),
    elves: clampInt(s.elves, 0, 15, 5),
    villageSmoke: s.villageSmoke !== false,
    snowFullscreen: s.snowFullscreen === true,
    animationRate: clampInt(s.animationRate, 10, 30, 20),
    // 0 = draw on every display frame; otherwise frames per second.
    refreshRate: [0, 60, 45, 30, 24, 20].indexOf(Number(s.refreshRate)) >= 0 ? Number(s.refreshRate) : 0,
    weather: s.weather === "changing" ? "changing" : "fixed",
    dayNight: ["auto", "day", "night"].indexOf(s.dayNight) >= 0 ? s.dayNight : "auto",
    latitude: clampInt(s.latitude, -66, 66, 52),
    christmas: s.christmas !== false,
    terminalReactions: s.terminalReactions !== false,
    snowballs: s.snowballs !== false,
    sledging: s.sledging !== false,
    footprints: s.footprints !== false,
    whileTyping: ["normal", "pause", "fade"].indexOf(s.whileTyping) >= 0 ? s.whileTyping : "fade",
    carols: s.carols !== false,
    carolMinutes: clampInt(s.carolMinutes, 2, 60, 10),
    carolVolume: clampInt(s.carolVolume, 0, 100, 50),
    album: s.album === true,
    albumVolume: clampInt(s.albumVolume, 0, 100, 60),
    steadySeconds: clampInt(s.steadySeconds, 0, 60, 0),
    reindeerJump: clampInt(s.reindeerJump, 1, 10, 1),
    reindeerSounds: s.reindeerSounds !== false,
    ice: s.ice !== false,
    iceMinutes: clampInt(s.iceMinutes, 1, 60, 5),
    icicles: s.icicles !== false,
    icicleLength: clampInt(s.icicleLength, 4, 60, 24),
    iciclesTop: s.iciclesTop === true,
    fairyLights: s.fairyLights !== false,
    lightsDistance: clampInt(s.lightsDistance, 40, 400, 160),
    explorers: clampInt(s.explorers, 0, 4, 2),
    elfChat: s.elfChat !== false,
    elfFriends: typeof s.elfFriends === "string" ? s.elfFriends.slice(0, 600) : "",
    elfGym: s.elfGym !== false,
    snowmen: s.snowmen !== false,
    snowAngels: s.snowAngels !== false,
    sweeping: s.sweeping !== false,
    feedReindeer: s.feedReindeer !== false,
    ladders: s.ladders !== false,
    skating: s.skating !== false,
    santa: s.santa !== false,
    santaMinutes: clampInt(s.santaMinutes, 3, 60, 15),
    foxes: s.foxes !== false,
    foxCount: clampInt(s.foxCount, 1, 8, 2),
    owls: s.owls !== false,
    owlCount: clampInt(s.owlCount, 1, 6, 2),
    penguins: s.penguins === true,
    penguinCount: clampInt(s.penguinCount, 1, 12, 4),
    penguinHats: s.penguinHats !== false,
    seals: s.seals === true,
    animalVolume: clampInt(s.animalVolume, 0, 100, 50),
    thud: s.thud !== false,
    avalanches: s.avalanches !== false,
    thudVolume: clampInt(s.thudVolume, 0, 100, 50),
    blower: s.blower === true,
    blowerRadius: clampInt(s.blowerRadius, 10, 120, 40),
    blowerStrength: clampInt(s.blowerStrength, 10, 100, 60),
    windDirection: oneOf(s.windDirection, WIND_DIRECTIONS, "right"),
    windStrength: clampInt(s.windStrength, 0, 100, 15),
    gusts: clampInt(s.gusts, 0, 100, 30)
  }
}

// ---- resource limits ---------------------------------------------------------
// Each landing cell costs ~37 bytes in Drift.js (plus the scan itself), so
// the grid is budgeted: at most PANE_CELLS per window and TOTAL_CELLS shared
// by every window, and at most MAX_SCANS ledges.py captures run at once.
var MAX_SCANS = 2
var PANE_CELLS = 1000000
var TOTAL_CELLS = 2500000
var CELL_PX = 4        // logical px per landing cell, when the budget allows
var MAX_GRID_SIDE = 1960 // under ledges.py's MAX_SIDE (2000), with rounding room
var MIN_SCAN_SCALE = 0.01 // ledges.py's lower clamp

// Hyprland events that can move, open, close, hide, raise or refocus a
// window. Title changes (a web page updating document.title) never do, and
// can arrive many times a second. Hyprland also re-sends the active-window
// pair on every title change of the focused window: "activewindow"
// ("class,title") always comes with "activewindowv2" (the address, hex), so
// only v2 counts, and only when the focused address changed (`lastActive`,
// kept with activeAfterEvent). Unknown shapes refresh (safe default).
function refreshEvent(name, data, lastActive) {
  if (name === "windowtitle" || name === "windowtitlev2" || name === "activewindow") return false
  if (name === "activewindowv2") {
    var a = eventAddress(data)
    return a === null || a !== lastActive
  }
  return true
}

// activewindowv2 data -> lowercase hex address, "" when nothing is focused
// ("," or empty), null when it isn't an address.
function eventAddress(data) {
  if (typeof data !== "string") return null
  var d = data.trim()
  if (d === "" || d === ",") return ""
  d = d.replace(/^0x/i, "")
  return /^[0-9a-fA-F]{1,16}$/.test(d) ? d.toLowerCase() : null
}

// The last focused address after an event (unchanged for other events).
function activeAfterEvent(name, data, lastActive) {
  if (name !== "activewindowv2") return lastActive
  var a = eventAddress(data)
  return a === null ? lastActive : a
}

// Throttle for event-driven refreshes: wait ms before refreshing, given
// the time of the last refresh. A burst settles for 60 ms; refreshes are at
// least 200 ms apart however fast events come.
function refreshDelay(now, lastRefresh) {
  var gap = Number(now) - Number(lastRefresh)
  if (!(gap >= 0)) return 200
  return Math.max(60, Math.min(200, 200 - gap))
}

// Landing cells one window may use when `panes` windows are snowing.
function cellBudget(panes) {
  var n = Math.floor(Number(panes))
  if (!(n >= 1)) n = 1
  return Math.min(PANE_CELLS, Math.floor(TOTAL_CELLS / n))
}

// grim's -s for a window's scan: one cell per CELL_PX logical px, coarser
// for huge windows so the grid fits cellBudget(panes) and ledges.py's side
// limit. grim -s counts buffer px (logical * monitorScale).
function scanScale(paneW, paneH, monitorScale, panes) {
  var ms = Number(monitorScale)
  if (!(ms > 0 && ms < 16)) ms = 1
  var base = 1 / (CELL_PX * ms)
  var w = Number(paneW), h = Number(paneH)
  if (!(w > 0 && h > 0 && isFinite(w) && isFinite(h))) return base
  var gw = w / CELL_PX, gh = h / CELL_PX
  var budget = cellBudget(panes) * 0.98   // room for grim's rounding
  var k = Math.max(1, Math.sqrt(gw * gh / budget), Math.max(gw, gh) / MAX_GRID_SIDE)
  return k === 1 ? base : Math.max(MIN_SCAN_SCALE, base / k)
}

// The falling-snow emitter for a window: flakes per second and the most
// alive at once, capped so a huge window can't spawn unbounded particles.
function emitBudget(width, ratePer100, lifeMs) {
  var r = Number(width) / 100 * Number(ratePer100)
  if (!isFinite(r)) r = 0.5
  r = Math.max(0.5, Math.min(300, r))
  var life = Number(lifeMs)
  if (!(life > 0 && isFinite(life))) life = 0
  return { rate: r, max: Math.min(8000, Math.ceil(r * life / 1000) + 20) }
}

// Ledge JSON from ledges.py -> { w, h, bases, nbL, nbR } (validated) or null.
// maxCells (default PANE_CELLS) caps w * h, which sizes every Drift array.
function decodeLedges(text, maxCells) {
  if (typeof text !== "string" || text.length === 0 || text.length > 1200000) return null
  var cap = Number(maxCells)
  if (!(cap > 0 && cap <= PANE_CELLS)) cap = PANE_CELLS
  var d
  try { d = JSON.parse(text) } catch (e) { return null }
  if (!d || typeof d !== "object") return null
  var w = d.w, h = d.h
  if (!(Number.isInteger(w) && Number.isInteger(h))) return null
  if (!(w > 0 && h > 0 && w <= 2000 && h <= 2000 && w * h <= cap)) return null
  var b = d.bases, l = d.nbL, r = d.nbR, n = w * h
  if (!Array.isArray(b) || !Array.isArray(l) || !Array.isArray(r)) return null
  if (b.length === 0 || b.length > 40000 || l.length !== b.length || r.length !== b.length) return null
  for (var i = 0; i < b.length; i++) {
    var v = b[i], x = l[i], y = r[i]
    if (v !== (v | 0) || v < 0 || v >= n) return null
    if (x !== (x | 0) || x < -1 || x >= n || y !== (y | 0) || y < -1 || y >= n) return null
  }
  // A neighbour that isn't itself a base (e.g. cut by the size cap) is no neighbour.
  var isBase = {}
  for (i = 0; i < b.length; i++) isBase[b[i]] = true
  l = l.map(function(v) { return v >= 0 && !isBase[v] ? -1 : v })
  r = r.map(function(v) { return v >= 0 && !isBase[v] ? -1 : v })
  var line = Number(d.line), under = null
  if (Array.isArray(d.under) && d.under.length === b.length) {
    under = d.under.map(function(v) { v = v | 0; return v < 0 ? 0 : v > 12 ? 12 : v })
  }
  return { w: w, h: h, bases: b, nbL: l, nbR: r, line: line >= 2 && line <= 20 ? line : 0, under: under }
}

// Hyprland "cursorpos" reply ("1317, 608") -> [x, y] or null.
function parseCursor(text) {
  var m = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(String(text).slice(0, 64))
  return m ? [Number(m[1]), Number(m[2])] : null
}


// ---- weather, day and night, Christmas -----------------------------------------

function lerp(a, b, t) { return a + (b - a) * t }

// Changing weather: over a 20-minute cycle the snow goes flurry -> steady ->
// blizzard -> steady -> flurry, blending smoothly between them. `ms` is the
// wall clock, so every window agrees. Returns a preset.
function weatherPreset(ms, cycleMin) {
  var cyc = (cycleMin || 20) * 60000
  var t = ((ms % cyc) + cyc) % cyc / cyc            // 0..1 through the cycle
  // Intensity 0 (flurry) .. 2 (blizzard): a smooth rise and fall with a calm spell.
  var k = t < 0.25 ? 0 : 1 - Math.cos((t - 0.25) / 0.75 * 2 * Math.PI)   // 0..2..0
  var a = k < 1 ? PRESETS.flurry : PRESETS.steady, b = k < 1 ? PRESETS.steady : PRESETS.blizzard, f = k < 1 ? k : k - 1
  return { rate: lerp(a.rate, b.rate, f), speed: lerp(a.speed, b.speed, f), wind: lerp(a.wind, b.wind, f), size: lerp(a.size, b.size, f), intensity: k / 2 }
}

// Sunrise and sunset (local hours) for a day of the year and latitude, from
// the standard sunrise equation (no network, no location lookup).
function sunTimes(dayOfYear, lat, tzOffsetHours, lonDeg) {
  var rad = Math.PI / 180
  var decl = -23.44 * Math.cos(2 * Math.PI / 365 * (dayOfYear + 10)) * rad
  var phi = lat * rad
  var cosH = (Math.sin(-0.833 * rad) - Math.sin(phi) * Math.sin(decl)) / (Math.cos(phi) * Math.cos(decl))
  if (cosH > 1) return { rise: 12, set: 12 }      // polar night
  if (cosH < -1) return { rise: 0, set: 24 }      // midnight sun
  var h = Math.acos(cosH) / rad / 15
  // Solar noon in local time: 12 + zone offset - longitude/15.
  var tz = tzOffsetHours || 0, lon = lonDeg === undefined || lonDeg === null ? tz * 15 : lonDeg
  var noon = 12 + tz - lon / 15
  return { rise: noon - h, set: noon + h }
}

// How dark it is, 0 (day) .. 1 (night), easing over ~45 minutes of twilight.
// mode: "auto" | "day" | "night".
function darkness(date, mode, lat) {
  if (mode === "day") return 0
  if (mode === "night") return 1
  var start = new Date(date.getFullYear(), 0, 1)
  var doy = Math.floor((date - start) / 86400000) + 1
  var tz = -date.getTimezoneOffset() / 60
  var st = sunTimes(doy, lat === undefined ? 52 : lat, tz, tz * 15)
  var hr = date.getHours() + date.getMinutes() / 60
  var tw = 0.75
  if (hr >= st.rise + tw && hr <= st.set - tw) return 0
  if (hr <= st.rise - tw || hr >= st.set + tw) return 1
  var x = hr < 12 ? (st.rise + tw - hr) / (2 * tw) : (hr - (st.set - tw)) / (2 * tw)
  return Math.max(0, Math.min(1, x))
}

// Late night (elves go to bed): 23:00 - 06:00 local.
function bedtime(date) { var h = date.getHours(); return h >= 23 || h < 6 }

// Advent: day 1..24 in December, 25 and 26 for Christmas itself, else 0.
function advent(date) { return date.getMonth() === 11 && date.getDate() <= 26 ? date.getDate() : 0 }

// Mix two #rrggbb colours.
function mixHex(a, b, t) {
  function ch(h, i) { return parseInt(h.substr(1 + i * 2, 2), 16) }
  var out = "#"
  for (var i = 0; i < 3; i++) { var v = Math.round(lerp(ch(a, i), ch(b, i), t)); out += (v < 16 ? "0" : "") + v.toString(16) }
  return out
}

// ---- telling typing from other changes ---------------------------------------------

// Did the window change the way typing changes it? Typing (or deleting) grows
// or shrinks the end of a single line; program output scrolls or rewrites many
// lines, and spinners, clocks and blinking cursors change a line in place or
// flip back and forth. prev/next are decoded ledges, older is the scan before
// prev (or null), lineCells is grid rows per text line.
function typingChange(older, prev, next, lineCells) {
  if (!prev || !next || prev.w !== next.w || prev.h !== next.h) return false
  var w = next.w
  function rows(d) {
    var m = {}
    for (var i = 0; i < d.bases.length; i++) {
      var r = Math.floor(d.bases[i] / w), c = d.bases[i] % w
      if (!m[r]) m[r] = []
      m[r].push(c)
    }
    for (var k in m) m[k].sort(function(a, b) { return a - b })
    return m
  }
  function same(a, b) { if (!a || !b) return a === b; if (a.length !== b.length) return false; for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true }
  // A blinking cursor or a two-frame spinner: back to how it was two scans ago.
  if (older && older.w === w && older.h === next.h && older.bases.length === next.bases.length) {
    var back = true
    for (var q = 0; q < next.bases.length; q++) if (older.bases[q] !== next.bases[q]) { back = false; break }
    if (back) return false
  }
  var a = rows(prev), b = rows(next), changed = [], seen = {}
  for (var r1 in a) { seen[r1] = 1; if (!same(a[r1], b[r1])) changed.push(Number(r1)) }
  for (var r2 in b) if (!seen[r2] && !same(a[r2], b[r2])) changed.push(Number(r2))
  if (changed.length === 0) return false
  changed.sort(function(x, y) { return x - y })
  var lc = lineCells || 4
  if (changed[changed.length - 1] - changed[0] > Math.max(1, lc * 0.75)) return false   // more than one line
  // Letter tops can land in different grid rows from scan to scan, so treat
  // the line as one band: which columns have ink anywhere in it.
  function band(m) {
    var cols = {}, end = -1
    for (var r = changed[0]; r <= changed[changed.length - 1]; r++) {
      var list = m[r] || []
      for (var i = 0; i < list.length; i++) { cols[list[i]] = 1; if (list[i] > end) end = list[i] }
    }
    return { cols: cols, end: end }
  }
  var A = band(a), Bn = band(b)
  if (A.end < 0 || Bn.end < 0) return false                         // a line appeared or vanished
  var moved = Math.abs(Bn.end - A.end)
  // Up to ~40 characters between scans (a character is about half a line height wide).
  if (moved < 1 || moved > Math.max(24, 40 * 0.55 * lc)) return false   // in place, or a burst of output
  // Everything left of the edit stays put (allowing a couple of cells of noise).
  var upto = Math.min(A.end, Bn.end) - 2, diff = 0
  for (var c = 0; c <= upto; c++) if (!!A.cols[c] !== !!Bn.cols[c]) diff++
  return diff <= 2
}

// The village album (downloaded separately, see album/). `raw` is the text of
// the album.json the download script left in the data directory; returns the
// playable tracks as [{ file, title, seconds, art }], keeping only plain "NN-slug.mp3"
// names so nothing outside that directory can be named.
// Path of a per-user runtime file (event file, mpv socket): only inside
// $XDG_RUNTIME_DIR, never a shared fallback like /tmp. "" when unusable.
function runtimeFile(dir, name) {
  if (typeof dir !== "string" || dir.length < 2 || dir.length > 256 || dir.charAt(0) !== "/") return ""
  if (/[\x00-\x1f]/.test(dir) || /(^|\/)\.\.(\/|$)/.test(dir)) return ""
  if (typeof name !== "string" || !/^[a-z0-9][a-z0-9.-]{0,63}$/.test(name)) return ""
  return dir.replace(/\/+$/, "") + "/" + name
}

// Hyprland's request socket ($XDG_RUNTIME_DIR/hypr/<signature>/.socket.sock),
// with the runtime directory checked as in runtimeFile and the signature
// limited to [A-Za-z0-9_]. "" (cursor tracking off) when either is unusable.
function hyprSocket(dir, sig) {
  if (typeof sig !== "string" || !/^[A-Za-z0-9_]{1,128}$/.test(sig)) return ""
  if (runtimeFile(dir, "hypr") === "") return ""
  return runtimeFile(dir, "hypr") + "/" + sig + "/.socket.sock"
}

function albumTracks(raw) {
  var out = []
  if (typeof raw !== "string" || raw.length > 65536) return out
  var a
  try { a = JSON.parse(raw) } catch (e) { return out }
  var list = a && Array.isArray(a.tracks) ? a.tracks : []
  for (var i = 0; i < list.length && out.length < 32; i++) {
    var t = list[i]
    if (!t || typeof t.file !== "string" || !/^[0-9]{2}-[a-z0-9-]{1,80}\.mp3$/.test(t.file)) continue
    out.push({ file: t.file, title: typeof t.title === "string" ? t.title.slice(0, 120) : t.file,
      seconds: typeof t.seconds === "number" && t.seconds > 0 && t.seconds < 36000 ? Math.round(t.seconds) : 0,
      art: typeof t.art === "string" && /^[0-9]{2}-[a-z0-9-]{1,80}\.jpg$/.test(t.art) ? t.art : "" })
  }
  return out
}

// "m:ss" for the album's track list.
function minSec(seconds) {
  var n = Math.max(0, Math.round(Number(seconds) || 0))
  return Math.floor(n / 60) + ":" + (n % 60 < 10 ? "0" : "") + (n % 60)
}


// ---- settings the service persists (state file) and accepts over IPC ----
// Only these keys, and only booleans, finite numbers and short strings, so
// neither shell.json oddities nor IPC input can grow the state file past the
// 16 KB its readers accept (which would silently freeze the overlay).
var SETTING_KEYS = ["terminalClasses", "flakeScale", "settle", "settleColour", "settleTolerance",
  "settleSeconds", "settleOnBottom", "driftHeight", "windDirection", "windStrength", "gusts",
  "blower", "blowerRadius", "blowerStrength", "thud", "thudVolume", "avalanches", "trees", "treeStyle", "treeCount", "treeSize", "treeLights",
  "reindeer", "reindeerCount", "reindeerSize", "rudolph", "mossCount",
  "village", "villageHouses", "elves", "villageSmoke", "carols", "carolMinutes", "carolVolume", "album", "albumVolume",
  "steadySeconds", "reindeerJump", "reindeerSounds", "ice", "iceMinutes", "icicles", "iciclesTop", "icicleLength", "fairyLights", "lightsDistance", "explorers", "terminalReactions", "snowballs", "sledging", "footprints", "weather", "dayNight", "latitude", "christmas", "snowFullscreen", "whileTyping", "animationRate", "refreshRate", "elfChat", "elfFriends", "elfGym", "snowmen", "snowAngels", "sweeping", "feedReindeer", "ladders", "skating", "santa", "santaMinutes", "foxes", "foxCount", "owls", "owlCount", "penguins", "penguinCount", "penguinHats", "seals", "animalVolume"]
var STRING_CAPS = { terminalClasses: 1024, elfFriends: 600, settleColour: 32 }

// One setting value as stored: undefined drops it.
function settingValue(key, v) {
  if (SETTING_KEYS.indexOf(key) < 0) return undefined
  if (typeof v === "boolean") return v
  if (typeof v === "number") return isFinite(v) ? v : undefined
  if (typeof v === "string") return v.slice(0, STRING_CAPS[key] || 16)
  return undefined
}

// A settings value typed over IPC ("true", "40", "variable", ...).
function ipcValue(key, text) {
  var s = String(text)
  var v = s === "true" ? true : s === "false" ? false : /^-?[0-9]{1,9}(\.[0-9]{1,6})?$/.test(s) ? Number(s) : s
  return settingValue(key, v)
}

// The settings object to persist: allowed keys only, values as above.
function persistSettings(s) {
  var out = {}
  if (!s || typeof s !== "object" || Array.isArray(s)) return out
  for (var i = 0; i < SETTING_KEYS.length; i++) {
    var k = SETTING_KEYS[i]
    if (!Object.prototype.hasOwnProperty.call(s, k)) continue
    var v = settingValue(k, s[k])
    if (v !== undefined) out[k] = v
  }
  return out
}

// An XDG base directory: the variable only if it's absolute (the spec says to
// ignore relative ones), else $HOME + fallback. "" if neither is usable.
function userDir(xdg, home, fallback) {
  if (typeof xdg === "string" && xdg.charAt(0) === "/" && !/[\x00-\x1f]/.test(xdg)) return xdg.replace(/\/+$/, "")
  if (typeof home === "string" && home.charAt(0) === "/" && !/[\x00-\x1f]/.test(home)) return home.replace(/\/+$/, "") + fallback
  return ""
}

// "%1"/"%2" placeholders filled literally (String.replace would expand $&,
// $` and $' inside a phone's self-chosen name).
function fill(template, a, b) {
  return String(template).split("%1").map(function(part) { return part.split("%2").join(String(b)) }).join(String(a))
}

// A file path from Qt.resolvedUrl, decoded (the install path may hold %, # or
// spaces). "" for anything that isn't a well-formed file:// URL (e.g. the
// qrc:/qs-blackhole a standalone Quickshell gives paths outside its config).
function localPath(url) {
  var u = String(url)
  if (!/^file:\/\/\//.test(u)) return ""
  try { return decodeURIComponent(u.slice(7)) } catch (e) { return "" }
}

// A file:// URL for a local path, each segment percent-encoded (a data
// directory with #, ? or % in its name otherwise breaks the link).
function fileUrl(path) {
  return "file://" + String(path).split("/").map(encodeURIComponent).join("/")
}
