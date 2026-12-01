// Run: node tests/model.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const src = fs.readFileSync(path.join(__dirname, "..", "overlay", "Model.js"), "utf8").replace(/^\.pragma library\s*/, "")
const M = new Function(src + "; return { LEVELS, PRESETS, DEFAULT_CLASSES, normalizeLevel, nextLevel, preset, compilePatterns, matches, panesFor, windAngle, parseHex, clampInt, oneOf, buildConfig, decodeLedges, parseCursor, albumTracks, minSec, runtimeFile }")()

const pats = M.compilePatterns(M.DEFAULT_CLASSES)
assert(M.matches(pats, "foot"))
assert(M.matches(pats, "org.omarchy.btop"))
assert(!M.matches(pats, "chromium"))
assert(!M.matches(pats, "orgXomarchyXbtop"), "dot must be literal")
assert(!M.matches(pats, "footx"), "anchored")
assert(!M.matches(pats, '<img src="https://example.invalid/t">'), "markup-shaped class never matches")
assert.strictEqual(M.compilePatterns("a,".repeat(100)).length, 32, "pattern cap")
assert.strictEqual(M.compilePatterns("(.*)+[").length, 1, "regex metachars escaped")

assert.strictEqual(M.nextLevel("flurry"), "steady")
assert.strictEqual(M.nextLevel("blizzard"), "flurry")
assert.strictEqual(M.normalizeLevel("<b>"), "flurry")

const mon = { x: 1920, y: 0, activeWorkspace: { id: 2 }, specialWorkspace: { id: 0 } }
const clients = [
  { address: "0x1", class: "foot", workspace: { id: 2 }, at: [1950, 38], size: [900, 1100] },
  { address: "0x2", class: "foot", workspace: { id: 1 }, at: [10, 38], size: [900, 1100] },
  { address: "0x3", class: "chromium", workspace: { id: 2 }, at: [2900, 38], size: [900, 1100] },
  { address: "0x4", class: "org.omarchy.btop", workspace: { id: 2 }, at: [2900, 38], size: [0, 1100] },
  { address: "0x5", class: "kitty", workspace: { id: 2 }, hidden: true, at: [2900, 38], size: [9, 9] },
  null, "junk"
]
const panes = M.panesFor(clients, mon, pats)
assert.deepStrictEqual(panes, [{ address: "0x1", stableId: "", x: 30, y: 38, w: 900, h: 1100 }])

const special = M.panesFor([{ address: "s", class: "foot", workspace: { id: -98 }, at: [1920, 0], size: [5, 5] }],
  Object.assign({}, mon, { specialWorkspace: { id: -98 } }), pats)
assert.strictEqual(special.length, 1, "special workspace included when shown")
assert.deepStrictEqual(M.panesFor(clients, null, pats), [])

// wind
assert.strictEqual(M.windAngle(0, 1), 90)
assert.strictEqual(M.windAngle(100, 1), 30, "full right wind")
assert.strictEqual(M.windAngle(100, -1), 150, "full left wind")
assert.strictEqual(M.windAngle(500, 1), 30, "clamped")
assert.strictEqual(M.windAngle("x", 1), 90)

// colours
assert.deepStrictEqual(M.parseHex("#fff"), [255, 255, 255])
assert.deepStrictEqual(M.parseHex("a0b1c2"), [160, 177, 194])
assert.strictEqual(M.parseHex("<b>red</b>"), null)
assert.strictEqual(M.clampInt("999", 0, 100, 5), 100)
assert.strictEqual(M.oneOf("sideways", ["left", "right"], "right"), "right")

// config
const cfg = M.buildConfig({ settle: "colour", settleColour: "accent", windStrength: 900, gusts: "x", settleSeconds: 1 },
  { foreground: [1, 2, 3], accent: [200, 100, 50] })
assert.deepStrictEqual(cfg.settleRgb, [200, 100, 50])
assert.strictEqual(cfg.windStrength, 100); assert.strictEqual(cfg.gusts, 30); assert.strictEqual(cfg.settleSeconds, 3)
assert.deepStrictEqual(M.buildConfig({ settleColour: "#00ff00" }, null).settleRgb, [0, 255, 0])
assert.strictEqual(M.buildConfig({ settle: "<script>" }, null).settle, "off")
assert.deepStrictEqual(M.buildConfig(null, null).settleRgb, [255, 255, 255])

// cursor + blower config
assert.deepStrictEqual(M.parseCursor("1317, 608"), [1317, 608])
assert.deepStrictEqual(M.parseCursor("-5,12.5\n"), [-5, 12.5])
assert.strictEqual(M.parseCursor("error: nope"), null)
const bc = M.buildConfig({ blower: "yes", blowerRadius: 999 }, null)
assert.strictEqual(bc.blower, false, "only true enables"); assert.strictEqual(bc.blowerRadius, 120)

// ledge decoding (validated: lengths match, indices in range)
const ok = M.decodeLedges(JSON.stringify({ w: 4, h: 3, bases: [5, 6], nbL: [-1, 5], nbR: [6, -1] }))
assert.deepStrictEqual(ok.bases, [5, 6])
assert.strictEqual(M.decodeLedges("nope"), null)
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 99999, h: 1, bases: [0], nbL: [-1], nbR: [-1] })), null)
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 4, h: 3, bases: [12], nbL: [-1], nbR: [-1] })), null, "out of range")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 4, h: 3, bases: [1, 2], nbL: [-1], nbR: [-1, -1] })), null, "length mismatch")
assert.strictEqual(M.decodeLedges(JSON.stringify({ w: 4, h: 3, bases: [1.5], nbL: [-1], nbR: [-1] })), null, "non-integer")
assert.strictEqual(M.decodeLedges("x".repeat(1000000)), null)

// panes carry a validated stableId for grim -T
const sp = M.panesFor([{ address: "0x9", stableId: "1800000b", class: "foot", workspace: { id: 2 }, at: [1920, 0], size: [5, 5] },
                       { address: "0xa", stableId: "1; rm", class: "foot", workspace: { id: 2 }, at: [1920, 0], size: [5, 5] }], mon, pats)
assert.strictEqual(sp[0].stableId, "1800000b"); assert.strictEqual(sp[1].stableId, "")

// the village album
assert.strictEqual(M.buildConfig({}, null).album, false)
assert.strictEqual(M.buildConfig({ album: "yes" }, null).album, false)
assert.strictEqual(M.buildConfig({ album: true }, null).album, true)
assert.deepStrictEqual(M.albumTracks(JSON.stringify({ tracks: [
  { file: "01-sweep-the-deep-drift.mp3", title: "Sweep the Deep Drift", seconds: 300.0, art: "01-sweep-the-deep-drift.jpg" },
  { file: "../../etc/passwd" }, { file: "02-x.wav" }, { file: "/abs/03-y.mp3" }, null,
  { file: "04-no-title.mp3", seconds: -5, art: "../x.jpg" }] })),
  [{ file: "01-sweep-the-deep-drift.mp3", title: "Sweep the Deep Drift", seconds: 300, art: "01-sweep-the-deep-drift.jpg" },
   { file: "04-no-title.mp3", title: "04-no-title.mp3", seconds: 0, art: "" }])
assert.strictEqual(M.buildConfig({}, null).albumVolume, 60)
assert.strictEqual(M.buildConfig({ albumVolume: 500 }, null).albumVolume, 100)
assert.strictEqual(M.minSec(295), "4:55")
assert.strictEqual(M.minSec(3600), "60:00")
assert.strictEqual(M.minSec("x"), "0:00")
assert.deepStrictEqual(M.albumTracks("not json"), [])
assert.deepStrictEqual(M.albumTracks(undefined), [])

console.log("ok")

// runtime files live only in XDG_RUNTIME_DIR, never a shared /tmp fallback
assert.strictEqual(M.runtimeFile("/run/user/1000", "terminal-snow-event"), "/run/user/1000/terminal-snow-event")
assert.strictEqual(M.runtimeFile("/run/user/1000/", "terminal-snow-album.sock"), "/run/user/1000/terminal-snow-album.sock")
for (const bad of [undefined, null, "", "/", "relative/dir", "/run/../tmp", "/run/user/1000\n", 42])
  assert.strictEqual(M.runtimeFile(bad, "terminal-snow-event"), "", "unusable dir " + JSON.stringify(bad))
assert.strictEqual(M.runtimeFile("/run/user/1000", "../x"), "")
assert.strictEqual(M.runtimeFile("/run/user/1000", "a/b"), "")

// a neighbour that isn't a base (cut by the cap in ledges.py) is dropped
const dang = M.decodeLedges(JSON.stringify({ w: 4, h: 3, bases: [5, 6], nbL: [-1, 9], nbR: [6, 7] }))
assert.deepStrictEqual(dang.nbL, [-1, -1])
assert.deepStrictEqual(dang.nbR, [6, -1])
