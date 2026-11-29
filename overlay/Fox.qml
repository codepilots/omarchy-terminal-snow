// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// An arctic fox, origin at its feet, facing right, in units of `u` px.
// Shaded vector shapes: a white coat going blue-grey underneath, a big
// brush of a tail, short furred ears, dark eye with a highlight. Crouches to
// listen, arcs nose-first into the snow, shakes it off.

import QtQuick
import QtQuick.Shapes

Item {
  id: fox
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return fox.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * fox.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  property string mode: "walk"
  width: 1; height: 1
  readonly property real crouch: mode === "listen" ? 0.5 : 0
  readonly property color line: "#93a4b1"
  function pt(x, y) { return (x * u).toFixed(2) + " " + (y * u).toFixed(2) }

  transform: [
    Scale { origin.x: 0; xScale: fox.facing },
    Rotation {
      origin.x: 0; origin.y: -1.6 * fox.u
      angle: fox.mode === "pounce" ? 30 : fox.mode === "dive" ? 62 : fox.mode === "shake" ? Math.sin(fox.phase) * 10 : 0
    }
  ]

  component Fur: Shape {
    id: fur
    property string d: ""
    property color cTop: "#ffffff"
    property color cBottom: "#c9d5de"
    property real y0: -3.2
    property real y1: -1.2
    anchors.fill: undefined
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: fox.sh(fox.line); strokeWidth: Math.max(0.5, fox.u * 0.12)
      joinStyle: ShapePath.RoundJoin
      fillGradient: LinearGradient {
        x1: 0; y1: fur.y0 * fox.u; x2: 0; y2: fur.y1 * fox.u
        GradientStop { position: 0; color: fox.sh(fur.cTop) }
        GradientStop { position: 1; color: fox.sh(fur.cBottom) }
      }
      PathSvg { path: fur.d }
    }
  }

  // Far legs (behind, in shadow).
  Repeater {
    model: [{ x: -1.25, o: Math.PI }, { x: 1.25, o: 0 }]
    delegate: Item {
      required property var modelData
      x: modelData.x * fox.u; y: (-1.55 + fox.crouch * 0.5) * fox.u
      rotation: fox.mode === "walk" ? Math.sin(fox.phase + modelData.o) * 26 : fox.mode === "pounce" ? (modelData.x > 0 ? -45 : 45) : 0
      Fur { d: "M" + fox.pt(-0.2, 0) + "L" + fox.pt(0.2, 0) + "L" + fox.pt(0.15, 1.45) + "L" + fox.pt(-0.15, 1.45) + "Z"; cTop: "#d9e2e8"; cBottom: "#9fb0bd"; y0: 0; y1: 1.5 }
      Rectangle { x: -0.28 * fox.u; y: 1.3 * fox.u; width: 0.6 * fox.u; height: 0.3 * fox.u; radius: height / 2; color: fox.sh("#8d9ca8") }
    }
  }
  // Tail: a thick brush, wagging while it listens.
  Item {
    x: -2.0 * fox.u; y: (-2.2 + fox.crouch * 0.6) * fox.u
    rotation: fox.mode === "listen" ? Math.sin(fox.phase) * 8 : fox.mode === "walk" ? Math.sin(fox.phase * 0.5) * 4 : 0
    Fur {
      d: "M" + fox.pt(0.2, -0.3) + "C" + fox.pt(-1.2, -0.9) + " " + fox.pt(-2.7, -0.3) + " " + fox.pt(-2.9, 0.9)
        + "C" + fox.pt(-2.95, 1.5) + " " + fox.pt(-2.3, 1.55) + " " + fox.pt(-1.8, 1.2)
        + "C" + fox.pt(-1.1, 0.75) + " " + fox.pt(-0.5, 0.55) + " " + fox.pt(0.25, 0.45) + "Z"
      y0: -0.6; y1: 1.6; cBottom: "#bccad4"
    }
    // Fur strands along the brush.
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath {
        strokeColor: fox.sh("#aebdc8"); strokeWidth: Math.max(0.4, fox.u * 0.08); fillColor: "transparent"; capStyle: ShapePath.RoundCap
        PathSvg { path: "M" + fox.pt(-0.6, 0.1) + "Q" + fox.pt(-1.6, -0.1) + " " + fox.pt(-2.3, 0.7) + "M" + fox.pt(-1.0, 0.55) + "Q" + fox.pt(-1.8, 0.6) + " " + fox.pt(-2.4, 1.2) }
      }
    }
  }
  // Body: arched back, deep chest, belly shaded.
  Fur {
    y: fox.crouch * fox.u
    d: "M" + fox.pt(-2.3, -2.2) + "C" + fox.pt(-2.3, -3.0) + " " + fox.pt(-1.0, -3.25) + " " + fox.pt(0.3, -3.05)
      + "C" + fox.pt(1.3, -2.95) + " " + fox.pt(2.0, -3.0) + " " + fox.pt(2.35, -2.5)
      + "C" + fox.pt(2.55, -2.0) + " " + fox.pt(2.3, -1.45) + " " + fox.pt(1.7, -1.35)
      + "C" + fox.pt(0.6, -1.15) + " " + fox.pt(-1.0, -1.2) + " " + fox.pt(-1.9, -1.45)
      + "C" + fox.pt(-2.25, -1.6) + " " + fox.pt(-2.35, -1.9) + " " + fox.pt(-2.3, -2.2) + "Z"
    y0: -3.2; y1: -1.2
  }
  // Soft shadow along the flank.
  Shape {
    y: fox.crouch * fox.u
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: "transparent"; fillColor: fox.sh("#33708899")
      PathSvg { path: "M" + fox.pt(-1.8, -1.6) + "C" + fox.pt(-0.8, -2.1) + " " + fox.pt(0.8, -2.1) + " " + fox.pt(1.7, -1.5) + "C" + fox.pt(0.6, -1.25) + " " + fox.pt(-1.0, -1.3) + " " + fox.pt(-1.8, -1.6) + "Z" }
    }
  }
  // Near legs.
  Repeater {
    model: [{ x: -1.65, o: 0 }, { x: 1.65, o: Math.PI }]
    delegate: Item {
      required property var modelData
      x: modelData.x * fox.u; y: (-1.6 + fox.crouch * 0.5) * fox.u
      rotation: fox.mode === "walk" ? Math.sin(fox.phase + modelData.o) * 26 : fox.mode === "pounce" ? (modelData.x > 0 ? -45 : 45) : 0
      Fur { d: "M" + fox.pt(-0.25, 0) + "L" + fox.pt(0.25, 0) + "L" + fox.pt(0.17, 1.5) + "L" + fox.pt(-0.17, 1.5) + "Z"; cTop: "#ffffff"; cBottom: "#b3c2cd"; y0: 0; y1: 1.6 }
      Rectangle { x: -0.3 * fox.u; y: 1.35 * fox.u; width: 0.68 * fox.u; height: 0.32 * fox.u; radius: height / 2; color: fox.sh("#a3b2bd") }
    }
  }
  // Haunch and shoulder over the tops of the near legs, so the legs grow out
  // of the body rather than sticking on.
  Repeater {
    model: [{ x: -1.65, w: 1.5, h: 1.25 }, { x: 1.55, w: 1.05, h: 1.1 }]
    delegate: Rectangle {
      required property var modelData
      x: (modelData.x - modelData.w / 2) * fox.u
      y: (-2.35 + fox.crouch) * fox.u
      width: modelData.w * fox.u; height: modelData.h * fox.u; radius: height / 2
      border.color: fox.sh("#a9b8c3"); border.width: 0.5
      gradient: Gradient {
        GradientStop { position: 0; color: fox.sh("#ffffff") }
        GradientStop { position: 1; color: fox.sh("#c3d0d9") }
      }
    }
  }
  // Head: neck ruff, skull, tapered muzzle, ears, eye, nose.
  Item {
    x: 2.1 * fox.u; y: (-2.9 + fox.crouch * 1.4) * fox.u
    rotation: fox.mode === "listen" ? 22 : 0
    Fur {
      d: "M" + fox.pt(-0.4, 0.8) + "C" + fox.pt(-0.7, 0.0) + " " + fox.pt(-0.3, -0.9) + " " + fox.pt(0.5, -1.0)
        + "C" + fox.pt(1.0, -1.0) + " " + fox.pt(1.3, -0.7) + " " + fox.pt(1.45, -0.45)
        + "L" + fox.pt(2.05, -0.12) + "C" + fox.pt(2.15, 0.0) + " " + fox.pt(2.05, 0.18) + " " + fox.pt(1.85, 0.2)
        + "L" + fox.pt(1.0, 0.35) + "C" + fox.pt(0.7, 0.7) + " " + fox.pt(0.2, 1.0) + " " + fox.pt(-0.4, 0.8) + "Z"
      y0: -1.0; y1: 1.0; cBottom: "#d2dce3"
    }
    // Ears with a grey inner.
    Repeater {
      model: [{ x: 0.05, s: 0.85, c: "#e6edf1" }, { x: 0.55, s: 1.0, c: "#ffffff" }]
      delegate: Shape {
        required property var modelData
        preferredRendererType: Shape.CurveRenderer
        ShapePath {
          fillColor: fox.sh(modelData.c); strokeColor: fox.sh(fox.line); strokeWidth: Math.max(0.5, fox.u * 0.1); joinStyle: ShapePath.RoundJoin
          PathSvg { path: "M" + fox.pt(modelData.x - 0.3, -0.85) + "Q" + fox.pt(modelData.x - 0.15, -1.75 * modelData.s) + " " + fox.pt(modelData.x + 0.1, -1.6 * modelData.s) + "Q" + fox.pt(modelData.x + 0.35, -1.2) + " " + fox.pt(modelData.x + 0.35, -0.85) + "Z" }
        }
      }
    }
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath { fillColor: fox.sh("#a9b6c0"); strokeColor: "transparent"; PathSvg { path: "M" + fox.pt(0.42, -0.95) + "Q" + fox.pt(0.6, -1.4) + " " + fox.pt(0.68, -1.35) + "Q" + fox.pt(0.75, -1.1) + " " + fox.pt(0.78, -0.92) + "Z" } }
    }
    // Eye, highlight, nose, mouth.
    Rectangle { x: 0.85 * fox.u; y: -0.5 * fox.u; width: 0.42 * fox.u; height: 0.32 * fox.u; radius: height / 2; color: fox.night > 0.5 ? "#c9e86a" : fox.sh("#1e2328"); rotation: -12 } // lit: eye-shine at night
    Rectangle { x: 1.0 * fox.u; y: -0.47 * fox.u; width: Math.max(0.6, 0.12 * fox.u); height: width; radius: width / 2; color: fox.sh("#ffffff") }
    Rectangle { x: 1.88 * fox.u; y: -0.2 * fox.u; width: 0.32 * fox.u; height: 0.28 * fox.u; radius: height / 2; color: fox.sh("#15191c") }
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath { strokeColor: fox.sh("#7b8a96"); strokeWidth: Math.max(0.4, fox.u * 0.07); fillColor: "transparent"; PathSvg { path: "M" + fox.pt(1.9, 0.18) + "Q" + fox.pt(1.5, 0.3) + " " + fox.pt(1.15, 0.22) } }
    }
    // Cheek ruff.
    Shape {
      preferredRendererType: Shape.CurveRenderer
      ShapePath { strokeColor: fox.sh("#b7c5cf"); strokeWidth: Math.max(0.4, fox.u * 0.08); fillColor: "transparent"; PathSvg { path: "M" + fox.pt(0.1, 0.1) + "Q" + fox.pt(0.35, 0.55) + " " + fox.pt(0.7, 0.45) + "M" + fox.pt(-0.1, 0.4) + "Q" + fox.pt(0.15, 0.8) + " " + fox.pt(0.45, 0.75) } }
    }
  }
}
