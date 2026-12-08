import { describe, expect, it } from "vitest"
import { accelerator, ACCELERATORS, pageKey, pageKeys } from "./extensions"

const keys = (m: ReturnType<typeof pageKeys>) => Object.fromEntries([...m].map(([k, c]) => [k, "ext" in c ? `ext:${c.ext.id}` : c.builtin]))

describe("host extensions", () => {
  it("leaves Retrace's own shortcuts as they were without extensions", () => {
    expect(keys(pageKeys({}))).toEqual({
      "\\": "toggleProjects",
      f: "find",
      r: "refresh",
      ",": "settings",
      j: "toggleDiff",
      o: "addProject",
      "1": "showCommits",
      "2": "showIssues",
      "3": "showPrs",
      "4": "showActions",
    })
    expect(accelerator("toggleDiff", {})).toBe("CmdOrCtrl+J")
    expect(accelerator("openInTerminal", {})).toBe("Control+`")
  })

  it("moves or removes a built-in shortcut in the menu and the page alike", () => {
    const ext = { keys: { toggleDiff: "CmdOrCtrl+D", refresh: null } }
    expect(accelerator("toggleDiff", ext)).toBe("CmdOrCtrl+D")
    expect(accelerator("refresh", ext)).toBeUndefined()
    const page = keys(pageKeys(ext))
    expect(page.d).toBe("toggleDiff")
    expect(page.j).toBeUndefined()
    expect(page.r).toBeUndefined()
  })

  it("adds a host command's ⌘ shortcut to the page, ahead of a built-in one on the same key", () => {
    const toggle = { id: "jimmy", label: "Jimmy", accelerator: "CmdOrCtrl+J", run: () => {} }
    expect(keys(pageKeys({ commands: [toggle] })).j).toBe("ext:jimmy")
    expect(keys(pageKeys({ commands: [{ ...toggle, accelerator: "CmdOrCtrl+Shift+J" }] })).j).toBe("toggleDiff")
  })

  it("reads only ⌘ + one key as a page key", () => {
    expect(pageKey("CmdOrCtrl+,")).toBe(",")
    expect(pageKey("CmdOrCtrl+Shift+F")).toBeUndefined()
    expect(pageKey("Control+`")).toBeUndefined()
    expect(pageKey(undefined)).toBeUndefined()
    expect(Object.keys(ACCELERATORS).length).toBe(13)
  })
})
