// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Terminal Snow overlay: a standalone Quickshell instance, started and
// stopped by the plugin's service (../Service.qml). Keeping the snow in its
// own process means a stall or crash here can never take the bar down.
//
// It reads ~/.local/state/terminal-snow.json (written by the service,
// watched for changes) and draws one click-through overlay per screen with
// snow inside every matching terminal window on the visible workspace.

import QtQuick
import Quickshell
import Quickshell.Io
import Quickshell.Hyprland
import Quickshell.Wayland
import QtMultimedia
import "Model.js" as Model

ShellRoot {
  id: root

  readonly property string statePath: Quickshell.env("TERMINAL_SNOW_STATE")
    || ((Quickshell.env("XDG_STATE_HOME") || Quickshell.env("HOME") + "/.local/state") + "/terminal-snow.json")
  // Decoded: the install path may hold spaces, % or # (Model.localPath).
  readonly property string ledgesScript: Model.localPath(Qt.resolvedUrl("ledges.py"))

  property bool snowing: false
  property string level: "flurry"
  property var config: Model.buildConfig({}, null)

  // The clock for weather, day and night, and Advent (ticks every 20 s).
  property real dateShift: 0   // set by the "pretend" IPC to preview another date
  property real now: Date.now()
  Timer { interval: 20000; repeat: true; running: root.snowing; onTriggered: root.now = Date.now() + root.dateShift }
  readonly property bool changingWeather: root.config.weather === "changing"
  readonly property var preset: root.changingWeather ? Model.weatherPreset(root.now, 20) : Model.preset(root.level)
  readonly property real night: Model.darkness(new Date(root.now), root.config.dayNight, root.config.latitude)
  readonly property bool bedtime: root.config.dayNight !== "day" && root.night > 0.9 && Model.bedtime(new Date(root.now))
  readonly property int advent: root.config.christmas ? Model.advent(new Date(root.now)) : 0
  readonly property var patterns: Model.compilePatterns(root.config.classSpec)
  property int geometryTick: 0

  FileView {
    id: stateFile
    path: root.statePath
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      var raw = stateFile.text()
      if (raw.length > 16384) return
      try {
        var s = JSON.parse(raw)
        root.snowing = s.snowing === true
        root.level = Model.normalizeLevel(s.level)
        root.config = Model.buildConfig(s.settings, s.themeRgb)
        root.albumOn = s.albumPlaying === true
      } catch (e) {}
    }
  }

  // ---- wind ----------------------------------------------------------------
  // `windSign` slides between -1 (left) and 1 (right); "variable" lets it
  // wander. `gust` is a sideways push in px/s^2 that comes and goes.
  readonly property real windStrength: Math.min(100, root.config.windStrength + root.preset.wind)
  property real windSign: root.config.windDirection === "left" ? -1 : 1
  property real gust: 0
  Behavior on windSign { NumberAnimation { duration: 6000; easing.type: Easing.InOutSine } }
  Behavior on gust { NumberAnimation { duration: 1800; easing.type: Easing.InOutSine } }

  onConfigChanged: {
    if (root.config.windDirection !== "variable") root.windSign = root.config.windDirection === "left" ? -1 : 1
    if (!root.config.carols && root.carolBusy) root.finishCarol()
  }

  Timer {
    interval: 4000
    repeat: true
    running: root.snowing
    onTriggered: {
      interval = 2500 + Math.random() * 4000
      var g = root.config.gusts
      var sign = root.windSign >= 0 ? 1 : -1
      root.gust = g === 0 || Math.random() < 0.35 ? 0 : sign * (0.4 + Math.random() * 0.6) * g * 1.2
      if (root.config.windDirection === "variable" && Math.random() < 0.2)
        root.windSign = Math.max(-1, Math.min(1, root.windSign + (Math.random() - 0.5) * 1.6))
    }
  }

  // ---- thuds -----------------------------------------------------------------
  // Falling clumps land with a soft thud: three pitches taken in turn, at
  // most one every 90 ms so a big scroll doesn't become a drum roll.
  property real lastThud: 0
  property int thudIndex: 0
  function thud(strength) {
    if (!root.config.thud || root.config.thudVolume <= 0) return
    var now = Date.now()
    if (now - root.lastThud < 90) return
    root.lastThud = now
    var fx = [thud0, thud1, thud2][root.thudIndex]
    root.thudIndex = (root.thudIndex + 1 + Math.floor(Math.random() * 2)) % 3
    fx.volume = Math.max(0.05, Math.min(1, strength)) * root.config.thudVolume / 100
    fx.play()
  }
  property real lastRumble: 0
  function rumble(strength) {
    if (!root.config.thud || root.config.thudVolume <= 0) return
    var now = Date.now()
    if (now - root.lastRumble < 1500) return
    root.lastRumble = now
    rumbleFx.volume = Math.max(0.1, Math.min(1, strength)) * root.config.thudVolume / 100
    rumbleFx.play()
  }
  SoundEffect { id: rumbleFx; source: Qt.resolvedUrl("rumble.wav") }

  // ---- animal and Santa sounds -------------------------------------------------
  // Each kind has a few takes (sounds/<kind><n>.wav); a kind is
  // quiet for a few seconds after it's heard, so a herd isn't a racket.
  readonly property var soundTakes: ({ reindeer: 3, owl: 2, santa: 1, fox: 2, seal: 2, penguin: 2, sparkle: 1 })
  property var soundLast: ({})
  function animalSound(kind, strength) {
    if (root.config.animalVolume <= 0) return
    if (kind === "reindeer" && !root.config.reindeerSounds) return
    var n = root.soundTakes[kind] || 0
    if (!n) return
    var now = Date.now(), gap = kind === "santa" ? 4000 : kind === "owl" ? 6000 : kind === "sparkle" ? 500 : 2500
    if (now - (root.soundLast[kind] || 0) < gap) return
    root.soundLast[kind] = now
    if (soundProc.running) return
    var vol = Math.max(0.05, Math.min(1, strength || 0.7)) * root.config.animalVolume / 100
    var file = Model.localPath(Qt.resolvedUrl("sounds/" + kind + Math.floor(Math.random() * n) + ".wav"))
    if (file === "") return
    soundProc.command = ["pw-play", "--volume", vol.toFixed(2), file]
    soundProc.running = true
  }
  // Played by a short-lived pw-play process rather than in-process sound
  // effects: a dozen idle in-process audio streams once left a Qt audio
  // thread spinning on a closed socket (~90% CPU).
  Process { id: soundProc }

  // ---- reacting to the terminal -------------------------------------------------
  // The shell hooks (hooks/terminal-snow.*) write "<time> ok|fail <seconds>"
  // here when a long command finishes; the elves in the focused window cheer
  // or groan.
  signal terminalEvent(bool ok)
  property string lastEvent: ""
  FileView {
    path: Model.runtimeFile(Quickshell.env("XDG_RUNTIME_DIR"), "terminal-snow-event")
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: {
      var line = text().trim().slice(0, 100)
      if (line === "" || line === root.lastEvent || !root.config.terminalReactions) { root.lastEvent = line; return }
      var first = root.lastEvent === "" && root.eventSeen === false
      root.lastEvent = line; root.eventSeen = true
      if (first) return // an old event from before the overlay started
      var parts = line.split(" ")
      if (parts[1] === "ok" || parts[1] === "fail") root.terminalEvent(parts[1] === "ok")
    }
  }
  property bool eventSeen: false

  // ---- carols ------------------------------------------------------------------
  // One carol at a time across every window. A village pane claims the
  // choir (`carolBusy`), gathers its elves, then asks for the music; when the
  // song ends, `carolEnded` sends everyone home. `carolRequest` bumps on the
  // "sing now" IPC so a village starts one straight away.
  // The three original carols, then a chorus from each song on the village
  // album (album01..album12, cut by tools/album_excerpts.py).
  readonly property var carolFiles: {
    var f = ["carols/carol1.mp3", "carols/carol2.mp3", "carols/carol3.mp3"]
    for (var i = 1; i <= 12; i++) f.push("carols/album" + (i < 10 ? "0" : "") + i + ".mp3")
    return f
  }
  property int carolIndex: Math.floor(Math.random() * 15)
  property bool carolBusy: false
  property bool carolPlaying: false
  property int carolRequest: 0
  // The focused window (for pausing snow while you type in it).
  // activeToplevel is only known after the first focus change, so fall back
  // to the window with focusHistoryID 0.
  readonly property string activeAddress: {
    root.geometryTick
    var at = Hyprland.activeToplevel
    if (at && at.lastIpcObject && at.lastIpcObject.address) return String(at.lastIpcObject.address)
    if (at && at.address) return "0x" + String(at.address).replace(/^0x/, "")
    var list = Hyprland.toplevels.values
    for (var i = 0; i < list.length; i++) {
      var o = list[i].lastIpcObject
      if (o && o.focusHistoryID === 0) return String(o.address || "")
    }
    return ""
  }
  signal carolEnded()
  signal elfRequest(string kind)
  property string elfReply: "no village"
  signal visitRequest(string kind)
  signal statsRequest()
  property var statsOut: []
  property string visitReply: "no window"
  function claimCarol() { if (root.carolBusy || root.albumOn) return false; root.carolBusy = true; return true }
  function playCarol() {
    carolPlayer.source = Qt.resolvedUrl(root.carolFiles[root.carolIndex])
    root.carolIndex = (root.carolIndex + 1) % root.carolFiles.length
    root.carolPlaying = true
    carolPlayer.play()
  }
  function finishCarol() {
    if (root.carolPlaying) carolPlayer.stop()
    root.carolPlaying = false
    root.carolBusy = false
    root.carolEnded()
  }
  MediaPlayer {
    id: carolPlayer
    audioOutput: AudioOutput { volume: Math.max(0, Math.min(1, root.config.carolVolume / 100)) }
    onPlaybackStateChanged: if (playbackState === MediaPlayer.StoppedState && root.carolPlaying) root.finishCarol()
    onErrorOccurred: function(error, msg) { console.warn("terminal-snow carol:", msg); root.finishCarol() }
  }
  onSnowingChanged: if (!snowing && root.carolBusy) root.finishCarol()

  // ---- the village album ---------------------------------------------------
  // The shell's service plays the album (see Service.qml) and writes
  // "albumPlaying" into the state file; the tree carols wait while it plays.
  property bool albumOn: false
  onAlbumOnChanged: if (albumOn && root.carolBusy) root.finishCarol()

  IpcHandler {
    target: "terminal-snow"
    function carol(): string { if (root.albumOn) return "album playing"; root.carolRequest++; return root.carolBusy ? "busy" : "ok" }
    // The village album: "playing" or "off" (play it from the panel's Album tab).
    function album(): string { return root.albumOn ? "playing" : "off" }
    function stopCarol(): string { root.finishCarol(); return "ok" }
    // Make the elves do something now: chat gym snowman angel sweep ladder.
    function elves(kind: string): string { root.elfReply = "no village"; root.elfRequest(kind); return root.elfReply }
    // Make an animal or Santa appear now: santa fox owl penguin seal.
    // Preview another day and time ("2026-12-24 21:00"), or "now" to stop.
    function pretend(when: string): string {
      if (when === "now") { root.dateShift = 0; root.now = Date.now(); return "ok" }
      var d = new Date(when.replace(" ", "T"))
      if (isNaN(d.getTime())) return "use YYYY-MM-DD HH:MM, or now"
      root.dateShift = d.getTime() - Date.now(); root.now = d.getTime()
      return "pretending it is " + d.toString()
    }
    // What's in each window right now (counts), as JSON.
    function stats(): string { root.statsOut = []; root.statsRequest(); return JSON.stringify(root.statsOut) }
    function visit(kind: string): string { root.visitReply = "no window"; root.visitRequest(kind); return root.visitReply }
  }
  SoundEffect { id: thud0; source: Qt.resolvedUrl("thud0.wav") }
  SoundEffect { id: thud1; source: Qt.resolvedUrl("thud1.wav") }
  SoundEffect { id: thud2; source: Qt.resolvedUrl("thud2.wav") }

  // ---- cursor (for the snow blower) ----------------------------------------
  // Hyprland's request socket answers "cursorpos" in well under a
  // millisecond; ask ~30 times a second while the pointer moves, only while
// the blower is on.
  // Built from checked env values (Model.hyprSocket); "" turns tracking off.
  readonly property string hyprSocketPath: Model.hyprSocket(Quickshell.env("XDG_RUNTIME_DIR"), Quickshell.env("HYPRLAND_INSTANCE_SIGNATURE"))
  readonly property bool cursorWanted: root.snowing && root.config.blower && root.hyprSocketPath !== ""
  property real cursorX: -100000
  property real cursorY: -100000
  onCursorWantedChanged: if (!cursorWanted) { cursorX = -100000; cursorY = -100000 }
  Socket {
    id: cursorSocket
    path: root.hyprSocketPath
    onConnectionStateChanged: if (connected) { write("cursorpos"); flush() }
    parser: SplitParser {
      splitMarker: ""
      onRead: function(data) {
        var c = Model.parseCursor(data)
        if (!c) return
        if (c[0] === root.cursorX && c[1] === root.cursorY) root.cursorStill++
        else { root.cursorStill = 0; root.cursorX = c[0]; root.cursorY = c[1] }
      }
    }
  }
  // Back off to ~8 polls/s once the pointer has been still for half a second.
  property int cursorStill: 0
  Timer {
    interval: root.cursorStill > 15 ? 120 : 33
    repeat: true
    running: root.cursorWanted
    onTriggered: { cursorSocket.connected = false; cursorSocket.connected = true }
  }

  // ---- window geometry -----------------------------------------------------
  property real lastRefresh: 0
  function refresh() {
    root.lastRefresh = Date.now()
    Hyprland.refreshToplevels()
    Hyprland.refreshMonitors()
    root.geometryTick++
  }
  // Throttled, not debounced: a stream of events can neither postpone the
  // refresh forever nor run it more than every 200 ms. Title changes are
  // ignored, and so is the active-window pair Hyprland re-sends when the
  // focused window's title changes (Model.refreshEvent): they never move,
  // raise or refocus a window.
  property string lastActiveEvent: ""
  Connections {
    target: Hyprland
    enabled: root.snowing
    function onRawEvent(event) {
      var name = event ? String(event.name) : "", data = event ? String(event.data) : ""
      var go = Model.refreshEvent(name, data, root.lastActiveEvent)
      root.lastActiveEvent = Model.activeAfterEvent(name, data, root.lastActiveEvent)
      if (!go) return
      if (refreshSoon.running) return
      refreshSoon.interval = Model.refreshDelay(Date.now(), root.lastRefresh)
      refreshSoon.start()
    }
  }
  Timer { id: refreshSoon; interval: 60; onTriggered: root.refresh() }
  Timer {
    interval: 800
    repeat: true
    running: root.snowing
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  // ---- scan budget ----------------------------------------------------------
  // At most Model.MAX_SCANS ledges.py captures at once across every window
  // (a pane that can't get a slot tries again on its next tick), and the
  // landing-cell budget is shared by the snowing windows (Model.cellBudget).
  property int scansRunning: 0
  property int paneCount: 0
  function acquireScan() {
    if (root.scansRunning >= Model.MAX_SCANS) return false
    root.scansRunning++
    return true
  }
  function releaseScan() { root.scansRunning = Math.max(0, root.scansRunning - 1) }

  // Debug probe: frame pacing (set TERMINAL_SNOW_FRAMES=1 to log).
  property var frameTimes: []
  FrameAnimation {
    running: root.snowing && Quickshell.env("TERMINAL_SNOW_FRAMES") === "1"
    onTriggered: {
      root.frameTimes.push(frameTime * 1000)
      if (root.frameTimes.length >= 300) {
        var a = root.frameTimes.slice().sort(function(x, y) { return x - y })
        var over = a.filter(function(v) { return v > 25 }).length
        console.warn("terminal-snow frames ms: p50", a[150].toFixed(1), "p95", a[285].toFixed(1), "max", a[299].toFixed(1), "drops>25ms", over)
        root.frameTimes = []
      }
    }
  }

  Variants {
    model: Quickshell.screens

    delegate: Component {
      PanelWindow {
        id: win
        required property var modelData
        screen: modelData

        readonly property var monitor: Hyprland.monitorFor(modelData)
        readonly property real monitorScale: win.monitor && win.monitor.lastIpcObject ? (Number(win.monitor.lastIpcObject.scale) || 1) : 1
        readonly property var panes: {
          root.geometryTick
          if (!root.snowing || !win.monitor) return []
          var clients = []
          var list = Hyprland.toplevels.values
          for (var i = 0; i < list.length; i++) if (list[i].lastIpcObject) clients.push(list[i].lastIpcObject)
          return Model.panesFor(clients, win.monitor.lastIpcObject, root.patterns, root.config.snowFullscreen)
        }

        // Update in place so panes (and their snow) survive each refresh.
        onPanesChanged: {
          var seen = {}
          for (var i = 0; i < panes.length; i++) {
            var p = panes[i]
            seen[p.address] = true
            var found = -1
            for (var j = 0; j < paneModel.count; j++) if (paneModel.get(j).address === p.address) { found = j; break }
            if (found < 0) paneModel.append({ address: p.address, stableId: p.stableId, px: p.x, py: p.y, pw: p.w, ph: p.h, covered: p.covered })
            else {
              paneModel.setProperty(found, "covered", p.covered)
              paneModel.setProperty(found, "px", p.x)
              paneModel.setProperty(found, "py", p.y)
              paneModel.setProperty(found, "pw", p.w)
              paneModel.setProperty(found, "ph", p.h)
            }
          }
          for (var k = paneModel.count - 1; k >= 0; k--) if (!seen[paneModel.get(k).address]) paneModel.remove(k)
        }

        visible: root.snowing && paneModel.count > 0
        color: "transparent"
        anchors { top: true; bottom: true; left: true; right: true }
        exclusionMode: ExclusionMode.Ignore
        WlrLayershell.layer: WlrLayer.Overlay
        WlrLayershell.namespace: "terminal-snow"
        WlrLayershell.keyboardFocus: WlrKeyboardFocus.None
        // Visual only: an empty input region, so every click reaches the app.
        mask: Region {}

        ListModel { id: paneModel }

        Item {
          id: scene
          anchors.fill: parent
          Repeater {
            model: paneModel
            delegate: SnowPane {
              snow: root
              running: win.visible
              monitorScale: win.monitorScale
              monitorX: win.monitor && win.monitor.lastIpcObject ? (Number(win.monitor.lastIpcObject.x) || 0) : 0
              monitorY: win.monitor && win.monitor.lastIpcObject ? (Number(win.monitor.lastIpcObject.y) || 0) : 0
            }
          }
        }

        // Refresh-rate cap. Qt Quick draws on every display frame and has no
        // frame cap of its own, so when refreshRate is set the whole scene is
        // drawn offscreen at that rate and the window just shows the snapshot.
        readonly property int cap: root.config.refreshRate
        ShaderEffectSource {
          id: shot
          anchors.fill: parent
          visible: win.cap > 0
          sourceItem: win.cap > 0 ? scene : null
          hideSource: win.cap > 0
          live: false
        }
        Timer {
          interval: Math.max(1, Math.round(1000 / Math.max(1, win.cap)))
          repeat: true
          running: win.cap > 0 && win.visible
          triggeredOnStart: true
          onTriggered: shot.scheduleUpdate()
        }
      }
    }
  }
}
