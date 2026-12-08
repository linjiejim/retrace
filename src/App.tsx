import { useCallback, useEffect, useMemo, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { inTauri, onAppFocused, onRepoChanged, watchProject } from "@/lib/api"
import { addPaths, closeDiff, currentSection, openLink, openPullRequest, picked, run, runExt, runSection, selectProject } from "@/lib/commands"
import { extSection, pageKeys, updaterEnabled } from "@/lib/extensions"
import { keyNav } from "@/lib/keys"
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
    // ⌘ shortcuts also sit in the native menu; `run` drops the second of the two calls. A host app
    // may move or add some (src/ext.ts).
    const MOD = pageKeys()
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")
      const s = ui.get()
      const mod = e.metaKey || e.ctrlKey
      const command = mod && !e.shiftKey && !e.altKey ? MOD.get(e.key.toLowerCase()) : undefined
      // A host app's command works from a text field too, as its menu bar shortcut does in the app.
      if (command && "ext" in command) {
        e.preventDefault()
        return runExt(command.ext)
      }
      if (e.key === "Escape") {
        if (typing) return (e.target as HTMLElement).blur()
        if (document.querySelector("[role=dialog], [data-radix-popper-content-wrapper]")) return
        if (s.focusMode) return ui.set({ focusMode: false })
        if (s.diffOpen) return closeDiff()
        // The filter on screen: a GitHub section's, or the commits' (a hidden one stays as it is).
        if (currentSection() !== "commits") return s.ghQuery ? ui.set({ ghQuery: "" }) : undefined
        if (s.query) return ui.set({ query: "" })
        return
      }
      // A dialog or a menu has the keys (a row's menu: ↑ / ↓ there mustn't move the list).
      if (typing || document.querySelector("[role=dialog], [role=menu]")) return
      if (command) {
        e.preventDefault()
        return "section" in command ? runSection(command.section) : run(command.builtin)
      }
      if (mod || e.altKey) return
      if (e.key.toLowerCase() === "f") return run("toggleFocus")
      if (e.key.toLowerCase() === "l" && keyNav.labels) {
        e.preventDefault()
        return keyNav.labels()
      }
      const section = currentSection()
      // Issues and runs have no file list (nor a host's section, unless it keeps the changes): ↑ / ↓ always step through the list itself.
      const host = extSection(section)
      const noFiles = section === "issues" || section === "actions" || (!!host && !host.changes)
      const dir = e.key === "ArrowDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "k" ? -1 : 0
      if (dir) {
        e.preventDefault()
        return (s.focusArea === "changes" || s.focusMode) && !noFiles ? keyNav.changes?.(dir) : keyNav.graph?.(dir)
      }
      const open = e.key === "ArrowRight" || e.key === "Enter"
      if (e.key === "Enter" && section !== "commits" && e.target instanceof HTMLElement) {
        // Enter on a list row opens that row (a click would close it when it's already shown); a
        // host's rows are its own buttons.
        const row = host ? undefined : e.target.closest<HTMLElement>("[data-row]")?.dataset.row
        if (row) {
          e.preventDefault()
          const n = Number(row.slice(1))
          if (row.startsWith("i")) return ui.set({ issue: n, diffOpen: true })
          if (row.startsWith("r")) return ui.set({ run: n, diffOpen: true })
          if (s.projectId && s.tabs[s.projectId] !== `pr:${n}`) {
            openPullRequest(n)
            return ui.set({ prCursor: null, focusArea: "graph" })
          }
        } else if (e.target.closest("button, a")) {
          // Any other button or link: its own click.
          return
        }
      }
      // … and nothing to step into: → opens the detail.
      if (open && noFiles) {
        e.preventDefault()
        if (picked(section)) ui.set({ diffOpen: true })
        return
      }
      // In the PR section ↑ / ↓ only move to a row; → opens it, then steps into its files like a commit.
      if (open && section === "prs") {
        const shown = s.projectId ? s.tabs[s.projectId] : undefined
        if (s.prCursor !== null && shown !== `pr:${s.prCursor}`) {
          e.preventDefault()
          openPullRequest(s.prCursor)
          return ui.set({ prCursor: null })
        }
        ui.set({ prCursor: null })
        if (!shown?.startsWith("pr:")) return
      }
      if ((e.key === "ArrowRight" || e.key === "Enter") && s.focusArea === "graph") {
        e.preventDefault()
        // Open the diff even when the list isn't there (an empty commit, still loading); the list then picks a file.
        ui.set({ diffOpen: true, focusArea: "changes" })
        return keyNav.enterChanges?.()
      }
      if (e.key === "ArrowLeft" && s.focusArea === "changes") {
        e.preventDefault()
        return ui.set({ focusArea: "graph" })
      }
    }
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
  }, [])
  // The diff closes like any hidden view: it keeps its place in the layout and gives up its space.
  // Issues and runs have no files, nor does the PR section before a pull request is opened.
  const section = useSection()
  const prOpen = useStore(ui, (s) => !!s.projectId && !!s.tabs[s.projectId]?.startsWith("pr:"))
  const host = extSection(section)
  const noChanges = section === "issues" || section === "actions" || (section === "prs" && !prOpen) || (!!host && !host.changes)
  const hidden = useMemo(
    () => [...(collapsed ? (["projects"] as const) : []), ...(diffOpen ? [] : (["diff"] as const)), ...(noChanges ? (["changes"] as const) : [])],
    [collapsed, diffOpen, noChanges],
  )
  const focusHidden = useMemo(() => (noChanges ? (["changes"] as PanelId[]) : NONE), [noChanges])

  return (
    <div className="h-full overflow-hidden">
      {focusMode ? <LayoutView layout={focusLayout} layoutKey="focusLayout" hidden={focusHidden} editable={false} render={render} /> : <LayoutView layout={layout} hidden={hidden} render={render} />}
      <SettingsDialog open={settingsOpen} onOpenChange={(o) => ui.set({ settingsOpen: o })} onWhatsNew={notes.openAll} />
      <ReleaseNotesDialog {...notes.dialog} onMore={() => openLink(RELEASES_URL)} />
      {adding && <AddProjectsDialog state={adding} onClose={() => ui.set({ adding: null })} onAddPaths={addPaths} onAdded={selectProject} />}
    </div>
  )
}
