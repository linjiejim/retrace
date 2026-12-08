// The whole contract between Retrace and an app that hosts it (Jim Hub's desktop app does). A host
// builds its own page and Tauri crate around Retrace's sources, calls `mount(extensions)` instead of
// Retrace's `main.tsx`, and `retrace_lib::run_with(context, extend)` instead of `run()`.
//
// Only what is exported here is promised. Everything else under `src/` and `src-tauri/` may change
// in any release. Without extensions Retrace looks and behaves exactly as it does on its own.
// See docs/specs (local) 20261208-host-extensions.

import type { ComponentType, ReactNode } from "react"
import type { CommandId } from "@/lib/commands"

export type { CommandId }

/** A command the host adds: listed in the menu bar's View menu, and its shortcut also works in the page. */
export interface ExtCommand {
  /** Unique among the host's commands. */
  id: string
  /** The menu item's text, as shown (the host translates it). */
  label: string
  /** Menu syntax, e.g. "CmdOrCtrl+J". A ⌘ + one key shortcut also works in the browser. */
  accelerator?: string
  run: () => void
}

export interface RetraceExtensions {
  /** The app's name: menu bar, About, Hide / Quit / Open, the settings' version row. */
  appName?: string
  /** Shown in the window's top-left corner instead of Retrace's logo. */
  brand?: () => ReactNode
  /**
   * Rendered next to the app, inside its providers (React Query, tooltips, icons) and remounted with
   * it when the language changes. For floating things such as a panel.
   */
  overlay?: ComponentType
  /** Extra commands, at the top of the View menu. */
  commands?: ExtCommand[]
  /** A built-in command's shortcut, in menu syntax ("CmdOrCtrl+D"); null takes it away. Menu and page both follow it. */
  keys?: Partial<Record<CommandId, string | null>>
  /** Built-in features to turn off. `updater`: no update checks, no Check for Updates…, no Updates section, no "updated" note. */
  disable?: { updater?: boolean }
  /** Extra groups in the settings dialog, before Updates: the host renders the rows (`SettingRow` from `@/components/ui/settings`). */
  settings?: ExtSettings[]
}

/** A group in the settings dialog. */
export interface ExtSettings {
  id: string
  /** The group's label, as shown. */
  title: string
  /** A lucide icon before the label. */
  icon?: ReactNode
  Body: ComponentType
}

/**
 * What the main window has selected: the project (its GitHub `owner/name` and web address when it
 * has a GitHub remote), the section of the graph area, and what is open there. A commit or a branch
 * only while its diff is open, or a branch tab or linked worktree being shown; an issue, a pull
 * request or a run while it is picked. Titles are filled in as far as they have loaded ("" until then).
 */
export type { SelectionContext as RetraceContext } from "@/lib/context"

/** The selection now; the same object until it changes (fits `useSyncExternalStore`). Never asks the backend. */
export { currentContext, subscribeContext } from "@/lib/context"

/** Show a project, as clicking it in the projects list does. */
export { selectProject } from "@/lib/commands"

/**
 * Where tooltips, popovers, menus and selects open: the page's body unless set. A floating panel
 * stacked above the app puts its own inside itself, so they show above it.
 */
export { PortalContainer } from "@/components/ui/layer"

export { mount } from "./mount"
