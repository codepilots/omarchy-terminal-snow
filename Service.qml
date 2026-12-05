// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Terminal Snow service (inside omarchy-shell). Deliberately thin: it keeps
// the on/off state and settings in ~/.local/state/terminal-snow.json
// and starts/stops the snow overlay, which runs as its own Quickshell process
// (overlay/shell.qml) under a transient systemd user unit. No particles, captures or pixel work happen in the
// shell, so the snow can never stall or crash the bar.

import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import "overlay/Model.js" as Model

Item {
  id: root

  property var shell: null
  property var manifest: null

  property bool snowing: false
  property string level: "flurry"
  property var settings: ({})
  property bool loaded: false

  readonly property string stateDir: Model.userDir(Quickshell.env("XDG_STATE_HOME"), Quickshell.env("HOME"), "/.local/state")
  readonly property string statePath: root.stateDir === "" ? "" : root.stateDir + "/terminal-snow.json"
  readonly property string overlayDir: Model.localPath(Qt.resolvedUrl("overlay"))

  function rgbOf(c) { return [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)] }
  readonly property var themeRgb: ({
    foreground: rgbOf(Commons.Color.foreground),
    accent: rgbOf(Commons.Color.accent),
    muted: rgbOf(Commons.Color.muted)
  })

  function toggle() { root.setSnowing(!root.snowing) }
  function setSnowing(on) { root.snowing = !!on; root.save() }
  function cycleLevel() { root.level = Model.nextLevel(root.level); root.save() }
  function setLevel(name) { root.level = Model.normalizeLevel(String(name)); root.save() }
  function configure(settings) {
    root.settings = Model.persistSettings(settings)
    root.save()
  }

  function save() {
    if (!root.loaded) return
    stateFile.setText(JSON.stringify({
      snowing: root.snowing, level: root.level, settings: root.settings, themeRgb: root.themeRgb,
      albumPlaying: root.albumActive && !root.albumPaused,
      albumBySnow: root.albumActive && root.albumBySnow
    }) + "\n")
    privateTimer.restart()   // in case the write replaced the file
  }
  Timer { id: privateTimer; interval: 1000; onTriggered: root.privateState() }
  onThemeRgbChanged: save()

  FileView {
    id: stateFile
    path: root.statePath
    printErrors: false
    blockLoading: true
    onLoaded: {
      var raw = stateFile.text()
      if (raw.length <= 16384) {
        try {
          var s = JSON.parse(raw)
          root.snowing = s.snowing === true
          root.level = Model.normalizeLevel(s.level)
          root.albumBySnowSaved = s.albumBySnow === true
          // The last settings, until the bar widget sends the current ones
          // (configure): the album must not follow the snow on defaults.
          root.settings = Model.persistSettings(s.settings)
        } catch (e) {}
      }
      root.loaded = true
      root.privateState()
    }
    onLoadFailed: root.loaded = true
  }
  // The settings can hold friends' names (elfFriends): keep the file private.
  function privateState() { if (root.stateDir !== "") Quickshell.execDetached(["chmod", "600", "--", root.statePath]) }

  ShellIpc {
    target: "io.github.codepilots.terminal-snow"
    function toggle(): void { root.toggle() }
    function on(): void { root.setSnowing(true) }
    function off(): void { root.setSnowing(false) }
    function level(name: string): void { root.setLevel(name) }
    // The village album, for keybinds: play (from the start, or resume), pause
    // (toggle), next, prev, stop, or status.
    function album(cmd: string): string {
      if (!root.albumList.length) return "album not downloaded"
      if (cmd === "play") { if (!root.albumActive) root.albumToggle(); else if (root.albumPaused) root.albumCmd(["set_property", "pause", false]) }
      else if (cmd === "pause") root.albumToggle()
      else if (cmd === "next") root.albumNext()
      else if (cmd === "prev") root.albumPrev()
      else if (cmd === "stop") root.albumStop()
      else if (cmd !== "status") return "use: play pause next prev stop status"
      return !root.albumActive ? (cmd === "play" ? "starting" : "stopped")
        : (root.albumPaused ? "paused: " : "playing: ") + root.albumNow
    }
    function status(): string {
      return (root.snowing ? "on " : "off ") + root.level + (root.overlayActive ? " (overlay running)" : "")
    }
  }

  // ---- the overlay process -------------------------------------------------
  // The overlay runs as a transient systemd user unit (systemd-run): one
  // instance however many times this plugin reloads, restarted on failure,
  // given up on after 3 failures a minute, and nothing written to disk, so
  // removing the plugin leaves no unit file behind.
  readonly property string unit: "terminal-snow-overlay.service"
  property bool overlayActive: false

  function applyOverlay() {
    if (!root.loaded) return
    // "" would make quickshell load the user's default config under our unit
    if (root.snowing && root.overlayDir.charAt(0) !== "/") { console.warn("terminal-snow: can't resolve the overlay directory"); return }
    control.command = root.snowing
      ? ["sh", "-c", "systemctl --user is-active --quiet \"$1\" && exit 0; systemctl --user reset-failed \"$1\" 2>/dev/null; " +
         "exec systemd-run --user --quiet --collect --unit=\"$1\" --description='Terminal Snow overlay' " +
         "-p Restart=on-failure -p RestartSec=2 -p StartLimitIntervalSec=60 -p StartLimitBurst=3 " +
         "-p Nice=5 -p MemoryMax=900M -p CPUQuota=200% -p PartOf=graphical-session.target -p LimitCORE=0 " +
         "--setenv=QT_LOGGING_RULES=quickshell.io.socket.warning=false --setenv=TERMINAL_SNOW_STATE=\"$3\" " +
         "\"$(command -v quickshell)\" --no-duplicate --path \"$2\"", "sh", root.unit, root.overlayDir, root.statePath]
      : ["systemctl", "--user", "stop", root.unit]
    control.running = true
  }
  onSnowingChanged: { applyOverlay(); albumFollowSnow() }
  onLoadedChanged: { applyOverlay(); if (loaded) albumProbe.running = true }

  // Disabled or removed: stop the overlay, unless a reloaded copy of this
  // service is still answering a few seconds later. The album keeps playing
  // through a disable or a slow shell restart, but not once the plugin's
  // files are gone (removed), or it would loop with nothing to stop it.
  Component.onDestruction: Quickshell.execDetached(["sh", "-c",
    "sleep 4; omarchy-shell io.github.codepilots.terminal-snow status >/dev/null 2>&1 && exit 0; " +
    "systemctl --user stop \"$1\"; [ -z \"$3\" ] || [ -d \"$3\" ] || systemctl --user stop \"$2\"",
    "sh", root.unit, root.albumUnit, root.overlayDir])

  Process { id: control; onExited: probe.running = true }

  // Keep the bar honest: if systemd gave up, show snow as off.
  Process {
    id: probe
    command: ["systemctl", "--user", "is-active", root.unit]
    stdout: StdioCollector {
      onStreamFinished: {
        var state = text.trim()
        root.overlayActive = state === "active" || state === "activating"
        if (root.snowing && state === "failed") {
          console.warn("terminal-snow: overlay failed repeatedly; turning snow off")
          root.setSnowing(false)
        }
      }
    }
  }
  Timer {
    interval: 5000
    repeat: true
    running: root.snowing
    onTriggered: if (!probe.running) probe.running = true
  }

  // ---- the village album ---------------------------------------------------
  // Twelve songs downloaded by album/get-album.sh. mpv plays them with no
  // window as the user unit terminal-snow-album.service (so they keep playing
  // across shell restarts and show in the bar's media controls); the panel
  // drives it over mpv's JSON IPC socket. "album" in the settings starts it
  // with the snow and stops it with the snow; the Album tab plays it any time.
  readonly property string dataDir: Model.userDir(Quickshell.env("XDG_DATA_HOME"), Quickshell.env("HOME"), "/.local/share")
  readonly property string albumDir: root.dataDir + "/terminal-snow/album"
  readonly property string albumUnit: "terminal-snow-album.service"
  readonly property string albumSockPath: Model.runtimeFile(Quickshell.env("XDG_RUNTIME_DIR"), "terminal-snow-album.sock")
  property var albumList: []
  property bool albumActive: false
  property bool albumPaused: false
  property int albumPos: -1
  property bool albumBySnow: false
  // A player from before a shell restart may still be running: nothing may
  // start or stop the album for the snow until albumProbe has looked, and a
  // player the snow started is still the snow's afterwards (albumBySnowSaved).
  property bool albumProbed: false
  property bool albumBySnowSaved: false
  onAlbumBySnowChanged: save()
  readonly property bool albumWithSnow: root.settings && root.settings.album === true
  readonly property int albumVolume: Model.clampInt(root.settings ? root.settings.albumVolume : undefined, 0, 100, 60)
  readonly property string albumNow: albumPos >= 0 && albumPos < albumList.length ? albumList[albumPos].title : ""
  onAlbumActiveChanged: { if (!albumActive) { albumPaused = false; albumPos = -1; albumBySnow = false } save() }
  onAlbumPausedChanged: save()
  onAlbumVolumeChanged: albumCmd(["set_property", "volume", albumVolume])
  onAlbumWithSnowChanged: albumFollowSnow()

  FileView {
    id: albumFile
    path: root.albumDir + "/album.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: { root.albumList = Model.albumTracks(albumFile.text()); root.albumFollowSnow() }
    onLoadFailed: root.albumList = []
  }

  function albumPlay(index) {
    if (!root.albumList.length) return
    if (root.albumSockPath === "" || root.dataDir === "") { console.warn("terminal-snow album: XDG_RUNTIME_DIR or the data directory is unusable"); return }
    var start = Math.max(0, Math.min(root.albumList.length - 1, index | 0))
    // File names are checked by Model.albumTracks (NN-slug.mp3 / .jpg only).
    // Each song gets its art as an external cover file, so mpv-mpris hands
    // the bar a file:// artUrl (the art embedded in the MP3 only reaches it as
    // a ~450 kB data: URL, which the bar's media widget doesn't show).
    var files = []
    root.albumList.forEach(function(t) {
      if (t.art) files.push("--{", "--cover-art-files=" + root.albumDir + "/" + t.art, root.albumDir + "/" + t.file, "--}")
      else files.push(root.albumDir + "/" + t.file)
    })
    root.albumPos = start
    root.albumPaused = false
    albumStart.command = ["sh", "-c",
      "command -v mpv >/dev/null || { echo 'terminal-snow album: mpv not found' >&2; exit 1; }; " +
      // mpv's socket takes any command, so it may only live in a runtime
      // directory that is ours, not a symlink, and writable by no one else.
      "d=${2%/*}; [ -d \"$d\" ] && [ ! -L \"$d\" ] && [ -O \"$d\" ] && [ -z \"$(find \"$d\" -maxdepth 0 -perm /022)\" ] || " +
      "{ echo 'terminal-snow album: XDG_RUNTIME_DIR is not a private directory' >&2; exit 1; }; " +
      "systemctl --user stop \"$1\" 2>/dev/null; systemctl --user reset-failed \"$1\" 2>/dev/null; rm -f \"$2\"; " +
      "u=$1; k=$2; v=$3; i=$4; shift 4; exec systemd-run --user --quiet --collect --unit=\"$u\" " +
      "--description='Terminal Snow village album' -p Nice=5 -p MemoryMax=512M -p CPUQuota=100% -p LimitCORE=0 " +
      "-p PartOf=graphical-session.target " +
      "mpv --no-video --force-window=no --no-terminal --idle=no --loop-playlist=inf " +
      "--input-ipc-server=\"$k\" --volume=\"$v\" --playlist-start=\"$i\" \"$@\"",
      "sh", root.albumUnit, root.albumSockPath, String(root.albumVolume), String(start)].concat(files)
    albumStart.running = true
  }
  function albumStop() {
    root.albumActive = false
    albumSock.connected = false
    Quickshell.execDetached(["systemctl", "--user", "stop", root.albumUnit])
  }
  function albumToggle() {
    if (!root.albumActive) { root.albumBySnow = false; root.albumPlay(0) }
    else albumCmd(["cycle", "pause"])
  }
  function albumJump(index) {
    root.albumBySnow = false
    if (!root.albumActive) { root.albumPlay(index); return }
    albumCmd(["playlist-play-index", index | 0])
    albumCmd(["set_property", "pause", false])
  }
  function albumNext() { if (root.albumActive) albumCmd(["playlist-next", "force"]) }
  function albumPrev() { if (root.albumActive) albumCmd(["playlist-prev", "force"]) }
  function albumCmd(args) {
    if (!root.albumActive || !albumSock.connected) return
    albumSock.write(JSON.stringify({ command: args }) + "\n")
    albumSock.flush()
  }
  function albumFollowSnow() {
    if (!root.loaded || !root.albumProbed) return
    if (root.snowing && root.albumWithSnow && !root.albumActive && root.albumList.length) {
      root.albumPlay(0); root.albumBySnow = true
    } else if ((!root.snowing || !root.albumWithSnow) && root.albumBySnow) {
      root.albumStop()
    }
  }

  Process {
    id: albumStart
    stderr: StdioCollector { onStreamFinished: if (text.trim() !== "") console.warn(text.trim()) }
    onExited: function(code) {
      root.albumActive = code === 0
      if (code === 0) albumConnect.restart()
    }
  }
  // mpv creates its socket a moment after the unit starts; keep trying briefly.
  Timer {
    id: albumConnect
    interval: 300
    repeat: true
    property int tries: 0
    onRunningChanged: if (running) tries = 0
    onTriggered: {
      if (!root.albumActive || albumSock.connected || ++tries > 30) { stop(); return }
      albumSock.connected = false
      albumSock.connected = true
    }
  }
  Socket {
    id: albumSock
    path: root.albumSockPath
    onConnectionStateChanged: {
      if (connected) {
        albumConnect.stop()
        write(JSON.stringify({ command: ["observe_property", 1, "playlist-pos"] }) + "\n")
        write(JSON.stringify({ command: ["observe_property", 2, "pause"] }) + "\n")
        flush()
      } else if (root.albumActive && !albumConnect.running) {
        albumProbe.running = true   // mpv went away (stopped from outside, or crashed)?
      }
    }
    parser: SplitParser {
      splitMarker: "\n"
      onRead: function(line) {
        var m
        try { m = JSON.parse(line) } catch (e) { return }
        if (!m || m.event !== "property-change") return
        if (m.name === "playlist-pos" && typeof m.data === "number") root.albumPos = m.data
        else if (m.name === "pause") root.albumPaused = m.data === true
      }
    }
  }
  // On load (and when the socket drops): is a player from earlier still running?
  Process {
    id: albumProbe
    command: ["systemctl", "--user", "is-active", "--quiet", root.albumUnit]
    onExited: function(code) {
      var was = root.albumActive
      var first = !root.albumProbed
      if (first && code === 0) root.albumBySnow = root.albumBySnowSaved
      root.albumActive = code === 0
      root.albumProbed = true
      if (root.albumActive && !albumSock.connected) albumConnect.restart()
      if (first || (!was && !root.albumActive)) root.albumFollowSnow()
    }
  }
}
