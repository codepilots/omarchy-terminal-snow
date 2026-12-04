// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Santa, origin at his boots: red suit with white trim, black belt, white
// beard, hat with a bobble. Holds his belly and bounces when he laughs.

import QtQuick
import QtQuick.Shapes

Item {
  id: santa
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return santa.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * santa.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  property string mode: "walk"
  property string bubble: ""
  width: 1; height: 1
  readonly property bool laughing: mode === "ho"
  readonly property real bounce: laughing ? Math.abs(Math.sin(phase)) * 0.35 * u : 0
  transform: Scale { origin.x: 0; xScale: santa.facing }
  // Legs and boots.
  Repeater {
    model: [0, Math.PI]
    delegate: Item {
      required property var modelData
      x: (modelData ? 0.5 : -0.6) * santa.u; y: -2.2 * santa.u
      rotation: santa.mode === "walk" ? Math.sin(santa.phase + modelData) * 22 : 0
      Rectangle { x: -0.4 * santa.u; width: 0.8 * santa.u; height: 1.8 * santa.u; color: santa.sh("#b71c1c") }
      Rectangle { x: -0.5 * santa.u; y: 1.6 * santa.u; width: 1.3 * santa.u; height: 0.6 * santa.u; radius: 0.25 * santa.u; color: santa.sh("#1b1b1b") }
    }
  }
  Item {
    y: -santa.bounce
    // Coat, trim, belt.
    Rectangle { x: -1.7 * santa.u; y: -6.0 * santa.u; width: 3.4 * santa.u; height: 4.2 * santa.u; radius: 1.5 * santa.u; color: santa.sh("#d32f2f") }
    Rectangle { x: -1.6 * santa.u; y: -2.2 * santa.u; width: 3.2 * santa.u; height: 0.5 * santa.u; radius: 0.25 * santa.u; color: santa.sh("#fdfefe") }
    Rectangle { x: 0.15 * santa.u; y: -5.9 * santa.u; width: 0.4 * santa.u; height: 3.8 * santa.u; color: santa.sh("#fdfefe") }
    Rectangle { x: -1.7 * santa.u; y: -3.9 * santa.u; width: 3.4 * santa.u; height: 0.55 * santa.u; color: santa.sh("#1b1b1b") }
    Rectangle { x: 0.0 * santa.u; y: -4.0 * santa.u; width: 0.75 * santa.u; height: 0.75 * santa.u; color: santa.sh("#f1c40f"); border.color: santa.sh("#1b1b1b"); border.width: Math.max(0.5, 0.12 * santa.u) }
    // Arm: swinging, or a mitten on the belly while laughing.
    Item {
      x: 0.1 * santa.u; y: -5.3 * santa.u
      rotation: santa.laughing ? -50 : santa.mode === "walk" ? Math.sin(santa.phase) * 20 : 5
      Rectangle { x: -0.4 * santa.u; width: 0.8 * santa.u; height: 2.0 * santa.u; radius: 0.4 * santa.u; color: santa.sh("#c62828") }
      Rectangle { x: -0.45 * santa.u; y: 1.8 * santa.u; width: 0.9 * santa.u; height: 0.7 * santa.u; radius: 0.3 * santa.u; color: santa.sh("#1b5e20") }
    }
    // Face, beard, hat.
    Rectangle { x: -0.9 * santa.u; y: -7.6 * santa.u; width: 1.9 * santa.u; height: 1.7 * santa.u; radius: 0.8 * santa.u; color: santa.sh("#f6cfaa") }
    Rectangle { x: 0.25 * santa.u; y: -7.15 * santa.u; width: Math.max(1, 0.3 * santa.u); height: width; radius: width / 2; color: santa.sh("#1b1b1b") }
    Rectangle { x: 0.75 * santa.u; y: -6.95 * santa.u; width: 0.5 * santa.u; height: 0.4 * santa.u; radius: 0.2 * santa.u; color: santa.sh("#e57373") }
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        fillColor: santa.sh("#fdfefe"); strokeColor: santa.sh("#dfe6e9"); strokeWidth: 0.5
        PathSvg {
          path: {
            var u = santa.u, open = santa.laughing ? Math.abs(Math.sin(santa.phase)) * 0.4 : 0
            function p(x, y) { return (x * u).toFixed(1) + " " + (y * u).toFixed(1) }
            return "M" + p(-1.0, -6.7) + "Q" + p(-0.9, -4.6) + " " + p(0.4, -4.5) + "Q" + p(1.4, -5.2) + " " + p(1.2, -6.6 + open) + "Q" + p(0.4, -6.2) + " " + p(-1.0, -6.7) + "Z"
          }
        }
      }
    }
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        fillColor: santa.sh("#d32f2f"); strokeColor: "transparent"
        PathSvg {
          path: {
            var u = santa.u
            function p(x, y) { return (x * u).toFixed(1) + " " + (y * u).toFixed(1) }
            return "M" + p(-1.0, -7.5) + "Q" + p(-0.4, -9.6) + " " + p(-1.8, -9.0) + "Q" + p(0.3, -9.4) + " " + p(1.1, -7.5) + "Z"
          }
        }
      }
    }
    Rectangle { x: -1.1 * santa.u; y: -7.85 * santa.u; width: 2.3 * santa.u; height: 0.55 * santa.u; radius: 0.27 * santa.u; color: santa.sh("#fdfefe") }
    Rectangle { x: -2.2 * santa.u; y: -9.3 * santa.u; width: 0.75 * santa.u; height: width; radius: width / 2; color: santa.sh("#fdfefe") }
  }
  // Speech bubble.
  Item {
    visible: santa.bubble !== ""
    y: -11 * santa.u
    transform: Scale { origin.x: 0; xScale: santa.facing }
    Rectangle {
      x: -width * 0.3; y: -height
      width: hoText.implicitWidth + 12; height: hoText.implicitHeight + 6
      radius: 7; color: santa.sh("#fdfefe"); border.color: santa.sh("#c0392b"); border.width: 1
      Text { id: hoText; anchors.centerIn: parent; textFormat: Text.PlainText; text: santa.bubble; color: santa.sh("#c0392b"); font.bold: true; font.pixelSize: Math.max(11, santa.u * 3.6) }
    }
  }
}
