import { useEffect, useRef, useState } from "react"
import { Pencil, Trash2 } from "lucide-react"
import { editNote, removeNotes, type Note, type PlacedNote } from "@/lib/notes"
import { t } from "@/lib/i18n"
import { Button, IconButton } from "@/components/ui/button"
import { notify } from "@/components/ui/toast"

/** Notes on the file being previewed, for whatever draws it (Markdown, highlighted text) to put in place. */
export interface NoteLayer {
  notes: PlacedNote[]
  /** The lines a new note is being written on. */
  draft: [number, number] | null
  onDraft: (lines: [number, number]) => void
  onSave: (text: string) => void
  onCancel: () => void
}

/** The notes, and the one being written, that belong where `at` says (by their last line). */
export function NoteStack({ layer, at }: { layer: NoteLayer; at: (line: number) => boolean }) {
  const here = layer.notes.filter((n) => n.at && at(n.at[1]))
  const drafting = !!layer.draft && at(layer.draft[1])
  if (!here.length && !drafting) return null
  return (
    <div className="space-y-2">
      {here.map((n) => (
        <NoteCard key={n.id} note={n} />
      ))}
      {drafting && <NoteEditor key={layer.draft!.join()} onSave={layer.onSave} onCancel={layer.onCancel} />}
    </div>
  )
}

function removeNote(n: Note) {
  const undo = removeNotes([n.id])
  notify.undo(t("Note deleted"), undo)
}

/** A note as written; `where` when it doesn't stand next to its lines. */
export function NoteCard({ note: n, where }: { note: PlacedNote; where?: string }) {
  const [editing, setEditing] = useState(false)
  if (editing)
    return (
      <NoteEditor
        initial={n.text}
        onSave={(text) => {
          editNote(n.id, text)
          setEditing(false)
        }}
        onCancel={() => setEditing(false)}
      />
    )
  return (
    <div data-note={n.id} className="group/note flex items-start gap-1 rounded-md border-l-2 border-primary bg-primary-subtle py-1.5 pl-2.5 pr-1.5 text-body">
      {/* Not paragraphs: in rendered Markdown those have the text's margins. */}
      <div className="min-w-0 flex-1 leading-normal">
        {where && <div className="text-caption text-muted-foreground">{where}</div>}
        {n.lost && <div className="line-clamp-2 whitespace-pre-wrap font-mono text-caption text-muted-foreground [overflow-wrap:anywhere]">{n.quote}</div>}
        <div className="selectable whitespace-pre-wrap [overflow-wrap:anywhere]">{n.text}</div>
      </div>
      <span className="flex shrink-0 opacity-0 transition-opacity duration-(--duration-fast) focus-within:opacity-100 group-hover/note:opacity-100 pointer-coarse:opacity-100">
        <IconButton label={t("Edit the note")} size="icon-sm" className="size-6 text-muted-foreground" onClick={() => setEditing(true)}>
          <Pencil className="size-3.5" />
        </IconButton>
        <IconButton label={t("Delete the note")} size="icon-sm" className="size-6 text-muted-foreground" onClick={() => removeNote(n)}>
          <Trash2 className="size-3.5" />
        </IconButton>
      </span>
    </div>
  )
}

/**
 * Where a note is written. Enter saves, Shift+Enter breaks the line, Esc leaves it when there's
 * nothing to lose. Taken off the page with something written (another file was opened), it's saved.
 */
export function NoteEditor({ initial = "", onSave, onCancel }: { initial?: string; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial)
  const box = useRef<HTMLTextAreaElement>(null)
  const pending = useRef<(() => void) | null>(null)
  const changed = !!text.trim() && text.trim() !== initial.trim()
  pending.current = changed ? () => onSave(text.trim()) : null
  useEffect(() => {
    const el = box.current
    el?.focus({ preventScroll: true })
    el?.setSelectionRange(el.value.length, el.value.length)
    return () => pending.current?.()
  }, [])
  const save = () => {
    pending.current = null
    if (changed) onSave(text.trim())
    else onCancel()
  }
  return (
    <div className="rounded-md border border-input bg-background p-1.5">
      <textarea
        ref={box}
        value={text}
        rows={2}
        maxLength={2000}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          const composing = e.nativeEvent.isComposing || e.keyCode === 229
          if (composing) return
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault()
            save()
          } else if (e.key === "Escape") {
            e.preventDefault()
            e.stopPropagation()
            if (!changed) onCancel()
          }
        }}
        placeholder={t("What should change here?")}
        aria-label={t("Note")}
        className="field-sizing-content block max-h-60 min-h-10 w-full resize-none bg-transparent px-1.5 py-1 text-body text-foreground outline-none placeholder:text-faint-foreground"
      />
      <div className="flex justify-end gap-1.5">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            pending.current = null
            onCancel()
          }}
        >
          {t("Cancel")}
        </Button>
        <Button size="sm" variant="primary" disabled={!changed} onClick={save}>
          {t("Save note")}
        </Button>
      </div>
    </div>
  )
}
