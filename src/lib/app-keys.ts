// The page's keys, which App puts on the window: ⌘ shortcuts (the native menu has them too; `run`
// drops the second of the two calls), Esc, F, L, ↑ ↓ j k, → Enter, ←. A host app may move or add some
// (src/ext.ts). Kept out of App so the routing can be tested without a page.

import { inTauri } from "./api"
import { closeDiff, currentSection, openPullRequest, picked, run, runExt, runSection } from "./commands"
import { eventKey, extSection, pageKeys, workspaceActive } from "./extensions"
import { keyNav } from "./keys"
import { ui } from "./store"
import { zoomKey } from "./zoom"

/**
 * The window's keydown handler, with the ⌘ key table as it is when it's made (after the host's changes).
 * `zoom`: the page zooms the window (the app); in a browser its own zoom has the keys.
 */
export function keyHandler({ zoom = inTauri }: { zoom?: boolean } = {}): (e: KeyboardEvent) => void {
  const MOD = pageKeys()
  return (e) => {
    // Zoom works from anywhere: a text field, a dialog, a host's own page.
    const z = zoom ? zoomKey(e) : undefined
    if (z) {
      e.preventDefault()
      return run(z)
    }
    const typing = e.target instanceof HTMLElement && e.target.closest("input, textarea, [contenteditable]")
    const s = ui.get()
    const mod = e.metaKey || e.ctrlKey
    const command = mod && !e.shiftKey ? MOD.get(eventKey(e)) : undefined
    // A host app's command works from a text field too, as its menu bar shortcut does in the app.
    if (command && "ext" in command) {
      e.preventDefault()
      return runExt(command.ext)
    }
    // A host's window showing something else (src/ext.ts `shell`): the rest of the keys are its own.
    if (!workspaceActive() || e.defaultPrevented) return
    if (e.key === "Escape") {
      if (typing) return (e.target as HTMLElement).blur()
      if (document.querySelector("[role=dialog], [role=alertdialog], [data-radix-popper-content-wrapper]")) return
      if (s.focusMode) return ui.set({ focusMode: false })
      if (s.diffOpen) return closeDiff()
      // The filter on screen: a GitHub section's, or the commits' (a hidden one stays as it is).
      if (currentSection() !== "commits") return s.ghQuery ? ui.set({ ghQuery: "" }) : undefined
      if (s.query) return ui.set({ query: "" })
      return
    }
    // A dialog or a menu has the keys (a row's menu: ↑ / ↓ there mustn't move the list).
    if (typing || document.querySelector("[role=dialog], [role=alertdialog], [role=menu]")) return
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
    // The Files section is one tree and its preview: ↑ / ↓ walk the tree, and there's nothing to step into.
    if (section === "files") {
      const step = e.key === "ArrowDown" || e.key === "j" ? 1 : e.key === "ArrowUp" || e.key === "k" ? -1 : 0
      if (step) {
        e.preventDefault()
        keyNav.changes?.(step)
      } else if (e.key.toLowerCase() === "n" && keyNav.notes) {
        e.preventDefault()
        keyNav.notes()
      }
      return
    }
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
}
