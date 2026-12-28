import { afterAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Tab } from "@/hooks/queries"
import type { Overview, PullRequest, Trunk } from "./types"

vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })

const { clickFile, commands, currentSection, openFile, openPullRequest, pickIssue, picked, pickItem, pickPr, pickRow, refreshGitHub, selectProject, showBranch, showItem, showPr, showRun, showSection, stepItem } = await import("./commands")
const { setExtensions } = await import("./extensions")
const { queryClient } = await import("./query")
const { branchOfTab, buildTabs, compareOf, prRemote } = await import("@/hooks/queries")
const { prefs, ui } = await import("./store")
const { targetOf } = await import("@/hooks/use-project-view")
const initial = ui.get()
const tab: Tab = {
  key: "tree:/repo/linked",
  kind: "tree",
  label: "feature",
  head: "head",
  tree: { path: "/repo/linked", branch: "feature", head: "head", isMain: false, bare: false, locked: false, prunable: false },
}

beforeEach(() => {
  ui.set(initial)
  queryClient.clear()
})
afterAll(() => vi.unstubAllGlobals())

describe("graph selection", () => {
  it("deselects an open commit and returns the changes target to the current worktree", () => {
    ui.set({ selection: { kind: "commit", hash: "abc" }, diffOpen: true, focusMode: true, file: { path: "old.ts", oldPath: null } })

    pickRow({ kind: "commit", hash: "abc" })

    expect(ui.get()).toMatchObject({ selection: null, file: null, diffOpen: false, focusMode: false, focusArea: "graph" })
    expect(targetOf(ui.get().selection, tab, null)).toEqual({ kind: "worktree", tree: "/repo/linked" })
  })

  it("opens a selected commit whose diff is closed", () => {
    ui.set({ selection: { kind: "commit", hash: "abc" } })

    pickRow({ kind: "commit", hash: "abc" })

    expect(ui.get()).toMatchObject({ selection: { kind: "commit", hash: "abc" }, diffOpen: true })
  })

  it("can select another commit and select it again after deselecting", () => {
    pickRow({ kind: "commit", hash: "abc" })
    pickRow({ kind: "commit", hash: "def" })
    expect(targetOf(ui.get().selection, tab, null)).toEqual({ kind: "commit", hash: "def" })
    pickRow({ kind: "commit", hash: "def" })
    expect(ui.get().selection).toBeNull()
    pickRow({ kind: "commit", hash: "def" })
    expect(ui.get()).toMatchObject({ selection: { kind: "commit", hash: "def" }, diffOpen: true })
  })

  it.each(["worktree", "compare"] as const)("also deselects an open %s row", (kind) => {
    ui.set({ selection: { kind }, diffOpen: true })
    pickRow({ kind })
    expect(ui.get().selection).toBeNull()
    expect(targetOf(ui.get().selection, tab, null)).toEqual({ kind: "worktree", tree: "/repo/linked" })
  })

  it("can focus uncommitted changes with no graph row selected", () => {
    ui.set({ projectId: "/repo", section: "commits", selection: null })
    commands.toggleFocus()
    expect(ui.get()).toMatchObject({ selection: null, diffOpen: true, focusMode: true })
    commands.toggleFocus()
    expect(ui.get().focusMode).toBe(false)
  })
})

describe("unselected changes target", () => {
  it("uses the worktree even when there are no uncommitted files or commits", () => {
    expect(targetOf(null, { ...tab, head: null }, null)).toEqual({ kind: "worktree", tree: "/repo/linked" })
  })

  it("does not invent a worktree for a branch without one", () => {
    expect(targetOf(null, { key: "branch:feature", kind: "branch", label: "feature", head: "head" }, null)).toBeNull()
    expect(targetOf(null, undefined, null)).toBeNull()
  })
})

describe("pull request tab", () => {
  const trunk = { name: "main", tip: "trunktip" } as Trunk
  const pr = { number: 7, title: "Stacked", headRefOid: "prhead", baseRefOid: "prbase", baseRefName: "feat/base" } as PullRequest
  const overview = { trees: [], branches: [], trunk } as unknown as Overview

  it("is listed while it loads, with no head until its commits are here", () => {
    const [loading] = buildTabs(overview, [], [], { number: 7, pr: undefined, prepared: undefined }).filter((t) => t.kind === "pr")
    expect(loading).toMatchObject({ key: "pr:7", label: "#7", head: null })
    expect(targetOf({ kind: "compare" }, loading, trunk)).toBeNull()
    expect(compareOf(loading, undefined)).toBeNull()

    const [ready] = buildTabs(overview, [], [], { number: 7, pr, prepared: { ahead: 3 } }).filter((t) => t.kind === "pr")
    expect(ready).toMatchObject({ label: "#7 Stacked", head: "prhead" })
    expect(compareOf(ready, undefined)).toEqual({ ahead: 3, behind: 0, integration: "none" })
  })

  it("compares with the pull request's own base, not the trunk", () => {
    const tab: Tab = { key: "pr:7", kind: "pr", label: "#7", head: "prhead", prNumber: 7, pr, prepared: { ahead: 3 } }
    expect(targetOf({ kind: "compare" }, tab, trunk)).toEqual({ kind: "compare", base: "prbase", tip: "prhead" })
    expect(targetOf({ kind: "commit", hash: "c1" }, tab, trunk)).toEqual({ kind: "commit", hash: "c1" })
    expect(targetOf(null, tab, trunk)).toBeNull()
  })

  it("opens with the diff shown, and picking it again brings its change back", () => {
    ui.set({ projectId: "/repo", tabs: {}, prTabs: {} })
    openPullRequest(7)
    expect(ui.get()).toMatchObject({ tabs: { "/repo": "pr:7" }, prTabs: { "/repo": 7 }, selection: null, diffOpen: true })

    ui.set({ selection: null, diffOpen: false })
    openPullRequest(7)
    expect(ui.get()).toMatchObject({ selection: { kind: "compare" }, diffOpen: true })

    ui.set({ selection: { kind: "commit", hash: "c1" } })
    openPullRequest(7)
    expect(ui.get().selection).toEqual({ kind: "commit", hash: "c1" })
  })

  it("brings hidden test files back when one is asked for", () => {
    prefs.set({ hideTests: true })
    openFile({ path: "a.ts", oldPath: null })
    expect(prefs.get().hideTests).toBe(true)
    openFile({ path: "a.test.ts", oldPath: null })
    expect(prefs.get().hideTests).toBe(false)
  })

  it("opens as its description, with no file picked", () => {
    ui.set({ projectId: "/repo", tabs: {}, prTabs: {}, file: { path: "a.ts", oldPath: null }, noFile: false })
    openPullRequest(8)
    expect(ui.get()).toMatchObject({ file: null, noFile: true, diffOpen: true })

    openFile({ path: "a.ts", oldPath: null })
    expect(ui.get()).toMatchObject({ file: { path: "a.ts" }, noFile: false })
    // Its whole change picked again in the graph: back to the description.
    ui.set({ selection: { kind: "commit", hash: "c1" } })
    pickRow({ kind: "compare" })
    expect(ui.get()).toMatchObject({ selection: { kind: "compare" }, file: null, noFile: true, diffOpen: true })
    pickRow({ kind: "commit", hash: "c2" })
    expect(ui.get().noFile).toBe(false)
  })
})

describe("clicking the selected file", () => {
  const a = { path: "a.ts", oldPath: null }

  it("deselects it and leaves the commit message or PR card on its own", () => {
    ui.set({ projectId: "/repo", tabs: { "/repo": "pr:7" }, selection: { kind: "compare" }, file: null, noFile: true, diffOpen: true })
    clickFile(a)
    expect(ui.get()).toMatchObject({ file: a, noFile: false })
    clickFile(a)
    expect(ui.get()).toMatchObject({ file: null, noFile: true, diffOpen: true })

    ui.set({ tabs: { "/repo": "tree:/repo" }, selection: { kind: "commit", hash: "c1" }, file: a, noFile: false })
    clickFile(a)
    expect(ui.get()).toMatchObject({ file: null, noFile: true, diffOpen: true })
  })

  it("closes the diff where there is no card", () => {
    ui.set({ projectId: "/repo", tabs: { "/repo": "tree:/repo" }, selection: { kind: "worktree" }, file: a, noFile: false, diffOpen: true })
    clickFile({ path: "b.ts", oldPath: null })
    expect(ui.get()).toMatchObject({ file: { path: "b.ts" }, diffOpen: true })
    clickFile({ path: "b.ts", oldPath: null })
    expect(ui.get()).toMatchObject({ file: null, diffOpen: false })
  })
})

describe("branch of a tab", () => {
  const remote = (name: string): Tab => ({ key: `branch:${name}`, kind: "branch", label: name, head: "h", branch: { name, tip: "h", remote: true } })

  it("is the worktree's branch, a local branch, or a branch on the pull requests' own remote", () => {
    expect(branchOfTab(tab, "origin")).toBe("feature")
    expect(branchOfTab({ key: "branch:x", kind: "branch", label: "x", head: "h", branch: { name: "x", tip: "h", remote: false } }, "origin")).toBe("x")
    expect(branchOfTab(remote("origin/feat/y"), "origin")).toBe("feat/y")
    expect(branchOfTab({ key: "pr:7", kind: "pr", label: "#7", head: null, prNumber: 7 }, "origin")).toBeNull()
    expect(branchOfTab(undefined, "origin")).toBeNull()
  })

  it("leaves other remotes' branches alone: they belong to other repositories", () => {
    expect(branchOfTab(remote("upstream/feat/y"), "origin")).toBeNull()
    expect(branchOfTab(remote("upstream/feat/y"), "upstream")).toBe("feat/y")
    expect(prRemote({ remoteRef: "upstream/main" } as Trunk)).toBe("upstream")
    expect(prRemote({ remoteRef: null } as Trunk)).toBe("origin")
    expect(prRemote(null)).toBe("origin")
  })
})

describe("GitHub sections", () => {
  const github = (webUrl: string | null) => queryClient.setQueryData(["overview", "/repo"], { webUrl } as Overview)

  it("brings each section back with its detail open or closed as it was left", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", section: "commits", selection: { kind: "commit", hash: "abc" }, diffOpen: true })

    expect(showSection("issues")).toBe(true)
    expect(ui.get()).toMatchObject({ section: "issues", diffOpen: false, focusArea: "graph" })
    pickIssue(505)
    expect(ui.get()).toMatchObject({ issue: 505, diffOpen: true })
    pickIssue(505)
    expect(ui.get()).toMatchObject({ issue: null, diffOpen: false })
    pickIssue(504)

    showSection("commits")
    expect(ui.get()).toMatchObject({ section: "commits", diffOpen: true, selection: { kind: "commit", hash: "abc" } })
    showSection("issues")
    expect(ui.get()).toMatchObject({ section: "issues", diffOpen: true, issue: 504 })
  })

  it("shows only the commits of a project without GitHub, and leaves its diff alone", () => {
    github(null)
    ui.set({ projectId: "/repo", section: "issues", diffOpen: true })
    expect(currentSection()).toBe("commits")

    expect(showSection("commits")).toBe(true)
    expect(ui.get().diffOpen).toBe(true)
    expect(showSection("actions")).toBe(false)
    showRun(12)
    expect(ui.get()).toMatchObject({ run: null, diffOpen: true })
    showPr(7)
    expect(ui.get().prTabs).toEqual({})
  })

  it("opens a pull request in its section and closes it on a second click", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", prCursor: 3 })

    showPr(7)
    expect(ui.get()).toMatchObject({ section: "prs", tabs: { "/repo": "pr:7" }, diffOpen: true, prCursor: null })
    pickPr(7)
    expect(ui.get().diffOpen).toBe(false)
    // Picked while stepping through its files: the keys go back to the list.
    ui.set({ focusArea: "changes" })
    pickPr(8)
    expect(ui.get()).toMatchObject({ tabs: { "/repo": "pr:8" }, focusArea: "graph" })
    showRun(99)
    expect(ui.get()).toMatchObject({ section: "actions", run: 99, diffOpen: true })
  })

  it("has nothing to toggle open in a section with nothing picked", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", section: "actions", run: null })
    commands.toggleDiff()
    expect(ui.get().diffOpen).toBe(false)
    ui.set({ run: 5 })
    commands.toggleDiff()
    expect(ui.get().diffOpen).toBe(true)
  })

  it("has no focus mode in a section with nothing picked", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", section: "prs", tabs: {} })
    commands.toggleFocus()
    expect(ui.get()).toMatchObject({ focusMode: false, diffOpen: false })
    ui.set({ tabs: { "/repo": "pr:7" } })
    commands.toggleFocus()
    expect(ui.get()).toMatchObject({ focusMode: true, diffOpen: true })
  })

  it("reads pull requests again along with everything else from GitHub", () => {
    const spy = vi.spyOn(queryClient, "invalidateQueries")
    refreshGitHub("/repo")
    const keys = spy.mock.calls.map(([f]) => (f as { queryKey: unknown[] }).queryKey[0])
    expect(keys).toEqual(expect.arrayContaining(["pulls", "pull", "issues", "issue", "runs", "run", "trunkRuns"]))
    spy.mockRestore()
  })
})

describe("a host app's sections", () => {
  const github = (webUrl: string | null, extra: Partial<Overview> = {}) =>
    queryClient.setQueryData(["overview", "/repo"], { webUrl, trees: [], branches: [], ...extra } as unknown as Overview)
  const rows = ["t1", "t2", "t3"]
  const tasks = {
    id: "tasks",
    label: "任务",
    icon: () => null,
    // Only projects whose GitHub repository is o/r.
    available: (p: { repo: string | null }) => p.repo === "o/r",
    List: () => null,
    Detail: () => null,
    keys: () => rows,
    describe: (_: unknown, key: string) => ({ title: `Thread ${key}`, url: null }),
  }
  beforeEach(() => setExtensions({ sections: [tasks] }))
  afterAll(() => setExtensions({}))

  it("is shown only in a project the host says has it, the commits otherwise", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo" })
    expect(showSection("tasks")).toBe(true)
    expect(currentSection()).toBe("tasks")
    github("https://github.com/o/other")
    expect(currentSection()).toBe("commits")
    expect(showSection("tasks")).toBe(false)
    // Not read yet: assumed there, like the GitHub ones.
    queryClient.clear()
    expect(currentSection()).toBe("tasks")
  })

  it("picks a row and opens the detail, closes it on a second click, and comes back as it was left", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo" })
    showSection("tasks")
    expect(picked("tasks")).toBe(false)
    commands.toggleDiff()
    expect(ui.get().diffOpen).toBe(false)
    pickItem("tasks", "t2")
    expect(ui.get()).toMatchObject({ picks: { tasks: "t2" }, diffOpen: true })
    expect(picked("tasks")).toBe(true)
    pickItem("tasks", "t2")
    expect(ui.get()).toMatchObject({ picks: {}, diffOpen: false })
    pickItem("tasks", "t3")
    showSection("commits")
    showSection("tasks")
    expect(ui.get()).toMatchObject({ section: "tasks", picks: { tasks: "t3" }, diffOpen: true })
    selectProject("/other")
    expect(ui.get().picks).toEqual({})
  })

  it("steps through the rows as the host lists them", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", section: "tasks" })
    stepItem(tasks, { id: "/repo", repo: "o/r" }, 1)
    expect(ui.get().picks.tasks).toBe("t1")
    stepItem(tasks, { id: "/repo", repo: "o/r" }, 1)
    stepItem(tasks, { id: "/repo", repo: "o/r" }, 1)
    stepItem(tasks, { id: "/repo", repo: "o/r" }, 1)
    expect(ui.get().picks.tasks).toBe("t3")
    stepItem(tasks, { id: "/repo", repo: "o/r" }, -1)
    expect(ui.get().picks.tasks).toBe("t2")
    // Gone from the list (filtered out): ↑ starts again from the bottom.
    ui.set({ picks: { tasks: "gone" } })
    stepItem(tasks, { id: "/repo", repo: "o/r" }, -1)
    expect(ui.get().picks.tasks).toBe("t3")
  })

  it("shows a row from elsewhere (Jimmy's strip) in its section", () => {
    github("https://github.com/o/r")
    ui.set({ projectId: "/repo", selection: { kind: "commit", hash: "abc" }, diffOpen: false })
    expect(showItem("tasks", "t1")).toBe(true)
    expect(ui.get()).toMatchObject({ section: "tasks", picks: { tasks: "t1" }, diffOpen: true })
    github(null)
    expect(showItem("tasks", "t2")).toBe(false)
  })

  it("opens a branch: its worktree's tab, a local branch, one on a remote; false when it isn't here", () => {
    github("https://github.com/o/r", {
      trees: [{ path: "/repo-wt", branch: "feat/a", head: "h", isMain: false, bare: false, locked: false, prunable: false }],
      branches: [
        { name: "feat/b", tip: "b", remote: false },
        { name: "origin/feat/c", tip: "c", remote: true },
      ],
    })
    ui.set({ projectId: "/repo", section: "tasks", selection: { kind: "commit", hash: "abc" } })
    expect(showBranch("feat/a")).toBe(true)
    expect(ui.get()).toMatchObject({ section: "commits", tabs: { "/repo": "tree:/repo-wt" }, selection: null })
    expect(showBranch("feat/b")).toBe(true)
    expect(ui.get()).toMatchObject({ tabs: { "/repo": "branch:feat/b" }, branchTabs: { "/repo": ["feat/b"] } })
    expect(showBranch("feat/c")).toBe(true)
    expect(ui.get().tabs["/repo"]).toBe("branch:origin/feat/c")
    expect(showBranch("feat/d")).toBe(false)
  })
})
