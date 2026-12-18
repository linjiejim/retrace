// The Commits section as a list: the trunk's own commits (first parents, so a merged pull request is
// one row), by day, each with what it is, who wrote it, its checks and its size. Picking one shows the
// same changes and detail as picking it in the graph.

import { useEffect, useMemo, useRef, useState } from "react"
import { Bot, GitBranch, GitCommitHorizontal, GitMerge, Tag } from "lucide-react"
import { pickRow } from "@/lib/commands"
import { agentOf, byDay, ciBySha, commitFacets, parseSubject } from "@/lib/commits"
import { dateTime, shortHash } from "@/lib/display"
import { keyNav } from "@/lib/keys"
import { lang, t, tp } from "@/lib/i18n"
import { ui, useStore } from "@/lib/store"
import type { CheckState, Overview, RefLabel, TrunkCommit } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { FacetFilter, facetCount, type Facet, type FacetValue } from "@/components/ui/facet-filter"
import { Skeleton } from "@/components/ui/skeleton"
import { StateView } from "@/components/ui/state"
import { useTrunkLog, useTrunkRuns } from "@/hooks/queries"
import { STATE_ICON, stateLabel } from "./PullRequests"
import { rowClass } from "./GitHubViews"

/** Conventional Commits types in words; anything else shows as written. */
const TYPES: Record<string, string> = {
  get feat() {
    return t("Feature")
  },
  get fix() {
    return t("Fix")
  },
  get docs() {
    return t("Docs")
  },
  get chore() {
    return t("Chore")
  },
  get refactor() {
    return t("Refactor")
  },
  get perf() {
    return t("Performance")
  },
  get test() {
    return t("Tests")
  },
  get ci() {
    return "CI"
  },
  get build() {
    return t("Build")
  },
  get style() {
    return t("Style")
  },
  get revert() {
    return t("Revert")
  },
}
const typeLabel = (type: string) => (Object.hasOwn(TYPES, type) ? TYPES[type] : type)

/** "Today", "Yesterday", else the date with its weekday, in the app's language. */
function dayLabel(day: string, now = new Date()): string {
  const [y, m, d] = day.split("-").map(Number)
  const date = new Date(y, m - 1, d)
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diff = Math.round((today.getTime() - date.getTime()) / 86_400_000)
  if (diff === 0) return t("Today")
  if (diff === 1) return t("Yesterday")
  return new Intl.DateTimeFormat(lang() === "zh" ? "zh-CN" : "en", { month: "short", day: "numeric", weekday: "short", ...(y !== now.getFullYear() ? { year: "numeric" } : {}) }).format(date)
}

const clock = (unixSeconds: number) => new Date(unixSeconds * 1000).toLocaleTimeString(lang() === "zh" ? "zh-CN" : "en", { hour: "2-digit", minute: "2-digit", hour12: false })

export function CommitList({ projectId, overview }: { projectId: string; overview: Overview }) {
  const trunk = overview.trunk
  const log = useTrunkLog(projectId, trunk?.tip ?? null)
  const runs = useTrunkRuns(projectId, !!overview.webUrl).data
  const ci = useMemo(() => (runs?.state === "ok" ? ciBySha(runs.items) : new Map()), [runs])
  const query = useStore(ui, (s) => s.query).trim().toLowerCase()
  const selection = useStore(ui, (s) => s.selection)
  const picked = selection?.kind === "commit" ? selection.hash : null
  const [facets, setFacets] = useState<FacetValue>({})

  const all = useMemo(() => log.data?.pages.flatMap((p) => p.items) ?? [], [log.data])
  const options = useMemo(() => commitFacets(all), [all])
  const facetList: Facet[] = [
    { key: "type", label: t("Type"), kind: "multi", options: options.types.map((v) => ({ value: v, label: typeLabel(v) })) },
    { key: "scope", label: t("Scope"), kind: "multi", options: options.scopes.map((v) => ({ value: v, label: v })) },
    { key: "who", label: t("Author"), kind: "multi", options: options.who.map((v) => ({ value: v, label: v })) },
  ]
  const shown = useMemo(() => {
    const types = facets.type
    const scopes = facets.scope
    const who = facets.who
    return all.filter((c) => {
      const s = parseSubject(c.subject)
      if (types && !(s.type && types.includes(s.type))) return false
      if (scopes && !s.scope.some((x) => scopes.includes(x))) return false
      if (who && !who.includes(c.author) && !who.includes(agentOf(c.coauthors) ?? "")) return false
      if (query && !`${c.subject}\n${c.author}\n${c.hash}\n${c.coauthors.join("\n")}`.toLowerCase().includes(query)) return false
      return true
    })
  }, [all, facets, query])
  const days = useMemo(() => byDay(shown), [shown])

  // A day picked on Home's heatmap: scroll to it, reading earlier pages until it's there (or older ones are).
  const commitDay = useStore(ui, (s) => s.commitDay)
  useEffect(() => {
    if (!commitDay || !log.data) return
    const at = days.find((g) => g.day <= commitDay)
    const loadedPast = days.length > 0 && days[days.length - 1].day <= commitDay
    if (!loadedPast && log.hasNextPage) {
      if (!log.isFetchingNextPage) log.fetchNextPage()
      return
    }
    ui.set({ commitDay: null })
    if (at) scroller.current?.querySelector(`[data-day="${at.day}"]`)?.scrollIntoView({ block: "start" })
  }, [commitDay, days, log])

  // ↑ / ↓ step through the rows shown, the detail following (as in the graph).
  const scroller = useRef<HTMLDivElement>(null)
  const nav = useRef<typeof keyNav.graph>(undefined)
  useEffect(() => () => void (keyNav.graph === nav.current && (keyNav.graph = undefined)), [])
  keyNav.graph = nav.current = (dir) => {
    const i = shown.findIndex((c) => c.hash === picked)
    const next = shown[Math.max(0, Math.min(shown.length - 1, i < 0 ? 0 : i + dir))]
    if (!next) return
    ui.set({ selection: { kind: "commit", hash: next.hash }, diffOpen: true, focusArea: "graph" })
    scroller.current?.querySelector(`[data-row="c${next.hash}"]`)?.scrollIntoView({ block: "nearest" })
  }

  // The next page when the end comes into view.
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = end.current
    if (!el || !log.hasNextPage) return
    const io = new IntersectionObserver((e) => e[0]?.isIntersecting && !log.isFetchingNextPage && log.fetchNextPage(), { root: scroller.current, rootMargin: "400px" })
    io.observe(el)
    return () => io.disconnect()
  }, [log, days.length])

  const filtered = facetCount(facets) > 0 || !!query
  return (
    <>
      <div className="flex h-8 shrink-0 items-center gap-2 border-b pl-3 pr-2">
        <span className="inline-flex shrink-0 items-center gap-1 text-small font-medium">
          <GitBranch className="size-3.5 text-muted-foreground" />
          {trunk?.name ?? ""}
        </span>
        <FacetFilter facets={facetList} value={facets} onValueChange={setFacets} />
        <span className="flex-1" />
        {all.length > 0 && (
          <span className="shrink-0 text-caption text-faint-foreground">
            {filtered ? t("{shown} of {n} loaded", { shown: shown.length, n: all.length }) : tp("{n} commit", "{n} commits", all.length) + (log.hasNextPage ? "+" : "")}
          </span>
        )}
      </div>
      {log.isError ? (
        <StateView kind="error" description={log.error.message} onRetry={() => log.refetch()} />
      ) : !trunk ? (
        <StateView kind="empty" title={t("No commits yet")} />
      ) : !log.data ? (
        <div className="space-y-3 p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="space-y-1.5">
              <Skeleton className="h-3.5 w-2/3" />
              <Skeleton className="h-3 w-1/3" />
            </div>
          ))}
        </div>
      ) : shown.length === 0 ? (
        <StateView kind="empty" title={filtered ? t("No commits match") : t("No commits yet")} />
      ) : (
        <div ref={scroller} tabIndex={-1} onMouseDown={() => ui.set({ focusArea: "graph" })} className="min-h-0 flex-1 overflow-y-auto pb-2 outline-none">
          {days.map((g) => {
            const add = g.items.reduce((n, c) => n + c.add, 0)
            const del = g.items.reduce((n, c) => n + c.del, 0)
            return (
              <section key={g.day} data-day={g.day} aria-label={dayLabel(g.day)}>
                <h3 className="sticky top-0 z-(--z-sticky) flex h-7 items-center gap-2 border-b bg-sunken pl-4 pr-2 text-caption text-muted-foreground">
                  <span className="font-medium text-foreground">{dayLabel(g.day)}</span>
                  <span>{tp("{n} commit", "{n} commits", g.items.length)}</span>
                  <span className="tabular">
                    <span className="text-success">+{add}</span> <span className="text-destructive">−{del}</span>
                  </span>
                </h3>
                {g.items.map((c) => (
                  <CommitRow key={c.hash} commit={c} refs={overview.refs[c.hash]} trunk={trunk.name} ci={ci.get(c.hash) ?? null} current={c.hash === picked} />
                ))}
              </section>
            )
          })}
          <div ref={end} className="flex h-10 items-center justify-center">
            {log.hasNextPage &&
              (log.isFetchingNextPage ? (
                <Skeleton className="h-3 w-40" />
              ) : (
                <Button size="sm" variant="ghost" onClick={() => log.fetchNextPage()}>
                  {t("Earlier commits")}
                </Button>
              ))}
          </div>
        </div>
      )}
    </>
  )
}

function CommitRow({ commit: c, refs, trunk, ci, current }: { commit: TrunkCommit; refs: RefLabel[] | undefined; trunk: string; ci: CheckState | null; current: boolean }) {
  const s = parseSubject(c.subject)
  const agent = agentOf(c.coauthors)
  // The trunk's own names are on every row's line already; tags and other branches say something.
  const labels = (refs ?? []).filter((r) => r.kind === "tag" || (r.name !== trunk && !r.name.endsWith(`/${trunk}`)))
  const Icon = ci ? STATE_ICON[ci].icon : c.parents > 1 ? GitMerge : GitCommitHorizontal
  return (
    <button
      data-row={`c${c.hash}`}
      onClick={() => pickRow({ kind: "commit", hash: c.hash })}
      aria-current={current || undefined}
      className={rowClass(current)}
    >
      <span className="mt-0.5 flex shrink-0">
        <Icon aria-label={ci ? stateLabel(ci) : undefined} className={cn("size-4 shrink-0", ci ? STATE_ICON[ci].tone : "text-faint-foreground", ci === "pending" && "animate-pulse")} />
      </span>
      <span className="min-w-0 flex-1 overflow-hidden">
        <span className="flex items-baseline gap-3">
          <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
            {s.type && <Badge className="shrink-0 self-center">{typeLabel(s.type)}</Badge>}
            <span title={c.subject} className="min-w-0 truncate text-body font-medium leading-5">
              {s.title}
            </span>
            {labels.map((r) => (
              <span key={`${r.kind}:${r.name}`} className="inline-flex shrink-0 items-center gap-1 self-center rounded-xs px-1.5 text-caption text-muted-foreground ring-1 ring-border">
                {r.kind === "tag" ? <Tag className="size-3" /> : <GitBranch className="size-3" />}
                {r.name}
              </span>
            ))}
          </span>
          <span title={dateTime(c.time)} className="shrink-0 text-caption text-faint-foreground tabular">
            {clock(c.time)}
          </span>
        </span>
        <span className="mt-0.5 flex h-[18px] items-center gap-3 text-caption text-faint-foreground">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap">
            <span className="shrink-0 font-mono">{shortHash(c.hash)}</span>
            {s.pr && <span className="shrink-0 font-mono">#{s.pr}</span>}
            {s.scope.length > 0 && <span className="min-w-0 truncate">{s.scope.join(", ")}</span>}
            <span className="shrink-0">· {c.author}</span>
            {agent && (
              <span className="inline-flex shrink-0 items-center gap-0.5" aria-label={t("Co-written by {agent}", { agent })}>
                <Bot className="size-3" />
                {agent}
              </span>
            )}
          </span>
          <span className="flex shrink-0 items-center gap-2.5 tabular">
            <span>{tp("{n} file", "{n} files", c.files)}</span>
            <span>
              <span className="text-success">+{c.add}</span> <span className="text-destructive">−{c.del}</span>
            </span>
          </span>
        </span>
      </span>
    </button>
  )
}
