// Picked text a host app can quote (src/ext.ts `onExcerpt`): a selection inside an issue's or a
// pull request's text (an element marked `data-excerpt`), or lines picked in a diff by their numbers.
// Nothing here runs without the host's `onExcerpt`: Retrace on its own selects text and lines as ever.

import type { ExtExcerpt } from "@/ext"
import { currentContext } from "./context"
import { extensions } from "./extensions"

/** The most of a selection a host gets. */
export const EXCERPT_CHARS = 2000

export const excerptsOn = () => !!extensions().onExcerpt

const clip = (s: string) => (s.length > EXCERPT_CHARS ? `${s.slice(0, EXCERPT_CHARS - 1)}…` : s)

function project() {
  const p = currentContext().project
  return p ? { id: p.id, repo: p.repo } : null
}

/** What a marked element is in: the issue or the pull request picked now (titles as far as loaded). */
function thing() {
  const c = currentContext()
  if (c.issue) return { kind: "issue" as const, ...c.issue }
  if (c.pr) return { kind: "pr" as const, ...c.pr }
  return null
}

const elementOf = (n: Node | null) => (n instanceof Element ? n : (n?.parentElement ?? null))

/**
 * The selection now, when all of it is inside one marked element: `data-excerpt="body"` (an issue's
 * or a pull request's description) or `"comment"` (with `data-excerpt-url` and `data-excerpt-author`).
 */
export function textExcerpt(selection: Selection | null = window.getSelection()): ExtExcerpt | null {
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  const box = elementOf(range.startContainer)?.closest<HTMLElement>("[data-excerpt]")
  if (!box || box !== elementOf(range.endContainer)?.closest<HTMLElement>("[data-excerpt]")) return null
  const text = selection.toString().trim()
  const p = project()
  const t = thing()
  if (!text || !p || !t) return null
  const r = range.getBoundingClientRect()
  const url = box.dataset.excerptUrl
  return {
    text: clip(text),
    rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    project: p,
    source: { ...t, ...(box.dataset.excerpt === "comment" && url ? { comment: { url, author: box.dataset.excerptAuthor || null } } : {}) },
  }
}

let watching = false

/** Once, when the host takes excerpts: a selection made with the mouse or the keyboard is told to it when it settles. */
export function watchTextExcerpts() {
  const tell = extensions().onExcerpt
  if (!tell || watching) return
  watching = true
  const check = () => {
    const e = textExcerpt()
    if (e) tell(e)
  }
  // After the click that ended a drag has been handled (a click on selected text collapses it first).
  document.addEventListener("pointerup", () => setTimeout(check, 0))
  document.addEventListener("keyup", (e) => {
    if (e.shiftKey && (e.key.startsWith("Arrow") || e.key === "Home" || e.key === "End")) check()
  })
}

import type { DiffSide } from "./excerpt-lines"

export { linesOfPatch, linesOfText, type DiffSide } from "./excerpt-lines"

/**
 * Lines picked in a diff (by their numbers): told to the host with the file, the lines, the side and
 * what the diff is of (a commit; the pull request open now). `at` is where the pointer let go.
 */
export function tellDiffLines(d: { path: string; start: number; end: number; side: DiffSide; text: string; commit?: string; at: { x: number; y: number } }) {
  const tell = extensions().onExcerpt
  const p = project()
  if (!tell || !p) return
  const [lo, hi] = d.start <= d.end ? [d.start, d.end] : [d.end, d.start]
  const pr = currentContext().pr?.number
  tell({
    text: clip(d.text),
    rect: { x: d.at.x, y: d.at.y, w: 0, h: 0 },
    project: p,
    source: { kind: "diff", path: d.path, lines: [lo, hi], side: d.side === "deletions" ? "old" : "new", ...(pr ? { pr } : {}), ...(d.commit ? { commit: d.commit } : {}) },
  })
}
