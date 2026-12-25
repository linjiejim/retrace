import { beforeEach, describe, expect, it, vi } from "vitest"

const saved = new Map<string, string>()
vi.stubGlobal("localStorage", { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) })
const { setLang } = await import("./i18n")
const { addNote, anchor, blockFor, editNote, notes, notesTask, placeNotes, quoteOf, removeNotes } = await import("./notes")

const text = ["# Rules", "", "- run the tests", "- go to main", "", "## UI", "", "- one accent"].join("\n")
const on = (lines: [number, number] | null, note = "n") => ({ tree: "/r", path: "AGENTS.md", lines, quote: lines ? quoteOf(text, lines) : "", text: note })

beforeEach(() => notes.set({ list: [] }))

describe("notes on files", () => {
  it("are kept on this machine as they are written, changed and taken away; taking away can be undone", () => {
    addNote(on([3, 3], "a"))
    addNote(on(null, "b"))
    const [a, b] = notes.get().list
    editNote(a.id, "a2")
    expect(JSON.parse(saved.get("retrace.notes.v1")!).map((n: { text: string }) => n.text)).toEqual(["a2", "b"])
    const undo = removeNotes([a.id])
    expect(notes.get().list).toEqual([b])
    undo()
    undo()
    expect(notes.get().list.map((n) => n.text)).toEqual(["a2", "b"])
  })

  it("find their lines again after the file changed above them, or was indented", () => {
    const note = on([3, 4])
    expect(anchor(note, text)).toEqual([3, 4])
    expect(anchor(note, `intro\n\n${text}`)).toEqual([5, 6])
    expect(anchor(note, text.replace(/^- /gm, "  - "))).toEqual([3, 4])
  })

  it("take the nearest place when the same line is there more than once", () => {
    const many = ["x", "a", "x", "b", "x"].join("\n")
    expect(anchor({ lines: [3, 3], quote: "x" }, many)).toEqual([3, 3])
    expect(anchor({ lines: [4, 4], quote: "x" }, many)).toEqual([3, 3])
  })

  it("are lost, not dropped, when their text is gone; a blank line isn't looked for elsewhere", () => {
    const changed = text.replace("go to main", "open a pull request")
    expect(anchor(on([4, 4]), changed)).toBeNull()
    expect(anchor(on([2, 2]), `intro\n${text}`)).toBeNull()
    const placed = placeNotes([{ ...on([8, 8], "last"), id: "1" }, { ...on([4, 4], "gone"), id: "2" }, { ...on(null, "file"), id: "3" }], changed)
    expect(placed.map((n) => [n.text, n.at, n.lost])).toEqual([
      ["file", null, false],
      ["gone", null, true],
      ["last", [8, 8], false],
    ])
  })

  it("show under the smallest rendered block that has their last line", () => {
    const blocks: [number, number][] = [[1, 1], [3, 9], [3, 4], [5, 9], [6, 7], [11, 12]]
    expect(blockFor(blocks, 7)).toEqual([6, 7])
    expect(blockFor(blocks, 9)).toEqual([5, 9])
    expect(blockFor(blocks, 10)).toEqual([5, 9])
    expect(blockFor(blocks, 99)).toEqual([11, 12])
    expect(blockFor([], 3)).toBeNull()
  })

  it("make a task: the version, each file, each note with its lines and what they say", () => {
    setLang("zh")
    const files = [
      { path: "AGENTS.md", dirty: true, notes: placeNotes([{ ...on([3, 4], "写清楚跑哪些\n不然没人跑"), id: "1" }, { ...on(null, "太长了"), id: "2" }], text) },
      { path: "docs/DESIGN.md", dirty: false, notes: placeNotes([{ ...on([8, 8], "删掉"), id: "3" }], text) },
    ]
    expect(notesTask({ repo: "o/r", branch: "main", commit: "a7047584feaa", unpushed: true, files })).toBe(
      [
        "o/r，行号按 main a704758",
        "这个提交可能还没推到 GitHub，以引的原文为准。",
        "",
        "### AGENTS.md",
        "（有还没提交的改动，以引的原文为准）",
        "",
        "1. 整个文件",
        "   太长了",
        "2. 第 3–4 行",
        "   > - run the tests",
        "   > - go to main",
        "",
        "   写清楚跑哪些",
        "   不然没人跑",
        "",
        "### docs/DESIGN.md",
        "",
        "1. 第 8 行",
        "   > - one accent",
        "",
        "   删掉",
      ].join("\n"),
    )
    setLang("en")
  })
})
