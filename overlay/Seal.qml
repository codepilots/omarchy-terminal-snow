// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// A seal at a breathing hole, origin at the ice line over the hole: its head
// rises out of the water (`rise` 0..1), looks about, or it hauls out to lie
// on the ice beside the hole.

import QtQuick

Item {
  id: seal
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return seal.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * seal.night)) : c }
  property real u: 3
  property int facing: 1
  property real rise: 0
  property string mode: "under"
  width: 1; height: 1
  readonly property color fur: "#7f8c99"
  readonly property color dark: "#5d6873"
  // The hole: dark water in the ice.
  Rectangle { x: -1.6 * seal.u; y: -0.45 * seal.u; width: 3.2 * seal.u; height: 0.9 * seal.u; radius: height / 2; color: seal.sh("#1d3b52"); border.color: seal.sh("#9fd3f0"); border.width: 0.6 }
  // Head coming up out of the water.
  Item {
    visible: seal.mode !== "rest" && seal.rise > 0.02
    clip: true
    x: -2 * seal.u; y: -4 * seal.u; width: 4 * seal.u; height: 4 * seal.u
    Item {
      x: 2 * seal.u; y: 4 * seal.u + (1 - seal.rise) * 2.6 * seal.u
      transform: Scale { origin.x: 0; xScale: seal.facing }
      Rectangle { x: -0.9 * seal.u; y: -2.6 * seal.u; width: 1.8 * seal.u; height: 2.6 * seal.u; radius: 0.9 * seal.u; color: seal.sh(seal.fur) }
      Rectangle { x: 0.1 * seal.u; y: -2.15 * seal.u; width: Math.max(1, 0.38 * seal.u); height: width; radius: width / 2; color: seal.sh("#111") }
      Rectangle { x: -0.5 * seal.u; y: -2.15 * seal.u; width: Math.max(1, 0.38 * seal.u); height: width; radius: width / 2; color: seal.sh("#111") }
      Rectangle { x: 0.45 * seal.u; y: -1.6 * seal.u; width: 0.6 * seal.u; height: 0.4 * seal.u; radius: height / 2; color: seal.sh(seal.dark) }
      Rectangle { x: 0.6 * seal.u; y: -1.45 * seal.u; width: 0.9 * seal.u; height: Math.max(0.5, 0.06 * seal.u); color: seal.sh("#ecf0f1"); rotation: -8 }
      Rectangle { x: 0.6 * seal.u; y: -1.3 * seal.u; width: 0.9 * seal.u; height: Math.max(0.5, 0.06 * seal.u); color: seal.sh("#ecf0f1"); rotation: 8 }
    }
  }
  // Resting on the ice beside the hole.
  Item {
    visible: seal.mode === "rest"
    x: 2.2 * seal.u * seal.facing
    transform: Scale { origin.x: 0; xScale: seal.facing }
    Rectangle { x: -2.6 * seal.u; y: -1.5 * seal.u; width: 5.2 * seal.u; height: 1.5 * seal.u; radius: 0.75 * seal.u; color: seal.sh(seal.fur) }
    Rectangle { x: 1.8 * seal.u; y: -2.1 * seal.u; width: 1.5 * seal.u; height: 1.4 * seal.u; radius: 0.7 * seal.u; color: seal.sh(seal.fur) }
    Rectangle { x: 2.6 * seal.u; y: -1.75 * seal.u; width: Math.max(1, 0.32 * seal.u); height: width; radius: width / 2; color: seal.sh("#111") }
    Rectangle { x: -3.1 * seal.u; y: -0.8 * seal.u; width: 0.9 * seal.u; height: 0.6 * seal.u; radius: 0.3 * seal.u; color: seal.sh(seal.dark); rotation: -20 }
  }
}
