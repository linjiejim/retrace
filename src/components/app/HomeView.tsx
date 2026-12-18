// The Home section: a project at a glance, where it opens. First what wants doing (a red trunk, a pull
// request that can merge or can't, unreleased or unpushed commits, uncommitted work, merged branches
// to clean up), then the last seven days, the year's commits by day, and GitHub's lists. Each line
// goes where its detail is.

import { useMemo, useState, type ReactNode } from "react"
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, CircleCheck, CircleDot, CircleX, GitBranch, GitMerge, GitPullRequest, HardDrive, Package, TriangleAlert } from "lucide-react"
import { showIssue, showPr, showRun, showSection } from "@/lib/commands"
import { failingOnTrunk } from "@/lib/board"
import { busiestWeekday, heatmap, lastWeek, shades, streak } from "@/lib/commits"
import { ago, dateTime, duration, shortHash } from "@/lib/display"
import { lang, t, tp } from "@/lib/i18n"
import { prefs, ui } from "@/lib/store"
import type { Activity, Issue, Overview, PullRequest, WorkflowRun } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { isArchived, isRemovableBranch, treeKey, useActivity, useBranchStatuses, useIssues, usePrList, usePullRequests, useTrunkRuns } from "@/hooks/queries"
import { useProjectView } from "@/hooks/use-project-view"
import { ChecksIcon, Stat } from "./PullRequests"

const WEEK = 7 * 86_400

/**
 * A project that releases by tags tagged in the last month; an older tag (a one-off `v0.1.0`) says
 * nothing about what's released, so commits after it aren't called unreleased.
 */
const releasing = (a: Activity | undefined) => !!a?.release?.time && a.release.time > Date.now() / 1000 - 30 * 86_400

export function HomeView({ projectId, overview: ov }: { projectId: string; overview: Overview }) {
  const github = !!ov.webUrl
  const activity = useActivity(projectId).data
  const pulls = usePullRequests(projectId, github).data
  const merged = usePrList(projectId, "merged", github).data
  const issues = useIssues(projectId, "open", github).data
  const closed = useIssues(projectId, "closed", github).data
  const runs = useTrunkRuns(projectId, github).data
  const now = new Date()
  const open = pulls?.state === "ok" ? pulls.items : []

  return (
    <div className="@container/home min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1200px] space-y-4 px-5 py-4">
        <Summary ov={ov} activity={activity} runs={runs?.state === "ok" ? runs.items : null} />
        <div className="grid items-start gap-4 @[860px]/home:grid-cols-12">
          <Card title={t("Wants doing")} className="@[860px]/home:col-span-7">
            <Attention projectId={projectId} ov={ov} activity={activity} pulls={open} runs={runs?.state === "ok" ? runs.items : null} />
          </Card>
          <div className="space-y-4 @[860px]/home:col-span-5">
            <Card title={t("Last 7 days")} aside={t("Against the 7 before")}>
              <Week trunk={ov.trunk?.name ?? ""} activity={activity} merged={merged?.state === "ok" ? merged.items : null} closed={closed?.state === "ok" ? closed.items : null} now={now} />
            </Card>
            {github && (
              <Card title={t("{trunk}'s checks", { trunk: ov.trunk?.name ?? "" })} more={{ label: "Actions", go: () => showSection("actions") }}>
                <Checks runs={runs?.state === "ok" ? runs.items : null} trunk={ov.trunk?.name ?? null} />
              </Card>
            )}
          </div>
        </div>
        <Card title={t("Commits by day")} aside={t("{trunk} · the last year", { trunk: ov.trunk?.name ?? "" })}>
          <Heatmap times={activity?.times ?? null} now={now} />
        </Card>
        {github && (
          <>
            <div className="grid gap-4 @[860px]/home:grid-cols-2">
              <Card title={t("Open pull requests")} more={{ label: tp("All {n}", "All {n}", open.length), go: () => showSection("prs") }}>
                <OpenPrs pulls={pulls?.state === "ok" ? open : null} />
              </Card>
              <Card title={t("Merged lately")} more={{ label: t("Commits"), go: () => showSection("commits") }}>
                <Merged items={merged?.state === "ok" ? merged.items : null} />
              </Card>
            </div>
            <Card title="Issues" more={{ label: issues?.state === "ok" ? tp("All {n}", "All {n}", issues.total) : t("All"), go: () => showSection("issues") }}>
              <Issues open={issues?.state === "ok" ? issues : null} closed={closed?.state === "ok" ? closed.items : null} now={now} />
            </Card>
          </>
        )}
      </div>
    </div>
  )
}

// ---------- frame ----------

function Card({ title, aside, more, className, children }: { title: string; aside?: string; more?: { label: string; go: () => void }; className?: string; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-lg border bg-background", className)}>
      <header className="flex h-10 items-center gap-2 border-b px-4">
        <h2 className="text-small font-semibold">{title}</h2>
        <span className="flex-1" />
        {aside && <span className="truncate text-caption text-faint-foreground">{aside}</span>}
        {more && (
          <button onClick={more.go} className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground hover:text-foreground">
            {more.label} <ArrowRight className="size-3" />
          </button>
        )}
      </header>
      <div className="p-4">{children}</div>
    </section>
  )
}

function Lines({ n = 3 }: { n?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="space-y-1.5">
          <Skeleton className="h-3.5 w-2/3" />
          <Skeleton className="h-3 w-1/3" />
        </div>
      ))}
    </div>
  )
}

/** A line in a card's list: an icon, what it is, a quieter line under it, and the right side. */
function Item({ icon, text, sub, end, onClick }: { icon: ReactNode; text: ReactNode; sub?: ReactNode; end?: ReactNode; onClick?: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent [&>svg]:size-4 [&>svg]:shrink-0">
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">{text}</span>
          {sub && <span className="block truncate text-caption text-faint-foreground">{sub}</span>}
        </span>
        {end && <span className="flex shrink-0 flex-col items-end gap-0.5 text-caption">{end}</span>}
      </button>
    </li>
  )
}

// ---------- the line at the top ----------

function Summary({ ov, activity, runs }: { ov: Overview; activity: Activity | undefined; runs: WorkflowRun[] | null }) {
  const trunk = ov.trunk
  if (!trunk) return null
  const sync = activity?.sync
  const red = runs ? failingOnTrunk(runs, trunk.name) : []
  const parts: ReactNode[] = []
  if (sync)
    parts.push(
      <span key="sync" className="inline-flex items-center gap-1">
        <GitBranch className="size-3.5" />
        {sync.ahead === 0 && sync.behind === 0
          ? t("{trunk} matches {remote}", { trunk: trunk.name, remote: trunk.remoteRef ?? "origin" })
          : [sync.ahead > 0 && tp("{n} commit not pushed", "{n} commits not pushed", sync.ahead), sync.behind > 0 && tp("{n} commit to pull", "{n} commits to pull", sync.behind)].filter(Boolean).join(t(", "))}
      </span>,
    )
  if (activity?.release)
    parts.push(
      <span key="release" className="inline-flex items-center gap-1" title={activity.release.time ? dateTime(activity.release.time) : undefined}>
        <Package className="size-3.5" />
        {!releasing(activity)
          ? t("Latest tag {tag} ({when})", { tag: activity.release.tag, when: activity.release.time ? ago(activity.release.time) : "" })
          : activity.release.since > 0
            ? t("Latest release {tag} ({when}), {n} commits since", { tag: activity.release.tag, when: activity.release.time ? ago(activity.release.time) : "", n: activity.release.since })
            : t("Latest release {tag} ({when}), nothing since", { tag: activity.release.tag, when: activity.release.time ? ago(activity.release.time) : "" })}
      </span>,
    )
  if (runs)
    parts.push(
      red.length ? (
        <span key="ci" className="inline-flex items-center gap-1">
          <CircleX className="size-3.5 text-destructive" />
          {tp("{n} workflow failing on {trunk}", "{n} workflows failing on {trunk}", red.length, { trunk: trunk.name })}
        </span>
      ) : (
        <span key="ci" className="inline-flex items-center gap-1">
          <CircleCheck className="size-3.5 text-success" />
          {t("{trunk}'s checks pass", { trunk: trunk.name })}
        </span>
      ),
    )
  return (
    <div>
      <h1 className="text-heading font-semibold">{ov.project.name}</h1>
      {parts.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
          {parts.flatMap((p, i) => (i ? [<span key={`dot${i}`} className="text-faint-foreground">·</span>, p] : [p]))}
        </p>
      )}
    </div>
  )
}

// ---------- what wants doing ----------

function Attention({ projectId, ov, activity, pulls, runs }: { projectId: string; ov: Overview; activity: Activity | undefined; pulls: PullRequest[]; runs: WorkflowRun[] | null }) {
  const view = useProjectView()
  const branches = useBranchStatuses(projectId).data
  const trunk = ov.trunk
  const items: ReactNode[] = []

  for (const r of runs && trunk ? failingOnTrunk(runs, trunk.name) : [])
    items.push(
      <Item
        key={`run${r.id}`}
        icon={<CircleX className="text-destructive" aria-label={t("Failed")} />}
        text={t("{workflow} failed on {trunk}", { workflow: r.workflow, trunk: trunk!.name })}
        sub={`${shortHash(r.sha)}${r.createdAt ? ` · ${ago(r.createdAt)}` : ""}`}
        onClick={() => showRun(r.id)}
      />,
    )

  for (const p of pulls) {
    if (p.isDraft) continue
    const failing = p.checks.some((c) => c.state === "failure" || c.state === "cancelled")
    const say =
      p.mergeState === "dirty" || p.mergeable === "conflicting"
        ? { icon: <TriangleAlert className="text-warning" aria-label={t("Wants a look")} />, text: t("PR #{n} has conflicts", { n: p.number }) }
        : p.mergeState === "behind"
          ? { icon: <TriangleAlert className="text-warning" aria-label={t("Wants a look")} />, text: t("PR #{n} is behind {base}: update the branch first", { n: p.number, base: p.baseRefName }) }
          : p.mergeState === "blocked"
            ? { icon: <TriangleAlert className="text-warning" aria-label={t("Wants a look")} />, text: t("PR #{n} is blocked by the branch rules", { n: p.number }) + (p.reviewDecision === "reviewRequired" ? t(": waiting for a review") : failing ? t(": a required check failed") : "") }
            : p.mergeState === "clean" && !failing
              ? { icon: <CircleCheck className="text-success" aria-label={t("Can merge")} />, text: p.autoMerge ? t("PR #{n} will merge by itself", { n: p.number }) : t("PR #{n} can merge", { n: p.number }) }
              : p.mergeState === "unstable"
                ? { icon: <TriangleAlert className="text-warning" aria-label={t("Wants a look")} />, text: t("PR #{n} can merge, but a check failed", { n: p.number }) }
                : null
    if (say) items.push(<Item key={`pr${p.number}`} icon={say.icon} text={say.text} sub={p.title} onClick={() => showPr(p.number)} />)
  }

  const sync = activity?.sync
  if (trunk && sync && sync.behind > 0)
    items.push(
      <Item
        key="behind"
        icon={<ArrowDownToLine className="text-muted-foreground" aria-hidden />}
        text={tp("{n} commit on {remote} isn't pulled into {trunk}", "{n} commits on {remote} aren't pulled into {trunk}", sync.behind, { trunk: trunk.name, remote: trunk.remoteRef ?? "origin" })}
        sub={t("Pull to bring your local {trunk} up to date", { trunk: trunk.name })}
        onClick={() => showSection("commits")}
      />,
    )
  if (trunk && sync && sync.ahead > 0)
    items.push(
      <Item
        key="ahead"
        icon={<ArrowUpFromLine className="text-muted-foreground" aria-hidden />}
        text={tp("{n} commit on {trunk} isn't pushed", "{n} commits on {trunk} aren't pushed", sync.ahead, { trunk: trunk.name })}
        onClick={() => showSection("commits")}
      />,
    )
  const rel = activity?.release
  if (trunk && rel && rel.since > 0 && releasing(activity))
    items.push(
      <Item
        key="release"
        icon={<Package className="text-muted-foreground" aria-hidden />}
        text={tp("{n} commit on {trunk} since {tag}, not released", "{n} commits on {trunk} since {tag}, not released", rel.since, { trunk: trunk.name, tag: rel.tag })}
        sub={rel.time ? t("{tag} was {when}", { tag: rel.tag, when: ago(rel.time) }) : undefined}
        onClick={() => {
          prefs.set({ commitsView: "list" })
          showSection("commits")
        }}
      />,
    )

  const mainTab = view.tabs.find((x) => x.tree?.isMain)
  const dirty = view.tabs.filter((x) => x.kind === "tree" && (x.status?.files ?? 0) > 0)
  const mainFiles = mainTab?.status?.files ?? 0
  if (dirty.length > 0) {
    const others = dirty.filter((x) => x !== mainTab).length
    const first = mainFiles > 0 ? mainTab! : dirty[0]
    items.push(
      <Item
        key="dirty"
        icon={<HardDrive className="text-muted-foreground" aria-hidden />}
        text={mainFiles > 0 ? tp("{n} uncommitted file in the main tree", "{n} uncommitted files in the main tree", mainFiles) : tp("{n} worktree has uncommitted changes", "{n} worktrees have uncommitted changes", others)}
        sub={mainFiles > 0 && others > 0 ? tp("and {n} other worktree", "and {n} other worktrees", others) : undefined}
        onClick={() => {
          // The graph has the uncommitted row: open it there, on that tree.
          prefs.set({ commitsView: "graph" })
          if (first.tree) ui.set((s) => ({ tabs: { ...s.tabs, [projectId]: treeKey(first.tree!.path) } }))
          showSection("commits")
          ui.set({ selection: { kind: "worktree" }, diffOpen: true })
        }}
      />,
    )
  }

  const archived = view.tabs.filter((x) => isArchived(x, view.trunk)).length
  const local = new Set(ov.branches.filter((b) => !b.remote).map((b) => b.name))
  const removable = (branches ?? []).filter((b) => isRemovableBranch(b) && local.has(b.name)).length
  if (trunk && archived + removable > 0)
    items.push(
      <Item
        key="clean"
        icon={<GitMerge className="text-muted-foreground" aria-hidden />}
        text={tp("{n} worktree or branch already in {trunk} can go", "{n} worktrees and branches already in {trunk} can go", archived + removable, { trunk: trunk.name })}
        sub={t("Under Merged in Commits' graph")}
        onClick={() => {
          prefs.set({ commitsView: "graph" })
          showSection("commits")
        }}
      />,
    )

  if (items.length === 0)
    return (
      <p className="flex items-center gap-2 text-small text-muted-foreground">
        <CircleCheck className="size-4 text-success" />
        {t("Nothing wants doing right now.")}
      </p>
    )
  return <ul className="-my-1.5 divide-y">{items}</ul>
}

// ---------- the last seven days ----------

function Week({ trunk, activity, merged, closed, now }: { trunk: string; activity: Activity | undefined; merged: PullRequest[] | null; closed: Issue[] | null; now: Date }) {
  if (!activity) return <Lines n={2} />
  const commits = lastWeek(activity.times.map((time) => ({ time })), now)
  const lines = lastWeek(activity.recent, now, (r) => r)
  const prs = merged ? lastWeek(merged.flatMap((p) => (p.mergedAt ? [{ time: p.mergedAt }] : [])), now) : null
  const done = closed ? lastWeek(closed.flatMap((i) => (i.closedAt ? [{ time: i.closedAt }] : [])), now) : null
  const delta = (w: { now: number; before: number }) => t("{n} the 7 before ({d})", { n: w.before, d: `${w.now >= w.before ? "+" : ""}${w.now - w.before}` })
  const k = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
  return (
    <div className="grid grid-cols-2 gap-2">
      <Tile label={t("Commits on {trunk}", { trunk })} value={commits.now} note={delta(commits)} />
      {prs && <Tile label={t("Pull requests merged")} value={prs.now} note={delta(prs)} />}
      {done && <Tile label={t("Issues closed")} value={done.now} note={delta(done)} />}
      <Tile
        label={t("Lines changed")}
        value={
          <span>
            +{k(lines.lines!.add)} <span className="text-muted-foreground">−{k(lines.lines!.del)}</span>
          </span>
        }
        note={t("Lock files left out")}
      />
    </div>
  )
}

function Tile({ label, value, note }: { label: string; value: ReactNode; note: string }) {
  return (
    <div className="rounded-md bg-sunken px-3 py-2.5">
      <div className="text-caption text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-title font-semibold tabular">{value}</div>
      <div className="truncate text-caption text-faint-foreground tabular">{note}</div>
    </div>
  )
}

// ---------- the year ----------

/** One hue (the accent), stronger with more commits; a day without any is a neutral cell. */
const SHADE = ["", "color-mix(in oklab, var(--primary) 30%, var(--background))", "color-mix(in oklab, var(--primary) 55%, var(--background))", "color-mix(in oklab, var(--primary) 80%, var(--background))", "var(--primary)"]

function Heatmap({ times, now }: { times: number[] | null; now: Date }) {
  const [hover, setHover] = useState<{ day: Date; n: number } | null>(null)
  const map = useMemo(() => (times ? heatmap(times, now) : null), [times]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!times || !map) return <Skeleton className="h-[110px] w-full" />
  const shade = shades(map.cells)
  const dayOf = (w: number, d: number) => new Date(map.start.getFullYear(), map.start.getMonth(), map.start.getDate() + w * 7 + d)
  const fmt = new Intl.DateTimeFormat(lang() === "zh" ? "zh-CN" : "en", { month: "short", day: "numeric", weekday: "short" })
  const month = new Intl.DateTimeFormat(lang() === "zh" ? "zh-CN" : "en", { month: "short" })
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((d) => new Intl.DateTimeFormat(lang() === "zh" ? "zh-CN" : "en", { weekday: "narrow" }).format(new Date(2024, 0, 1 + d)))
  const recent = times.filter((x) => x > now.getTime() / 1000 - 30 * 86_400).length
  const year = map.cells.flat().reduce((a, n) => a + Math.max(0, n), 0)
  const busiest = busiestWeekday(times)
  const pick = (day: Date) => {
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
    prefs.set({ commitsView: "list" })
    ui.set({ commitDay: key, query: "" })
    showSection("commits")
  }
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-4">
      <div className="min-w-0 overflow-x-auto">
        <div className="ml-6 flex gap-[3px] text-caption leading-4 text-faint-foreground">
          {map.cells.map((_, w) => {
            const first = dayOf(w, 0)
            return (
              <span key={w} className="w-2.5 shrink-0 overflow-visible whitespace-nowrap">
                {first.getDate() <= 7 ? month.format(first) : ""}
              </span>
            )
          })}
        </div>
        <div className="mt-1 flex gap-[3px]" onMouseLeave={() => setHover(null)}>
          <div className="mr-1 flex w-5 shrink-0 flex-col gap-[3px] text-caption leading-[10px] text-faint-foreground">
            {weekdays.map((d, i) => (
              <span key={i} className="h-2.5">
                {i % 2 === 0 ? d : ""}
              </span>
            ))}
          </div>
          {map.cells.map((col, w) => (
            <div key={w} className="flex shrink-0 flex-col gap-[3px]">
              {col.map((n, d) => {
                const day = dayOf(w, d)
                const isToday = day.toDateString() === now.toDateString()
                return n < 0 ? (
                  <span key={d} className="size-2.5" />
                ) : (
                  <button
                    key={d}
                    onMouseEnter={() => setHover({ day, n })}
                    onFocus={() => setHover({ day, n })}
                    onClick={() => pick(day)}
                    aria-label={`${fmt.format(day)}: ${tp("{n} commit", "{n} commits", n)}`}
                    className={cn("size-2.5 rounded-[2px] outline-offset-1", n === 0 && "bg-muted", isToday && "ring-1 ring-foreground")}
                    style={n > 0 ? { background: SHADE[shade(n)] } : undefined}
                  />
                )
              })}
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center gap-2 text-caption text-faint-foreground">
          <span className="min-w-[200px] text-muted-foreground">{hover ? `${fmt.format(hover.day)}: ${tp("{n} commit", "{n} commits", hover.n)}` : t("Point at a day; click it for that day's commits")}</span>
          <span className="flex-1" />
          {t("Fewer commits")}
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={cn("size-2.5 rounded-[2px]", l === 0 && "bg-muted")} style={l ? { background: SHADE[l] } : undefined} />
          ))}
          {t("More commits")}
        </div>
      </div>
      <dl className="grid min-w-[160px] flex-1 content-start gap-y-3 border-l pl-6">
        {[
          [t("Last 30 days"), tp("{n} commit", "{n} commits", recent)],
          [t("The year"), tp("{n} commit", "{n} commits", year)],
          [t("Days in a row"), tp("{n} day", "{n} days", streak(times, now))],
          [t("Busiest day"), busiest === null ? "—" : new Intl.DateTimeFormat(lang() === "zh" ? "zh-CN" : "en", { weekday: "long" }).format(new Date(2024, 0, 1 + busiest))],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-caption text-faint-foreground">{k}</dt>
            <dd className="text-body font-medium tabular">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

// ---------- GitHub ----------

const MERGE: Record<string, () => { text: string; tone: string }> = {
  clean: () => ({ text: t("Can merge"), tone: "text-success" }),
  behind: () => ({ text: t("Behind"), tone: "text-warning" }),
  blocked: () => ({ text: t("Blocked"), tone: "text-warning" }),
  dirty: () => ({ text: t("Has conflicts"), tone: "text-warning" }),
  unstable: () => ({ text: t("A check failed"), tone: "text-warning" }),
  draft: () => ({ text: t("Draft"), tone: "text-faint-foreground" }),
}

function OpenPrs({ pulls }: { pulls: PullRequest[] | null }) {
  if (!pulls) return <Lines />
  if (pulls.length === 0) return <p className="text-small text-muted-foreground">{t("No open pull requests.")}</p>
  return (
    <ul className="-my-1.5 divide-y">
      {pulls.slice(0, 6).map((p) => {
        const m = MERGE[p.isDraft ? "draft" : (p.mergeState ?? "")]?.()
        return (
          <Item
            key={p.number}
            icon={<GitPullRequest className={p.isDraft ? "text-faint-foreground" : "text-success"} aria-hidden />}
            text={p.title}
            sub={<span className="font-mono">#{p.number} {p.headRefName}</span>}
            onClick={() => showPr(p.number)}
            end={
              <>
                <span className="inline-flex items-center gap-1">
                  <ChecksIcon checks={p.checks} />
                  {m && <span className={m.tone}>{m.text}</span>}
                </span>
                {p.updatedAt && <span className="text-faint-foreground">{ago(p.updatedAt)}</span>}
              </>
            }
          />
        )
      })}
    </ul>
  )
}

function Merged({ items }: { items: PullRequest[] | null }) {
  if (!items) return <Lines />
  if (items.length === 0) return <p className="text-small text-muted-foreground">{t("Nothing merged yet.")}</p>
  return (
    <ul className="-my-1.5 divide-y">
      {items.slice(0, 6).map((p) => (
        <Item
          key={p.number}
          icon={<GitMerge className="text-primary" aria-hidden />}
          text={p.title}
          sub={
            <>
              <span className="font-mono">#{p.number}</span>
              {p.mergedAt ? ` · ${ago(p.mergedAt)}` : ""}
            </>
          }
          onClick={() => showPr(p.number)}
          end={<Stat pr={p} />}
        />
      ))}
    </ul>
  )
}

function Issues({ open, closed, now }: { open: { total: number; items: Issue[] } | null; closed: Issue[] | null; now: Date }) {
  if (!open) return <Lines />
  const since = now.getTime() / 1000 - WEEK
  const opened = [...open.items, ...(closed ?? [])].filter((i) => (i.createdAt ?? 0) > since).length
  const done = (closed ?? []).filter((i) => (i.closedAt ?? 0) > since).length
  const newest = [...open.items].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)).slice(0, 5)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-title font-semibold tabular">{open.total}</span>
        <span className="text-small text-muted-foreground">{t("open")}</span>
        <span className="text-small text-faint-foreground">{closed ? t("This week: {opened} opened, {closed} closed", { opened, closed: done }) : ""}</span>
      </div>
      {newest.length > 0 && (
        <ul className="divide-y border-t">
          {newest.map((i) => (
            <Item
              key={i.number}
              icon={<CircleDot className="text-success" aria-hidden />}
              text={i.title}
              sub={<span className="font-mono">#{i.number}</span>}
              onClick={() => showIssue(i.number)}
              end={
                <span className="flex items-center gap-1.5">
                  {i.labels.slice(0, 2).map((l) => (
                    <Badge key={l.name}>{l.name}</Badge>
                  ))}
                  {i.createdAt && <span className="w-16 text-right text-faint-foreground">{ago(i.createdAt)}</span>}
                </span>
              }
            />
          ))}
        </ul>
      )}
    </div>
  )
}

function Checks({ runs, trunk }: { runs: WorkflowRun[] | null; trunk: string | null }) {
  if (!runs) return <Lines n={2} />
  const done = runs.filter((r) => r.branch === trunk && !r.event.startsWith("pull_request") && r.status === "completed" && (r.state === "success" || r.state === "failure" || r.state === "cancelled")).slice(0, 20)
  if (done.length === 0) return <p className="text-small text-muted-foreground">{t("No runs on {trunk} yet.", { trunk: trunk ?? "" })}</p>
  const passed = done.filter((r) => r.state === "success").length
  const times = done.flatMap((r) => (r.startedAt && r.updatedAt && r.updatedAt > r.startedAt ? [r.updatedAt - r.startedAt] : []))
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null
  // A workflow re-run on the same commit is one failure.
  const failed = done.filter((r, i) => r.state !== "success" && done.findIndex((o) => o.workflow === r.workflow && o.sha === r.sha && o.state !== "success") === i).slice(0, 2)
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
        <span className="text-title font-semibold tabular">
          {passed}/{done.length}
        </span>
        <span className="text-small text-muted-foreground">{tp("of the last run passed", "of the last {n} runs passed", done.length)}</span>
        {avg !== null && <span className="text-small text-faint-foreground">{t("{time} on average", { time: duration(Math.round(avg)) })}</span>}
      </div>
      <div className="flex gap-[3px]" role="img" aria-label={t("{passed} passed, {failed} failed", { passed, failed: done.length - passed })}>
        {[...done].reverse().map((r) => (
          <button
            key={r.id}
            title={`${r.workflow} · ${shortHash(r.sha)} · ${r.state === "success" ? t("Passed") : t("Failed")}`}
            onClick={() => showRun(r.id)}
            className={cn("h-4 min-w-1 flex-1 rounded-[2px]", r.state === "success" ? "bg-success/60 hover:bg-success" : "bg-destructive hover:opacity-80")}
          />
        ))}
      </div>
      {failed.length > 0 && (
        <ul className="divide-y border-t">
          {failed.map((r) => (
            <Item
              key={r.id}
              icon={<CircleX className="text-destructive" aria-label={t("Failed")} />}
              text={`${r.workflow} · ${shortHash(r.sha)}`}
              onClick={() => showRun(r.id)}
              end={r.createdAt ? <span className="text-faint-foreground">{ago(r.createdAt)}</span> : undefined}
            />
          ))}
        </ul>
      )}
    </div>
  )
}
