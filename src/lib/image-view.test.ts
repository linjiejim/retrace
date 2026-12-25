import { describe, expect, it } from "vitest"
import { clampPlace, closeImages, fitScale, maxScale, openImages, toggleZoom, viewer, zoomAt } from "./image-view"

const room = { w: 1000, h: 600 }
const shot = { w: 2000, h: 1000 }
const middle = { x: 0, y: 0 }

describe("a picture opened large", () => {
  it("fits the window, never drawn above its own size unless it's an icon or a vector", () => {
    expect(fitScale(shot, room)).toBe(0.5)
    expect(fitScale({ w: 400, h: 300 }, room)).toBe(1)
    expect(fitScale({ w: 32, h: 32 }, room)).toBe(6)
    expect(fitScale({ w: 200, h: 200 }, room)).toBe(3)
    expect(fitScale({ w: 400, h: 300 }, room, true)).toBe(2)
  })

  it("zooms around the pointer: what is under it stays there", () => {
    const from = { scale: 0.5, x: 0, y: 0 }
    const at = { x: 200, y: 50 }
    const to = zoomAt(from, 2, at, shot, room)
    expect(to.scale).toBe(1)
    // The picture's own point under the pointer, before and after.
    expect((at.x - to.x) / to.scale).toBeCloseTo((at.x - from.x) / from.scale)
    expect((at.y - to.y) / to.scale).toBeCloseTo((at.y - from.y) / from.scale)
  })

  it("stops at the whole picture and at the most it goes", () => {
    const fit = { scale: 0.5, x: 0, y: 0 }
    expect(zoomAt(fit, 0.1, middle, shot, room)).toEqual(fit)
    expect(zoomAt(fit, 1000, middle, shot, room).scale).toBe(maxScale(0.5))
  })

  it("can't be dragged out of sight, and sits in the middle along a side it fits in", () => {
    expect(clampPlace({ scale: 1, x: 9999, y: -9999 }, shot, room)).toEqual({ scale: 1, x: 500, y: -200 })
    expect(clampPlace({ scale: 0.5, x: 80, y: 80 }, shot, room)).toEqual({ scale: 0.5, x: 0, y: 0 })
  })

  it("double-click goes to its real size and back; twice as large when it's shown at that already", () => {
    const real = toggleZoom({ scale: 0.5, x: 0, y: 0 }, middle, shot, room)
    expect(real.scale).toBe(1)
    expect(toggleZoom(real, middle, shot, room)).toEqual({ scale: 0.5, x: 0, y: 0 })
    expect(toggleZoom({ scale: 1, x: 0, y: 0 }, middle, { w: 400, h: 300 }, room).scale).toBe(2)
  })

  it("opens at a picture of the set, and nothing for an empty one", () => {
    openImages([], 0)
    expect(viewer.get().images).toEqual([])
    openImages([{ name: "a", src: "a" }, { name: "b", src: "b" }], 7)
    expect(viewer.get().at).toBe(1)
    closeImages()
    expect(viewer.get().images).toEqual([])
  })
})
