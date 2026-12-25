import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, FolderGit2, GitCompareArrows, HardDrive, History, MessageSquareText } from "lucide-react"
import { agentFile, agentGroups, agentLabel, lacksRootRules, type AgentGroup } from "@/lib/agent-files"
import { showFile, showFileChanges, showFileCommits } from "@/lib/commands"
import { tildify } from "@/lib/display"
import { keyNav } from "@/lib/keys"
import { addNote, placeNotes, quoteOf, type Note } from "@/lib/notes"
import { FILES_WIDTH, prefs, previewPrefs, savePrefs, ui, useStore } from "@/lib/store"
import { STATUS_LABEL, type VisibleRow } from "@/lib/tree"
import type { FileChange, Overview, Target } from "@/lib/types"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"
import { isArchived, useChanges, useFileContent, useFiles, type Tab } from "@/hooks/queries"
import { useProjectView } from "@/hooks/use-project-view"
import { Button, IconButton } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { ResizeHandle } from "@/components/ui/resize-handle"
import { Segmented } from "@/components/ui/segmented"
import { StateView } from "@/components/ui/state"
import { Tooltip } from "@/components/ui/tooltip"
import { InsidePanel, PanelHeader } from "@/components/layout/LayoutView"
import { FoldButton, ListSkeleton, README, StatusLetter, toggled, TreeRows, useFileNav, useFileTree, type FileItem } from "./ChangesPanel"
import { Hint, PathLabel, Pool, RenderedSwitch } from "./DiffPanel"
import type { NoteLayer } from "./NoteCard"
import { FileNotes, NotesBar, useNotes } from "./Notes"
import { FilePreview } from "./Preview"

/**
 * The Files section: a project's files as they are on disk, the tree on the left and the picked file
 * on the right. The files agents work by stand out in the tree and can be listed on their own, and
 * notes can be written on any file, to hand over or copy (`Notes.tsx`).
 */
export function FilesSection({ projectId, overview }: { projectId: string; overview: Overview }) {
  const { tabs, trunk } = useProjectView()
  // The main worktree and the ones still being worked on; a merged one has nothing the main one hasn't.
  const trees = tabs.filter((x) => x.tree && (x.tree.isMain || (!isArchived(x, trunk) && !x.tree.prunable && !x.status?.missing)))
  const picked = useStore(ui, (s) => s.filesTree[projectId])
  const tab = trees.find((x) => x.tree!.path === picked) ?? trees.find((x) => x.tree!.isMain) ?? trees[0]
  const tree = tab?.tree?.path ?? null
  // A bare repository has nothing on disk: the trunk's files.
  const hash = tree ? null : (trunk?.tip ?? null)
  const target: Target | null = useMemo(() => (tree ? { kind: "worktree", tree } : hash ? { kind: "commit", hash } : null), [tree, hash])
  const width = useStore(prefs, (s) => s.filesWidth)
  const path = useStore(ui, (s) => s.filesAt[projectId] ?? null)
  const changes = useChanges(projectId, target)
  const place = tree ?? projectId
  const notes = useNotes(place)

  if (!target) return <StateView kind="empty" title={t("No commits yet")} />
  return (
    <InsidePanel>
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-w-[200px] max-w-[60%] shrink-0 flex-col border-r" style={{ width }}>
          <FileList projectId={projectId} target={target} changes={changes.data} path={path} notes={notes} version={<Version trees={trees} tab={tab} projectId={projectId} />} />
          <NotesBar projectId={projectId} overview={overview} tree={place} target={target} branch={tab?.tree ? tab.tree.branch : (trunk?.name ?? null)} head={tab?.head ?? hash} />
          <ResizeHandle side="right" value={width} min={200} max={560} defaultValue={FILES_WIDTH} label={t("Resize the views")} onValueChange={(filesWidth) => previewPrefs({ filesWidth })} onValueCommit={savePrefs} />
        </div>
        <FilePane key={`${place}\n${path}`} projectId={projectId} target={target} tree={place} onDisk={!!tree} path={path} change={changes.data?.find((c) => c.path === path)} notes={notes} />
      </div>
    </InsidePanel>
  )
}

/** Which worktree the files are of, and the others being worked on. */
function Version({ trees, tab, projectId }: { trees: Tab[]; tab: Tab | undefined; projectId: string }) {
  if (!tab?.tree) return null
  const tip = t("Files on disk in {path} (with uncommitted changes)", { path: tildify(tab.tree.path) })
  if (trees.length < 2)
    return (
      <Tooltip content={tip} side="bottom">
        <span className="flex min-w-0 items-center gap-1.5">
          <HardDrive className="size-3.5 shrink-0 text-faint-foreground" />
          <span className="truncate">{tab.label}</span>
        </span>
      </Tooltip>
    )
  return (
    <DropdownMenu>
      <Tooltip content={tip} side="bottom">
        <DropdownMenuTrigger asChild>
          <button className="-mx-1 flex h-6 min-w-0 items-center gap-1.5 rounded-sm px-1 hover:bg-accent data-[state=open]:bg-pressed">
            <HardDrive className="size-3.5 shrink-0 text-faint-foreground" />
            <span className="truncate">{tab.label}</span>
            <ChevronDown className="size-3.5 shrink-0" />
          </button>
        </DropdownMenuTrigger>
      </Tooltip>
      <DropdownMenuContent align="end" className="max-w-[360px]">
        {trees.map((x) => (
          <DropdownMenuItem key={x.key} onSelect={() => ui.set((s) => ({ filesTree: { ...s.filesTree, [projectId]: x.tree!.path } }))}>
            <FolderGit2 />
            <span className="min-w-0 flex-1 truncate">{x.label}</span>
            {x === tab && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const groupName = (g: AgentGroup) => ({ rules: t("Rules"), guides: t("Guides"), skills: t("Skills"), agents: t("Subagents and commands"), config: t("Settings files") })[g]

/** The tree, or only the files agents work by, by kind. */
function FileList({ projectId, target, changes, path, notes, version }: { projectId: string; target: Target; changes: FileChange[] | undefined; path: string | null; notes: Note[]; version: React.ReactNode }) {
  const files = useFiles(projectId, target, true)
  const agents = useStore(prefs, (s) => s.agentFilesOnly)
  const query = useStore(ui, (s) => s.ghQuery)
  const all = files.data?.paths
  const tree = useFileTree(all, changes, query, path)
  const groups = useMemo(() => agentGroups(all ?? []), [all])
  const total = groups.reduce((n, g) => n + g.paths.length, 0)
  const [folded, setFolded] = useState<Set<string>>(new Set())

  const listed: VisibleRow<FileItem>[] = useMemo(() => {
    if (!agents) return tree.rows
    const byPath = new Map((changes ?? []).map((c) => [c.path, c]))
    return groups.flatMap(({ group, paths }) => {
      const shown = paths.filter((p) => p.toLowerCase().includes(tree.q))
      if (!shown.length) return []
      const rows: VisibleRow<FileItem>[] = [{ node: { kind: "folder", name: groupName(group), path: group, children: [] }, depth: 0 }]
      if (!folded.has(group)) rows.push(...shown.map((p): VisibleRow<FileItem> => ({ node: { kind: "file", name: agentLabel(p).name, file: { path: p, change: byPath.get(p) } }, depth: 0 })))
      return rows
    })
  }, [agents, tree.rows, tree.q, groups, folded, changes])
  const paths = useMemo(() => listed.flatMap((r) => (r.node.kind === "file" ? [r.node.file.path] : [])), [listed])
  useFileNav(paths, path, showFile)

  // Nothing picked yet: the first of the agents' files when only those are listed, else the README.
  useEffect(() => {
    if (path || !all) return
    const first = agents ? groups[0]?.paths[0] : all.find((p) => !p.includes("/") && README.test(p))
    if (first) showFile(first)
  }, [path, all, agents, groups])

  const noted = useMemo(() => {
    const by = new Map<string, number>()
    for (const n of notes) by.set(n.path, (by.get(n.path) ?? 0) + 1)
    return by
  }, [notes])
  const show = (only: boolean) => {
    prefs.set({ agentFilesOnly: only })
    // The file shown isn't one of them: start at the first that is.
    if (only && groups.length && !(path && agentFile(path))) showFile(groups[0].paths[0])
  }
  const empty = agents ? !listed.length : !tree.items.length

  return (
    <>
      <div className="flex h-[34px] shrink-0 items-center gap-2 border-b pl-3 pr-1.5 text-caption text-muted-foreground">
        <Segmented
          size="sm"
          aria-label={t("Which files to list")}
          value={agents ? "agents" : "all"}
          onValueChange={(v) => show(v === "agents")}
          options={[
            { value: "all", label: t("All") },
            {
              value: "agents",
              label: (
                <span>
                  {t("Agent rules")}
                  {total > 0 && <span className="ml-1 tabular font-normal text-faint-foreground">{total}</span>}
                </span>
              ),
            },
          ]}
        />
        <span className="flex-1" />
        {version}
        {!agents && !tree.q && tree.folders.length > 0 && <FoldButton allClosed={tree.expanded.size === 0} onFold={(o) => tree.setExpanded(o ? new Set(tree.folders) : new Set())} />}
      </div>
      {files.isError ? (
        <StateView size="sm" kind="error" description={files.error.message} onRetry={() => files.refetch()} />
      ) : !all ? (
        <ListSkeleton />
      ) : (
        <>
          {agents && !tree.q && lacksRootRules(all) && <p className="shrink-0 border-b px-3 py-2 text-caption text-warning">{t("The repository's root has no AGENTS.md or CLAUDE.md")}</p>}
          {empty ? (
            <div className="min-h-0 flex-1 px-3 py-3 text-caption text-faint-foreground">{tree.q ? t("No matching files") : agents ? t("No files for agents here") : t("No files in this version.")}</div>
          ) : (
            <TreeRows
              rows={listed}
              selected={path}
              isOpen={(p) => (agents ? !folded.has(p) : tree.expanded.has(p))}
              onFolder={(p) => (agents ? setFolded((prev) => toggled(prev, p)) : tree.setExpanded((prev) => toggled(prev, p)))}
              onFile={(f) => showFile(f.path)}
              worktree={target.kind === "worktree" ? target.tree : undefined}
              marked={agents ? undefined : (f) => !!agentFile(f.path)}
              groups={agents ? (g) => <span className="tabular font-normal text-faint-foreground">{groups.find((x) => x.group === g)?.paths.length}</span> : undefined}
              tip={(f) => (f.change ? `${f.path} · ${t(STATUS_LABEL[f.change.status])}` : f.path)}
              renderName={(f, name) => {
                const dir = agents ? agentLabel(f.path).dir : tree.q ? f.path.slice(0, -name.length - 1) : ""
                return (
                  <>
                    {name}
                    {dir && <span className="ml-1.5 text-caption font-normal text-faint-foreground">{dir}</span>}
                  </>
                )
              }}
              renderEnd={(f) => (
                <>
                  {noted.has(f.path) && (
                    <span className="flex shrink-0 items-center gap-0.5 text-caption tabular text-primary">
                      <MessageSquareText className="size-3.5" aria-label={t("Notes")} />
                      {noted.get(f.path)}
                    </span>
                  )}
                  {f.change && <StatusLetter status={f.change.status} />}
                </>
              )}
              footer={files.data?.truncated ? t("Only the first {n} files are listed", { n: all.length }) : undefined}
            />
          )}
        </>
      )}
    </>
  )
}

type Draft = { lines: [number, number] | null }

/** The picked file, with its notes while they are being written. Remounted for each file. */
function FilePane({ projectId, target, tree, onDisk, path, change, notes }: { projectId: string; target: Target; tree: string; onDisk: boolean; path: string | null; change: FileChange | undefined; notes: Note[] }) {
  const noting = useStore(ui, (s) => s.noting)
  const rendered = useStore(prefs, (s) => s.rendered)
  const content = useFileContent(projectId, target, path).data
  const text = content?.text ?? null
  const mine = useMemo(() => notes.filter((n) => n.path === path), [notes, path])
  const placed = useMemo(() => placeNotes(mine, text), [mine, text])
  const [draft, setDraft] = useState<Draft | null>(null)

  // N turns note-writing on and off.
  const toggle = useRef<() => void>(undefined)
  useEffect(() => {
    toggle.current = keyNav.notes = () => ui.set((s) => ({ noting: !s.noting }))
    return () => void (keyNav.notes === toggle.current && (keyNav.notes = undefined))
  }, [])

  const save = (lines: [number, number] | null) => (note: string) => {
    if (path) addNote({ tree, path, lines, quote: lines && text !== null ? quoteOf(text, lines) : "", text: note })
    setDraft(null)
  }
  const cancel = () => setDraft(null)
  const layer: NoteLayer | undefined =
    noting && text !== null
      ? { notes: placed, draft: draft?.lines ?? null, onDraft: (lines) => setDraft({ lines }), onSave: save(draft?.lines ?? null), onCancel: cancel }
      : undefined

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      <PanelHeader className="gap-1">
        {path ? <PathLabel path={path} /> : <span className="min-w-0 flex-1 truncate text-caption text-faint-foreground">{t("Preview")}</span>}
        {path && change && onDisk && (
          <Tooltip content={t("What isn't committed yet in this file")} side="bottom">
            <Button size="sm" variant="ghost" className="@max-[460px]/header:hidden" onClick={() => showFileChanges({ path, oldPath: change.oldPath }, tree)}>
              <GitCompareArrows />
              {t("See changes")}
            </Button>
          </Tooltip>
        )}
        {path && (
          <IconButton label={t("See the commits that changed this file")} tooltipSide="bottom" size="icon-sm" onClick={() => showFileCommits(path, onDisk ? tree : null)}>
            <History />
          </IconButton>
        )}
        {path && <RenderedSwitch path={path} />}
        {path && (
          <Tooltip content={`${noting ? t("Stop writing notes") : t("Write notes on this file")}  N`} side="bottom">
            <Button size="sm" variant="ghost" aria-pressed={noting} className={cn(noting && "bg-primary-subtle text-primary hover:bg-primary-subtle")} onClick={() => ui.set({ noting: !noting })}>
              <MessageSquareText />
              {t("Notes")}
              {mine.length > 0 && <span className="tabular font-normal">{mine.length}</span>}
            </Button>
          </Tooltip>
        )}
      </PanelHeader>
      {path && noting && content && (
        <FileNotes
          notes={placed}
          drafting={!!draft && !draft.lines}
          onDraft={() => setDraft({ lines: null })}
          onSave={save(null)}
          onCancel={cancel}
          hint={mine.length || text === null ? null : rendered ? t("Or point at a paragraph and press +") : t("Or press + beside a line; drag for several")}
        />
      )}
      <div className="selectable relative min-h-0 flex-1 overflow-hidden">
        {!path ? (
          <Hint>{t("Pick a file on the left to preview it")}</Hint>
        ) : (
          <Suspense fallback={null}>
            <Pool>
              <FilePreview projectId={projectId} target={target} path={path} layer={layer} />
            </Pool>
          </Suspense>
        )}
      </div>
    </div>
  )
}

