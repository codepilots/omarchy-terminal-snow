// Run: node tests/overlay.test.js
// Overlay hardening from the third review: windows covering a terminal (O4),
// file:// path decoding, the Hyprland socket path, window-class pattern
// matching cost, and active-window event dedupe.
// MODEL_JS=<file> runs the same checks against another copy of Model.js.
const fs = require("fs"), path = require("path"), assert = require("assert"), cp = require("child_process")
const modelFile = process.env.MODEL_JS || path.join(__dirname, "..", "overlay", "Model.js")
const src = fs.readFileSync(modelFile, "utf8").replace(/^\.pragma library\s*/, "")
const names = ["panesFor", "compilePatterns", "matches", "localPath", "hyprSocket", "refreshEvent", "activeAfterEvent"]
const M = new Function(src + "; return {" + names.map(n => n + ": typeof " + n + " === 'undefined' ? undefined : " + n).join(", ") + "}")()

let failed = 0
function t(name, fn) {
  try { fn(); console.log("ok   " + name) } catch (e) { failed++; console.log("FAIL " + name + ": " + (e && e.message)) }
}

// ---- O4: windows above a terminal --------------------------------------------
const mon = { id: 0, x: 0, y: 0, activeWorkspace: { id: 1 }, specialWorkspace: { id: 0 } }
const pats = () => M.compilePatterns("foot")
function win(o) {
  return Object.assign({ class: "foot", workspace: { id: 1 }, at: [0, 0], size: [1000, 800], floating: false, pinned: false,
    focusHistoryID: 1, mapped: true, hidden: false, fullscreen: 0 }, o)
}
function covered(clients, addr) {
  const p = M.panesFor(clients, mon, pats()).filter(q => q.address === addr)
  assert.strictEqual(p.length, 1, "pane " + addr + " present")
  return p[0].covered
}
t("O4 tiled terminal under a floating window is covered", () => {
  const cs = [win({ address: "0xa" }), win({ address: "0xb", class: "firefox", floating: true, at: [500, 400], size: [600, 500], focusHistoryID: 0 })]
  assert.strictEqual(covered(cs, "0xa"), true)
})
t("O4 floating terminal above a tiled window is not covered", () => {
  const cs = [win({ address: "0xa", floating: true, at: [100, 100], size: [400, 300], focusHistoryID: 3 }),
    win({ address: "0xb", class: "chromium", at: [0, 0], size: [1920, 1080], focusHistoryID: 0 })]
  assert.strictEqual(covered(cs, "0xa"), false)
})
t("O4 two floating windows: the more recently focused one is on top", () => {
  const a = win({ address: "0xa", floating: true, at: [100, 100], size: [400, 300], focusHistoryID: 0 })
  const b = win({ address: "0xb", class: "mpv", floating: true, at: [300, 200], size: [400, 300], focusHistoryID: 1 })
  assert.strictEqual(covered([a, b], "0xa"), false, "terminal focused last: on top")
  assert.strictEqual(covered([Object.assign({}, a, { focusHistoryID: 2 }), b], "0xa"), true, "other focused last: covers")
})
t("O4 a floater that doesn't overlap (edges touching) doesn't cover", () => {
  const cs = [win({ address: "0xa" }), win({ address: "0xb", class: "mpv", floating: true, at: [1000, 0], size: [300, 300], focusHistoryID: 0 }),
    win({ address: "0xc", class: "mpv", floating: true, at: [0, 800], size: [300, 300], focusHistoryID: 0 })]
  assert.strictEqual(covered(cs, "0xa"), false)
})
t("O4 the pane's own window is ignored", () => {
  const self = win({ address: "0xa", floating: true, focusHistoryID: 4 })
  assert.strictEqual(covered([self], "0xa"), false)
  assert.strictEqual(covered([self, Object.assign({}, self, { class: "x", focusHistoryID: 0 })], "0xa"), false, "same address twice")
})
t("O4 windows on other workspaces are ignored", () => {
  const cs = [win({ address: "0xa" }), win({ address: "0xb", class: "mpv", workspace: { id: 2 }, floating: true, at: [10, 10], size: [300, 300], focusHistoryID: 0 })]
  assert.strictEqual(covered(cs, "0xa"), false)
})
t("O4 hidden and unmapped windows are ignored", () => {
  const f = { class: "mpv", floating: true, at: [10, 10], size: [300, 300], focusHistoryID: 0 }
  assert.strictEqual(covered([win({ address: "0xa" }), win(Object.assign({ address: "0xb", hidden: true }, f))], "0xa"), false, "hidden")
  assert.strictEqual(covered([win({ address: "0xa" }), win(Object.assign({ address: "0xb", mapped: false }, f))], "0xa"), false, "unmapped")
})
t("O4 a pinned window covers, whatever the focus order", () => {
  const cs = [win({ address: "0xa", floating: true, focusHistoryID: 0 }),
    win({ address: "0xb", class: "mpv", floating: true, pinned: true, at: [10, 10], size: [300, 300], focusHistoryID: 5 })]
  assert.strictEqual(covered(cs, "0xa"), true)
})
t("O4 a shown special workspace covers the regular one", () => {
  const m = Object.assign({}, mon, { specialWorkspace: { id: -98 } })
  const cs = [win({ address: "0xa" }), win({ address: "0xb", class: "mpv", workspace: { id: -98 }, at: [10, 10], size: [300, 300], focusHistoryID: 0 })]
  const p = M.panesFor(cs, m, pats())
  assert.strictEqual(p.find(q => q.address === "0xa").covered, true)
})
t("O4 two terminals: the floating one fades the tiled one only", () => {
  const cs = [win({ address: "0xa" }), win({ address: "0xb", floating: true, at: [200, 200], size: [300, 300], focusHistoryID: 0 })]
  assert.strictEqual(covered(cs, "0xa"), true)
  assert.strictEqual(covered(cs, "0xb"), false)
})
t("O4 unknown focus order between floaters: assume covered", () => {
  const cs = [win({ address: "0xa", floating: true, focusHistoryID: undefined }),
    win({ address: "0xb", class: "mpv", floating: true, at: [10, 10], size: [300, 300], focusHistoryID: 1 })]
  assert.strictEqual(covered(cs, "0xa"), true)
})
t("O4 an uncovered pane says covered: false", () => {
  assert.strictEqual(covered([win({ address: "0xa" })], "0xa"), false)
})

// ---- file:// paths ------------------------------------------------------------
t("paths: localPath decodes %20, %23, %25", () => {
  assert.strictEqual(M.localPath("file:///home/a%20b/c%23d/%25x/ledges.py"), "/home/a b/c#d/%x/ledges.py")
})
t("paths: localPath of a malformed or non-file URL is empty, not a throw", () => {
  assert.strictEqual(M.localPath("file:///home/a/%E0%A4%A/x.py"), "")
  assert.strictEqual(M.localPath("qrc:/qs-blackhole"), "")
})
t("paths: no overlay QML strips file:// by hand (use Model.localPath)", () => {
  const dir = path.join(__dirname, "..", "overlay")
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".qml")))
    assert(!/replace\(\/\^file:/.test(fs.readFileSync(path.join(dir, f), "utf8")), f + " strips file:// without decoding")
})

// ---- Hyprland request socket -------------------------------------------------
t("socket: built only from a checked runtime dir and signature", () => {
  assert.strictEqual(M.hyprSocket("/run/user/1000", "abc_123DEF"), "/run/user/1000/hypr/abc_123DEF/.socket.sock")
  assert.strictEqual(M.hyprSocket("/run/user/1000/", "abc"), "/run/user/1000/hypr/abc/.socket.sock")
  for (const [d, s] of [["", "abc"], [undefined, "abc"], ["run/user/1000", "abc"], ["/run/../tmp", "abc"], ["/run/user/1000\n", "abc"],
                        ["/run/user/1000", ""], ["/run/user/1000", undefined], ["/run/user/1000", "../x"], ["/run/user/1000", "a/b"],
                        ["/run/user/1000", "a b"], ["/run/user/1000", "a".repeat(129)], ["/run/user/1000", "abc\n"]])
    assert.strictEqual(M.hyprSocket(d, s), "", JSON.stringify([d, s]))
})

// ---- window-class patterns -----------------------------------------------------
t("patterns: wildcards still work", () => {
  const p = M.compilePatterns("foot, org.omarchy.*, *term*, a**b")
  for (const c of ["foot", "org.omarchy.btop", "xterm-256", "term", "ab", "axxb"]) assert(M.matches(p, c), c)
  for (const c of ["footx", "orgXomarchy.x", "tem", "abx", "ba"]) assert(!M.matches(p, c), c)
})
t("patterns: a class over 256 characters never matches (fail closed)", () => {
  assert(!M.matches(M.compilePatterns("a*"), "a" + "z".repeat(5000)))
  assert(!M.matches(M.compilePatterns("a*b"), "a" + "x".repeat(254) + "bc"), "no false match from truncation")
  assert(M.matches(M.compilePatterns("a*"), "a" + "z".repeat(255)), "256 characters still match")
})
t("patterns: '*a*a*a*a*b' on a 10k-char class: 1000 matches under 50 ms", () => {
  const code = "const fs=require('fs');const s=fs.readFileSync(" + JSON.stringify(modelFile) + ",'utf8').replace(/^\\.pragma library\\s*/,'');" +
    "const M=new Function(s+';return {compilePatterns,matches}')();const p=M.compilePatterns('*a*a*a*a*b');const c='a'.repeat(10000);" +
    "const t0=process.hrtime.bigint();let n=0;for(let i=0;i<1000;i++)if(M.matches(p,c))n++;" +
    "console.log(JSON.stringify({ms:Number(process.hrtime.bigint()-t0)/1e6,n}))"
  const r = cp.spawnSync(process.execPath, ["-e", code], { timeout: 10000, encoding: "utf8" })
  assert(!r.error && r.status === 0, "timed out or crashed after 10 s: " + (r.error ? r.error.code : r.stderr))
  const o = JSON.parse(r.stdout)
  assert.strictEqual(o.n, 0)
  assert(o.ms < 50, o.ms.toFixed(1) + " ms")
})

// ---- active-window events ----------------------------------------------------
t("events: activewindowv2 refreshes only when the address changes", () => {
  assert.strictEqual(M.refreshEvent("activewindowv2", "55d1c6b0a120", "55d1c6b0a120"), false, "title change, same window")
  assert.strictEqual(M.refreshEvent("activewindowv2", "55d1c6b0a120", "55d1c6b0b000"), true, "focus moved")
  assert.strictEqual(M.refreshEvent("activewindowv2", ",", "55d1c6b0a120"), true, "nothing focused now")
  assert.strictEqual(M.refreshEvent("activewindowv2", undefined, "abc"), true, "unknown data: refresh")
  assert.strictEqual(M.refreshEvent("activewindow", "foot,vim x.txt", ""), false, "v1 always comes with v2")
  assert.strictEqual(M.refreshEvent("windowtitlev2", "abc,title", ""), false)
  assert.strictEqual(M.refreshEvent("openwindow", "abc,1,foot,t", ""), true)
})
t("events: activeAfterEvent tracks the address from activewindowv2 only", () => {
  assert.strictEqual(M.activeAfterEvent("activewindowv2", "55D1C6B0A120", ""), "55d1c6b0a120")
  assert.strictEqual(M.activeAfterEvent("activewindowv2", ",", "abc"), "")
  assert.strictEqual(M.activeAfterEvent("activewindowv2", "<junk>", "abc"), "abc")
  assert.strictEqual(M.activeAfterEvent("openwindow", "def,1,foot,t", "abc"), "abc")
  // A whole title-change burst: one refresh at most.
  let last = "", n = 0
  for (const d of ["aa1", "aa1", "aa1", "aa1", "bb2", "bb2", "aa1"]) {
    if (M.refreshEvent("activewindowv2", d, last)) n++
    last = M.activeAfterEvent("activewindowv2", d, last)
  }
  assert.strictEqual(n, 3)
})

t("O4 fullscreen terminal: ordinary floaters behind it don't cover it, pinned ones do", () => {
  const fs = win({ address: "0xa", fullscreen: 2 })
  const fl = win({ address: "0xb", class: "mpv", floating: true, at: [100, 100], size: [400, 300], focusHistoryID: 0, allowedOverFullscreen: false })
  const cov = cs => M.panesFor(cs, mon, pats(), true).filter(q => q.address === "0xa")[0].covered
  assert.strictEqual(cov([fs, fl]), false, "floater behind fullscreen")
  assert.strictEqual(cov([fs, Object.assign({}, fl, { pinned: true, monitor: 0 })]), true, "pinned stays above")
  assert.strictEqual(cov([fs, Object.assign({}, fl, { allowedOverFullscreen: false })]), false, "known behind")
  assert.strictEqual(cov([fs, Object.assign({}, fl, { allowedOverFullscreen: true })]), true, "dialog over fullscreen covers")
})
t("O4 two floaters with equal focus order: counted as covering (fail closed)", () => {
  const a = win({ address: "0xa", floating: true, at: [100, 100], size: [400, 300], focusHistoryID: 1 })
  const b = win({ address: "0xb", class: "mpv", floating: true, at: [300, 200], size: [400, 300], focusHistoryID: 1 })
  assert.strictEqual(covered([a, b], "0xa"), true)
})

console.log(failed ? failed + " failed" : "all passed")
process.exit(failed ? 1 : 0)
