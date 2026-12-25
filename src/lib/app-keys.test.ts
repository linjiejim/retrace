import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { ExtSection } from "@/ext"
import type { Overview } from "./types"

// The handler reads the event's target and the page (is a dialog open?): a stand-in for each.
class El {
  constructor(private readonly is: string[] = []) {}
  closest(selector: string) {
    return selector.split(",").some((s) => this.is.includes(s.trim())) ? this : null
  }
  blur() {}
}
let dialog: "dialog" | "alertdialog" | null = null
const pageDocument = {
  querySelector: (selector: string) => (dialog && selector.includes(`[role=${dialog}]`) ? {} : null),
}
vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })

const { keyHandler } = await import("./app-keys")
const { stepItem } = await import("./commands")
const { setExtensions } = await import("./extensions")
const { keyNav } = await import("./keys")
const { queryClient } = await import("./query")
const { ui } = await import("./store")
const initial = ui.get()
// After the imports: the toast kit adds its styles when it finds a document.
vi.stubGlobal("HTMLElement", El)
vi.stubGlobal("document", pageDocument)

/** The page itself (nothing focused), a row's own button, a text field. */
const page = new El()
const button = new El(["button"])
const field = new El(["input"])

function press(handle: (e: KeyboardEvent) => void, key: string, target: El = page, mods: { metaKey?: boolean; altKey?: boolean; code?: string } = {}) {
  const e = { key, code: "", target, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, prevented: false, preventDefault: () => (e.prevented = true), ...mods }
  handle(e as unknown as KeyboardEvent)
  return e
}

describe("keys in a host app's section", () => {
  const project = { id: "/repo", repo: "o/r" }
  const tasks: ExtSection = {
    id: "tasks",
    label: "任务",
    icon: () => null,
    available: (p) => p.repo === "o/r",
    List: () => null,
    Detail: () => null,
    keys: () => ["t1", "t2", "t3"],
  }
  // What the section's list does while it shows (GraphPanel's HostList): ↑ / ↓ go to its rows.
  const graph = vi.fn((dir: 1 | -1) => stepItem(tasks, project, dir))
  const changes = vi.fn()

  beforeEach(() => {
    ui.set(initial)
    queryClient.clear()
    queryClient.setQueryData(["overview", "/repo"], { webUrl: "https://github.com/o/r", trees: [], branches: [] } as unknown as Overview)
    setExtensions({ sections: [tasks] })
    ui.set({ projectId: "/repo", section: "tasks" })
    keyNav.graph = graph
    keyNav.changes = changes
    dialog = null
  })
  afterEach(() => {
    vi.clearAllMocks()
    keyNav.graph = undefined
    keyNav.changes = undefined
  })
  afterAll(() => {
    setExtensions({})
    vi.unstubAllGlobals()
  })

  it("↓ ↑ and j k step through the rows the host lists", () => {
    const keys = keyHandler()
    expect(press(keys, "ArrowDown").prevented).toBe(true)
    expect(ui.get().picks.tasks).toBe("t1")
    press(keys, "j")
    press(keys, "j")
    expect(ui.get().picks.tasks).toBe("t3")
    press(keys, "ArrowDown")
    expect(ui.get().picks.tasks).toBe("t3")
    press(keys, "k")
    press(keys, "ArrowUp")
    expect(ui.get().picks.tasks).toBe("t1")
    // Stepping doesn't open the detail by itself.
    expect(ui.get().diffOpen).toBe(false)
  })

  it("→ and Enter open the picked row's detail and stay in the list; Esc closes it", () => {
    const keys = keyHandler()
    // Nothing picked: nothing to open.
    press(keys, "ArrowRight")
    expect(ui.get().diffOpen).toBe(false)
    press(keys, "ArrowDown")
    expect(press(keys, "ArrowRight").prevented).toBe(true)
    expect(ui.get()).toMatchObject({ picks: { tasks: "t1" }, diffOpen: true, focusArea: "graph" })
    press(keys, "Escape")
    expect(ui.get().diffOpen).toBe(false)
    expect(press(keys, "Enter").prevented).toBe(true)
    expect(ui.get().diffOpen).toBe(true)
    // ↓ with the detail open: the next row, shown in it.
    press(keys, "ArrowDown")
    expect(ui.get()).toMatchObject({ picks: { tasks: "t2" }, diffOpen: true })
  })

  it("Enter on one of the host's own row buttons is that button's click, not the app's", () => {
    const keys = keyHandler()
    press(keys, "ArrowDown")
    const e = press(keys, "Enter", button)
    expect(e.prevented).toBe(false)
    expect(ui.get().diffOpen).toBe(false)
  })

  it("↑ ↓ go to the list even with the changes focused, unless the section keeps its changes", () => {
    ui.set({ focusArea: "changes" })
    press(keyHandler(), "ArrowDown")
    expect(graph).toHaveBeenCalledWith(1)
    expect(changes).not.toHaveBeenCalled()
    setExtensions({ sections: [{ ...tasks, changes: true }] })
    press(keyHandler(), "ArrowDown")
    expect(changes).toHaveBeenCalledWith(1)
  })

  it("leaves the keys to a text field or an open dialog", () => {
    const keys = keyHandler()
    press(keys, "ArrowDown", field)
    press(keys, "Enter", field)
    expect(ui.get()).toMatchObject({ picks: {}, diffOpen: false })
    dialog = "dialog"
    press(keys, "ArrowDown")
    expect(ui.get().picks).toEqual({})
  })

  it("lets a confirmation scroll, activate Cancel and close without changing the page", () => {
    const keys = keyHandler()
    ui.set({ diffOpen: true })
    dialog = "alertdialog"
    for (const key of ["ArrowDown", "ArrowUp", "Enter", "Escape"]) {
      expect(press(keys, key).prevented).toBe(false)
    }
    expect(graph).not.toHaveBeenCalled()
    expect(ui.get().diffOpen).toBe(true)
  })

  it("⌘7 shows the section, not from a text field; the host's own command works from one", () => {
    const jimmy = vi.fn()
    setExtensions({ sections: [tasks], commands: [{ id: "jimmy", label: "Jimmy", accelerator: "CmdOrCtrl+J", run: jimmy }] })
    const keys = keyHandler()
    ui.set({ section: "commits" })
    press(keys, "7", field, { metaKey: true })
    expect(ui.get().section).toBe("commits")
    expect(press(keys, "7", page, { metaKey: true }).prevented).toBe(true)
    expect(ui.get().section).toBe("tasks")
    press(keys, "j", field, { metaKey: true })
    expect(jimmy).toHaveBeenCalledOnce()
  })

  it("without a host app ⌘7 is nothing", () => {
    setExtensions({})
    ui.set({ section: "commits" })
    const e = press(keyHandler(), "7", page, { metaKey: true })
    expect(e.prevented).toBe(false)
    expect(ui.get().section).toBe("commits")
  })
})

describe("keys in the Files section", () => {
  const files = vi.fn()
  const graph = vi.fn()
  const noting = vi.fn()

  beforeAll(() => {
    vi.stubGlobal("HTMLElement", El)
    vi.stubGlobal("document", pageDocument)
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
  })
  beforeEach(() => {
    ui.set({ ...initial, projectId: "/repo", section: "files" })
    Object.assign(keyNav, { changes: files, graph, notes: noting })
    dialog = null
  })
  afterEach(() => {
    vi.clearAllMocks()
    Object.assign(keyNav, { changes: undefined, graph: undefined, notes: undefined })
  })
  afterAll(() => void vi.unstubAllGlobals())

  it("↑ ↓ walk the tree whatever had the focus, N turns notes on and off, → and Enter open nothing", () => {
    const keys = keyHandler()
    press(keys, "ArrowDown")
    press(keys, "k")
    expect(files.mock.calls).toEqual([[1], [-1]])
    expect(graph).not.toHaveBeenCalled()
    expect(press(keys, "n").prevented).toBe(true)
    press(keys, "n", field)
    expect(noting).toHaveBeenCalledOnce()
    press(keys, "ArrowRight")
    press(keys, "Enter")
    expect(ui.get().diffOpen).toBe(false)
  })
})

describe("keys in a host's shell (src/ext.ts `shell`)", () => {
  let active = true
  const shell = { Frame: () => null, active: () => active, activate: vi.fn(() => (active = true)), openSettings: vi.fn() }
  const tab = vi.fn()

  beforeAll(() => {
    // The first group put its stubs away; a GitHub section also stores its filters.
    vi.stubGlobal("HTMLElement", El)
    vi.stubGlobal("document", pageDocument)
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  })
  let clock = 1e9
  beforeEach(() => {
    // Each test a second later: a command run again within 150 ms counts as the menu's echo.
    clock += 1000
    vi.spyOn(performance, "now").mockReturnValue(clock)
    ui.set({ ...initial, projectId: "/repo", section: "commits" })
    active = true
    dialog = null
    setExtensions({ shell, commands: [{ id: "tab", label: "Jimmy", accelerator: "CmdOrCtrl+1", run: tab }], keys: { showCommits: "CmdOrCtrl+Alt+1", showIssues: "CmdOrCtrl+Alt+2" } })
  })
  afterEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
  })
  afterAll(() => {
    setExtensions({})
    vi.unstubAllGlobals()
  })

  it("leaves every key but the host's commands alone while the shell shows something else", () => {
    active = false
    const keys = keyHandler()
    ui.set({ focusMode: false, diffOpen: true })
    expect(press(keys, "Escape").prevented).toBe(false)
    expect(ui.get().diffOpen).toBe(true)
    press(keys, "f")
    expect(ui.get().focusMode).toBe(false)
    press(keys, "2", page, { metaKey: true, altKey: true, key: "™", code: "Digit2" } as never)
    expect(ui.get().section).toBe("commits")
    press(keys, "1", page, { metaKey: true })
    expect(tab).toHaveBeenCalledOnce()
  })

  it("reads ⌥⌘ and a digit by its key's place, whatever character ⌥ makes of it", () => {
    const keys = keyHandler()
    const e = press(keys, "™", page, { metaKey: true, altKey: true, code: "Digit2" })
    expect(e.prevented).toBe(true)
    expect(ui.get().section).toBe("issues")
    // ⌘1 is the host's now, not Commits.
    press(keys, "1", page, { metaKey: true })
    expect(tab).toHaveBeenCalledOnce()
    expect(ui.get().section).toBe("issues")
  })

  it("zooms the window from anywhere in the app, and leaves the keys to a browser's own zoom", async () => {
    const { prefs } = await import("./store")
    prefs.set({ zoom: 1 })
    active = false
    const keys = keyHandler({ zoom: true })
    // ⌘+ is ⇧= on most keyboards; from a text field and with the shell showing something else too.
    expect(press(keys, "+", field, { metaKey: true }).prevented).toBe(true)
    expect(prefs.get().zoom).toBe(1.1)
    expect(active).toBe(false)
    clock += 1000
    vi.spyOn(performance, "now").mockReturnValue(clock)
    dialog = "dialog"
    press(keys, "-", page, { metaKey: true })
    expect(prefs.get().zoom).toBe(1)
    clock += 1000
    vi.spyOn(performance, "now").mockReturnValue(clock)
    press(keys, "=", page, { metaKey: true })
    clock += 1000
    vi.spyOn(performance, "now").mockReturnValue(clock)
    press(keys, "0", page, { metaKey: true })
    expect(prefs.get().zoom).toBe(1)
    dialog = null
    active = true
    const browser = keyHandler({ zoom: false })
    expect(press(browser, "=", page, { metaKey: true }).prevented).toBe(false)
    expect(prefs.get().zoom).toBe(1)
  })
})
