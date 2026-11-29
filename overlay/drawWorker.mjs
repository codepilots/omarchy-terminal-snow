// Copyright (c) 2026 Autumn Thomson
// SPDX-License-Identifier: MIT
//
// Drift drawing off the main thread. Message in:
//   { pane, snap, cw, ch, reset }   (snap from DriftDraw.snapshot)
// Message out:
//   { pane, bands: [{ b, fill, crest }], count, ms }
// One cache per pane, so only bands that changed are sent back.

import { draw } from "DriftDraw.mjs"

const caches = {}

WorkerScript.onMessage = function(m) {
  const t0 = Date.now()
  if (m.reset || !caches[m.pane]) caches[m.pane] = {}
  const cache = caches[m.pane]
  if (!m.snap) {
    const bands = []
    for (const b in (cache.sig || {})) if (cache.sig[b] !== "") { cache.sig[b] = ""; bands.push({ b: Number(b), fill: "", crest: "" }) }
    WorkerScript.sendMessage({ pane: m.pane, bands, count: 0, ms: Date.now() - t0 })
    return
  }
  const r = draw(m.snap, m.cw, m.ch, cache)
  WorkerScript.sendMessage({ pane: m.pane, bands: r.bands, count: r.count, ms: Date.now() - t0 })
}
