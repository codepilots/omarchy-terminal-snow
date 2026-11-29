// Run: node tests/village.test.js
const fs = require("fs"), path = require("path"), assert = require("assert")
const load = (f, names) => new Function(fs.readFileSync(path.join(__dirname, "..", "overlay", f), "utf8").replace(/^\.pragma library\s*/, "") + "; return {" + names + "}")()
const V = load("Village.js", "findSite, layout, geometry, cells, mergeCells, withoutSite, siteValid, newElf, stepElf, doorX, capSite, cabin, plaza, villageTree, carolSpots, startCarol, carolReady, endCarol, newWorld, director, stepWorld, snowmanBalls, friendList, elvish, ladderTarget, takeSnow, startChat, startGym, eaveTarget, forceAct, react, stepSnowballs, snowballAt, stepPrints, printPaths, startSledge, roofY")
const D = load("Drift.js", "rebuild, deposit, step")
const w = 200, h = 80, cw = 4, ch = 4
function L(rows) {
  const bases = [], nbL = [], nbR = []
  for (const [row, c0, c1] of rows) for (let c = c0; c <= c1; c++) { bases.push(row * w + c); nbL.push(c > c0 ? row * w + c - 1 : -1); nbR.push(c < c1 ? row * w + c + 1 : -1) }
  return { w, h, bases, nbL, nbR }
}
// Text lines packed at the top (rows 10..30 every 5), an open bottom (row 78),
// and a long line at row 32 with text right above it (no room).
const rows = []; for (let r = 10; r <= 30; r += 5) rows.push([r, 0, 150]); rows.push([78, 0, 199]); rows.push([33, 0, 199])
const ledges = L(rows)
const site = V.findSite(ledges, 14, 16)
assert(site && site.row === 78 && site.c1 - site.c0 > 150, "the open bottom: " + JSON.stringify(site))
const houses = V.layout(site, 5, 42)
assert.strictEqual(houses.length, 5)
assert.strictEqual(houses.filter(x => x.workshop).length, 1, "one workshop")
for (let i = 1; i < houses.length; i++) assert(houses[i].col - houses[i].w / 2 > houses[i - 1].col + houses[i - 1].w / 2, "no overlap")
for (const hs of houses) { assert(hs.col - hs.w / 2 >= site.c0 - 1 && hs.col + hs.w / 2 <= site.c1 + 1, "inside the site") }
assert.deepStrictEqual(V.layout(site, 5, 42), houses, "seeded")
// too short a site: fewer houses
assert(V.layout({ row: 78, c0: 0, c1: 40 }, 8, 1).length < 8)

// roof cells hold snow
const rc = houses.flatMap(hs => V.cells(hs, w, h, cw, ch))
assert(rc.length > 40)
const merged = V.mergeCells(ledges, rc, 3.6, 10.4)
const s = D.rebuild(null, merged)
const roof = V.cells(houses[0], w, h, cw, ch), mid = roof[Math.floor(roof.length / 2)]
for (let i = 0; i < 30; i++) D.deposit(s, mid.i % w, Math.floor(mid.i / w), 1, 0, 40)
for (let i = 0; i < 60; i++) D.step(s, { dt: 0.25, cellW: cw, cellH: ch, repose: 2.4, melt: 0, wind: 0, maxDepth: 40 })
assert(roof.reduce((t, c) => t + s.depth[c.i], 0) > 4, "snow stays on the roof")
assert(s.grip[mid.i] > 0, "roofs are not walkable (grip)")

// trees are kept off the village
const lt = V.withoutSite(ledges, site, 10)
assert(!lt.bases.some(b => Math.floor(b / w) === 78 && b % w >= site.c0 && b % w <= site.c1))
assert(V.siteValid(ledges, site) && !V.siteValid(L([[10, 0, 150]]), site))

// elves move between doors, stay on the site, go in and come out
let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647
const elves = [0, 1, 2].map(i => V.newElf(site, houses, cw, ch, rnd, i))
const ground = x => 79 * ch
let walked = false, inside = 0, presents = 0
for (let t = 0; t < 3000; t++) for (const e of elves) {
  V.stepElf(e, site, houses, 0.033, { cw, ch, random: rnd, speed: 9 }, ground)
  assert(e.x >= site.c0 * cw && e.x <= (site.c1 + 1) * cw)
  assert.strictEqual(e.y, 79 * ch)
  if (e.mode === "walk") walked = true
  if (e.mode === "inside") inside++
  if (e.present) presents++
}
assert(walked && inside > 0 && presents > 0, "walk, go inside, carry presents")
// trodden ground: snow on the site stays shallow, neighbours stay linked,
// and nothing is lost to the cap when snow flows in from outside
{
  const sub = { row: site.row, c0: site.c0 + 20, c1: site.c1 - 30 }
  assert(sub.c1 + 1 < w && sub.c0 > 0, "fixture has ground outside the site")
  const capped = V.capSite(ledges, sub, 2.8)
  assert.deepStrictEqual(capped.nbL, ledges.nbL, "links kept")
  const S = D.rebuild(null, capped)
  const inSite = sub.row * w + Math.floor((sub.c0 + sub.c1) / 2)
  for (let i = 0; i < 50; i++) D.deposit(S, inSite % w, site.row, 1, 0, 40)
  assert(S.depth[inSite] <= 2.8 + 1e-6, "capped: " + S.depth[inSite])
  const out = sub.row * w + sub.c1 + 1
  assert(S.isBase[out])
  {
    for (let i = 0; i < 20; i++) D.deposit(S, out % w, site.row, 1, 0, 40)
    const before = S.bases.reduce((t, b) => t + S.depth[b], 0)
    for (let i = 0; i < 80; i++) D.step(S, { dt: 0.25, cellW: cw, cellH: ch, repose: 2.4, melt: 0, wind: 0, maxDepth: 40 })
    const after = S.bases.reduce((t, b) => t + S.depth[b], 0)
    assert(Math.abs(after - before) < 1e-3, "conserved: " + before + " -> " + after)
    for (let c = sub.c0; c <= sub.c1; c++) assert(S.depth[sub.row * w + c] <= 2.8 + 1e-6, "site stays shallow")
    assert(S.depth[sub.row * w + sub.c1] > 0, "snow did flow in")
  }
  assert.strictEqual(V.capSite(ledges, null, 2), ledges)
}
// log cabins: every house gets logs, ends at both corners, a gable inside
// the roof, and paths that parse as numbers (no NaN); firewood never covers
// the door or a window
for (const hs of houses.concat(V.layout(site, 8, 7))) {
  const c = V.cabin(hs, cw, ch), g = V.geometry(hs, cw, ch)
  for (const [k, p] of Object.entries(c)) if (typeof p === "string") assert(!/NaN|undefined/.test(p), k + ": " + p.slice(0, 60))
  const nLogs = (c.logs.match(/M/g) || []).length
  assert(nLogs >= 3, "logs: " + nLogs)
  assert.strictEqual((c.ends.match(/M/g) || []).length, 2 * nLogs, "two ends per log")
  const nums = s => (s.match(/-?\d+(\.\d+)?/g) || []).map(Number)
  const gy = nums(c.gable).filter((_, i) => i % 2 === 1)
  assert(Math.min(...gy) > g.roof.apexY, "gable below the roof apex")
  if (hs.workshop) assert(c.wreath && c.pile === "M0 0")
  else assert(c.wreath === null)
}
// windows (glass + frame + sill) sit inside the wall and clear of the door,
// across many random houses
{
  let total = 0, asked = 0
  for (let seed = 1; seed <= 300; seed++) for (const hs of V.layout({ row: 78, c0: 0, c1: 199 }, 8, seed)) {
    for (const [cw2, ch2] of [[4, 4], [3, 6], [6, 3]]) {
      const g = V.geometry(hs, cw2, ch2), out = cw2 * 0.5
      const L0 = g.wall.x, R0 = g.wall.x + g.wall.w
      asked += hs.windows; total += g.windows.length
      assert(g.windows.length <= hs.windows)
      for (const wn of g.windows) {
        assert(wn.x - out >= L0 - 1e-6 && wn.x + wn.w + out <= R0 + 1e-6, "window inside wall: " + JSON.stringify({ wn, L0, R0, hs }))
        assert(wn.x + wn.w + out <= g.door.x - 1e-6 || wn.x - out >= g.door.x + g.door.w + 1e-6, "window clear of door")
        assert(wn.y >= g.wall.y && wn.y + wn.h <= g.door.y + g.door.h, "window within wall height")
      }
      for (let i = 1; i < g.windows.length; i++) {
        const a = g.windows.slice().sort((p, q) => p.x - q.x)
        assert(a[i].x - out >= a[i - 1].x + a[i - 1].w + out - 1e-6, "windows don't overlap")
      }
    }
  }
  assert(total > asked * 0.6, "most windows still fit: " + total + "/" + asked)
}
// the plaza and carols
{
  const T = load("Trees.js", "geometry, cells")
  for (let seed = 1; seed <= 60; seed++) {
    const hs = V.layout(site, 5, seed)
    const pz = V.plaza(site, hs)
    assert(pz, "a plaza every time (seed " + seed + ")")
    const tree = V.villageTree(pz)
    const tg = T.geometry(tree, cw, ch)
    // the tree fits between its neighbours, clear of every house's eaves
    for (const h2 of hs) {
      const g = V.geometry(h2, cw, ch)
      assert(tg.cx + tg.halfWidth <= g.roof.leftX + 1e-6 || tg.cx - tg.halfWidth >= g.roof.rightX - 1e-6,
        "tree clear of house at col " + h2.col + " (seed " + seed + ")")
    }
  }
  const hs = V.layout(site, 5, 42), pz = V.plaza(site, hs)
  // spots: inside the site, distinct, and off the trunk
  const spots = V.carolSpots(pz, site, 8, cw)
  assert.strictEqual(new Set(spots.map(Math.round)).size, 8, "distinct spots")
  for (const x of spots) { assert(x >= site.c0 * cw && x <= (site.c1 + 1) * cw); assert(Math.abs(x - (pz.col + 0.5) * cw) >= cw * 2.5, "off the trunk") }
  // everyone gathers, faces the tree, then disperses
  let sd2 = 9; const rnd2 = () => (sd2 = (sd2 * 16807) % 2147483647) / 2147483647
  const el = [0, 1, 2, 3, 4].map(i => V.newElf(site, hs, cw, ch, rnd2, i))
  for (let t = 0; t < 200; t++) for (const e of el) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd2, speed: 9 }, () => 79 * ch)
  V.startCarol(el, pz, site, cw)
  let ready = -1
  for (let t = 0; t < 2000 && ready < 0; t++) {
    for (const e of el) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd2, speed: 9 }, () => 79 * ch)
    if (V.carolReady(el)) ready = t
  }
  assert(ready >= 0, "the choir assembles")
  for (let t = 0; t < 400; t++) for (const e of el) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd2, speed: 9 }, () => 79 * ch)
  for (const e of el) {
    assert.strictEqual(e.mode, "sing")
    assert.strictEqual(e.alpha, 1, "visible while singing")
    assert.strictEqual(e.dir, (pz.col + 0.5) * cw >= e.x ? 1 : -1, "faces the tree")
    assert(Math.abs(e.x - e.carol.x) < 1e-6, "stays on its spot")
  }
  V.endCarol(el, rnd2)
  for (let t = 0; t < 300; t++) for (const e of el) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd2, speed: 9 }, () => 79 * ch)
  assert(el.every(e => !e.carol && e.mode !== "sing"), "back to normal")
}
// ---- elf life ----
{
  const mk = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647 }
  // A site on row 60 of a 200x80 drift with a ledge above at row 40.
  const W = 200, Hh = 80, row = 60
  const bases = [], nbL = [], nbR = []
  const add = (r, c0, c1) => { for (let c = c0; c <= c1; c++) { bases.push(r * W + c); nbL.push(c > c0 ? r * W + c - 1 : -1); nbR.push(c < c1 ? r * W + c + 1 : -1) } }
  add(row, 20, 160); add(40, 60, 90)
  const n = W * Hh
  const S = { w: W, h: Hh, bases, isBase: new Uint8Array(n), depth: new Float32Array(n), grip: new Float32Array(n), ice: new Uint8Array(n),
              nbL: new Int32Array(n).fill(-1), nbR: new Int32Array(n).fill(-1), active: [], activeFlag: new Uint8Array(n) }
  bases.forEach((b, q) => { S.isBase[b] = 1; S.nbL[b] = nbL[q]; S.nbR[b] = nbR[q] })
  const site = { row, c0: 20, c1: 160 }
  for (let c = 20; c <= 160; c++) { S.depth[row * W + c] = 2.5; S.active.push(row * W + c); S.activeFlag[row * W + c] = 1 }
  const total = () => { let t = 0; for (let c = 0; c < W; c++) t += S.depth[row * W + c]; return t }
  const hs = V.layout(site, 4, 7), pz = V.plaza(site, hs)
  const cw = 4, ch = 4, gy = x => (row + 1) * ch - S.depth[row * W + Math.max(0, Math.min(W - 1, Math.floor(x / cw)))]
  const cfgAll = { elfChat: true, elfGym: true, snowmen: true, snowAngels: true, sweeping: true, feedReindeer: true, ladders: true, skating: true }

  // friends: the setting, or reindeer names when it's empty
  assert.deepStrictEqual(V.friendList(" Sam, Alex ,, "), ["Sam", "Alex"])
  assert(V.friendList("").includes("Rudolph"))
  assert(/^[A-ZËÍÁ].+[.!?]$/.test(V.elvish(mk(3), 3, false)))

  // chat: two elves meet, face each other, take turns, mention a friend
  {
    const rnd = mk(11), world = V.newWorld()
    const A = V.newElf(site, hs, cw, ch, rnd, 0), Bf = V.newElf(site, hs, cw, ch, rnd, 1)
    for (const e of [A, Bf]) { e.mode = "idle"; e.alpha = 1; e.cool = 0; e.t = 99 }
    A.x = 300; Bf.x = 305
    V.startChat(A, Bf, { random: rnd, friends: ["Sam"], cw })
    const said = new Set(); let both = false
    for (let k = 0; k < 400; k++) {
      for (const e of [A, Bf]) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy)
      if (A.act && Bf.act && A.act.t > 2) { assert(A.dir === 1 && Bf.dir === -1 && A.x < Bf.x, "face each other"); if (A.bubble && Bf.bubble) both = true }
      if (A.bubble) said.add(A.bubble); if (Bf.bubble) said.add(Bf.bubble)
    }
    assert(!both, "they take turns")
    assert([...said].some(t => t.includes("Sam")), "talk about a friend")
    assert([...said].some(t => /Sam: (nice|naughty)/.test(t)), "decide naughty or nice")
    assert(!A.act && !Bf.act && A.cool > 0, "chat ends, with a cooldown")
  }

  // gymnastics: the top elf goes up onto the others' shoulders and flips off
  {
    const rnd = mk(5), world = V.newWorld()
    const trio = [0, 1, 2].map(i => { const e = V.newElf(site, hs, cw, ch, rnd, i); e.mode = "idle"; e.alpha = 1; e.x = 400 + i * 3; return e })
    V.startGym(trio, { cw })
    let maxLift = 0, spun = 0
    for (let k = 0; k < 330; k++) { for (const e of trio) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy)
      maxLift = Math.max(maxLift, trio[2].lift); spun = Math.min(spun, trio[2].spin) }
    assert(maxLift >= cw * 0.62 * 3.4, "on their shoulders")
    assert(spun <= -300, "a flip")
    assert(trio.every(e => !e.act && e.lift === 0 && e.spin === 0), "everyone back on their feet")
  }

  // snowman: built from the snow round it, mass conserved
  {
    const rnd = mk(9), world = V.newWorld(), e = V.newElf(site, hs, cw, ch, rnd, 0)
    e.mode = "idle"; e.alpha = 1; e.cool = 0; e.t = 99
    // stand somewhere free
    let col = 21; while (!(() => { for (const h of hs) { const g = V.geometry(h, cw, ch); if (Math.abs(col - (g.door.x + g.door.w / 2) / cw) < 3) return false } return Math.abs(col - pz.col) >= 5 && col > 24 })()) col++
    e.x = col * cw
    const before = total()
    const ctx = { S, site, houses: hs, plaza: pz, deer: [], cfg: { snowmen: true }, cw, ch, random: () => 0, friends: ["x"], groundY: gy }
    V.director([e], world, 0.033, ctx)
    assert(e.act && e.act.kind === "snowman" && world.snowmen.length === 1, "starts a snowman")
    for (let k = 0; k < 600 && e.act; k++) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy)
    const m = world.snowmen[0]
    assert(m.mass > 0, "snowman grew")
    assert(Math.abs(before - total() - m.mass) < 1e-3, "snow conserved (" + (before - total()) + " vs " + m.mass + ")")
    const b = V.snowmanBalls(m, 2.5)
    assert(b.bottom > 0)
    V.stepWorld(world, 9 * 60, 8 * 60); V.stepWorld(world, 61, 8 * 60)
    assert.strictEqual(world.snowmen.length, 0, "snowmen melt in the end")
  }

  // sweeping: the doorstep gets cleared and the snow goes beside it
  {
    const rnd = mk(13), world = V.newWorld(), e = V.newElf(site, hs, cw, ch, rnd, 0)
    e.mode = "idle"; e.alpha = 1; e.home = 0
    for (let c = 20; c <= 160; c++) S.depth[row * W + c] = 2.5
    const before = total(), dxc = Math.floor(V.doorX(hs[0], cw, ch) / cw)
    e.x = dxc * cw + 20
    e.act = { kind: "sweep", t: 0, dur: 6, door: V.doorX(hs[0], cw, ch), walking: true }; e.mode = "act"
    for (let k = 0; k < 400 && e.act; k++) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy)
    const step = [dxc - 1, dxc, dxc + 1].reduce((a, c) => a + S.depth[row * W + c], 0)
    assert(step < 2.5, "doorstep swept (" + step.toFixed(2) + " left of 7.5)")
    assert(Math.abs(total() - before) < 1e-3, "swept snow isn't lost")
    assert(S.depth[row * W + dxc + 4] > 2.5 || S.depth[row * W + dxc - 4] > 2.5, "piled beside the door")
  }

  // feeding: a reindeer close by on the village ground stops to be fed
  {
    const rnd = mk(17), world = V.newWorld(), e = V.newElf(site, hs, cw, ch, rnd, 0)
    e.mode = "walk"; e.alpha = 1; e.cool = 0; e.x = 300; e.target = 320
    const deer = { i: row * W + 79, x: 316, mode: "walk", dir: -1 }
    const ctx = { S, site, houses: hs, plaza: pz, deer: [deer], cfg: { feedReindeer: true }, cw, ch, random: () => 0, friends: ["x"], groundY: gy }
    V.director([e], world, 0.033, ctx)
    assert(e.act && e.act.kind === "feed" && deer.mode === "fed", "elf feeds the reindeer")
    assert(e.dir === 1 && deer.dir === -1, "facing each other")
  }

  // ladder: finds the ledge above, climbs up to it and back, ladder put away
  {
    const t = V.ladderTarget(S, site, 75)
    assert(t && t.row === 40, "ledge above found")
    assert.strictEqual(V.ladderTarget(S, site, 30), null, "none where there's no ledge above")
    const rnd = mk(19), world = V.newWorld(), e = V.newElf(site, hs, cw, ch, rnd, 0)
    e.mode = "idle"; e.alpha = 1; e.cool = 0; e.t = 99; e.x = 75 * cw
    const ctx = { S, site, houses: hs, plaza: pz, deer: [], cfg: { ladders: true }, cw, ch, random: () => 0.0575 * 0.033 / 0.033 * 0.033, friends: ["x"], groundY: gy }
    // force the ladder branch
    ctx.random = (() => { let k = 0; return () => (k++ === 0 ? 0.055 * 0.033 : 0.5) })()
    V.director([e], world, 0.033, ctx)
    assert(e.act && e.act.kind === "ladder" && world.ladders.length === 1, "fetches a ladder")
    let top = 0
    for (let k = 0; k < 2000 && e.act; k++) { V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy); top = Math.max(top, e.lift) }
    assert(Math.abs(top - ((row + 1) * ch - 2.5 - 41 * ch)) < ch, "climbs to the ledge (" + top + ")")
    assert(!e.act && world.ladders.length === 0 && e.lift === 0, "climbs down and puts it away")
    // no ledge above: up a cabin's wall to its eaves instead, knocking the roof snow off
    const ev = V.eaveTarget(hs, 30, cw, ch), g = V.geometry(hs[ev.house], cw, ch)
    assert(ev && ev.top === g.wall.y && ev.x > g.wall.x && ev.x < g.wall.x + g.wall.w, "against the wall, up to the eaves")
    const e2 = V.newElf(site, hs, cw, ch, rnd, 1); e2.mode = "idle"; e2.alpha = 1; e2.x = 30 * cw
    const S2 = { ...S, isBase: new Uint8Array(S.isBase.length) }; S2.isBase[row * W + 30] = 1
    const msg = V.forceAct([e2], world, "ladder", { S: S2, site, houses: hs, plaza: pz, cw, ch, random: rnd, friends: ["x"], groundY: gy })
    assert.strictEqual(msg, "ok (cabin eaves)")
    let knocked = false
    for (let k = 0; k < 3000 && e2.act; k++) { V.stepElf(e2, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S: S2, site, houses: hs }, gy); if (world.events.some(x => x.type === "roof")) knocked = true }
    assert(knocked && !e2.act && world.ladders.length === 0, "clears the roof edge and comes down")
  }

  // skating: skates on at the edge of the ice, glide across, off at the end
  {
    const rnd = mk(23), world = V.newWorld(), e = V.newElf(site, hs, cw, ch, rnd, 0)
    for (let c = 100; c <= 110; c++) S.ice[row * W + c] = 1
    e.mode = "walk"; e.alpha = 1; e.x = 90 * cw; e.target = 120 * cw; e.dir = 1; e.cool = 99
    const isIce = x => S.ice[row * W + Math.floor(x / cw)] === 1
    let onIce = false, kneels = 0, last = ""
    for (let k = 0; k < 900 && e.x < 119 * cw; k++) {
      V.stepElf(e, site, hs, 0.033, { cw, ch, random: () => 0.9, speed: 9, world, S, site, houses: hs, isIce, skating: true }, gy)
      if (isIce(e.x)) { onIce = true; assert(e.skates, "skates on while on the ice") }
      if (e.mode === "skates" && last !== "skates") kneels++
      last = e.mode
    }
    assert(onIce && kneels === 2 && !e.skates, "on and off again (" + kneels + ")")
  }
}
// reacting to the terminal
{
  const mk = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647 }
  const hs = V.layout(site, 4, 3), rnd = mk(4)
  const el = [0, 1, 2].map(i => { const e = V.newElf(site, hs, cw, ch, rnd, i); e.mode = "idle"; e.alpha = 1; return e })
  el[2].mode = "inside"; el[2].alpha = 0
  assert.strictEqual(V.react(el, true, rnd), 2, "only elves who are out react")
  let lifted = 0, said = new Set()
  for (let k = 0; k < 120; k++) { for (const e of el) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world: V.newWorld(), S: null, site, houses: hs }, () => 79 * ch); lifted = Math.max(lifted, el[0].lift); if (el[0].bubble) said.add(el[0].bubble) }
  assert(lifted > ch * 0.5 && said.has("Hurra!"), "they cheer and jump")
  assert(!el[0].act && el[0].lift === 0, "then carry on")
  V.react(el, false, rnd); const dirs = new Set()
  for (let k = 0; k < 60; k++) { V.stepElf(el[0], site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world: V.newWorld(), S: null, site, houses: hs }, () => 79 * ch); dirs.add(el[0].dir) }
  assert(dirs.size === 2 && el[0].pose === "bow", "shake heads at a failure")
}
// snowball fights and footprints
{
  const mk = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647 }
  const W = 200, Hh = 80, row = 60, n = W * Hh
  const S = { w: W, h: Hh, bases: [], isBase: new Uint8Array(n), depth: new Float32Array(n), grip: new Float32Array(n), ice: new Uint8Array(n), nbL: new Int32Array(n).fill(-1), nbR: new Int32Array(n).fill(-1), active: [], activeFlag: new Uint8Array(n) }
  for (let c = 20; c <= 160; c++) { const i = row * W + c; S.isBase[i] = 1; S.bases.push(i); S.depth[i] = 3; S.active.push(i); S.activeFlag[i] = 1 }
  const site = { row, c0: 20, c1: 160 }, hs = V.layout(site, 4, 7), pz = V.plaza(site, hs)
  const total = () => S.bases.reduce((a, i) => a + S.depth[i], 0)
  const cw = 4, ch = 4, gy = x => (row + 1) * ch - S.depth[row * W + Math.floor(x / cw)]
  const rnd = mk(8), world = V.newWorld()
  const A = V.newElf(site, hs, cw, ch, rnd, 0), Bf = V.newElf(site, hs, cw, ch, rnd, 1)
  for (const e of [A, Bf]) { e.mode = "idle"; e.alpha = 1; e.cool = 0; e.t = 99 }
  A.x = 60 * cw; Bf.x = 70 * cw
  const before = total()
  V.director([A, Bf], world, 0.033, { S, site, houses: hs, plaza: pz, deer: [], cfg: { snowballs: true }, cw, ch, random: () => 0, friends: ["x"], groundY: gy })
  assert(A.act && A.act.kind === "snowball" && Bf.act && Bf.act.kind === "snowball", "a snowball fight starts")
  let thrown = 0, puffs = 0
  for (let k = 0; k < 1500 && (A.act || Bf.act); k++) {
    const nb = world.snowballs.length
    for (const e of [A, Bf]) V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S, site, houses: hs }, gy)
    if (world.snowballs.length > nb) thrown++
    for (const b of world.snowballs) { const at = V.snowballAt(b); assert(at.y <= Math.max(b.y0, b.y1) + 1e-6, "arcs up") }
    V.stepSnowballs(world, 0.033, S, site, cw)
    puffs += world.events.filter(e => e.type === "puff").length; world.events = []
  }
  assert(thrown >= 3, "several snowballs thrown (" + thrown + ")")
  assert(puffs >= thrown, "each bursts")
  assert(!A.act && !Bf.act, "the fight ends")
  assert(Math.abs(total() - before) < 1e-3, "snow conserved")
  const w2 = V.newWorld(), walker = { x: 100, y: 200, mode: "walk", id: 1, kind: "elf" }
  for (let k = 0; k < 40; k++) { walker.x += 1; V.stepPrints(w2, 0.1, [walker], () => 2, 1.5) }
  assert(w2.prints.length >= 10 && w2.prints.length <= 15, "prints every few px (" + w2.prints.length + ")")
  V.stepPrints(w2, 0.1, [{ x: 500, y: 200, mode: "walk", id: 2, kind: "elf" }], () => 0.5, 1.5)
  assert(w2.prints.length <= 15, "none on shallow snow")
  assert(/^M/.test(V.printPaths(w2, 2.5)[0]))
  V.stepPrints(w2, 95, [], () => 0, 1.5)
  assert.strictEqual(w2.prints.length, 0, "they fill in")
}
// sledging off a cabin roof
{
  const mk = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647 }
  const hs = V.layout(site, 4, 5), rnd = mk(6), world = V.newWorld()
  const gy = () => 79 * ch
  for (const side of [-1, 1]) {
    const e = V.newElf(site, hs, cw, ch, rnd, 0); e.mode = "idle"; e.alpha = 1
    V.startSledge(e, world, hs, 1, side, cw, ch, gy)
    const g = V.geometry(hs[1], cw, ch)
    const stages = []; let maxH = 0, landedX = 0, puffs = 0
    for (let k = 0; k < 4000 && e.act; k++) {
      V.stepElf(e, site, hs, 0.033, { cw, ch, random: rnd, speed: 9, world, S: null, site, houses: hs }, gy)
      if (e.act && stages[stages.length - 1] !== e.act.stage) stages.push(e.act.stage)
      if (e.act && e.act.stage === "slide") assert(Math.abs(e.y - V.roofY(g, e.x)) < 1e-6, "rides the roof")
      if (e.act && e.act.stage === "landed" && !landedX) landedX = e.x
      maxH = Math.max(maxH, gy() - e.y)
      puffs += world.events.filter(x => x.type === "puff").length; world.events = []
    }
    assert.deepStrictEqual(stages, ["carry", "lean", "up", "roof", "sit", "slide", "fly", "landed", "fetch", "away"], "the whole run (" + stages + ")")
    assert(maxH >= gy() - g.roof.apexY - 1, "reaches the ridge")
    assert(side < 0 ? landedX < g.roof.leftX : landedX > g.roof.rightX, "flies off the eaves and lands beyond")
    assert(puffs >= 2 && world.ladders.length === 0 && !e.sledgeOn && e.spin === 0, "lands in a puff, tidies up")
  }
}
console.log("ok")
