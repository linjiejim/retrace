// What the main window has selected, for a host app (src/ext.ts): Jim Hub's Jimmy panel says what
// Jim is looking at when he writes. Read from the stores and the queries already cached; it never
// asks the backend for anything.

import type { InfiniteData } from "@tanstack/react-query"
import type { TaskSubject } from "@/ext"
import { currentSection, isPrTab } from "./commands"
import { extSection } from "./extensions"
import { repoOf } from "./github"
import { queryClient } from "./query"
import { ui } from "./store"
import type { HistoryPage, IssueDetail, Issues, Overview, Project, ProjectSummary, PullRequest, PullRequests, RunDetail, WorkflowRuns } from "./types"

/** What is selected in the main window (see `RetraceContext` in src/ext.ts). */
export interface SelectionContext {
  project: { id: string; name: string; repo: string | null; webUrl: string | null } | null
  section: string
  commit?: { hash: string; subject: string }
  branch?: string
  pr?: { number: number; title: string; url: string }
  issue?: { number: number; title: string; url: string }
  run?: { id: number; number: number; title: string; workflow: string; url: string }
  /** What is picked in a host section: its row's key, and its title and address as far as the host knows them. */
  item?: { section: string; key: string; title: string; url: string | null }
}

export { repoOf }

const cached = <T>(key: unknown[]) => queryClient.getQueryData<T>(key)

/** Every cached list under `key` (each filter or state is its own query). */
function lists<T>(key: unknown[]): T[] {
  return queryClient
    .getQueriesData<T>({ queryKey: key })
    .map(([, d]) => d)
    .filter((d): d is T => d !== undefined)
}

function commitSubject(id: string, hash: string): string {
  const detail = cached<{ subject: string }>(["commit", id, hash])
  if (detail) return detail.subject
  for (const h of lists<InfiniteData<HistoryPage>>(["history", id])) {
    for (const page of h.pages ?? []) {
      const row = page.rows.find((r) => r.id === hash)
      if (row) return row.subject
    }
  }
  return ""
}

function pullRequest(id: string, n: number, webUrl: string | null): SelectionContext["pr"] {
  const pr = cached<PullRequest>(["pull", id, n]) ?? lists<PullRequests>(["pulls", id]).flatMap((l) => l.items).find((p) => p.number === n)
  return { number: n, title: pr?.title ?? "", url: pr?.url ?? (webUrl ? `${webUrl}/pull/${n}` : "") }
}

function issue(id: string, n: number, webUrl: string | null): SelectionContext["issue"] {
  const it = cached<IssueDetail>(["issue", id, n])?.issue ?? lists<Issues>(["issues", id]).flatMap((l) => l.items).find((i) => i.number === n)
  return { number: n, title: it?.title ?? "", url: it?.url ?? (webUrl ? `${webUrl}/issues/${n}` : "") }
}

function run(id: string, runId: number): SelectionContext["run"] | undefined {
  const r = cached<RunDetail>(["run", id, runId])?.run ?? [...lists<WorkflowRuns>(["runs", id]), ...lists<WorkflowRuns>(["trunkRuns", id])].flatMap((l) => l.items).find((x) => x.id === runId)
  // Without its number and workflow it can't be named; the project says enough until it loads.
  return r ? { id: r.id, number: r.number, title: r.title, workflow: r.workflow, url: r.url } : undefined
}

/**
 * The branch shown in the commits section: a folded branch's row, or the uncommitted changes and
 * everything-since-the-trunk rows of the tab; with nothing open, a branch tab or a linked worktree
 * (the main worktree is just the project).
 */
function branchOf(id: string, ov: Overview | undefined): string | undefined {
  const s = ui.get()
  const tab = s.tabs[id] ?? ""
  const tree = tab.startsWith("tree:") ? ov?.trees.find((t) => t.path === tab.slice(5)) : ov?.trees.find((t) => t.isMain)
  const tabBranch = tab.startsWith("branch:") ? tab.slice(7) : (tree?.branch ?? undefined)
  const sel = s.diffOpen ? s.selection : null
  if (sel?.kind === "branch") return ov?.branches.find((b) => b.tip === sel.tip)?.name
  if (sel?.kind === "worktree" || sel?.kind === "compare") return tabBranch
  if (tab.startsWith("branch:")) return tabBranch
  if (tree && !tree.isMain) return tree.branch ?? tree.path.split("/").pop()
  return undefined
}

/** A project as the context names it: its name, and its GitHub `owner/name` and address when it has a GitHub remote. */
export function projectOf(id: string): NonNullable<SelectionContext["project"]> {
  const ov = cached<Overview>(["overview", id])
  const webUrl = ov?.webUrl ?? cached<ProjectSummary>(["summary", id])?.webUrl ?? null
  const name = ov?.project.name ?? cached<Project[]>(["projects"])?.find((p) => p.id === id)?.name ?? id.split("/").pop() ?? id
  return { id, name, repo: repoOf(webUrl), webUrl }
}

/** What the main window shows now. */
export function readContext(): SelectionContext {
  const s = ui.get()
  const id = s.projectId
  const section = currentSection()
  if (!id) return { project: null, section }
  const ov = cached<Overview>(["overview", id])
  const project = projectOf(id)
  const webUrl = project.webUrl
  const ctx: SelectionContext = { project, section }
  if (section === "issues" && s.issue !== null) ctx.issue = issue(id, s.issue, webUrl)
  if (section === "actions" && s.run !== null) {
    const r = run(id, s.run)
    if (r) ctx.run = r
  }
  const prTab = isPrTab() ? Number((s.tabs[id] ?? "").slice(3)) : null
  if (prTab && (section === "prs" || section === "commits")) ctx.pr = pullRequest(id, prTab, webUrl)
  const host = extSection(section)
  const key = host ? s.picks[host.id] : undefined
  if (host && key) ctx.item = { section: host.id, key, title: "", url: null, ...host.describe?.({ id, repo: repoOf(webUrl) }, key) }
  if (section === "commits") {
    if (s.diffOpen && s.selection?.kind === "commit") ctx.commit = { hash: s.selection.hash, subject: commitSubject(id, s.selection.hash) }
    const branch = prTab ? undefined : branchOf(id, ov)
    if (branch) ctx.branch = branch
  }
  return ctx
}

/** The one thing a task action is pressed on, as the context names it. */
export type TaskThing = { issue: NonNullable<SelectionContext["issue"]> } | { pr: NonNullable<SelectionContext["pr"]> } | { run: NonNullable<SelectionContext["run"]> }

/** A host's task action was pressed (src/ext.ts `TaskSubject`): the open project and section, with just this thing. Null without a project. */
export function taskSubject(thing: TaskThing): TaskSubject | null {
  const id = ui.get().projectId
  if (!id) return null
  const kind = "issue" in thing ? "issue" : "pr" in thing ? "pr" : "run"
  return { project: projectOf(id), section: currentSection(), kind, ...thing }
}

let last: SelectionContext = { project: null, section: "commits" }
let lastKey = ""
const listeners = new Set<() => void>()
let unwatch: (() => void) | null = null
let queued = false

/** The same object until something in it changes (for `useSyncExternalStore`). */
export function currentContext(): SelectionContext {
  const next = readContext()
  const key = JSON.stringify(next)
  if (key !== lastKey) {
    last = next
    lastKey = key
  }
  return last
}

function check() {
  queued = false
  const before = lastKey
  currentContext()
  if (lastKey !== before) listeners.forEach((l) => l())
}

/** Queries settle in bursts: look once per burst. */
function soon() {
  if (queued) return
  queued = true
  queueMicrotask(check)
}

/** Called when the selection, or what is known about it (a title that loaded), changes. */
export function subscribeContext(listener: () => void): () => void {
  listeners.add(listener)
  if (!unwatch) {
    currentContext()
    const offUi = ui.subscribe(soon)
    const offQueries = queryClient.getQueryCache().subscribe(soon)
    unwatch = () => {
      offUi()
      offQueries()
    }
  }
  return () => {
    listeners.delete(listener)
    if (!listeners.size && unwatch) {
      unwatch()
      unwatch = null
    }
  }
}
