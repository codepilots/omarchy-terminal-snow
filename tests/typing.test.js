const assert = require("assert"), fs = require("fs"), path = require("path")
const src = fs.readFileSync(path.join(__dirname, "../overlay/Model.js"), "utf8").replace(/^\.pragma library.*$/m, "")
const M = new Function(src + "\nreturn { typingChange }")()
const W = 100, H = 40, L = 3
// A screen: lines of text, each line's ink tops at grid row line*L, one base per column.
function screen(lines) {
  const bases = []
  lines.forEach((len, k) => { if (len > 0) for (let c = 2; c < 2 + len; c++) bases.push((k * L) * W + c) })
  bases.sort((a, b) => a - b)
  return { w: W, h: H, bases }
}
function at(lines, k, cols) { const s = screen(lines); s.bases = s.bases.filter(b => !(Math.floor(b / W) === k * L && cols.includes(b % W))); return s }
const base = [30, 12, 40, 8]
// typing one or several characters at the end of the prompt line
assert(M.typingChange(null, screen(base), screen([30, 12, 40, 11]), L), "typing a few characters")
assert(M.typingChange(null, screen([30, 12, 40, 11]), screen(base), L), "deleting")
// output: new lines appear / everything scrolls
assert(!M.typingChange(null, screen(base), screen([30, 12, 40, 8, 50, 60]), L), "new output lines")
assert(!M.typingChange(null, screen(base), screen([12, 40, 8, 33]), L), "scrolling")
// spinner/clock: a line changes in place without its end moving
assert(!M.typingChange(null, screen(base), at(base, 0, [3]), L), "spinner at the start of a line")
// a blinking cursor flips back and forth
const on = screen([30, 12, 40, 9]), off = screen(base)
assert(!M.typingChange(off, on, off, L), "cursor blinking off")
assert(!M.typingChange(on, off, on, L), "cursor blinking on")
// a big burst on one line (pasted output) isn't typing
assert(!M.typingChange(null, screen(base), screen([30, 12, 40, 95]), L), "a long burst")
// resizes and first scans aren't typing
assert(!M.typingChange(null, null, screen(base), L))
assert(!M.typingChange(null, { w: 90, h: 40, bases: [] }, screen(base), L))
// a change in the middle of a line (redraw) isn't typing even if the end moves
const mid = screen([30, 12, 40, 8]); const mid2 = screen([30, 12, 43, 8]); mid2.bases = mid2.bases.filter(b => !(Math.floor(b / W) === 2 * L && (b % W) >= 5 && (b % W) <= 9))
assert(!M.typingChange(null, mid, mid2, L), "middle-of-line rewrite")
console.log("ok")
