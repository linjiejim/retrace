import { useEffect, useMemo, useRef, useState } from "react"
import { Check, Pencil, Search, Tag } from "lucide-react"
import { facetName, labelChanges, labelFacets, togglePick } from "@/lib/board"
import { changeLabels } from "@/lib/commands"
import { t } from "@/lib/i18n"
import type { Label } from "@/lib/types"
import { cn } from "@/lib/utils"
import { IconButton } from "@/components/ui/button"
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { useBoard, useRepoLabels } from "@/hooks/queries"

// Adding and removing an issue's or a pull request's labels: the one thing Retrace writes to GitHub.

/**
 * The repository's labels to pick from, grouped like the filters (the project's label groups,
 * shared prefixes, priority, the rest). What changed goes to GitHub when the picker goes away (closed, or its view gone), in one
 * go: a label picked by mistake can be unpicked first. `anchor`: what places it (a list row, opened
 * by L or its menu); otherwise `children` opens it.
 */
export function LabelPicker({
  projectId,
  number,
  labels,
  open,
  onOpenChange,
  anchor,
  onClosed,
  children,
}: {
  projectId: string
  number: number
  labels: Label[]
  open: boolean
  onOpenChange: (open: boolean) => void
  anchor?: React.RefObject<{ getBoundingClientRect(): DOMRect } | null>
  /** After it closes with the focus lost, instead of focusing its trigger (a row takes it back). */
  onClosed?: () => void
  children?: React.ReactNode
}) {
  const known = useRepoLabels(projectId, open)
  // Closed by a click or focus elsewhere: the focus stays where that put it.
  const outside = useRef(false)
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      {anchor ? <PopoverAnchor virtualRef={anchor} /> : <PopoverTrigger asChild>{children}</PopoverTrigger>}
      <PopoverContent
        className="flex w-72 flex-col p-0"
        align="start"
        aria-label={t("Labels of #{n}", { n: number })}
        onInteractOutside={() => (outside.current = true)}
        // Esc closes this layer only. A row's picker leaves at once (no exit), so by the time the
        // app's own Esc ran, nothing would say a popover had it, and the detail would close too.
        onEscapeKeyDown={(e) => e.stopPropagation()}
        onCloseAutoFocus={
          onClosed
            ? (e) => {
                e.preventDefault()
                if (!outside.current) onClosed()
                outside.current = false
              }
            : undefined
        }
      >
        <Picker projectId={projectId} number={number} labels={labels} known={known} />
      </PopoverContent>
    </Popover>
  )
}

function Picker({ projectId, number, labels: shown, known }: { projectId: string; number: number; labels: Label[]; known: ReturnType<typeof useRepoLabels> }) {
  // What it opened on: the change goes to this item and is measured from these labels, whatever the
  // props become while it is open (another item picked, the list read again).
  const [from] = useState(() => ({ projectId, number, labels: shown }))
  const labels = from.labels
  const [picked, setPicked] = useState(() => labels.map((l) => l.name))
  const [q, setQ] = useState("")
  const list = useRef<HTMLDivElement>(null)
  const latest = useRef(picked)
  useEffect(() => {
    latest.current = picked
  }, [picked])
  // Gone, however it went (closed, its row or detail replaced, another section or project): send it.
  useEffect(() => () => void changeLabels(from.projectId, from.number, from.labels, latest.current), [from])

  // A label on the item that the repository no longer lists can still be taken off.
  const pool = useMemo(() => {
    const all = known.data ?? []
    const names = new Set(all.map((l) => l.name))
    return [...all, ...labels.filter((l) => !names.has(l.name))]
  }, [known.data, labels])
  const query = q.trim().toLowerCase()
  const own = useBoard().data?.labelGroups[from.projectId]
  const groups = useMemo(
    () =>
      labelFacets([{ labels: pool }], own, pool)
        .map((g) => ({ ...g, labels: g.labels.filter((l) => !query || l.name.toLowerCase().includes(query) || !!l.description?.toLowerCase().includes(query)) }))
        .filter((g) => g.labels.length > 0),
    [pool, query, own],
  )
  const toggle = (name: string) => setPicked((p) => togglePick(p, name))
  const changes = labelChanges(
    labels.map((l) => l.name),
    picked,
  )
  const pending = changes.add.length + changes.remove.length

  // ↑ / ↓ between the search and the labels; Enter in the search picks the first match.
  const options = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-option]") ?? [])]
  const step = (e: React.KeyboardEvent, from: HTMLElement | null) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    e.preventDefault()
    const all = options()
    const at = from ? all.indexOf(from) : -1
    const next = e.key === "ArrowDown" ? all[at + 1] : at > 0 ? all[at - 1] : null
    if (next) next.focus()
    else if (e.key === "ArrowUp") list.current?.parentElement?.querySelector<HTMLInputElement>("input")?.focus()
  }

  return (
    <>
      <label className="m-1.5 flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-faint-foreground ring-1 ring-border focus-within:ring-ring">
        <Search className="size-3.5 shrink-0" />
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              // Only once the repository's labels are here: before that the list is the item's own.
              const first = known.isSuccess ? groups[0]?.labels[0] : undefined
              if (first) {
                e.preventDefault()
                toggle(first.name)
              }
              return
            }
            step(e, null)
          }}
          placeholder={t("Filter labels")}
          aria-label={t("Filter labels")}
          className="w-full min-w-0 bg-transparent text-small text-foreground outline-none placeholder:text-faint-foreground"
        />
      </label>
      <div ref={list} className="min-h-0 max-h-80 overflow-y-auto overscroll-contain px-1 pb-1" onKeyDown={(e) => step(e, e.target as HTMLElement)}>
        {known.isPending ? (
          <div className="flex justify-center py-4">
            <Spinner />
          </div>
        ) : known.isError ? (
          <div className="space-y-1.5 px-2 py-3 text-small text-muted-foreground">
            <p>{known.error instanceof Error ? known.error.message : String(known.error)}</p>
            <button onClick={() => known.refetch()} className="text-foreground underline underline-offset-2">
              {t("Try again")}
            </button>
          </div>
        ) : groups.length === 0 ? (
          <div className="px-2 py-3 text-small text-faint-foreground">{pool.length ? t("No matching labels") : t("This repository has no labels yet")}</div>
        ) : (
          groups.map((g) => {
            const priority = g.key === "label:priority"
            const name = facetName(g)
            return (
              <div key={g.key} role="group" aria-label={name}>
                <div className="px-2 pb-0.5 pt-1.5 text-caption text-faint-foreground">{priority ? `${name} · ${t("one at a time")}` : name}</div>
                {g.labels.map((l) => {
                  const on = picked.includes(l.name)
                  return (
                    <button
                      key={l.name}
                      data-option
                      aria-pressed={on}
                      onClick={() => toggle(l.name)}
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-small hover:bg-accent focus-inset focus-visible:bg-accent"
                    >
                      <Check className={cn("size-3.5 shrink-0", !on && "invisible")} />
                      {/* design-allow: a label's own colour from GitHub, as data */}
                      <span aria-hidden className="size-2 shrink-0 rounded-full bg-muted" style={l.color ? { backgroundColor: `#${l.color}` } : undefined} />
                      <span className={cn("min-w-0 wrap-anywhere", on && "font-medium")}>{l.name}</span>
                      {l.description && <span className="min-w-0 flex-1 truncate text-caption text-faint-foreground">{l.description}</span>}
                    </button>
                  )
                })}
              </div>
            )
          })
        )}
      </div>
      {pending > 0 && <div className="shrink-0 border-t px-3 py-1.5 text-caption text-faint-foreground">{t("Saved to GitHub when this closes")}</div>}
    </>
  )
}

/** A label as GitHub colours it: the colour is the user's, so only on a dot; the text stays in theme colours. */
export function LabelChip({ label, compact }: { label: Label; compact?: boolean }) {
  return (
    <span
      title={label.description ?? undefined}
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-sm border text-caption text-muted-foreground", compact ? "h-[18px] max-w-[140px] px-1" : "h-5 max-w-[200px] px-1.5")}
    >
      {/* design-allow: a label's own colour from GitHub, as data */}
      {label.color && <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `#${label.color}` }} />}
      <span className="truncate">{label.name}</span>
    </span>
  )
}

export function Labels({ labels }: { labels: Label[] }) {
  if (!labels.length) return null
  return (
    <span className="flex flex-wrap gap-1">
      {labels.map((l) => (
        <LabelChip key={l.name} label={l} />
      ))}
    </span>
  )
}

/**
 * Changing an issue's or a pull request's labels from its detail: a pencil after them, or a tag
 * standing in for them where none are shown yet (`tag`).
 */
export function EditLabels({ projectId, number, labels, tag }: { projectId: string; number: number; labels: Label[]; tag?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <LabelPicker projectId={projectId} number={number} labels={labels} open={open} onOpenChange={setOpen}>
      <IconButton label={t("Edit labels")} tooltip size="icon-sm" className="-my-1 text-faint-foreground">
        {tag ? <Tag /> : <Pencil />}
      </IconButton>
    </LabelPicker>
  )
}
