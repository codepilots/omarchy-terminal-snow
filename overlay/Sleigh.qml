// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Santa's sleigh in flight, facing right, origin at the sleigh's runners:
// four reindeer in pairs out front on a harness, Rudolph leading with his
// red nose, then the sleigh with Santa and his sack.

import QtQuick
import QtQuick.Shapes

Item {
  id: sl
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return sl.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * sl.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  width: 1; height: 1
  transform: Scale { origin.x: 0; xScale: sl.facing }
  function pt(x, y) { return (x * u).toFixed(1) + " " + (y * u).toFixed(1) }

  // Harness lines.
  Shape {
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: sl.sh("#8a5a2b"); strokeWidth: Math.max(0.6, sl.u * 0.15); fillColor: "transparent"
      PathSvg { path: "M" + sl.pt(3.2, -2.6) + "Q" + sl.pt(9, -3.4) + " " + sl.pt(18.5, -3.6 + Math.sin(sl.phase) * 0.4) }
    }
  }
  // Reindeer: two pairs and Rudolph, legs galloping.
  Repeater {
    model: [{ x: 7.5, o: 0, far: true }, { x: 8.2, o: 1.2, far: false }, { x: 12.2, o: 2.1, far: true }, { x: 12.9, o: 3.0, far: false }, { x: 17.4, o: 0.6, far: false, rudolph: true }]
    delegate: Item {
      required property var modelData
      x: modelData.x * sl.u
      y: (-3.4 + Math.sin(sl.phase + modelData.o) * 0.35) * sl.u
      opacity: modelData.far ? 0.75 : 1
      Repeater {
        model: [-0.9, -0.4, 0.5, 1.0]
        delegate: Rectangle {
          required property var modelData
          required property int index
          x: modelData * sl.u; y: 0.2 * sl.u
          width: Math.max(0.8, 0.22 * sl.u); height: 1.1 * sl.u; radius: width / 2; color: sl.sh("#5b3a1e")
          transformOrigin: Item.Top
          rotation: Math.sin(sl.phase * 1.6 + index * 1.4) * 40
        }
      }
      Rectangle { x: -1.3 * sl.u; y: -0.7 * sl.u; width: 2.7 * sl.u; height: 1.2 * sl.u; radius: 0.6 * sl.u; color: sl.sh("#8b5a2b") }
      Rectangle { x: 1.0 * sl.u; y: -1.5 * sl.u; width: 0.5 * sl.u; height: 1.2 * sl.u; radius: 0.25 * sl.u; color: sl.sh("#8b5a2b"); rotation: 25 }
      Rectangle { x: 1.25 * sl.u; y: -1.85 * sl.u; width: 1.1 * sl.u; height: 0.7 * sl.u; radius: 0.35 * sl.u; color: sl.sh("#8b5a2b") }
      Rectangle { visible: !!modelData.rudolph; x: 2.15 * sl.u; y: -1.75 * sl.u; width: 0.5 * sl.u; height: width; radius: width / 2; color: "#ff2a2a" }
      Rectangle { visible: !!modelData.rudolph; x: 1.85 * sl.u; y: -2.05 * sl.u; width: 1.1 * sl.u; height: width; radius: width / 2; color: "#ff4a4a"; opacity: 0.35 }
      Shape {
        preferredRendererType: Shape.CurveRenderer
        ShapePath {
          strokeColor: sl.sh("#d9c08e"); strokeWidth: Math.max(0.5, sl.u * 0.14); fillColor: "transparent"; capStyle: ShapePath.RoundCap
          PathSvg { path: "M" + sl.pt(1.5, -1.8) + "L" + sl.pt(1.1, -2.8) + "L" + sl.pt(0.6, -3.1) + "M" + sl.pt(1.2, -2.5) + "L" + sl.pt(1.6, -2.9) }
        }
      }
    }
  }
  // The sleigh: curled runners, red body with gold trim.
  Shape {
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: sl.sh("#d4a017"); strokeWidth: Math.max(0.7, sl.u * 0.2); fillColor: "transparent"; capStyle: ShapePath.RoundCap
      PathSvg { path: "M" + sl.pt(-3.2, 0) + "L" + sl.pt(3.0, 0) + "Q" + sl.pt(4.2, 0) + " " + sl.pt(4.0, -1.0) + "Q" + sl.pt(3.7, -1.6) + " " + sl.pt(3.2, -1.1) }
    }
    ShapePath {
      fillColor: sl.sh("#b71c1c"); strokeColor: sl.sh("#d4a017"); strokeWidth: Math.max(0.5, sl.u * 0.12)
      PathSvg { path: "M" + sl.pt(-3.4, -3.6) + "Q" + sl.pt(-3.6, -0.9) + " " + sl.pt(-2.2, -0.8) + "L" + sl.pt(2.4, -0.8) + "Q" + sl.pt(3.4, -1.0) + " " + sl.pt(3.3, -2.6) + "L" + sl.pt(2.2, -2.7) + "L" + sl.pt(-2.0, -2.6) + "Z" }
    }
  }
  // Sack and Santa.
  Rectangle { x: -3.5 * sl.u; y: -5.4 * sl.u; width: 2.2 * sl.u; height: 2.5 * sl.u; radius: 1.0 * sl.u; color: sl.sh("#8d6e63") }
  Rectangle { x: -0.6 * sl.u; y: -5.4 * sl.u; width: 2.0 * sl.u; height: 2.9 * sl.u; radius: 0.9 * sl.u; color: sl.sh("#d32f2f") }
  Rectangle { x: -0.4 * sl.u; y: -6.9 * sl.u; width: 1.5 * sl.u; height: 1.4 * sl.u; radius: 0.7 * sl.u; color: sl.sh("#f6cfaa") }
  Rectangle { x: -0.45 * sl.u; y: -6.15 * sl.u; width: 1.6 * sl.u; height: 1.1 * sl.u; radius: 0.55 * sl.u; color: sl.sh("#fdfefe") }
  Rectangle { x: -0.55 * sl.u; y: -7.35 * sl.u; width: 1.7 * sl.u; height: 0.7 * sl.u; radius: 0.35 * sl.u; color: sl.sh("#d32f2f") }
  Rectangle { x: -0.6 * sl.u; y: -6.95 * sl.u; width: 1.8 * sl.u; height: 0.35 * sl.u; radius: 0.17 * sl.u; color: sl.sh("#fdfefe") }
  // Reins in his hand.
  Shape {
    preferredRendererType: Shape.CurveRenderer
    ShapePath { strokeColor: sl.sh("#5b3a1e"); strokeWidth: Math.max(0.5, sl.u * 0.1); fillColor: "transparent"; PathSvg { path: "M" + sl.pt(1.2, -4.4) + "Q" + sl.pt(4.5, -4.6) + " " + sl.pt(7.0, -3.6) } }
  }
}
