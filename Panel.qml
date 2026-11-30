// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Terminal Snow bar button and settings panel. Left click opens the panel,
// right click toggles snow. Settings are saved to this widget's shell.json
// entry (bar.shell.updateEntryInline), which flows back in as `settings`
// and on to the service and the overlay. The snow itself runs in its own
// process (overlay/), started by Service.qml.

import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "overlay/Model.js" as Model

Panel {
  id: root
  moduleName: "io.github.codepilots.terminal-snow"
  // The service owns the io.github.codepilots.terminal-snow target; the panel has its own:
  // omarchy-shell io.github.codepilots.terminal-snow-settings toggle
  ipcTarget: "io.github.codepilots.terminal-snow-settings"

  readonly property var service: bar && bar.shell && typeof bar.shell.serviceFor === "function"
    ? bar.shell.serviceFor(moduleName) : null
  readonly property bool snowing: !!service && service.snowing
  readonly property string level: service ? service.level : "flurry"

  // The effective settings, validated the same way the overlay reads them.
  readonly property var cfg: Model.buildConfig(root.settings, root.service ? root.service.themeRgb : null)
  readonly property string settleColourText: typeof root.setting("settleColour", "foreground") === "string"
    ? root.setting("settleColour", "foreground") : "foreground"

  function push() { if (service) service.configure(root.settings) }
  onServiceChanged: push()
  onSettingsChanged: push()

  // Write one setting into this widget's shell.json entry. Slider drags are
  // coalesced so the file isn't rewritten on every pixel.
  property string page: "snow"
  property var pending: ({})
  function save(key, value) {
    var p = root.pending
    p[key] = value
    root.pending = p
    saveTimer.restart()
  }
  Timer {
    id: saveTimer
    interval: 250
    onTriggered: {
      var next = {}
      var cur = root.settings || {}
      for (var k in cur) if (k !== "id") next[k] = cur[k]
      for (var j in root.pending) next[j] = root.pending[j]
      root.pending = ({})
      if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function")
        root.bar.shell.updateEntryInline(root.moduleName, next)
    }
  }

  // Scriptable settings, through the same save path as the panel:
  //   omarchy-shell io.github.codepilots.terminal-snow-config set windStrength 40
  //   omarchy-shell io.github.codepilots.terminal-snow-config get
  property var pageH: ({})
  readonly property var settingKeys: ["terminalClasses", "flakeScale", "settle", "settleColour", "settleTolerance",
    "settleSeconds", "settleOnBottom", "driftHeight", "windDirection", "windStrength", "gusts",
    "blower", "blowerRadius", "blowerStrength", "thud", "thudVolume", "avalanches", "trees", "treeStyle", "treeCount", "treeSize", "treeLights",
    "reindeer", "reindeerCount", "reindeerSize", "rudolph", "mossCount",
    "village", "villageHouses", "elves", "villageSmoke", "carols", "carolMinutes", "carolVolume", "album", "albumVolume",
    "steadySeconds", "reindeerJump", "reindeerSounds", "ice", "iceMinutes", "icicles", "iciclesTop", "icicleLength", "fairyLights", "lightsDistance", "explorers", "terminalReactions", "snowballs", "sledging", "footprints", "weather", "dayNight", "latitude", "christmas", "snowFullscreen", "whileTyping", "animationRate", "refreshRate", "elfChat", "elfFriends", "elfGym", "snowmen", "snowAngels", "sweeping", "feedReindeer", "ladders", "skating", "santa", "santaMinutes", "foxes", "foxCount", "owls", "owlCount", "penguins", "penguinCount", "penguinHats", "seals", "animalVolume"]
  ShellIpc {
    target: "io.github.codepilots.terminal-snow-config"
    function set(key: string, value: string): string {
      if (root.settingKeys.indexOf(key) < 0) return "unknown setting: " + key
      var v = value === "true" ? true : value === "false" ? false
        : /^-?[0-9]+(\.[0-9]+)?$/.test(value) ? Number(value) : String(value).slice(0, 1024)
      root.save(key, v)
      return "ok"
    }
    function get(): string { return JSON.stringify(root.cfg) }
    // Layout check: each page's natural height vs the room the panel has.
    function heights(): string {
      return JSON.stringify({ room: panel.availableCardHeight, cap: Style.space(980), width: panel.contentWidth,
        inset: panel.verticalContentInset, total: panel.loadedContentHeight, pages: root.pageH })
    }
    // Look for phones to send the album to (results appear on the Album tab).
    function phones(): string { root.findPhones(); return root.phoneSearching ? "searching" : "busy" }
    function page(name: string): string {
      if (["snow", "drifts", "extras", "village", "album", "animals", "windows"].indexOf(name) < 0) return "pages: snow drifts extras village album animals windows"
      root.page = name
      root.open()
      return "ok"
    }
  }

  // ---- the village album (downloaded on request, see album/get-album.sh) ----
  readonly property color fg: root.bar ? root.bar.foreground : Commons.Color.foreground
  readonly property bool albumOn: !!root.service && root.service.albumActive
  readonly property string albumArt: root.albumOn && root.service.albumPos >= 0 && root.service.albumPos < root.service.albumList.length
    ? root.service.albumList[root.service.albumPos].art : ""
  // ---- send the album to a phone (album/send-to-phone.py) ----
  readonly property string phoneScript: String(Qt.resolvedUrl("album/send-to-phone.py")).replace(/^file:\/\//, "")
  property var phones: []
  property bool phoneSearching: false
  property bool phoneSearched: false
  property string phoneSending: ""      // id of the phone being sent to
  property string phoneStatus: ""
  function findPhones() {
    if (root.phoneSearching || root.phoneSending !== "") return
    root.phones = []
    root.phoneStatus = ""
    root.phoneSearching = true
    phoneList.running = true
  }
  function sendToPhone(phone) {
    if (root.phoneSending !== "" || !phone) return
    root.phoneSending = phone.id
    root.phoneStatus = strings.t("panel.phoneStarting").replace("%1", phone.name)
    phoneSend.command = ["python3", root.phoneScript, "send", phone.id]
    phoneSend.running = true
  }
  function phoneLine(line) {
    var m
    try { m = JSON.parse(line) } catch (e) { return null }
    return m && typeof m === "object" ? m : null
  }
  Process {
    id: phoneList
    command: ["python3", root.phoneScript, "list"]
    stdout: SplitParser {
      onRead: function(line) {
        var m = root.phoneLine(line)
        if (!m) return
        if (m.error) { root.phoneStatus = String(m.error); return }
        if (m.id && (m.type === "mobile" || m.kind === "usb")) root.phones = root.phones.concat([m])
      }
    }
    onExited: {
      root.phoneSearching = false
      root.phoneSearched = true
      if (root.phones.length === 0 && root.phoneStatus === "") root.phoneStatus = strings.t("panel.phoneNone")
    }
  }
  Process {
    id: phoneSend
    stdout: SplitParser {
      onRead: function(line) {
        var m = root.phoneLine(line)
        if (!m) return
        if (m.error) root.phoneStatus = strings.t("panel.phoneFailed") + " " + String(m.error)
        else if (m.status === "waiting") root.phoneStatus = strings.t("panel.phoneAccept")
        else if (m.progress) root.phoneStatus = strings.t("panel.phoneProgress").replace("%1", m.progress).replace("%2", m.of)
        else if (m.done) root.phoneStatus = m.where ? strings.t("panel.phoneDoneUsb").replace("%1", m.where) : strings.t("panel.phoneDone")
      }
    }
    onExited: function(code) {
      if (code !== 0 && root.phoneStatus.indexOf(strings.t("panel.phoneFailed")) !== 0) root.phoneStatus = strings.t("panel.phoneStopped")
      root.phoneSending = ""
    }
  }

  readonly property string albumScript: String(Qt.resolvedUrl("album/get-album.sh")).replace(/^file:\/\//, "")
  property bool albumReady: false
  property bool albumBusy: false
  property string albumError: ""
  function getAlbum() {
    if (root.albumBusy) return
    root.albumBusy = true
    root.albumError = ""
    albumGet.running = true
  }
  readonly property string albumDir: (Quickshell.env("XDG_DATA_HOME") || Quickshell.env("HOME") + "/.local/share") + "/terminal-snow/album"
  FileView {
    id: albumFile
    path: root.albumDir + "/album.json"
    watchChanges: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.albumReady = Model.albumTracks(albumFile.text()).length > 0
    onLoadFailed: root.albumReady = false
  }
  Process {
    id: albumGet
    command: ["sh", root.albumScript]
    stderr: StdioCollector { id: albumErr }
    onExited: function(code) {
      root.albumBusy = false
      root.albumError = code === 0 ? "" : (albumErr.text.trim().split("\n").pop() || "download failed").slice(0, 200)
      albumFile.reload()
    }
  }

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  BarIconButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: "\uf2dc" // Font Awesome snowflake
    opacity: root.snowing ? 1 : 0.45
    slotSize: Style.bar.iconSlot
    tooltipText: root.opened ? "" : (root.snowing
      ? strings.t("bar.on").arg(strings.t("level." + root.level))
      : strings.t("bar.off"))
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) { if (root.service) root.service.toggle() }
      else root.toggle()
    }
  }

  // ---- small building blocks ----------------------------------------------

  component Label: Text {
    textFormat: Text.PlainText
    color: root.bar ? root.bar.foreground : Commons.Color.foreground
    font.family: root.bar ? root.bar.fontFamily : Style.font.family
    font.pixelSize: Style.font.body
    elide: Text.ElideRight
  }

  component Hint: Label {
    color: Qt.darker(root.bar ? root.bar.foreground : Commons.Color.foreground, 1.4)
    font.pixelSize: Style.font.caption
    wrapMode: Text.WordWrap
    elide: Text.ElideNone
  }

  component Header: PanelSectionHeader {
    foreground: root.bar ? root.bar.foreground : Commons.Color.foreground
    fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
  }

  // Label + current value on one line, slider underneath.
  component SliderRow: Column {
    id: sr
    property string label: ""
    property string key: ""
    property real value: 0
    property real minimum: 0
    property real maximum: 100
    property real step: 1
    property string unit: ""
    width: parent ? parent.width : 0
    spacing: Style.space(2)
    Item {
      width: parent.width
      implicitHeight: srLabel.implicitHeight
      Label { id: srLabel; text: sr.label; anchors.left: parent.left; anchors.right: srValue.left; anchors.rightMargin: Style.space(8) }
      Label {
        id: srValue
        anchors.right: parent.right
        anchors.rightMargin: Style.space(6)
        font.pixelSize: Style.font.caption
        font.bold: true
        color: Qt.darker(root.bar ? root.bar.foreground : Commons.Color.foreground, 1.4)
        text: Commons.I18n.formatNumber(Math.round(srSlider.dragging ? srSlider.liveValue : sr.value)) + sr.unit
      }
    }
    PanelSlider {
      id: srSlider
      bar: root.bar
      width: parent.width
      minimum: sr.minimum
      maximum: sr.maximum
      step: sr.step
      integer: true
      value: sr.value
      onMoved: function(v) { root.save(sr.key, Math.round(v)) }
      // The mouse wheel scrolls the panel, never the slider: scrolling down
      // a long page with the pointer over sliders used to step each one it
      // passed down to its minimum. Clicks and drags still reach the slider.
      MouseArea {
        anchors.fill: parent
        acceptedButtons: Qt.NoButton
        onWheel: function(wheel) { wheel.accepted = false }
      }
    }
  }

  component ChoiceRow: Column {
    id: cr
    property string label: ""
    property string key: ""
    property string value: ""
    property var options: []
    signal picked(string value)
    width: parent ? parent.width : 0
    spacing: Style.space(4)
    Label { text: cr.label; width: parent.width; visible: cr.label !== "" }
    ButtonGroup {
      options: cr.options
      value: cr.value
      foreground: root.bar ? root.bar.foreground : Commons.Color.foreground
      focusable: false
      onChanged: function(v) { if (cr.key !== "") root.save(cr.key, v); cr.picked(v) }
    }
  }

  // Label on the left, switch on the right; writes `key` when flipped.
  component SwitchRow: Item {
    id: sw
    property string label: ""
    property string key: ""
    property bool checked: false
    width: parent ? parent.width : 0
    implicitHeight: Math.max(swLabel.implicitHeight, swToggle.implicitHeight)
    Label { id: swLabel; text: sw.label; anchors.left: parent.left; anchors.right: swToggle.left; anchors.rightMargin: Style.space(8); anchors.verticalCenter: parent.verticalCenter }
    ToggleSwitch {
      id: swToggle
      checked: sw.checked
      interactive: sw.enabled
      foreground: root.bar ? root.bar.foreground : Commons.Color.foreground
      anchors.right: parent.right
      anchors.verticalCenter: parent.verticalCenter
      onToggled: root.save(sw.key, !sw.checked)
    }
  }

  // Two switches to a row, for lists of on/off options.
  component SwitchGrid: Grid {
    width: parent ? parent.width : 0
    columns: 2
    columnSpacing: Style.space(18)
    rowSpacing: Style.space(10)
  }
  component HalfSwitch: SwitchRow { width: parent ? (parent.width - Style.space(18)) / 2 : 0 }

  // ---- the panel -----------------------------------------------------------

  KeyboardPanel {
    id: panel
    anchorItem: button
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: panel.loadedContent
    contentWidth: panel.fittedContentWidth(Style.space(480))
    contentHeight: panel.fittedContentHeight(panel.loadedContentHeight, Style.space(980))

    content: PanelKeyCatcher {
      implicitHeight: column.implicitHeight
      anchors.fill: parent
      onCloseRequested: root.close()
      onTabRequested: function(direction) { root.switchPanel(direction) }

      ScrollView {
        id: scrollArea
        anchors.fill: parent
        clip: true
        ScrollBar.horizontal.policy: ScrollBar.AlwaysOff
        ScrollBar.vertical.policy: column.implicitHeight > height ? ScrollBar.AsNeeded : ScrollBar.AlwaysOff

        Column {
          id: column
          width: scrollArea.availableWidth
          spacing: Style.space(14)

          // Hero: icon, title, status, on/off.
          Item {
            width: parent.width
            implicitHeight: Math.max(heroIcon.implicitHeight, heroText.implicitHeight, onSwitch.implicitHeight)
            Label {
              id: heroIcon
              text: "\uf2dc"
              font.pixelSize: Style.font.display
              opacity: root.snowing ? 1 : 0.5
              anchors.left: parent.left
              anchors.verticalCenter: parent.verticalCenter
            }
            Column {
              id: heroText
              anchors.left: heroIcon.right
              anchors.leftMargin: Style.space(14)
              anchors.right: onSwitch.left
              anchors.rightMargin: Style.space(12)
              anchors.verticalCenter: parent.verticalCenter
              spacing: Style.space(2)
              Label { text: strings.t("panel.title"); font.bold: true; width: parent.width }
              Hint {
                width: parent.width
                text: root.snowing ? strings.t("panel.statusOn").arg(strings.t("level." + root.level)) : strings.t("panel.statusOff")
              }
            }
            ToggleSwitch {
              id: onSwitch
              checked: root.snowing
              foreground: root.bar ? root.bar.foreground : Commons.Color.foreground
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              onToggled: if (root.service) root.service.toggle()
            }
          }

          // Tabs keep each page short.
          ButtonGroup {
            id: tabs
            options: [
              { value: "snow", label: strings.t("tab.snow") },
              { value: "drifts", label: strings.t("tab.drifts") },
              { value: "extras", label: strings.t("tab.extras") },
              { value: "village", label: strings.t("tab.village") },
              { value: "album", label: strings.t("tab.album") },
              { value: "animals", label: strings.t("tab.animals") },
              { value: "windows", label: strings.t("tab.windows") }
            ]
            value: root.page
            foreground: root.bar ? root.bar.foreground : Commons.Color.foreground
            fontSize: Style.font.caption
            focusable: false
            onChanged: function(v) { root.page = v }
          }

          // ---- Snow: snowfall + wind
          Column {
            visible: root.page === "snow"
            onImplicitHeightChanged: root.pageH["snow"] = implicitHeight
            Component.onCompleted: root.pageH["snow"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)
            ChoiceRow {
              label: strings.t("panel.intensity"); value: root.level
              options: [
                { value: "flurry", label: strings.t("level.flurry") },
                { value: "steady", label: strings.t("level.steady") },
                { value: "blizzard", label: strings.t("level.blizzard") }
              ]
              onPicked: function(v) { if (root.service) root.service.setLevel(v) }
            }
            SliderRow { label: strings.t("panel.flakeSize"); key: "flakeScale"; unit: "%"; minimum: 50; maximum: 200; step: 10; value: root.cfg.flakeScale * 100 }
            Header { text: strings.t("panel.wind") }
            ChoiceRow {
              label: strings.t("panel.direction"); key: "windDirection"; value: root.cfg.windDirection
              options: [
                { value: "left", label: strings.t("wind.left") },
                { value: "variable", label: strings.t("wind.variable") },
                { value: "right", label: strings.t("wind.right") }
              ]
            }
            SliderRow { label: strings.t("panel.strength"); key: "windStrength"; minimum: 0; maximum: 100; step: 5; value: root.cfg.windStrength }
            SliderRow { label: strings.t("panel.gusts"); key: "gusts"; minimum: 0; maximum: 100; step: 5; value: root.cfg.gusts }
            Header { text: strings.t("panel.seasons") }
            ChoiceRow {
              label: strings.t("panel.weather"); key: "weather"; value: root.cfg.weather
              options: [{ value: "fixed", label: strings.t("weather.fixed") }, { value: "changing", label: strings.t("weather.changing") }]
            }
            ChoiceRow {
              label: strings.t("panel.dayNight"); key: "dayNight"; value: root.cfg.dayNight
              options: [{ value: "auto", label: strings.t("daynight.auto") }, { value: "day", label: strings.t("daynight.day") }, { value: "night", label: strings.t("daynight.night") }]
            }
            SliderRow { visible: root.cfg.dayNight === "auto"; label: strings.t("panel.latitude"); key: "latitude"; unit: "°"; minimum: -66; maximum: 66; step: 1; value: root.cfg.latitude }
            SwitchRow { label: strings.t("panel.christmas"); key: "christmas"; checked: root.cfg.christmas }
            Header { text: strings.t("panel.comfort") }
            ChoiceRow {
              label: strings.t("panel.whileTyping"); key: "whileTyping"; value: root.cfg.whileTyping
              options: [
                { value: "normal", label: strings.t("typing.normal") },
                { value: "pause", label: strings.t("typing.pause") },
                { value: "fade", label: strings.t("typing.fade") }
              ]
            }
            SwitchRow { label: strings.t("panel.snowFullscreen"); key: "snowFullscreen"; checked: root.cfg.snowFullscreen }
            SliderRow { label: strings.t("panel.animationRate"); key: "animationRate"; unit: strings.t("unit.perSecond"); minimum: 10; maximum: 30; step: 5; value: root.cfg.animationRate }
            ChoiceRow {
              label: strings.t("panel.refreshRate"); key: "refreshRate"; value: String(root.cfg.refreshRate)
              options: [{ value: "0", label: strings.t("refresh.display") }, { value: "60", label: "60" }, { value: "30", label: "30" }, { value: "20", label: "20" }]
            }
          }

          // ---- Drifts: settling
          Column {
            visible: root.page === "drifts"
            onImplicitHeightChanged: root.pageH["drifts"] = implicitHeight
            Component.onCompleted: root.pageH["drifts"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)
            ChoiceRow {
              label: strings.t("panel.settleOn"); key: "settle"; value: root.cfg.settle
              options: [
                { value: "off", label: strings.t("settle.off") },
                { value: "text", label: strings.t("settle.text") },
                { value: "colour", label: strings.t("settle.colour") }
              ]
            }
            Column {
              width: parent.width
              spacing: Style.space(6)
              visible: root.cfg.settle === "colour"
              ChoiceRow {
                key: "settleColour"
                value: Model.parseHex(root.settleColourText) ? "custom" : root.settleColourText
                options: [
                  { value: "foreground", label: strings.t("colour.foreground") },
                  { value: "accent", label: strings.t("colour.accent") },
                  { value: "muted", label: strings.t("colour.muted") }
                ]
              }
              Row {
                spacing: Style.space(8)
                Rectangle {
                  width: hexField.height; height: hexField.height
                  radius: Style.cornerRadius > 0 ? 4 : 0
                  color: Qt.rgba(root.cfg.settleRgb[0] / 255, root.cfg.settleRgb[1] / 255, root.cfg.settleRgb[2] / 255, 1)
                  border.color: Qt.darker(root.bar ? root.bar.foreground : Commons.Color.foreground, 1.6)
                  border.width: 1
                }
                TextField {
                  id: hexField
                  width: Style.space(140)
                  placeholderText: strings.t("panel.hexPlaceholder")
                  text: Model.parseHex(root.settleColourText) ? root.settleColourText : ""
                  maximumLength: 7
                  validator: RegularExpressionValidator { regularExpression: /#?[0-9a-fA-F]{0,6}/ }
                  onEditingFinished: {
                    var t = text.trim()
                    if (Model.parseHex(t)) root.save("settleColour", t.charAt(0) === "#" ? t : "#" + t)
                  }
                }
              }
            }
            Column {
              visible: root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              SliderRow {
                label: root.cfg.settle === "colour" ? strings.t("panel.toleranceColour") : strings.t("panel.toleranceText")
                key: "settleTolerance"; minimum: 1; maximum: 100; step: 1; value: root.cfg.settleTolerance
              }
              SliderRow { label: strings.t("panel.driftHeight"); key: "driftHeight"; unit: " px"; minimum: 2; maximum: 40; step: 1; value: root.cfg.driftHeight }
              SliderRow { label: strings.t("panel.melt"); key: "settleSeconds"; unit: " s"; minimum: 3; maximum: 300; step: 1; value: root.cfg.settleSeconds }
              SwitchRow { label: strings.t("panel.ground"); key: "settleOnBottom"; checked: root.cfg.settleOnBottom }
              SliderRow { label: strings.t("panel.steady"); key: "steadySeconds"; unit: " s"; minimum: 0; maximum: 60; step: 1; value: root.cfg.steadySeconds }
              Hint { width: parent.width; text: strings.t("panel.steadyHint") }
              Hint { width: parent.width; text: strings.t("panel.privacy") }
            }

            Header { visible: root.cfg.settle !== "off"; text: strings.t("panel.ice") }
            Column {
              visible: root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              SwitchGrid {
                HalfSwitch { label: strings.t("panel.iceOn"); key: "ice"; checked: root.cfg.ice }
                HalfSwitch { label: strings.t("panel.icicles"); key: "icicles"; checked: root.cfg.icicles }
                HalfSwitch { label: strings.t("panel.avalanches"); key: "avalanches"; checked: root.cfg.avalanches }
                HalfSwitch { label: strings.t("panel.iciclesTop"); key: "iciclesTop"; checked: root.cfg.iciclesTop }
              }
              SliderRow { visible: root.cfg.icicles; label: strings.t("panel.icicleLength"); key: "icicleLength"; unit: " px"; minimum: 4; maximum: 60; step: 1; value: root.cfg.icicleLength }
              SliderRow { visible: root.cfg.ice; label: strings.t("panel.iceMinutes"); key: "iceMinutes"; unit: " min"; minimum: 1; maximum: 60; step: 1; value: root.cfg.iceMinutes }
            }
          }

          // ---- Extras: trees, fairy lights, blower, sounds
          Column {
            visible: root.page === "extras"
            onImplicitHeightChanged: root.pageH["extras"] = implicitHeight
            Component.onCompleted: root.pageH["extras"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)
            Header { text: strings.t("panel.trees") }
            SwitchRow { label: strings.t("panel.treesOn"); key: "trees"; checked: root.cfg.trees; enabled: root.cfg.settle !== "off"; opacity: enabled ? 1 : 0.5 }
            Hint { visible: root.cfg.settle === "off"; width: parent.width; text: strings.t("panel.needsSettling") }
            Column {
              visible: root.cfg.trees && root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              ChoiceRow {
                label: strings.t("panel.treeStyle"); key: "treeStyle"; value: root.cfg.treeStyle
                options: [
                  { value: "christmas", label: strings.t("style.christmas") },
                  { value: "forest", label: strings.t("style.forest") }
                ]
              }
              SliderRow { label: strings.t("panel.treeCount"); key: "treeCount"; minimum: 1; maximum: 100; step: 1; value: root.cfg.treeCount }
              ChoiceRow {
                label: strings.t("panel.treeSize"); key: "treeSize"; value: root.cfg.treeSize
                options: [
                  { value: "small", label: strings.t("size.small") },
                  { value: "medium", label: strings.t("size.medium") },
                  { value: "large", label: strings.t("size.large") }
                ]
              }
              SwitchRow { visible: root.cfg.treeStyle === "christmas"; label: strings.t("panel.treeLights"); key: "treeLights"; checked: root.cfg.treeLights }
            }

            Header { text: strings.t("panel.blower") }
            SwitchRow { label: strings.t("panel.blowerOn"); key: "blower"; checked: root.cfg.blower }
            Column {
              visible: root.cfg.blower
              width: parent.width
              spacing: Style.space(12)
              SliderRow { label: strings.t("panel.blowerSize"); key: "blowerRadius"; unit: " px"; minimum: 10; maximum: 120; step: 5; value: root.cfg.blowerRadius }
              SliderRow { label: strings.t("panel.blowerPower"); key: "blowerStrength"; minimum: 10; maximum: 100; step: 5; value: root.cfg.blowerStrength }
            }

            Header { text: strings.t("panel.sounds") }
            SwitchRow { label: strings.t("panel.thud"); key: "thud"; checked: root.cfg.thud }
            SliderRow { visible: root.cfg.thud; label: strings.t("panel.thudVolume"); key: "thudVolume"; unit: "%"; minimum: 0; maximum: 100; step: 5; value: root.cfg.thudVolume }
            SliderRow { label: strings.t("panel.animalVolume"); key: "animalVolume"; unit: "%"; minimum: 0; maximum: 100; step: 5; value: root.cfg.animalVolume }
          }

          // ---- Village: cabins, elves and carols
          Column {
            visible: root.page === "village"
            onImplicitHeightChanged: root.pageH["village"] = implicitHeight
            Component.onCompleted: root.pageH["village"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)

            Header { text: strings.t("panel.village") }
            SwitchRow { label: strings.t("panel.villageOn"); key: "village"; checked: root.cfg.village; enabled: root.cfg.settle !== "off"; opacity: enabled ? 1 : 0.5 }
            Column {
              visible: root.cfg.village && root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              SliderRow { label: strings.t("panel.villageHouses"); key: "villageHouses"; minimum: 2; maximum: 10; step: 1; value: root.cfg.villageHouses }
              SliderRow { label: strings.t("panel.elves"); key: "elves"; minimum: 0; maximum: 15; step: 1; value: root.cfg.elves }
              SliderRow { label: strings.t("panel.explorers"); key: "explorers"; minimum: 0; maximum: 4; step: 1; value: root.cfg.explorers }
              SwitchGrid {
                HalfSwitch { label: strings.t("panel.villageSmoke"); key: "villageSmoke"; checked: root.cfg.villageSmoke }
                HalfSwitch { label: strings.t("panel.lightsOn"); key: "fairyLights"; checked: root.cfg.fairyLights }
              }
              SliderRow { visible: root.cfg.fairyLights; label: strings.t("panel.lightsDistance"); key: "lightsDistance"; unit: " px"; minimum: 40; maximum: 400; step: 10; value: root.cfg.lightsDistance }
            }

            Header { visible: root.cfg.village && root.cfg.settle !== "off"; text: strings.t("panel.elfLife") }
            Column {
              visible: root.cfg.village && root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(10)
              SwitchGrid {
                HalfSwitch { label: strings.t("panel.elfChat"); key: "elfChat"; checked: root.cfg.elfChat }
                HalfSwitch { label: strings.t("panel.elfGym"); key: "elfGym"; checked: root.cfg.elfGym }
                HalfSwitch { label: strings.t("panel.snowmen"); key: "snowmen"; checked: root.cfg.snowmen }
                HalfSwitch { label: strings.t("panel.snowAngels"); key: "snowAngels"; checked: root.cfg.snowAngels }
                HalfSwitch { label: strings.t("panel.sweeping"); key: "sweeping"; checked: root.cfg.sweeping }
                HalfSwitch { label: strings.t("panel.feedReindeer"); key: "feedReindeer"; checked: root.cfg.feedReindeer }
                HalfSwitch { label: strings.t("panel.ladders"); key: "ladders"; checked: root.cfg.ladders }
                HalfSwitch { label: strings.t("panel.skating"); key: "skating"; checked: root.cfg.skating }
                HalfSwitch { label: strings.t("panel.snowballs"); key: "snowballs"; checked: root.cfg.snowballs }
                HalfSwitch { label: strings.t("panel.sledging"); key: "sledging"; checked: root.cfg.sledging }
                HalfSwitch { label: strings.t("panel.footprints"); key: "footprints"; checked: root.cfg.footprints }
                HalfSwitch { label: strings.t("panel.terminalReactions"); key: "terminalReactions"; checked: root.cfg.terminalReactions }
              }
              TextField {
                visible: root.cfg.elfChat
                width: parent.width
                text: root.cfg.elfFriends
                placeholderText: strings.t("panel.elfFriendsPlaceholder")
                maximumLength: 600
                onEditingFinished: root.save("elfFriends", text.trim())
              }
            }

            Header { visible: root.cfg.village && root.cfg.settle !== "off"; text: strings.t("panel.carols") }
            Column {
              visible: root.cfg.village && root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              SwitchRow { label: strings.t("panel.carolsOn"); key: "carols"; checked: root.cfg.carols }
              SliderRow { visible: root.cfg.carols; label: strings.t("panel.carolMinutes"); key: "carolMinutes"; unit: " min"; minimum: 2; maximum: 60; step: 1; value: root.cfg.carolMinutes }
              SliderRow { visible: root.cfg.carols; label: strings.t("panel.carolVolume"); key: "carolVolume"; unit: "%"; minimum: 0; maximum: 100; step: 5; value: root.cfg.carolVolume }
            }
          }

          // ---- Album: the elves' album, played in mpv
          Column {
            visible: root.page === "album"
            onImplicitHeightChanged: root.pageH["album"] = implicitHeight
            Component.onCompleted: root.pageH["album"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)

            Header { text: strings.t("panel.album") }

            // Not downloaded yet: what it is, and the download button.
            Column {
              visible: !root.albumReady
              width: parent.width
              spacing: Style.space(10)
              Hint { width: parent.width; text: strings.t("panel.albumGetHint") }
              Item {
                width: parent.width
                implicitHeight: Math.max(getLabel.implicitHeight, getButton.implicitHeight)
                Label {
                  id: getLabel
                  anchors.left: parent.left; anchors.right: getButton.left; anchors.rightMargin: Style.space(8); anchors.verticalCenter: parent.verticalCenter
                  text: root.albumBusy ? strings.t("panel.albumDownloading") : root.albumError !== "" ? root.albumError : strings.t("panel.albumDownload")
                  wrapMode: Text.WordWrap; elide: Text.ElideNone
                }
                PanelActionButton {
                  id: getButton
                  anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                  iconText: "\uf019" // Font Awesome download
                  tooltipText: strings.t("panel.albumDownload")
                  foreground: root.fg
                  fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                  enabled: !root.albumBusy
                  onClicked: root.getAlbum()
                }
              }
            }

            // Downloaded: cover, now playing, controls, songs.
            Column {
              visible: root.albumReady
              width: parent.width
              spacing: Style.space(12)

              Item {
                width: parent.width
                implicitHeight: albumCover.height
                Image {
                  id: albumCover
                  width: Style.space(112); height: width
                  source: root.albumReady ? "file://" + root.albumDir + "/" + (root.albumArt || "cover.jpg") : ""
                  sourceSize.width: 256; sourceSize.height: 256
                  fillMode: Image.PreserveAspectCrop
                  asynchronous: true
                }
                Column {
                  anchors.left: albumCover.right; anchors.leftMargin: Style.space(12); anchors.right: parent.right
                  anchors.verticalCenter: albumCover.verticalCenter
                  spacing: Style.space(4)
                  Label { width: parent.width; text: strings.t("panel.albumTitle"); font.bold: true }
                  Hint { width: parent.width; text: strings.t("panel.albumByline") }
                  Label {
                    width: parent.width
                    color: root.bar ? root.bar.accent || Commons.Color.accent : Commons.Color.accent
                    text: !root.albumOn ? strings.t("panel.albumStopped")
                      : (root.service.albumPaused ? strings.t("panel.albumPaused") : strings.t("panel.albumPlaying")) + " " + root.service.albumNow
                  }
                  // Transport: previous, play/pause, next, stop; then the booklet and the folder.
                  Row {
                    spacing: Style.space(6)
                    PanelActionButton {
                      iconText: "\uf048" // backward-step
                      tooltipText: strings.t("panel.albumPrev")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      enabled: root.albumOn
                      onClicked: root.service.albumPrev()
                    }
                    PanelActionButton {
                      iconText: root.albumOn && !root.service.albumPaused ? "\uf04c" : "\uf04b" // pause / play
                      tooltipText: !root.albumOn ? strings.t("panel.albumPlay") : root.service.albumPaused ? strings.t("panel.albumResume") : strings.t("panel.albumPause")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      bordered: true
                      onClicked: root.service.albumToggle()
                    }
                    PanelActionButton {
                      iconText: "\uf051" // forward-step
                      tooltipText: strings.t("panel.albumNext")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      enabled: root.albumOn
                      onClicked: root.service.albumNext()
                    }
                    PanelActionButton {
                      iconText: "\uf04d" // stop
                      tooltipText: strings.t("panel.albumStop")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      enabled: root.albumOn
                      onClicked: root.service.albumStop()
                    }
                    Item { width: Style.space(6); height: 1 }
                    PanelActionButton {
                      iconText: "\uf02d" // book: liner notes and lyrics
                      tooltipText: strings.t("panel.albumNotes")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      onClicked: Quickshell.execDetached(["xdg-open", "file://" + root.albumDir + "/booklet.html"])
                    }
                    PanelActionButton {
                      iconText: "\uf07c" // folder-open
                      tooltipText: strings.t("panel.albumFolder")
                      foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                      onClicked: Quickshell.execDetached(["xdg-open", root.albumDir])
                    }
                  }
                }
              }

              // The songs: click one to play from there.
              Column {
                width: parent.width
                spacing: 0
                Repeater {
                  model: root.service ? root.service.albumList : []
                  delegate: Rectangle {
                    id: songRow
                    required property var modelData
                    required property int index
                    readonly property bool current: root.albumOn && root.service.albumPos === index
                    width: parent ? parent.width : 0
                    implicitHeight: songTitle.implicitHeight + Style.space(8)
                    radius: Style.cornerRadius
                    color: current ? Qt.rgba(root.fg.r, root.fg.g, root.fg.b, 0.14)
                      : songMouse.containsMouse ? Qt.rgba(root.fg.r, root.fg.g, root.fg.b, 0.07) : "transparent"
                    Label {
                      id: songNum
                      anchors.left: parent.left; anchors.leftMargin: Style.space(6); anchors.verticalCenter: parent.verticalCenter
                      width: Style.space(26)
                      horizontalAlignment: Text.AlignRight
                      text: songRow.current ? (root.service.albumPaused ? "\u2016" : "\u266a") : String(index + 1)
                      opacity: songRow.current ? 1 : 0.55
                    }
                    Label {
                      id: songTitle
                      anchors.left: songNum.right; anchors.leftMargin: Style.space(10)
                      anchors.right: songTime.left; anchors.rightMargin: Style.space(8)
                      anchors.verticalCenter: parent.verticalCenter
                      text: modelData.title
                      font.bold: songRow.current
                    }
                    Label {
                      id: songTime
                      anchors.right: parent.right; anchors.rightMargin: Style.space(6); anchors.verticalCenter: parent.verticalCenter
                      text: Model.minSec(modelData.seconds)
                      opacity: 0.55
                    }
                    MouseArea {
                      id: songMouse
                      anchors.fill: parent
                      hoverEnabled: true
                      cursorShape: Qt.PointingHandCursor
                      onClicked: root.service.albumJump(songRow.index)
                    }
                  }
                }
              }

              // Send to a phone: LocalSend over Wi-Fi (iPhone or Android), or Android over USB.
              Header { text: strings.t("panel.phone") }
              Item {
                width: parent.width
                implicitHeight: Math.max(phoneHint.implicitHeight, phoneFind.implicitHeight)
                Hint {
                  id: phoneHint
                  anchors.left: parent.left; anchors.right: phoneFind.left; anchors.rightMargin: Style.space(8)
                  anchors.verticalCenter: parent.verticalCenter
                  text: root.phoneSearching ? strings.t("panel.phoneSearching") : strings.t("panel.phoneHint")
                }
                PanelActionButton {
                  id: phoneFind
                  anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                  iconText: root.phoneSending !== "" ? "\uf00d" : "\uf002" // xmark (cancel) / magnifying glass
                  tooltipText: root.phoneSending !== "" ? strings.t("panel.phoneCancel") : strings.t("panel.phoneFind")
                  foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                  enabled: !root.phoneSearching
                  onClicked: root.phoneSending !== "" ? (phoneSend.running = false) : root.findPhones()
                }
              }
              Repeater {
                model: root.phones
                delegate: Item {
                  id: phoneRow
                  required property var modelData
                  width: parent ? parent.width : 0
                  implicitHeight: Math.max(phoneName.implicitHeight + phoneKind.implicitHeight, phoneGo.implicitHeight) + Style.space(4)
                  Label {
                    id: phoneName
                    anchors.left: parent.left; anchors.leftMargin: Style.space(6)
                    anchors.right: phoneGo.left; anchors.rightMargin: Style.space(8)
                    anchors.top: parent.top
                    text: (modelData.kind === "usb" ? "\uf287  " : "\uf3cd  ") + modelData.name   // usb / mobile
                  }
                  Hint {
                    id: phoneKind
                    anchors.left: phoneName.left; anchors.right: phoneName.right; anchors.top: phoneName.bottom
                    text: modelData.kind === "usb" ? strings.t("panel.phoneUsb") : strings.t("panel.phoneLocalSend") + (modelData.model ? " · " + modelData.model : "")
                  }
                  PanelActionButton {
                    id: phoneGo
                    anchors.right: parent.right; anchors.verticalCenter: parent.verticalCenter
                    iconText: "\uf1d8" // paper-plane
                    tooltipText: strings.t("panel.phoneSend")
                    foreground: root.fg; fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
                    bordered: true
                    enabled: root.phoneSending === "" && !root.phoneSearching
                    onClicked: root.sendToPhone(phoneRow.modelData)
                  }
                }
              }
              Hint { visible: root.phoneStatus !== ""; width: parent.width; text: root.phoneStatus; color: root.fg }

              Header { text: strings.t("panel.albumPlayback") }
              SliderRow { label: strings.t("panel.albumVolume"); key: "albumVolume"; unit: "%"; minimum: 0; maximum: 100; step: 5; value: root.cfg.albumVolume }
              SwitchRow { label: strings.t("panel.albumOn"); key: "album"; checked: root.cfg.album }
              Hint { width: parent.width; text: strings.t("panel.albumHint") }
            }
          }

          // ---- Animals: reindeer, foxes, owls, penguins, seals, Santa
          Column {
            visible: root.page === "animals"
            onImplicitHeightChanged: root.pageH["animals"] = implicitHeight
            Component.onCompleted: root.pageH["animals"] = implicitHeight
            width: parent.width
            spacing: Style.space(12)
            Hint { visible: root.cfg.settle === "off"; width: parent.width; text: strings.t("panel.needsSettling") }
            Header { text: strings.t("panel.reindeer") }
            SwitchRow { label: strings.t("panel.reindeerOn"); key: "reindeer"; checked: root.cfg.reindeer; enabled: root.cfg.settle !== "off"; opacity: enabled ? 1 : 0.5 }
            Column {
              visible: root.cfg.reindeer && root.cfg.settle !== "off"
              width: parent.width
              spacing: Style.space(12)
              SliderRow { label: strings.t("panel.reindeerCount"); key: "reindeerCount"; minimum: 1; maximum: 30; step: 1; value: root.cfg.reindeerCount }
              ChoiceRow {
                label: strings.t("panel.reindeerSize"); key: "reindeerSize"; value: root.cfg.reindeerSize
                options: [
                  { value: "small", label: strings.t("size.small") },
                  { value: "medium", label: strings.t("size.medium") },
                  { value: "large", label: strings.t("size.large") }
                ]
              }
              SliderRow { label: strings.t("panel.mossCount"); key: "mossCount"; minimum: 1; maximum: 12; step: 1; value: root.cfg.mossCount }
              SliderRow { label: strings.t("panel.reindeerJump"); key: "reindeerJump"; unit: strings.t("unit.lines"); minimum: 1; maximum: 10; step: 1; value: root.cfg.reindeerJump }
              SwitchGrid {
                HalfSwitch { label: strings.t("panel.rudolph"); key: "rudolph"; checked: root.cfg.rudolph }
                HalfSwitch { label: strings.t("panel.reindeerSounds"); key: "reindeerSounds"; checked: root.cfg.reindeerSounds }
              }
            }

            Header { text: strings.t("panel.wildlife") }
            Column {
              enabled: root.cfg.settle !== "off"; opacity: enabled ? 1 : 0.5
              width: parent.width
              spacing: Style.space(10)
              SwitchGrid {
                HalfSwitch { label: strings.t("panel.foxes"); key: "foxes"; checked: root.cfg.foxes }
                HalfSwitch { label: strings.t("panel.owls"); key: "owls"; checked: root.cfg.owls }
                HalfSwitch { label: strings.t("panel.penguins"); key: "penguins"; checked: root.cfg.penguins }
                HalfSwitch { label: strings.t("panel.seals"); key: "seals"; checked: root.cfg.seals }
                HalfSwitch { visible: root.cfg.penguins; label: strings.t("panel.penguinHats"); key: "penguinHats"; checked: root.cfg.penguinHats }
              }
              SliderRow { visible: root.cfg.foxes; label: strings.t("panel.foxCount"); key: "foxCount"; minimum: 1; maximum: 8; step: 1; value: root.cfg.foxCount }
              SliderRow { visible: root.cfg.owls; label: strings.t("panel.owlCount"); key: "owlCount"; minimum: 1; maximum: 6; step: 1; value: root.cfg.owlCount }
              SliderRow { visible: root.cfg.penguins; label: strings.t("panel.penguinCount"); key: "penguinCount"; minimum: 1; maximum: 12; step: 1; value: root.cfg.penguinCount }
              Hint { visible: root.cfg.seals && !root.cfg.ice; width: parent.width; text: strings.t("panel.sealsNeedIce") }
            }
            Header { text: strings.t("panel.santa") }
            SwitchRow { enabled: root.cfg.settle !== "off"; label: strings.t("panel.santaOn"); key: "santa"; checked: root.cfg.santa }
            SliderRow { visible: root.cfg.santa && root.cfg.settle !== "off"; label: strings.t("panel.santaMinutes"); key: "santaMinutes"; unit: " min"; minimum: 3; maximum: 60; step: 1; value: root.cfg.santaMinutes }
          }

          // ---- Windows
          Column {
            visible: root.page === "windows"
            onImplicitHeightChanged: root.pageH["windows"] = implicitHeight
            Component.onCompleted: root.pageH["windows"] = implicitHeight
            width: parent.width
            spacing: Style.space(6)
            Label { text: strings.t("panel.classesLabel"); width: parent.width }
            TextField {
              width: parent.width
              text: root.cfg.classSpec
              placeholderText: Model.DEFAULT_CLASSES
              maximumLength: 1024
              onEditingFinished: root.save("terminalClasses", text.trim() === "" ? Model.DEFAULT_CLASSES : text.trim())
            }
            Hint { width: parent.width; text: strings.t("panel.classesHint") }
          }
        }
      }
    }
  }
}
