// Where notes can stand in rendered Markdown: each block (a paragraph, a list item, a table row…) is
// marked with the lines it came from, and followed by an empty place for the notes on it. Runs on the
// tree after it was cleaned, so nothing in a file can fake a mark.

interface Node {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: Node[]
  position?: { start?: { line?: number }; end?: { line?: number } }
}

const BLOCKS = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "li", "pre", "tr", "dt", "dd"])
const LISTS = new Set(["ul", "ol"])

/** The elements the notes of a block go in; the page draws them (nothing without a note there). */
export const SLOT = "note-slot"
/** In a table a block's place is a row of its own. */
export const ROW_SLOT = "note-row"

const linesOf = (n: Node): [number, number] | null => {
  const [a, b] = [n.position?.start?.line, n.position?.end?.line]
  return a && b ? [a, b] : null
}

/** A rehype plugin; the blocks' lines, in page order, go into `found` (emptied first). */
export function rehypeNoteBlocks(found: [number, number][]) {
  return () => (tree: Node) => {
    found.length = 0
    const slot = (tagName: string, lines: [number, number], extra = {}): Node => ({ type: "element", tagName, properties: { dataEnd: lines[1], dataStart: lines[0], ...extra }, children: [] })
    const walk = (node: Node) => {
      if (!node.children) return
      const out: Node[] = []
      for (const child of node.children) {
        out.push(child)
        const lines = child.type === "element" && BLOCKS.has(child.tagName!) ? linesOf(child) : null
        if (!lines) {
          walk(child)
          continue
        }
        if (child.tagName === "li") {
          // A list item's own text: not the lists inside it, which have items of their own.
          const nested = child.children?.findIndex((c) => LISTS.has(c.tagName ?? "")) ?? -1
          const inner = nested >= 0 ? linesOf(child.children![nested]) : null
          if (inner && inner[0] > lines[0]) lines[1] = inner[0] - 1
          mark(child, lines)
          walk(child)
          // An item made of paragraphs has their places; one of plain text gets its own before the lists in it.
          if (!child.children?.some((c) => c.tagName === "p")) {
            const at = child.children?.findIndex((c) => LISTS.has(c.tagName ?? "")) ?? -1
            child.children!.splice(at < 0 ? child.children!.length : at, 0, slot(SLOT, lines))
          }
          continue
        }
        mark(child, lines)
        out.push(child.tagName === "tr" ? slot(ROW_SLOT, lines, { dataCells: child.children?.filter((c) => c.type === "element").length ?? 1 }) : slot(SLOT, lines))
      }
      node.children = out
    }
    const mark = (n: Node, lines: [number, number]) => {
      n.properties = { ...n.properties, dataLines: lines.join("-") }
      if (n.tagName !== "li" || !n.children?.some((c) => c.tagName === "p")) found.push([lines[0], lines[1]])
    }
    walk(tree)
  }
}

/**
 * A YAML header (`---` … `---`, as skills and subagents have) as a code block, which is how it reads:
 * plain Markdown makes a rule and a heading of it. Every line stays on its number.
 */
export function fenceHeader(text: string): string {
  const m = /^---[ \t]*\r?\n([\s\S]*?\r?\n)---[ \t]*(?=\r?\n|$)/.exec(text)
  if (!m || m[1].includes("```")) return text
  return "```yaml\n" + m[1] + "```" + text.slice(m[0].length)
}
