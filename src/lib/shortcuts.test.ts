import { describe, expect, it } from "vitest"
import { ACCELERATORS, keysLabel, pageKey, pageKeys } from "./shortcuts"

describe("shortcuts", () => {
  it("gives the page the ⌘ + one key ones", () => {
    expect(Object.fromEntries(pageKeys())).toEqual({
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
  })

  it("leaves the zoom keys out of the page's table: the page reads them itself, from anywhere", () => {
    expect(["=", "-", "0"].map((k) => pageKeys().get(k))).toEqual([undefined, undefined, undefined])
    expect(ACCELERATORS.zoomIn).toBe("CmdOrCtrl+=")
  })

  it("reads ⌘ + one key as a page key", () => {
    expect(pageKey("CmdOrCtrl+J")).toBe("j")
    expect(pageKey("CmdOrCtrl+,")).toBe(",")
    expect(pageKey("CmdOrCtrl+Shift+F")).toBeUndefined()
    expect(pageKey("Control+`")).toBeUndefined()
    expect(pageKey(undefined)).toBeUndefined()
  })

  it("writes a shortcut as the Mac does, for tooltips", () => {
    expect(keysLabel("CmdOrCtrl+1")).toBe("⌘1")
    expect(keysLabel("CmdOrCtrl+Alt+1")).toBe("⌥⌘1")
    expect(keysLabel("CmdOrCtrl+Shift+f")).toBe("⇧⌘F")
    expect(keysLabel("Control+`")).toBe("⌃`")
    expect(keysLabel(undefined)).toBe("")
  })
})
