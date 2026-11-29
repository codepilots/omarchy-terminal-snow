// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// One village house (a log cabin, or the bigger red workshop), drawn in pane
// coordinates from Village.cabin(). Windows glow and flicker; snow on the
// roof and chimney is drawn by the drift layer on top.

import QtQuick
import QtQuick.Shapes
import "Village.js" as Village

Item {
  id: house
  required property var hs
  property real cw: 4
  property real ch: 4
  property bool running: true
  property real night: 0   // 0 day .. 1 night: windows glow brighter
  // "art": the static cabin (cached in a layer by SnowPane); "windows": the
  // flickering windows, drawn on top outside the cache.
  property string part: "art"
  readonly property var g: Village.geometry(hs, cw, ch)
  readonly property var c: Village.cabin(hs, cw, ch)
  readonly property color log: hs.wall
  readonly property color logDark: Qt.darker(hs.wall, 1.55)
  readonly property color logLight: Qt.lighter(hs.wall, 1.35)
  readonly property color endGrain: hs.workshop ? "#c98b6b" : "#d2a679"
  readonly property color roofDark: Qt.darker(hs.roof, 1.5)
  readonly property real hair: Math.max(0.7, cw * 0.14)

  anchors.fill: parent

  function rect(r) { return "M" + r.x.toFixed(1) + " " + r.y.toFixed(1) + "h" + r.w.toFixed(1) + "v" + r.h.toFixed(1) + "h" + (-r.w).toFixed(1) + "Z" }

  Shape {
    anchors.fill: parent
    visible: house.part === "art"
    preferredRendererType: Shape.CurveRenderer

    // Stone chimney (behind the roof) with mortar joints and a cap.
    ShapePath { fillColor: "#77716a"; strokeColor: "#4f4a45"; strokeWidth: house.hair; PathSvg { path: house.rect(house.g.chimney) } }
    ShapePath { fillColor: "transparent"; strokeColor: "#4f4a45"; strokeWidth: house.hair; PathSvg { path: house.c.stones } }
    ShapePath { fillColor: "#5f5953"; strokeColor: "#3f3b37"; strokeWidth: house.hair; PathSvg { path: house.c.chimneyCap } }

    // Roof: the shingle band is the outer triangle; the gable sits inside it.
    ShapePath { fillColor: house.hs.roof; strokeColor: house.roofDark; strokeWidth: house.hair * 1.4; joinStyle: ShapePath.RoundJoin
      PathSvg { path: house.c.eave + "Z" } }
    ShapePath { fillColor: "transparent"; strokeColor: house.roofDark; strokeWidth: house.hair; capStyle: ShapePath.RoundCap
      PathSvg { path: house.c.shingles } }
    ShapePath { fillColor: Qt.darker(house.log, 1.15); strokeColor: house.logDark; strokeWidth: house.hair; PathSvg { path: house.c.gable } }
    ShapePath { fillColor: "transparent"; strokeColor: house.logDark; strokeWidth: house.hair; PathSvg { path: house.c.boards } }
    ShapePath { fillColor: "#2b1a10"; strokeColor: house.logDark; strokeWidth: house.hair; PathSvg { path: house.c.vent } }

    // Walls: dark chinking, then the logs, a highlight along each, and the
    // sawn ends at the corners.
    ShapePath { fillColor: "#2e1d12"; strokeColor: "transparent"; PathSvg { path: house.c.chink } }
    ShapePath { fillColor: house.log; strokeColor: house.logDark; strokeWidth: house.hair; PathSvg { path: house.c.logs } }
    ShapePath { fillColor: "transparent"; strokeColor: house.logLight; strokeWidth: Math.max(0.6, house.c.logH * 0.12); capStyle: ShapePath.RoundCap
      PathSvg { path: house.c.logHi } }
    ShapePath { fillColor: house.endGrain; strokeColor: house.logDark; strokeWidth: house.hair; PathSvg { path: house.c.ends } }
    ShapePath { fillColor: "transparent"; strokeColor: Qt.darker(house.endGrain, 1.35); strokeWidth: house.hair * 0.8; PathSvg { path: house.c.rings } }

    // Door: frame, planks, Z brace, iron latch.
    ShapePath { fillColor: "#3a2414"; strokeColor: "transparent"; PathSvg { path: house.c.frame } }
    ShapePath { fillColor: house.hs.workshop ? "#2e6b3a" : "#5a3820"; strokeColor: "#24160c"; strokeWidth: house.hair; PathSvg { path: house.c.door } }
    ShapePath { fillColor: "transparent"; strokeColor: "#24160c"; strokeWidth: house.hair; PathSvg { path: house.c.planks } }
    ShapePath { fillColor: "transparent"; strokeColor: house.hs.workshop ? "#1d4a27" : "#3b2414"; strokeWidth: house.hair * 1.8; capStyle: ShapePath.RoundCap
      PathSvg { path: house.c.brace } }
    ShapePath { fillColor: "#1b1b1b"; strokeColor: "transparent"; PathSvg { path: house.c.knob } }

    // Firewood stack.
    ShapePath { fillColor: "#c8995f"; strokeColor: "#5a3a1e"; strokeWidth: house.hair; PathSvg { path: house.c.pile } }
    ShapePath { fillColor: "transparent"; strokeColor: "#8a6236"; strokeWidth: house.hair * 0.7; PathSvg { path: house.c.pileRings } }
  }

  // Warm windows that flicker like firelight, in a heavy wooden frame with a
  // sill and cross bars, spilling a soft glow onto the logs.
  Repeater {
    model: house.part === "windows" ? house.g.windows : []
    delegate: Item {
      id: win
      required property var modelData
      required property int index
      x: modelData.x; y: modelData.y; width: modelData.w; height: modelData.h
      Rectangle {
        anchors.centerIn: parent
        width: parent.width * (1.9 + 0.5 * house.night); height: parent.height * (1.9 + 0.5 * house.night); radius: width / 2
        color: "#ffb347"; opacity: 0.13 + 0.14 * house.night
      }
      Rectangle {
        anchors.fill: parent
        color: "#ffc35c"
        SequentialAnimation on opacity {
          running: house.running
          loops: Animation.Infinite
          PauseAnimation { duration: (house.hs.seed + win.index * 337) % 900 }
          NumberAnimation { to: 0.72; duration: 300 + (house.hs.seed + win.index * 131) % 500 }
          NumberAnimation { to: 1.0; duration: 400 + (house.hs.seed + win.index * 71) % 600 }
        }
      }
      Rectangle {
        anchors.fill: parent
        anchors.margins: -Math.max(1, house.cw * 0.22)
        color: "transparent"
        border.color: "#3a2414"
        border.width: Math.max(1.2, house.cw * 0.3)
      }
      Rectangle { x: parent.width / 2 - width / 2; width: Math.max(0.8, house.cw * 0.16); height: parent.height; color: "#3a2414" }
      Rectangle { y: parent.height / 2 - height / 2; width: parent.width; height: Math.max(0.8, house.cw * 0.16); color: "#3a2414" }
      Rectangle {
        x: -house.cw * 0.45; y: parent.height + Math.max(1, house.cw * 0.2)
        width: parent.width + house.cw * 0.9; height: Math.max(1.2, house.ch * 0.3)
        color: "#4a2e1a"
      }
    }
  }

  // Workshop: holly wreath on the door and a candy-striped pole.
  Item {
    visible: house.part === "art" && house.c.wreath !== null
    x: house.c.wreath ? house.c.wreath.x : 0
    y: house.c.wreath ? house.c.wreath.y : 0
    readonly property real r: house.c.wreath ? house.c.wreath.r : 2
    Rectangle {
      x: -parent.r; y: -parent.r; width: 2 * parent.r; height: width; radius: parent.r
      color: "transparent"; border.color: "#1f6b2e"; border.width: Math.max(1.2, parent.r * 0.45)
    }
    Rectangle {
      readonly property real s: Math.max(1.5, parent.r * 0.55)
      x: -s / 2; y: parent.r * 0.55; width: s; height: s; radius: s / 3
      color: "#d0312d"
    }
  }
  Rectangle {
    visible: house.part === "art" && house.hs.workshop
    x: house.g.door.x + house.g.door.w + house.cw * 0.8
    y: house.g.ground - house.ch * 3.2
    width: Math.max(2, house.cw * 0.5); height: house.ch * 3.2
    radius: width / 2
    gradient: Gradient {
      orientation: Gradient.Vertical
      GradientStop { position: 0.0; color: "#ffffff" }
      GradientStop { position: 0.2; color: "#e74c3c" }
      GradientStop { position: 0.4; color: "#ffffff" }
      GradientStop { position: 0.6; color: "#e74c3c" }
      GradientStop { position: 0.8; color: "#ffffff" }
      GradientStop { position: 1.0; color: "#e74c3c" }
    }
  }
}
