// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// One reindeer, drawn from simple shapes. The item's origin is at its feet;
// everything is in units of `u` px and faces right (mirrored by `facing`).

import QtQuick
import QtQuick.Shapes

Item {
  id: deer
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return deer.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * deer.night)) : c }

  property real u: 4
  property int facing: 1
  property real phase: 0
  property string mode: "walk"
  property bool rudolph: false
  property string kind: "bull"   // bull | cow | calf

  readonly property bool calf: kind === "calf"
  // After dark, bulls and cows wear a string of fairy lights in their antlers.
  readonly property bool bulbs: deer.night > 0.3 && !deer.calf
  property real twinkle: 0
  NumberAnimation on twinkle { running: deer.bulbs && deer.visible && deer.opacity > 0; from: 0; to: 6.283; duration: 2400; loops: Animation.Infinite }
  readonly property color coat: kind === "cow" ? "#9a6b45" : calf ? "#b4855a" : "#8a5a35"
  readonly property color dark: kind === "cow" ? "#795034" : calf ? "#8f6440" : "#6b4328"
  readonly property color cream: "#efe6d8"
  // Calves: longer legs for their size, shorter body.
  readonly property real legLen: calf ? 1.95 : 1.75
  readonly property real bodyLen: calf ? 4.4 : kind === "cow" ? 5.0 : 5.2
  readonly property real bodyH: calf ? 1.9 : kind === "cow" ? 1.95 : 2.1

  width: 1
  height: 1
  transform: Scale { origin.x: 0; xScale: deer.facing }
  // Wobbling while a calf slips on the ice.
  transformOrigin: Item.TopLeft
  rotation: deer.mode === "slip" ? Math.sin(deer.phase * 0.7) * 9 : 0

  // Legs: hinged at the body, swinging while walking, tucked mid-jump.
  Repeater {
    model: [{ x: -1.9, o: 0 }, { x: -1.3, o: Math.PI }, { x: 1.3, o: Math.PI }, { x: 1.9, o: 0 }]
    delegate: Rectangle {
      required property var modelData
      width: Math.max(1.2, 0.42 * deer.u)
      height: deer.legLen * deer.u
      radius: width / 2
      color: deer.sh(deer.dark)
      x: modelData.x * deer.u * (deer.bodyLen / 5.2) - width / 2
      y: -deer.legLen * deer.u
      transformOrigin: Item.Top
      rotation: deer.mode === "jump" || deer.mode === "fall" ? (modelData.x > 0 ? -50 : 50)
        : deer.mode === "slip" ? (modelData.x > 0 ? -38 : 38) + Math.sin(deer.phase + modelData.o) * 10
        : deer.mode === "walk" ? Math.sin(deer.phase + modelData.o) * 24 : 0
    }
  }

  // Body, rump, tail.
  readonly property real bodyTop: -(deer.legLen + deer.bodyH - 0.3) * deer.u
  Rectangle { x: -deer.bodyLen / 2 * deer.u; y: deer.bodyTop; width: deer.bodyLen * deer.u; height: deer.bodyH * deer.u; radius: height / 2; color: deer.sh(deer.coat) }
  Rectangle { x: (-deer.bodyLen / 2 - 0.15) * deer.u; y: deer.bodyTop + 0.2 * deer.u; width: 1.2 * deer.u; height: (deer.bodyH - 0.6) * deer.u; radius: width / 2; color: deer.sh(deer.cream); visible: !deer.calf }
  Rectangle { x: (-deer.bodyLen / 2 - 0.45) * deer.u; y: deer.bodyTop - 0.15 * deer.u; width: 0.75 * deer.u; height: 0.55 * deer.u; radius: height / 2; color: deer.sh(deer.cream) }
  // Calves have faint pale dapples.
  Repeater {
    model: deer.calf ? [[-1.2, 0.5], [-0.2, 0.35], [0.8, 0.6]] : []
    delegate: Rectangle {
      required property var modelData
      x: modelData[0] * deer.u; y: deer.bodyTop + modelData[1] * deer.u
      width: 0.45 * deer.u; height: width; radius: width / 2; color: deer.sh(deer.cream); opacity: 0.5
    }
  }

  // Neck and head lower together to graze.
  Item {
    x: (deer.bodyLen / 2 - 0.6) * deer.u
    y: deer.bodyTop + 0.35 * deer.u
    rotation: deer.mode === "eat" ? 72 : 0
    Behavior on rotation { NumberAnimation { duration: 450; easing.type: Easing.InOutQuad } }

    Rectangle {
      x: -0.45 * deer.u; y: -2.3 * deer.u
      width: 0.95 * deer.u; height: 2.5 * deer.u; radius: width / 2
      color: deer.sh(deer.coat)
      rotation: 18
      transformOrigin: Item.Bottom
    }
    // Pale neck ruff.
    Rectangle { x: -0.2 * deer.u; y: -1.2 * deer.u; width: 0.8 * deer.u; height: 1.1 * deer.u; radius: width / 2; color: deer.sh(deer.cream); opacity: 0.85 }
    Rectangle { x: 0.0; y: -3.05 * deer.u; width: 2.0 * deer.u; height: 1.05 * deer.u; radius: height / 2; color: deer.sh(deer.coat) }
    Rectangle { x: 0.55 * deer.u; y: -2.85 * deer.u; width: Math.max(1, 0.22 * deer.u); height: width; radius: width / 2; color: deer.sh("#111111") }
    Rectangle {
      x: 1.7 * deer.u; y: -2.85 * deer.u
      width: (deer.rudolph ? 0.65 : 0.45) * deer.u; height: width; radius: width / 2
      color: deer.rudolph ? "#ff3b30" : deer.sh("#2b1d14") // lit: Rudolph's nose glows
      SequentialAnimation on opacity {
        running: deer.rudolph
        loops: Animation.Infinite
        NumberAnimation { from: 1; to: 0.55; duration: 700; easing.type: Easing.InOutSine }
        NumberAnimation { from: 0.55; to: 1; duration: 700; easing.type: Easing.InOutSine }
      }
    }
    // Ear.
    Rectangle { x: 0.0; y: -3.3 * deer.u; width: 0.7 * deer.u; height: 0.35 * deer.u; radius: height / 2; color: deer.sh(deer.dark); rotation: -30 }

    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        strokeColor: deer.sh("#cdb48c")
        strokeWidth: Math.max(1, (deer.kind === "cow" ? 0.2 : 0.26) * deer.u)
        fillColor: "transparent"
        capStyle: ShapePath.RoundCap
        joinStyle: ShapePath.RoundJoin
        PathSvg {
          path: {
            var u = deer.u
            function p(x, y) { return (x * u).toFixed(1) + " " + (y * u).toFixed(1) }
            if (deer.calf) return ""
            if (deer.kind === "cow") // cows: shorter, slimmer antlers with one tine each
              return "M" + p(0.5, -3.0) + "Q" + p(-0.2, -3.9) + " " + p(0.0, -4.6)
                + "M" + p(-0.05, -3.85) + "L" + p(-0.6, -4.1)
                + "M" + p(0.85, -3.0) + "Q" + p(0.5, -3.8) + " " + p(0.85, -4.4)
            return "M" + p(0.5, -3.0) + "Q" + p(-0.6, -4.4) + " " + p(-0.3, -5.6)
              + "M" + p(-0.35, -4.25) + "L" + p(-1.15, -4.7)
              + "M" + p(-0.3, -5.0) + "L" + p(0.45, -5.65)
              + "M" + p(0.85, -3.0) + "Q" + p(0.25, -4.3) + " " + p(0.75, -5.3)
              + "M" + p(0.5, -4.15) + "L" + p(1.25, -4.55)
          }
        }
      }
    }
    // Fairy lights on the antlers (lit, so not darkened).
    Repeater {
      model: !deer.bulbs ? [] : deer.kind === "cow"
        ? [[0.0, -4.6, 0], [-0.6, -4.1, 1], [0.85, -4.4, 2], [0.15, -3.6, 3]]
        : [[-0.3, -5.6, 0], [-1.15, -4.7, 1], [0.45, -5.65, 2], [0.75, -5.3, 3], [1.25, -4.55, 4], [-0.35, -4.25, 2], [0.5, -4.15, 1]]
      delegate: Rectangle {
        required property var modelData
        readonly property var cols: ["#ff4d4d", "#ffd84d", "#4dd2ff", "#7dff6b", "#ff7ae0"]
        width: Math.max(1.2, 0.34 * deer.u); height: width; radius: width / 2
        x: modelData[0] * deer.u - width / 2; y: modelData[1] * deer.u - height / 2
        color: cols[modelData[2] % 5]
        opacity: 0.55 + 0.45 * Math.sin(deer.twinkle + modelData[2] * 1.7)
        Rectangle { anchors.centerIn: parent; width: parent.width * 2.0; height: width; radius: width / 2; color: parent.color; opacity: 0.2 }
      }
    }
  }
}
