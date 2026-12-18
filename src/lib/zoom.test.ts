import { describe, expect, it, vi } from "vitest"

vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} })
const { stepZoom, zoomKey, ZOOM_STEPS } = await import("./zoom")

describe("zoom", () => {
  it("steps through the levels and stays at the ends", () => {
    expect(stepZoom(1, 1)).toBe(1.1)
    expect(stepZoom(1, -1)).toBe(0.85)
    expect(stepZoom(ZOOM_STEPS[ZOOM_STEPS.length - 1], 1)).toBe(1.5)
    expect(stepZoom(0.75, -1)).toBe(0.75)
    // A level between steps (an older version's) goes to the next one that way.
    expect(stepZoom(1.2, 1)).toBe(1.25)
    expect(stepZoom(1.2, -1)).toBe(1.1)
  })

  it("reads ⌘ with = or + (⇧=), - or _, and 0; not with ⌥, not without ⌘", () => {
    const e = (key: string, mods: { metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean } = { metaKey: true }) => zoomKey({ key, metaKey: false, ctrlKey: false, altKey: false, ...mods })
    expect(["=", "+", "-", "_", "0"].map((k) => e(k))).toEqual(["zoomIn", "zoomIn", "zoomOut", "zoomOut", "zoomReset"])
    expect(e("=", { metaKey: true, altKey: true })).toBeUndefined()
    expect(e("=", {})).toBeUndefined()
    expect(e("9")).toBeUndefined()
  })
})
