import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { expect, it, vi } from "vitest"
import Markdown from "./Markdown"

vi.mock("@/lib/commands", () => ({}))
vi.mock("@/hooks/queries", () => ({}))

it("formats emphasis and strikethrough next to CJK punctuation without admitting unsafe HTML", () => {
  const html = renderToStaticMarkup(
    createElement(Markdown, {
      text: "**说明：**正文，~~旧版。~~新版 <script>alert(1)</script>",
      projectId: "demo",
      path: "README.md",
      target: { kind: "commit", hash: "abc" },
    }),
  )
  expect(html).toContain("<strong>说明：</strong>正文，<del>旧版。</del>新版")
  expect(html).not.toContain("alert(1)")
})
