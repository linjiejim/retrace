// What a host app passed to `mount` (see src/ext.ts), and the shortcuts that follow from it. Retrace
// on its own has none: every getter falls back to Retrace's own name and keys.

import type { ExtCommand, RetraceExtensions } from "@/ext"
import type { CommandId } from "./commands"

let current: RetraceExtensions = {}

export function setExtensions(extensions: RetraceExtensions) {
  current = extensions
}

export const extensions = (): RetraceExtensions => current

export const appName = () => current.appName ?? "Retrace"

export const updaterEnabled = () => !current.disable?.updater

/** Built-in shortcuts, in menu syntax. */
export const ACCELERATORS: Partial<Record<CommandId, string>> = {
  settings: "CmdOrCtrl+,",
  addProject: "CmdOrCtrl+O",
  refresh: "CmdOrCtrl+R",
  revealInFinder: "CmdOrCtrl+Shift+F",
  openInTerminal: "Control+`",
  openInEditor: "CmdOrCtrl+Shift+A",
  find: "CmdOrCtrl+F",
  showCommits: "CmdOrCtrl+1",
  showIssues: "CmdOrCtrl+2",
  showPrs: "CmdOrCtrl+3",
  showActions: "CmdOrCtrl+4",
  toggleProjects: "CmdOrCtrl+\\",
  toggleDiff: "CmdOrCtrl+J",
}

/** A built-in command's shortcut after the host's changes. */
export function accelerator(id: CommandId, ext: RetraceExtensions = current): string | undefined {
  const keys = ext.keys ?? {}
  if (id in keys) return keys[id] ?? undefined
  return ACCELERATORS[id]
}

/** The page's key for a ⌘ + one key shortcut ("CmdOrCtrl+J" → "j"); none for other shortcuts. */
export function pageKey(accel: string | undefined): string | undefined {
  const m = accel && /^(?:CmdOrCtrl|CommandOrControl|Cmd|Command)\+(.)$/i.exec(accel)
  return m ? m[1].toLowerCase() : undefined
}

export type PageCommand = { builtin: CommandId } | { ext: ExtCommand }

/**
 * ⌘ + key → command, for the page (the browser has no menu bar; in the app both see the key and the
 * second call is dropped). A host command wins a key it shares with a built-in one.
 */
export function pageKeys(ext: RetraceExtensions = current): Map<string, PageCommand> {
  const map = new Map<string, PageCommand>()
  for (const id of Object.keys(ACCELERATORS) as CommandId[]) {
    const key = pageKey(accelerator(id, ext))
    if (key) map.set(key, { builtin: id })
  }
  for (const c of ext.commands ?? []) {
    const key = pageKey(c.accelerator)
    if (key) map.set(key, { ext: c })
  }
  return map
}
