import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { Overview } from "./types"

// The handler reads the event's target and the page (is a dialog open?): a stand-in for each.
class El {
  constructor(
    private readonly is: string[] = [],
    readonly dataset: Record<string, string> = {},
  ) {}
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
const { keyNav } = await import("./keys")
const { queryClient } = await import("./query")
const { prefs, ui } = await import("./store")
const initial = ui.get()
// After the imports: the toast kit adds its styles when it finds a document.
vi.stubGlobal("HTMLElement", El)
vi.stubGlobal("document", pageDocument)

/** The page itself (nothing focused), a list's row, any other button, a text field. */
const page = new El()
const row = (id: string) => new El(["[data-row]", "button"], { row: id })
const button = new El(["button"])
const field = new El(["input"])

function press(handle: (e: KeyboardEvent) => void, key: string, target: El = page, mods: { metaKey?: boolean; altKey?: boolean } = {}) {
  const e = { key, target, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, prevented: false, preventDefault: () => (e.prevented = true), ...mods }
  handle(e as unknown as KeyboardEvent)
  return e
}

describe("keys in the Issues section", () => {
  const graph = vi.fn()
  const changes = vi.fn()

  beforeEach(() => {
    ui.set(initial)
    queryClient.clear()
    queryClient.setQueryData(["overview", "/repo"], { webUrl: "https://github.com/o/r", trees: [], branches: [] } as unknown as Overview)
    ui.set({ projectId: "/repo", section: "issues" })
    keyNav.graph = graph
    keyNav.changes = changes
    dialog = null
  })
  afterEach(() => {
    vi.clearAllMocks()
    keyNav.graph = undefined
    keyNav.changes = undefined
  })
  afterAll(() => void vi.unstubAllGlobals())

  it("↓ ↑ and j k step through the list, even with the changes focused: it has no files", () => {
    const keys = keyHandler()
    expect(press(keys, "ArrowDown").prevented).toBe(true)
    ui.set({ focusArea: "changes" })
    for (const key of ["j", "k", "ArrowUp"]) press(keys, key)
    expect(graph.mock.calls).toEqual([[1], [1], [-1], [-1]])
    expect(changes).not.toHaveBeenCalled()
    // Stepping doesn't open the detail by itself.
    expect(ui.get().diffOpen).toBe(false)
    ui.set({ section: "commits" })
    press(keys, "ArrowDown")
    expect(changes).toHaveBeenCalledWith(1)
  })

  it("→ and Enter open the picked issue and stay in the list; Esc closes it", () => {
    const keys = keyHandler()
    // Nothing picked: nothing to open.
    press(keys, "ArrowRight")
    expect(ui.get().diffOpen).toBe(false)
    ui.set({ issue: 7 })
    expect(press(keys, "ArrowRight").prevented).toBe(true)
    expect(ui.get()).toMatchObject({ issue: 7, diffOpen: true, focusArea: "graph" })
    press(keys, "Escape")
    expect(ui.get().diffOpen).toBe(false)
    expect(press(keys, "Enter").prevented).toBe(true)
    expect(ui.get().diffOpen).toBe(true)
  })

  it("Enter on a row opens that one; on any other button it's the button's click", () => {
    const keys = keyHandler()
    ui.set({ issue: 7 })
    expect(press(keys, "Enter", button).prevented).toBe(false)
    expect(ui.get().diffOpen).toBe(false)
    expect(press(keys, "Enter", row("i12")).prevented).toBe(true)
    expect(ui.get()).toMatchObject({ issue: 12, diffOpen: true })
  })

  it("leaves the keys to a text field or an open dialog", () => {
    const keys = keyHandler()
    ui.set({ issue: 7 })
    press(keys, "ArrowDown", field)
    press(keys, "Enter", field)
    dialog = "dialog"
    press(keys, "ArrowDown")
    press(keys, "Enter")
    expect(graph).not.toHaveBeenCalled()
    expect(ui.get().diffOpen).toBe(false)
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

  it("⌘4 shows it, not from a text field nor with ⌥; ⌘7 is nothing", () => {
    const keys = keyHandler()
    ui.set({ section: "commits" })
    press(keys, "4", field, { metaKey: true })
    press(keys, "4", page, { metaKey: true, altKey: true })
    expect(press(keys, "7", page, { metaKey: true }).prevented).toBe(false)
    expect(ui.get().section).toBe("commits")
    expect(press(keys, "4", page, { metaKey: true }).prevented).toBe(true)
    expect(ui.get().section).toBe("issues")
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

describe("the zoom keys", () => {
  beforeAll(() => {
    // The groups before put their stubs away.
    vi.stubGlobal("HTMLElement", El)
    vi.stubGlobal("document", pageDocument)
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
    // Each press a second later: a command run again within 150 ms counts as the menu's echo.
    let clock = 1e9
    vi.spyOn(performance, "now").mockImplementation(() => (clock += 1000))
  })
  afterAll(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it("zoom the window from anywhere in the app, and are left to a browser's own zoom", () => {
    prefs.set({ zoom: 1 })
    const keys = keyHandler({ zoom: true })
    // ⌘+ is ⇧= on most keyboards; from a text field and with a dialog open too.
    expect(press(keys, "+", field, { metaKey: true }).prevented).toBe(true)
    expect(prefs.get().zoom).toBe(1.1)
    dialog = "dialog"
    press(keys, "-", page, { metaKey: true })
    expect(prefs.get().zoom).toBe(1)
    press(keys, "=", page, { metaKey: true })
    expect(prefs.get().zoom).toBe(1.1)
    press(keys, "0", page, { metaKey: true })
    expect(prefs.get().zoom).toBe(1)
    dialog = null
    const browser = keyHandler({ zoom: false })
    expect(press(browser, "=", page, { metaKey: true }).prevented).toBe(false)
    expect(prefs.get().zoom).toBe(1)
  })
})
