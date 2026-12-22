/**
 * Retrace's own tokens (docs/DESIGN.md), checked in every scope the kit's contrast guard builds:
 * light, dark, and each with "more contrast". The kit's rules stay in contrast.test.ts.
 */
import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { checkContrast, parseBlocks, themeScopes, type Rule } from "./contrast-lib"
import { loadConfig, root, themePaths } from "./guard-lib"

const blocks = themePaths(loadConfig())
  .filter((f) => fs.existsSync(path.join(root, f)))
  .flatMap((f) => parseBlocks(fs.readFileSync(path.join(root, f), "utf8")))

const lanes = Array.from({ length: 7 }, (_, i) => `--lane-${i}`)
const rules: Rule[] = [
  // lanes, nodes and branch labels are graphics on the graph's rows: plain, selected and hovered
  ...lanes.map((lane): Rule => [lane, ["--background", "--sunken", "--selected", "--accent"], 3]),
  // Home draws the keyboard focus ring inside each activity cell.
  ["--foreground", ["--muted", "--activity-1", "--activity-2"], 3],
  ["--primary-foreground", ["--activity-3", "--primary"], 3],
  // code stays body text on the diff's added and removed lines
  ["--foreground", ["--diff-addition", "--diff-addition-strong", "--diff-deletion", "--diff-deletion-strong"], 7],
]

describe("retrace tokens contrast", () => {
  for (const scope of themeScopes(blocks)) {
    it(`${scope.name}: lanes, activity cells and diff surfaces`, () => {
      const fails = checkContrast(scope.decls, rules)
        .filter((c) => !c.ok)
        .map((c) => `${c.fg} on ${c.bg}: ${c.ratio.toFixed(2)} < ${c.min}  (${c.detail})`)
      expect(fails, fails.join("\n")).toEqual([])
    })
  }
})
