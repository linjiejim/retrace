// Files that tell coding agents how to work in a repository, by their paths: what the Files section
// marks in the tree and lists on its own, so a person reviewing the agents can review their rules too.

export type AgentGroup = "rules" | "guides" | "skills" | "agents" | "config"

/** In the order they are listed. */
export const AGENT_GROUPS: AgentGroup[] = ["rules", "guides", "skills", "agents", "config"]

/** `NAME.md`, also with a variant or a language: `AGENTS.override.md`, `CLAUDE.zh_CN.md`. */
const named = (names: string) => new RegExp(`^(?:${names})(?:\\.[\\w-]+)*\\.md$`)

const RULES = named("agents|claude|gemini")
const RULE_FILES = new Set([".cursorrules", ".windsurfrules", ".clinerules", "copilot-instructions.md"])
const RULE_FOLDERS = /(?:^|\/)(?:\.cursor\/rules|\.claude\/rules|\.github\/instructions)\//
const GUIDES = named("design|review|contributing|architecture|conventions|style-?guide|testing|security|deploy")
const SKILL = named("skill")
/** A skill's own references and scripts come with it: only its SKILL.md is listed. */
const IN_SKILLS = /(?:^|\/)skills\//
const AGENT_FOLDERS = /(?:^|\/)(?:\.claude\/(?:agents|commands)|\.codex\/(?:agents|prompts)|\.github\/(?:agents|prompts))\//
const CONFIG = /(?:^|\/)(?:\.claude\/[\w.-]+\.json|\.claude\/hooks\/.+|\.claude-plugin\/[\w.-]+\.json|\.codex\/config\.toml|\.mcp\.json)$/
/** Someone else's rules, vendored in. */
const FOREIGN = /(?:^|\/)(?:node_modules|vendor|third_party)\//

/** Which kind of agent file a path is; null for everything else. */
export function agentFile(path: string): AgentGroup | null {
  const p = path.toLowerCase()
  const name = p.slice(p.lastIndexOf("/") + 1)
  if (FOREIGN.test(p)) return null
  if (SKILL.test(name)) return "skills"
  if (AGENT_FOLDERS.test(p)) return "agents"
  if (CONFIG.test(p)) return "config"
  if (RULES.test(name) || RULE_FILES.has(name) || RULE_FOLDERS.test(p)) return "rules"
  if (GUIDES.test(name) && !IN_SKILLS.test(p)) return "guides"
  return null
}

/** How an agent file is listed: its name and the folder after it. A skill goes by its folder's name. */
export function agentLabel(path: string): { name: string; dir: string } {
  const parts = path.split("/")
  const name = parts.pop() ?? path
  if (!SKILL.test(name.toLowerCase()) || !parts.length) return { name, dir: parts.join("/") }
  const skill = parts.pop()!
  // A translation of it says which one it is.
  const variant = /^skill\.(.+)\.md$/i.exec(name)?.[1]
  return { name: variant ? `${skill} (${variant})` : skill, dir: parts.join("/") }
}

const depth = (path: string) => path.split("/").length

/** The agent files among `paths` by group, the ones nearest the root first; groups without any left out. */
export function agentGroups(paths: string[]): { group: AgentGroup; paths: string[] }[] {
  const by = new Map<AgentGroup, string[]>()
  for (const path of paths) {
    const group = agentFile(path)
    if (group) by.set(group, [...(by.get(group) ?? []), path])
  }
  return AGENT_GROUPS.flatMap((group) => {
    const list = by.get(group)
    if (!list) return []
    list.sort((a, b) => (group === "skills" ? 0 : depth(a) - depth(b)) || a.localeCompare(b))
    return [{ group, paths: list }]
  })
}

/** The repository's root has neither an AGENTS.md nor a CLAUDE.md. */
export const lacksRootRules = (paths: string[]) => !paths.some((p) => /^(agents|claude)\.md$/i.test(p))
