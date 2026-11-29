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

  readonly property string statePath: (Quickshell.env("XDG_STATE_HOME")
    || Quickshell.env("HOME") + "/.local/state") + "/terminal-snow.json"
  readonly property string overlayDir: String(Qt.resolvedUrl("overlay")).replace(/^file:\/\//, "")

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
    root.settings = settings && typeof settings === "object" ? settings : ({})
    root.save()
  }

  function save() {
    if (!root.loaded) return
    stateFile.setText(JSON.stringify({
      snowing: root.snowing, level: root.level, settings: root.settings, themeRgb: root.themeRgb
    }) + "\n")
  }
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
        } catch (e) {}
      }
      root.loaded = true
    }
    onLoadFailed: root.loaded = true
  }

  ShellIpc {
    target: "io.github.codepilots.terminal-snow"
    function toggle(): void { root.toggle() }
    function on(): void { root.setSnowing(true) }
    function off(): void { root.setSnowing(false) }
    function level(name: string): void { root.setLevel(name) }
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
    control.command = root.snowing
      ? ["sh", "-c", "systemctl --user is-active --quiet \"$1\" && exit 0; systemctl --user reset-failed \"$1\" 2>/dev/null; " +
         "exec systemd-run --user --quiet --collect --unit=\"$1\" --description='Terminal Snow overlay' " +
         "-p Restart=on-failure -p RestartSec=2 -p StartLimitIntervalSec=60 -p StartLimitBurst=3 " +
         "-p Nice=5 -p MemoryMax=900M -p CPUQuota=200% -p PartOf=graphical-session.target " +
         "--setenv=QT_LOGGING_RULES=quickshell.io.socket.warning=false " +
         "\"$(command -v quickshell)\" --no-duplicate --path \"$2\"", "sh", root.unit, root.overlayDir]
      : ["systemctl", "--user", "stop", root.unit]
    control.running = true
  }
  onSnowingChanged: applyOverlay()
  onLoadedChanged: applyOverlay()

  // Disabled or removed: stop the overlay, unless a reloaded copy of this
  // service is still answering a few seconds later.
  Component.onDestruction: Quickshell.execDetached(["sh", "-c",
    "sleep 4; omarchy-shell " + "io.github.codepilots.terminal-snow status >/dev/null 2>&1 || systemctl --user stop " + root.unit])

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
}
