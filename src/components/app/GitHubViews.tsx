import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from "react"
import { useIsFetching, useQueries } from "@tanstack/react-query"
import { ChevronRight, CircleCheck, CircleDot, CircleSlash, CircleX, ExternalLink, Files, FolderGit2, GitCommitHorizontal, GitPullRequest, House, MessageSquare, RefreshCw, Search, Tag, Workflow, X, type LucideIcon } from "lucide-react"
import { api } from "@/lib/api"
import {
  activePrs,
  byFrequency,
  EMPTY_BOARD,
  facetName,
  failingOnTrunk,
  filterIssues,
  filterPrs,
  filterRuns,
  groupIssues,
  groupingName,
  groupKey,
  groupPrs,
  groupRuns,
  isBuiltin,
  isLabelFacet,
  issueGroupings,
  issueTask,
  labelFacets,
  labelScheme,
  ME,
  NOBODY,
  numberIn,
  prGroupings,
  rowLabels,
  runGroupings,
  runTask,
  shapeOf,
  shapePatch,
  shownOnce,
  sortIssues,
  sortPrs,
  took,
  unprefixed,
  type Facets,
  type GhSection,
  type Group,
  type LabelFacet,
  type LabelGroup,
  type ListShape,
  type SavedView,
} from "@/lib/board"
import { openLink, pickIssue, pickPr, pickRun, refreshGitHub, showPr, showSection } from "@/lib/commands"
import { accelerator, appName, extensions, keysLabel, sectionAccelerator } from "@/lib/extensions"
import type { ExtProjectRef, ExtSection } from "@/ext"
import { ago, dateTime, duration, relativeTime, shortHash, tildify } from "@/lib/display"
import { t, tp } from "@/lib/i18n"
import { keyNav } from "@/lib/keys"
import { DEFAULT_GITHUB_VIEW, prefs, ui, useStore, type GitHubView, type Section } from "@/lib/store"
import type { CheckState, Issue, IssueDetail, JobLog, Label, Overview, PullRequest, RunJob, Target, WorkflowRun } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Badge } from "@/components/ui/badge"
import { Button, IconButton } from "@/components/ui/button"
import { Callout } from "@/components/ui/callout"
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu"
import { CopyButton } from "@/components/ui/copy-button"
import { DetailList } from "@/components/ui/drawer"
import { FacetFilter, facetCount, type Facet } from "@/components/ui/facet-filter"
import { FilterBar } from "@/components/ui/filter-bar"
import { Segmented } from "@/components/ui/segmented"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { StateView } from "@/components/ui/state"
import { Tooltip } from "@/components/ui/tooltip"
import { PanelHeader } from "@/components/layout/LayoutView"
import { useBoard, useGithubViewer, useIssue, useIssues, useJobLog, useOverview, usePrList, usePullRequests, useRepoLabels, useRunDetail, useRuns, useTrunkRuns } from "@/hooks/queries"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"
import { Fit, useFitLevel } from "@/hooks/use-fit-level"
import { inRepo, repoOf } from "@/lib/github"
import type { TaskThing } from "@/lib/context"
import { ChecksIcon, headLabel, PrStateIcon, STATE_ICON, Stat, stateLabel } from "./PullRequests"
import { StateButton, StateMenuItems, type Stateful } from "./StateActions"
import { TaskActions } from "./TaskActions"
import { EditLabels, LabelChip, LabelPicker, Labels } from "./LabelPicker"
import { LabelGroupsDialog, ViewMenu } from "./ViewMenu"

// The graph area's GitHub sections (issues, pull requests, Actions runs) and their details, which
// show where a commit's diff does. Everything is read through the user's gh, read-only.

const Markdown = lazy(() => import("./Markdown"))

/** `https://github.com/o/r` → `o/r`. */
const repoName = (webUrl: string) => webUrl.replace(/^https:\/\/[^/]+\//, "")

/** The GitHub sections' filters for a project, and a way to change them. */
function useGitHubView(projectId: string | null) {
  const stored = useStore(prefs, (p) => (projectId ? p.github[projectId] : undefined))
  const view: GitHubView = { ...DEFAULT_GITHUB_VIEW, ...stored }
  /** A change, or one worked out from the view as it is when applied (a toast's undo may come much later). */
  const setView = (patch: Partial<GitHubView> | ((now: GitHubView) => Partial<GitHubView>)) => {
    if (!projectId) return
    prefs.set((p) => {
      const now = { ...DEFAULT_GITHUB_VIEW, ...p.github[projectId] }
      return { github: { ...p.github, [projectId]: { ...now, ...(typeof patch === "function" ? patch(now) : patch) } } }
    })
  }
  return { view, setView }
}

/** The pull request shown in the PR section: the project's PR tab, when it is the shown tab. */
function useShownPr(projectId: string | null) {
  return useStore(ui, (s) => {
    const key = projectId ? s.tabs[projectId] : undefined
    return key?.startsWith("pr:") ? Number(key.slice(3)) : null
  })
}

// ---------- the section tabs ----------

/**
 * The graph area's title row: which section the area shows (all of them, or the first three without
 * GitHub, then a host app's own), with what needs a look.
 */
export function SectionTabs({ projectId, overview, section, hosts }: { projectId: string; overview: Overview; section: Section; hosts: ExtSection[] }) {
  const fit = useContext(Fit)
  const github = !!overview.webUrl
  const issues = useIssues(projectId, "open", github).data
  const pulls = usePullRequests(projectId, github).data
  const trunkRuns = useTrunkRuns(projectId, github).data
  const red = trunkRuns?.state === "ok" ? failingOnTrunk(trunkRuns.items, overview.trunk?.name ?? null) : []
  const items: { id: Section; icon: LucideIcon; label: string; key: string; count: number | null }[] = [
    { id: "home", icon: House, label: t("Home"), key: keysLabel(accelerator("showHome")), count: null },
    // The same word in both languages, like its neighbours (the word for a file list is translated).
    { id: "files", icon: Files, label: "Files", key: keysLabel(accelerator("showFiles")), count: null },
    { id: "commits", icon: GitCommitHorizontal, label: t("Commits"), key: keysLabel(accelerator("showCommits")), count: null },
    ...(github
      ? [
          { id: "issues", icon: CircleDot, label: t("Issues"), key: keysLabel(accelerator("showIssues")), count: issues?.state === "ok" ? issues.total : null },
          { id: "prs", icon: GitPullRequest, label: t("PRs"), key: keysLabel(accelerator("showPrs")), count: pulls?.state === "ok" ? pulls.items.length : null },
          { id: "actions", icon: Workflow, label: t("Actions"), key: keysLabel(accelerator("showActions")), count: null },
        ]
      : []),
  ]
  return (
    // The kit's underline tabs, so they read apart from the trees and branches (buttons) under them.
    <div role="tablist" data-tauri-drag-region aria-label={t("What the area shows")} className="flex h-full shrink-0 items-stretch gap-4">
      {items.map((it) => {
        const failing = it.id === "actions" && red.length > 0
        const name = failing
          ? `${it.label} · ${tp("{n} workflow failing on {trunk}", "{n} workflows failing on {trunk}", red.length, { trunk: overview.trunk?.name ?? "" })}`
          : it.count !== null
            ? `${it.label} ${it.count}`
            : it.label
        return (
          <SectionTab key={it.id} id={it.id} on={it.id === section} name={name} shortcut={it.key} icon={it.icon} label={it.label}>
            {fit < 1 && it.count !== null && <span className="tabular font-normal text-faint-foreground">{it.count}</span>}
            {failing && (
              <span className="inline-flex items-center gap-0.5 font-normal text-destructive">
                <CircleX className="size-3.5" />
                {fit < 1 && red.length}
              </span>
            )}
          </SectionTab>
        )
      })}
      {hosts.map((h, i) => (
        <HostTab key={h.id} section={h} project={{ id: projectId, repo: repoOf(overview.webUrl) }} on={h.id === section} shortcut={keysLabel(sectionAccelerator(i)) || null} />
      ))}
    </div>
  )
}

/** A host section's tab: its number from the host (`useCount`), in the warning colour when it says so. */
function HostTab({ section: h, project, on, shortcut }: { section: ExtSection; project: ExtProjectRef; on: boolean; shortcut: string | null }) {
  const fit = useContext(Fit)
  const count = h.useCount?.(project)
  const name = count ? [`${h.label} ${count.n}`, count.hint].filter(Boolean).join(" · ") : h.label
  return (
    <SectionTab id={h.id} on={on} name={name} shortcut={shortcut} icon={h.icon} label={h.label}>
      {fit < 1 && count && <span className={cn("tabular font-normal", count.alert ? "text-warning" : "text-faint-foreground")}>{count.n}</span>}
    </SectionTab>
  )
}

function SectionTab({
  id,
  on,
  name,
  shortcut,
  icon: Icon,
  label,
  children,
}: {
  id: Section
  on: boolean
  /** The tab's accessible name and tooltip: its label and what its number says. */
  name: string
  shortcut: string | null
  icon: React.ComponentType<{ className?: string }>
  label: string
  children?: React.ReactNode
}) {
  const fit = useContext(Fit)
  return (
    <Tooltip content={shortcut ? `${name}  ${shortcut}` : name} side="bottom" delayDuration={500}>
      <button
        role="tab"
        aria-selected={on}
        aria-label={name}
        onClick={() => showSection(id)}
        className={cn(
          "relative inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xs text-body font-medium text-muted-foreground transition-colors duration-(--duration-fast) hover:text-foreground",
          "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-foreground after:opacity-0 after:transition-opacity after:duration-(--duration-fast)",
          on && "text-foreground after:opacity-100",
        )}
      >
        <Icon className="size-4 shrink-0" />
        {fit < 2 && <span>{label}</span>}
        {children}
      </button>
    </Tooltip>
  )
}

/** First in a GitHub section's second row, before the facets: open / closed (and merged). Changing it reads GitHub again. */
function StateSwitch({ projectId, section }: { projectId: string; section: GhSection }) {
  const { view, setView } = useGitHubView(projectId)
  const setState = (state: string) => setView((now) => shapePatch(now, section, { ...shapeOf(now, section), state }))
  if (section === "issues")
    return (
      <Segmented
        size="sm"
        aria-label={t("State")}
        value={view.issueState}
        onValueChange={setState}
        options={[
          { value: "open", label: t("Open") },
          { value: "closed", label: t("Closed") },
          { value: "all", label: t("All") },
        ]}
      />
    )
  if (section === "prs")
    return (
      <Segmented
        size="sm"
        aria-label={t("State")}
        value={view.prState}
        // Done pull requests are read without checks: `shapePatch` drops a checks filter and grouping.
        onValueChange={setState}
        options={[
          { value: "open", label: t("Open") },
          { value: "merged", label: t("Merged") },
          { value: "closed", label: t("Closed") },
          { value: "all", label: t("All") },
        ]}
      />
    )
  return null
}

const SECTION_KEY: Record<GhSection, string> = { issues: "issues", prs: "pulls", actions: "runs" }
const SECTION_PATH: Record<GhSection, string> = { issues: "issues", prs: "pulls", actions: "actions" }

/**
 * A filter in the title row: 200px, narrowed down to 80px before the sections lose anything (the
 * row's sections don't shrink, see `FitRow`).
 */
export const FILTER_WIDTH = "w-[200px] min-w-20 shrink"

/** The filter in a section's title row (⌘F): a GitHub section's list, or the Files section's tree. */
export function FilterBox({ placeholder }: { placeholder: string }) {
  const query = useStore(ui, (s) => s.ghQuery)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const focus = () => input.current?.select()
    keyNav.focusSearch = focus
    return () => void (keyNav.focusSearch === focus && (keyNav.focusSearch = undefined))
  }, [])
  return (
    <label className={cn("flex h-6 items-center gap-1.5 rounded-sm bg-background px-2 text-faint-foreground ring-1 ring-border focus-within:ring-ring", FILTER_WIDTH)}>
      <Search className="size-3.5 shrink-0" />
      <input
        ref={input}
        value={query}
        onChange={(e) => ui.set({ ghQuery: e.target.value })}
        placeholder={placeholder}
        aria-label={placeholder}
        className="w-full min-w-0 bg-transparent text-caption text-foreground outline-none placeholder:text-faint-foreground"
      />
      {query && (
        <button aria-label={t("Clear filter")} onMouseDown={(e) => e.preventDefault()} onClick={() => ui.set({ ghQuery: "" })} className="shrink-0 hover:text-foreground">
          <X className="size-3.5" />
        </button>
      )}
    </label>
  )
}

/** The title row's end in a GitHub section: its filter (⌘F), refresh, and the section on GitHub. */
export function SectionTools({ projectId, webUrl, section }: { projectId: string; webUrl: string; section: GhSection }) {
  const fetching = useIsFetching({ queryKey: [SECTION_KEY[section], projectId] }) > 0
  return (
    <>
      <FilterBox placeholder={section === "issues" ? t("Filter issues") : section === "prs" ? t("Filter pull requests") : t("Filter runs")} />
      <IconButton label={t("Refresh")} tooltip={`${t("Refresh")}  ⌘R`} size="icon-sm" onClick={() => refreshGitHub(projectId)}>
        <RefreshCw className={cn(fetching && "animate-spin")} />
      </IconButton>
      <IconButton label={t("Open on GitHub")} size="icon-sm" onClick={() => openLink(`${webUrl}/${SECTION_PATH[section]}`)}>
        <ExternalLink />
      </IconButton>
    </>
  )
}

// ---------- a section's list ----------

const NO_GROUPS: LabelGroup[] = []
const NO_ITEMS: never[] = []

/**
 * Below the title row in a GitHub section: the view, the state and the facets, then the list,
 * grouped when the view says so; ↑ / ↓ step through it.
 */
export function SectionList({ projectId, overview, section }: { projectId: string; overview: Overview; section: GhSection }) {
  const webUrl = overview.webUrl!
  const { view, setView } = useGitHubView(projectId)
  const query = useStore(ui, (s) => s.ghQuery)
  const issue = useStore(ui, (s) => s.issue)
  const run = useStore(ui, (s) => s.run)
  const shownPr = useShownPr(projectId)
  const prCursor = useStore(ui, (s) => s.prCursor)
  const box = useRef<HTMLDivElement>(null)

  const viewer = useGithubViewer(projectId, true).data ?? null
  const issues = useIssues(projectId, view.issueState, section === "issues")
  const prs = usePrList(projectId, view.prState, section === "prs")
  const runs = useRuns(projectId, section === "actions", section === "actions")
  const trunkRuns = useTrunkRuns(projectId, true)
  const boardQ = useBoard()
  const board = boardQ.data ?? EMPTY_BOARD
  const groups = board.labelGroups[projectId] ?? NO_GROUPS
  // The repository's labels: prefixes are counted over all of them, so the facets hold still.
  const known = useRepoLabels(projectId, section !== "actions").data
  const stored = shapeOf(view, section)
  // Grouped by a label group deleted since: the list isn't grouped; the menu still says what's kept.
  const shape = stored.group?.startsWith("group:") && !groups.some((g) => groupKey(g) === stored.group) ? { ...stored, group: null } : stored
  const [editingGroups, setEditingGroups] = useState(false)

  const issueItems = issues.data?.state === "ok" ? issues.data.items : NO_ITEMS
  const prItems = prs.data?.state === "ok" ? prs.data.items : NO_ITEMS
  const runItems = runs.data?.state === "ok" ? runs.data.items : NO_ITEMS
  const labeled = section === "issues" ? issueItems : section === "prs" ? prItems : NO_ITEMS
  const scheme = useMemo(() => labelScheme([...(known ?? []).map((l) => l.name), ...labeled.flatMap((i) => i.labels.map((l) => l.name))], groups), [known, labeled, groups])
  // A label group no listed pull request carries says nothing about them: issues keep theirs, so
  // their facets hold still; pull requests rarely carry the same labels.
  const labelList = useMemo(() => {
    const all = labelFacets(labeled, groups, known)
    if (section !== "prs") return all
    const carried = new Set(labeled.flatMap((p) => p.labels.map((l) => l.name)))
    return all.filter((f) => !f.key.startsWith("group:") || f.labels.some((l) => carried.has(l.name)) || !!view.prs[f.key]?.length)
  }, [labeled, groups, known, section, view.prs])

  const issueList = useMemo(() => sortIssues(filterIssues(issueItems, query, view.issues, viewer, scheme), shape.sort), [issueItems, query, view.issues, viewer, scheme, shape.sort])
  const prList = useMemo(() => sortPrs(filterPrs(prItems, query, view.prs, viewer, scheme), shape.sort), [prItems, query, view.prs, viewer, scheme, shape.sort])
  const runList = useMemo(() => filterRuns(runItems, query, view.actions, viewer), [runItems, query, view.actions, viewer])
  const trunkName = overview.trunk?.name ?? null
  const red = useMemo(() => (trunkRuns.data?.state === "ok" ? failingOnTrunk(trunkRuns.data.items, trunkName) : []), [trunkRuns.data, trunkName])

  // Grouped as the view says; an item can be in several groups (an issue with two areas).
  const issueGroups = useMemo(() => (section === "issues" ? groupIssues(issueList, shape.group, { viewer, scheme }) : null), [section, issueList, shape.group, viewer, scheme])
  const prGroups = useMemo(() => (section === "prs" ? groupPrs(prList, shape.group, { viewer, scheme }) : null), [section, prList, shape.group, viewer, scheme])
  const runGroups = useMemo(() => (section === "actions" ? groupRuns(runList, shape.group) : null), [section, runList, shape.group])
  const foldedList = view.folded?.[section]
  const folded = useMemo(() => new Set(foldedList ?? []), [foldedList])
  const foldKey = (value: string) => `${shape.group}\n${value}`
  const isFolded = (value: string) => folded.has(foldKey(value))
  const toggleFold = (value: string) => {
    const key = foldKey(value)
    setView((now) => {
      const list = now.folded?.[section] ?? []
      return { folded: { ...now.folded, [section]: list.includes(key) ? list.filter((k) => k !== key) : [...list, key] } }
    })
  }
  // The group's own labels are said by its header: the rows leave them out.
  const hide = shape.group && isLabelFacet(shape.group) ? shape.group : null

  const facets = view[section]
  const setFacets = (v: Facets) => setView({ [section]: v })
  const clear = () => {
    ui.set({ ghQuery: "" })
    setFacets({})
  }
  const filtering = !!query.trim() || facetCount(facets) > 0
  const asked = numberIn(query)

  // ---- views ----
  const pick = (v: SavedView) => {
    setView((now) => shapePatch(now, section, v, v.id))
    // A view offered in every project stays picked as projects change, until another is picked.
    prefs.set((p) => {
      const follow = { ...p.ghFollow }
      if (v.project === null && !isBuiltin(v.id)) follow[section] = v.id
      else delete follow[section]
      return { ghFollow: follow }
    })
  }
  const follow = useStore(prefs, (p) => p.ghFollow[section])
  useEffect(() => {
    if (!follow || shape.view === follow || !boardQ.isSuccess) return
    const v = board.views.find((x) => x.id === follow && x.section === section && x.project === null)
    if (v) setView((now) => shapePatch(now, section, v, v.id))
    else
      prefs.set((p) => {
        const left = { ...p.ghFollow }
        delete left[section]
        return { ghFollow: left }
      })
  }, [projectId, section, follow, boardQ.isSuccess]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = (v: ListShape): number | null => {
    if (v.state !== shape.state) return null
    if (section === "issues") return issues.data?.state === "ok" ? filterIssues(issueItems, "", v.facets, viewer, scheme).length : null
    if (section === "prs") return prs.data?.state === "ok" ? filterPrs(prItems, "", v.facets, viewer, scheme).length : null
    return runs.data?.state === "ok" ? filterRuns(runItems, "", v.facets, viewer).length : null
  }
  const offered = section === "issues" ? issueGroupings(issueItems, labelList) : section === "prs" ? prGroupings(view.prState, labelList) : runGroupings()
  // The grouping kept, even when this list doesn't offer it (no item has such labels, a label group deleted).
  const groupings = !stored.group || offered.some((g) => g.key === stored.group) ? offered : [...offered, { key: stored.group, label: groupingName(stored.group, groups) }]

  // ↑ / ↓ (j / k) step through the list as shown, like the commits; the detail follows when open.
  // An item in two groups is stepped to where it shows first; folded groups are skipped.
  const prRow = prCursor ?? shownPr
  const shownIssues = issueGroups ? shownOnce(issueGroups, isFolded) : issueList
  const shownPrs = prGroups ? shownOnce(prGroups, isFolded) : prList
  const shownRuns = runGroups ? shownOnce(runGroups, isFolded) : runList
  // Where an item shows first: its row there places the label picker that L opens.
  const firstGroup = (n: number): string | null => {
    const list: Group<{ number: number }>[] | null = section === "issues" ? issueGroups : section === "prs" ? prGroups : null
    return list?.find((g) => !isFolded(g.value) && g.items.some((it) => it.number === n))?.value ?? null
  }
  // The row whose labels are being picked (L, or 「标签…」 in its menu), in this section of this
  // project only: coming back to it doesn't open the picker again. In a grouped list, which of
  // the item's rows.
  const at = `${projectId}|${section}`
  const [picking, setPicking] = useState<{ at: string; n: number; group: string | null } | null>(null)
  const labeling = picking?.at === at ? picking : null
  // Left by a shortcut or the menu bar, the picker went with its row without closing: forget it.
  useEffect(() => setPicking(null), [at, shape.group])
  const setLabeling = (n: number | null, group: string | null) => setPicking(n === null ? null : { at, n, group })
  const labelKey = useRef<typeof keyNav.labels>(undefined)
  useEffect(() => () => void (keyNav.labels === labelKey.current && (keyNav.labels = undefined)), [])
  keyNav.labels = labelKey.current =
    section === "actions"
      ? undefined
      : () => {
          // The row with the focus, else the one picked; only a row in the list as shown, the picker opens under it.
          const row = document.activeElement instanceof HTMLElement ? document.activeElement.closest<HTMLElement>("[data-row]") : null
          const focused = row?.dataset.row
          const mine = focused?.startsWith(section === "issues" ? "i" : "p") ? Number(focused.slice(1)) : null
          const n = mine ?? (section === "issues" ? issue : prRow)
          const shown = section === "issues" ? shownIssues.some((i) => i.number === n) : shownPrs.some((p) => p.number === n)
          if (n !== null && shown) setLabeling(n, mine !== null ? (row?.dataset.group ?? null) : firstGroup(n))
        }
  const current = section === "issues" ? (issue !== null ? `i${issue}` : null) : section === "prs" ? (prRow !== null ? `p${prRow}` : null) : run !== null ? `r${run}` : null
  const keys = section === "issues" ? shownIssues.map((i) => `i${i.number}`) : section === "prs" ? shownPrs.map((p) => `p${p.number}`) : shownRuns.map((r) => `r${r.id}`)
  const nav = useRef<typeof keyNav.graph>(undefined)
  // Which of an item's rows was clicked, when it is in several groups; null when stepped to.
  const pickedIn = useRef<string | null>(null)
  const open = (group: string | null, pick: () => void) => () => {
    pickedIn.current = group
    pick()
  }
  // Gone with the list; only if no other view has taken the keys since.
  useEffect(() => () => void (keyNav.graph === nav.current && (keyNav.graph = undefined)), [])
  keyNav.graph = nav.current = (dir) => {
    if (!keys.length) return
    pickedIn.current = null
    const at = current ? keys.indexOf(current) : -1
    const next = keys[at < 0 ? (dir > 0 ? 0 : keys.length - 1) : Math.min(keys.length - 1, Math.max(0, at + dir))]
    if (next === current) return
    const n = Number(next.slice(1))
    if (section === "issues") ui.set({ issue: n })
    else if (section === "actions") ui.set({ run: n })
    // Opening a pull request reads it and may fetch its commits: only on → / Enter.
    else ui.set({ prCursor: n })
  }
  // Another view or grouping is another list: start at its top.
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0
  }, [shape.view, shape.group])
  useEffect(() => {
    const rows = current ? [...(box.current?.querySelectorAll<HTMLElement>(`[data-row="${current}"]`) ?? [])] : []
    // An item in two groups: the row clicked stays put; stepped to, its first row.
    const row = rows.find((r) => pickedIn.current !== null && r.dataset.group === pickedIn.current) ?? rows[0]
    if (!row) return
    row.scrollIntoView({ block: "nearest" })
    // A row clicked before keeps focus: move it along, or its ring sits on the old row.
    if (box.current?.contains(document.activeElement) && !rows.some((r) => r === document.activeElement)) row.focus({ preventScroll: true })
  }, [current])

  const facetList = withSetFacets(
    section === "issues" ? issueFacets(issueItems, labelList, viewer) : section === "prs" ? prFacets(prItems, labelList, view.prState, viewer) : runFacets(runItems, viewer),
    facets,
  )
  const treeOf = (pr: PullRequest) => (pr.isCrossRepository ? null : (overview.trees.find((w) => w.branch === pr.headRefName)?.path ?? null))
  const fold = { folded: isFolded, onFold: toggleFold }
  // The row stays one line: when it doesn't fit, facets go into 「筛选」 one by one (measured, like
  // the title row), then the view's name goes (its icon stays), and past that it is cut at its end.
  const bar = useRef<HTMLDivElement>(null)
  const barFit = useFitLevel(bar, 4, [projectId, section, shape.view, filtering, facetList.map((f) => `${f.key}=${(facets[f.key] ?? []).join(",")}`).join("&")].join("|"))

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={bar} className="shrink-0 overflow-hidden border-b">
        <FilterBar active={filtering} onClear={clear} className="mb-0 min-h-8 flex-nowrap gap-1.5 py-0.5 pl-3 pr-2 [&>*]:shrink-0">
          <ViewMenu
            projectId={projectId}
            section={section}
            viewer={viewer}
            shape={stored}
            groupings={groupings}
            count={count}
            onPick={pick}
            onShape={(change) => setView((now) => shapePatch(now, section, { ...shapeOf(now, section), ...change }))}
            onLabelGroups={section === "actions" ? undefined : () => setEditingGroups(true)}
            compact={barFit >= 4}
          />
          <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border" />
          {section !== "actions" && (
            <>
              <StateSwitch projectId={projectId} section={section} />
              <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border" />
            </>
          )}
          <FacetFilter facets={facetList} value={facets} onValueChange={setFacets} max={Math.max(1, 4 - barFit)} />
        </FilterBar>
      </div>
      {editingGroups && <LabelGroupsDialog projectId={projectId} onClose={() => setEditingGroups(false)} />}
      {/* Grouped: a row scrolled to stops under its group's header, not behind it. */}
      <div ref={box} className={cn("min-h-0 flex-1 overflow-y-auto p-1", shape.group && "scroll-pt-7")}>
        {section === "issues" && (
          <ListState q={issues} data={issues.data} noun="issues" filtering={filtering} shown={issueList.length} onClear={clear} jump={asked !== null && !issueItems.some((i) => i.number === asked) ? { n: asked, go: () => pickIssue(asked) } : null}>
            <Grouped
              groups={issueGroups}
              items={issueList}
              itemKey={(i) => i.number}
              {...fold}
              row={(i, group) => (
                <LabeledRow projectId={projectId} row={`i${i.number}`} group={group} item={i} pr={false} labeling={labeling} onLabeling={setLabeling}>
                  <IssueRow issue={i} labels={rowLabels(i.labels, scheme, hide)} current={issue === i.number} onOpen={open(group, () => pickIssue(i.number))} data-group={group ?? undefined} />
                </LabeledRow>
              )}
            />
            {issues.data && issues.data.total > issues.data.items.length && <More shown={issues.data.items.length} total={issues.data.total} url={`${webUrl}/issues?q=${encodeURIComponent(view.issueState === "all" ? "is:issue" : `is:issue is:${view.issueState}`)}`} />}
          </ListState>
        )}
        {section === "prs" && (
          <ListState q={prs} data={prs.data} noun="prs" filtering={filtering} shown={prList.length} onClear={clear} jump={asked !== null && !prItems.some((p) => p.number === asked) ? { n: asked, go: () => pickPr(asked) } : null}>
            <Grouped
              groups={prGroups}
              items={prList}
              itemKey={(p) => p.number}
              {...fold}
              row={(p, group) => (
                <LabeledRow projectId={projectId} row={`p${p.number}`} group={group} item={p} pr labeling={labeling} onLabeling={setLabeling}>
                  <PrRow pr={p} labels={rowLabels(p.labels, scheme, hide)} current={prRow === p.number} tree={treeOf(p)} onOpen={open(group, () => pickPr(p.number))} data-group={group ?? undefined} />
                </LabeledRow>
              )}
            />
            {view.prState !== "open" && prs.data?.state === "ok" && <More shown={prs.data.items.length} total={null} url={`${webUrl}/pulls?q=${encodeURIComponent(view.prState === "closed" ? "is:pr is:closed is:unmerged" : view.prState === "all" ? "is:pr" : "is:pr is:merged")}`} />}
          </ListState>
        )}
        {section === "actions" && (
          <>
            {red.length > 0 && !filtering && (
              <Callout tone="danger" className="m-1 mb-2">
                {tp("{workflows} is failing on {trunk}.", "{workflows} are failing on {trunk}.", red.length, { workflows: red.map((r) => r.workflow).join(", "), trunk: trunkName ?? "" })}{" "}
                <button className="font-medium underline underline-offset-2" onClick={() => ui.set({ run: red[0].id, diffOpen: true })}>
                  {t("See the latest failure")}
                </button>
              </Callout>
            )}
            <ListState q={runs} data={runs.data} noun="runs" filtering={filtering} shown={runList.length} onClear={clear}>
              <Grouped
                groups={runGroups}
                items={runList}
                itemKey={(r) => r.id}
                {...fold}
                row={(r, group) => <RunRow run={r} grouped={group !== null} current={run === r.id} onOpen={open(group, () => pickRun(r.id))} data-group={group ?? undefined} />}
              />
              {runs.data && runs.data.total > runs.data.items.length && <More shown={runs.data.items.length} total={runs.data.total} url={`${webUrl}/actions`} />}
            </ListState>
          </>
        )}
      </div>
    </div>
  )
}

/** A list as is, or in groups under headers that fold; an item in two groups shows in both. */
function Grouped<T>({
  groups,
  items,
  itemKey,
  row,
  folded,
  onFold,
}: {
  groups: Group<T>[] | null
  items: T[]
  itemKey: (it: T) => number
  row: (it: T, group: string | null) => React.ReactNode
  folded: (value: string) => boolean
  onFold: (value: string) => void
}) {
  if (!groups)
    return (
      <ul>
        {items.map((it) => (
          <li key={itemKey(it)}>{row(it, null)}</li>
        ))}
      </ul>
    )
  return (
    <>
      {groups.map((g) => {
        const closed = folded(g.value)
        return (
          <section key={g.value} aria-label={g.label}>
            <GroupHeader group={g} folded={closed} onToggle={() => onFold(g.value)} />
            {!closed && (
              <ul>
                {g.items.map((it) => (
                  <li key={itemKey(it)}>{row(it, g.value)}</li>
                ))}
              </ul>
            )}
          </section>
        )
      })}
    </>
  )
}

/** A group's header: stays at the top while its rows scroll under it (over the list's padding too); a click folds it. */
function GroupHeader({ group, folded, onToggle }: { group: Group<unknown>; folded: boolean; onToggle: () => void }) {
  return (
    <h3 className="sticky -top-1 z-(--z-sticky) bg-background">
      <button
        aria-expanded={!folded}
        onClick={onToggle}
        className="flex h-7 w-full items-center gap-1.5 rounded-sm pl-4 pr-2 text-left text-small font-medium text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:bg-accent"
      >
        <ChevronRight className={cn("size-3.5 shrink-0 text-faint-foreground transition-transform duration-(--duration-fast)", !folded && "rotate-90")} />
        {/* design-allow: a label's own colour from GitHub, as data */}
        {group.color && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `#${group.color}` }} />}
        <span className="min-w-0 truncate">{group.label}</span>
        <span className="shrink-0 tabular font-normal text-faint-foreground">{group.items.length}</span>
      </button>
    </h3>
  )
}

// ---------- facets ----------

const person = (login: string, viewer: string | null) => (login === viewer ? { value: ME, label: t("Me ({login})", { login }) } : { value: login, label: login })

/** Me first, then everyone else by how often they occur. */
function people(logins: string[], viewer: string | null) {
  const list = byFrequency(logins).filter((l) => l !== viewer)
  return [...(viewer ? [{ value: ME, label: t("Me ({login})", { login: viewer }) }] : []), ...list.map((l) => person(l, viewer))]
}

/** The label facets as filters; each but the plain 「标签」 one can also pick 「无」, none of its labels. */
function labelFacetList(facets: LabelFacet[]): Facet[] {
  return facets.map((f) => ({
    key: f.key,
    label: facetName(f),
    kind: "multi" as const,
    // In the "area" facet, `area:api` reads "api".
    options: [...f.labels.map((l) => ({ value: l.name, label: f.prefix ? unprefixed(l.name) : l.name })), ...(f.key === "label:other" ? [] : [{ value: NOBODY, label: t("None") }])],
  }))
}

function issueFacets(items: Issue[], labels: LabelFacet[], viewer: string | null): Facet[] {
  return [
    ...labelFacetList(labels),
    { key: "assignee", label: t("Assignee"), kind: "single", options: [...people(items.flatMap((i) => i.assignees), viewer), { value: NOBODY, label: t("Nobody") }] },
    { key: "linked", label: t("Has a pull request"), kind: "boolean" },
    { key: "author", label: t("Author"), kind: "single", options: people(items.map((i) => i.author), viewer) },
  ]
}

function prFacets(items: PullRequest[], labels: LabelFacet[], state: GitHubView["prState"], viewer: string | null): Facet[] {
  return [
    {
      key: "review",
      label: t("Review"),
      kind: "single",
      options: [
        ...(viewer ? [{ value: "requested", label: t("Waiting for my review") }, { value: "mine", label: t("Opened by me") }] : []),
        { value: "reviewRequired", label: t("Review required") },
        { value: "approved", label: t("Approved") },
        { value: "changesRequested", label: t("Changes requested") },
        { value: "draft", label: t("Draft") },
      ],
    },
    // Done pull requests are read without their checks.
    ...(state === "open"
      ? [{ key: "ci", label: t("Checks"), kind: "single" as const, options: [{ value: "failing", label: t("Failing") }, { value: "running", label: t("Running") }, { value: "passing", label: t("Passing") }] }]
      : []),
    ...labelFacetList(labels),
    { key: "author", label: t("Author"), kind: "single", options: people(items.map((p) => p.author), viewer) },
  ]
}

function runFacets(items: WorkflowRun[], viewer: string | null): Facet[] {
  const one = (values: (string | null)[]) => byFrequency(values).map((v) => ({ value: v, label: v }))
  return [
    {
      key: "result",
      label: t("Result"),
      kind: "single",
      options: [
        { value: "failure", label: t("Failed") },
        { value: "running", label: t("Running") },
        { value: "success", label: t("Passed") },
        { value: "cancelled", label: t("Cancelled") },
        { value: "skipped", label: t("Skipped") },
      ],
    },
    { key: "workflow", label: t("Workflow"), kind: "multi", options: one(items.map((r) => r.workflow)) },
    { key: "branch", label: t("Branch"), kind: "single", options: one(items.map((r) => r.branch)) },
    { key: "event", label: t("Event"), kind: "single", options: one(items.map((r) => r.event)) },
    { key: "actor", label: t("Triggered by"), kind: "single", options: people(items.map((r) => r.actor ?? ""), viewer) },
  ]
}

/**
 * A facet that is set always shows, even when the list no longer has its options (another state,
 * a label that's gone, a label group deleted): nothing filters the list unseen.
 */
function withSetFacets(facets: Facet[], value: Facets): Facet[] {
  const named = (v: string) => ({ value: v, label: v === NOBODY ? t("None") : v })
  const out = facets.map((f) => {
    const set = value[f.key] ?? []
    if (f.kind === "boolean" || !set.length) return f
    const missing = set.filter((v) => !f.options.some((o) => o.value === v))
    return missing.length ? { ...f, options: [...f.options, ...missing.map(named)] } : f
  })
  for (const [key, set] of Object.entries(value)) {
    if (!set?.length || out.some((f) => f.key === key)) continue
    out.push({ key, label: key.startsWith("label:") ? key.slice(6) : key.startsWith("group:") ? t("Labels") : key, kind: "multi", options: set.map(named) })
  }
  return out
}

// ---------- list states ----------

function ListState({
  q,
  data,
  noun,
  filtering,
  shown,
  onClear,
  jump,
  children,
}: {
  q: { isError: boolean; error: unknown; refetch: () => unknown; isFetching: boolean }
  data: { state: string; message: string | null; items: unknown[] } | undefined
  noun: "issues" | "prs" | "runs"
  filtering: boolean
  shown: number
  onClear: () => void
  /** The filter is a number the list doesn't hold (older, or in another state): open it by its number. */
  jump?: { n: number; go: () => void } | null
  children: React.ReactNode
}) {
  const slow = useDelayedFlag(!data && !q.isError)
  const retry = () => void q.refetch()
  if (!data) {
    if (q.isError) return <StateView size="sm" kind="error" description={q.error instanceof Error ? q.error.message : String(q.error)} onRetry={retry} />
    return slow ? <ListSkeleton /> : null
  }
  if (data.state === "noGh")
    return <Setup text={t("Install the GitHub CLI to see this project's GitHub here:")} command="brew install gh" onRetry={retry} busy={q.isFetching} />
  if (data.state === "noAuth") return <Setup text={t("Log in to the GitHub CLI in a terminal, then try again:")} command="gh auth login" onRetry={retry} busy={q.isFetching} />
  if (data.state === "disabled") return <StateView size="sm" kind="empty" icon={<CircleSlash />} title={t("Issues are turned off for this repository")} />
  if (data.state !== "ok") return <StateView size="sm" kind="error" description={data.message ?? undefined} onRetry={retry} />
  if (jump && shown === 0)
    return (
      <StateView
        size="sm"
        kind="no-match"
        description={t("#{n} isn't in this list.", { n: jump.n })}
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={jump.go}>
              {t("Open #{n}", { n: jump.n })}
            </Button>
            <Button size="sm" variant="ghost" onClick={onClear}>
              {t("Clear filters")}
            </Button>
          </div>
        }
      />
    )
  if (data.items.length === 0) {
    const title = noun === "issues" ? t("No issues here") : noun === "prs" ? t("No pull requests here") : t("No workflow runs yet")
    return <StateView size="sm" kind="empty" title={title} />
  }
  if (shown === 0 && filtering) return <StateView size="sm" kind="no-match" onClearFilters={onClear} />
  return <>{children}</>
}

function Setup({ text, command, onRetry, busy }: { text: string; command: string; onRetry: () => void; busy: boolean }) {
  return (
    <div className="py-10 text-center text-body text-muted-foreground">
      {text}
      <code className="mx-auto mt-2 block w-fit rounded-xs bg-muted px-1.5 py-0.5 font-mono text-small text-foreground">{command}</code>
      <Button size="sm" variant="secondary" className="mt-4" onClick={onRetry} loading={busy}>
        <RefreshCw />
        {t("Try again")}
      </Button>
    </div>
  )
}

function ListSkeleton() {
  return (
    <div aria-busy aria-label={t("Loading")} className="space-y-4 py-2">
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex gap-2.5 px-2">
          <Skeleton className="size-4 rounded-full" />
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-3.5 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Under a list that holds only the latest ones. */
function More({ shown, total, url }: { shown: number; total: number | null; url: string }) {
  return (
    <p className="flex items-center gap-2 border-t pt-3 text-small text-muted-foreground">
      {total === null ? t("Only the latest {n} are listed here.", { n: shown }) : t("The latest {n} of {total} are listed here.", { n: shown, total })}
      <Button size="sm" variant="ghost" onClick={() => openLink(url)}>
        <ExternalLink />
        {t("See all on GitHub")}
      </Button>
    </p>
  )
}

// ---------- rows ----------

// The icon in the same column as the sections and the second row's first button (20px in).
export const rowClass = (current?: boolean) =>
  cn("flex w-full items-start gap-2.5 rounded-sm py-1 pl-4 pr-2 text-left hover:bg-accent focus-visible:bg-accent", current && "bg-selected hover:bg-selected")

function IssueIcon({ issue, className }: { issue: Pick<Issue, "state" | "stateReason">; className?: string }) {
  const c = cn("size-4 shrink-0", className)
  if (issue.state === "open") return <CircleDot aria-label={t("Open")} className={cn(c, "text-success")} />
  if (issue.stateReason === "notPlanned" || issue.stateReason === "duplicate") return <CircleSlash aria-label={t("Closed as not planned")} className={cn(c, "text-faint-foreground")} />
  return <CircleCheck aria-label={t("Closed as completed")} className={cn(c, "text-primary")} />
}

/**
 * An issue's or a pull request's row with its menu (标签…, 在 GitHub 打开, 关闭 / 重新打开), and the label picker
 * that L or the menu opens under it.
 */
function LabeledRow({
  projectId,
  row,
  group,
  item,
  pr,
  labeling,
  onLabeling,
  children,
}: {
  projectId: string
  row: string
  /** The group the row is under, when the list is grouped (an item can be in several). */
  group: string | null
  item: Stateful & { labels: Label[]; url: string }
  /** A pull request's row, else an issue's. */
  pr: boolean
  labeling: { n: number; group: string | null } | null
  onLabeling: (n: number | null, group: string | null) => void
  children: React.ReactElement
}) {
  // Picking 「标签…」: the menu mustn't take focus back to the row, the picker has it.
  const toPicker = useRef(false)
  const n = item.number
  // The row places the picker; found when it opens, so the row itself stays as it is.
  const anchor = useMemo(() => ({ get current() { return document.querySelector<HTMLElement>(`[data-row="${row}"]${group === null ? "" : `[data-group="${CSS.escape(group)}"]`}`) } }), [row, group])
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
      {labeling?.n === n && labeling.group === group && (
        <LabelPicker projectId={projectId} number={n} labels={item.labels} open onOpenChange={(open) => onLabeling(open ? n : null, group)} anchor={anchor} onClosed={() => anchor.current?.focus()} />
      )}
      <ContextMenuContent
        onCloseAutoFocus={(e) => {
          if (!toPicker.current) return
          e.preventDefault()
          toPicker.current = false
        }}
      >
        <ContextMenuItem
          onSelect={() => {
            toPicker.current = true
            onLabeling(n, group)
          }}
        >
          <Tag />
          {t("Labels…")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => openLink(item.url)}>
          <ExternalLink />
          {t("Open on GitHub")}
        </ContextMenuItem>
        <StateMenuItems projectId={projectId} pr={pr} item={item} />
      </ContextMenuContent>
    </ContextMenu>
  )
}

/** How many labels a list row shows before 「+N」. */
const ROW_LABELS = 3

/** A list row's labels, after what the item is: the first few, the rest as 「+N」 named on hover. */
function RowLabels({ labels }: { labels: Label[] }) {
  if (!labels.length) return null
  const rest = labels.slice(ROW_LABELS)
  return (
    <span className="flex min-w-0 shrink-[2] items-center gap-1 overflow-hidden">
      {labels.slice(0, ROW_LABELS).map((l) => (
        <LabelChip key={l.name} label={l} compact />
      ))}
      {rest.length > 0 && (
        <span title={rest.map((l) => l.name).join(", ")} className="shrink-0 tabular">
          +{rest.length}
        </span>
      )}
    </span>
  )
}

/**
 * One row of the issues, pull requests or runs, all laid out alike in two lines: the title and when,
 * then what it is (number, people, branch, labels) and, on the right, its state (comments, checks,
 * how long it took). A host app's section lays its rows out with it too (not promised by src/ext.ts).
 */
export function ListRow({
  id,
  current,
  onOpen,
  icon,
  title,
  time,
  meta,
  status,
  ...rest
}: RowProps & {
  id: string
  current: boolean
  onOpen: () => void
  icon: React.ReactNode
  title: string
  time: number | null
  meta: React.ReactNode
  status?: React.ReactNode
}) {
  return (
    <button {...rest} data-row={id} onClick={onOpen} aria-current={current || undefined} className={rowClass(current)}>
      <span className="mt-0.5 flex shrink-0">{icon}</span>
      <span className="min-w-0 flex-1 overflow-hidden">
        <span className="flex items-baseline gap-3">
          <span title={title} className="min-w-0 flex-1 truncate text-body font-medium leading-5">
            {title}
          </span>
          {time !== null && (
            <span title={dateTime(time)} className="shrink-0 text-caption text-faint-foreground">
              {relativeTime(time)}
            </span>
          )}
        </span>
        <span className="mt-0.5 flex h-[18px] items-center gap-3 text-caption text-faint-foreground">
          <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap">{meta}</span>
          {status && <span className="flex shrink-0 items-center gap-2.5">{status}</span>}
        </span>
      </span>
    </button>
  )
}

/** What a menu trigger around a row hands it (its handlers, ref and state), passed on to the button. */
export type RowProps = Omit<React.ComponentProps<"button">, "onClick" | "className" | "title">

function IssueRow({ issue: i, labels = i.labels, current, onOpen, ...rest }: RowProps & { issue: Issue; labels?: Label[]; current: boolean; onOpen: () => void }) {
  const prs = activePrs(i)
  return (
    <ListRow
      {...rest}
      id={`i${i.number}`}
      current={current}
      onOpen={onOpen}
      icon={<IssueIcon issue={i} />}
      title={i.title}
      time={i.updatedAt}
      meta={
        <>
          <span className="shrink-0 font-mono">#{i.number}</span>
          <span className="shrink-0">{i.author}</span>
          {i.milestone && <span className="min-w-0 truncate">· {i.milestone}</span>}
          <RowLabels labels={labels} />
        </>
      }
      status={
        <>
          {prs.length > 0 && (
            <span className="inline-flex items-center gap-0.5" aria-label={t("Pull request #{n}", { n: prs[0].number })}>
              <GitPullRequest className={cn("size-3.5", prs[0].state === "merged" ? "text-primary" : "text-success")} />
              {prs[0].number}
            </span>
          )}
          {i.assignees.length > 0 && <span className="max-w-[120px] truncate">{i.assignees.join(", ")}</span>}
          {i.comments > 0 && (
            <span className="inline-flex items-center gap-0.5 tabular" aria-label={tp("{n} comment", "{n} comments", i.comments)}>
              <MessageSquare className="size-3.5" />
              {i.comments}
            </span>
          )}
        </>
      }
    />
  )
}

function PrRow({ pr, labels = pr.labels, current, tree, onOpen, ...rest }: RowProps & { pr: PullRequest; labels?: Label[]; current: boolean; tree: string | null; onOpen: () => void }) {
  const when = pr.state === "merged" ? pr.mergedAt : pr.state === "closed" ? pr.closedAt : pr.updatedAt
  return (
    <ListRow
      {...rest}
      id={`p${pr.number}`}
      current={current}
      onOpen={onOpen}
      icon={<PrStateIcon pr={pr} />}
      title={pr.title}
      time={when ?? null}
      meta={
        <>
          <span className="shrink-0 font-mono">#{pr.number}</span>
          <span className="shrink-0">{pr.author}</span>
          <span className="min-w-0 truncate font-mono">
            {headLabel(pr)} → {pr.baseRefName}
          </span>
          <RowLabels labels={labels} />
        </>
      }
      status={
        <>
          {tree && (
            <Tooltip content={t("Checked out in {path}", { path: tildify(tree) })}>
              <FolderGit2 aria-label={t("Checked out in {path}", { path: tildify(tree) })} className="size-3.5 shrink-0 text-muted-foreground" />
            </Tooltip>
          )}
          {pr.isDraft && <span>{t("Draft")}</span>}
          {pr.reviewDecision === "approved" && <span className="text-success">{t("Approved")}</span>}
          {pr.reviewDecision === "changesRequested" && <span className="text-warning">{t("Changes requested")}</span>}
          <ChecksIcon checks={pr.checks} />
          <Stat pr={pr} />
        </>
      }
    />
  )
}

function StateIcon({ state, className }: { state: CheckState; className?: string }) {
  const s = STATE_ICON[state]
  return <s.icon aria-label={stateLabel(state)} className={cn("size-4 shrink-0", s.tone, state === "pending" && "animate-pulse", className)} />
}

/** "Queued", "Waiting" or "Running" while it isn't done; the result once it is. */
const runStatusLabel = (r: { status: WorkflowRun["status"]; state: CheckState }) =>
  r.status === "queued" ? t("Queued") : r.status === "waiting" ? t("Waiting") : stateLabel(r.state)

/** `grouped`: under its workflow's header, which names the workflow. */
function RunRow({ run: r, grouped, current, onOpen, ...rest }: RowProps & { run: WorkflowRun; grouped?: boolean; current: boolean; onOpen: () => void }) {
  const secs = took(r.startedAt, r.status === "completed" ? r.updatedAt : null, r.status !== "completed")
  return (
    <ListRow
      {...rest}
      id={`r${r.id}`}
      current={current}
      onOpen={onOpen}
      icon={<StateIcon state={r.state} />}
      title={r.title || r.workflow}
      time={r.createdAt ?? null}
      meta={
        <>
          {/* Without a title of its own the run is named after its workflow, already on top. */}
          {r.title && !grouped && <span className="shrink-0 text-muted-foreground">{r.workflow}</span>}
          <span className="shrink-0 font-mono">#{r.number}</span>
          {r.branch && <span className="min-w-0 truncate font-mono">{r.branch}</span>}
          <span className="shrink-0">{r.event}</span>
          {r.actor && <span className="shrink-0">{r.actor}</span>}
        </>
      }
      status={secs !== null && <span className="tabular">{duration(secs)}</span>}
    />
  )
}

// ---------- details ----------

function DetailSkeleton() {
  const show = useDelayedFlag(true)
  if (!show) return null
  return (
    <div aria-busy aria-label={t("Loading")} className="space-y-3">
      <Skeleton className="h-3.5 w-1/2" />
      <Skeleton className="h-3 w-1/3" />
      <Skeleton className="h-3 w-full" />
      <Skeleton className="h-3 w-11/12" />
      <Skeleton className="h-3 w-4/5" />
    </div>
  )
}

function IssueFacts({ projectId, issue: i }: { projectId: string; issue: Issue }) {
  const stateText =
    i.state === "open" ? t("Open") : i.stateReason === "notPlanned" ? t("Closed as not planned") : i.stateReason === "duplicate" ? t("Closed as a duplicate") : t("Closed as completed")
  return (
    <DetailList
      items={[
        {
          label: t("State"),
          value: (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Badge tone={i.state === "open" ? "success" : "neutral"}>
                <IssueIcon issue={i} />
                {stateText}
              </Badge>
              <span className="text-small text-muted-foreground">
                {t("Opened by {author}", { author: i.author })}
                {i.createdAt ? ` · ${dateTime(i.createdAt)}` : ""}
              </span>
              <StateButton projectId={projectId} pr={false} item={i} className="-my-1" />
            </span>
          ),
        },
        {
          label: t("Labels"),
          value: (
            <span className="flex flex-wrap items-center gap-1">
              {i.labels.length ? <Labels labels={i.labels} /> : <span className="text-muted-foreground">{t("None")}</span>}
              <EditLabels projectId={projectId} number={i.number} labels={i.labels} />
            </span>
          ),
        },
        { label: t("Assignees"), value: i.assignees.length ? i.assignees.join(", ") : <span className="text-muted-foreground">{t("Nobody")}</span> },
        ...(i.milestone ? [{ label: t("Milestone"), value: i.milestone }] : []),
        ...(i.linkedPrs.length
          ? [
              {
                label: t("Pull requests"),
                value: (
                  <span className="flex flex-col items-start gap-0.5">
                    {i.linkedPrs.map((p) => (
                      <PrLink key={p.url || p.number} n={p.number} title={p.title} state={p.state} draft={p.isDraft} url={p.url} />
                    ))}
                  </span>
                ),
              },
            ]
          : []),
      ]}
    />
  )
}

/** A pull request linked from an issue or a run: this repository's open in the PR section, another's in the browser. */
function PrLink({ n, title, state, draft, url }: { n: number; title?: string; state?: "open" | "merged" | "closed"; draft?: boolean; url?: string }) {
  const webUrl = useOverview(useStore(ui, (s) => s.projectId)).data?.webUrl
  const elsewhere = !!url && (!webUrl || !inRepo(url, webUrl, "pull/"))
  const tone = state === "merged" ? "text-primary" : state === "closed" ? "text-destructive" : draft ? "text-faint-foreground" : "text-success"
  return (
    <Tooltip content={elsewhere ? t("Open PR #{n} in the browser", { n }) : t("See PR #{n} here", { n, name: appName() })}>
      <button
        onClick={() => (elsewhere ? openLink(url!) : showPr(n))}
        className="-mx-1 inline-flex max-w-full items-center gap-1.5 rounded-xs px-1 text-left hover:bg-accent"
      >
        <GitPullRequest className={cn("size-3.5 shrink-0", tone)} />
        <span className="font-mono text-muted-foreground">{elsewhere && url ? url.replace(/^https:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/(\d+).*$/, "$1#$2") : `#${n}`}</span>
        {title && <span className="truncate">{title}</span>}
        {elsewhere && <ExternalLink className="size-3 shrink-0 text-faint-foreground" />}
      </button>
    </Tooltip>
  )
}

/**
 * "Copy as task". A host app's own buttons for the same thing (src/ext.ts `taskActions`, none in
 * Retrace itself) come first, and Copy as task steps back to a quieter button after them.
 */
function TaskButton({ value, hint, disabled, thing }: { value: string; hint: string; disabled?: boolean; thing: TaskThing }) {
  const hosted = !!extensions().taskActions?.length
  return (
    <div className="flex items-center gap-3">
      <TaskActions thing={thing} />
      <CopyButton value={value} label={t("Copy as task")} disabled={disabled} variant={hosted ? "ghost" : undefined} />
      <span className="text-caption text-muted-foreground">{hint}</span>
    </div>
  )
}

function IssueText({ detail: d, md }: { detail: IssueDetail; md: (text: string) => React.ReactNode }) {
  return (
    <>
      <section data-excerpt="body" className="border-t pt-4 text-body">
        {d.body.trim() ? md(d.body) : <p className="text-muted-foreground">{t("No description.")}</p>}
      </section>
      {d.comments.length > 0 && (
        <section className="space-y-5 border-t pt-4">
          <h3 className="text-small font-medium text-muted-foreground">
            {tp("{n} comment", "{n} comments", d.issue.comments)}
            {d.moreComments && ` · ${t("the latest {n} shown", { n: d.comments.length })}`}
          </h3>
          {d.comments.map((c, i) => (
            <article key={`${c.url}-${i}`} data-excerpt="comment" data-excerpt-url={c.url} data-excerpt-author={c.author} className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-small">
                <span className="font-medium">{c.author}</span>
                {c.at && <span className="text-faint-foreground" title={dateTime(c.at)}>{ago(c.at)}</span>}
              </div>
              <div className="text-body">{md(c.body)}</div>
            </article>
          ))}
        </section>
      )}
    </>
  )
}

// ---------- details, where a commit's diff shows ----------

function Hint({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center px-6 text-center text-small text-faint-foreground">{children}</div>
}

/** The detail area in the Issues section: the picked issue, its text and its comments. */
export function IssuePane({ close }: { close: React.ReactNode }) {
  const projectId = useStore(ui, (s) => s.projectId)
  const n = useStore(ui, (s) => s.issue)
  const ov = useOverview(projectId).data
  const { view } = useGitHubView(projectId)
  // The listed one shows at once; its text and comments come with its own read.
  const listed = useIssues(projectId, view.issueState, false).data
  const q = useIssue(projectId, n)
  const issue = q.data?.issue ?? listed?.items.find((i) => i.number === n)
  const repo = ov?.webUrl ? repoName(ov.webUrl) : ""
  const target: Target | null = ov?.trunk?.tip ? { kind: "commit", hash: ov.trunk.tip } : null
  const md = (text: string) =>
    projectId && target ? (
      <Suspense fallback={<Skeleton className="h-3 w-1/2" />}>
        <Markdown compact remoteImages text={text} path="" projectId={projectId} target={target} />
      </Suspense>
    ) : (
      <p className="whitespace-pre-wrap">{text}</p>
    )
  return (
    <section className="flex h-full min-w-0 flex-col">
      <PanelHeader className="gap-1">
        <span className="min-w-0 flex-1 truncate text-caption text-faint-foreground">{n !== null ? t("Issue #{n}", { n }) : t("Issues")}</span>
        {issue && (
          <IconButton label={t("Open on GitHub")} size="icon-sm" onClick={() => openLink(issue.url)}>
            <ExternalLink />
          </IconButton>
        )}
        {close}
      </PanelHeader>
      {n === null ? (
        <Hint>{t("Pick an issue")}</Hint>
      ) : (
        <div data-gallery className="selectable min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {issue && (
            <h2 className="text-heading font-semibold [overflow-wrap:anywhere]">
              {issue.title} <span className="font-normal text-faint-foreground">#{issue.number}</span>
            </h2>
          )}
          {issue && projectId && <IssueFacts key={`${projectId}:${issue.number}`} projectId={projectId} issue={issue} />}
          {q.data && (
            <TaskButton
              value={issueTask(repo, q.data)}
              hint={t("Title, link, text and every comment, for Claude Code or Codex.")}
              thing={{ issue: { number: q.data.issue.number, title: q.data.issue.title, url: q.data.issue.url } }}
            />
          )}
          {q.isError ? (
            <StateView size="sm" kind="error" description={q.error instanceof Error ? q.error.message : String(q.error)} onRetry={() => q.refetch()} />
          ) : !q.data ? (
            <DetailSkeleton />
          ) : (
            <IssueText detail={q.data} md={md} />
          )}
        </div>
      )}
    </section>
  )
}

/** The detail area in the Actions section: the picked run, its jobs and steps, and the end of each failed job's log. */
export function RunPane({ close }: { close: React.ReactNode }) {
  const projectId = useStore(ui, (s) => s.projectId)
  const id = useStore(ui, (s) => s.run)
  const ov = useOverview(projectId).data
  const listed = useRuns(projectId, false, false).data
  const trunkRuns = useTrunkRuns(projectId, false).data
  const q = useRunDetail(projectId, id)
  const run = q.data?.run ?? listed?.items.find((r) => r.id === id) ?? trunkRuns?.items.find((r) => r.id === id)
  const repo = ov?.webUrl ? repoName(ov.webUrl) : ""
  // The first few failed jobs' logs are read as soon as the run is (the task text carries them); a
  // big matrix's others when opened, and once read they're in the task too. Each is a gh call of up
  // to 20 MB.
  const failed = useMemo(() => q.data?.jobs.filter((j) => j.state === "failure") ?? [], [q.data])
  const eager = failed.slice(0, EAGER_LOGS)
  const logs = useQueries({
    queries: failed.map((j, i) => ({ queryKey: ["jobLog", projectId, j.id], queryFn: () => api.jobLog(projectId!, j.id), staleTime: Infinity, retry: false, enabled: !!projectId && i < EAGER_LOGS })),
  })
  const logOf: Record<number, JobLog | undefined> = {}
  failed.forEach((j, i) => (logOf[j.id] = logs[i]?.data))
  const logsReading = logs.some((l, i) => i < EAGER_LOGS && l.isPending)
  const secs = run ? took(run.startedAt, run.status === "completed" ? run.updatedAt : null, run.status !== "completed") : null

  return (
    <section className="flex h-full min-w-0 flex-col">
      <PanelHeader className="gap-1">
        <span className="min-w-0 flex-1 truncate text-caption text-faint-foreground">{run ? `${run.workflow} #${run.number}` : t("Actions")}</span>
        {run && (
          <IconButton label={t("Open on GitHub")} size="icon-sm" onClick={() => openLink(run.url)}>
            <ExternalLink />
          </IconButton>
        )}
        {close}
      </PanelHeader>
      {id === null || !projectId ? (
        <Hint>{t("Pick a run")}</Hint>
      ) : (
        <div className="selectable min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3">
          {run && (
            <h2 className="flex items-start gap-2 text-heading font-semibold [overflow-wrap:anywhere]">
              <StateIcon state={run.state} className="mt-1" />
              <span className="min-w-0">
                {/* A scheduled run's title is the workflow's name: once is enough. */}
                {run.title && run.title !== run.workflow ? (
                  <>
                    {run.title} <span className="font-normal text-faint-foreground">{run.workflow} #{run.number}</span>
                  </>
                ) : (
                  <>
                    {run.workflow} <span className="font-normal text-faint-foreground">#{run.number}</span>
                  </>
                )}
              </span>
            </h2>
          )}
          {run && (
            <DetailList
              items={[
                {
                  label: t("Result"),
                  value: (
                    <span className="inline-flex items-center gap-1.5">
                      {runStatusLabel(run)}
                      {run.attempt > 1 && <span className="text-small text-muted-foreground">· {t("attempt {n}", { n: run.attempt })}</span>}
                    </span>
                  ),
                },
                {
                  label: t("Commit"),
                  value: (
                    <span className="inline-flex min-w-0 flex-wrap items-center gap-x-1.5">
                      <span className="font-mono">{shortHash(run.sha)}</span>
                      {run.branch && <span className="font-mono text-muted-foreground">{run.branch}</span>}
                    </span>
                  ),
                },
                { label: t("Event"), value: `${run.event}${run.actor ? ` · ${run.actor}` : ""}` },
                ...(run.startedAt ? [{ label: t("Started"), value: `${dateTime(run.startedAt)}${secs !== null ? ` · ${duration(secs)}` : ""}` }] : []),
                ...(run.prs.length
                  ? [
                      {
                        label: t("Pull requests"),
                        value: (
                          <span className="flex flex-col items-start gap-0.5">
                            {run.prs.map((n) => (
                              <PrLink key={n} n={n} />
                            ))}
                          </span>
                        ),
                      },
                    ]
                  : []),
              ]}
            />
          )}
          {run?.state === "failure" && q.data && (
            <TaskButton
              value={runTask(repo, q.data, logOf)}
              disabled={logsReading}
              hint={logsReading ? t("Reading the failed jobs' logs…") : t("What failed and the end of each failed job's log, for Claude Code or Codex.")}
              thing={{ run: { id: run.id, number: run.number, title: run.title, workflow: run.workflow, url: run.url } }}
            />
          )}
          {q.isError ? (
            <StateView size="sm" kind="error" description={q.error instanceof Error ? q.error.message : String(q.error)} onRetry={() => q.refetch()} />
          ) : !q.data ? (
            <DetailSkeleton />
          ) : (
            <section className="space-y-1 border-t pt-4">
              <h3 className="mb-2 flex items-center gap-2 text-small font-medium text-muted-foreground">
                {tp("{n} job", "{n} jobs", q.data.jobs.length)}
                {q.isFetching && <Spinner className="size-3.5" label={t("Refreshing")} />}
              </h3>
              {q.data.jobs.length === 0 && <p className="text-body text-muted-foreground">{t("No jobs have started yet.")}</p>}
              {sortJobs(q.data.jobs).map((j) => (
                <JobItem key={j.id} projectId={projectId} job={j} eager={eager.includes(j)} />
              ))}
            </section>
          )}
        </div>
      )}
    </section>
  )
}

/** Failed first, then running, then the rest in their own order. */
function sortJobs(jobs: RunJob[]): RunJob[] {
  const rank = (j: RunJob) => (j.state === "failure" ? 0 : j.state === "pending" ? 1 : 2)
  return jobs.map((j, i) => ({ j, i })).sort((a, b) => rank(a.j) - rank(b.j) || a.i - b.i).map(({ j }) => j)
}

/** Failed jobs opened (and their logs read) at once; the rest of a big matrix waits to be opened. */
const EAGER_LOGS = 3

function JobItem({ projectId, job: j, eager }: { projectId: string; job: RunJob; eager: boolean }) {
  const failed = j.state === "failure"
  const [open, setOpen] = useState(eager)
  const secs = took(j.startedAt, j.completedAt, j.status !== "completed")
  return (
    <div className="rounded-md border">
      <div className="flex items-center gap-1 pr-1">
        <button aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-accent">
          <ChevronRight className={cn("size-3.5 shrink-0 text-faint-foreground transition-transform duration-(--duration-fast)", open && "rotate-90")} />
          <StateIcon state={j.state} />
          <span className="min-w-0 flex-1 truncate text-body font-medium">{j.name}</span>
          {secs !== null && <span className="shrink-0 text-caption tabular text-faint-foreground">{duration(secs)}</span>}
        </button>
        {j.url && (
          <IconButton label={t("Open on GitHub")} size="icon-sm" className="text-muted-foreground" onClick={() => openLink(j.url)}>
            <ExternalLink />
          </IconButton>
        )}
      </div>
      {open && (
        <div className="space-y-3 border-t px-2 py-2">
          <ol className="space-y-0.5">
            {j.steps.map((s) => {
              const took_ = took(s.startedAt, s.completedAt, s.state === "pending")
              return (
                <li key={s.number} className={cn("flex items-center gap-2 px-1 text-small", s.state === "failure" ? "font-medium text-foreground" : "text-muted-foreground")}>
                  <StateIcon state={s.state} className="size-3.5" />
                  <span className="min-w-0 flex-1 truncate">{s.name}</span>
                  {took_ !== null && <span className="shrink-0 text-caption tabular text-faint-foreground">{duration(took_)}</span>}
                </li>
              )
            })}
          </ol>
          {failed && j.status === "completed" && <FailedLog projectId={projectId} job={j.id} />}
        </div>
      )}
    </div>
  )
}

function FailedLog({ projectId, job }: { projectId: string; job: number }) {
  const q = useJobLog(projectId, job, true)
  const box = useRef<HTMLPreElement>(null)
  // The end is what matters: start there.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [q.data])
  if (q.isError) return <StateView size="sm" kind="error" title={t("Couldn't read the log")} description={q.error instanceof Error ? q.error.message : String(q.error)} onRetry={() => q.refetch()} />
  if (!q.data) return <Skeleton className="h-24 w-full" />
  const log = q.data
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-caption text-faint-foreground">
        <span className="min-w-0 flex-1 truncate">
          {log.step ? t("The end of “{step}”", { step: log.step }) : t("The end of the log")}
          {log.skipped > 0 && ` · ${tp("{n} line above", "{n} lines above", log.skipped)}`}
          {log.cut && ` · ${t("only the first 20 MB were read")}`}
        </span>
      </div>
      <pre ref={box} className="max-h-[50vh] overflow-auto rounded-sm bg-muted px-2.5 py-2 font-mono text-caption leading-relaxed">
        {log.lines.map((l, i) => (
          <div
            key={i}
            className={cn(
              "whitespace-pre-wrap [overflow-wrap:anywhere]",
              l.kind === "error" && "text-destructive",
              l.kind === "warning" && "text-warning",
              l.kind === "group" && "font-medium text-muted-foreground",
            )}
          >
            {l.text || " "}
          </div>
        ))}
      </pre>
    </div>
  )
}
