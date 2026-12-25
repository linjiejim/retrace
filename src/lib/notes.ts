// Notes written on files in the Files section: what a reviewer wants changed, kept on this machine
// (never in the repository) until they are handed to whoever changes the files. A note holds the
// lines it's about word for word, so it finds them again after the file changed.

import { createStore } from "./observable"
import { t } from "./i18n"

export interface Note {
  id: string
  /** The worktree the file was read in: its notes show there. */
  tree: string
  path: string
  /** First and last line it's about, 1-based, when it was written; null: the whole file. */
  lines: [number, number] | null
  /** Those lines as they were (the first `QUOTE_LINES`). */
  quote: string
  text: string
}

const KEY = "retrace.notes.v1"
const QUOTE_LINES = 60

function load(): Note[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]")
    return Array.isArray(list) ? list.filter((n): n is Note => !!n && typeof n.id === "string" && typeof n.tree === "string" && typeof n.path === "string" && typeof n.text === "string" && typeof n.quote === "string") : []
  } catch {
    return []
  }
}

export const notes = createStore<{ list: Note[] }>({ list: load() })
notes.subscribe(() => {
  try {
    localStorage.setItem(KEY, JSON.stringify(notes.get().list))
  } catch {
    // Storage refused or full: the notes last as long as the window.
  }
})

let seq = 0
export function addNote(note: Omit<Note, "id">) {
  const id = `${Date.now().toString(36)}-${++seq}`
  notes.set((s) => ({ list: [...s.list, { ...note, id }] }))
}
export const editNote = (id: string, text: string) => notes.set((s) => ({ list: s.list.map((n) => (n.id === id ? { ...n, text } : n)) }))

/** Takes notes away; the function it returns puts them back where they were. */
export function removeNotes(ids: string[]): () => void {
  const gone = new Set(ids)
  const before = notes.get().list
  const removed = before.filter((n) => gone.has(n.id))
  notes.set({ list: before.filter((n) => !gone.has(n.id)) })
  return () =>
    notes.set((s) => {
      const have = new Set(s.list.map((n) => n.id))
      return { list: [...s.list, ...removed.filter((n) => !have.has(n.id))].sort((a, b) => a.id.localeCompare(b.id)) }
    })
}

/** The lines of `text` a new note on `lines` keeps. */
export const quoteOf = (text: string, [from, to]: [number, number]) =>
  text
    .split("\n")
    .slice(from - 1, Math.min(to, from - 1 + QUOTE_LINES))
    .join("\n")

/**
 * Where a note's lines are in the file as it is now: where they were if they still read the same,
 * else the nearest place that reads the same (indentation aside). Null when no place does.
 */
export function anchor(note: Pick<Note, "lines" | "quote">, text: string): [number, number] | null {
  if (!note.lines) return null
  const [from, to] = note.lines
  const lines = text.split("\n").map((l) => l.trim())
  const quote = note.quote.split("\n").map((l) => l.trim())
  const at = (i: number) => i >= 0 && i + quote.length <= lines.length && quote.every((q, k) => lines[i + k] === q)
  // Only blank lines: nothing to find it by once it moved.
  const blank = quote.every((q) => !q)
  const span = to - from
  for (let d = 0; d <= (blank ? 0 : lines.length); d++) {
    for (const i of d ? [from - 1 - d, from - 1 + d] : [from - 1]) if (at(i)) return [i + 1, Math.min(lines.length, i + 1 + span)]
  }
  return null
}

/** A note with where it is now. `lost`: its lines aren't in the file any more. */
export interface PlacedNote extends Note {
  at: [number, number] | null
  lost: boolean
}

/** Notes on one file in reading order: the whole file's first, then the lost ones, then down the page. `text` null: not a text file. */
export function placeNotes(list: Note[], text: string | null): PlacedNote[] {
  const placed = list.map((n) => {
    const at = n.lines && text !== null ? anchor(n, text) : null
    return { ...n, at, lost: !!n.lines && !at }
  })
  const rank = (n: PlacedNote) => (n.at ? n.at[1] : n.lost ? 0 : -1)
  return placed.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
}

/**
 * Which block of a rendered file shows a note that ends on `line`: the smallest that has the line,
 * else (a blank line) the last one before it.
 */
export function blockFor(blocks: [number, number][], line: number): [number, number] | null {
  let best: [number, number] | null = null
  for (const b of blocks) if (b[0] <= line && line <= b[1] && (!best || b[1] - b[0] <= best[1] - best[0])) best = b
  if (best) return best
  for (const b of blocks) if (b[1] < line && (!best || b[1] > best[1] || (b[1] === best[1] && b[0] > best[0]))) best = b
  return best
}

/** The original as quoted to whoever makes the change: enough lines to find it. */
const SHOWN_LINES = 8
const SHOWN_CHARS = 600
function shownQuote(quote: string): string[] {
  const all = quote.split("\n")
  const lines = all.slice(0, SHOWN_LINES)
  let left = SHOWN_CHARS
  const out: string[] = []
  for (const l of lines) {
    if (left <= 0) break
    out.push(l.length > left ? `${l.slice(0, left)}…` : l)
    left -= l.length
  }
  if (out.length < all.length) out.push("…")
  return out
}

export interface NotedFile {
  path: string
  /** Its notes, placed. */
  notes: PlacedNote[]
  /** It has changes nobody else can see yet: not committed. */
  dirty: boolean
}

/**
 * Notes as a task to paste or hand over: what the line numbers are of, then each file with its notes,
 * each with its lines and what they say now (or said, when they're gone).
 */
export function notesTask({ repo, branch, commit, unpushed, files }: { repo: string; branch: string | null; commit: string | null; unpushed: boolean; files: NotedFile[] }): string {
  const version = [branch, commit?.slice(0, 7)].filter(Boolean).join(" ")
  const out = [version ? t("{repo}, line numbers as of {version}", { repo, version }) : repo]
  if (unpushed) out.push(t("That commit may not be on GitHub yet: go by the quoted text."))
  for (const f of files) {
    out.push("", `### ${f.path}`)
    if (f.dirty) out.push(t("(Has changes that aren't committed yet: go by the quoted text.)"))
    f.notes.forEach((n, i) => {
      const where = n.at ? (n.at[0] === n.at[1] ? t("Line {n}", { n: n.at[0] }) : t("Lines {a}–{b}", { a: n.at[0], b: n.at[1] })) : n.lost ? t("Text since changed") : t("The whole file")
      out.push(...(i ? [] : [""]), `${i + 1}. ${where}`)
      if (n.lines) out.push(...shownQuote(n.quote).map((l) => `   > ${l}`), "")
      out.push(...n.text.split("\n").map((l) => (l ? `   ${l}` : "")))
    })
  }
  return out.join("\n")
}
