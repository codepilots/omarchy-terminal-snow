// Run: node tests/lights.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const Lt = load("Lights.js", "anchors, strings, art, at")
const tg = (cx) => ({ cx, groundY: 200, height: 60, halfWidth: 20 })
const hg = (l, r) => ({ roof: { leftX: l, rightX: r, baseY: 170 } })
// trees at 100 and 180, a cabin 230..290, a tree far away at 900
const pts = Lt.anchors([tg(100), tg(180), tg(900)], [hg(230, 290)])
const S = Lt.strings(pts, 160)
assert(S.length >= 2, "strings between near neighbours (" + S.length + ")")
for (const s of S) {
  assert(s.x1 > s.x0 && s.x1 - s.x0 <= 160, "within reach, left to right")
  assert(s.x0 < 800 && s.x1 < 800, "the far tree gets none")
}
// no string within one owner
assert(!S.some(s => Math.abs(s.x0 - s.x1) < 4))
// sag: the middle hangs below both ends
for (const s of S) { const m = Lt.at(s, 0.5); assert(m.y > Math.max(s.y0, s.y1), "it sags") }
const A = Lt.art(S, 8, 1.5)
assert(/^M[\d. ]+Q/.test(A.wire))
assert(A.bulbs.length >= 3 && new Set(A.bulbs.map(b => b.group)).size === 3, "three twinkle groups")
assert(Lt.strings(pts, 10).length === 0, "nothing in reach, no lights")
// trees on different text lines (60 px apart) aren't strung together across the text
const two = Lt.anchors([tg(100), { cx: 160, groundY: 260, height: 60, halfWidth: 20 }], [])
assert.strictEqual(Lt.strings(two, 160).length, 0, "no strings across lines of text")
console.log("ok")
