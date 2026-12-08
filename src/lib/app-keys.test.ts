import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest"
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
let dialog = false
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
vi.stubGlobal("document", { querySelector: () => (dialog ? {} : null) })

/** The page itself (nothing focused), a row's own button, a text field. */
const page = new El()
const button = new El(["button"])
const field = new El(["input"])

function press(handle: (e: KeyboardEvent) => void, key: string, target: El = page, mods: { metaKey?: boolean } = {}) {
  const e = { key, target, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, prevented: false, preventDefault: () => (e.prevented = true), ...mods }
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
    dialog = false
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
    dialog = true
    press(keys, "ArrowDown")
    expect(ui.get().picks).toEqual({})
  })

  it("⌘5 shows the section, not from a text field; the host's own command works from one", () => {
    const jimmy = vi.fn()
    setExtensions({ sections: [tasks], commands: [{ id: "jimmy", label: "Jimmy", accelerator: "CmdOrCtrl+J", run: jimmy }] })
    const keys = keyHandler()
    ui.set({ section: "commits" })
    press(keys, "5", field, { metaKey: true })
    expect(ui.get().section).toBe("commits")
    expect(press(keys, "5", page, { metaKey: true }).prevented).toBe(true)
    expect(ui.get().section).toBe("tasks")
    press(keys, "j", field, { metaKey: true })
    expect(jimmy).toHaveBeenCalledOnce()
  })

  it("without a host app ⌘5 is nothing", () => {
    setExtensions({})
    ui.set({ section: "commits" })
    const e = press(keyHandler(), "5", page, { metaKey: true })
    expect(e.prevented).toBe(false)
    expect(ui.get().section).toBe("commits")
  })
})
