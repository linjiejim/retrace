import { useMemo, useState } from "react"
import { useQueries } from "@tanstack/react-query"
import { MessageSquarePlus, MessageSquareText, Trash2 } from "lucide-react"
import { showFile } from "@/lib/commands"
import { projectOf } from "@/lib/context"
import { extensions } from "@/lib/extensions"
import { notes, notesTask, placeNotes, removeNotes, type Note, type PlacedNote } from "@/lib/notes"
import { ui, useStore } from "@/lib/store"
import type { Overview, Target } from "@/lib/types"
import { cn } from "@/lib/utils"
import { t, tp } from "@/lib/i18n"
import { fileContentQuery, useChanges } from "@/hooks/queries"
import { Button } from "@/components/ui/button"
import { CopyButton } from "@/components/ui/copy-button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { notify } from "@/components/ui/toast"
import { NoteCard, NoteEditor } from "./NoteCard"

const NONE: Note[] = []

/** The notes on one worktree's files. */
export function useNotes(tree: string): Note[] {
  const list = useStore(notes, (s) => s.list)
  return useMemo(() => {
    const here = list.filter((n) => n.tree === tree)
    return here.length ? here : NONE
  }, [list, tree])
}

/** Brings a note into view once its file is on screen. */
function reveal(id: string, tries = 20) {
  const el = document.querySelector(`[data-note="${CSS.escape(id)}"]`)
  if (el) return el.scrollIntoView({ block: "center" })
  if (tries) setTimeout(() => reveal(id, tries - 1), 60)
}

/**
 * Under the tree while there are notes: how many (their list a click away), and where they go: the
 * host's button (src/ext.ts `noteAction`), or a copy of them for any agent.
 */
export function NotesBar({ projectId, overview, tree, target, branch, head }: { projectId: string; overview: Overview; tree: string; target: Target; branch: string | null; head: string | null }) {
  const list = useNotes(tree)
  const changes = useChanges(projectId, target).data
  const [open, setOpen] = useState(false)
  const paths = useMemo(() => [...new Set(list.map((n) => n.path))].sort((a, b) => a.localeCompare(b)), [list])
  // The files as they are now: the notes' line numbers follow them.
  const texts = useQueries({ queries: paths.map((p) => fileContentQuery(projectId, target, p)) })
  const files = paths.map((path, i) => ({
    path,
    dirty: !!changes?.some((c) => c.path === path),
    notes: placeNotes(
      list.filter((n) => n.path === path),
      texts[i].data?.text ?? null,
    ),
  }))
  if (!list.length) return null
  const ready = texts.every((q) => !q.isPending)
  const task = () => {
    const project = projectOf(projectId)
    // On GitHub as far as this clone knows: some remote branch is at this commit.
    const pushed = !!head && (overview.trunk?.remoteTip === head || overview.branches.some((b) => b.remote && b.tip === head))
    return notesTask({ repo: project.repo ?? project.name, branch, commit: head, unpushed: !!project.repo && !pushed, files })
  }
  const action = extensions().noteAction
  const ids = list.map((n) => n.id)
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-t pl-1.5 pr-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="ghost" className="min-w-0 shrink px-2 text-muted-foreground">
            <MessageSquareText />
            <span className="truncate">{tp("{n} note", "{n} notes", list.length)}</span>
          </Button>
        </PopoverTrigger>
        <PopoverContent side="top" className="flex w-[360px] flex-col p-1">
          <ul className="min-h-0 overflow-y-auto">
            {files.map((f) => (
              <li key={f.path}>
                <p className="truncate px-2 pb-0.5 pt-1.5 font-mono text-caption text-muted-foreground">{f.path}</p>
                {f.notes.map((n) => (
                  <button
                    key={n.id}
                    onClick={() => {
                      setOpen(false)
                      showFile(f.path)
                      ui.set({ noting: true })
                      reveal(n.id)
                    }}
                    className="flex w-full items-baseline gap-2 rounded-sm px-2 py-1 text-left text-small hover:bg-accent"
                  >
                    <span className="w-9 shrink-0 text-right tabular text-faint-foreground">{n.at ? n.at[0] : n.lost ? "?" : "–"}</span>
                    <span className="line-clamp-2 min-w-0 flex-1">{n.text}</span>
                  </button>
                ))}
              </li>
            ))}
          </ul>
          <div className="mt-1 flex justify-end gap-1 border-t pt-1">
            {action && <CopyButton variant="ghost" value={ready ? task() : ""} disabled={!ready} label={t("Copy notes")} />}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setOpen(false)
                notify.undo(tp("Deleted {n} note", "Deleted {n} notes", ids.length), removeNotes(ids))
              }}
            >
              <Trash2 />
              {t("Delete all")}
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <span className="flex-1" />
      {action ? (
        <Button
          size="sm"
          variant="primary"
          disabled={!ready}
          onClick={() =>
            action.run({
              project: projectOf(projectId),
              text: task(),
              notes: files.flatMap((f) => f.notes.map((n) => ({ id: n.id, path: f.path, lines: n.at, text: n.text }))),
              done: (gone) => void removeNotes(gone),
            })
          }
        >
          {action.icon}
          {action.label}
        </Button>
      ) : (
        <CopyButton variant="primary" value={ready ? task() : ""} disabled={!ready} label={t("Copy notes")} />
      )}
    </div>
  )
}

/** Over the file while notes are written: the ones on the whole file, those whose text is gone, and a way to add one. */
export function FileNotes({ notes: placed, drafting, onDraft, onSave, onCancel, hint }: { notes: PlacedNote[]; drafting: boolean; onDraft: () => void; onSave: (text: string) => void; onCancel: () => void; hint: string | null }) {
  const loose = placed.filter((n) => !n.at)
  return (
    <div className={cn("max-h-[45%] shrink-0 space-y-2 overflow-y-auto border-b px-3", loose.length || drafting ? "py-2" : "py-1")}>
      {loose.map((n) => (
        <NoteCard key={n.id} note={n} where={n.lost ? t("The text it was on has changed") : t("The whole file")} />
      ))}
      {drafting ? (
        <NoteEditor onSave={onSave} onCancel={onCancel} />
      ) : (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={onDraft}>
            <MessageSquarePlus />
            {t("Note on the whole file")}
          </Button>
          {hint && <span className="min-w-0 truncate text-caption text-faint-foreground">{hint}</span>}
        </div>
      )}
    </div>
  )
}
