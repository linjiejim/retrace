// The whole contract between Retrace and an app that hosts it (Jim Hub's desktop app does). A host
// builds its own page and Tauri crate around Retrace's sources, calls `mount(extensions)` instead of
// Retrace's `main.tsx`, and `retrace_lib::run_with(context, extend)` instead of `run()`.
//
// Only what is exported here is promised. Everything else under `src/` and `src-tauri/` may change
// in any release. Without extensions Retrace looks and behaves exactly as it does on its own.
// See docs/specs (local) 20261208-host-extensions.

import type { ComponentType, ReactNode } from "react"
import type { CommandId } from "@/lib/commands"
import type { SelectionContext } from "@/lib/context"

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
  /** Sections of the graph area after Commits · Issues · PRs · Actions, on ⌘5 onwards (menu bar's View menu and the page). */
  sections?: ExtSection[]
  /** A mark at the right end of each row in the projects list (hidden while the row is hovered, like its others). */
  projectBadge?: ComponentType<{ project: ExtProject }>
  /** Buttons after "Copy as task" on an issue's detail and a failed run's, and on a pull request's card. */
  taskActions?: TaskAction[]
  /**
   * Views of the host's own, in the window's layout like the built-in four: docked anywhere by the
   * grip on their header, resized by the dividers, kept in the saved layout. A new one goes in as
   * a column at the right edge. While `useShown` says no it keeps its place and takes no space.
   */
  views?: ExtView[]
  /**
   * Something picked in the main window that can be quoted: text selected inside an issue's or a
   * pull request's description or one of their comments (told when the selection settles), or lines
   * picked by their numbers in a diff. Only new picks are told; the host decides when its own UI
   * for one goes away. Without it nothing is watched and lines in a diff can't be picked.
   */
  onExcerpt?: (excerpt: ExtExcerpt) => void
}

/** What was picked, where it shows (in the window, for something placed beside it), and where it's from. */
export interface ExtExcerpt {
  /** The picked text, at most 2000 characters (the lines' text for a diff, as far as the diff has them). */
  text: string
  rect: { x: number; y: number; w: number; h: number }
  project: { id: string; repo: string | null }
  source:
    | {
        kind: "issue" | "pr"
        number: number
        title: string
        url: string
        /** Picked in a comment, not the description. */
        comment?: { url: string; author: string | null }
      }
    | {
        kind: "diff"
        path: string
        /** First and last line, 1-based, on `side`. */
        lines: [number, number]
        side: "old" | "new"
        /** The pull request the diff is shown for. */
        pr?: number
        /** The commit the diff is of. */
        commit?: string
      }
}

/** A host's view in the layout. */
export interface ExtView {
  /** Unique, and not one of the built-in views (projects, changes, graph, diff). */
  id: string
  /** Its name, as shown (the host translates it): the grip's tooltip and the label while dragging. */
  title: string
  /** Its width when it docks into a row (a column of its own), in px. */
  width: number
  /** The smallest it can get, in px. */
  min: { w: number; h: number }
  /** A hook: whether it shows now. */
  useShown: () => boolean
  /** What it shows. Put a `ViewHeader` on top: it carries the grip, and clears the traffic lights in the top-left corner. */
  Body: ComponentType
}

/** A button the host adds where a task can start: an issue, a failed run, a pull request. */
export interface TaskAction {
  id: string
  /** The button's text, as shown (the host translates it). */
  label: string
  /** A lucide icon before the text. */
  icon?: ReactNode
  run: (subject: TaskSubject) => void
}

/**
 * What a task action was pressed on: the context as `currentContext()` gives it while just that
 * issue, pull request or run is picked (the project, the section, the one thing and its title), and
 * which of the three it is.
 */
export type TaskSubject = SelectionContext & { kind: "issue" | "pr" | "run"; project: NonNullable<SelectionContext["project"]> }

/** A project as a host section sees it: its folder (the id) and its GitHub `owner/name` (null without a GitHub remote, or not read yet). */
export interface ExtProjectRef {
  id: string
  repo: string | null
}

/** A row of the projects list: the project and its name. */
export interface ExtProject extends ExtProjectRef {
  name: string
}

/**
 * A section of the graph area. Retrace keeps what is picked in it (a row's key, per section, reset
 * when the project changes): clicking a row picks it and opens the detail, clicking it again closes
 * it, ↑ / ↓ (j / k) step through `keys`, → and Enter open the detail, ⌘D toggles it, F focuses it.
 */
export interface ExtSection {
  /** Unique, and not one of the built-in four: also `RetraceContext.section` while it's shown. */
  id: string
  /** The tab's text, as shown (the host translates it). */
  label: string
  /** The tab's icon (a lucide icon). */
  icon: ComponentType<{ className?: string }>
  /** Whether a project has this section; without it the project shows its commits. `repo` is null without a GitHub remote. */
  available: (project: ExtProjectRef) => boolean
  /** A hook, called while the tab shows: the number on it; `alert` colours it, `hint` says why (tooltip and screen readers). Undefined: no number. */
  useCount?: (project: ExtProjectRef) => { n: number; alert?: boolean; hint?: string } | undefined
  /** The list under the header rows; it shows `picked` as the current row and calls `onPick` when a row is clicked. */
  List: ComponentType<{ project: ExtProjectRef; picked: string | null; onPick: (key: string) => void }>
  /** The detail area while it's open; `close` is Retrace's focus and close buttons, for the end of its header. */
  Detail: ComponentType<{ project: ExtProjectRef; picked: string | null; close: ReactNode }>
  /** The end of the title row (a GitHub section has its filter, refresh and GitHub link there). */
  Tools?: ComponentType<{ project: ExtProjectRef }>
  /** The row under the title row (a GitHub section has its view, state and facets there). */
  Filters?: ComponentType<{ project: ExtProjectRef }>
  /** The rows' keys as listed now, top to bottom, for ↑ / ↓. Read from what the host already has; called on each key press. */
  keys: (project: ExtProjectRef) => string[]
  /** The picked row's title and address, for `currentContext()` (as far as known; never fetch for it). */
  describe?: (project: ExtProjectRef, key: string) => { title: string; url: string | null } | undefined
  /** The changes column stays: false (the default) hides it, as in Issues and Actions. */
  changes?: boolean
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
 * request, a run or a host section's row (`item`, named by its `describe`) while it is picked.
 * Titles are filled in as far as they have loaded ("" until then).
 */
export type { SelectionContext as RetraceContext } from "@/lib/context"

/** The selection now; the same object until it changes (fits `useSyncExternalStore`). Never asks the backend. */
export { currentContext, subscribeContext } from "@/lib/context"

/**
 * Jumps, for a host's own buttons. `selectProject`: a project, as clicking it in the projects list
 * does. `showSection`: a section, as ⌘1–⌘5 do (false when the project hasn't it: a toast says so).
 * `showItem`: a host section's row, picked with its detail open. `showPr`: a pull request of this
 * project in the PR section. `showBranch`: a branch's commits (its worktree's tab, or a branch tab;
 * false when the project hasn't the branch, locally or on a remote).
 */
export { selectProject, showBranch, showItem, showPr, showSection } from "@/lib/commands"

/**
 * The bar on top of every view (title-bar height where it touches the window's top edge, room for
 * the traffic lights in the top-left corner, the grip that moves the view). A host view's header.
 */
export { PanelHeader as ViewHeader } from "@/components/layout/LayoutView"

/**
 * Where tooltips, popovers, menus and selects open: the page's body unless set. A floating panel
 * stacked above the app puts its own inside itself, so they show above it.
 */
export { PortalContainer } from "@/components/ui/layer"

export { mount } from "./mount"
