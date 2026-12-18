// The trunk's commits read for people: the parts of a Conventional Commits subject, the agent that
// co-wrote it, which day it belongs to; and the Home section's numbers (the heatmap's days, the last
// week against the one before, the streak). Pure, so the views stay thin and this is tested on its own.

import type { CheckState, TrunkCommit, WorkflowRun } from "./types"

export interface Subject {
  /** `feat`, `fix`… lower case; null when the subject isn't Conventional Commits. */
  type: string | null
  scope: string[]
  breaking: boolean
  /** The rest, without the type, the scope and a trailing `(#N)`. */
  title: string
  /** The pull request it came from: a squash's `(#N)`, a merge's `Merge pull request #N`. */
  pr: number | null
}

export function parseSubject(subject: string): Subject {
  const merge = /^Merge pull request #(\d+)\b/.exec(subject)
  const squash = /\s*\(#(\d+)\)\s*$/.exec(subject)
  const pr = merge ? Number(merge[1]) : squash ? Number(squash[1]) : null
  const rest = squash ? subject.slice(0, squash.index) : subject
  const m = /^([a-zA-Z]+)(?:\(([^)]*)\))?(!)?:\s+(.*)$/.exec(rest)
  if (!m) return { type: null, scope: [], breaking: false, title: rest, pr }
  return {
    type: m[1].toLowerCase(),
    scope: (m[2] ?? "")
      .split(/[,/]/)
      .map((s) => s.trim())
      .filter(Boolean),
    breaking: !!m[3],
    title: m[4],
    pr,
  }
}

const AGENTS: [RegExp, string][] = [
  [/claude/i, "Claude"],
  [/codex|openai|chatgpt/i, "Codex"],
  [/cursor/i, "Cursor"],
  [/copilot/i, "Copilot"],
  [/gemini/i, "Gemini"],
  [/devin/i, "Devin"],
]

/** The agent named in a commit's Co-authored-by trailers, if one is ("Claude Opus 5.5" → "Claude"). */
export function agentOf(coauthors: string[]): string | null {
  for (const name of coauthors) for (const [re, agent] of AGENTS) if (re.test(name)) return agent
  return null
}

/** A local calendar day, `YYYY-MM-DD`. */
export function dayKey(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** Commits grouped by local day, newest day first, each keeping the list's order. */
export function byDay<T extends { time: number }>(items: T[]): { day: string; items: T[] }[] {
  const groups: { day: string; items: T[] }[] = []
  for (const it of items) {
    const day = dayKey(it.time)
    const last = groups[groups.length - 1]
    if (last && last.day === day) last.items.push(it)
    else groups.push({ day, items: [it] })
  }
  return groups
}

/**
 * One state per commit from the trunk's runs: any failure, else anything still running, else
 * passed; a commit no run was for has none. Pull request runs don't count (they ran on the PR's head).
 */
export function ciBySha(runs: WorkflowRun[]): Map<string, CheckState> {
  const seen = new Map<string, Set<string>>()
  const out = new Map<string, CheckState>()
  for (const r of runs) {
    if (r.event.startsWith("pull_request")) continue
    // The newest run of each workflow per commit (the list is newest first): a re-run replaces the first.
    const workflows = seen.get(r.sha) ?? new Set()
    if (workflows.has(r.workflow)) continue
    workflows.add(r.workflow)
    seen.set(r.sha, workflows)
    const now = out.get(r.sha)
    const state: CheckState = r.status !== "completed" ? "pending" : r.state === "cancelled" ? "failure" : r.state
    if (state === "failure" || now === "failure") out.set(r.sha, "failure")
    else if (state === "pending" || now === "pending") out.set(r.sha, "pending")
    else if (state === "success" || now === "success") out.set(r.sha, "success")
    else if (!now) out.set(r.sha, state)
  }
  return out
}

const DAY = 86_400_000

/** Midnight of the local day `d` falls in. */
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate())

/**
 * The heatmap: `weeks` columns, Monday first, the last one this week. Each cell is that day's
 * commit count, or -1 for days still to come.
 */
export function heatmap(times: number[], now: Date, weeks = 53): { start: Date; cells: number[][] } {
  const today = midnight(now)
  const weekday = (today.getDay() + 6) % 7 // Monday 0
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - weekday - (weeks - 1) * 7)
  const counts = new Map<string, number>()
  for (const t of times) {
    const k = dayKey(t)
    counts.set(k, (counts.get(k) ?? 0) + 1)
  }
  const cells: number[][] = []
  for (let w = 0; w < weeks; w++) {
    const col: number[] = []
    for (let d = 0; d < 7; d++) {
      const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + w * 7 + d)
      col.push(day > today ? -1 : (counts.get(dayKey(day.getTime() / 1000)) ?? 0))
    }
    cells.push(col)
  }
  return { start, cells }
}

/** The heatmap's five shades: none, then four steps up to the busiest days (quartiles of the days with commits). */
export function shades(cells: number[][]): (n: number) => 0 | 1 | 2 | 3 | 4 {
  const busy = cells
    .flat()
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  const q = (p: number) => busy[Math.min(busy.length - 1, Math.floor(p * busy.length))] ?? 1
  const [a, b, c] = [q(0.25), q(0.5), q(0.75)]
  return (n) => (n <= 0 ? 0 : n <= a ? 1 : n <= b ? 2 : n <= c ? 3 : 4)
}

/** Days in a row with commits, back from today (or yesterday, when today has none yet). */
export function streak(times: number[], now: Date): number {
  const days = new Set(times.map(dayKey))
  const today = midnight(now)
  let d = days.has(dayKey(today.getTime() / 1000)) ? today : new Date(today.getTime() - DAY)
  let n = 0
  while (days.has(dayKey(d.getTime() / 1000))) {
    n++
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1)
  }
  return n
}

/** The weekday (Monday 0) with the most commits. */
export function busiestWeekday(times: number[]): number | null {
  if (!times.length) return null
  const n = [0, 0, 0, 0, 0, 0, 0]
  for (const t of times) n[(new Date(t * 1000).getDay() + 6) % 7]++
  return n.indexOf(Math.max(...n))
}

/** The last seven days against the seven before: how many, and (the last seven only) lines added and removed. */
export function lastWeek<T extends { time: number }>(items: T[], now: Date, size?: (it: T) => { add: number; del: number }) {
  const end = now.getTime() / 1000
  const week = 7 * 86_400
  const inNow = items.filter((i) => i.time > end - week && i.time <= end)
  const before = items.filter((i) => i.time > end - 2 * week && i.time <= end - week).length
  const lines = size ? inNow.reduce((s, i) => ({ add: s.add + size(i).add, del: s.del + size(i).del }), { add: 0, del: 0 }) : null
  return { now: inNow.length, before, lines }
}

/** Facet options of a page of commits: types, scopes and who (authors and agents), most used first. */
export function commitFacets(items: TrunkCommit[]): { types: string[]; scopes: string[]; who: string[] } {
  const count = (values: string[]) => {
    const n = new Map<string, number>()
    for (const v of values) n.set(v, (n.get(v) ?? 0) + 1)
    return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([v]) => v)
  }
  const parsed = items.map((c) => ({ c, s: parseSubject(c.subject) }))
  return {
    types: count(parsed.flatMap(({ s }) => (s.type ? [s.type] : []))),
    scopes: count(parsed.flatMap(({ s }) => s.scope)),
    who: count(parsed.flatMap(({ c }) => [c.author, ...(agentOf(c.coauthors) ? [agentOf(c.coauthors)!] : [])])),
  }
}
