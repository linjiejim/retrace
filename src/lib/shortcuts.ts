// The keyboard shortcuts, in one table: the menu bar takes them as written, the page's keys and the
// section tabs' tooltips are read from it.

import type { CommandId } from "./commands"

/** In menu syntax. */
export const ACCELERATORS: Partial<Record<CommandId, string>> = {
  settings: "CmdOrCtrl+,",
  addProject: "CmdOrCtrl+O",
  refresh: "CmdOrCtrl+R",
  revealInFinder: "CmdOrCtrl+Shift+F",
  openInTerminal: "Control+`",
  openInEditor: "CmdOrCtrl+Shift+A",
  find: "CmdOrCtrl+F",
  showHome: "CmdOrCtrl+1",
  showFiles: "CmdOrCtrl+2",
  showCommits: "CmdOrCtrl+3",
  showIssues: "CmdOrCtrl+4",
  showPrs: "CmdOrCtrl+5",
  showActions: "CmdOrCtrl+6",
  toggleProjects: "CmdOrCtrl+\\",
  toggleDiff: "CmdOrCtrl+J",
  zoomIn: "CmdOrCtrl+=",
  zoomOut: "CmdOrCtrl+-",
  zoomReset: "CmdOrCtrl+0",
}

/** The page reads these itself (src/lib/zoom.ts `zoomKey`): from anywhere, and ⇧ too for ⌘+. */
const ZOOM_COMMANDS: ReadonlySet<CommandId> = new Set(["zoomIn", "zoomOut", "zoomReset"])

/** A shortcut in menu syntax as the Mac writes it: "CmdOrCtrl+Shift+F" → "⇧⌘F". */
export function keysLabel(accel: string | undefined): string {
  if (!accel) return ""
  const parts = accel.split("+")
  const key = parts.pop() ?? ""
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  const sym = (names: string[], s: string) => (names.some((n) => mods.has(n)) ? s : "")
  return sym(["control", "ctrl"], "⌃") + sym(["alt", "option"], "⌥") + sym(["shift"], "⇧") + sym(["cmdorctrl", "commandorcontrol", "cmd", "command", "super"], "⌘") + (key.length === 1 ? key.toUpperCase() : key)
}

/** The page's key for a ⌘ + one key shortcut ("CmdOrCtrl+J" → "j"); none for other shortcuts. */
export function pageKey(accel: string | undefined): string | undefined {
  const m = accel && /^(?:CmdOrCtrl|CommandOrControl|Cmd|Command)\+(.)$/i.exec(accel)
  return m ? m[1].toLowerCase() : undefined
}

/**
 * ⌘ + key → command, for the page (the browser has no menu bar; in the app both see the key and the
 * second call is dropped).
 */
export function pageKeys(): Map<string, CommandId> {
  const map = new Map<string, CommandId>()
  for (const id of Object.keys(ACCELERATORS) as CommandId[]) {
    if (ZOOM_COMMANDS.has(id)) continue
    const key = pageKey(ACCELERATORS[id])
    if (key) map.set(key, id)
  }
  return map
}
