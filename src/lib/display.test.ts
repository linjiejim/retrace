import { afterEach, describe, expect, it } from "vitest"
import { dateTime, duration } from "./display"
import { lang, setLang } from "./i18n"

const initial = lang()
afterEach(() => setLang(initial))

describe("duration", () => {
  it("reads in seconds, minutes and hours", () => {
    setLang("en")
    expect([duration(38), duration(98), duration(3720), duration(-1)]).toEqual(["38s", "1m 38s", "1h 2m", "0s"])
    setLang("zh")
    expect([duration(38), duration(98), duration(3720)]).toEqual(["38 秒", "1 分 38 秒", "1 小时 2 分"])
  })
})

describe("dateTime", () => {
  // local wall-clock times, so the test reads the same in any time zone
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).getTime() / 1000
  const now = new Date(2026, 11, 2, 12, 0)

  it("keeps the time for commits from other years", () => {
    setLang("zh")
    expect(dateTime(at(2025, 10, 4, 9, 12), now)).toBe("2025年11月4日 09:12")
    setLang("en")
    expect(dateTime(at(2025, 10, 4, 9, 12), now)).toBe("Nov 4, 2025 09:12")
  })

  it("leaves out the year for this year's commits", () => {
    setLang("zh")
    expect(dateTime(at(2026, 10, 17, 10, 10), now)).toBe("11月17日 10:10")
    setLang("en")
    expect(dateTime(at(2026, 10, 17, 10, 10), now)).toBe("Nov 17 10:10")
  })
})
