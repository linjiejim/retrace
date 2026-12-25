import { describe, expect, it } from "vitest"
import { accelerator, ACCELERATORS, eventKey, keysLabel, pageKey, pageKeys, sectionAccelerator } from "./extensions"

const keys = (m: ReturnType<typeof pageKeys>) => Object.fromEntries([...m].map(([k, c]) => [k, "ext" in c ? `ext:${c.ext.id}` : "section" in c ? `section:${c.section}` : c.builtin]))

describe("host extensions", () => {
  it("leaves Retrace's own shortcuts as they were without extensions", () => {
    expect(keys(pageKeys({}))).toEqual({
      "\\": "toggleProjects",
      f: "find",
      r: "refresh",
      ",": "settings",
      j: "toggleDiff",
      o: "addProject",
      "1": "showHome",
      "2": "showFiles",
      "3": "showCommits",
      "4": "showIssues",
      "5": "showPrs",
      "6": "showActions",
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

  it("puts a host's sections on ⌘7 onwards, after the built-in six; a host command still wins its key", () => {
    const section = (id: string) => ({ id, label: id, icon: () => null, available: () => true, List: () => null, Detail: () => null, keys: () => [] })
    const page = keys(pageKeys({ sections: [section("tasks"), section("notes")] }))
    expect(page["6"]).toBe("showActions")
    expect(page["7"]).toBe("section:tasks")
    expect(page["8"]).toBe("section:notes")
    expect(sectionAccelerator(0)).toBe("CmdOrCtrl+7")
    expect(sectionAccelerator(2)).toBe("CmdOrCtrl+9")
    expect(sectionAccelerator(3)).toBeUndefined()
    const mine = { id: "mine", label: "Mine", accelerator: "CmdOrCtrl+7", run: () => {} }
    expect(keys(pageKeys({ sections: [section("tasks")], commands: [mine] }))["7"]).toBe("ext:mine")
  })

  it("writes a shortcut as the Mac does, for tooltips", () => {
    expect(keysLabel("CmdOrCtrl+Alt+1")).toBe("⌥⌘1")
    expect(keysLabel("CmdOrCtrl+Shift+f")).toBe("⇧⌘F")
    expect(keysLabel("Control+`")).toBe("⌃`")
    expect(keysLabel(undefined)).toBe("")
  })

  it("reads ⌘ + one key, or ⌘ + ⌥ + one key, as a page key", () => {
    expect(pageKey("CmdOrCtrl+Alt+1")).toBe("alt+1")
    expect(eventKey({ key: "¡", code: "Digit1", altKey: true })).toBe("alt+1")
    expect(eventKey({ key: "J", code: "KeyJ", altKey: false })).toBe("j")
    expect(pageKey("CmdOrCtrl+,")).toBe(",")
    expect(pageKey("CmdOrCtrl+Shift+F")).toBeUndefined()
    expect(pageKey("Control+`")).toBeUndefined()
    expect(pageKey(undefined)).toBeUndefined()
    expect(Object.keys(ACCELERATORS).length).toBe(18)
  })

  it("leaves the zoom keys out of the page's table: the page reads them itself, from anywhere", () => {
    const page = keys(pageKeys({}))
    expect(["=", "-", "0"].map((k) => page[k])).toEqual([undefined, undefined, undefined])
    expect(ACCELERATORS.zoomIn).toBe("CmdOrCtrl+=")
  })
})
