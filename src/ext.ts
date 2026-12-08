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
}

export { mount } from "./mount"
