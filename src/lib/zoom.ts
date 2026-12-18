// The window's zoom: ⌘+ / ⌘- / ⌘0, like a browser's. The app zooms its web view (everything grows,
// popovers stay in place); the level is a pref, so it comes back on the next launch. The browser dev
// bridge leaves the keys to the browser's own zoom.

import { inTauri } from "./api"
import { prefs } from "./store"

/** The levels ⌘+ and ⌘- step through. */
export const ZOOM_STEPS = [0.75, 0.85, 1, 1.1, 1.25, 1.4, 1.5] as const

/** One step in or out from `z` (a level between steps goes to the next one that way); stays at the ends. */
export function stepZoom(z: number, dir: 1 | -1): number {
  const next = dir > 0 ? ZOOM_STEPS.find((s) => s > z + 0.001) : [...ZOOM_STEPS].reverse().find((s) => s < z - 0.001)
  return next ?? (dir > 0 ? ZOOM_STEPS[ZOOM_STEPS.length - 1] : ZOOM_STEPS[0])
}

export const zoomIn = () => prefs.set((p) => ({ zoom: stepZoom(p.zoom, 1) }))
export const zoomOut = () => prefs.set((p) => ({ zoom: stepZoom(p.zoom, -1) }))
export const zoomReset = () => prefs.set({ zoom: 1 })

const ZOOM_KEYS: Readonly<Record<string, "zoomIn" | "zoomOut" | "zoomReset">> = { "=": "zoomIn", "+": "zoomIn", "-": "zoomOut", _: "zoomOut", "0": "zoomReset" }

/** The zoom command a key press is: ⌘ with =, + (⇧= on most keyboards), -, _ or 0, without ⌥. */
export function zoomKey(e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "altKey">): "zoomIn" | "zoomOut" | "zoomReset" | undefined {
  return (e.metaKey || e.ctrlKey) && !e.altKey ? ZOOM_KEYS[e.key] : undefined
}

let applied = 1

/** Once, at start: the stored level now, and each change after. Returns the unsubscribe. */
export function watchZoom(): () => void {
  if (!inTauri) return () => {}
  const apply = (z: number) => {
    if (z === applied) return
    applied = z
    import("@tauri-apps/api/webview")
      .then(({ getCurrentWebview }) => getCurrentWebview().setZoom(z))
      .catch((e) => console.error("zoom", e))
  }
  apply(prefs.get().zoom)
  return prefs.subscribe(() => apply(prefs.get().zoom))
}
