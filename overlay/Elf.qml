// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// One elf, origin at its feet: green tunic, belt, pointy hat with a bobble,
// sometimes carrying a present. Units of `u` px, facing right.

import QtQuick
import QtQuick.Shapes

Item {
  id: elf
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return elf.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * elf.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  property string mode: "idle"
  property string hat: "#c0392b"
  property string present: ""
  property real spin: 0          // degrees (flips, lying down)
  property string pose: ""       // up, feed, carry, pack, sweep, brace, bow, climb, tuck, lie, angel, kneel, skate, walking
  property string bubble: ""     // speech bubble text
  property bool skates: false
  property string food: "carrot"
  property bool sledgeOn: false   // sitting on a sledge   // what it holds out when feeding: carrot or fish
  readonly property bool walking: mode === "walk" || pose === "walking" || pose === "carry" || pose === "skate"
  readonly property bool lying: pose === "lie" || pose === "angel"
  // After dark, an elf with its hands free carries a burning torch.
  readonly property bool torch: elf.night > 0.45 && elf.pose === "" && elf.present === "" && elf.mode !== "sing" && !elf.sledgeOn
  property real flick: 0
  NumberAnimation on flick { running: elf.torch && elf.visible && elf.opacity > 0; from: 0; to: 6.283; duration: 900; loops: Animation.Infinite }

  width: 1
  height: 1
  // Mirror first, then turn: sway to music and lie down about the feet,
  // flip about the middle of the body.
  transform: [
    Scale { origin.x: 0; xScale: elf.facing },
    Rotation {
      origin.x: 0
      origin.y: elf.lying || elf.mode === "sing" || elf.sledgeOn ? 0 : -3 * elf.u
      angle: elf.spin + (elf.mode === "sing" ? Math.sin(elf.phase) * 6 : 0)
    }
  ]

  // Arm angle (degrees from hanging straight down; negative = forward).
  function armAngle(front) {
    var s = Math.sin(elf.phase), p = elf.pose
    if (p === "up" || p === "brace") return -165 + (front ? 0 : 10)
    if (p === "feed") return front ? -85 : 15
    if (p === "look") return front ? -150 : 10   // hand shading the eyes
    if (p === "sit") return front ? -40 : -20     // holding the sledge's rope
    if (p === "carry") return -75
    if (p === "pack") return -55 + s * 22 * (front ? 1 : -1)
    if (p === "sweep") return -35 + s * 30
    if (p === "bow") return 25
    if (p === "climb") return -150 + s * 22 * (front ? 1 : -1)
    if (p === "tuck") return -100
    if (p === "angel") return -95 + s * 55
    if (p === "kneel") return -45
    if (p === "skate") return front ? -50 + s * 10 : 55 - s * 10
    if (elf.present !== "" || elf.mode === "sing") return -70
    if (elf.torch && front) return -62 + (elf.walking ? s * 6 : 0)   // torch held up and forward
    return elf.walking ? s * 25 * (front ? 1 : -1) : (front ? -8 : 8)
  }
  component Arm: Item {
    id: arm
    property bool front: true
    x: 0.0; y: -3.35 * elf.u
    rotation: elf.armAngle(arm.front)
    Rectangle { x: -0.28 * elf.u; width: 0.56 * elf.u; height: 1.55 * elf.u; radius: width / 2; color: elf.sh(arm.front ? "#27ae60" : "#1e8449") }
    Rectangle { x: -0.3 * elf.u; y: 1.35 * elf.u; width: 0.6 * elf.u; height: width; radius: width / 2; color: elf.sh("#f2c9a0") }
    // A carrot for a reindeer.
    Rectangle { visible: arm.front && elf.pose === "feed" && elf.food !== "fish"; x: -0.15 * elf.u; y: 1.7 * elf.u; width: 0.4 * elf.u; height: 1.2 * elf.u; radius: width / 2; color: elf.sh("#e67e22") }
    Rectangle { visible: arm.front && elf.pose === "feed" && elf.food !== "fish"; x: -0.2 * elf.u; y: 1.5 * elf.u; width: 0.5 * elf.u; height: 0.35 * elf.u; color: elf.sh("#27ae60") }
    // A fish, held by the tail, for foxes and penguins.
    Item {
      visible: arm.front && elf.pose === "feed" && elf.food === "fish"
      Rectangle { x: -0.3 * elf.u; y: 1.65 * elf.u; width: 0.6 * elf.u; height: 1.5 * elf.u; radius: width / 2; color: elf.sh("#7fa3b8"); border.color: elf.sh("#4f7287"); border.width: 0.5 }
      Rectangle { x: -0.35 * elf.u; y: 1.45 * elf.u; width: 0.7 * elf.u; height: 0.32 * elf.u; radius: height / 2; color: elf.sh("#4f7287") }
      Rectangle { x: 0.02 * elf.u; y: 2.7 * elf.u; width: Math.max(0.6, 0.14 * elf.u); height: width; radius: width / 2; color: elf.sh("#1b1b1b") }
    }
    // A torch, kept upright whatever the arm is doing. The flame and its glow
    // are lights, so they aren't darkened at night.
    Item {
      visible: arm.front && elf.torch
      x: 0; y: 1.55 * elf.u
      rotation: -arm.rotation
      Rectangle { x: -0.13 * elf.u; y: -2.3 * elf.u; width: 0.26 * elf.u; height: 2.6 * elf.u; radius: width / 2; color: elf.sh("#6e4a2a") }
      Rectangle { x: -0.2 * elf.u; y: -2.45 * elf.u; width: 0.4 * elf.u; height: 0.35 * elf.u; radius: 0.08 * elf.u; color: elf.sh("#3b2a1c") }
      Shape { // lit: a soft glow round the flame
        id: glow
        readonly property real r: (3.4 + 0.25 * Math.sin(elf.flick * 2)) * elf.u
        x: -r; y: -2.9 * elf.u - r; width: 2 * r; height: 2 * r
        opacity: elf.night
        ShapePath {
          strokeColor: "transparent"
          fillGradient: RadialGradient {
            centerX: glow.r; centerY: glow.r; centerRadius: glow.r; focalX: glow.r; focalY: glow.r
            GradientStop { position: 0; color: "#55ffb347" }
            GradientStop { position: 0.45; color: "#22ff9a3c" }
            GradientStop { position: 1; color: "#00ff9a3c" }
          }
          PathAngleArc { centerX: glow.r; centerY: glow.r; radiusX: glow.r; radiusY: glow.r; startAngle: 0; sweepAngle: 360 }
        }
      }
      Rectangle { // lit: outer flame
        x: -0.38 * elf.u + Math.sin(elf.flick) * 0.06 * elf.u; y: -3.55 * elf.u
        width: 0.76 * elf.u; height: (1.15 + 0.15 * Math.sin(elf.flick * 3)) * elf.u; radius: width / 2
        color: "#ff7b1c"
      }
      Rectangle { // lit: inner flame
        x: -0.2 * elf.u; y: -3.15 * elf.u + Math.cos(elf.flick * 2) * 0.05 * elf.u
        width: 0.4 * elf.u; height: 0.65 * elf.u; radius: width / 2
        color: "#ffe37a"
      }
    }
    // A broom.
    Item {
      visible: arm.front && elf.pose === "sweep"
      Rectangle { x: -0.12 * elf.u; y: 1.3 * elf.u; width: 0.25 * elf.u; height: 3.2 * elf.u; color: elf.sh("#8e5b2e") }
      Rectangle { x: -0.6 * elf.u; y: 4.3 * elf.u; width: 1.2 * elf.u; height: 0.9 * elf.u; radius: 0.2 * elf.u; color: elf.sh("#d4a84b") }
    }
  }

  Arm { front: false }

  // A wooden sledge: slats on curled runners.
  Item {
    visible: elf.sledgeOn
    Rectangle { x: -1.6 * elf.u; y: -0.75 * elf.u; width: 3.4 * elf.u; height: 0.45 * elf.u; radius: 0.15 * elf.u; color: elf.sh("#a0522d"); border.color: elf.sh("#6e3a1a"); border.width: 0.5 }
    Rectangle { x: -1.5 * elf.u; y: -0.25 * elf.u; width: 3.0 * elf.u; height: Math.max(0.8, 0.2 * elf.u); color: elf.sh("#c0392b") }
    Rectangle { x: 1.3 * elf.u; y: -0.75 * elf.u; width: 0.6 * elf.u; height: 0.7 * elf.u; radius: 0.3 * elf.u; color: "transparent"; border.color: elf.sh("#c0392b"); border.width: Math.max(0.8, 0.2 * elf.u) }
  }

  // Legs.
  Repeater {
    model: [0, Math.PI]
    delegate: Rectangle {
      required property var modelData
      width: Math.max(1, 0.55 * elf.u); height: 1.6 * elf.u; radius: width / 2
      color: elf.sh("#2c3e50")
      x: -0.35 * elf.u + (modelData ? 0.4 * elf.u : 0) - width / 2
      y: -1.6 * elf.u
      transformOrigin: Item.Top
      rotation: elf.pose === "sit" ? -80
        : elf.pose === "kneel" ? (modelData ? -70 : 0)
        : elf.pose === "tuck" ? -80
        : elf.pose === "angel" ? (modelData ? 1 : -1) * (15 + Math.sin(elf.phase) * 20)
        : elf.pose === "skate" ? Math.sin(elf.phase + modelData) * 35
        : elf.walking ? Math.sin(elf.phase + modelData) * 28 : 0
    }
  }
  // Pointy shoes, and skate blades when on the ice.
  Rectangle { x: -0.9 * elf.u; y: -0.35 * elf.u; width: 1.0 * elf.u; height: 0.4 * elf.u; radius: height / 2; color: elf.sh("#5b3a1e") }
  Rectangle { visible: elf.skates; x: -1.0 * elf.u; y: -0.05 * elf.u; width: 1.6 * elf.u; height: Math.max(0.8, 0.18 * elf.u); color: elf.sh("#d5dbdf") }
  // Tunic, belt.
  Rectangle { x: -1.0 * elf.u; y: -3.6 * elf.u; width: 2.0 * elf.u; height: 2.2 * elf.u; radius: 0.6 * elf.u; color: elf.sh("#27ae60") }
  Rectangle { x: -1.0 * elf.u; y: -2.3 * elf.u; width: 2.0 * elf.u; height: 0.35 * elf.u; color: elf.sh("#3b2414") }
  // Head and ear.
  Rectangle { x: -0.75 * elf.u; y: -5.0 * elf.u; width: 1.5 * elf.u; height: 1.5 * elf.u; radius: width / 2; color: elf.sh("#f2c9a0") }
  Rectangle { x: -1.05 * elf.u; y: -4.55 * elf.u; width: 0.5 * elf.u; height: 0.3 * elf.u; radius: height / 2; color: elf.sh("#f2c9a0"); rotation: -25 }
  // Hat with a drooping tip and bobble.
  Shape {
    preferredRendererType: Shape.CurveRenderer
    ShapePath {
      fillColor: elf.sh(elf.hat)
      strokeColor: "transparent"
      PathSvg {
        path: {
          var u = elf.u
          function p(x, y) { return (x * u).toFixed(1) + " " + (y * u).toFixed(1) }
          return "M" + p(-0.9, -4.6) + "Q" + p(-0.3, -6.9) + " " + p(1.3, -6.3) + "Q" + p(0.4, -5.9) + " " + p(0.9, -4.6) + "Z"
        }
      }
    }
  }
  Rectangle { x: -0.95 * elf.u; y: -4.8 * elf.u; width: 1.9 * elf.u; height: 0.4 * elf.u; radius: height / 2; color: elf.sh("#ecf0f1") }
  Rectangle { x: 1.05 * elf.u; y: -6.55 * elf.u; width: 0.55 * elf.u; height: width; radius: width / 2; color: elf.sh("#ecf0f1") }

  // Singing: an open mouth that moves with the tune, and a carol book.
  Rectangle {
    visible: elf.mode === "sing"
    x: 0.25 * elf.u; y: -4.35 * elf.u
    width: 0.38 * elf.u
    height: (0.14 + 0.24 * Math.abs(Math.sin(elf.phase * 2.3))) * elf.u
    radius: width / 2
    color: elf.sh("#6b1d1d")
  }
  Item {
    visible: elf.mode === "sing"
    x: 0.55 * elf.u
    y: -3.55 * elf.u
    rotation: -12
    Rectangle { width: 1.5 * elf.u; height: 1.05 * elf.u; color: elf.sh("#a93226"); radius: 0.12 * elf.u }
    Rectangle { x: 0.12 * elf.u; y: 0.1 * elf.u; width: 1.26 * elf.u; height: 0.8 * elf.u; color: elf.sh("#fdf2e9") }
    Rectangle { x: 0.74 * elf.u; y: 0.1 * elf.u; width: Math.max(0.6, 0.05 * elf.u); height: 0.8 * elf.u; color: elf.sh("#c9b8a6") }
  }

  // A present held in front.
  Item {
    visible: elf.present !== ""
    x: 0.7 * elf.u
    y: -3.3 * elf.u
    Rectangle { width: 1.4 * elf.u; height: 1.2 * elf.u; color: elf.sh(elf.present || "#e74c3c"); radius: 0.15 * elf.u }
    Rectangle { x: 0.55 * elf.u; width: 0.3 * elf.u; height: 1.2 * elf.u; color: elf.sh("#fdfefe") }
    Rectangle { y: 0.45 * elf.u; width: 1.4 * elf.u; height: 0.3 * elf.u; color: elf.sh("#fdfefe") }
  }

  Arm { front: true }

  // Speech bubble, kept readable whichever way the elf faces.
  Item {
    visible: elf.bubble !== ""
    y: -7.6 * elf.u
    transform: Scale { origin.x: 0; xScale: elf.facing }
    Rectangle {
      id: bubbleBox
      x: -width * 0.25
      y: -height
      width: bubbleText.implicitWidth + 10
      height: bubbleText.implicitHeight + 6
      radius: 6
      color: "#fdfefe"
      border.color: "#7f8c8d"
      border.width: 1
      Text {
        id: bubbleText
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: elf.bubble
        color: "#2c3e50"
        font.pixelSize: Math.max(10, elf.u * 3.4)
        font.italic: true
      }
    }
    Rectangle { x: 2; y: -2; width: 6; height: 6; rotation: 45; color: "#fdfefe"; border.color: "#7f8c8d"; border.width: 1; z: -1 }
  }
}
