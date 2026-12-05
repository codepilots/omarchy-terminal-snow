// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Snow for one terminal window. Runs in the separate snow process (see
// shell.qml), never inside omarchy-shell.
//
// Settling: every few seconds ledges.py captures just this window
// (grim -T, so the snow is not in the picture) and returns the cells where
// snow can rest. Flakes that reach one build up into drifts (Drift.js) that
// slump, lean with the wind and slowly melt.

import QtQuick
import QtQuick.Particles
import QtQuick.Shapes
import QtQuick.Effects
import Quickshell
import Quickshell.Io
import "Model.js" as Model
import "Drift.js" as Drift
import "Trees.js" as Trees
import "Fauna.js" as Fauna
import "Village.js" as Village
import "Lights.js" as Lights
import "DriftDraw.mjs" as DriftDraw

Item {
  id: pane

  required property var snow       // the ShellRoot: config, preset, wind
  required property string address
  required property string stableId
  required property real px
  required property real py
  required property real pw
  required property real ph
  property bool running: true
  // Another window is stacked above this one (Model.panesFor, O4): fade the
  // whole pane out, so snow shaped by this window's text never shows over
  // the window covering it, then pause it once it's invisible.
  required property bool covered
  // Hidden the instant it's covered (visible, not a fade: binding order
  // would let the fade run first), and asleep with it.
  readonly property bool asleep: pane.covered
  readonly property bool live: pane.running && !pane.asleep
  property real monitorScale: 1
  property real monitorX: 0
  property real monitorY: 0

  x: px; y: py; width: pw; height: ph
  clip: true

  readonly property var cfg: snow.config
  readonly property var preset: snow.preset
  readonly property real speed: preset.speed
  readonly property int life: Math.min(60000, Math.round((pane.height + 40) / (pane.speed * 0.6) * 1000))
  readonly property bool settling: cfg.settle !== "off" && pane.stableId !== ""
  readonly property int cell: 4 // logical px per landing cell

  property var ledges: null       // { w, h, bases, nbL, nbR }
  property string lastScan: ""

  // ---- falling snow --------------------------------------------------------

  // ---- while you type ----------------------------------------------------------
  // The focused window's text changed in the last few seconds: stop new snow
  // falling there ("pause"), and fade what's there so the text is readable
  // ("fade", the default).
  property real changedAt: 0
  property var scanPrev: null
  property var scanOlder: null
  readonly property bool focused: pane.snow.activeAddress !== "" && pane.snow.activeAddress === pane.address
  property bool recentlyChanged: false
  onChangedAtChanged: pane.recentlyChanged = true
  Timer { id: busyOff; interval: 5000; onTriggered: pane.recentlyChanged = false }
  readonly property bool busy: pane.cfg.whileTyping !== "normal" && pane.focused && pane.recentlyChanged
  opacity: pane.covered ? 0 : pane.busy && pane.cfg.whileTyping === "fade" ? 0.3 : 1
  visible: !pane.covered
  // Uncovering fades in quickly; the typing fade stays gentle.
  Behavior on opacity { NumberAnimation { duration: pane.opacity < 0.3 ? 300 : 600; easing.type: Easing.InOutQuad } }

  ParticleSystem { id: system; anchors.fill: parent; running: pane.running; paused: pane.asleep }

  ImageParticle {
    system: system
    source: Qt.resolvedUrl("flake.png")
    color: Model.mixHex("#ffffff", "#c3d2ee", pane.snow.night * 0.7)
    alpha: 0.85
    alphaVariation: 0.35
    entryEffect: ImageParticle.Fade
  }

  Emitter {
    system: system
    enabled: !pane.busy
    x: -pane.width * 0.4
    y: -20
    width: pane.width * 1.8
    height: 1
    // Scales with the window's width, capped (Model.emitBudget) so a huge
    // window can't spawn unbounded particles.
    readonly property var budget: Model.emitBudget(pane.width, pane.preset.rate, pane.life)
    emitRate: budget.rate
    maximumEmitted: budget.max
    lifeSpan: pane.life
    startTime: pane.life // start with a full sky
    size: pane.preset.size * pane.cfg.flakeScale
    sizeVariation: pane.preset.size * pane.cfg.flakeScale * 0.5
    velocity: AngleDirection {
      angle: Model.windAngle(pane.snow.windStrength, pane.snow.windSign)
      angleVariation: 8
      magnitude: pane.speed * (1 + pane.snow.windStrength / 200)
      magnitudeVariation: pane.speed * 0.3
    }
  }

  // Lazy side-to-side drift.
  Wander {
    system: system
    anchors.fill: parent
    xVariance: 20 + pane.cfg.gusts * 0.4
    pace: 40
    affectedParameter: Wander.Velocity
  }

  // Gusts: a sideways push that rises and falls; friction keeps it bounded.
  Gravity {
    system: system
    anchors.fill: parent
    angle: pane.snow.gust >= 0 ? 0 : 180
    magnitude: Math.abs(pane.snow.gust)
    enabled: Math.abs(pane.snow.gust) > 0.5
  }
  Friction {
    system: system
    anchors.fill: parent
    factor: 0.6
    threshold: pane.speed * 1.6
  }

  // ---- settling: drifts ----------------------------------------------------
  // Landed snow is a depth per ledge cell (Drift.js), drawn as filled
  // mounds. A flake that reaches a ledge, or the top of a drift, is removed
  // from the sky and its snow added to the drift.

  property var drift: null
  // Drifts take on a cold blue at night.
  readonly property color driftColour: Model.mixHex("#eef4ff", "#93a6c8", pane.snow.night * 0.65)
  readonly property real cellW: pane.ledges ? pane.width / pane.ledges.w : pane.cell
  readonly property real cellH: pane.ledges ? pane.height / pane.ledges.h : pane.cell
  // Wind as -1..1 for the drift physics, gusts included.
  readonly property real windNow: Math.max(-1, Math.min(1,
    pane.snow.windSign * pane.snow.windStrength / 100 + pane.snow.gust / 150))

  Affector {
    system: system
    enabled: pane.settling && pane.drift !== null
    anchors.fill: parent
    // Runs every second frame (on the distance flakes fell over both), with
    // the ledge test inlined: this loop touches every flake, so it was the
    // main thread's biggest cost.
    property bool skip: false
    property real dtAcc: 0
    onAffectParticles: function(particles, dt) {
      var S = pane.drift
      if (!S) return
      dtAcc += dt
      skip = !skip
      if (skip) return
      var span = dtAcc
      dtAcc = 0
      var cw = pane.cellW, ch = pane.cellH, W = S.w, H = S.h, base = S.isBase, n = W * H
      var amount = 0.16 * pane.preset.size * pane.preset.size * pane.cfg.flakeScale * pane.cfg.flakeScale / cw
      var landed = false
      for (var i = 0; i < particles.length; i++) {
        var p = particles[i]
        var vy = p.vy
        if (vy <= 0) continue
        var cx = Math.floor(p.x / cw)
        if (cx < 0 || cx >= W) continue
        var py = p.y, yPrev = py - vy * span
        var hit = -1
        // Every cell crossed since the last check, so fast flakes can't skip a ledge.
        var y1 = Math.min(Math.floor(py / ch), H - 1)
        for (var cy = Math.max(0, Math.floor(yPrev / ch)); cy <= y1; cy++) {
          var j = cy * W + cx
          if (base[j] === 1 || (j + W < n && base[j + W] === 1)) { hit = cy; break }
        }
        if (hit < 0 && S.tall && S.tall[cx]) {
          var tall = Drift.hitsDrift(S, cx, yPrev, py, ch)
          if (tall >= 0) hit = Math.floor(tall / W)
        }
        if (hit < 0) continue
        // Clumps (big particles) carry more snow, and land with a thud. They
        // can't land back on the ledge they broke away from.
        var big = p.startSize > pane.flakeSize * 1.8
        if (big && Math.abs(hit - Math.floor(p.initialY / ch)) <= 2) continue
        var mass = big ? amount * (p.startSize / pane.flakeSize) * (p.startSize / pane.flakeSize) : amount
        if (Drift.deposit(S, cx, hit, mass, pane.windNow, pane.cfg.driftHeight)) {
          landed = true
          if (big) pane.snow.thud(Math.min(1, p.vy / 500 + 0.3))
        }
        p.lifeSpan = 0 // it is part of the drift now
        p.update = true
      }
      if (landed) pane.driftDirty = true
    }
  }

  property bool driftDirty: false
  property bool sliding: false
  readonly property real flakeSize: pane.preset.size * pane.cfg.flakeScale
  readonly property real clumpSize: pane.flakeSize * 2.6

  // Clumps: snow whose ledge disappeared drops under gravity.
  ImageParticle {
    system: system
    groups: ["clump"]
    source: Qt.resolvedUrl("flake.png")
    color: "#f4f8ff"
    alpha: 0.95
  }
  Emitter {
    id: clumps
    system: system
    group: "clump"
    enabled: false
    lifeSpan: 6000
    maximumEmitted: 400
    size: pane.clumpSize
    sizeVariation: pane.flakeSize * 0.5
    velocity: AngleDirection { angle: 90; angleVariation: 25; magnitude: 25; magnitudeVariation: 20 }
  }
  Gravity {
    system: system
    groups: ["clump"]
    anchors.fill: parent
    angle: 90
    magnitude: 520
  }

  // Snow pouring off the end of a ledge: clumps nudged outward, then
  // gravity takes them. One emitter per direction.
  Emitter {
    id: pourLeft
    system: system
    group: "clump"
    enabled: false
    lifeSpan: 6000
    maximumEmitted: 500
    size: pane.clumpSize
    sizeVariation: pane.flakeSize * 0.7
    velocity: AngleDirection { angle: 180; angleVariation: 20; magnitude: 45; magnitudeVariation: 30 }
  }
  Emitter {
    id: pourRight
    system: system
    group: "clump"
    enabled: false
    lifeSpan: 6000
    maximumEmitted: 500
    size: pane.clumpSize
    sizeVariation: pane.flakeSize * 0.7
    velocity: AngleDirection { angle: 0; angleVariation: 20; magnitude: 45; magnitudeVariation: 30 }
  }

  property var pourDebt: ({})
  function pour(spills) {
    if (!spills.length) return
    var cw = pane.cellW, ch = pane.cellH
    var per = 0.16 * pane.preset.size * pane.preset.size * pane.cfg.flakeScale * pane.cfg.flakeScale / cw
    var clumpMass = per * (pane.clumpSize / pane.flakeSize) * (pane.clumpSize / pane.flakeSize)
    var debt = pane.pourDebt
    for (var i = 0; i < spills.length; i++) {
      var o = spills[i], key = o.row * 100000 + o.col * 2 + (o.dir > 0 ? 1 : 0)
      var owed = (debt[key] || 0) + o.amount / clumpMass
      var n = Math.min(12, Math.floor(owed))
      debt[key] = owed - n
      if (n <= 0) continue
      var x = o.dir > 0 ? (o.col + 1) * cw : o.col * cw
      ;(o.dir > 0 ? pourRight : pourLeft).burst(n, x, (o.row + 1) * ch - ch * 0.5)
    }
    pane.pourDebt = debt
  }

  // Turn orphaned drift cells into clumps carrying the same amount of snow.
  function dropOrphans(orphans) {
    if (!orphans || orphans.length === 0) return
    var cw = pane.cellW, ch = pane.cellH
    var per = 0.16 * pane.preset.size * pane.preset.size * pane.cfg.flakeScale * pane.cfg.flakeScale / cw
    var clumpMass = per * (pane.clumpSize / pane.flakeSize) * (pane.clumpSize / pane.flakeSize)
    var debt = 0, budget = 300
    for (var i = 0; i < orphans.length && budget > 0; i++) {
      var o = orphans[i]
      debt += o.depth / clumpMass
      var n = Math.min(budget, Math.floor(debt))
      if (n <= 0) continue
      debt -= n
      budget -= n
      clumps.burst(n, (o.col + 0.5) * cw, (o.row + 1) * ch - o.depth * 0.5)
    }
  }
  Timer {
    // Slump, wind transport and melt, 4 times a second; 15 while an
    // avalanche is sliding so it moves smoothly.
    interval: pane.sliding ? 66 : 250
    repeat: true
    running: pane.settling && pane.live && pane.drift !== null
    onTriggered: {
      var changed = Drift.step(pane.drift, {
        dt: interval / 1000, cellW: pane.cellW, cellH: pane.cellH,
        repose: pane.cellW * 0.6, wind: pane.windNow,
        melt: 0.15 / pane.cfg.settleSeconds, maxDepth: pane.cfg.driftHeight,
        icicles: pane.cfg.icicles, icicleLength: pane.cfg.icicleLength, icicleRate: pane.cfg.icicleLength / 150
      })
      var iceChanged = Drift.tickIce(pane.drift, { dt: interval / 1000, iceSeconds: pane.cfg.ice ? pane.cfg.iceMinutes * 60 : 0, iceMax: 4 })
      if (iceChanged) { changed = true; pane.iceTick++ }
      iceLayer.afterStep(iceChanged)
      if (pane.cfg.avalanches) {
        var slides = Drift.avalanches(pane.drift, pane.cfg.driftHeight, pane.windNow)
        for (var a = 0; a < slides.length; a++) pane.snow.rumble(Math.min(1, slides[a].mass / (pane.cfg.driftHeight * 12)))
      }
      pane.pour(Drift.takeSpill(pane.drift))
      pane.sliding = !!(pane.drift.slides && pane.drift.slides.length)
      if (changed || pane.driftDirty) { pane.driftDirty = false; pane.rebuildDriftPath() }
    }
  }

  // Drifts are vector shapes, built off the main thread: a WorkerScript
  // (drawWorker.mjs) turns a compact snapshot of the snowy cells into SVG,
  // one path pair per band of rows, and sends back only the bands whose
  // (quantised) snow changed. Shapes then re-triangulates just those bands
  // on its own threads, and the render thread draws them.
  property bool drawWanted: false
  property bool drawBusy: false
  property bool drawReset: true
  property real drawSent: 0
  function rebuildDriftPath() { pane.drawWanted = true }

  WorkerScript {
    id: drawer
    source: "drawWorker.mjs"
    onMessage: function(m) {
      pane.drawBusy = false
      if (m.pane !== pane.address) return
      for (var k = 0; k < m.bands.length; k++) {
        var b = m.bands[k]
        while (bandModel.count <= b.b) bandModel.append({ fill: "", crest: "" })
        bandModel.setProperty(b.b, "fill", b.fill)
        bandModel.setProperty(b.b, "crest", b.crest)
      }
    }
  }
  Timer {
    // At most ~16 redraws a second, one in flight at a time.
    interval: 60
    repeat: true
    running: pane.drawWanted && drawer.ready
    onTriggered: {
      var now = Date.now()
      if (pane.drawBusy && now - pane.drawSent < 2000) return
      pane.drawWanted = false
      pane.drawBusy = true
      pane.drawSent = now
      var S = pane.settling ? pane.drift : null
      drawer.sendMessage({ pane: pane.address, snap: S ? DriftDraw.snapshot(S, 0.05) : null,
                           cw: pane.cellW, ch: pane.cellH, reset: pane.drawReset })
      pane.drawReset = false
    }
  }

  IceLayer { id: iceLayer; pane: pane; z: 0.5 }
  Wildlife { id: wildlife; pane: pane }
  function sprayAt(n, x, y) { spray.burst(n, x, y) }
  // A little twinkle where a visitor appears or leaves.
  function sparkle(x, y) { pane.twinkling = true; twinkleOff.restart(); twinkles.burst(14, x, y) }
  // Only runs for a moment after a sparkle (an idle particle system still
  // ticks every frame).
  property bool twinkling: false
  Timer { id: twinkleOff; interval: 1500; onTriggered: pane.twinkling = false }
  ParticleSystem { id: twinkleSystem; anchors.fill: parent; running: pane.running && pane.twinkling; paused: pane.asleep }
  ImageParticle { system: twinkleSystem; source: Qt.resolvedUrl("flake.png"); color: "#ffe9a8"; colorVariation: 0.2; entryEffect: ImageParticle.Scale }
  Emitter {
    id: twinkles
    system: twinkleSystem
    enabled: false
    lifeSpan: 900
    size: pane.cellW * 1.4
    endSize: 0
    velocity: AngleDirection { angleVariation: 180; magnitude: 30; magnitudeVariation: 20 }
  }

  ListModel { id: bandModel }
  Repeater {
    model: bandModel
    delegate: Shape {
      required property string fill
      required property string crest
      anchors.fill: parent
      visible: pane.settling && fill !== ""
      asynchronous: true
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        fillColor: pane.driftColour
        strokeColor: "transparent"
        strokeWidth: 0
        fillRule: ShapePath.WindingFill
        PathSvg { path: fill }
      }
      ShapePath {
        fillColor: "transparent"
        strokeColor: "#b9cbe6"
        strokeWidth: 1
        PathSvg { path: crest }
      }
    }
  }


  // ---- snow blower ----------------------------------------------------------
  // Cursor in this pane's coordinates; the blower works while it's inside.
  readonly property real blowX: pane.snow.cursorX - pane.monitorX - pane.x
  readonly property real blowY: pane.snow.cursorY - pane.monitorY - pane.y
  readonly property real blowR: pane.cfg.blowerRadius
  readonly property bool blowing: pane.cfg.blower && pane.live
    && blowX >= -blowR && blowY >= -blowR && blowX <= pane.width + blowR && blowY <= pane.height + blowR

  // Falling flakes are pushed out of the blower's circle.
  Attractor {
    system: system
    enabled: pane.blowing
    x: pane.blowX - pane.blowR
    y: pane.blowY - pane.blowR
    width: pane.blowR * 2
    height: pane.blowR * 2
    shape: EllipseShape { fill: true }
    pointX: pane.blowR
    pointY: pane.blowR
    strength: -pane.cfg.blowerStrength * 25
    affectedParameter: Attractor.Acceleration
    proportionalToDistance: Attractor.Constant
  }

  // Snow lifted off drifts is thrown up and outward, then falls again.
  Emitter {
    id: spray
    system: system
    enabled: false
    lifeSpan: pane.life
    maximumEmitted: 400
    size: pane.preset.size * pane.cfg.flakeScale * 0.8
    sizeVariation: pane.preset.size * pane.cfg.flakeScale * 0.4
    velocity: AngleDirection {
      angle: 270
      angleVariation: 55
      magnitude: 90 + pane.cfg.blowerStrength * 2.2
      magnitudeVariation: 60
    }
  }

  property real sprayDebt: 0
  property real lastBlowX: 0
  property real lastBlowY: 0
  property int blowIdle: 0
  Timer {
    interval: 33
    repeat: true
    running: pane.blowing && pane.settling && pane.drift !== null
    onTriggered: {
      // Pointer resting where there's nothing left to blow: look again only
      // every ~0.5 s (new snow is slow to land inside the blower's circle).
      var still = pane.blowX === pane.lastBlowX && pane.blowY === pane.lastBlowY
      pane.lastBlowX = pane.blowX; pane.lastBlowY = pane.blowY
      if (still && pane.blowIdle > 0) { pane.blowIdle--; return }
      var thrown = Drift.blow(pane.drift, pane.blowX, pane.blowY, pane.blowR,
                              8 + pane.cfg.blowerStrength * 1.2, interval / 1000, pane.cellW, pane.cellH)
      if (pane.cfg.icicles) {
        var broken = Drift.knockIcicles(pane.drift, pane.blowX, pane.blowY, pane.blowR, pane.cellW, pane.cellH)
        for (var b = 0; b < broken.length; b++) clumps.burst(1 + Math.floor(broken[b].len / pane.cellH), broken[b].x, broken[b].y)
        if (broken.length) iceLayer.refreshIcicles()
      }
      pane.blowIdle = thrown.length === 0 ? 15 : 0
      if (thrown.length === 0) return
      // About one spray flake per flake's worth of snow removed.
      var per = 0.16 * pane.preset.size * pane.preset.size * pane.cfg.flakeScale * pane.cfg.flakeScale / pane.cellW
      for (var i = 0; i < thrown.length; i++) {
        pane.sprayDebt += thrown[i].amount / per
        if (pane.sprayDebt >= 1) {
          var n = Math.min(6, Math.floor(pane.sprayDebt))
          pane.sprayDebt -= n
          spray.burst(n, thrown[i].x, thrown[i].y)
        }
      }
      pane.rebuildDriftPath()
    }
  }

  onSettlingChanged: if (!settling) { pane.lastScan = ""; pane.ledges = null; pane.drift = null; pane.rebuildDriftPath() }
  readonly property int steadySetting: pane.cfg.steadySeconds
  onSteadySettingChanged: pane.applyLedges()
  onLedgesChanged: pane.applyLedges()

  // ---- trees -----------------------------------------------------------------
  property var trees: []
  readonly property string treeKey: pane.cfg.trees + "/" + pane.cfg.treeCount + "/" + pane.cfg.treeSize + "/" + pane.cfg.treeStyle
  onTreeKeyChanged: pane.applyLedges()

  // Text must have stayed put for `steadySeconds` before it holds snow
  // (Drift.steadyLedges); `ledgeSeen` remembers when each ledge cell showed.
  property var ledgeSeen: ({})
  property real lineCells: 4
  property int iceTick: 0
  Timer {
    id: steadyTimer
    repeat: false
    onTriggered: pane.applyLedges()
  }
  function applyLedges() {
    var L = pane.ledges
    if (!L) { pane.ledgeSeen = {}; pane.trees = []; pane.syncTreeModel(); pane.drift = null; iceLayer.reset(); pane.rebuildDriftPath(); return }
    var steady = Drift.steadyLedges(L, pane.ledgeSeen, Date.now(), pane.cfg.steadySeconds)
    L = steady.L
    if (steady.waiting) { steadyTimer.interval = Math.max(200, steady.next - Date.now() + 50); steadyTimer.restart() }
    var cw = pane.width / L.w, ch = pane.height / L.h
    // The village claims the longest open ledge first; trees grow around it.
    var site = null
    if (pane.cfg.village) site = Village.siteValid(L, pane.villageSite) && !pane.villageDirty ? pane.villageSite : Village.findSite(L, 14, 16)
    if (site !== pane.villageSite || pane.villageDirty) {
      pane.villageDirty = false
      pane.villageSite = site
      pane.houses = site ? Village.layout(site, pane.cfg.villageHouses, 1 + Math.floor(Math.random() * 1e6)) : []
      // Build then assign: push() on a var property doesn't notify bindings.
      var crowd = []
      for (var e = 0; e < (site && pane.houses.length ? pane.cfg.elves : 0); e++)
        crowd.push(Village.newElf(site, pane.houses, cw, ch, Math.random, e))
      pane.elves = crowd
      pane.world = Village.newWorld()
      pane.plaza = Village.plaza(site, pane.houses)
      pane.villageTree = Village.villageTree(pane.plaza, 1 + Math.floor(Math.random() * 1e6))
      if (pane.carolling) pane.snow.finishCarol()
      pane.syncTreeModel()
    }
    var Lt = Village.withoutSite(L, site, 10)
    var next = pane.cfg.trees ? Trees.plant(Lt, pane.trees, pane.cfg.treeCount, pane.cfg.treeSize, cw, ch, Math.random, pane.cfg.treeStyle) : []
    if (next !== pane.trees) { pane.trees = next; pane.syncTreeModel() }
    // Branches hold snow on a slope of ~1.3 cells and up to ~2 cells deep;
    // roofs hold a bit more.
    var merged = Trees.merge(L, pane.allTrees(), cw, ch, ch * 1.3, ch * 2.2)
    var roofCells = []
    for (var hk = 0; hk < pane.houses.length; hk++) roofCells = roofCells.concat(Village.cells(pane.houses[hk], L.w, L.h, cw, ch))
    // The elves keep the village ground trodden down, so doors stay clear.
    merged = Village.capSite(merged, site, ch * 0.7)
    merged = Village.mergeCells(merged, roofCells, ch * 0.9, ch * 2.6)
    pane.drift = Drift.rebuild(pane.drift, merged)
    // Ink depth under each raw ledge cell, for hanging icicles underneath.
    var under = pane.drift.under && pane.drift.under.length === L.w * L.h ? pane.drift.under : new Uint8Array(L.w * L.h)
    under.fill(0)
    if (L.under) for (var u = 0; u < L.bases.length; u++) under[L.bases[u]] = L.under[u]
    pane.drift.under = under
    pane.lineCells = Fauna.lineCells(pane.drift, pane.ledges ? pane.ledges.line : 0)
    iceLayer.afterStep(true)
    pane.dropOrphans(pane.drift.orphans)
    pane.syncFauna()
    wildlife.sync()
    pane.rebuildDriftPath()
  }

  // ---- elf village -------------------------------------------------------------
  property var villageSite: null
  property bool villageDirty: false
  property var houses: []
  property var elves: []
  property int elfTick: 0
  readonly property bool villageOn: pane.cfg.village && pane.settling && pane.villageSite !== null
  readonly property string villageKey: pane.cfg.village + "/" + pane.cfg.villageHouses + "/" + pane.cfg.elves
  onVillageKeyChanged: { pane.villageDirty = true; pane.applyLedges() }

  function villageGround(x) {
    var S = pane.drift, site = pane.villageSite
    var col = Math.max(0, Math.min(S.w - 1, Math.floor(x / pane.cellW))), i = site.row * S.w + col
    return S.isBase[i] ? Fauna.surfaceY(S, i, pane.cellH) : (site.row + 1) * pane.cellH
  }

  Timer {
    interval: Math.round(1000 / pane.cfg.animationRate)
    repeat: true
    running: pane.villageOn && pane.live && pane.elves.length > 0 && pane.drift !== null
    onTriggered: {
      var S = pane.drift, site = pane.villageSite, dt = interval / 1000
      var params = { cw: pane.cellW, ch: pane.cellH, random: Math.random, speed: pane.cellW * 2.2, bedtime: pane.snow.bedtime, advent: pane.snow.advent,
                     world: pane.world, S: S, site: site, houses: pane.houses,
                     skating: pane.cfg.skating, isIce: function(x) { var c = Math.floor(x / pane.cellW); return c >= 0 && c < S.w && S.ice[site.row * S.w + c] === 1 } }
      if (!pane.carolling && !pane.snow.bedtime)
        Village.director(pane.elves, pane.world, dt, { S: S, site: site, houses: pane.houses, plaza: pane.plaza,
          deer: pane.faunaOn ? pane.deer : [], cfg: pane.cfg, cw: pane.cellW, ch: pane.cellH, random: Math.random,
          friends: pane.friends, groundY: pane.villageGround })
      for (var k = 0; k < pane.elves.length; k++)
        Village.stepElf(pane.elves[k], site, pane.houses, dt, params, pane.villageGround)
      Village.stepWorld(pane.world, dt, 8 * 60)
      Village.stepSnowballs(pane.world, dt, S, site, pane.cellW)
      var ev = pane.world.events
      for (var q = 0; q < ev.length; q++) {
        if (ev[q].type === "puff") spray.burst(2, ev[q].x, ev[q].y)
        else if (ev[q].type === "feed") pane.snow.animalSound("reindeer", 0.7)
        else if (ev[q].type === "roof") pane.clearRoof(ev[q].house, ev[q].side)
      }
      pane.world.events = []
      if (ev.length) pane.driftDirty = true
      pane.worldCounts = [pane.world.snowmen.length, pane.world.angels.length, pane.world.ladders.length, pane.world.snowballs.length]
      // The music starts once the choir is (nearly) assembled, or after 12 s.
      if (pane.carolling && !pane.carolSinging && (Village.carolReady(pane.elves) || Date.now() - pane.carolStart > 12000)) {
        pane.carolSinging = true
        pane.snow.playCarol()
      }
      pane.elfTick++
    }
  }

  // The cabins don't change between frames, so they're rendered once into a
  // texture (layer) and drawn as one image; only the flickering windows are
  // live items on top.
  Item {
    anchors.fill: parent
    z: -1
    visible: pane.villageOn
    layer.enabled: pane.villageOn && pane.houses.length > 0
    layer.effect: MultiEffect { brightness: -0.38 * pane.snow.night; saturation: -0.3 * pane.snow.night }
    Repeater {
      model: pane.villageOn ? pane.houses : []
      delegate: House {
        required property var modelData
        hs: modelData
        cw: pane.cellW
        ch: pane.cellH
        part: "art"
        running: false
      }
    }
  }
  Repeater {
    model: pane.villageOn ? pane.houses : []
    delegate: House {
      required property var modelData
      hs: modelData
      cw: pane.cellW
      ch: pane.cellH
      part: "windows"
      night: pane.snow.night
      running: pane.live
      z: -1
    }
  }

  // Advent: presents pile up by the doors, more each week until Christmas.
  readonly property int presentsPer: pane.snow.advent > 0 ? Math.min(5, Math.ceil(pane.snow.advent / 5)) : 0
  Repeater {
    model: pane.villageOn && pane.presentsPer > 0 ? pane.houses.length * pane.presentsPer : 0
    delegate: Item {
      required property int index
      readonly property var h: pane.houses[Math.floor(index / pane.presentsPer)]
      readonly property int k: index % pane.presentsPer
      readonly property var g: h ? Village.geometry(h, pane.cellW, pane.cellH) : null
      readonly property real u: pane.cellW * 0.62
      readonly property var cols: ["#c0392b", "#2980b9", "#27ae60", "#f1c40f", "#8e44ad"]
      readonly property real side: (k % 2 ? 1 : -1)
      readonly property real wid: u * (1.4 + (k * 37 % 5) * 0.15)
      z: -0.8
      x: g ? g.door.x + g.door.w / 2 + side * (g.door.w / 2 + u * 0.8 + Math.floor(k / 2) * u * 1.9) - wid / 2 : 0
      y: g ? g.ground - (k >= 4 ? u * 1.5 : 0) - wid * 0.85 : 0
      width: wid; height: wid * 0.85
      Rectangle { anchors.fill: parent; radius: 1; color: parent.cols[(parent.k + (parent.h ? parent.h.seed : 0)) % 5]; border.color: Qt.darker(color, 1.4); border.width: 0.6 }
      Rectangle { x: parent.width / 2 - width / 2; width: Math.max(1, parent.u * 0.28); height: parent.height; color: "#fdfefe" }
      Rectangle { y: parent.height * 0.4; width: parent.width; height: Math.max(1, parent.u * 0.28); color: "#fdfefe" }
      Rectangle { x: parent.width / 2 - width / 2; y: -height * 0.6; width: parent.u * 0.9; height: parent.u * 0.5; radius: height / 2; color: "#fdfefe" }
    }
  }

  // Wood smoke from the chimneys, drifting with the wind.
  ParticleSystem { id: smokeSystem; anchors.fill: parent; running: pane.running && pane.villageOn && pane.cfg.villageSmoke; paused: pane.asleep }
  ImageParticle {
    system: smokeSystem
    source: Qt.resolvedUrl("flake.png")
    color: "#a3a8ad"
    alpha: 0.32
    entryEffect: ImageParticle.Fade
  }
  Repeater {
    model: pane.villageOn && pane.cfg.villageSmoke ? pane.houses : []
    delegate: Emitter {
      required property var modelData
      readonly property var g: Village.geometry(modelData, pane.cellW, pane.cellH)
      system: smokeSystem
      x: g.chimney.x
      y: g.chimney.y - 2
      width: g.chimney.w
      height: 2
      emitRate: 2.5
      lifeSpan: 3500
      lifeSpanVariation: 800
      size: pane.cellW * 1.2
      endSize: pane.cellW * 4.5
      velocity: AngleDirection {
        angle: 270 + pane.windNow * 50
        angleVariation: 12
        magnitude: 14 + Math.abs(pane.windNow) * 10
        magnitudeVariation: 5
      }
    }
  }
  Wander { system: smokeSystem; anchors.fill: parent; xVariance: 12; pace: 20 }

  // ---- elf life: snowmen, snow angels, ladders -------------------------------------
  property var world: Village.newWorld()
  // An elf up a ladder brushes the snow off one side of a roof: it tumbles
  // off the eaves as clumps (same amount of snow).
  function clearRoof(k, side) {
    var hs = pane.houses[k], S = pane.drift
    if (!hs || !S) return
    var cs = Village.cells(hs, S.w, S.h, pane.cellW, pane.cellH), g = Village.geometry(hs, pane.cellW, pane.cellH)
    var orphans = []
    for (var c = 0; c < cs.length; c++) {
      var i = cs[c].i, col = i % S.w, x = (col + 0.5) * pane.cellW
      if ((side < 0 ? x > g.cx : x < g.cx) || !(S.depth[i] > 0.2)) continue
      orphans.push({ col: col, row: (i - col) / S.w, depth: S.depth[i] })
      S.depth[i] = 0
    }
    pane.dropOrphans(orphans)
    pane.rebuildDriftPath()
  }
  property var worldCounts: [0, 0, 0, 0]
  // Snowballs in flight.
  Repeater {
    model: pane.villageOn ? pane.worldCounts[3] : 0
    delegate: Rectangle {
      required property int index
      readonly property int tick: pane.elfTick
      readonly property var at: (tick, pane.world.snowballs[index] ? Village.snowballAt(pane.world.snowballs[index]) : null)
      z: 2.6
      width: Math.max(2, pane.cellW * 0.6); height: width; radius: width / 2
      x: at ? at.x - width / 2 : -100; y: at ? at.y - height / 2 : -100
      color: "#ffffff"; border.color: "#c9d6e3"; border.width: 0.5
    }
  }

  // ---- footprints ------------------------------------------------------------------
  // Elves and animals walking through deep snow leave prints that fill in.
  property var printPath: ["", "", ""]
  Timer {
    interval: 400
    repeat: true
    running: pane.cfg.footprints && pane.settling && pane.live && pane.drift !== null
    onTriggered: {
      var S = pane.drift, cw = pane.cellW, ch = pane.cellH, walkers = []
      function add(list, kind) { for (var i = 0; i < list.length; i++) { var a = list[i]; if (a && a.alpha > 0.5 && a.y > 0 && !(a.lift > 0)) walkers.push({ x: a.x, y: a.y, mode: a.mode === "walk" || a.pose === "walking" ? "walk" : a.mode, id: a.id, kind: kind }) } }
      if (pane.villageOn) add(pane.elves, "elf")
      if (pane.faunaOn) add(pane.deer, "deer")
      add(wildlife.foxes, "fox"); add(wildlife.penguins, "penguin"); add(wildlife.explorers, "elf")
      // Depth of the snow under a walker's feet (its column, near its feet).
      var depthUnder = function(x, a) {
        var c = Math.floor(x / cw), r = Math.floor(a.y / ch)
        if (c < 0 || c >= S.w) return 0
        for (var dr = -1; dr <= 2; dr++) { var rr = r + dr; if (rr >= 0 && rr < S.h && S.isBase[rr * S.w + c]) return S.depth[rr * S.w + c] }
        return 0
      }
      Village.stepPrints(pane.world, interval / 1000, walkers, depthUnder, ch * 0.35)
      pane.printPath = Village.printPaths(pane.world, cw * 0.62)
    }
  }
  Repeater {
    model: pane.cfg.footprints && pane.settling ? 3 : 0
    delegate: Shape {
      required property int index
      anchors.fill: parent
      z: 1.2
      opacity: [0.5, 0.32, 0.16][index]
      asynchronous: true
      ShapePath { fillColor: "#7f93ad"; strokeColor: "transparent"; PathSvg { path: pane.printPath[index] } }
    }
  }
  readonly property var friends: Village.friendList(pane.cfg.elfFriends)

  // Snow angels pressed into the ground, fading as snow covers them.
  Repeater {
    model: pane.villageOn ? pane.worldCounts[1] : 0
    delegate: Shape {
      id: angelShape
      required property int index
      readonly property int tick: pane.elfTick
      readonly property var a: (tick, pane.world.angels[index] || null)
      readonly property real u: pane.cellW * 0.62
      x: (tick, a ? a.x : 0)
      y: (tick, a ? pane.villageGround(a.x) : 0)
      opacity: (tick, a ? 0.75 * (1 - a.age / 120) : 0)
      z: 0.6
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        fillColor: "#bcd7ec"
        strokeColor: "#9dbfd9"
        strokeWidth: 0.5
        // Lying figure seen from the side: wings fanned up, a skirt below.
        PathSvg {
          path: {
            var u = angelShape.u, w = 3.6 * u
            function f(v) { return Math.round(v * 10) / 10 }
            return "M" + f(-w) + " 0Q" + f(-w * 0.6) + " " + f(-u * 1.8) + " 0 " + f(-u * 0.6) +
                   "Q" + f(w * 0.6) + " " + f(-u * 1.8) + " " + f(w) + " 0Z"
          }
        }
      }
    }
  }
  Repeater {
    model: pane.villageOn ? pane.worldCounts[0] : 0
    delegate: Snowman {
      night: pane.snow.night
      required property int index
      readonly property int tick: pane.elfTick
      readonly property var m: (tick, pane.world.snowmen[index] || null)
      readonly property var balls: (tick, m ? Village.snowmanBalls(m, pane.cellW * 0.62) : null)
      z: 1.5
      u: pane.cellW * 0.62
      x: (tick, m ? m.x : 0)
      y: (tick, m ? pane.villageGround(m.x) : 0)
      ballBottom: balls ? balls.bottom : 0
      ballMiddle: balls ? balls.middle : 0
      ballHead: balls ? balls.head : 0
      done: balls ? balls.done : false
      hat: m ? m.hat : false
      scarf: m ? m.scarf : "#c0392b"
    }
  }
  Repeater {
    model: pane.villageOn ? pane.worldCounts[2] : 0
    delegate: Item {
      required property int index
      readonly property int tick: pane.elfTick
      readonly property var lad: (tick, pane.world.ladders[index] || null)
      readonly property real rungs: lad ? Math.max(2, Math.floor((lad.bottom - lad.top) / (pane.cellH * 1.2))) : 0
      z: 1.8
      x: (tick, lad ? lad.x - pane.cellW * 0.9 : 0)
      y: (tick, lad ? lad.top - pane.cellH * 0.4 : 0)
      width: pane.cellW * 1.8
      height: lad ? lad.bottom - lad.top + pane.cellH * 0.4 : 0
      opacity: (tick, lad ? lad.shown : 0)
      Rectangle { width: Math.max(1, pane.cellW * 0.28); height: parent.height; color: "#8e5b2e" }
      Rectangle { x: parent.width - width; width: Math.max(1, pane.cellW * 0.28); height: parent.height; color: "#8e5b2e" }
      Repeater {
        model: parent.rungs
        delegate: Rectangle {
          required property int index
          y: parent.height * (index + 0.5) / parent.rungs
          width: parent.width; height: Math.max(1, pane.cellW * 0.22); color: "#a0693a"
        }
      }
    }
  }

  // ---- carols ---------------------------------------------------------------------
  property var plaza: null
  property var villageTree: null
  property bool carolling: false      // this pane holds the choir
  property bool carolSinging: false   // ... and the music is playing
  property real carolStart: 0
  property real carolX0: 0
  property real carolX1: 0
  readonly property bool carolCapable: pane.villageOn && pane.cfg.carols && pane.plaza !== null && pane.elves.length >= 2 && pane.running
  onCarolCapableChanged: if (!carolCapable && carolling) pane.snow.finishCarol()
  // A covered pane's village is paused: it must not hold a choir that hasn't
  // started singing, or carols would stall on every other pane.
  onAsleepChanged: if (asleep && carolling && !carolSinging) pane.snow.finishCarol()
  // drift === null pauses the village Timer (which starts the song) too; a
  // song already playing carries on.
  onDriftChanged: if (drift === null && carolling && !carolSinging) pane.snow.finishCarol()

  function beginCarol() {
    if (!pane.carolCapable || pane.asleep || pane.drift === null || pane.carolling || !pane.snow.claimCarol()) return
    pane.carolling = true
    pane.carolSinging = false
    pane.carolStart = Date.now()
    pane.world.ladders = []
    Village.startCarol(pane.elves, pane.plaza, pane.villageSite, pane.cellW)
    var lo = 1e9, hi = -1e9
    for (var i = 0; i < pane.elves.length; i++) if (pane.elves[i].carol) { lo = Math.min(lo, pane.elves[i].carol.x); hi = Math.max(hi, pane.elves[i].carol.x) }
    pane.carolX0 = lo; pane.carolX1 = hi
  }
  function endCarol() {
    pane.carolling = false
    pane.carolSinging = false
    Village.endCarol(pane.elves, Math.random)
  }
  Connections {
    target: pane.snow
    function onCarolRequestChanged() { pane.beginCarol() }
    function onCarolEnded() { if (pane.carolling) pane.endCarol() }
    function onStatsRequest() {
      var S = pane.drift, ic = 0
      if (S) for (var k = 0; k < S.bases.length; k++) if (S.icicle[S.bases[k]] > 0.6) ic++
      pane.snow.statsOut.push({ window: pane.stableId, w: Math.round(pane.width), h: Math.round(pane.height), ledgeCells: S ? S.bases.length : 0,
        snowyCells: S ? S.active.length : 0, focused: pane.focused, busy: pane.busy, covered: pane.covered, asleep: pane.asleep, opacity: Math.round(pane.opacity * 100) / 100, icePools: S ? S.pools.length : 0, icicles: ic, lineCells: pane.lineCells,
        village: pane.villageOn ? pane.houses.length : 0, elves: pane.elves.length, elfActs: pane.elves.map(function(e) { return e.act ? e.act.kind : e.mode }), snowmen: pane.world.snowmen.length,
        trees: pane.trees.length, reindeer: pane.faunaOn ? pane.deer.length : 0,
        explorers: wildlife.explorers.map(function(a) { return { col: a.i % S.w, row: Math.floor(a.i / S.w), mode: a.mode, home: a.returning, ladder: !!a.lad, skates: !!a.skates, goal: a.goal, fed: a.fed || 0 } }),
        villageRow: pane.villageSite ? pane.villageSite.row : -1, foxes: wildlife.foxes.length, owls: wildlife.owls.length, penguins: wildlife.penguins.length, seals: wildlife.seals.length, santa: !!wildlife.santa })
    }
    function onTerminalEvent(ok) {
      if (!pane.villageOn) return
      Village.react(pane.elves, ok, Math.random)
    }
    function onElfRequest(kind) {
      if (!pane.villageOn || pane.snow.elfReply === "ok") return
      pane.snow.elfReply = pane.carolling ? "busy singing"
        : Village.forceAct(pane.elves, pane.world, kind, { S: pane.drift, site: pane.villageSite, houses: pane.houses, plaza: pane.plaza,
            cw: pane.cellW, ch: pane.cellH, random: Math.random, friends: pane.friends, groundY: pane.villageGround })
    }
  }
  Timer {
    // Every `carolMinutes`, give or take a quarter.
    interval: pane.cfg.carolMinutes * 60000
    repeat: true
    running: pane.carolCapable && !pane.asleep && !pane.carolling && !pane.snow.bedtime
    onTriggered: {
      interval = pane.cfg.carolMinutes * 60000 * (0.75 + Math.random() * 0.5)
      pane.beginCarol()
    }
  }
  Component.onCompleted: pane.snow.paneCount++
  Component.onDestruction: {
    if (pane.carolling) pane.snow.finishCarol()
    pane.releaseScan()
    pane.snow.paneCount = Math.max(0, pane.snow.paneCount - 1)
  }

  // Music notes drifting up from the choir.
  ParticleSystem { id: noteSystem; anchors.fill: parent; running: pane.running && pane.carolSinging; paused: pane.asleep }
  ItemParticle {
    system: noteSystem
    fade: true
    delegate: Text {
      textFormat: Text.PlainText
      text: ["\u266A", "\u266B", "\u266A", "\u266C"][Math.floor(Math.random() * 4)]
      color: "#ffd77a"
      style: Text.Outline
      styleColor: "#5a3a10"
      font.pixelSize: Math.max(9, pane.cellW * 2.6)
    }
  }
  Emitter {
    system: noteSystem
    enabled: pane.carolSinging
    x: pane.carolX0 - pane.cellW
    width: Math.max(pane.cellW * 2, pane.carolX1 - pane.carolX0 + pane.cellW * 2)
    y: pane.villageSite ? (pane.villageSite.row + 1) * pane.cellH - pane.cellW * 0.62 * 8.5 : 0
    height: pane.cellH * 2
    emitRate: 2.4
    lifeSpan: 2600
    lifeSpanVariation: 500
    velocity: AngleDirection { angle: 270; angleVariation: 25; magnitude: 22; magnitudeVariation: 8 }
  }
  Wander { system: noteSystem; anchors.fill: parent; xVariance: 18; pace: 30 }

  Repeater {
    model: pane.villageOn ? pane.elves.length : 0
    delegate: Elf {
      required property int index
      readonly property int tick: pane.elfTick
      readonly property var e: pane.elves[index] || null
      u: pane.cellW * 0.62
      x: (tick, e ? e.x : 0)
      y: (tick, e ? (e.y || 0) : 0)
      facing: (tick, e ? e.dir : 1)
      phase: (tick, e ? e.phase : 0)
      mode: (tick, e ? e.mode : "idle")
      hat: e ? e.hat : "#c0392b"
      night: pane.snow.night
      present: (tick, e && e.present ? e.present : "")
      opacity: (tick, e ? e.alpha : 0)
      spin: (tick, e ? e.spin || 0 : 0)
      pose: (tick, e ? e.pose || "" : "")
      bubble: (tick, e ? e.bubble || "" : "")
      skates: (tick, e ? !!e.skates : false)
      sledgeOn: (tick, e ? !!e.sledgeOn : false)
      z: (tick, e && (e.lift > 0 || e.sledgeOn) ? 2.5 : 2)
    }
  }

  // ---- reindeer and moss -------------------------------------------------------
  property var deer: []
  property var moss: []
  property int deerTick: 0
  property int nextDeerId: 1
  readonly property bool faunaOn: pane.cfg.reindeer && pane.settling && pane.drift !== null
  readonly property string faunaKey: pane.cfg.reindeer + "/" + pane.cfg.reindeerCount + "/" + pane.cfg.mossCount
  onFaunaKeyChanged: pane.syncFauna()

  function syncFauna() {
    var S = pane.drift
    if (!S || !pane.cfg.reindeer) { pane.deer = []; pane.moss = []; return }
    pane.moss = Fauna.placeMoss(S, pane.moss, pane.cfg.mossCount, Math.random)
    var herd = pane.deer.filter(function(d) { return !d.gone }).slice(0, pane.cfg.reindeerCount)
    // A mixed herd: bulls, cows, and calves that stay with a cow.
    for (var t = 0; t < 60 && herd.length < pane.cfg.reindeerCount; t++) {
      var mothers = herd.filter(function(h) { return h.kind === "cow" && !h.gone && !herd.some(function(c) { return c.mother === h }) })
      var kind = mothers.length && Math.random() < 0.6 ? "calf" : Math.random() < 0.4 ? "bull" : "cow"
      var mum = kind === "calf" ? mothers[Math.floor(Math.random() * mothers.length)] : null
      var i = mum && Fauna.walkable(S, mum.i) ? mum.i : Fauna.spawnCell(S, Math.random)
      if (i < 0) break
      var d = Fauna.newDeer(S, i, pane.cellW, pane.cellH, Math.random, pane.nextDeerId++, kind, mum)
      d.rudolph = kind !== "calf" && pane.cfg.rudolph && !herd.some(function(h) { return h.rudolph })
      herd.push(d)
    }
    pane.deer = herd
  }

  Timer {
    interval: Math.round(1000 / pane.cfg.animationRate)
    repeat: true
    running: pane.faunaOn && pane.live && pane.deer.length > 0
    onTriggered: {
      var S = pane.drift, dt = interval / 1000
      var params = { cw: pane.cellW, ch: pane.cellH, speed: pane.cellW * 3.2 * pane.cfg.reindeerScale, random: Math.random, width: pane.width, height: pane.height,
                     jumpUp: Math.round(pane.cfg.reindeerJump * pane.lineCells + 1) }
      var events = [], lost = false
      for (var k = 0; k < pane.deer.length; k++) {
        Fauna.stepDeer(S, pane.deer[k], pane.moss, dt, params, events)
        if (pane.deer[k].gone) lost = true
      }
      Fauna.growMoss(pane.moss, dt)
      // Now and then a reindeer grunts.
      if (pane.cfg.reindeerSounds && Math.random() < dt * 0.02 * Math.min(4, pane.deer.length)) pane.snow.animalSound("reindeer", 0.5)
      for (var e = 0; e < events.length; e++) {
        var ev = events[e]
        if (ev.type === "land") spray.burst(5, ev.x, ev.y - 2)
        else if (ev.type === "slip") spray.burst(3, ev.x, ev.y - 2)
        else if (ev.type === "dig") {
          // Pawing the snow off the moss (reindeer "cratering").
          var c = ev.i % S.w, row = Math.floor(ev.i / S.w)
          for (var dc = -2; dc <= 2; dc++) {
            var j = row * S.w + c + dc
            if (c + dc >= 0 && c + dc < S.w && S.depth[j] > 0) S.depth[j] = Math.max(0, S.depth[j] * (1 - 1.5 * dt) - 0.05)
          }
          pane.driftDirty = true
          if (Math.random() < dt * 4) spray.burst(1, ev.x + (Math.random() - 0.5) * pane.cellW * 4, ev.y - 2)
        }
      }
      if (lost) pane.syncFauna()
      pane.deerTick++
    }
  }
  Timer {
    // Moss sizes change slowly; redraw them now and then, not every frame.
    interval: 1500
    repeat: true
    running: pane.faunaOn && pane.live
    onTriggered: {
      if (pane.drift && pane.moss.length) { Fauna.clearMoss(pane.drift, pane.moss, 0.6); pane.driftDirty = true }
      pane.mossTick++
    }
  }
  property int mossTick: 0

  // Moss on its patch of pawed-clear ground, drawn over the snow (and under
  // the reindeer) so it stays visible.
  Repeater {
    model: pane.faunaOn ? pane.moss : []
    delegate: Item {
      id: mossItem
      required property var modelData
      anchors.fill: parent
      z: 1
      Repeater {
        model: (pane.mossTick, Fauna.mossBlobs(pane.drift, mossItem.modelData, pane.cellW, pane.cellH))
        delegate: Rectangle {
          required property var modelData
          x: modelData.x - modelData.r
          width: modelData.r * 2; height: modelData.shadow ? modelData.r * 0.7 : width; radius: modelData.r
          y: modelData.shadow ? modelData.y - modelData.r * 0.35 : modelData.y - modelData.r
          // Darkened at night like the trees and creatures.
          color: pane.snow.night > 0.01 ? Qt.tint(modelData.colour, Qt.rgba(0.04, 0.06, 0.14, 0.58 * pane.snow.night)) : modelData.colour
          opacity: modelData.shadow ? 0.55 : 1
        }
      }
    }
  }

  Repeater {
    model: pane.faunaOn ? pane.deer.length : 0
    delegate: Reindeer {
      required property int index
      // The herd's objects are updated in place, so every binding reads the
      // frame counter to be re-evaluated each tick.
      readonly property int tick: pane.deerTick
      readonly property var d: pane.deer[index] || null
      z: 2
      kind: (tick, d ? d.kind : "bull")
      u: pane.cellW * 0.9 * pane.cfg.reindeerScale * (kind === "calf" ? 0.62 : kind === "cow" ? 0.92 : 1.05)
      x: (tick, d ? d.x : 0)
      y: (tick, d ? d.y : 0)
      facing: (tick, d ? d.dir : 1)
      phase: (tick, d ? d.phase : 0)
      mode: (tick, d ? (d.mode === "fed" ? "idle" : d.mode) : "idle")
      rudolph: (tick, !!(d && d.rudolph))
      night: pane.snow.night
      opacity: (tick, d ? d.alpha : 0)
    }
  }

  // Trees are drawn in batches: a few dozen colour layers for the whole
  // forest. Each layer keeps a permanent slot (and drawing item), and only
  // its outline changes when trees come and go, so nothing is recreated
  // and the forest doesn't flicker.
  property var treeSlots: ({})
  property var twinkleSlots: ({})
  property var treeLayers: []
  property var twinkleLayers: []
  function allTrees() { return pane.villageTree && pane.cfg.village ? pane.trees.concat([pane.villageTree]) : pane.trees }
  // ---- fairy lights between trees and cabins --------------------------------
  property string lightWire: ""
  property var lightBulbs: []
  function syncLights() {
    var cw = pane.cellW, ch = pane.cellH
    if (!pane.cfg.fairyLights || !pane.settling) { pane.lightWire = ""; pane.lightBulbs = []; return }
    var tg = pane.allTrees().map(function(t) { return Trees.geometry(t, cw, ch) })
    var hg = pane.villageOn || (pane.cfg.village && pane.villageSite) ? pane.houses.map(function(h) { return Village.geometry(h, cw, ch) }) : []
    var art = Lights.art(Lights.strings(Lights.anchors(tg, hg), pane.cfg.lightsDistance * (1 + Math.min(24, pane.snow.advent) / 48)), Math.max(5, cw * 2.2), Math.max(1.1, cw * 0.38))
    pane.lightWire = art.wire
    pane.lightBulbs = art.bulbs
  }
  readonly property string lightsKey: pane.cfg.fairyLights + "/" + pane.cfg.lightsDistance + "/" + pane.snow.advent
  onLightsKeyChanged: pane.syncLights()
  Shape {
    anchors.fill: parent
    z: -0.5
    visible: pane.lightWire !== ""
    opacity: 0.6 + 0.4 * pane.snow.night
    asynchronous: true
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: "#2b3a2e"
      strokeWidth: Math.max(0.6, pane.cellW * 0.12)
      fillColor: "transparent"
      PathSvg { path: pane.lightWire }
    }
  }
  Repeater {
    model: 3
    delegate: Item {
      id: bulbGroup
      required property int index
      anchors.fill: parent
      z: -0.4
      visible: pane.lightWire !== ""
      SequentialAnimation on opacity {
        loops: Animation.Infinite
        running: pane.live && pane.lightWire !== ""
        PauseAnimation { duration: bulbGroup.index * 450 }
        NumberAnimation { from: 1; to: 0.3; duration: 700; easing.type: Easing.InOutSine }
        NumberAnimation { from: 0.3; to: 1; duration: 700; easing.type: Easing.InOutSine }
        PauseAnimation { duration: (2 - bulbGroup.index) * 450 }
      }
      Repeater {
        model: pane.lightBulbs.filter(function(b) { return b.group === bulbGroup.index })
        delegate: Shape {
          required property var modelData
          anchors.fill: parent
          asynchronous: true
          ShapePath { fillColor: modelData.colour; strokeColor: "transparent"; PathSvg { path: modelData.path } }
        }
      }
    }
  }

  function syncTreeModel() {
    Qt.callLater(pane.syncLights)
    var all = pane.allTrees()
    var art = all.length ? Trees.batch(all, pane.cellW, pane.cellH, pane.cfg.treeLights)
                                : { layers: [], twinkle: [[], [], []] }
    pane.treeLayers = Trees.assignSlots(pane.treeSlots, art.layers)
    pane.twinkleLayers = Trees.assignSlots(pane.twinkleSlots, art.twinkle[0].concat(art.twinkle[1], art.twinkle[2]))
  }
  readonly property bool treeLightsOn: pane.cfg.treeLights
  onTreeLightsOnChanged: pane.syncTreeModel()

  // Drawn under the drifts, so snow sits on the branches. The forest is
  // static between replantings, so it's cached in a layer: one image per
  // frame instead of dozens of vector shapes.
  Item {
    anchors.fill: parent
    z: -1
    visible: pane.settling
    layer.enabled: pane.settling && pane.treeLayers.length > 0
    layer.effect: MultiEffect { brightness: -0.42 * pane.snow.night; saturation: -0.3 * pane.snow.night }
    Repeater {
      model: pane.treeLayers.length
      delegate: Shape {
        required property int index
        readonly property var lyr: pane.treeLayers[index]
        anchors.fill: parent
        visible: !!lyr
        asynchronous: true
        preferredRendererType: Shape.CurveRenderer
        ShapePath {
          fillColor: lyr ? lyr.fill : "transparent"
          strokeColor: lyr ? lyr.stroke : "transparent"
          strokeWidth: lyr ? lyr.width : 0
          joinStyle: ShapePath.RoundJoin
          fillRule: ShapePath.WindingFill
          PathSvg { path: lyr ? lyr.path : "" }
        }
      }
    }
  }

  // Baubles: three groups twinkling out of step.
  Repeater {
    model: 3
    delegate: Item {
      id: twinkleGroup
      required property int index
      anchors.fill: parent
      z: -1
      visible: pane.settling
      SequentialAnimation on opacity {
        loops: Animation.Infinite
        running: pane.live && pane.twinkleLayers.length > 0
        PauseAnimation { duration: twinkleGroup.index * 600 }
        NumberAnimation { from: 1; to: 0.35; duration: 900; easing.type: Easing.InOutSine }
        NumberAnimation { from: 0.35; to: 1; duration: 900; easing.type: Easing.InOutSine }
      }
      Repeater {
        model: pane.twinkleLayers.length
        delegate: Shape {
          required property int index
          readonly property var lyr: pane.twinkleLayers[index]
          anchors.fill: parent
          visible: !!lyr && lyr.group === twinkleGroup.index
          asynchronous: true
          ShapePath {
            fillColor: lyr ? lyr.fill : "transparent"
            strokeColor: "transparent"
            PathSvg { path: lyr && lyr.group === twinkleGroup.index ? lyr.path : "" }
          }
        }
      }
    }
  }


  // Scans share a global limit (snow.acquireScan, at most Model.MAX_SCANS
  // at once) and a landing-cell budget (Model.cellBudget over every pane).
  property bool scanHeld: false
  // The budget this scan was sized for: a window opening mid-scan lowers
  // cellBudget, and must not make a valid scan decode to nothing.
  property int scanBudget: 1000000
  function releaseScan() { if (pane.scanHeld) { pane.scanHeld = false; pane.snow.releaseScan() } }
  Process {
    id: scan
    command: [
      "nice", "-n", "15",
      // -I -B: isolated (no script-dir imports, no PYTHON* env), no .pyc writes.
      "/usr/bin/python3", "-I", "-B", pane.snow.ledgesScript,
      "--toplevel", pane.stableId,
      // grim -s counts in buffer pixels: one pixel per cell, coarser cells
      // for huge windows so the grid fits the budget (Model.scanScale).
      "--scale", String(Model.scanScale(pane.width, pane.height, pane.monitorScale, pane.snow.paneCount)),
      "--mode", pane.cfg.settle === "colour" ? "colour" : "text",
      "--rgb", pane.cfg.settleRgb.join(","),
      "--tolerance", String(pane.cfg.settleTolerance)
    ].concat(pane.cfg.settleOnBottom ? ["--ground"] : [])
    onRunningChanged: if (!running) pane.releaseScan()
    stdout: StdioCollector {
      onStreamFinished: {
        // Unchanged window contents (the usual case): nothing to redo, and
        // scan less often (each capture makes the compositor do a copy).
        if (text === pane.lastScan) { scanTimer.interval = Math.min(12000, scanTimer.interval + 3000); return }
        scanTimer.interval = 1200 // content is moving: look again soon
        pane.lastScan = text
        var decoded = Model.decodeLedges(text, pane.scanBudget)
        // Only count it as typing when it looks like typing (see Model.typingChange).
        var typed = Model.typingChange(pane.scanOlder, pane.scanPrev, decoded, pane.lineCells)
        if (typed) { pane.changedAt = Date.now(); busyOff.restart() }
        pane.scanOlder = pane.scanPrev; pane.scanPrev = decoded
        if (pane.settling) pane.ledges = decoded
      }
    }
  }
  Timer {
    id: scanTimer
    interval: 3000
    repeat: true
    triggeredOnStart: true
    running: pane.settling && pane.live
    onTriggered: {
      if (scan.running || pane.snow.ledgesScript === "") return
      pane.releaseScan() // a slot left over from a scan that never started
      if (!pane.snow.acquireScan()) { scanTimer.interval = Math.min(scanTimer.interval, 1500); return }
      pane.scanHeld = true
      pane.scanBudget = Model.cellBudget(pane.snow.paneCount)
      scan.running = true
    }
  }
}
