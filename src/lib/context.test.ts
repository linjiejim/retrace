import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { HistoryPage, IssueDetail, Overview, PullRequests, RunDetail } from "./types"

vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })

const { currentContext, readContext, repoOf, subscribeContext, taskSubject } = await import("./context")
const { queryClient } = await import("./query")
const { setExtensions } = await import("./extensions")
const { ui } = await import("./store")
const initial = ui.get()

const ID = "/code/app"
const overview = (webUrl: string | null): Overview => ({
  project: { id: ID, name: "app", trunkOverride: null, group: null, pinned: false },
  trunk: null,
  trees: [
    { path: ID, branch: "main", head: "h1", isMain: true, bare: false, locked: false, prunable: false },
    { path: "/code/app-wt", branch: "feature", head: "h2", isMain: false, bare: false, locked: false, prunable: false },
  ],
  branches: [{ name: "spike", tip: "t9", remote: false }],
  refs: {},
  hasRemote: !!webUrl,
  webUrl,
})

beforeEach(() => {
  // What's selected in the commits; a project opens at Home, which has none.
  ui.set({ ...initial, projectId: ID, section: "commits" })
  queryClient.clear()
  queryClient.setQueryData(["overview", ID], overview("https://github.com/jim/app"))
})
afterAll(() => vi.unstubAllGlobals())

describe("what the main window has selected", () => {
  it("reads owner/name from a web address", () => {
    expect(repoOf("https://github.com/linjiejim/retrace")).toBe("linjiejim/retrace")
    expect(repoOf("https://github.com/a/b.git")).toBe("a/b")
    expect(repoOf("https://github.com/a")).toBeNull()
    expect(repoOf(null)).toBeNull()
  })

  it("is nothing without a project, and just the project with nothing open", () => {
    ui.set({ projectId: null })
    expect(readContext()).toEqual({ project: null, section: "commits" })
    ui.set({ projectId: ID, selection: { kind: "commit", hash: "h1" }, diffOpen: false })
    expect(readContext()).toEqual({ project: { id: ID, name: "app", repo: "jim/app", webUrl: "https://github.com/jim/app" }, section: "commits" })
  })

  it("names an open commit with its subject from the loaded history", () => {
    const page: HistoryPage = { rows: [{ id: "abc", parents: [], author: "J", time: 0, subject: "fix: the thing", col: 0, color: 0, segs: [] }], hasMore: false, capped: false, tips: [] }
    queryClient.setQueryData(["history", ID, "x"], { pages: [page], pageParams: [] })
    ui.set({ selection: { kind: "commit", hash: "abc" }, diffOpen: true })
    expect(readContext().commit).toEqual({ hash: "abc", subject: "fix: the thing" })
    // Not loaded: the hash alone.
    ui.set({ selection: { kind: "commit", hash: "def" } })
    expect(readContext().commit).toEqual({ hash: "def", subject: "" })
  })

  it("names the branch of a linked worktree, a branch tab, or a folded branch's row", () => {
    ui.set({ tabs: { [ID]: "tree:/code/app-wt" } })
    expect(readContext().branch).toBe("feature")
    ui.set({ tabs: { [ID]: "branch:spike" } })
    expect(readContext().branch).toBe("spike")
    ui.set({ tabs: {}, selection: { kind: "branch", tip: "t9" }, diffOpen: true })
    expect(readContext().branch).toBe("spike")
    // The main worktree's uncommitted changes are on its branch.
    ui.set({ selection: { kind: "worktree" } })
    expect(readContext().branch).toBe("main")
    ui.set({ selection: null, diffOpen: false })
    expect(readContext().branch).toBeUndefined()
  })

  it("names the issue, pull request and run picked in their sections", () => {
    const detail = { issue: { number: 7, title: "Crash", url: "https://github.com/jim/app/issues/7" } } as IssueDetail
    queryClient.setQueryData(["issue", ID, 7], detail)
    ui.set({ section: "issues", issue: 7 })
    expect(readContext().issue).toEqual({ number: 7, title: "Crash", url: "https://github.com/jim/app/issues/7" })

    queryClient.setQueryData<PullRequests>(["pulls", ID], { state: "ok", message: null, items: [{ number: 3, title: "Add it", url: "https://github.com/jim/app/pull/3" } as PullRequests["items"][number]] })
    ui.set({ section: "prs", tabs: { [ID]: "pr:3" } })
    expect(readContext().pr).toEqual({ number: 3, title: "Add it", url: "https://github.com/jim/app/pull/3" })

    const run = { run: { id: 99, number: 57, title: "fix ci", workflow: "CI", url: "https://github.com/jim/app/actions/runs/99" } } as RunDetail
    queryClient.setQueryData(["run", ID, 99], run)
    ui.set({ section: "actions", run: 99 })
    expect(readContext().run).toEqual({ id: 99, number: 57, title: "fix ci", workflow: "CI", url: "https://github.com/jim/app/actions/runs/99" })
  })

  it("names the row picked in a host section as the host describes it", () => {
    const titles: Record<string, string> = { t1: "Add the panel" }
    setExtensions({
      sections: [
        {
          id: "tasks",
          label: "Tasks",
          icon: () => null,
          available: (p) => !!p.repo,
          List: () => null,
          Detail: () => null,
          keys: () => ["t1"],
          describe: (_, key) => (titles[key] ? { title: titles[key], url: `https://t3.example/${key}` } : undefined),
        },
      ],
    })
    try {
      ui.set({ section: "tasks", picks: { tasks: "t1" } })
      expect(readContext()).toMatchObject({ section: "tasks", item: { section: "tasks", key: "t1", title: "Add the panel", url: "https://t3.example/t1" } })
      // Not known to the host (yet): the key alone.
      ui.set({ picks: { tasks: "t9" } })
      expect(readContext().item).toEqual({ section: "tasks", key: "t9", title: "", url: null })
      ui.set({ picks: {} })
      expect(readContext().item).toBeUndefined()
      // A project without the section shows its commits: nothing picked there.
      queryClient.setQueryData(["overview", ID], overview(null))
      ui.set({ picks: { tasks: "t1" } })
      expect(readContext()).toMatchObject({ section: "commits" })
      expect(readContext().item).toBeUndefined()
    } finally {
      setExtensions({})
    }
  })

  it("has no GitHub parts for a project without a GitHub remote", () => {
    queryClient.setQueryData(["overview", ID], overview(null))
    ui.set({ section: "issues", issue: 7 })
    const ctx = readContext()
    expect(ctx.project?.repo).toBeNull()
    // Without GitHub only the commits are shown.
    expect(ctx.section).toBe("commits")
    expect(ctx.issue).toBeUndefined()
  })

  it("keeps the same object until something changes, and tells subscribers once per change", async () => {
    const a = currentContext()
    expect(currentContext()).toBe(a)
    const seen = vi.fn()
    const off = subscribeContext(seen)
    ui.set({ tabs: { [ID]: "branch:spike" } })
    ui.set({ query: "x" })
    await Promise.resolve()
    expect(seen).toHaveBeenCalledTimes(1)
    expect(currentContext().branch).toBe("spike")
    ui.set({ query: "y" })
    await Promise.resolve()
    expect(seen).toHaveBeenCalledTimes(1)
    off()
  })
})

describe("what a host's task action is pressed on", () => {
  it("is the project and the section with just that one thing, titled, and which kind it is", () => {
    ui.set({ section: "issues", issue: 3 })
    const issue = { number: 12, title: "Crash on start", url: "https://github.com/jim/app/issues/12" }
    expect(taskSubject({ issue })).toEqual({ kind: "issue", project: { id: ID, name: "app", repo: "jim/app", webUrl: "https://github.com/jim/app" }, section: "issues", issue })
    const run = { id: 99, number: 7, title: "fix ci", workflow: "CI", url: "https://github.com/jim/app/actions/runs/99" }
    expect(taskSubject({ run })).toMatchObject({ kind: "run", run })
    // A pull request's card shows in the commits section too (its tab).
    ui.set({ section: "commits" })
    const pr = { number: 34, title: "Keep it", url: "https://github.com/jim/app/pull/34" }
    expect(taskSubject({ pr })).toMatchObject({ kind: "pr", section: "commits", pr })
    expect(taskSubject({ pr })).not.toHaveProperty("commit")
    ui.set({ projectId: null })
    expect(taskSubject({ pr })).toBeNull()
  })
})
