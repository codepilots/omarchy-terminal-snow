// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// A snowy owl, origin at its feet, facing right, in units of `u` px.
// Perched: an upright, rounded body with dark barring, a folded wing, a big
// round head with a pale facial disc, yellow eyes. Flying: a side view with
// the body level, swept wings beating up and down from the shoulder, and a
// fanned tail. Shaded with gradients so it reads on snow and dark terminals.

import QtQuick
import QtQuick.Shapes

Item {
  id: owl
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return owl.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * owl.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  property string mode: "perch"
  width: 1; height: 1
  readonly property bool flying: mode === "fly"
  readonly property real bob: mode === "hoot" ? Math.abs(Math.sin(phase)) * 0.35 : 0
  // Wingbeat: +1 fully up, -1 fully down.
  readonly property real beat: Math.sin(phase)
  readonly property color line: "#8c9aa6"
  readonly property color bar: "#4b5662"
  function pt(x, y) { return (x * u).toFixed(2) + " " + (y * u).toFixed(2) }
  transform: Scale { origin.x: 0; xScale: owl.facing }

  component Plumage: Shape {
    id: pl
    property string d: ""
    property color c0: "#ffffff"
    property color c1: "#cfd8df"
    property real gx0: 0
    property real gy0: -4
    property real gx1: 0
    property real gy1: 0
    property color stroke: owl.line
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      strokeColor: owl.sh(pl.stroke); strokeWidth: Math.max(0.5, owl.u * 0.1); joinStyle: ShapePath.RoundJoin
      fillGradient: LinearGradient {
        x1: pl.gx0 * owl.u; y1: pl.gy0 * owl.u; x2: pl.gx1 * owl.u; y2: pl.gy1 * owl.u
        GradientStop { position: 0; color: owl.sh(pl.c0) }
        GradientStop { position: 1; color: owl.sh(pl.c1) }
      }
      PathSvg { path: pl.d }
    }
  }
  component Bars: Shape {
    id: bars
    property string d: ""
    preferredRendererType: Shape.CurveRenderer
    ShapePath { strokeColor: owl.sh(owl.bar); strokeWidth: Math.max(0.5, owl.u * 0.13); fillColor: "transparent"; capStyle: ShapePath.RoundCap; PathSvg { path: bars.d } }
  }
  // A wing pointing up from its root at (0, 0); `far` = the one behind.
  component Wing: Item {
    id: wing
    property bool far: false
    scale: 1.3
    transformOrigin: Item.TopLeft
    Plumage {
      d: "M" + owl.pt(-1.1, 0.2) + "C" + owl.pt(-1.6, -1.2) + " " + owl.pt(-1.2, -2.9) + " " + owl.pt(0.2, -4.0)
        + "C" + owl.pt(0.35, -3.5) + " " + owl.pt(0.7, -3.3) + " " + owl.pt(0.75, -3.0)   // primaries
        + "C" + owl.pt(0.95, -2.7) + " " + owl.pt(1.2, -2.5) + " " + owl.pt(1.15, -2.1)
        + "C" + owl.pt(1.35, -1.7) + " " + owl.pt(1.45, -1.3) + " " + owl.pt(1.3, -0.9)
        + "C" + owl.pt(1.4, -0.4) + " " + owl.pt(1.2, 0.1) + " " + owl.pt(0.9, 0.3) + "Z"
      c0: wing.far ? "#dfe6eb" : "#ffffff"; c1: wing.far ? "#aebbc6" : "#d3dce3"
      gx0: -1; gy0: 0; gx1: 1; gy1: -4
    }
    // Barring and feather tips.
    Bars {
      d: "M" + owl.pt(-0.6, -0.6) + "q" + owl.pt(0.3, -0.15) + " " + owl.pt(0.6, 0) + "M" + owl.pt(-0.5, -1.5) + "q" + owl.pt(0.35, -0.15) + " " + owl.pt(0.7, 0)
        + "M" + owl.pt(-0.3, -2.4) + "q" + owl.pt(0.3, -0.15) + " " + owl.pt(0.6, 0) + "M" + owl.pt(0.6, -2.9) + "l" + owl.pt(0.15, -0.2)
        + "M" + owl.pt(0.95, -2.2) + "l" + owl.pt(0.2, -0.15) + "M" + owl.pt(1.1, -1.3) + "l" + owl.pt(0.2, -0.1)
      opacity: wing.far ? 0.5 : 0.85
    }
  }

  // ---- perched / hooting -------------------------------------------------------
  Item {
    visible: !owl.flying
    // Tail tip below the folded wing.
    Plumage { d: "M" + owl.pt(-0.9, -0.6) + "L" + owl.pt(-1.5, 0.1) + "L" + owl.pt(-0.7, 0.05) + "Z"; c1: "#b9c6cf" }
    // Body.
    Plumage {
      d: "M" + owl.pt(0.1, -0.15) + "C" + owl.pt(-1.3, -0.15) + " " + owl.pt(-1.55, -2.0) + " " + owl.pt(-1.15, -3.0)
        + "C" + owl.pt(-0.85, -3.7) + " " + owl.pt(0.9, -3.75) + " " + owl.pt(1.15, -3.0)
        + "C" + owl.pt(1.5, -2.0) + " " + owl.pt(1.35, -0.15) + " " + owl.pt(0.1, -0.15) + "Z"
      gx0: 0.6; gy0: -3.6; gx1: -0.8; gy1: 0; c1: "#c9d3db"
    }
    Bars {
      d: "M" + owl.pt(-0.2, -2.4) + "q" + owl.pt(0.25, 0.15) + " " + owl.pt(0.5, 0) + "M" + owl.pt(0.4, -1.9) + "q" + owl.pt(0.25, 0.15) + " " + owl.pt(0.5, 0)
        + "M" + owl.pt(-0.3, -1.4) + "q" + owl.pt(0.25, 0.15) + " " + owl.pt(0.5, 0) + "M" + owl.pt(0.35, -0.9) + "q" + owl.pt(0.25, 0.15) + " " + owl.pt(0.5, 0)
      opacity: 0.75
    }
    // Folded wing.
    Plumage {
      d: "M" + owl.pt(-1.05, -2.9) + "C" + owl.pt(-0.2, -3.0) + " " + owl.pt(0.15, -2.0) + " " + owl.pt(-0.1, -0.9)
        + "C" + owl.pt(-0.3, -0.5) + " " + owl.pt(-0.8, -0.35) + " " + owl.pt(-1.25, -0.55)
        + "C" + owl.pt(-1.6, -1.4) + " " + owl.pt(-1.5, -2.4) + " " + owl.pt(-1.05, -2.9) + "Z"
      c0: "#eef2f5"; c1: "#aab8c3"; gx0: -0.4; gy0: -3; gx1: -1.2; gy1: -0.5
    }
    Bars {
      d: "M" + owl.pt(-1.1, -2.3) + "q" + owl.pt(0.3, -0.1) + " " + owl.pt(0.6, 0.05) + "M" + owl.pt(-1.25, -1.7) + "q" + owl.pt(0.35, -0.1) + " " + owl.pt(0.7, 0.05)
        + "M" + owl.pt(-1.25, -1.1) + "q" + owl.pt(0.35, -0.1) + " " + owl.pt(0.65, 0.05)
    }
    // Feathered feet with dark talons.
    Repeater {
      model: [-0.35, 0.3]
      delegate: Item {
        required property var modelData
        Rectangle { x: (modelData - 0.3) * owl.u; y: -0.4 * owl.u; width: 0.65 * owl.u; height: 0.42 * owl.u; radius: height / 2; color: owl.sh("#f4f7f9"); border.color: owl.sh(owl.line); border.width: 0.5 }
        Rectangle { x: (modelData + 0.25) * owl.u; y: -0.12 * owl.u; width: Math.max(0.6, 0.15 * owl.u); height: Math.max(0.6, 0.15 * owl.u); radius: width / 2; color: owl.sh("#2b2f33") }
      }
    }
    // Head (bobs when hooting).
    Item {
      y: -owl.bob * owl.u
      Plumage {
        d: "M" + owl.pt(0.1, -2.95) + "C" + owl.pt(-1.2, -2.95) + " " + owl.pt(-1.3, -5.15) + " " + owl.pt(0.1, -5.15)
          + "C" + owl.pt(1.45, -5.15) + " " + owl.pt(1.45, -2.95) + " " + owl.pt(0.1, -2.95) + "Z"
        gx0: 0.5; gy0: -5.1; gx1: -0.6; gy1: -3; c1: "#d6dee4"
      }
      // Facial disc, a little whiter, toward the front.
      Rectangle { x: -0.25 * owl.u; y: -4.75 * owl.u; width: 1.5 * owl.u; height: 1.45 * owl.u; radius: width / 2; color: owl.sh("#ffffff"); opacity: 0.9 }
      // Crown flecks.
      Bars { d: "M" + owl.pt(-0.6, -4.7) + "l" + owl.pt(0.15, -0.05) + "M" + owl.pt(-0.2, -4.95) + "l" + owl.pt(0.15, -0.05) + "M" + owl.pt(-0.85, -4.2) + "l" + owl.pt(0.12, -0.05); opacity: 0.6 }
      // Eyes: yellow iris, black pupil, highlight, a heavy brow.
      Repeater {
        model: [0.05, 0.72]
        delegate: Item {
          required property var modelData
          x: modelData * owl.u; y: -4.35 * owl.u
          Rectangle { width: 0.5 * owl.u; height: owl.mode === "hoot" ? 0.32 * owl.u : 0.48 * owl.u; radius: width / 2; color: "#f4c20d"; border.color: owl.sh("#7a5a00"); border.width: 0.5 }
          Rectangle { x: 0.13 * owl.u; y: 0.1 * owl.u; width: 0.26 * owl.u; height: owl.mode === "hoot" ? 0.15 * owl.u : 0.26 * owl.u; radius: width / 2; color: owl.sh("#111") }
          Rectangle { visible: owl.night > 0.4; x: -0.25 * owl.u; y: -0.27 * owl.u; width: 1.0 * owl.u; height: width; radius: width / 2; color: "#f4c20d"; opacity: 0.22 * owl.night } // lit: eye glow
          Rectangle { x: 0.25 * owl.u; y: 0.12 * owl.u; width: Math.max(0.5, 0.09 * owl.u); height: width; radius: width / 2; color: "#fff" }
          Rectangle { x: -0.05 * owl.u; y: -0.1 * owl.u; width: 0.6 * owl.u; height: Math.max(0.6, 0.12 * owl.u); radius: height / 2; color: owl.sh("#c3ced6") }
        }
      }
      // Beak, mostly hidden in feathers.
      Plumage { d: "M" + owl.pt(0.55, -3.85) + "Q" + owl.pt(0.75, -3.9) + " " + owl.pt(0.8, -3.6) + "Q" + owl.pt(0.7, -3.45) + " " + owl.pt(0.6, -3.55) + "Z"; c0: "#4a4f55"; c1: "#1d2024"; stroke: "transparent" }
    }
  }

  // ---- flying: side view, body level, wings beating ---------------------------
  Item {
    visible: owl.flying
    y: -2.2 * owl.u - owl.beat * 0.15 * owl.u   // the body lifts a touch on the downstroke
    // Far wing (behind the body, in shade).
    Wing { far: true; x: 0.45 * owl.u; y: -0.55 * owl.u; transform: Scale { origin.y: 0; yScale: 0.15 + owl.beat * 0.85 } }
    // Fanned tail.
    Plumage {
      d: "M" + owl.pt(-1.3, -0.25) + "C" + owl.pt(-2.2, -0.5) + " " + owl.pt(-2.7, -0.2) + " " + owl.pt(-2.75, 0.15)
        + "C" + owl.pt(-2.6, 0.45) + " " + owl.pt(-2.0, 0.5) + " " + owl.pt(-1.3, 0.35) + "Z"
      gx0: -1.3; gy0: 0; gx1: -2.7; gy1: 0; c1: "#bcc8d1"
    }
    Bars { d: "M" + owl.pt(-2.0, -0.2) + "l" + owl.pt(0, 0.5) + "M" + owl.pt(-2.4, -0.15) + "l" + owl.pt(0, 0.5); opacity: 0.6 }
    // Body: a level, rounded torpedo with a shaded belly.
    Plumage {
      d: "M" + owl.pt(-1.6, -0.1) + "C" + owl.pt(-1.4, -0.75) + " " + owl.pt(0.2, -0.95) + " " + owl.pt(1.1, -0.75)
        + "C" + owl.pt(1.6, -0.6) + " " + owl.pt(1.75, 0.3) + " " + owl.pt(1.2, 0.55)
        + "C" + owl.pt(0.2, 0.85) + " " + owl.pt(-1.2, 0.6) + " " + owl.pt(-1.6, -0.1) + "Z"
      gx0: 0; gy0: -0.9; gx1: 0; gy1: 0.8; c1: "#c3cdd6"
    }
    Bars { d: "M" + owl.pt(-0.6, 0.15) + "q" + owl.pt(0.25, 0.12) + " " + owl.pt(0.5, 0) + "M" + owl.pt(0.2, 0.3) + "q" + owl.pt(0.25, 0.12) + " " + owl.pt(0.5, 0); opacity: 0.7 }
    // Feet tucked under.
    Rectangle { x: -0.4 * owl.u; y: 0.45 * owl.u; width: 0.9 * owl.u; height: 0.35 * owl.u; radius: height / 2; color: owl.sh("#eef2f5"); border.color: owl.sh(owl.line); border.width: 0.5 }
    // Head, looking ahead.
    Plumage {
      d: "M" + owl.pt(1.0, -0.2) + "C" + owl.pt(0.9, -1.35) + " " + owl.pt(2.6, -1.4) + " " + owl.pt(2.65, -0.35)
        + "C" + owl.pt(2.7, 0.55) + " " + owl.pt(1.1, 0.7) + " " + owl.pt(1.0, -0.2) + "Z"
      gx0: 2.2; gy0: -1.2; gx1: 1.1; gy1: 0.5; c1: "#d6dee4"
    }
    Rectangle { x: 1.95 * owl.u; y: -0.72 * owl.u; width: 0.42 * owl.u; height: 0.4 * owl.u; radius: width / 2; color: owl.sh("#f4c20d"); border.color: owl.sh("#7a5a00"); border.width: 0.5 }
    Rectangle { x: 2.1 * owl.u; y: -0.63 * owl.u; width: 0.22 * owl.u; height: 0.22 * owl.u; radius: width / 2; color: owl.sh("#111") }
    Plumage { d: "M" + owl.pt(2.55, -0.35) + "Q" + owl.pt(2.85, -0.3) + " " + owl.pt(2.8, 0.0) + "Q" + owl.pt(2.65, 0.05) + " " + owl.pt(2.55, -0.05) + "Z"; c0: "#4a4f55"; c1: "#1d2024"; stroke: "transparent" }
    // Near wing, over the body.
    Wing { x: 0.25 * owl.u; y: -0.5 * owl.u; transform: Scale { origin.y: 0; yScale: 0.1 + owl.beat * 0.9 } }
  }
}
