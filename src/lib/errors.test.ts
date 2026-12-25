import { describe, expect, it } from "vitest"
import { errorLine, errorText } from "./errors"

describe("errorLine", () => {
  it("is an Error's message", () => {
    expect(errorLine(new Error("Rendered fewer hooks than expected."))).toBe("Rendered fewer hooks than expected.")
  })

  it("names the kind of error when it isn't a plain Error", () => {
    expect(errorLine(new TypeError("x is not a function"))).toBe("TypeError: x is not a function")
  })

  it("keeps the first line only", () => {
    expect(errorLine(new Error("first\n  at second"))).toBe("first")
    expect(errorLine("  thrown text\nmore  ")).toBe("thrown text")
  })

  it("is the kind alone for an Error without a message", () => {
    expect(errorLine(new RangeError(""))).toBe("RangeError")
    expect(errorLine(new Error(""))).toBe("Error")
  })

  it("says something for anything else thrown", () => {
    expect(errorLine({ code: 7 })).toBe('{"code":7}')
    expect(errorLine(null)).toBe("null")
    expect(errorLine(undefined)).toBe("undefined")
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(errorLine(loop)).toBe("[object Object]")
  })

  it("cuts a long one short", () => {
    const line = errorLine(new Error("x".repeat(500)))
    expect(line).toHaveLength(300)
    expect(line.endsWith("…")).toBe(true)
  })
})

describe("errorText", () => {
  it("keeps every line and the whole length, for a log", () => {
    expect(errorText(new TypeError("first\n  second"))).toBe("TypeError: first\n  second")
    expect(errorText("x".repeat(500))).toHaveLength(500)
  })
})
