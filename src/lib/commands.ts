// Actions shared by the native menu, keyboard shortcuts and buttons. They work on the stores
// directly, so they run whether or not the view that shows the result is on screen.

import { api, pickFolders } from "./api"
import { keyNav } from "./keys"
import { t } from "./i18n"
import { defaultFocusLayout, defaultLayout } from "./layout"
import { queryClient } from "./query"
import { isGhSection, prefs, selectionKey, ui, type Section, type Selection } from "./store"
import { labelChanges, readBoard, undoChange, type Board } from "./board"
import type { ExtCommand, ExtProjectRef, ExtSection } from "@/ext"
import { activateWorkspace, extSection, shell } from "./extensions"
import { repoOf } from "./github"
import type { IssueDetail, Issues, ItemState, Label, Overview, Project, PullRequest, PullRequests, StateChange } from "./types"
import { isTestFile } from "./test-files"
import { checkForUpdates } from "./updater"
import { zoomIn, zoomOut, zoomReset } from "./zoom"
import { boardQuery, branchKey, invalidateProject, prKey, summaryQuery, treeKey } from "@/hooks/queries"
import { notify } from "@/components/ui/toast"

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A project opens at its Home; a jump that wants another section shows it right after. */
export function selectProject(id: string) {
  ui.set({ projectId: id, section: "home", selection: null, file: null, preview: null, historyFile: null, query: "", focusMode: false, diffOpen: false, issue: null, run: null, picks: {}, prCursor: null, ghQuery: "", detailOpen: {} })
}

/**
 * Whether a project has a section, as far as its overview has been read (not yet read: assume it
 * does, so the section doesn't flicker away). The GitHub ones need a GitHub remote; a host's says itself.
 */
export function sectionAvailable(section: Section, projectId: string | null, ov: Pick<Overview, "webUrl"> | undefined): boolean {
  if (section === "home" || section === "files" || section === "commits") return true
  if (isGhSection(section)) return !ov || !!ov.webUrl
  const host = extSection(section)
  if (!host || !projectId) return false
  return !ov || host.available({ id: projectId, repo: repoOf(ov.webUrl) })
}

function available(section: Section): boolean {
  const { projectId } = ui.get()
  return sectionAvailable(section, projectId, projectId ? queryClient.getQueryData<Overview>(["overview", projectId]) : undefined)
}

/** The section the graph area shows: one the project doesn't have (GitHub's, without GitHub) shows its commits. */
export function currentSection(): Section {
  const s = ui.get()
  return available(s.section) ? s.section : "commits"
}

/** Whether a section has something picked to show in the detail. */
export function picked(section: Section): boolean {
  const s = ui.get()
  if (section === "issues") return s.issue !== null
  if (section === "actions") return s.run !== null
  if (section === "prs") return isPrTab()
  if (section === "commits") return true
  return !!s.picks[section]
}

/**
 * Show a section of the graph area. Each one comes back with its detail open or closed as it was
 * left. False when it can't be shown (a project without GitHub, or without that host section).
 */
export function showSection(section: Section): boolean {
  const s = ui.get()
  if (!available(section)) {
    const host = extSection(section)
    notify.info(host ? t("This project has no {section} section", { section: host.label }) : t("This project has no GitHub remote"))
    return false
  }
  // What is on screen, not what was last chosen: a project without GitHub shows its commits.
  const shown = currentSection()
  if (shown === section && s.section === section) return true
  ui.set({
    section,
    detailOpen: { ...s.detailOpen, [shown]: s.diffOpen },
    diffOpen: shown === section ? s.diffOpen : !!s.detailOpen[section] && picked(section),
    focusMode: false,
    focusArea: "graph",
    ghQuery: "",
    prCursor: null,
  })
  return true
}

/** An issue's row was clicked: show it, or close it when it's already shown (like a commit's row). */
export function pickIssue(n: number) {
  const s = ui.get()
  if (s.issue === n && s.diffOpen) return ui.set({ issue: null, diffOpen: false, focusMode: false })
  ui.set({ issue: n, diffOpen: true, focusArea: "graph" })
}

export function pickRun(id: number) {
  const s = ui.get()
  if (s.run === id && s.diffOpen) return ui.set({ run: null, diffOpen: false, focusMode: false })
  ui.set({ run: id, diffOpen: true, focusArea: "graph" })
}

/** A pull request's row in the PR section: open it as the PR tab (its card and files), or close it when shown. */
export function pickPr(n: number) {
  const s = ui.get()
  // Back to the list for ↑ / ↓, like picking an issue or a commit.
  ui.set({ prCursor: null, focusArea: "graph" })
  if (s.projectId && s.tabs[s.projectId] === prKey(n) && s.diffOpen) return ui.set({ diffOpen: false, focusMode: false })
  openPullRequest(n)
}

/** From an issue, a run or a check: the pull request in its section. */
export function showPr(n: number) {
  if (showSection("prs")) openPullRequest(n)
}

/** From a pull request: an issue it closes, in the Issues section. */
export function showIssue(n: number) {
  if (showSection("issues")) ui.set({ issue: n, diffOpen: true })
}

/** From a check: the run in the Actions section. */
export function showRun(id: number) {
  if (showSection("actions")) ui.set({ run: id, diffOpen: true })
}

/** A row of a host section was clicked: show it, or close it when it's already shown (like an issue's row). */
export function pickItem(section: string, key: string) {
  const s = ui.get()
  if (s.picks[section] === key && s.diffOpen) return ui.set({ picks: withPick(s.picks, section, null), diffOpen: false, focusMode: false })
  ui.set({ picks: withPick(s.picks, section, key), diffOpen: true, focusArea: "graph" })
}

/** From elsewhere: a host section's row, shown in its section. False when the project hasn't the section. */
export function showItem(section: string, key: string): boolean {
  if (!showSection(section)) return false
  ui.set((s) => ({ picks: withPick(s.picks, section, key), diffOpen: true, focusArea: "graph" }))
  return true
}

/** ↑ / ↓ in a host section: the next row as listed; the detail follows when it's open. */
export function stepItem(section: ExtSection, project: ExtProjectRef, dir: 1 | -1) {
  const keys = section.keys(project)
  if (!keys.length) return
  const current = ui.get().picks[section.id]
  const at = current ? keys.indexOf(current) : -1
  const next = keys[at < 0 ? (dir > 0 ? 0 : keys.length - 1) : Math.min(keys.length - 1, Math.max(0, at + dir))]
  if (next !== current) ui.set((s) => ({ picks: withPick(s.picks, section.id, next) }))
}

function withPick(picks: Record<string, string>, section: string, key: string | null): Record<string, string> {
  const next = { ...picks }
  if (key === null) delete next[section]
  else next[section] = key
  return next
}

/**
 * A branch by name, in the commits section: the tab of the worktree it's checked out in, else a
 * branch tab (as the 分支 menu opens one), local or on a remote. False when the project hasn't it.
 */
export function showBranch(name: string): boolean {
  const id = ui.get().projectId
  const ov = id ? queryClient.getQueryData<Overview>(["overview", id]) : undefined
  if (!id || !ov) return false
  const tree = ov.trees.find((w) => !w.bare && w.branch === name)
  const branch = tree ? undefined : (ov.branches.find((b) => !b.remote && b.name === name) ?? ov.branches.find((b) => b.remote && b.name.endsWith(`/${name}`)))
  if (!tree && !branch) return false
  showSection("commits")
  const shown = { selection: null, file: null, historyFile: null, focusMode: false }
  if (tree) ui.set((s) => ({ ...shown, tabs: { ...s.tabs, [id]: treeKey(tree.path) } }))
  else ui.set((s) => ({ ...shown, branchTabs: { ...s.branchTabs, [id]: [branch!.name] }, tabs: { ...s.tabs, [id]: branchKey(branch!.name) } }))
  return true
}

/** A graph row was clicked: open its diff, or deselect it when its diff is already open. */
export function pickRow(sel: Selection) {
  const s = ui.get()
  if (selectionKey(s.selection) === selectionKey(sel) && s.diffOpen) {
    return ui.set({ selection: null, file: null, diffOpen: false, focusMode: false, focusArea: "graph" })
  }
  // A pull request's whole change opens as its description; anything else shows a diff right away.
  const pr = sel.kind === "compare" && isPrTab()
  ui.set({ selection: sel, diffOpen: true, focusArea: "graph", noFile: pr, ...(pr ? { file: null } : {}) })
}

/** The shown tab is a pull request. */
export function isPrTab(): boolean {
  const { projectId, tabs } = ui.get()
  return !!projectId && !!tabs[projectId]?.startsWith("pr:")
}

export function openFile(file: { path: string; oldPath: string | null }) {
  // Asked for by name (a review comment, See changes): a test file brings the hidden ones back.
  if (prefs.get().hideTests && isTestFile(file.path)) prefs.set({ hideTests: false })
  ui.set({ file, noFile: false, focusArea: "changes", jump: Date.now(), diffOpen: true })
}

/**
 * A file in the changes list was clicked. Clicking the one already shown deselects it: the
 * commit message or PR card is left on its own, or, where there is none (uncommitted changes,
 * everything since the trunk), the diff closes.
 */
export function clickFile(file: { path: string; oldPath: string | null }) {
  const s = ui.get()
  if (s.diffOpen && !s.noFile && s.file?.path === file.path) {
    const card = s.selection?.kind === "commit" || (s.selection?.kind === "compare" && isPrTab())
    return ui.set({ file: null, noFile: true, ...(card ? {} : { diffOpen: false, focusMode: false }) })
  }
  openFile(file)
}

/** A file of the Files section: shown there, for this project. */
export function showFile(path: string) {
  ui.set((s) => (s.projectId ? { filesAt: { ...s.filesAt, [s.projectId]: path } } : {}))
}

/** From the Files section to the commits, at the worktree its files are in. */
function commitsOf(tree: string | null) {
  showSection("commits")
  ui.set((s) => ({ tabs: s.projectId && tree ? { ...s.tabs, [s.projectId]: treeKey(tree) } : s.tabs, historyFile: null, focusMode: false }))
}

/** What isn't committed yet in a file, as a diff. */
export function showFileChanges(file: { path: string; oldPath: string | null }, tree: string) {
  commitsOf(tree)
  prefs.set({ changesMode: "changes" })
  ui.set({ selection: { kind: "worktree" } })
  openFile(file)
}

/** The commits that changed a file, in the graph. */
export function showFileCommits(path: string, tree: string | null) {
  commitsOf(tree)
  ui.set({ historyFile: path, diffOpen: false })
}

/** A file picked in the files view: preview it, and narrow the graph to its history. In the Files section (a link in a file): just show it. */
export function openPreview(path: string) {
  if (currentSection() === "files") return showFile(path)
  ui.set({ preview: path, historyFile: path, focusArea: "changes", diffOpen: true })
}

/** Narrow the graph to one file's commits, or (null) back to all of them. */
export function showFileHistory(path: string | null) {
  ui.set({ historyFile: path })
}

/** A web link, in the browser chosen in settings (the system default unless set). */
export function openLink(url: string) {
  api.openUrl(url).catch((e) => notify.error(message(e)))
}

/** Open a pull request of the current project as its tab (one per project, like a branch). */
export function openPullRequest(n: number) {
  const id = ui.get().projectId
  if (!id) return
  // Already the shown tab: just show its change again (an empty selection would stay empty).
  if (ui.get().tabs[id] === prKey(n)) return ui.set((s) => ({ diffOpen: true, selection: s.selection ?? { kind: "compare" }, ...(s.selection ? {} : { file: null, noFile: true }) }))
  ui.set((s) => ({
    prTabs: { ...s.prTabs, [id]: n },
    tabs: { ...s.tabs, [id]: prKey(n) },
    selection: null,
    file: null,
    // Opened to read it: its description fills the area until a file is picked.
    noFile: true,
    historyFile: null,
    focusMode: false,
    diffOpen: true,
  }))
}

export function closeDiff() {
  ui.set({ diffOpen: false, focusMode: false })
}

/** The worktree the current tab shows; branch tabs use the main worktree. */
function currentTreePath(): string | null {
  const { projectId, tabs } = ui.get()
  if (!projectId) return null
  const ov = queryClient.getQueryData<Overview>(["overview", projectId])
  const key = tabs[projectId] ?? ""
  if (key.startsWith("tree:") && ov?.trees.some((t) => t.path === key.slice(5))) return key.slice(5)
  return ov?.trees.find((t) => t.isMain)?.path ?? projectId
}

function openCurrent(how: "finder" | "terminal" | "editor") {
  const { projectId } = ui.get()
  const path = currentTreePath()
  if (!projectId || !path) return notify.info(t("Pick a project first"))
  api.open(projectId, path, how).catch((e) => notify.error(message(e)))
}

/**
 * A file or folder of the open project (`rel`, a path inside the repository) shown in Finder or opened
 * in the editor. `tree`: the worktree it's in; by default the current tab's (the main one for commits).
 */
export function openInProject(rel: string, how: "reveal" | "editor", tree?: string) {
  const { projectId } = ui.get()
  const root = tree ?? currentTreePath()
  if (!projectId || !root) return
  api.open(projectId, `${root.replace(/\/+$/, "")}/${rel}`, how).catch((e) => notify.error(message(e)))
}

/** The current project's repository on GitHub. */
async function openOnGitHub() {
  const { projectId } = ui.get()
  if (!projectId) return notify.info(t("Pick a project first"))
  try {
    // Cached data will do, even stale: refetching runs `git status` in every worktree first.
    const { webUrl } = await queryClient.query({ ...summaryQuery(projectId), staleTime: "static" })
    if (!webUrl) return notify.info(t("This project has no GitHub remote"))
    openLink(webUrl)
  } catch (e) {
    notify.error(message(e))
  }
}

/** Everything read from GitHub for a project, read again (job logs don't change). */
export function refreshGitHub(id: string) {
  for (const key of ["pulls", "pull", "issues", "issue", "runs", "run", "trunkRuns", "ghViewer", "repoLabels"]) queryClient.invalidateQueries({ queryKey: [key, id] })
}

/** An issue's or a pull request's labels, wherever they are on screen: the lists, its detail, its PR card. */
function showLabels(id: string, number: number, labels: Label[]) {
  const item = <T extends { number: number; labels: Label[] }>(x: T): T => (x.number === number ? { ...x, labels } : x)
  const list = <T extends { items: { number: number; labels: Label[] }[] }>(d: T | undefined) => (d && d.items.some((x) => x.number === number) ? { ...d, items: d.items.map(item) } : d)
  queryClient.setQueriesData<Issues>({ queryKey: ["issues", id] }, list)
  queryClient.setQueriesData<PullRequests>({ queryKey: ["pulls", id] }, list)
  queryClient.setQueryData<IssueDetail>(["issue", id, number], (d) => (d ? { ...d, issue: { ...d.issue, labels } } : d))
  queryClient.setQueryData<PullRequest>(["pull", id, number], (d) => (d ? { ...d, labels } : d))
}

const LABEL_KEYS = ["issues", "issue", "pulls", "pull"]
/** The latest label change per item: an older answer arriving later doesn't undo a newer one. */
const labelWrites = new Map<string, number>()
/** Label changes to one item go to GitHub one after another, in the order they were made. */
const labelQueue = new Map<string, Promise<unknown>>()

/**
 * Sends what the label picker changed to GitHub. The labels show at once; when GitHub says no they
 * go back and the lists are read again (part of it may have gone through).
 */
export async function changeLabels(id: string, number: number, before: Label[], picked: string[]) {
  const { add, remove } = labelChanges(
    before.map((l) => l.name),
    picked,
  )
  if (!add.length && !remove.length) return
  const key = `${id}#${number}`
  const seq = (labelWrites.get(key) ?? 0) + 1
  labelWrites.set(key, seq)
  const latest = () => labelWrites.get(key) === seq
  // A read already on its way would put the old labels back over the new ones.
  await Promise.all(LABEL_KEYS.map((k) => queryClient.cancelQueries({ queryKey: [k, id] })))
  const known = queryClient.getQueryData<Label[]>(["repoLabels", id]) ?? []
  const byName = new Map([...known, ...before].map((l) => [l.name, l]))
  showLabels(
    id,
    number,
    picked.map((n) => byName.get(n) ?? { name: n, color: null, description: null }),
  )
  const write = (labelQueue.get(key) ?? Promise.resolve()).catch(() => {}).then(() => api.setLabels(id, number, add, remove))
  labelQueue.set(key, write)
  try {
    const labels = await write
    if (latest()) showLabels(id, number, labels)
  } catch (e) {
    notify.error(message(e))
    if (latest()) {
      showLabels(id, number, before)
      for (const k of LABEL_KEYS) queryClient.invalidateQueries({ queryKey: [k, id] })
    }
  }
  // A first read cancelled above went back to waiting with nothing to show: read it now, after the write.
  for (const k of LABEL_KEYS) queryClient.invalidateQueries({ queryKey: [k, id], predicate: (q) => q.state.data === undefined })
}

/** The latest close or reopen per item: an older answer arriving later doesn't undo a newer one. */
const stateWrites = new Map<string, number>()

/** An issue's or a pull request's state, wherever it shows: the lists, its detail, its PR card. */
function showState(id: string, number: number, pr: boolean, s: ItemState) {
  const patch = pr ? { state: s.state, closedAt: s.closedAt } : { state: s.state, stateReason: s.stateReason, closedAt: s.closedAt }
  const item = <T extends { number: number }>(x: T): T => (x.number === number ? { ...x, ...patch } : x)
  const list = <T extends { items: { number: number }[] }>(d: T | undefined) => (d && d.items.some((x) => x.number === number) ? { ...d, items: d.items.map(item) } : d)
  if (pr) {
    queryClient.setQueriesData<PullRequests>({ queryKey: ["pulls", id] }, list)
    queryClient.setQueryData<PullRequest>(["pull", id, number], (d) => (d ? item(d) : d))
  } else {
    queryClient.setQueriesData<Issues>({ queryKey: ["issues", id] }, list)
    queryClient.setQueryData<IssueDetail>(["issue", id, number], (d) => (d ? { ...d, issue: item(d.issue) } : d))
  }
}

function stateDone(pr: boolean, change: StateChange, n: number) {
  if (change === "reopen") return pr ? t("Reopened PR #{n}", { n }) : t("Reopened issue #{n}", { n })
  if (pr) return t("Closed PR #{n}", { n })
  return change === "closeNotPlanned" ? t("Closed issue #{n} as not planned", { n }) : t("Closed issue #{n}", { n })
}

/**
 * Closes or reopens an issue (`pr` false) or a pull request on GitHub, from its row's menu or its
 * detail. It shows at once, with Undo; when GitHub says no it goes back. Then the lists are read
 * again, so a closed one leaves the open list. `undoable` false: this is the Undo, no toast of its own.
 */
export async function changeState(
  id: string,
  pr: boolean,
  before: { number: number; state: ItemState["state"]; stateReason?: ItemState["stateReason"]; closedAt: number | null },
  change: StateChange,
  undoable = true,
) {
  const n = before.number
  const key = `${id}#${pr ? "p" : "i"}${n}`
  const seq = (stateWrites.get(key) ?? 0) + 1
  stateWrites.set(key, seq)
  const latest = () => stateWrites.get(key) === seq
  const was: ItemState = { state: before.state, stateReason: before.stateReason ?? null, closedAt: before.closedAt }
  // A read already on its way would put the old state back over the new one.
  await Promise.all(LABEL_KEYS.map((k) => queryClient.cancelQueries({ queryKey: [k, id] })))
  const closing = change !== "reopen"
  showState(id, n, pr, {
    state: closing ? "closed" : "open",
    stateReason: pr ? null : !closing ? "reopened" : change === "closeNotPlanned" ? "notPlanned" : "completed",
    closedAt: closing ? Math.floor(Date.now() / 1000) : null,
  })
  try {
    const now = await api.setState(id, n, pr, change)
    if (!latest()) return
    showState(id, n, pr, now)
    if (undoable) notify.undo(stateDone(pr, change, n), () => void changeState(id, pr, { number: n, ...now }, undoChange(change, was), false))
  } catch (e) {
    notify.error(message(e))
    if (latest()) showState(id, n, pr, was)
  }
  // Read again: the open and closed lists and their counts, an issue's linked pull requests.
  if (latest()) for (const k of LABEL_KEYS) queryClient.invalidateQueries({ queryKey: [k, id] })
}

export async function addPaths(paths: string[]) {
  const added: Project[] = []
  const candidates = []
  for (const p of paths) {
    try {
      const r = await api.addPath(p)
      added.push(...r.added)
      candidates.push(...r.candidates)
    } catch (e) {
      notify.error(message(e))
    }
  }
  await queryClient.invalidateQueries({ queryKey: ["projects"] })
  if (added[0]) selectProject(added[0].id)
  ui.set({ adding: candidates.length ? { step: "pick", candidates } : null })
}

async function addProject() {
  const picked = await pickFolders()
  if (picked === null) return ui.set({ adding: { step: "path" } })
  if (picked.length) await addPaths(picked)
}

async function refresh() {
  const id = ui.get().projectId
  if (!id) return
  invalidateProject(queryClient, id, { git: true, trees: [] })
  // Pull requests, issues and runs only refresh on request: gh goes over the network.
  refreshGitHub(id)
  const ov = queryClient.getQueryData<Overview>(["overview", id])
  if (!ov?.hasRemote || ui.get().fetching) return
  ui.set({ fetching: true })
  try {
    await api.fetch(id)
    invalidateProject(queryClient, id, { git: true, trees: [] })
  } catch (e) {
    notify.error(t("Couldn't fetch from the remote: {reason}", { reason: message(e) }))
  } finally {
    ui.set({ fetching: false })
  }
}

export const commands = {
  // A host's shell keeps the settings on its own page.
  settings: () => (shell() ? shell()!.openSettings() : ui.set({ settingsOpen: true })),
  checkForUpdates: () => void checkForUpdates(true),
  addProject: () => void addProject(),
  refresh: () => void refresh(),
  revealInFinder: () => openCurrent("finder"),
  openInTerminal: () => openCurrent("terminal"),
  openInEditor: () => openCurrent("editor"),
  openOnGitHub: () => void openOnGitHub(),
  showHome: () => showSection("home"),
  showFiles: () => showSection("files"),
  showCommits: () => showSection("commits"),
  showIssues: () => showSection("issues"),
  showPrs: () => showSection("prs"),
  showActions: () => showSection("actions"),
  find: () => keyNav.focusSearch?.(),
  zoomIn,
  zoomOut,
  zoomReset,
  toggleProjects: () => prefs.set((p) => ({ projectsCollapsed: !p.projectsCollapsed })),
  // A GitHub section with nothing picked has no detail to show.
  toggleDiff: () => (ui.get().diffOpen ? closeDiff() : picked(currentSection()) && ui.set({ diffOpen: true })),
  toggleFocus: () => {
    const s = ui.get()
    if (!s.projectId) return
    // Focus is on the detail: a GitHub section with nothing picked has none.
    if (!s.focusMode && !picked(currentSection())) return
    ui.set({ focusMode: !s.focusMode, diffOpen: true })
  },
  toggleSplit: () => prefs.set((p) => ({ diffStyle: p.diffStyle === "split" ? "unified" : "split" })),
  toggleWrap: () => prefs.set((p) => ({ wrap: !p.wrap })),
  toggleContinuous: () => prefs.set((p) => ({ diffView: p.diffView === "all" ? "file" : "all" })),
  toggleOtherBranches: () => prefs.set((p) => ({ otherBranches: !p.otherBranches })),
  toggleRemotes: () => prefs.set((p) => ({ otherBranches: true, remoteBranches: !p.remoteBranches })),
  toggleFoldMerges: () => prefs.set((p) => ({ foldMerges: !p.foldMerges })),
  toggleFoldBranches: () => prefs.set((p) => ({ otherBranches: true, foldBranches: !(p.otherBranches && p.foldBranches) })),
  /** Back to the first-run view: the sketch layout, projects shown, diff closed. */
  resetLayout: () => {
    prefs.set({ layout: defaultLayout(), focusLayout: defaultFocusLayout(), projectsCollapsed: false })
    closeDiff()
  },
}

export type CommandId = keyof typeof commands

const lastRun = new Map<string, number>()

/** The page and the native menu can both see one shortcut: false for the second call. */
function first(key: string): boolean {
  const now = performance.now()
  if (now - (lastRun.get(key) ?? -Infinity) < 150) return false
  lastRun.set(key, now)
  return true
}

/** Commands that don't need Retrace's part of a host's window in front. */
const ANYWHERE: ReadonlySet<CommandId> = new Set(["settings", "checkForUpdates", "zoomIn", "zoomOut", "zoomReset"])

/**
 * Run a command. The page and the native menu can both see one shortcut; the second call is dropped.
 * In a host's shell showing something else, the menu bar's commands bring Retrace's part forward first.
 */
export function run(id: CommandId) {
  if (!first(id)) return
  if (!ANYWHERE.has(id)) activateWorkspace()
  commands[id]()
}

/** Run a host app's command (src/ext.ts), the second call dropped the same way. */
export function runExt(command: ExtCommand) {
  if (first(`ext:${command.id}`)) command.run()
}

/** Show a host app's section (⌘7 on), the second call dropped the same way. */
export function runSection(id: string) {
  if (first(`section:${id}`)) showSection(id)
}

// ---------- label groups and saved views ----------

let boardWrites: Promise<unknown> = Promise.resolve()

/**
 * Change the label groups or saved views: shown at once, then written to config.json. One write at
 * a time, each from the latest board, so two quick changes can't undo each other. False when the
 * write failed (said in a toast; the board is read again).
 */
export function updateBoard(change: (board: Board) => Board): Promise<boolean> {
  const run = boardWrites.then(async () => {
    const before = await queryClient.ensureQueryData(boardQuery)
    const next = change(before)
    queryClient.setQueryData(boardQuery.queryKey, next)
    try {
      await api.setBoard(next)
    } catch (e) {
      // Back to what config.json has (or had), before the next write in line builds on this one.
      queryClient.setQueryData(boardQuery.queryKey, await api.board().then(readBoard, () => before))
      throw e
    }
  })
  boardWrites = run.catch(() => {})
  return run.then(
    () => true,
    (e) => {
      notify.error(message(e))
      return false
    },
  )
}
