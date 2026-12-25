// What a host app passed to `mount` (see src/ext.ts), and the shortcuts that follow from it. Retrace
// on its own has none: every getter falls back to Retrace's own name and keys.

import type { ExtCommand, ExtSection, ExtView, RetraceExtensions } from "@/ext"
import type { CommandId } from "./commands"

let current: RetraceExtensions = {}

export function setExtensions(extensions: RetraceExtensions) {
  current = extensions
}

export const extensions = (): RetraceExtensions => current

export const appName = () => current.appName ?? "Retrace"

export const updaterEnabled = () => !current.disable?.updater

/** The menu bar icon lists the projects (off: just Open and Quit). */
export const trayProjects = () => !current.disable?.trayProjects

/** The host's window around Retrace (src/ext.ts `shell`), if it draws one. */
export const shell = () => current.shell

/** Whether Retrace's part of the window shows now: always without a shell. Retrace's keys act only then. */
export const workspaceActive = () => current.shell?.active() ?? true

/** Brings Retrace's part forward (a shell's): before a menu bar command or a host's jump. */
export const activateWorkspace = () => {
  if (current.shell && !current.shell.active()) current.shell.activate()
}

const NO_SECTIONS: ExtSection[] = []
const NO_VIEWS: ExtView[] = []

/** The host's views in the layout (src/ext.ts `views`). */
export const extViews = (ext: RetraceExtensions = current): ExtView[] => ext.views ?? NO_VIEWS

/** The host's sections of the graph area, after the built-in ones. */
export const extSections = (ext: RetraceExtensions = current): ExtSection[] => ext.sections ?? NO_SECTIONS

/** A host section by its id; undefined for the built-in ones (and anything else). */
export const extSection = (id: string): ExtSection | undefined => current.sections?.find((s) => s.id === id)

/** ⌘7 for the host's first section, on to ⌘9. */
export const sectionAccelerator = (index: number): string | undefined => (index < 3 ? `CmdOrCtrl+${index + 7}` : undefined)

/** Built-in shortcuts, in menu syntax. */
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

/** A built-in command's shortcut after the host's changes. */
export function accelerator(id: CommandId, ext: RetraceExtensions = current): string | undefined {
  const keys = ext.keys ?? {}
  if (id in keys) return keys[id] ?? undefined
  return ACCELERATORS[id]
}

/** A shortcut in menu syntax as the Mac writes it: "CmdOrCtrl+Alt+1" → "⌥⌘1". */
export function keysLabel(accel: string | undefined): string {
  if (!accel) return ""
  const parts = accel.split("+")
  const key = parts.pop() ?? ""
  const mods = new Set(parts.map((p) => p.toLowerCase()))
  const sym = (names: string[], s: string) => (names.some((n) => mods.has(n)) ? s : "")
  return sym(["control", "ctrl"], "⌃") + sym(["alt", "option"], "⌥") + sym(["shift"], "⇧") + sym(["cmdorctrl", "commandorcontrol", "cmd", "command", "super"], "⌘") + (key.length === 1 ? key.toUpperCase() : key)
}

/**
 * The page's key for a ⌘ + one key shortcut ("CmdOrCtrl+J" → "j"), or ⌘ + ⌥ + one key
 * ("CmdOrCtrl+Alt+1" → "alt+1"); none for other shortcuts.
 */
export function pageKey(accel: string | undefined): string | undefined {
  const m = accel && /^(?:CmdOrCtrl|CommandOrControl|Cmd|Command)\+(?:(Alt|Option)\+)?(.)$/i.exec(accel)
  return m ? (m[1] ? "alt+" : "") + m[2].toLowerCase() : undefined
}

/**
 * A key event as `pageKey` names it. With ⌥ held, a Mac types another character ("¡" for 1), so
 * the key comes from its physical position instead.
 */
export function eventKey(e: Pick<KeyboardEvent, "key" | "code" | "altKey">): string {
  if (!e.altKey) return e.key.toLowerCase()
  const m = /^(?:Digit|Key)(.)$/.exec(e.code)
  return "alt+" + (m ? m[1].toLowerCase() : e.key.toLowerCase())
}

/** `section`: show a host section (like ⌘1–6, not from a text field). */
export type PageCommand = { builtin: CommandId } | { section: string } | { ext: ExtCommand }

/**
 * ⌘ + key → command, for the page (the browser has no menu bar; in the app both see the key and the
 * second call is dropped). A host command wins a key it shares with a built-in one or a section.
 */
export function pageKeys(ext: RetraceExtensions = current): Map<string, PageCommand> {
  const map = new Map<string, PageCommand>()
  for (const id of Object.keys(ACCELERATORS) as CommandId[]) {
    if (ZOOM_COMMANDS.has(id)) continue
    const key = pageKey(accelerator(id, ext))
    if (key) map.set(key, { builtin: id })
  }
  extSections(ext).forEach((s, i) => {
    const key = pageKey(sectionAccelerator(i))
    if (key) map.set(key, { section: s.id })
  })
  for (const c of ext.commands ?? []) {
    const key = pageKey(c.accelerator)
    if (key) map.set(key, { ext: c })
  }
  return map
}
