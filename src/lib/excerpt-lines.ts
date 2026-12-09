// The text of lines picked in a diff, for a host's excerpt (excerpt.ts). Pure: no page, no store.

export type DiffSide = "deletions" | "additions"

/** Lines `start`–`end` (1-based) of a whole file's text. */
export function linesOfText(text: string, start: number, end: number): string {
  return text.split("\n").slice(start - 1, end).join("\n")
}

interface HunkLike {
  additionStart: number
  additionCount: number
  additionLineIndex: number
  deletionStart: number
  deletionCount: number
  deletionLineIndex: number
}

/** Lines `start`–`end` of one side of a parsed patch, as far as its hunks have them (collapsed context isn't in a patch). */
export function linesOfPatch(file: { hunks: HunkLike[]; additionLines: string[]; deletionLines: string[] }, side: DiffSide, start: number, end: number): string {
  const out: string[] = []
  const lines = side === "additions" ? file.additionLines : file.deletionLines
  for (let n = start; n <= end; n++) {
    const h = file.hunks.find((h) => (side === "additions" ? n >= h.additionStart && n < h.additionStart + h.additionCount : n >= h.deletionStart && n < h.deletionStart + h.deletionCount))
    if (!h) continue
    const i = side === "additions" ? h.additionLineIndex + (n - h.additionStart) : h.deletionLineIndex + (n - h.deletionStart)
    const line = lines[i]
    if (line !== undefined) out.push(line.replace(/\r?\n$/, ""))
  }
  return out.join("\n")
}
