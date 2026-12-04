// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Wildlife and visitors for one window: foxes, owls, penguins, seals and
// Santa (logic in Wildlife.js). The pane calls sync() when its ledges,
// trees or village change.

import QtQuick
import "Fauna.js" as Fauna
import "Village.js" as Village
import "Trees.js" as Trees
import "Wildlife.js" as Wild

Item {
  id: wild
  required property var pane
  anchors.fill: parent
  z: 2

  readonly property var cfg: wild.pane.cfg
  property var foxes: []
  property var penguins: []
  property var owls: []
  property var seals: []
  property var santa: null
  property var explorers: []
  // Santa's sleigh: { x, y0, dir, phase, sparkle } while it's crossing.
  property var sleigh: null
  property var holeList: []
  property var perchList: []
  property int tick: 0
  property int nextId: 1
  readonly property bool live: wild.pane.settling && wild.pane.drift !== null && wild.pane.running
  readonly property string key: [cfg.foxes, cfg.foxCount, cfg.owls, cfg.owlCount, cfg.penguins, cfg.penguinCount, cfg.seals, cfg.santa, cfg.explorers, wild.pane.villageOn].join("/")
  onKeyChanged: wild.sync()

  function sync() {
    var S = wild.pane.drift
    if (!S) { wild.foxes = []; wild.penguins = []; wild.seals = []; wild.santa = null; return }
    var cw = wild.pane.cellW, ch = wild.pane.cellH
    function herd(list, on, n, kind) {
      var keep = on ? list.filter(function(a) { return !a.gone && Fauna.walkable(S, a.i) || (a.mode === "jump" || a.mode === "fall" || a.mode === "swim" || a.mode === "dive" || a.mode === "pounce") && !a.gone }).slice(0, n) : []
      for (var t = 0; t < 40 && keep.length < (on ? n : 0); t++) {
        var i = Fauna.spawnCell(S, Math.random)
        if (i < 0) break
        keep.push(Wild.newWalker(Fauna, S, i, cw, ch, Math.random, kind, wild.nextId++))
      }
      return keep
    }
    wild.foxes = herd(wild.foxes, cfg.foxes, cfg.foxCount, "fox")
    wild.penguins = herd(wild.penguins, cfg.penguins, cfg.penguinCount, "penguin")
    // Perches for owls: tree tops and the cabins.
    var tg = wild.pane.allTrees().map(function(t) { return Trees.geometry(t, cw, ch) })
    var hg = wild.pane.villageOn ? wild.pane.houses.map(function(h) { return Village.geometry(h, cw, ch) }) : []
    wild.perchList = Wild.perches(tg, hg)
    var ow = cfg.owls ? wild.owls.slice(0, cfg.owlCount) : []
    while (cfg.owls && ow.length < cfg.owlCount) ow.push(Wild.newOwl(Math.random, wild.perchList, wild.pane.width, wild.nextId++))
    wild.owls = ow
    wild.syncHoles()
    // Explorers belong to a village: none without one.
    if (!wild.home()) wild.explorers = []
    else {
      wild.explorers = wild.explorers.filter(function(a) { return !a.gone }).slice(0, cfg.explorers)
    }
    if (wild.santa && !Fauna.walkable(S, wild.santa.i) && wild.santa.mode !== "jump" && wild.santa.mode !== "fall") wild.santa = null
  }
  // The village, as explorers see it: its ground row, ends and doors (px).
  function home() {
    if (!wild.pane.villageOn || !wild.pane.villageSite || !wild.pane.houses.length) return null
    var site = wild.pane.villageSite
    return { row: site.row, c0: site.c0, c1: site.c1,
             doors: wild.pane.houses.map(function(h) { return Village.doorX(h, wild.pane.cellW, wild.pane.cellH) }) }
  }
  // Explorers leave one at a time, a little apart, and new ones set off a
  // while after one gets home.
  Timer {
    interval: 8000 + Math.random() * 20000
    repeat: true
    running: wild.live && wild.cfg.explorers > wild.explorers.length && wild.home() !== null && !wild.pane.snow.bedtime
    onTriggered: {
      var S = wild.pane.drift, h = wild.home()
      if (!S || !h) return
      wild.explorers = wild.explorers.concat([Wild.newExplorer(Fauna, S, h, wild.pane.cellW, wild.pane.cellH, Math.random, wild.nextId++, wild.explorers)])
      interval = 15000 + Math.random() * 45000
    }
  }
  function launchSleigh() {
    var dir = Math.random() < 0.5 ? 1 : -1
    wild.sleigh = { dir: dir, x: dir > 0 ? -wild.u * 30 : wild.pane.width + wild.u * 30, y0: wild.pane.height * (0.12 + Math.random() * 0.1), phase: 0, sparkle: 0, ho: false }
  }
  // On Christmas Eve and Christmas Day, the sleigh crosses every few minutes.
  Timer {
    interval: 4 * 60000 + Math.random() * 4 * 60000
    repeat: true
    running: wild.live && wild.cfg.christmas && (wild.pane.snow.advent === 24 || wild.pane.snow.advent === 25) && wild.sleigh === null
    onTriggered: { interval = 4 * 60000 + Math.random() * 6 * 60000; wild.launchSleigh() }
  }
  Timer {
    interval: 33
    repeat: true
    running: wild.live && wild.sleigh !== null
    onTriggered: {
      var S = wild.sleigh, dt = interval / 1000
      S.x += S.dir * wild.pane.width / 9 * dt
      S.phase += dt * 9
      S.sparkle -= dt
      if (S.sparkle <= 0) { S.sparkle = 0.18; wild.pane.sparkle(S.x - S.dir * wild.u * 3, S.y0 + Math.sin(S.x / 90) * wild.u * 4 - wild.u) }
      if (!S.ho && Math.abs(S.x - wild.pane.width / 2) < wild.pane.width * 0.05) { S.ho = true; wild.pane.snow.animalSound("santa", 0.8) }
      if ((S.dir > 0 && S.x > wild.pane.width + wild.u * 30) || (S.dir < 0 && S.x < -wild.u * 30)) wild.sleigh = null
      else wild.sleighTick++
    }
  }
  property int sleighTick: 0
  Sleigh {
    night: wild.pane.snow.night
    readonly property int t: wild.sleighTick
    visible: wild.sleigh !== null
    z: 3
    u: wild.u * 1.1
    x: (t, wild.sleigh ? wild.sleigh.x : 0)
    y: (t, wild.sleigh ? wild.sleigh.y0 + Math.sin(wild.sleigh.x / 90) * wild.u * 4 : 0)
    facing: (t, wild.sleigh ? wild.sleigh.dir : 1)
    phase: (t, wild.sleigh ? wild.sleigh.phase : 0)
  }
  function syncHoles() {
    var S = wild.pane.drift
    wild.holeList = S && cfg.seals ? Wild.holes(S, wild.pane.cellW, wild.pane.cellH, 3) : []
    var next = []
    for (var k = 0; k < wild.holeList.length; k++) {
      var h = wild.holeList[k], old = null
      for (var q = 0; q < wild.seals.length; q++) if (wild.seals[q].pool === h.pool) old = wild.seals[q]
      next.push(old || { pool: h.pool, x: h.x, y: h.y, mode: "under", t: 2 + Math.random() * 12, phase: 0, rise: 0, dir: 1 })
    }
    wild.seals = next
  }
  Connections {
    target: wild.pane
    function onIceTickChanged() { wild.syncHoles() }
  }

  // Santa drops in every santaMinutes (give or take a third).
  function visit(kind) {
    var S = wild.pane.drift
    if (!S) return "no ledges"
    if (kind === "santa") {
      var i = Wild.santaSpot(Fauna, S, wild.pane.villageOn ? wild.pane.villageSite : null, Math.random)
      if (i < 0) return "nowhere to stand"
      var s = Wild.newWalker(Fauna, S, i, wild.pane.cellW, wild.pane.cellH, Math.random, "santa", wild.nextId++)
      s.cool = 1; wild.santa = s
      wild.pane.sparkle(s.x, s.y - wild.pane.cellW * 3)
      wild.pane.snow.animalSound("sparkle", 0.6)
      return "ok"
    }
    // Capped until the next sync() trims back to the settings (Wild.visitAllowed).
    var herd = kind === "fox" ? wild.foxes : kind === "penguin" ? wild.penguins : kind === "owl" ? wild.owls : kind === "explorer" ? wild.explorers : null
    var full = herd ? Wild.visitAllowed(kind, herd.length, wild.cfg) : ""
    if (full !== "") return full
    if (kind === "fox" || kind === "penguin") {
      var j = Fauna.spawnCell(S, Math.random)
      if (j < 0) return "nowhere to stand"
      var a = Wild.newWalker(Fauna, S, j, wild.pane.cellW, wild.pane.cellH, Math.random, kind, wild.nextId++)
      if (kind === "fox") wild.foxes = wild.foxes.concat([a]); else wild.penguins = wild.penguins.concat([a])
      return "ok"
    }
    if (kind === "sleigh") { wild.launchSleigh(); return "ok" }
    if (kind === "explorer") {
      var hh = wild.home()
      if (!hh) return "needs a village"
      wild.explorers = wild.explorers.concat([Wild.newExplorer(Fauna, S, hh, wild.pane.cellW, wild.pane.cellH, Math.random, wild.nextId++, wild.explorers)])
      return "ok"
    }
    if (kind === "owl") { wild.owls = wild.owls.concat([Wild.newOwl(Math.random, wild.perchList, wild.pane.width, wild.nextId++)]); return "ok" }
    if (kind === "seal") {
      if (!wild.seals.length) return "no ice holes (seals need ice pools)"
      wild.seals[0].mode = "rise"; wild.seals[0].t = 0.6; return "ok"
    }
    return "kinds: santa fox owl penguin seal explorer sleigh"
  }
  Timer {
    interval: wild.cfg.santaMinutes * 60000
    repeat: true
    running: wild.cfg.santa && wild.live && !wild.santa
    onTriggered: { interval = wild.cfg.santaMinutes * 60000 * (0.67 + Math.random() * 0.66); wild.visit("santa") }
  }
  Connections {
    target: wild.pane.snow
    function onVisitRequest(kind) { if (wild.pane.snow.visitReply === "ok") return; var r = wild.visit(kind); if (r === "ok" || wild.pane.snow.visitReply === "no window") wild.pane.snow.visitReply = r }
  }

  readonly property bool anyone: wild.foxes.length + wild.penguins.length + wild.owls.length + wild.seals.length + wild.explorers.length > 0 || wild.santa !== null
  Timer {
    interval: Math.round(1000 / wild.cfg.animationRate)
    repeat: true
    running: wild.live && wild.anyone
    onTriggered: {
      var S = wild.pane.drift, dt = interval / 1000, ev = []
      var p = { cw: wild.pane.cellW, ch: wild.pane.cellH, random: Math.random, speed: wild.pane.cellW * 3.2, width: wild.pane.width, height: wild.pane.height,
                jumpUp: Math.round(wild.cfg.reindeerJump * wild.pane.lineCells + 1), holes: wild.holeList, life: 50, night: wild.pane.snow.night }
      var lost = false
      for (var a = 0; a < wild.foxes.length; a++) { Wild.stepFox(Fauna, S, wild.foxes[a], dt, p, ev); if (wild.foxes[a].gone) lost = true }
      for (var b = 0; b < wild.penguins.length; b++) { Wild.stepPenguin(Fauna, S, wild.penguins[b], dt, p, ev); if (wild.penguins[b].gone) lost = true }
      for (var c = 0; c < wild.owls.length; c++) Wild.stepOwl(wild.owls[c], dt, p, ev, wild.perchList)
      for (var d = 0; d < wild.seals.length; d++) Wild.stepSeal(wild.seals[d], dt, p, ev)
      if (wild.explorers.length) {
        var hm = wild.home(), seen = []
        var near = [wild.pane.faunaOn ? wild.pane.deer : [], wild.foxes, wild.penguins]
        for (var n1 = 0; n1 < near.length; n1++) for (var n2 = 0; n2 < near[n1].length; n2++) {
          var an = near[n1][n2]
          if (an.fedFor > 0) an.fedFor -= dt
          seen.push({ x: an.x, y: an.y || 0, kind: an.kind === "fox" || an.kind === "penguin" ? an.kind : "deer", ref: an })
        }
        if (wild.santa) seen.push({ x: wild.santa.x, y: wild.santa.y, kind: "santa" })
        // Elves jump about one line of text, whatever the reindeer can do.
        var px = Object.assign({}, p, { others: seen, ladders: wild.cfg.ladders, skating: wild.cfg.skating, feed: wild.cfg.feedReindeer, jumpUp: Math.round(wild.pane.lineCells + 1) })
        var gone = false
        for (var xk = 0; xk < wild.explorers.length; xk++) {
          if (!hm) { wild.explorers[xk].gone = true; gone = true; continue }
          Wild.stepExplorer(Fauna, S, wild.explorers[xk], dt, px, ev, hm)
          if (wild.explorers[xk].gone) gone = true
        }
        if (gone) wild.explorers = wild.explorers.filter(function(a) { return !a.gone })
      }
      if (wild.santa) {
        var others = []
        var lists = [wild.pane.elves, wild.pane.faunaOn ? wild.pane.deer : [], wild.foxes, wild.penguins, wild.explorers]
        for (var L = 0; L < lists.length; L++) for (var k = 0; k < lists[L].length; k++) {
          var o = lists[L][k]
          if (o.alpha > 0.5 && o.mode !== "inside" && o.mode !== "swim") others.push({ x: o.x, y: o.y || 0, kind: o.kind || "elf" })
        }
        for (var oo = 0; oo < wild.owls.length; oo++) if (wild.owls[oo].mode !== "fly") others.push({ x: wild.owls[oo].x, y: wild.owls[oo].y, kind: "owl" })
        Wild.stepSanta(Fauna, S, wild.santa, dt, p, ev, others)
        if (wild.santa.gone) wild.santa = null
      }
      for (var e = 0; e < ev.length; e++) {
        var E = ev[e]
        if (E.type === "land") wild.pane.sprayAt(E.kind === "penguin" ? 4 : 3, E.x, E.y - 2)
        else if (E.type === "pounce") { wild.pane.sprayAt(8, E.x, E.y - 2); wild.pane.driftDirty = true }
        else if (E.type === "splash") wild.pane.sprayAt(5, E.x, E.y - 2)
        else if (E.type === "call") wild.pane.snow.animalSound(E.kind, 0.6)
        else if (E.type === "feed") wild.pane.snow.animalSound(E.who === "deer" || E.who === "reindeer" ? "reindeer" : E.who, 0.6)
        else if (E.type === "whee") wild.pane.snow.animalSound("penguin", 0.8)
        else if (E.type === "ho") wild.pane.snow.animalSound("santa", 0.9)
        else if (E.type === "sparkle") { wild.pane.sparkle(E.x, E.y - wild.pane.cellW * 3); wild.pane.snow.animalSound("sparkle", 0.6) }
      }
      if (lost) wild.sync()
      wild.tick++
    }
  }

  readonly property real u: wild.pane.cellW * 0.62

  Repeater {
    model: wild.live ? wild.seals.length : 0
    delegate: Seal {
      night: wild.pane.snow.night
      required property int index
      readonly property int t: wild.tick
      readonly property var a: wild.seals[index] || null
      z: -0.5
      u: wild.u * 1.05
      x: (t, a ? a.x : 0); y: (t, a ? a.y - wild.pane.cellH * 0.2 : 0)
      rise: (t, a ? a.rise : 0); mode: (t, a ? a.mode : "under"); facing: (t, a ? a.dir : 1)
    }
  }
  Repeater {
    model: wild.live ? wild.foxes.length : 0
    delegate: Fox {
      night: wild.pane.snow.night
      required property int index
      readonly property int t: wild.tick
      readonly property var a: wild.foxes[index] || null
      u: wild.u * 1.1
      x: (t, a ? a.x : 0); y: (t, a ? a.y + (a.mode === "dive" ? wild.pane.cellH * 0.8 : 0) : 0)
      facing: (t, a ? a.dir : 1); phase: (t, a ? a.phase : 0); mode: (t, a ? a.mode : "idle"); opacity: (t, a ? a.alpha : 0)
    }
  }
  Repeater {
    model: wild.live ? wild.penguins.length : 0
    delegate: Penguin {
      night: wild.pane.snow.night
      required property int index
      readonly property int t: wild.tick
      readonly property var a: wild.penguins[index] || null
      u: wild.u * 0.95
      x: (t, a ? a.x : 0); y: (t, a ? a.y : 0)
      facing: (t, a ? a.dir : 1); phase: (t, a ? a.phase : 0); mode: (t, a ? a.mode : "idle"); opacity: (t, a ? a.alpha : 0)
      hatOn: wild.cfg.penguinHats; hat: a ? a.hat : 0
    }
  }
  Repeater {
    model: wild.live ? wild.owls.length : 0
    delegate: Owl {
      night: wild.pane.snow.night
      required property int index
      readonly property int t: wild.tick
      readonly property var a: wild.owls[index] || null
      z: 1
      u: wild.u * 0.95
      x: (t, a ? a.x : 0); y: (t, a ? a.y : 0)
      facing: (t, a ? a.dir : 1); phase: (t, a ? a.phase : 0); mode: (t, a ? a.mode : "perch"); opacity: (t, a ? a.alpha : 0)
    }
  }
  Repeater {
    model: wild.live ? wild.explorers.length : 0
    delegate: Elf {
      night: wild.pane.snow.night
      required property int index
      readonly property int t: wild.tick
      readonly property var a: wild.explorers[index] || null
      u: wild.u
      x: (t, a ? a.x : 0); y: (t, a ? a.y : 0)
      facing: (t, a ? a.dir : 1); phase: (t, a ? a.phase : 0); opacity: (t, a ? a.alpha : 0)
      mode: (t, a ? (a.mode === "walk" ? "walk" : "idle") : "idle")
      pose: (t, a ? a.pose || "" : "")
      skates: (t, a ? !!a.skates : false)
      food: (t, a ? a.food || "carrot" : "carrot")
      z: 0.2
      hat: a ? a.hat : "#c0392b"
    }
  }
  // Explorers' ladders.
  Repeater {
    model: wild.live ? wild.explorers.length : 0
    delegate: Item {
      required property int index
      readonly property int t: wild.tick
      readonly property var lad: (t, wild.explorers[index] && wild.explorers[index].lad ? wild.explorers[index].lad : null)
      readonly property real rungs: lad ? Math.max(2, Math.floor((lad.bottom - lad.top) / (wild.pane.cellH * 1.2))) : 0
      visible: lad !== null
      z: 0.1
      x: (t, lad ? lad.x - wild.pane.cellW * 0.9 : 0)
      y: (t, lad ? lad.top - wild.pane.cellH * 0.4 : 0)
      width: wild.pane.cellW * 1.8
      height: lad ? lad.bottom - lad.top + wild.pane.cellH * 0.4 : 0
      opacity: (t, lad ? lad.shown : 0)
      Rectangle { width: Math.max(1, wild.pane.cellW * 0.28); height: parent.height; color: "#8e5b2e" }
      Rectangle { x: parent.width - width; width: Math.max(1, wild.pane.cellW * 0.28); height: parent.height; color: "#8e5b2e" }
      Repeater {
        model: parent.rungs
        delegate: Rectangle {
          required property int index
          y: parent.height * (index + 0.5) / parent.rungs
          width: parent.width; height: Math.max(1, wild.pane.cellW * 0.22); color: "#a0693a"
        }
      }
    }
  }
  Santa {
    night: wild.pane.snow.night
    readonly property int t: wild.tick
    readonly property var a: wild.santa
    visible: wild.live && a !== null
    z: 1
    u: wild.u * 1.05
    x: (t, a ? a.x : 0); y: (t, a ? a.y : 0)
    facing: (t, a ? a.dir : 1); phase: (t, a ? a.phase : 0); mode: (t, a ? a.mode : "idle"); opacity: (t, a ? a.alpha : 0)
    bubble: (t, a ? a.bubble || "" : "")
  }
}
