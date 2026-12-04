// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// A penguin, origin at its feet: black back, white front, orange beak and
// feet. Waddles; lies on its belly to slide. Optional knitted hat in one of
// five designs.

import QtQuick

Item {
  id: pg
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return pg.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * pg.night)) : c }
  property real u: 3
  property int facing: 1
  property real phase: 0
  property string mode: "walk"
  property bool hatOn: true
  property int hat: 0
  width: 1; height: 1
  readonly property bool sliding: mode === "slide" || (mode === "fall" && slid) || mode === "dive"
  property bool slid: false
  onModeChanged: if (mode === "slide") slid = true; else if (mode === "idle" || mode === "walk") slid = false
  readonly property var hats: [
    { a: "#c0392b", b: "#fdfefe", bob: "#fdfefe" },
    { a: "#27ae60", b: "#f1c40f", bob: "#c0392b" },
    { a: "#2980b9", b: "#ecf0f1", bob: "#ecf0f1" },
    { a: "#8e44ad", b: "#f39c12", bob: "#f39c12" },
    { a: "#e67e22", b: "#2c3e50", bob: "#fdfefe" }
  ]
  readonly property var hatStyle: hats[Math.max(0, Math.min(4, hat))]
  transform: [
    Scale { origin.x: 0; xScale: pg.facing },
    Rotation {
      origin.x: 0; origin.y: -1.8 * pg.u
      angle: pg.sliding ? 90 : pg.mode === "walk" ? Math.sin(pg.phase) * 8 : pg.mode === "hopout" ? -15 : 0
    }
  ]
  // Feet.
  Rectangle { x: -0.7 * pg.u; y: -0.3 * pg.u; width: 1.5 * pg.u; height: 0.35 * pg.u; radius: height / 2; color: pg.sh("#f39c12") }
  // Body and belly.
  Rectangle { x: -1.1 * pg.u; y: -4.2 * pg.u; width: 2.2 * pg.u; height: 4.0 * pg.u; radius: 1.1 * pg.u; color: pg.sh("#1f2a33") }
  Rectangle { x: -0.4 * pg.u; y: -3.4 * pg.u; width: 1.4 * pg.u; height: 3.1 * pg.u; radius: 0.7 * pg.u; color: pg.sh("#f7f9fa") }
  // Flipper.
  Rectangle {
    x: -0.6 * pg.u; y: -3.0 * pg.u; width: 0.55 * pg.u; height: 1.9 * pg.u; radius: width / 2; color: pg.sh("#141c22")
    transformOrigin: Item.Top
    rotation: pg.sliding ? -60 : pg.mode === "walk" ? 10 + Math.sin(pg.phase) * 15 : 10
  }
  // Eye and beak.
  Rectangle { x: 0.25 * pg.u; y: -3.75 * pg.u; width: Math.max(1, 0.32 * pg.u); height: width; radius: width / 2; color: pg.sh("#fdfefe") }
  Rectangle { x: 0.33 * pg.u; y: -3.7 * pg.u; width: Math.max(0.8, 0.18 * pg.u); height: width; radius: width / 2; color: pg.sh("#111") }
  Rectangle { x: 0.9 * pg.u; y: -3.45 * pg.u; width: 0.75 * pg.u; height: 0.3 * pg.u; radius: height / 2; color: pg.sh("#f39c12") }
  // Knitted hat: band, stripes, bobble (or ear flaps for design 4).
  Item {
    visible: pg.hatOn
    Rectangle { x: -1.05 * pg.u; y: -5.1 * pg.u; width: 2.1 * pg.u; height: 1.2 * pg.u; radius: 0.9 * pg.u; color: pg.sh(pg.hatStyle.a) }
    Rectangle { x: -1.0 * pg.u; y: -4.6 * pg.u; width: 2.0 * pg.u; height: Math.max(0.8, 0.25 * pg.u); color: pg.sh(pg.hatStyle.b) }
    Rectangle { visible: pg.hat !== 2; x: -0.95 * pg.u; y: -4.95 * pg.u; width: 1.9 * pg.u; height: Math.max(0.6, 0.16 * pg.u); color: pg.sh(pg.hatStyle.b); opacity: 0.8 }
    Text { textFormat: Text.PlainText; visible: pg.hat === 2; x: -0.4 * pg.u; y: -5.3 * pg.u; text: "\u2744"; color: pg.sh(pg.hatStyle.b); font.pixelSize: Math.max(6, 0.9 * pg.u) }
    Rectangle { x: -1.05 * pg.u; y: -4.25 * pg.u; width: 2.1 * pg.u; height: 0.4 * pg.u; radius: 0.15 * pg.u; color: pg.sh(pg.hatStyle.b) }
    Rectangle { visible: pg.hat !== 4; x: -0.35 * pg.u; y: -5.65 * pg.u; width: 0.75 * pg.u; height: width; radius: width / 2; color: pg.sh(pg.hatStyle.bob) }
    Rectangle { visible: pg.hat === 4; x: -1.05 * pg.u; y: -4.0 * pg.u; width: 0.45 * pg.u; height: 0.9 * pg.u; radius: 0.2 * pg.u; color: pg.sh(pg.hatStyle.a) }
  }
}
