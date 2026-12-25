import { lazy, Suspense, useState } from "react"
import { ChevronRight, CircleCheck, CircleDashed, CircleDot, CircleMinus, CircleX, ExternalLink, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from "lucide-react"
import { openLink, showIssue, showRun } from "@/lib/commands"
import { appName } from "@/lib/extensions"
import { actionsRun, checkTally, discussionCount, repoOf, sortChecks } from "@/lib/github"
import { ago, dateTime, duration } from "@/lib/display"
import { prefs, ui, useStore } from "@/lib/store"
import type { Check, CheckState, LinkedIssue, PullRequest, Target } from "@/lib/types"
import { t, tp } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button, IconButton } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip } from "@/components/ui/tooltip"
import { useBranchPr, useOverview, usePrDiscussion } from "@/hooks/queries"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"

import { discussionId, DiscussionJump, PrDiscussionSection } from "./PrDiscussion"
import { EditLabels, LabelChip } from "./LabelPicker"
import { StateButton } from "./StateActions"
import { TaskActions } from "./TaskActions"

const Markdown = lazy(() => import("./Markdown"))

// ---------- small parts ----------

function tallyText(checks: Check[]) {
  const { failed, pending, passed } = checkTally(checks)
  return t("Checks: {passed} passed, {failed} failed, {pending} running", { passed, failed, pending })
}

/** One icon for the whole run: any failure, else anything still running, else passed. */
export function ChecksIcon({ checks, className }: { checks: Check[]; className?: string }) {
  if (checks.length === 0) return null
  const { failed, pending } = checkTally(checks)
  const Icon = failed ? CircleX : pending ? CircleDashed : CircleCheck
  return <Icon aria-label={tallyText(checks)} className={cn("size-3.5 shrink-0", failed ? "text-destructive" : pending ? "text-warning" : "text-success", className)} />
}

export const STATE_ICON: Record<CheckState, { icon: typeof CircleCheck; tone: string }> = {
  success: { icon: CircleCheck, tone: "text-success" },
  failure: { icon: CircleX, tone: "text-destructive" },
  cancelled: { icon: CircleX, tone: "text-faint-foreground" },
  pending: { icon: CircleDashed, tone: "text-warning" },
  skipped: { icon: CircleMinus, tone: "text-faint-foreground" },
  neutral: { icon: CircleMinus, tone: "text-faint-foreground" },
}

/** Read at render time, so the language in use applies. */
export const stateLabel = (state: CheckState) =>
  ({ success: t("Passed"), failure: t("Failed"), cancelled: t("Cancelled"), pending: t("Running"), skipped: t("Skipped"), neutral: t("Neutral") })[state]

/** The checks' summary; opens the list of every check, each linking to its page. */
export function ChecksSummary({ checks }: { checks: Check[] }) {
  const { failed, pending } = checkTally(checks)
  const [open, setOpen] = useState(false)
  // A check that is a run of this repository's Actions opens in the Actions section.
  const projectId = useStore(ui, (s) => s.projectId)
  const webUrl = useOverview(projectId).data?.webUrl
  const runOf = (url: string) => (webUrl ? actionsRun(url, webUrl) : null)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip content={tallyText(checks)}>
        <PopoverTrigger asChild>
          <button className={cn("-mx-0.5 inline-flex items-center gap-1 rounded-xs px-0.5 hover:bg-accent", failed ? "text-destructive" : pending ? "text-warning" : "text-success")}>
            <ChecksIcon checks={checks} />
            {failed ? tp("{n} check failed", "{n} checks failed", failed) : pending ? tp("{n} check running", "{n} checks running", pending) : t("Checks passed")}
          </button>
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent className="w-[380px] p-1" align="start">
        <div className="px-2 pb-1 pt-1.5 text-caption text-faint-foreground">{tallyText(checks)}</div>
        <ul className="max-h-[50vh] overflow-y-auto">
          {sortChecks(checks).map((c) => {
            const s = STATE_ICON[c.state]
            const took = c.startedAt && c.completedAt ? duration(c.completedAt - c.startedAt) : null
            return (
              <li key={`${c.workflow ?? ""}/${c.name}`} className="flex items-center">
                <button
                  disabled={!c.url}
                  onClick={() => {
                    if (!c.url) return
                    const run = runOf(c.url)
                    if (run) {
                      setOpen(false)
                      return showRun(run)
                    }
                    openLink(c.url)
                  }}
                  className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-sm px-2 text-left text-body enabled:hover:bg-accent"
                >
                  <s.icon aria-label={stateLabel(c.state)} className={cn("size-4 shrink-0", s.tone)} />
                  <span className="min-w-0 flex-1 truncate">
                    {c.workflow && <span className="text-faint-foreground">{c.workflow} / </span>}
                    {c.name}
                  </span>
                  {took && <span className="shrink-0 text-caption tabular text-faint-foreground">{took}</span>}
                  {c.url && !runOf(c.url) && <ExternalLink className="size-3.5 shrink-0 text-faint-foreground" />}
                </button>
                {c.url && runOf(c.url) && (
                  <IconButton label={t("Open on GitHub")} size="icon-sm" className="text-faint-foreground" onClick={() => openLink(c.url!)}>
                    <ExternalLink />
                  </IconButton>
                )}
              </li>
            )
          })}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

/** `#N` on a worktree or branch whose branch has an open pull request. Not a control: it sits inside tab buttons. */
export function BranchPrBadge({ projectId, branch }: { projectId: string | null; branch: string | null | undefined }) {
  const pr = useBranchPr(projectId, branch)
  if (!pr) return null
  return (
    <span role="img" className="inline-flex shrink-0 items-center gap-0.5 font-mono text-faint-foreground" aria-label={t("PR #{n}: {title}", { n: pr.number, title: pr.title })}>
      <PrStateIcon pr={pr} className="size-3" />#{pr.number}
    </span>
  )
}

export function PrStateIcon({ pr, className }: { pr: PullRequest; className?: string }) {
  const c = cn("size-4 shrink-0", className)
  if (pr.state === "merged") return <GitMerge className={cn(c, "text-primary")} />
  if (pr.state === "closed") return <GitPullRequestClosed className={cn(c, "text-destructive")} />
  if (pr.isDraft) return <GitPullRequestDraft className={cn(c, "text-faint-foreground")} />
  return <GitPullRequest className={cn(c, "text-success")} />
}

function PrStateBadge({ pr }: { pr: PullRequest }) {
  if (pr.state === "merged") return <Badge tone="info">{t("Merged")}</Badge>
  if (pr.state === "closed") return <Badge tone="danger">{t("Closed")}</Badge>
  if (pr.isDraft) return <Badge tone="neutral">{t("Draft")}</Badge>
  return <Badge tone="success">{t("Open")}</Badge>
}

function Review({ pr }: { pr: PullRequest }) {
  if (pr.reviewDecision === "approved") return <span className="text-success">{t("Approved")}</span>
  if (pr.reviewDecision === "changesRequested") return <span className="text-warning">{t("Changes requested")}</span>
  if (pr.reviewDecision === "reviewRequired") return <span>{t("Review required")}</span>
  return null
}

/** `owner:branch` for a fork's branch, the branch alone for ours. */
export const headLabel = (pr: PullRequest) => (pr.isCrossRepository && pr.headOwner ? `${pr.headOwner}:${pr.headRefName}` : pr.headRefName)

export function Stat({ pr }: { pr: PullRequest }) {
  return (
    <span className="tabular" aria-label={t("{a} lines added, {d} removed", { a: pr.additions, d: pr.deletions })}>
      <span className="text-success">+{pr.additions}</span> <span className="text-destructive">−{pr.deletions}</span>
    </span>
  )
}

/**
 * Whether an open pull request can merge now, and if not, why: behind its base, blocked by the
 * branch rules, conflicts; and whether it merges by itself. Before the pull request's own read
 * (the list doesn't carry it), only conflicts.
 */
function MergeState({ pr }: { pr: PullRequest }) {
  if (pr.state !== "open") return null
  const auto = pr.autoMerge
  const method = auto ? { merge: t("a merge commit"), squash: t("squashed"), rebase: t("rebased") }[auto.method] : ""
  const state = pr.mergeState ?? (pr.mergeable === "conflicting" ? "dirty" : null)
  const says =
    state === "dirty"
      ? { text: t("Has conflicts"), tone: "text-warning", tip: null }
      : state === "behind"
        ? { text: t("Behind {base}", { base: pr.baseRefName }), tone: "text-warning", tip: t("{base} has moved on: the branch rules want this branch up to date before it merges", { base: pr.baseRefName }) }
        : state === "blocked"
          ? { text: t("Blocked"), tone: "text-warning", tip: t("The branch rules want a review or a required check first") }
          : state === "unstable"
            ? { text: t("Can merge, a check failed"), tone: "text-success", tip: t("The check that failed isn't required") }
            : state === "clean"
              ? { text: t("Can merge"), tone: "text-success", tip: null }
              : null
  if (!says && !auto) return null
  const item = (text: string, tone: string, tip: string | null) => {
    const span = <span className={tone}>{text}</span>
    return (
      <>
        <span>·</span>
        {tip ? <Tooltip content={tip}>{span}</Tooltip> : span}
      </>
    )
  }
  return (
    <>
      {says && item(says.text, says.tone, says.tip)}
      {auto &&
        item(
          t("Auto-merge on"),
          "text-info",
          auto.by ? t("Turned on by {who}: merges by itself ({method}) once the rules are met", { who: auto.by, method }) : t("Merges by itself ({method}) once the rules are met", { method }),
        )}
    </>
  )
}

/** The issues the pull request closes when it merges: this repository's open in the Issues section, another's in the browser. */
function Closes({ issues }: { issues: LinkedIssue[] }) {
  const webUrl = useOverview(useStore(ui, (s) => s.projectId)).data?.webUrl
  const here = repoOf(webUrl)?.toLowerCase()
  if (!issues.length) return null
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-caption">
      <span className="text-faint-foreground">{t("Closes")}</span>
      {issues.map((i) => {
        const elsewhere = !here || i.repo.toLowerCase() !== here
        const Icon = i.state === "open" ? CircleDot : CircleCheck
        return (
          <Tooltip key={i.url || i.number} content={elsewhere ? t("Open issue #{n} in the browser", { n: i.number }) : t("See issue #{n} here", { n: i.number, name: appName() })}>
            <button
              onClick={() => (elsewhere ? openLink(i.url) : showIssue(i.number))}
              className="-mx-1 inline-flex min-w-0 max-w-full items-center gap-1 rounded-xs px-1 text-left hover:bg-accent"
            >
              <Icon className={cn("size-3.5 shrink-0", i.state === "open" ? "text-success" : "text-primary")} aria-hidden />
              <span className="font-mono text-muted-foreground">{elsewhere ? `${i.repo}#${i.number}` : `#${i.number}`}</span>
              <span className="truncate text-foreground">{i.title}</span>
              {elsewhere && <ExternalLink className="size-3 shrink-0 text-faint-foreground" />}
            </button>
          </Tooltip>
        )
      })}
    </div>
  )
}

// ---------- above the diff ----------

/** Above the diff of a pull request's whole change: what GitHub shows at the top of the PR. */
/** The PR card while the pull request or its commits are read: the same shape, filling the area. */
export function PrInfoSkeleton() {
  const show = useDelayedFlag(true)
  if (!show) return <div className="min-h-0 flex-1" />
  return (
    <div aria-busy aria-label={t("Loading the pull request")} className="min-h-0 flex-1 space-y-2 overflow-hidden px-3 py-2">
      <Skeleton className="h-4 w-1/2" />
      <Skeleton className="h-3 w-1/3" />
      <DescriptionSkeleton />
    </div>
  )
}

function DescriptionSkeleton() {
  const show = useDelayedFlag(true)
  if (!show) return null
  return (
    <div className="mt-2 space-y-2 border-t pt-3">
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-11/12" />
      <Skeleton className="h-3 w-4/5" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  )
}

/** `fill`: no file picked, the card takes the whole area and the description is always shown. */
export function PrInfo({ projectId, pr, target, fill }: { projectId: string; pr: PullRequest; target: Target | null; fill?: boolean }) {
  const showBody = useStore(prefs, (s) => s.commitBody) || !!fill
  const body = pr.body?.trim()
  const discussion = usePrDiscussion(projectId, pr.number).data
  // The toggle folds the description and the comments under it together.
  const foldable = !fill && (!!body || (!!discussion && discussionCount(discussion) > 0))
  const toComments = () => {
    if (!showBody) prefs.set({ commitBody: true })
    requestAnimationFrame(() => document.getElementById(discussionId(pr.number))?.scrollIntoView({ block: "start", behavior: "smooth" }))
  }
  const when = pr.state === "merged" ? pr.mergedAt : pr.state === "closed" ? pr.closedAt : pr.updatedAt
  const whenLabel = pr.state === "merged" ? t("Merged {time}", { time: when ? ago(when) : "" }) : pr.state === "closed" ? t("Closed {time}", { time: when ? ago(when) : "" }) : t("Updated {time}", { time: when ? ago(when) : "" })

  return (
    <div data-gallery className={cn("selectable overflow-y-auto px-3 py-2", fill ? "min-h-0 flex-1" : "max-h-[40%] shrink-0 border-b")}>
      <div className="flex items-start gap-1">
        {foldable && (
          <Tooltip content={showBody ? t("Hide the description and comments") : t("Show the description and comments")}>
            <button
              aria-label={showBody ? t("Hide the description and comments") : t("Show the description and comments")}
              aria-expanded={showBody}
              onClick={() => prefs.set({ commitBody: !showBody })}
              className="-ml-1 mt-px inline-flex size-5 shrink-0 items-center justify-center rounded-xs text-faint-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronRight className={cn("size-3.5 transition-transform duration-(--duration-fast)", showBody && "rotate-90")} />
            </button>
          </Tooltip>
        )}
        <h2 className="min-w-0 flex-1 text-body font-semibold [overflow-wrap:anywhere]">
          {pr.title} <span className="font-normal text-faint-foreground">#{pr.number}</span>
        </h2>
        {target && <DiscussionJump projectId={projectId} pr={pr} onJump={toComments} />}
        <TaskActions thing={{ pr: { number: pr.number, title: pr.title, url: pr.url } }} variant="ghost" className="-my-1 shrink-0" />
        <StateButton projectId={projectId} pr item={pr} className="-my-1 shrink-0" />
        <Tooltip content={t("Open PR #{n} in the browser", { n: pr.number })}>
          <Button size="sm" variant="ghost" className="-my-1 -mr-1.5 shrink-0" onClick={() => openLink(pr.url)}>
            <ExternalLink />
            GitHub
          </Button>
        </Tooltip>
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-faint-foreground">
        <PrStateBadge pr={pr} />
        <span>{pr.author}</span>
        <span>·</span>
        <Tooltip content={t("Merges {head} into {base}", { head: headLabel(pr), base: pr.baseRefName })}>
          <span className="min-w-0 truncate font-mono text-muted-foreground">
            {pr.baseRefName} ← {headLabel(pr)}
          </span>
        </Tooltip>
        {when && (
          <>
            <span>·</span>
            <span title={dateTime(when)}>{whenLabel}</span>
          </>
        )}
        {pr.checks.length > 0 && (
          <>
            <span>·</span>
            <ChecksSummary checks={pr.checks} />
          </>
        )}
        {pr.reviewDecision && (
          <>
            <span>·</span>
            <Review pr={pr} />
          </>
        )}
        <MergeState pr={pr} />
        <span>·</span>
        <Stat pr={pr} />
        <span>{tp("{n} file", "{n} files", pr.changedFiles)}</span>
        <span>·</span>
        {pr.labels.map((l) => (
          <LabelChip key={l.name} label={l} compact />
        ))}
        {/* One per pull request: switching to another closes this one's picker (and sends its change). */}
        <EditLabels key={`${projectId}:${pr.number}`} projectId={projectId} number={pr.number} labels={pr.labels} tag={!pr.labels.length} />
      </div>
      {discussion && <Closes issues={discussion.closes} />}
      {/* Read from the list, the description isn't here yet: it comes with the PR's own read. */}
      {pr.body === null && <DescriptionSkeleton />}
      {body && showBody && target && (
        <div data-excerpt="body" className="mt-2 border-t pt-2">
          <Suspense fallback={<Skeleton className="h-3 w-1/2" />}>
            <Markdown compact remoteImages text={body} path="" projectId={projectId} target={target} />
          </Suspense>
        </div>
      )}
      {showBody && target && <PrDiscussionSection projectId={projectId} pr={pr} target={target} />}
    </div>
  )
}
