import { describe, expect, it } from "vitest"
import { agentFile, agentGroups, agentLabel, lacksRootRules } from "./agent-files"

describe("agent files", () => {
  it("knows the rules agents read, anywhere in the repository, with a variant or a language", () => {
    for (const p of ["AGENTS.md", "mobile/AGENTS.md", "CLAUDE.md", "AGENTS.override.md", "CLAUDE.zh_CN.md", "GEMINI.md", ".cursorrules", ".cursor/rules/ui.mdc", ".github/copilot-instructions.md", ".claude/rules/api.md"])
      expect([p, agentFile(p)]).toEqual([p, "rules"])
  })

  it("knows the guides the rules send them to", () => {
    for (const p of ["docs/DESIGN.md", "REVIEW.md", "CONTRIBUTING.zh-CN.md", "docs/deploy.md", "STYLEGUIDE.md", ".github/SECURITY.md"]) expect([p, agentFile(p)]).toEqual([p, "guides"])
  })

  it("lists a skill by its SKILL.md, not by what comes with it", () => {
    expect(agentFile(".claude/skills/ship/SKILL.md")).toBe("skills")
    expect(agentFile("SKILL.md")).toBe("skills")
    expect(agentFile(".claude/skills/ship/references/security.md")).toBeNull()
    expect(agentFile(".claude/skills/ship/scripts/ship.mjs")).toBeNull()
  })

  it("knows subagents, commands and the agents' settings", () => {
    expect(agentFile(".claude/agents/reviewer.md")).toBe("agents")
    expect(agentFile(".claude/commands/land.md")).toBe("agents")
    expect(agentFile(".claude/settings.json")).toBe("config")
    expect(agentFile(".claude/hooks/guard.sh")).toBe("config")
    expect(agentFile("plugin/.mcp.json")).toBe("config")
  })

  it("leaves everything else, and other people's rules, alone", () => {
    for (const p of ["README.md", "docs/specs/20261224-design-notes.md", "src/agents.ts", "src/design.md.ts", "package.json", "node_modules/x/AGENTS.md", "vendor/lib/CONTRIBUTING.md"]) expect([p, agentFile(p)]).toEqual([p, null])
  })

  it("groups them in one order, nearest the root first", () => {
    expect(agentGroups(["a/b/AGENTS.md", "README.md", "docs/DESIGN.md", "skills/z/SKILL.md", "skills/a/SKILL.md", "AGENTS.md", "CLAUDE.md"])).toEqual([
      { group: "rules", paths: ["AGENTS.md", "CLAUDE.md", "a/b/AGENTS.md"] },
      { group: "guides", paths: ["docs/DESIGN.md"] },
      { group: "skills", paths: ["skills/a/SKILL.md", "skills/z/SKILL.md"] },
    ])
  })

  it("names a skill by its folder, anything else by its file", () => {
    expect(agentLabel(".claude/skills/ship/SKILL.md")).toEqual({ name: "ship", dir: ".claude/skills" })
    expect(agentLabel("skills/ship/SKILL.zh_CN.md")).toEqual({ name: "ship (zh_CN)", dir: "skills" })
    expect(agentLabel("SKILL.md")).toEqual({ name: "SKILL.md", dir: "" })
    expect(agentLabel("mobile/AGENTS.md")).toEqual({ name: "AGENTS.md", dir: "mobile" })
  })

  it("says when the root has no rules of its own", () => {
    expect(lacksRootRules(["mobile/AGENTS.md", "README.md"])).toBe(true)
    expect(lacksRootRules(["claude.md"])).toBe(false)
  })
})
