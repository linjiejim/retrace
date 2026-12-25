import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import rehypeRaw from "rehype-raw"
import rehypeSanitize from "rehype-sanitize"
import { describe, expect, it } from "vitest"
import { fenceHeader, rehypeNoteBlocks } from "./note-blocks"

function blocksOf(text: string): { found: [number, number][]; html: string } {
  const found: [number, number][] = []
  const html = renderToStaticMarkup(createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], rehypePlugins: [rehypeRaw, rehypeSanitize, rehypeNoteBlocks(found)], children: text }))
  return { found, html }
}

describe("the blocks notes can stand on", () => {
  it("are the paragraphs, headings, items, rows and code, with the lines each came from", () => {
    const text = ["# Rules", "", "First,", "wrapped.", "", "- one", "- two", "  - inside", "", "| a | b |", "| - | - |", "| 1 | 2 |", "", "```sh", "npm test", "```", "", "> quoted"].join("\n")
    expect(blocksOf(text).found).toEqual([[1, 1], [3, 4], [6, 6], [7, 7], [8, 8], [10, 10], [12, 12], [14, 16], [18, 18]])
  })

  it("use a loose list's paragraphs, not the item around them", () => {
    expect(blocksOf("1. one\n\n   more\n\n2. two").found).toEqual([[1, 1], [3, 3], [5, 5]])
  })

  it("leave a place after each: inside a list item before the lists in it, a row of its own in a table", () => {
    expect(blocksOf("- two\n  - inside").html).toContain('two\n<note-slot data-end="1" data-start="1"></note-slot><ul>')
    expect(blocksOf("| a | b |\n| - | - |\n| 1 | 2 |").html).toContain('<note-row data-end="3" data-start="3" data-cells="2"></note-row>')
  })

  it("can't be faked by the file's own HTML", () => {
    expect(blocksOf('<p data-lines="1-99">x</p>\n\n<note-slot data-end="1"></note-slot>').html).not.toContain("1-99")
  })
})

describe("a YAML header", () => {
  it("reads as a code block, every line on its number", () => {
    const text = "---\nname: ship\ndescription: go\n---\n\n# Ship"
    const fenced = fenceHeader(text)
    expect(fenced.split("\n")).toEqual(["```yaml", "name: ship", "description: go", "```", "", "# Ship"])
    expect(blocksOf(fenced).found).toEqual([[1, 4], [6, 6]])
  })

  it("is only what a file starts with", () => {
    for (const text of ["# A\n\n---\nb: c\n---", "---\nno end", "text", "----\na\n----"]) expect(fenceHeader(text)).toBe(text)
  })
})
