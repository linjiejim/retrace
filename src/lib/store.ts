import type { GhSection, SortKey } from "./board"
import { createStore } from "./observable"
import { DEFAULT_FOCUS_LAYOUT, DEFAULT_LAYOUT, DEFAULT_SHELL_LAYOUT, FOCUS_PANELS, fitViews, hostSlots, isValid, PANELS, SHELL_PANELS, type Node } from "./layout"
import type { Candidate } from "./types"
import type { LangPref } from "./i18n"

export { createStore, useStore } from "./observable"

/** `branch`: a folded branch's row, showing everything it adds to the trunk. */
export type Selection = { kind: "commit"; hash: string } | { kind: "worktree" } | { kind: "compare" } | { kind: "branch"; tip: string }

/** The add-projects dialog: type a path (browser), or tick the repositories found inside a folder. */
export type AddState = { step: "path" } | { step: "pick"; candidates: Candidate[] }

export interface UiState {
  projectId: string | null
  /** Tab per project: `tree:<path>`, `branch:<name>` or `pr:<number>`. */
  tabs: Record<string, string>
  /** The branch opened from the 分支 menu, per project (at most one). */
  branchTabs: Record<string, string[]>
  /** The pull request opened as a tab, per project (at most one). */
  prTabs: Record<string, number>
  selection: Selection | null
  file: { path: string; oldPath: string | null } | null
  /**
   * No file on purpose: the message or PR card fills the area and no diff shows, and no file is
   * picked for you. A pull request opens like this; clicking the selected file again comes back here.
   */
  noFile: boolean
  /** Bumped when the user picks a file, so continuous reading scrolls to it (scrolling itself doesn't). */
  jump: number
  /** Files in the order the changes list shows them (tree order, collapsed folders skipped). */
  fileOrder: string[]
  query: string
  focusArea: "graph" | "changes"
  /** Diff takes the whole window. */
  focusMode: boolean
  /** The diff (or file preview) area is shown. Clicking its selected graph row deselects it and closes it. */
  diffOpen: boolean
  /** File previewed in the files view: a path in the selected version. */
  preview: string | null
  /** The graph lists only this file's commits (set by picking a file in the files view). */
  historyFile: string | null
  settingsOpen: boolean
  /** Merges folded: the ones opened, per project. */
  expandedMerges: Record<string, string[]>
  /** Other branches folded: the ones opened, by name, per project. */
  openBranches: Record<string, string[]>
  /** Rows the graph had loaded when a merge was opened or closed: the new history loads as deep. */
  historyDepth: number
  adding: AddState | null
  /** A fetch from the remote is running. */
  fetching: boolean
  /**
   * What the graph area shows: the commits, or the project's issues, pull requests or Actions runs,
   * or a section a host app adds (src/ext.ts). The same for every project.
   */
  section: Section
  /** A day picked on Home's heatmap (`YYYY-MM-DD`): the Commits list scrolls to it, then clears it. */
  commitDay: string | null
  /** Whether each section's detail was open when it was left; it comes back that way. */
  detailOpen: Partial<Record<Section, boolean>>
  /** The issue and the workflow run picked in their sections (the pull request is the PR tab). */
  issue: number | null
  run: number | null
  /** The file shown in the Files section, per project. */
  filesAt: Record<string, string>
  /** The worktree whose files that section shows, per project; the main one unless picked. */
  filesTree: Record<string, string>
  /** Notes can be written on the file shown in the Files section. */
  noting: boolean
  /** What is picked in each host section (its row's key), for the current project. */
  picks: Record<string, string>
  /** ↑ / ↓ in the PR section: the row to open with → or Enter (opening each would read and fetch it). */
  prCursor: number | null
  /** The filter typed in a GitHub section or in Files. */
  ghQuery: string
}

/** The built-in sections, or a host app's own (its `ExtSection.id`). `home`: the project at a glance, first and where a project opens. */
export type Section = "home" | "files" | "commits" | GhSection | (string & {})

export const isGhSection = (s: string): s is GhSection => s === "issues" || s === "prs" || s === "actions"

export interface Prefs {
  diffStyle: "split" | "unified"
  /** One file at a time, or every changed file stacked for continuous reading. */
  diffView: "file" | "all"
  listMode: "tree" | "list"
  /** Left of the diff: this selection's changes, or every file in the selected version. */
  changesMode: "changes" | "files"
  /** Changes leave out test files (lib/test-files.ts): the list and the diff read continuously. */
  hideTests: boolean
  /** The Files section lists only the files agents work by (lib/agent-files.ts). */
  agentFilesOnly: boolean
  /** Width of the Files section's tree. */
  filesWidth: number
  /** Markdown and SVG previews: rendered, or their source. */
  rendered: boolean
  /** The selected commit's message body above the diff (folded away when false). */
  commitBody: boolean
  /** The Commits section: the trunk's commits as a list, or the graph of every tree and branch. */
  commitsView: "list" | "graph"
  /** The window's zoom, 1 = 100% (⌘+ / ⌘- / ⌘0, src/lib/zoom.ts). */
  zoom: number
  /** UI language; "system" follows the macOS language. */
  language: LangPref
  wrap: boolean
  layout: Node
  /** Focus mode's own split (the file list and the diff). */
  focusLayout: Node
  /** The layout in a host's shell (src/ext.ts `shell`): only its sizes change. */
  shellLayout: Node
  projectsCollapsed: boolean
  /** Graph: also draw the other local branches, and optionally remote ones. */
  otherBranches: boolean
  remoteBranches: boolean
  /** Graph: first-parent chains only, each merge folded until opened. */
  foldMerges: boolean
  /** Graph: each other branch drawn as one row at its tip until opened. */
  foldBranches: boolean
  /** The commit filter also looks in the message bodies (asks git). */
  searchBodies: boolean
  /** Look for a new release at launch and every few hours, and install it. */
  autoUpdate: boolean
  /** Groups folded in the projects list. */
  collapsedGroups: string[]
  /** Icons in the changes and files lists. */
  fileIcons: FileIconTheme
  /** The GitHub sections' filters per project. */
  github: Record<string, GitHubView>
  /**
   * Per section, a saved view offered in every project that was picked last: switching projects
   * stays on it. Cleared by picking any other view.
   */
  ghFollow: Partial<Record<GhSection, string>>
}

/** The GitHub sections' filters for one project: states, and facet values (see `lib/board.ts`). */
export interface GitHubView {
  issueState: "open" | "closed" | "all"
  prState: "open" | "merged" | "closed" | "all"
  issues: Record<string, string[] | undefined>
  prs: Record<string, string[] | undefined>
  actions: Record<string, string[] | undefined>
  /** Per section: the view the list was last set from, and how it is grouped and sorted (see `shapeOf`). */
  shape?: Partial<Record<GhSection, { view: string; group: string | null; sort: SortKey }>>
  /** Folded groups per section, as `<grouping>\n<value>`. */
  folded?: Partial<Record<GhSection, string[]>>
}

export const DEFAULT_GITHUB_VIEW: GitHubView = { issueState: "open", prState: "open", issues: {}, prs: {}, actions: {} }

export type FileIconTheme = "minimal" | "outline" | "color" | "letters"

// v2: the layout became a tree and diff lines stopped wrapping by default.
// v3: the default layout changed (two columns) and presets went away; v2 keeps everything but the layout.
const PREFS_KEY = "retrace.ui.v3"
const OLD_PREFS_KEY = "retrace.ui.v2"
/** The Files section's tree, until its edge is dragged. */
export const FILES_WIDTH = 300
const defaults: Prefs = {
  diffStyle: "split",
  diffView: "file",
  listMode: "tree",
  changesMode: "changes",
  hideTests: false,
  agentFilesOnly: false,
  filesWidth: FILES_WIDTH,
  rendered: true,
  commitBody: true,
  commitsView: "list",
  zoom: 1,
  language: "system",
  wrap: false,
  layout: DEFAULT_LAYOUT,
  focusLayout: DEFAULT_FOCUS_LAYOUT,
  shellLayout: DEFAULT_SHELL_LAYOUT,
  projectsCollapsed: false,
  otherBranches: false,
  remoteBranches: false,
  foldMerges: false,
  foldBranches: true,
  searchBodies: false,
  autoUpdate: true,
  collapsedGroups: [],
  fileIcons: "color",
  github: {},
  ghFollow: {},
}

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    const stored = raw ? JSON.parse(raw) : { ...JSON.parse(localStorage.getItem(OLD_PREFS_KEY) ?? "{}"), layout: undefined }
    const saved = { ...defaults, ...stored }
    if (!isValid(saved.layout)) saved.layout = DEFAULT_LAYOUT
    if (!isValid(saved.focusLayout, FOCUS_PANELS)) saved.focusLayout = DEFAULT_FOCUS_LAYOUT
    if (!isValid(saved.shellLayout, SHELL_PANELS)) saved.shellLayout = DEFAULT_SHELL_LAYOUT
    if (typeof saved.zoom !== "number" || !(saved.zoom >= 0.5 && saved.zoom <= 2)) saved.zoom = 1
    return saved
  } catch {
    return defaults
  }
}

export const prefs = createStore<Prefs>(loadPrefs())
/** Every change is stored, except the ones made through `previewPrefs`. */
export const savePrefs = () => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs.get()))
let previewing = false
prefs.subscribe(() => {
  if (!previewing) savePrefs()
})

/**
 * The saved layouts with the host's views (src/ext.ts `views`), once the host is known (`mount`):
 * new ones go in at the right edge, ones it no longer has go. Without a host: nothing changes.
 */
export function fitHostViews() {
  const p = prefs.get()
  const hosts = hostSlots()
  const layout = fitViews(p.layout, PANELS, hosts)
  const focusLayout = fitViews(p.focusLayout, FOCUS_PANELS, hosts)
  if (layout !== p.layout || focusLayout !== p.focusLayout) prefs.set({ layout, focusLayout })
}

/** Change the prefs on screen only (a divider mid-drag); `savePrefs()`, or the next `prefs.set`, stores them. */
export function previewPrefs(patch: Partial<Prefs>) {
  previewing = true
  try {
    prefs.set(patch)
  } finally {
    previewing = false
  }
}

const LAST_PROJECT = "retrace.project"
export const ui = createStore<UiState>({
  projectId: localStorage.getItem(LAST_PROJECT),
  tabs: {},
  branchTabs: {},
  prTabs: {},
  selection: null,
  file: null,
  noFile: false,
  jump: 0,
  fileOrder: [],
  query: "",
  focusArea: "graph",
  focusMode: false,
  diffOpen: false,
  preview: null,
  historyFile: null,
  settingsOpen: false,
  expandedMerges: {},
  openBranches: {},
  historyDepth: 0,
  adding: null,
  fetching: false,
  section: "home",
  commitDay: null,
  detailOpen: {},
  issue: null,
  run: null,
  filesAt: {},
  filesTree: {},
  noting: false,
  picks: {},
  prCursor: null,
  ghQuery: "",
})
ui.subscribe(() => {
  const id = ui.get().projectId
  if (id) localStorage.setItem(LAST_PROJECT, id)
})

export function selectionKey(s: Selection | null): string {
  if (!s) return ""
  return s.kind === "commit" ? s.hash : s.kind === "branch" ? `branch:${s.tip}` : s.kind
}
