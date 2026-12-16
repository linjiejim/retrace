import { describe, expect, it } from "vitest"
import { DEFAULT_FOCUS_LAYOUT, DEFAULT_LAYOUT, DEFAULT_SHELL_LAYOUT, FOCUS_PANELS, MIN_SIZE, PANELS, SHELL_PANELS, edgesOf, fitViews, isValid, minSize, movePanel, panelsIn, removePanel, resize, type Node } from "./layout"

const ids = (n: Node) => panelsIn(n).sort()

describe("layout", () => {
  it("the default layout holds each view exactly once", () => {
    expect(isValid(DEFAULT_LAYOUT)).toBe(true)
  })

  it("focus mode's layout holds just the file list and the diff", () => {
    expect(isValid(DEFAULT_FOCUS_LAYOUT, FOCUS_PANELS)).toBe(true)
    expect(isValid(DEFAULT_FOCUS_LAYOUT)).toBe(false)
    expect(isValid(DEFAULT_LAYOUT, FOCUS_PANELS)).toBe(false)
  })

  it("rejects broken stored layouts", () => {
    expect(isValid(null)).toBe(false)
    expect(isValid({ type: "panel", id: "diff" })).toBe(false)
    expect(isValid({ type: "split", dir: "row", children: [{ node: { type: "panel", id: "diff" }, size: 1 }] })).toBe(false)
  })

  it("docking keeps every view once and stays valid", () => {
    let l = DEFAULT_LAYOUT
    for (const [id, target, side] of [
      ["diff", "projects", "right"],
      ["projects", "diff", "bottom"],
      ["changes", "graph", "center"],
      ["graph", "changes", "top"],
      ["projects", "graph", "left"],
    ] as const) {
      l = movePanel(l, id, target, side)
      expect(isValid(l), `${id} → ${target} ${side}`).toBe(true)
      expect(ids(l)).toEqual(["changes", "diff", "graph", "projects"])
    }
  })

  it("docks on the requested side", () => {
    const l = movePanel(DEFAULT_LAYOUT, "diff", "graph", "top")
    const edges = edgesOf(l)
    expect(edges.get("projects")).toEqual({ top: true, left: true })
    expect(edges.get("diff")).toEqual({ top: true, left: false })
    expect(edges.get("graph")).toEqual({ top: false, left: false })
  })

  it("knows which views touch the top-left corner", () => {
    const e = edgesOf(DEFAULT_LAYOUT)
    expect(e.get("projects")).toEqual({ top: true, left: true })
    expect(e.get("graph")).toEqual({ top: true, left: false })
    expect(e.get("changes")).toEqual({ top: false, left: true })
    expect(e.get("diff")).toEqual({ top: false, left: false })
    const hidden = removePanel(DEFAULT_LAYOUT, "projects")!
    expect(edgesOf(hidden).get("changes")).toEqual({ top: true, left: true })
  })

  it("moving the projects view into a row keeps it narrow", () => {
    const l = movePanel(DEFAULT_LAYOUT, "projects", "diff", "right")
    const find = (n: Node): { size: number; fixed?: boolean } | null => {
      if (n.type === "panel") return null
      for (const c of n.children) {
        if (c.node.type === "panel" && c.node.id === "projects") return c
        const f = find(c.node)
        if (f) return f
      }
      return null
    }
    expect(find(l)).toMatchObject({ size: 220, fixed: true })
  })

  it("minimum sizes add up along a split and overlap across it", () => {
    const { projects, changes, graph, diff } = MIN_SIZE
    // Left column | right column: widths add, heights take the taller column.
    expect(minSize(DEFAULT_LAYOUT, "row")).toBe(Math.max(projects.w, changes.w) + Math.max(graph.w, diff.w) + 1)
    expect(minSize(DEFAULT_LAYOUT, "column")).toBe(Math.max(projects.h + changes.h + 1, graph.h + diff.h + 1))
    // A hidden view takes nothing.
    expect(minSize(DEFAULT_LAYOUT, "column", new Set(["diff"]))).toBe(projects.h + changes.h + 1)
  })

  it("resizing never squeezes either side below its minimum", () => {
    const shrink = resize(DEFAULT_LAYOUT, [], 0, 1, -500, [260, 1000], [220, 320])
    if (shrink.type !== "split") throw new Error()
    expect(shrink.children[0].size).toBe(220)
    const grow = resize(DEFAULT_LAYOUT, [], 0, 1, 5000, [260, 1000], [220, 320])
    if (grow.type !== "split") throw new Error()
    expect(grow.children[0].size).toBe(260 + 1000 - 320)
  })

  describe("a host's views (src/ext.ts views)", () => {
    const jimmy = { id: "jimmy", width: 380 }

    it("go in as a column at the right edge, and the layout stays valid", () => {
      const l = fitViews(DEFAULT_LAYOUT, PANELS, [jimmy])
      expect(isValid(l)).toBe(true)
      expect(ids(l)).toEqual(["changes", "diff", "graph", "jimmy", "projects"])
      expect(l.type === "split" && l.dir === "row" && l.children.at(-1)).toEqual({ node: { type: "panel", id: "jimmy" }, size: 380, fixed: true })
      expect(edgesOf(l).get("projects")).toEqual({ top: true, left: true })
    })

    it("change nothing when they're already there, or when there are none", () => {
      const l = fitViews(DEFAULT_LAYOUT, PANELS, [jimmy])
      expect(fitViews(l, PANELS, [jimmy])).toBe(l)
      expect(fitViews(DEFAULT_LAYOUT, PANELS, [])).toBe(DEFAULT_LAYOUT)
    })

    it("dock like the built-in ones, and stay put where they were docked", () => {
      let l = fitViews(DEFAULT_LAYOUT, PANELS, [jimmy])
      l = movePanel(l, "jimmy", "projects", "bottom")
      expect(isValid(l)).toBe(true)
      expect(fitViews(l, PANELS, [jimmy])).toBe(l)
      l = movePanel(l, "diff", "jimmy", "center")
      expect(ids(l)).toEqual(["changes", "diff", "graph", "jimmy", "projects"])
    })

    it("go when the host no longer has them", () => {
      const l = fitViews(DEFAULT_LAYOUT, PANELS, [jimmy])
      expect(fitViews(l, PANELS, [])).toEqual(DEFAULT_LAYOUT)
    })

    it("are kept by the stored layout's check, but not a second built-in view or a repeated id", () => {
      const l = fitViews(DEFAULT_LAYOUT, PANELS, [jimmy])
      expect(isValid(l)).toBe(true)
      expect(isValid(fitViews(DEFAULT_FOCUS_LAYOUT, FOCUS_PANELS, [jimmy]), FOCUS_PANELS)).toBe(true)
      const twice: Node = { type: "split", dir: "row", children: [{ node: l, size: 1 }, { node: { type: "panel", id: "jimmy" }, size: 1 }] }
      expect(isValid(twice)).toBe(false)
    })
  })
})

describe("the layout in a host's shell", () => {
  it("is the list over the changes and the diff, without the projects (the shell's sidebar has them)", () => {
    expect(isValid(DEFAULT_SHELL_LAYOUT, SHELL_PANELS)).toBe(true)
    expect(ids(DEFAULT_SHELL_LAYOUT)).toEqual(["changes", "diff", "graph"])
    // The main layout isn't one (it has the projects), nor one without the diff.
    expect(isValid(DEFAULT_LAYOUT, SHELL_PANELS)).toBe(false)
    expect(isValid(removePanel(DEFAULT_SHELL_LAYOUT, "diff"), SHELL_PANELS)).toBe(false)
    // The graph spans the top; the changes sit left of the diff.
    expect(edgesOf(DEFAULT_SHELL_LAYOUT).get("graph")).toEqual({ top: true, left: true })
    expect(edgesOf(DEFAULT_SHELL_LAYOUT).get("changes")).toEqual({ top: false, left: true })
  })
})
