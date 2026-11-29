// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Ice pools on the ledges (Drift.js freezes snow that has lain long
// enough) and icicles: under ledges where snow melts, and optionally along
// the top of the window. Draws only; the physics lives in Drift.js.

import QtQuick
import QtQuick.Shapes
import "Drift.js" as Drift

Item {
  id: layer
  required property var pane
  anchors.fill: parent

  property var segs: []
  property string iciclePath: ""
  property string topPath: ""
  property var topLen: []
  property var topSpots: []
  property real topWidth: 0

  // Called by the pane after each physics step.
  function afterStep(changedIce) {
    var S = layer.pane.drift
    if (!S) { layer.segs = []; layer.iciclePath = ""; return }
    if (changedIce) layer.segs = Drift.iceSegments(S, layer.pane.cellW, layer.pane.cellH)
  }
  function refreshIcicles() {
    var S = layer.pane.drift
    layer.iciclePath = S && layer.pane.cfg.icicles ? Drift.iciclePath(S, layer.pane.cellW, layer.pane.cellH) : ""
    if (S) S.icicleDirty = false
  }
  function reset() { layer.segs = []; layer.iciclePath = "" }

  Timer {
    // Icicles change slowly: redraw every 2 s at most.
    interval: 2000
    repeat: true
    running: layer.pane.running && layer.pane.settling
    onTriggered: {
      var S = layer.pane.drift
      if (S && layer.pane.cfg.icicles) {
        if (Drift.shrinkIcicles(S, interval / 1000, 0.01)) S.icicleDirty = true
        if (S.icicleDirty) layer.refreshIcicles()
      } else if (layer.iciclePath !== "") layer.iciclePath = ""
      // Along the top: icicles at irregular gaps (clusters and bare
      // stretches), mostly short with a few long ones, growing while it snows.
      if (layer.pane.cfg.iciclesTop) {
        var cw = layer.pane.cellW, ch = layer.pane.cellH
        if (!layer.topSpots.length || layer.topWidth !== layer.pane.width) {
          var spots = [], x = cw * (0.5 + Math.random() * 3)
          while (x < layer.pane.width - cw) {
            var r = Math.random()
            spots.push({ x: x, most: ch * (0.8 + 4.5 * r * r * r), rate: 0.02 + Math.random() * 0.05, half: 0.45 + Math.random() * 0.4 })
            x += cw * (Math.random() < 0.3 ? 0.9 + Math.random() : 2 + Math.random() * 6)
          }
          layer.topSpots = spots; layer.topLen = spots.map(function() { return 0 }); layer.topWidth = layer.pane.width
        }
        var out = "", grew = false
        for (var j = 0; j < layer.topSpots.length; j++) {
          var sp = layer.topSpots[j]
          if (layer.topLen[j] < sp.most) { layer.topLen[j] = Math.min(sp.most, layer.topLen[j] + sp.rate * ch); grew = true }
          var L = layer.topLen[j]
          if (L < 0.6) continue
          var half = Math.min(cw * 0.6, sp.half + L * 0.1)
          function f(v) { return Math.round(v * 10) / 10 }
          out += "M" + f(sp.x - half) + " 0Q" + f(sp.x - half * 0.6) + " " + f(L * 0.35) + " " + f(sp.x) + " " + f(L) + "Q" + f(sp.x + half * 0.6) + " " + f(L * 0.35) + " " + f(sp.x + half) + " 0Z"
        }
        if (grew || layer.topPath === "") layer.topPath = out
      } else if (layer.topPath !== "") { layer.topPath = ""; layer.topLen = []; layer.topSpots = [] }
    }
  }

  // Ice: a pale, glassy slab on the ledge with a highlight.
  Repeater {
    model: layer.pane.settling ? layer.segs : []
    delegate: Item {
      required property var modelData
      x: modelData.x; y: modelData.y; width: modelData.w; height: modelData.h
      Rectangle {
        anchors.fill: parent
        radius: height / 2
        gradient: Gradient {
          GradientStop { position: 0; color: "#e8f7ff" }
          GradientStop { position: 1; color: "#8fc9ea" }
        }
        opacity: 0.85
        border.color: "#b9e2f7"
        border.width: Math.max(0.5, height * 0.08)
      }
      Rectangle {
        x: parent.width * 0.12; y: parent.height * 0.18
        width: parent.width * 0.35; height: Math.max(0.8, parent.height * 0.18)
        radius: height / 2
        color: "#ffffff"; opacity: 0.8
      }
    }
  }

  Shape {
    anchors.fill: parent
    visible: layer.iciclePath !== "" || layer.topPath !== ""
    asynchronous: true
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: "#9fd3f0"
      strokeWidth: 0.6
      fillGradient: LinearGradient {
        x1: 0; y1: 0; x2: 6; y2: 0
        spread: ShapeGradient.RepeatSpread
        GradientStop { position: 0; color: "#f2fbff" }
        GradientStop { position: 0.5; color: "#cdeeff" }
        GradientStop { position: 1; color: "#f2fbff" }
      }
      PathSvg { path: layer.iciclePath + layer.topPath }
    }
    opacity: 0.85
  }
}
