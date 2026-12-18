import { describe, expect, it } from "vitest"
import { agentOf, busiestWeekday, byDay, ciBySha, commitFacets, dayKey, heatmap, lastWeek, parseSubject, shades, streak } from "./commits"
import type { TrunkCommit, WorkflowRun } from "./types"

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime() / 1000

describe("commit subjects", () => {
  it("reads type, scopes, the title and the pull request", () => {
    expect(parseSubject("fix(things,api,scripts): 优雅关闭真正跑完 (#634)")).toEqual({ type: "fix", scope: ["things", "api", "scripts"], breaking: false, title: "优雅关闭真正跑完", pr: 634 })
    expect(parseSubject("feat!: drop the old API")).toMatchObject({ type: "feat", breaking: true, scope: [], pr: null })
    expect(parseSubject("Merge pull request #12 from a/b")).toMatchObject({ type: null, title: "Merge pull request #12 from a/b", pr: 12 })
    expect(parseSubject("Update README")).toMatchObject({ type: null, title: "Update README", pr: null })
  })

  it("names the agent from Co-authored-by", () => {
    expect(agentOf(["Claude Opus 5.5"])).toBe("Claude")
    expect(agentOf(["Jim Lin", "Cursor Agent"])).toBe("Cursor")
    expect(agentOf(["Jim Lin"])).toBeNull()
  })
})

describe("days", () => {
  it("groups by local day, newest first", () => {
    const items = [{ time: at(2026, 12, 18, 9) }, { time: at(2026, 12, 18, 1) }, { time: at(2026, 12, 16, 23) }]
    expect(byDay(items).map((g) => [g.day, g.items.length])).toEqual([
      ["2026-12-18", 2],
      ["2026-12-16", 1],
    ])
    expect(dayKey(at(2026, 1, 5))).toBe("2026-01-05")
  })

  it("lays the year out by week, Monday first, days to come as -1", () => {
    const now = new Date(2026, 11, 17, 15) // a Thursday
    const { start, cells } = heatmap([at(2026, 12, 17, 9), at(2026, 12, 17, 10), at(2026, 12, 14)], now, 3)
    expect(start.getDay()).toBe(1)
    expect(cells).toHaveLength(3)
    expect(cells[2]).toEqual([1, 0, 0, 2, -1, -1, -1])
  })

  it("shades by quartiles of the busy days, none for zero", () => {
    const shade = shades([[0, 1, 2, 3, 4, 5, 6, 7, 8]])
    expect([0, 1, 4, 6, 8].map(shade)).toEqual([0, 1, 2, 3, 4])
  })

  it("counts the streak back from today, or from yesterday before today's first commit", () => {
    const now = new Date(2026, 11, 18, 10)
    expect(streak([at(2026, 12, 18), at(2026, 12, 17), at(2026, 12, 16), at(2026, 12, 14)], now)).toBe(3)
    expect(streak([at(2026, 12, 17), at(2026, 12, 16)], now)).toBe(2)
    expect(streak([at(2026, 12, 15)], now)).toBe(0)
    expect(busiestWeekday([at(2026, 12, 15), at(2026, 12, 15), at(2026, 12, 17)])).toBe(1)
  })

  it("compares the last seven days with the seven before", () => {
    const now = new Date(2026, 11, 18, 12)
    const items = [
      { time: at(2026, 12, 18), add: 10, del: 1 },
      { time: at(2026, 12, 12), add: 5, del: 5 },
      { time: at(2026, 12, 9), add: 99, del: 99 },
    ]
    expect(lastWeek(items, now, (i) => i)).toEqual({ now: 2, before: 1, lines: { add: 15, del: 6 } })
  })
})

describe("the trunk's runs", () => {
  const run = (sha: string, workflow: string, state: WorkflowRun["state"], status: WorkflowRun["status"] = "completed", event = "push") => ({ sha, workflow, state, status, event }) as WorkflowRun
  it("one state per commit: a failure wins, then running, then passed; a re-run replaces the older run", () => {
    const m = ciBySha([run("a", "ci", "success"), run("a", "ci", "failure"), run("a", "e2e", "success"), run("b", "ci", "pending", "inProgress"), run("c", "ci", "failure", "completed", "pull_request")])
    expect(m.get("a")).toBe("success")
    expect(m.get("b")).toBe("pending")
    expect(m.has("c")).toBe(false)
    expect(ciBySha([run("d", "ci", "success"), run("d", "e2e", "cancelled")]).get("d")).toBe("failure")
  })
})

describe("facets", () => {
  it("offers types, scopes and who, most used first", () => {
    const c = (subject: string, author = "Jim", coauthors: string[] = []) => ({ subject, author, coauthors }) as TrunkCommit
    const f = commitFacets([c("fix(mobile): a"), c("fix(mobile,api): b", "Jim", ["Claude Opus 5.5"]), c("feat(api): c"), c("chore: d")])
    expect(f.types).toEqual(["fix", "chore", "feat"])
    expect(f.scopes).toEqual(["api", "mobile"])
    expect(f.who).toEqual(["Jim", "Claude"])
  })
})
