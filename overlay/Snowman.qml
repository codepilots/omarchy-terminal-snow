// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// A snowman, origin at the bottom: three balls (sized by Village.snowmanBalls
// as it's built and as it melts), coal eyes and buttons, a carrot nose, stick
// arms, a scarf and sometimes a hat.

import QtQuick

Item {
  id: man
  // 0 day .. 1 night: colours blend towards a dark night blue, like the
  // trees and cabins. Lights (torches, eyes, antler bulbs) skip this.
  property real night: 0
  function sh(c) { return man.night > 0.01 ? Qt.tint(c, Qt.rgba(0.04, 0.06, 0.14, 0.58 * man.night)) : c }
  property real ballBottom: 0
  property real ballMiddle: 0
  property real ballHead: 0
  property real u: 3
  property bool hat: false
  property string scarf: "#c0392b"
  property bool done: false
  width: 1; height: 1

  component Ball: Rectangle {
    property real r: 0
    property real cy: 0
    visible: r > 0.5
    x: -r; y: cy - r; width: r * 2; height: r * 2; radius: r
    gradient: Gradient {
      GradientStop { position: 0; color: man.sh("#ffffff") }
      GradientStop { position: 1; color: man.sh("#d6e6f2") }
    }
    border.color: man.sh("#b8cfe0"); border.width: 0.6
  }
  readonly property real midY: -man.ballBottom * 1.8 - man.ballMiddle * 0.85
  readonly property real headY: man.midY - man.ballMiddle * 0.9 - man.ballHead * 0.85

  // Stick arms (behind the middle ball).
  Repeater {
    model: man.ballMiddle > 0 && man.done ? [-1, 1] : []
    delegate: Rectangle {
      required property var modelData
      x: modelData * man.ballMiddle * 0.7; y: man.midY - man.ballMiddle * 0.2
      width: man.u * 2.6; height: Math.max(0.8, man.u * 0.22); color: man.sh("#5d4037")
      transformOrigin: Item.Left
      rotation: modelData < 0 ? 200 : -20
    }
  }
  Ball { r: man.ballBottom; cy: -man.ballBottom * 0.95 }
  Ball { r: man.ballMiddle; cy: man.midY }
  Ball { r: man.ballHead; cy: man.headY }
  // Buttons.
  Repeater {
    model: man.ballMiddle > 0 ? 2 : 0
    delegate: Rectangle {
      required property int index
      width: Math.max(1, man.u * 0.35); height: width; radius: width / 2; color: man.sh("#2d3436")
      x: -width / 2; y: man.midY - man.ballMiddle * 0.3 + index * man.ballMiddle * 0.55
    }
  }
  // Face.
  Item {
    visible: man.ballHead > 0.5
    Rectangle { x: -man.ballHead * 0.45; y: man.headY - man.ballHead * 0.3; width: Math.max(1, man.u * 0.3); height: width; radius: width / 2; color: man.sh("#2d3436") }
    Rectangle { x: man.ballHead * 0.2; y: man.headY - man.ballHead * 0.3; width: Math.max(1, man.u * 0.3); height: width; radius: width / 2; color: man.sh("#2d3436") }
    Rectangle { x: 0; y: man.headY - man.ballHead * 0.02; width: man.ballHead * 0.9; height: Math.max(1, man.u * 0.3); radius: height / 2; color: man.sh("#e67e22") }
  }
  // Scarf.
  Rectangle {
    visible: man.ballHead > 0.5 && man.done
    x: -man.ballMiddle * 0.75; y: man.midY - man.ballMiddle * 0.95
    width: man.ballMiddle * 1.5; height: Math.max(1.2, man.u * 0.55); radius: height / 2; color: man.sh(man.scarf)
  }
  Rectangle {
    visible: man.ballHead > 0.5 && man.done
    x: man.ballMiddle * 0.25; y: man.midY - man.ballMiddle * 0.75
    width: Math.max(1.2, man.u * 0.5); height: man.u * 1.6; radius: width / 2; color: man.sh(man.scarf)
    rotation: -12
  }
  // Top hat.
  Item {
    visible: man.hat && man.ballHead > 0.5 && man.done
    Rectangle { x: -man.ballHead * 1.0; y: man.headY - man.ballHead * 0.95; width: man.ballHead * 2.0; height: Math.max(1, man.u * 0.35); color: man.sh("#2d3436") }
    Rectangle { x: -man.ballHead * 0.65; y: man.headY - man.ballHead * 2.0; width: man.ballHead * 1.3; height: man.ballHead * 1.1; color: man.sh("#2d3436") }
    Rectangle { x: -man.ballHead * 0.65; y: man.headY - man.ballHead * 1.15; width: man.ballHead * 1.3; height: Math.max(0.8, man.u * 0.25); color: man.sh("#c0392b") }
  }
}
