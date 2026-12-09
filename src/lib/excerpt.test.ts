import { describe, expect, it } from "vitest"
import { linesOfPatch, linesOfText } from "./excerpt-lines"

describe("lines picked in a diff (a host's excerpt)", () => {
  it("come out of a whole file by their 1-based numbers", () => {
    expect(linesOfText("a\nb\nc\nd", 2, 3)).toBe("b\nc")
    expect(linesOfText("a\nb", 2, 9)).toBe("b")
  })

  it("come out of a patch as far as its hunks have them, on either side", () => {
    // @@ -10,3 +10,4 @@: context x, -old, +new1, +new2, context y
    const file = {
      hunks: [{ deletionStart: 10, deletionCount: 3, deletionLineIndex: 0, additionStart: 10, additionCount: 4, additionLineIndex: 0 }],
      deletionLines: ["x\n", "old\n", "y\n"],
      additionLines: ["x\n", "new1\n", "new2\n", "y\n"],
    }
    expect(linesOfPatch(file, "additions", 11, 12)).toBe("new1\nnew2")
    expect(linesOfPatch(file, "deletions", 10, 11)).toBe("x\nold")
    // Collapsed context (outside every hunk) isn't in the patch: left out.
    expect(linesOfPatch(file, "additions", 8, 10)).toBe("x")
  })
})
