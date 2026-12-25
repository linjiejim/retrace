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
  /**
   * Rendered next to the app, inside its providers (React Query, tooltips, icons) and remounted with
   * it when the language changes. For floating things such as a panel.
   */
  overlay?: ComponentType
  /** Extra commands, at the top of the View menu. */
  commands?: ExtCommand[]
  /** A built-in command's shortcut, in menu syntax ("CmdOrCtrl+D"); null takes it away. Menu and page both follow it. */
  keys?: Partial<Record<CommandId, string | null>>
  /**
   * Built-in features to turn off. `updater`: no update checks, no Check for Updates…, no Updates
   * section, no "updated" note. `trayProjects`: the menu bar icon lists no projects (just Open and Quit).
   */
  disable?: { updater?: boolean; trayProjects?: boolean }
  /** The UI language, fixed: no Language setting. Without it Retrace follows the setting (the system's by default). */
  language?: "zh" | "en"
  /**
   * The host draws the window and puts Retrace's part (the graph with its sections, the changes, the
   * diff) where it wants; Retrace's projects list goes in the host's sidebar (`ProjectList`) and its
   * settings on the host's page (`RetraceSettings`). See `ExtShell`.
   */
  shell?: ExtShell
  /** Sections of the graph area after Home · Files · Commits · Issues · PRs · Actions, on ⌘7 onwards (menu bar's View menu and the page). */
  sections?: ExtSection[]
  /** A mark at the right end of each row in the projects list (hidden while the row is hovered, like its others). */
  projectBadge?: ComponentType<{ project: ExtProject }>
  /** Buttons after "Copy as task" on an issue's detail and a failed run's, and on a pull request's card. */
  taskActions?: TaskAction[]
  /** Where the notes written in the Files section go: its button beside them, in place of "Copy notes" (which moves into their list). */
  noteAction?: NoteAction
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
  /**
   * Rendering the window failed: what was thrown, and React's list of the components it was in.
   * Retrace has written it to the console and shows its error page (what went wrong in a line, and
   * Reload) in the window's place. For the host's own log; what it throws is ignored.
   */
  onError?: (error: unknown, componentStack: string | undefined) => void
}

/**
 * A host's window around Retrace. With one, Retrace's part has a fixed layout (the list over the
 * changes and the diff, sizes kept, views not movable), no traffic-light room or logo in its headers,
 * no Show Projects or Restore Default Layout, and no settings dialog of its own.
 */
export interface ExtShell {
  /**
   * The window. `workspace` is Retrace's part: keep it mounted and hide it with CSS while something
   * else shows, so it keeps its state.
   */
  Frame: ComponentType<{ workspace: ReactNode }>
  /** Whether Retrace's part shows now. Retrace's keys (↑ ↓ j k, F, L, Esc, its ⌘ shortcuts) act only then; the host's commands always. */
  active: () => boolean
  /** Shows Retrace's part: a Retrace command from the menu bar and the jumps below call it first. */
  activate: () => void
  /** Settings… (⌘,) opens the host's settings. */
  openSettings: () => void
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

/** The host's button on the notes written in the Files section. */
export interface NoteAction {
  /** The button's text, as shown (the host translates it). */
  label: string
  icon?: ReactNode
  run: (subject: NoteSubject) => void
}

/** The notes on one worktree's files, as they are when the button is pressed. */
export interface NoteSubject {
  project: NonNullable<SelectionContext["project"]>
  /** All of them as Markdown: what the line numbers are of, then each file with its notes, their lines and the text there. */
  text: string
  notes: { id: string; path: string; lines: [number, number] | null; text: string }[]
  /** These got where they were going (by id): takes them away. Call it once that's certain; until then they stay. */
  done: (ids: string[]) => void
}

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
  /** Unique, and not one of the built-in ones: also `RetraceContext.section` while it's shown. */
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
 * does. `showSection`: a section, as ⌘1–⌘7 do (false when the project hasn't it: a toast says so).
 * `showItem`: a host section's row, picked with its detail open. `showPr`: a pull request of this
 * project in the PR section. `showBranch`: a branch's commits (its worktree's tab, or a branch tab;
 * false when the project hasn't the branch, locally or on a remote).
 */
export { selectProject, showBranch, showItem, showPr, showSection } from "@/lib/jumps"

/** Retrace's projects list for a shell's sidebar: the filter, add (project or group), groups, pins, dragging, each row's menu. */
export { ProjectList } from "@/components/app/ProjectsPanel"

/**
 * Retrace's settings for a shell's settings page, as grouped sections: diff and files, repositories,
 * open with (the Language row too unless `language` is set). `ThemeSetting` is the appearance row on
 * its own, for wherever the host keeps it.
 */
export { RetraceSettings, ThemeSetting } from "@/components/app/SettingsDialog"

/**
 * The bar on top of every view (title-bar height where it touches the window's top edge, room for
 * the traffic lights in the top-left corner, the grip that moves the view). A host view's header.
 */
export { PanelHeader as ViewHeader } from "@/components/layout/LayoutView"

/**
 * Pictures of the host's own opened as Retrace opens its: large over the window, ← / → through the
 * set, zoomed and dragged. Each has its address (`src`), or `load` to read it when it's shown.
 */
export { openImages } from "@/lib/image-view"
export type { ViewImage } from "@/lib/image-view"

/**
 * Where tooltips, popovers, menus and selects open: the page's body unless set. A floating panel
 * stacked above the app puts its own inside itself, so they show above it.
 */
export { PortalContainer } from "@/components/ui/layer"

export { mount } from "./mount"
