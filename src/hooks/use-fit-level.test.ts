import { describe, expect, it } from "vitest"
import { overflows } from "./use-fit-level"

const row = (scrollWidth: number, clientWidth: number) => ({ scrollWidth, clientWidth }) as HTMLElement

describe("overflows", () => {
  it("leaves a pixel of rounding alone", () => {
    // WebKit, zoomed 1.1×: a 1016.73px header reports 1016 / 1017 with nothing cut.
    expect(overflows(row(1017, 1016))).toBe(false)
    expect(overflows(row(1016, 1016))).toBe(false)
  })
  it("sees a row that really doesn't fit", () => {
    expect(overflows(row(1018, 1016))).toBe(true)
    expect(overflows(row(700, 520))).toBe(true)
  })
})
