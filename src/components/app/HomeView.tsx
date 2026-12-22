// The Home section: a project at a glance, where it opens, in three rows. On top the project, how its
// trunk stands (remote, release) and the trunk's checks. Then what wants doing, the open pull requests
// among it (each with whether it can merge), beside the lately merged ones and the issues. Last the
// last seven days and the year's commits by day. Each line goes where its detail is.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react"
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
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip } from "@/components/ui/tooltip"
import { isArchived, isRemovableBranch, treeKey, useActivity, useBranchStatuses, useIssues, usePrList, usePullRequests, useTrunkRuns } from "@/hooks/queries"
import { useProjectView } from "@/hooks/use-project-view"
import { ChecksIcon, Stat } from "./PullRequests"

const WEEK = 7 * 86_400
/** Open pull requests listed under what wants doing; the rest are a click away. */
const PRS_SHOWN = 6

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
  const trunk = ov.trunk?.name ?? ""
  const open = pulls?.state === "ok" ? pulls.items : null

  return (
    <div className="@container/home min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-[1200px] space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
          <Summary ov={ov} activity={activity} />
          {github && <Checks runs={runs?.state === "ok" ? runs.items : null} trunk={trunk} />}
        </div>
        <div className="grid items-start gap-3 @[860px]/home:grid-cols-12">
          <Card
            title={t("Wants doing")}
            className={github ? "@[860px]/home:col-span-7" : "@[860px]/home:col-span-12"}
            more={open && open.length > 0 ? { label: tp("All {n} PRs", "All {n} PRs", open.length), go: () => showSection("prs") } : undefined}
          >
            <Attention projectId={projectId} ov={ov} activity={activity} pulls={open} runs={runs?.state === "ok" ? runs.items : null} github={github} />
          </Card>
          {github && (
            <Lately className="@[860px]/home:col-span-5" merged={merged?.state === "ok" ? merged.items : null} issues={issues?.state === "ok" ? issues : null} closed={closed?.state === "ok" ? closed.items : null} now={now} />
          )}
        </div>
        <Card title={t("Activity")} aside={trunk}>
          <div className="flex flex-wrap items-start gap-x-8 gap-y-4">
            <Week trunk={trunk} activity={activity} merged={merged?.state === "ok" ? merged.items : null} closed={closed?.state === "ok" ? closed.items : null} now={now} />
            <Heatmap times={activity?.times ?? null} now={now} />
          </div>
        </Card>
      </div>
    </div>
  )
}

// ---------- frame ----------

function Card({ title, aside, more, className, children }: { title: ReactNode; aside?: string; more?: { label: string; go: () => void }; className?: string; children: ReactNode }) {
  return (
    <section className={cn("min-w-0 rounded-lg border bg-background", className)}>
      <header className="flex h-10 items-center gap-2 border-b px-4">
        {typeof title === "string" ? <h2 className="text-small font-semibold">{title}</h2> : title}
        <span className="flex-1" />
        {aside && <span className="truncate text-caption text-faint-foreground">{aside}</span>}
        {more && (
          <button onClick={more.go} className="inline-flex shrink-0 items-center gap-1 text-caption text-muted-foreground hover:text-foreground">
            {more.label} <ArrowRight className="size-3" />
          </button>
        )}
      </header>
      <div className="px-4 py-3">{children}</div>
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

// ---------- the top: the project, its trunk, its checks ----------

function Summary({ ov, activity }: { ov: Overview; activity: Activity | undefined }) {
  const trunk = ov.trunk
  const sync = activity?.sync
  const parts: ReactNode[] = []
  if (trunk && sync)
    parts.push(
      <span key="sync" className="inline-flex items-center gap-1">
        <GitBranch className="size-3.5" />
        {sync.ahead === 0 && sync.behind === 0
          ? t("{trunk} matches {remote}", { trunk: trunk.name, remote: trunk.remoteRef ?? "origin" })
          : [sync.ahead > 0 && tp("{n} commit not pushed", "{n} commits not pushed", sync.ahead), sync.behind > 0 && tp("{n} commit to pull", "{n} commits to pull", sync.behind)].filter(Boolean).join(t(", "))}
      </span>,
    )
  if (activity?.release) {
    const r = activity.release
    const when = r.time ? ago(r.time) : ""
    parts.push(
      <span key="release" className="inline-flex items-center gap-1" title={r.time ? dateTime(r.time) : undefined}>
        <Package className="size-3.5" />
        {!releasing(activity)
          ? t("Latest tag {tag} ({when})", { tag: r.tag, when })
          : r.since > 0
            ? t("Latest release {tag} ({when}), {n} commits since", { tag: r.tag, when, n: r.since })
            : t("Latest release {tag} ({when}), nothing since", { tag: r.tag, when })}
      </span>,
    )
  }
  return (
    <div className="min-w-0">
      <h1 className="text-heading font-semibold">{ov.project.name}</h1>
      {parts.length > 0 && (
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-muted-foreground">
          {parts.flatMap((p, i) => (i ? [<span key={`dot${i}`} className="text-faint-foreground">·</span>, p] : [p]))}
        </p>
      )}
    </div>
  )
}

/** The trunk's last runs, top right: one square each, oldest first; how many passed, how long they take, the latest failure. */
function Checks({ runs, trunk }: { runs: WorkflowRun[] | null; trunk: string }) {
  if (!runs) return <Skeleton className="h-10 w-72" />
  const done = runs.filter((r) => r.branch === trunk && !r.event.startsWith("pull_request") && r.status === "completed" && (r.state === "success" || r.state === "failure" || r.state === "cancelled")).slice(0, 20)
  if (done.length === 0) return <span className="text-caption text-faint-foreground">{t("No runs on {trunk} yet.", { trunk })}</span>
  const passed = done.filter((r) => r.state === "success").length
  const times = done.flatMap((r) => (r.startedAt && r.updatedAt && r.updatedAt > r.startedAt ? [r.updatedAt - r.startedAt] : []))
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : null
  const failed = done.find((r) => r.state !== "success")
  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <button onClick={() => showSection("actions")} className="-mx-1.5 flex items-center gap-2 rounded-sm px-1.5 py-0.5 hover:bg-accent">
        <span className="text-small text-muted-foreground">{t("{trunk}'s checks", { trunk })}</span>
        <span className="flex gap-[2px]" role="img" aria-label={t("{passed} passed, {failed} failed", { passed, failed: done.length - passed })}>
          {[...done].reverse().map((r) => (
            <span key={r.id} className={cn("h-3.5 w-1.5 rounded-[1px]", r.state === "success" ? "bg-success/60" : "bg-destructive")} />
          ))}
        </span>
        <span className="text-small font-medium tabular">
          {passed}/{done.length}
        </span>
      </button>
      <span className="flex items-center gap-1.5 text-caption text-faint-foreground">
        {avg !== null && <span>{t("{time} on average", { time: duration(Math.round(avg)) })}</span>}
        {failed && (
          <>
            {avg !== null && <span>·</span>}
            <button onClick={() => showRun(failed.id)} className="inline-flex items-center gap-1 hover:text-foreground">
              <CircleX className="size-3 text-destructive" />
              {t("Last failed: {workflow} · {when}", { workflow: failed.workflow, when: failed.createdAt ? ago(failed.createdAt) : shortHash(failed.sha) })}
            </button>
          </>
        )}
      </span>
    </div>
  )
}

// ---------- what wants doing, open pull requests among it ----------

/** What an open pull request's line says on the right, and how loud: the ones that want something first. */
function prState(p: PullRequest): { text: string; tone: string; rank: number; why?: string } {
  const failing = p.checks.some((c) => c.state === "failure" || c.state === "cancelled")
  const running = p.checks.some((c) => c.state === "pending")
  if (p.isDraft) return { text: t("Draft"), tone: "text-faint-foreground", rank: 5 }
  if (p.mergeState === "dirty" || p.mergeable === "conflicting") return { text: t("Has conflicts"), tone: "text-warning", rank: 1 }
  if (p.mergeState === "behind") return { text: t("Behind {base}", { base: p.baseRefName }), tone: "text-warning", rank: 1, why: t("Update the branch first") }
  if (p.mergeState === "blocked")
    return { text: t("Blocked"), tone: "text-warning", rank: 1, why: p.reviewDecision === "reviewRequired" ? t("Waiting for a review") : failing ? t("A required check failed") : running ? t("Checks still running") : undefined }
  if (p.mergeState === "clean" && !failing) return { text: p.autoMerge ? t("Merges by itself") : t("Can merge"), tone: "text-success", rank: 0 }
  if (p.mergeState === "unstable") return { text: t("A check failed"), tone: "text-warning", rank: 2 }
  if (running) return { text: t("Checks running"), tone: "text-muted-foreground", rank: 3 }
  return { text: "", tone: "", rank: 4 }
}

function Attention({ projectId, ov, activity, pulls, runs, github }: { projectId: string; ov: Overview; activity: Activity | undefined; pulls: PullRequest[] | null; runs: WorkflowRun[] | null; github: boolean }) {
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

  // Every open pull request, the ones that want something first, each saying whether it can merge.
  const ranked = (pulls ?? []).map((p) => ({ p, s: prState(p) })).sort((a, b) => a.s.rank - b.s.rank)
  for (const { p, s } of ranked.slice(0, PRS_SHOWN))
    items.push(
      <Item
        key={`pr${p.number}`}
        icon={
          s.rank === 0 ? (
            <CircleCheck className="text-success" aria-label={s.text} />
          ) : s.rank <= 2 ? (
            <TriangleAlert className="text-warning" aria-label={s.text} />
          ) : (
            <GitPullRequest className={p.isDraft ? "text-faint-foreground" : "text-success"} aria-hidden />
          )
        }
        text={
          <>
            <span className="font-mono text-muted-foreground">#{p.number}</span> {p.title}
          </>
        }
        sub={[s.why, p.headRefName, p.updatedAt ? ago(p.updatedAt) : null].filter(Boolean).join(" · ")}
        onClick={() => showPr(p.number)}
        end={
          <span className="inline-flex items-center gap-1">
            <ChecksIcon checks={p.checks} />
            {s.text && <span className={s.tone}>{s.text}</span>}
          </span>
        }
      />,
    )
  if (ranked.length > PRS_SHOWN)
    items.push(
      <Item
        key="morePrs"
        icon={<GitPullRequest className="text-faint-foreground" aria-hidden />}
        text={<span className="text-muted-foreground">{tp("{n} more open pull request", "{n} more open pull requests", ranked.length - PRS_SHOWN)}</span>}
        onClick={() => showSection("prs")}
      />,
    )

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

  if (github && !pulls && items.length === 0) return <Lines n={2} />
  if (items.length === 0)
    return (
      <p className="flex items-center gap-2 text-small text-muted-foreground">
        <CircleCheck className="size-4 text-success" />
        {t("Nothing wants doing right now.")}
      </p>
    )
  return <ul className="-my-1.5 divide-y">{items}</ul>
}

// ---------- lately: merged pull requests and issues ----------

function Lately({ className, merged, issues, closed, now }: { className?: string; merged: PullRequest[] | null; issues: { total: number; items: Issue[] } | null; closed: Issue[] | null; now: Date }) {
  const [tab, setTab] = useState<"merged" | "issues">("merged")
  return (
    <Card
      className={className}
      title={
        <Segmented
          size="sm"
          aria-label={t("Lately")}
          value={tab}
          onValueChange={setTab}
          options={[
            { value: "merged", label: t("Merged lately") },
            { value: "issues", label: issues ? `Issues ${issues.total}` : "Issues" },
          ]}
        />
      }
      more={tab === "merged" ? { label: "PR", go: () => showSection("prs") } : { label: "Issues", go: () => showSection("issues") }}
    >
      {tab === "merged" ? <Merged items={merged} /> : <Issues open={issues} closed={closed} now={now} />}
    </Card>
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
    <div className="space-y-2">
      <p className="text-small text-muted-foreground">
        {t("{n} open", { n: open.total })}
        {closed ? ` · ${t("This week: {opened} opened, {closed} closed", { opened, closed: done })}` : ""}
      </p>
      {newest.length > 0 && (
        <ul className="divide-y border-t">
          {newest.map((i) => (
            <Item
              key={i.number}
              icon={<CircleDot className="text-success" aria-hidden />}
              text={i.title}
              sub={
                <>
                  <span className="font-mono">#{i.number}</span>
                  {i.createdAt ? ` · ${ago(i.createdAt)}` : ""}
                </>
              }
              onClick={() => showIssue(i.number)}
              end={
                i.labels.length > 0 && (
                  <span className="flex items-center gap-1">
                    {i.labels.slice(0, 2).map((l) => (
                      <Badge key={l.name}>{l.name}</Badge>
                    ))}
                  </span>
                )
              }
            />
          ))}
        </ul>
      )}
    </div>
  )
}

// ---------- the last seven days and the year ----------

function Week({ trunk, activity, merged, closed, now }: { trunk: string; activity: Activity | undefined; merged: PullRequest[] | null; closed: Issue[] | null; now: Date }) {
  if (!activity) return <Skeleton className="h-[120px] w-[300px]" />
  const commits = lastWeek(activity.times.map((time) => ({ time })), now)
  const lines = lastWeek(activity.recent, now, (r) => r)
  const prs = merged ? lastWeek(merged.flatMap((p) => (p.mergedAt ? [{ time: p.mergedAt }] : [])), now) : null
  const done = closed ? lastWeek(closed.flatMap((i) => (i.closedAt ? [{ time: i.closedAt }] : [])), now) : null
  const delta = (w: { now: number; before: number }) => t("{n} the 7 before ({d})", { n: w.before, d: `${w.now >= w.before ? "+" : ""}${w.now - w.before}` })
  const k = (n: number) => (n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n))
  return (
    <div className="grid w-full max-w-[340px] shrink-0 grid-cols-2 gap-2">
      <div className="col-span-2 text-caption text-muted-foreground">{t("Last 7 days")}</div>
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
    <div className="min-w-0 rounded-md bg-sunken px-3 py-2">
      <div className="truncate text-caption text-muted-foreground">{label}</div>
      <div className="text-title font-semibold tabular">{value}</div>
      <div className="truncate text-caption text-faint-foreground tabular">{note}</div>
    </div>
  )
}

/** One hue (the accent), stronger with more commits; a day without any is a neutral cell. */
const SHADE = ["", "var(--activity-1)", "var(--activity-2)", "var(--activity-3)", "var(--primary)"]

/** A week's column: a 10 px cell and the 3 px gap; the weekday letters take 24 px. */
const COLUMN = 13
const LABELS = 24

function Heatmap({ times, now }: { times: number[] | null; now: Date }) {
  const [hover, setHover] = useState<{ day: Date; n: number } | null>(null)
  // As many weeks as fit, back from this one: a narrow window shows the recent months, not January.
  const box = useRef<HTMLDivElement>(null)
  const [weeks, setWeeks] = useState(53)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const fit = () => setWeeks(Math.max(13, Math.min(53, Math.floor((el.clientWidth - LABELS) / COLUMN))))
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [times])
  const map = useMemo(() => (times ? heatmap(times, now, weeks) : null), [times, weeks]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!times || !map) return <Skeleton className="h-[120px] min-w-0 flex-1" />
  const shade = shades(map.cells)
  const locale = lang() === "zh" ? "zh-CN" : "en"
  const dayOf = (w: number, d: number) => new Date(map.start.getFullYear(), map.start.getMonth(), map.start.getDate() + w * 7 + d)
  const fmt = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", weekday: "short" })
  const month = new Intl.DateTimeFormat(locale, { month: "short" })
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((d) => new Intl.DateTimeFormat(locale, { weekday: "narrow" }).format(new Date(2024, 0, 1 + d)))
  const recent = times.filter((x) => x > now.getTime() / 1000 - 30 * 86_400).length
  const year = times.filter((x) => x > now.getTime() / 1000 - 365 * 86_400).length
  const busiest = busiestWeekday(times)
  const pick = (day: Date) => {
    const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`
    prefs.set({ commitsView: "list" })
    ui.set({ commitDay: key, query: "" })
    showSection("commits")
  }
  // Under the map: the year in a line, or the day pointed at.
  const facts = [
    t("Last 30 days: {n}", { n: recent }),
    t("The year: {n}", { n: year }),
    t("Days in a row: {n}", { n: streak(times, now) }),
    busiest === null ? null : t("Busiest: {day}", { day: new Intl.DateTimeFormat(locale, { weekday: "long" }).format(new Date(2024, 0, 1 + busiest)) }),
  ]
    .filter(Boolean)
    .join(" · ")
  return (
    <div ref={box} className="min-w-0 flex-1 overflow-hidden">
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
              const level = shade(n)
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
                  className={cn(
                    "size-2.5 rounded-[2px] focus-inset",
                    level >= 3 ? "[--ring:var(--primary-foreground)]" : "[--ring:var(--foreground)]",
                    n === 0 && "bg-muted",
                    isToday && "ring-1 ring-foreground",
                  )}
                  style={n > 0 ? { background: SHADE[level] } : undefined}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-2 text-caption text-faint-foreground">
        <Tooltip content={t("Point at a day; click it for that day's commits")}>
          <span className="min-w-0 truncate text-muted-foreground">{hover ? `${fmt.format(hover.day)}: ${tp("{n} commit", "{n} commits", hover.n)}` : facts}</span>
        </Tooltip>
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-1">
          {t("Fewer commits")}
          {[0, 1, 2, 3, 4].map((l) => (
            <span key={l} className={cn("size-2.5 rounded-[2px]", l === 0 && "bg-muted")} style={l ? { background: SHADE[l] } : undefined} />
          ))}
          {t("More commits")}
        </span>
      </div>
    </div>
  )
}
