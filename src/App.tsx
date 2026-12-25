import { useCallback, useEffect, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { inTauri, onAppFocused, onRepoChanged, watchProject } from "@/lib/api"
import { keyHandler } from "@/lib/app-keys"
import { addPaths, openLink, selectProject } from "@/lib/commands"
import { extSection, extViews, shell, updaterEnabled } from "@/lib/extensions"
import type { PanelId } from "@/lib/layout"
import { installMenu } from "@/lib/menu"
import { prefs, ui, useStore } from "@/lib/store"
import { scheduleUpdateChecks } from "@/lib/updater"
import { releases, RELEASES_URL } from "@/lib/whats-new"
import { invalidateProject, useOverview } from "@/hooks/queries"
import { useDefaultSelection } from "@/hooks/use-project-view"
import { useSection } from "@/hooks/use-section"
import { LayoutView } from "@/components/layout/LayoutView"
import { ProjectsPanel } from "@/components/app/ProjectsPanel"
import { GraphPanel } from "@/components/app/GraphPanel"
import { ChangesPanel } from "@/components/app/ChangesPanel"
import { DiffPanel } from "@/components/app/DiffPanel"
import { SettingsDialog } from "@/components/app/SettingsDialog"
import { AddProjectsDialog } from "@/components/app/AddProjectsDialog"
import { ReleaseNotesDialog, useReleaseNotes } from "@/components/ui/release-notes"
import { watchZoom } from "@/lib/zoom"

const NONE: PanelId[] = []

export default function App() {
  const qc = useQueryClient()
  const projectId = useStore(ui, (s) => s.projectId)
  const focusMode = useStore(ui, (s) => s.focusMode)
  const diffOpen = useStore(ui, (s) => s.diffOpen)
  const settingsOpen = useStore(ui, (s) => s.settingsOpen)
  const adding = useStore(ui, (s) => s.adding)
  const collapsed = useStore(prefs, (s) => s.projectsCollapsed)
  const layout = useStore(prefs, (s) => s.layout)
  const focusLayout = useStore(prefs, (s) => s.focusLayout)
  const shellLayout = useStore(prefs, (s) => s.shellLayout)
  // A host's shell (src/ext.ts `shell`) has the projects in its sidebar and the settings on its own page.
  const inShell = !!shell()
  useDefaultSelection()

  useEffect(() => {
    let off: (() => void) | undefined
    let cancelled = false
    installMenu()
      .then((f) => (cancelled ? f() : (off = f)))
      .catch((e) => console.error("menu", e))
    return () => {
      cancelled = true
      off?.()
    }
  }, [])

  useEffect(() => (updaterEnabled() ? scheduleUpdateChecks() : undefined), [])
  useEffect(() => watchZoom(), [])

  // The first launch on a newer version says so once, with what changed; the app only (the browser
  // dev bridge has no version of its own), and not in a host app without updates (its version isn't Retrace's).
  const [version, setVersion] = useState<string | null>(null)
  useEffect(() => {
    if (!inTauri || !updaterEnabled()) return
    import("@tauri-apps/api/app").then((m) => m.getVersion()).then(setVersion, () => {})
  }, [])
  const notes = useReleaseNotes({ version, releases: releases(), storageKey: "retrace.seenVersion" })

  // Watch the selected project (again whenever its worktrees change); refresh on file-system and fetch events.
  const overview = useOverview(projectId)
  const treesKey = overview.data?.trees.map((t) => t.path).join("\n") ?? ""
  useEffect(() => {
    watchProject(projectId).catch(() => {})
  }, [projectId, treesKey])
  useEffect(() => {
    const offs: Promise<() => void>[] = [
      onRepoChanged((e) => invalidateProject(qc, e.id, e)),
      onAppFocused(() => {
        const id = ui.get().projectId
        if (id) invalidateProject(qc, id, { git: true, trees: [] })
        // Other projects' dots: only the ones older than their stale time.
        qc.refetchQueries({ queryKey: ["summary"], stale: true, type: "active" })
      }),
    ]
    return () => offs.forEach((p) => p.then((off) => off()))
  }, [qc])
  // The browser dev bridge has no file events: poll the open project instead.
  useEffect(() => {
    if (inTauri || !projectId) return
    const t = setInterval(() => invalidateProject(qc, projectId, { git: true, trees: [] }), 10_000)
    return () => clearInterval(t)
  }, [qc, projectId])

  useEffect(() => {
    const onKey = keyHandler()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])

  const render = useCallback((id: PanelId) => {
    switch (id) {
      case "projects":
        return <ProjectsPanel />
      case "graph":
        return <GraphPanel />
      case "changes":
        return <ChangesPanel />
      case "diff":
        return <DiffPanel />
    }
    const view = extViews().find((v) => v.id === id)
    return view ? <view.Body /> : null
  }, [])
  // A host's views that don't show now keep their place and take no space, as a hidden built-in one.
  // The list of views is fixed when the app mounts, so these hooks are called the same way each time.
  const shown = extViews().map((v) => [v.id, v.useShown()] as const)
  const offKey = shown
    .filter(([, on]) => !on)
    .map(([id]) => id)
    .join("\n")
  // The diff closes like any hidden view: it keeps its place in the layout and gives up its space.
  // Issues and runs have no files, nor does the PR section before a pull request is opened; the Files section has its own tree.
  const section = useSection()
  const prOpen = useStore(ui, (s) => !!s.projectId && !!s.tabs[s.projectId]?.startsWith("pr:"))
  const host = extSection(section)
  const noChanges = section === "files" || section === "issues" || section === "actions" || (section === "prs" && !prOpen) || (!!host && !host.changes)
  const hidden = useMemo(
    () => [...(collapsed ? ["projects"] : []), ...(diffOpen ? [] : ["diff"]), ...(noChanges ? ["changes"] : []), ...(offKey ? offKey.split("\n") : [])],
    [collapsed, diffOpen, noChanges, offKey],
  )
  const focusHidden = useMemo(() => [...(noChanges ? ["changes"] : NONE), ...(offKey ? offKey.split("\n") : [])], [noChanges, offKey])
  // The shell's changes sit next to the diff: with the diff closed both give their space to the list.
  const shellHidden = useMemo(() => (diffOpen ? (noChanges ? ["changes"] : NONE) : ["diff", "changes"]), [diffOpen, noChanges])

  return (
    <div className="h-full overflow-hidden">
      {focusMode ? (
        <LayoutView layout={focusLayout} layoutKey="focusLayout" hidden={focusHidden} editable={false} render={render} />
      ) : inShell ? (
        <LayoutView layout={shellLayout} layoutKey="shellLayout" hidden={shellHidden} editable={false} render={render} />
      ) : (
        <LayoutView layout={layout} hidden={hidden} render={render} />
      )}
      {!inShell && <SettingsDialog open={settingsOpen} onOpenChange={(o) => ui.set({ settingsOpen: o })} onWhatsNew={notes.openAll} />}
      <ReleaseNotesDialog {...notes.dialog} onMore={() => openLink(RELEASES_URL)} />
      {adding && <AddProjectsDialog state={adding} onClose={() => ui.set({ adding: null })} onAddPaths={addPaths} onAdded={selectProject} />}
    </div>
  )
}
