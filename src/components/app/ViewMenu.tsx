import { useMemo, useRef, useState } from "react"
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, LayoutList, Pencil, Plus, Rows3, Save, Search, Tags, Trash2, Undo2, X } from "lucide-react"
import { builtinViews, EMPTY_BOARD, isBuiltin, newId, sameShape, savedViews, SORTS, usesLabelGroups, type Facets, type GhSection, type Grouping, type LabelGroup, type ListShape, type SavedView, type SortKey } from "@/lib/board"
import { updateBoard } from "@/lib/commands"
import { t } from "@/lib/i18n"
import { s as kit } from "@/lib/strings"
import type { Label } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Button, IconButton } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { notify } from "@/components/ui/toast"
import { useBoard, useRepoLabels } from "@/hooks/queries"

// The GitHub sections' views: the first button of the row under the title row, its menu (saved
// views, grouping, order), and the dialogs it opens. Views and label groups live in config.json.

const SORT_LABEL: Record<SortKey, () => string> = { recent: () => t("Most recent"), created: () => t("Newest opened"), priority: () => t("Priority") }

/** Only the facets that are set, so a saved view doesn't carry cleared ones. */
const setFacets = (f: Facets): Facets => Object.fromEntries(Object.entries(f).filter(([, v]) => v?.length))

/**
 * The view button: the view the list was last set from (a dot when it has been changed since), and
 * a menu to pick another, group and sort the list, and save it.
 */
export function ViewMenu({
  projectId,
  section,
  viewer,
  shape,
  groupings,
  count,
  onPick,
  onShape,
  onLabelGroups,
  compact,
}: {
  projectId: string
  section: GhSection
  viewer: string | null
  shape: ListShape & { view: string }
  groupings: Grouping[]
  /** How many of the listed items a view shows; null when it reads another state. */
  count: (view: ListShape) => number | null
  onPick: (view: SavedView) => void
  onShape: (change: Partial<ListShape>) => void
  /** Issues and pull requests: edit the project's label groups. */
  onLabelGroups?: () => void
  /** A narrow row: the icon only, the name on hover. */
  compact?: boolean
}) {
  const board = useBoard().data ?? EMPTY_BOARD
  const builtins = builtinViews(section, viewer)
  const own = savedViews(board, section, projectId)
  // A view deleted since reads as 「全部」, with the dot when the list differs from it.
  const current = [...own, ...builtins].find((v) => v.id === shape.view) ?? builtins[0]
  const changed = !sameShape(current, shape)
  const mine = !isBuiltin(current.id)
  const [dialog, setDialog] = useState<"new" | "edit" | null>(null)
  // A dialog opens once the menu has closed (and handed the focus back).
  const afterMenu = useRef<(() => void) | null>(null)
  const later = (start: () => void) => () => (afterMenu.current = start)

  const groupLabel = groupings.find((g) => g.key === shape.group)?.label
  // Label groups are a project's own: a view that uses them can't be offered everywhere.
  const local = usesLabelGroups(shape)

  const save = () => updateBoard((b) => ({ ...b, views: b.views.map((v) => (v.id === current.id ? { ...v, state: shape.state, facets: setFacets(shape.facets), group: shape.group, sort: shape.sort } : v)) }))
  const remove = () => {
    const gone = current
    let at = -1
    updateBoard((b) => {
      at = b.views.findIndex((v) => v.id === gone.id)
      return { ...b, views: b.views.filter((v) => v.id !== gone.id) }
    }).then((ok) => {
      if (!ok) return
      onPick(builtins[0])
      notify.undo(t("Deleted the view “{name}”", { name: gone.name }), () =>
        updateBoard((b) => ({ ...b, views: [...b.views.slice(0, Math.max(0, at)), gone, ...b.views.slice(Math.max(0, at))] })).then((back) => back && onPick(gone)),
      )
    })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label={changed ? t("View: {name}, changed", { name: current.name }) : t("View: {name}", { name: current.name })}
            title={compact ? current.name : undefined}
            className="inline-flex h-[26px] max-w-[200px] shrink-0 items-center gap-1.5 rounded-sm px-2 text-small font-medium text-foreground hover:bg-accent data-[state=open]:bg-pressed [&>svg]:size-3.5 [&>svg]:shrink-0"
          >
            <LayoutList className="text-muted-foreground" />
            {!compact && <span className="min-w-0 truncate">{current.name}</span>}
            {changed && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />}
            <ChevronDown className="text-faint-foreground" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className="w-64"
          onCloseAutoFocus={() => {
            const start = afterMenu.current
            afterMenu.current = null
            start?.()
          }}
        >
          <DropdownMenuRadioGroup value={current.id} onValueChange={(id) => onPick([...own, ...builtins].find((v) => v.id === id) ?? builtins[0])}>
            {own.map((v) => (
              <ViewItem key={v.id} view={v} count={count(v)} />
            ))}
            {own.length > 0 && <DropdownMenuSeparator />}
            {builtins.map((v) => (
              <ViewItem key={v.id} view={v} count={count(v)} />
            ))}
          </DropdownMenuRadioGroup>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <Rows3 />
              {t("Group by")}
              {groupLabel && <span className="ml-auto min-w-0 truncate text-caption text-faint-foreground">{groupLabel}</span>}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={shape.group ?? ""} onValueChange={(g) => onShape({ group: g || null })}>
                <DropdownMenuRadioItem value="">{t("No grouping")}</DropdownMenuRadioItem>
                {groupings.map((g) => (
                  <DropdownMenuRadioItem key={g.key} value={g.key}>
                    <span className="min-w-0 truncate">{g.label}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          {section !== "actions" && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>
                <ArrowUpDown />
                {t("Sort by")}
                <span className="ml-auto text-caption text-faint-foreground">{SORT_LABEL[shape.sort]()}</span>
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                <DropdownMenuRadioGroup value={shape.sort} onValueChange={(v) => onShape({ sort: v as SortKey })}>
                  {SORTS.map((s) => (
                    <DropdownMenuRadioItem key={s} value={s}>
                      {SORT_LABEL[s]()}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          <DropdownMenuSeparator />
          {changed && mine && !(local && current.project === null) && (
            <DropdownMenuItem onSelect={() => void save()}>
              <Save />
              <span className="min-w-0 truncate">{t("Save to “{name}”", { name: current.name })}</span>
            </DropdownMenuItem>
          )}
          {changed && (
            <DropdownMenuItem onSelect={() => onPick(current)}>
              <Undo2 />
              {t("Undo changes")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={later(() => setDialog("new"))}>
            <Plus />
            {t("Save as a new view…")}
          </DropdownMenuItem>
          {mine && (
            <DropdownMenuItem onSelect={later(() => setDialog("edit"))}>
              <Pencil />
              {t("Edit view…")}
            </DropdownMenuItem>
          )}
          {onLabelGroups && (
            <DropdownMenuItem onSelect={later(onLabelGroups)}>
              <Tags />
              {t("Label groups…")}
            </DropdownMenuItem>
          )}
          {mine && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem tone="danger" onSelect={remove}>
                <Trash2 />
                {t("Delete view")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === "new" && (
        <ViewDialog
          title={t("Save as a new view")}
          action={t("Save view")}
          initial={{ name: "", everywhere: false }}
          local={local}
          onClose={() => setDialog(null)}
          onDone={async (name, everywhere) => {
            const view: SavedView = { id: newId("v"), name, section, project: everywhere ? null : projectId, state: shape.state, facets: setFacets(shape.facets), group: shape.group, sort: shape.sort }
            if (await updateBoard((b) => ({ ...b, views: [...b.views, view] }))) onPick(view)
          }}
        />
      )}
      {dialog === "edit" && (
        <ViewDialog
          title={t("Edit view")}
          action={t("Save")}
          initial={{ name: current.name, everywhere: current.project === null }}
          local={usesLabelGroups(current)}
          onClose={() => setDialog(null)}
          onDone={async (name, everywhere) => {
            await updateBoard((b) => ({ ...b, views: b.views.map((v) => (v.id === current.id ? { ...v, name, project: everywhere ? null : projectId } : v)) }))
          }}
        />
      )}
    </>
  )
}

function ViewItem({ view, count }: { view: SavedView; count: number | null }) {
  return (
    <DropdownMenuRadioItem value={view.id}>
      <span className="min-w-0 flex-1 truncate">{view.name}</span>
      {count !== null && <span className="shrink-0 tabular text-caption text-faint-foreground">{count}</span>}
    </DropdownMenuRadioItem>
  )
}

/** Naming a view, and whether every project offers it. */
function ViewDialog({
  title,
  action,
  initial,
  local,
  onDone,
  onClose,
}: {
  title: string
  action: string
  initial: { name: string; everywhere: boolean }
  /** It uses this project's label groups: only this project can offer it. */
  local: boolean
  onDone: (name: string, everywhere: boolean) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(initial.name)
  const [everywhere, setEverywhere] = useState(initial.everywhere && !local)
  const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (!clean || busy) return
    setBusy(true)
    await onDone(clean, everywhere)
    onClose()
  }
  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent size="sm">
        <DialogHeader title={title} />
        <form onSubmit={submit}>
          <DialogBody className="space-y-3">
            <Field label={t("Name")}>
              <Input autoFocus value={name} maxLength={80} placeholder={t("For agents")} onChange={(e) => setName(e.target.value)} />
            </Field>
            <label className={cn("flex items-start gap-2 text-body", local && "text-faint-foreground")}>
              <Checkbox className="mt-0.5" disabled={local} checked={everywhere} onCheckedChange={(v) => setEverywhere(v === true)} />
              <span>
                {t("Offer it in every project")}
                <span className="block text-caption text-faint-foreground">
                  {local ? t("It uses this project's label groups, so it stays in this project") : t("Picked in one, it stays picked as you switch projects")}
                </span>
              </span>
            </label>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              {kit().cancel}
            </Button>
            <Button type="submit" variant="primary" disabled={!name.trim()} loading={busy}>
              {action}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// ---------- label groups ----------

/**
 * A project's label groups: add, rename and delete them, and pick and order their labels from the
 * repository's. Every change is kept at once.
 */
export function LabelGroupsDialog({ projectId, onClose }: { projectId: string; onClose: () => void }) {
  const board = useBoard().data ?? EMPTY_BOARD
  const groups = useMemo(() => board.labelGroups[projectId] ?? [], [board, projectId])
  const known = useRepoLabels(projectId, true)
  const [name, setName] = useState("")
  const save = (change: (groups: LabelGroup[]) => LabelGroup[]) =>
    updateBoard((b) => {
      const next = change(b.labelGroups[projectId] ?? [])
      const labelGroups = { ...b.labelGroups }
      if (next.length) labelGroups[projectId] = next
      else delete labelGroups[projectId]
      return { ...b, labelGroups }
    })
  const edit = (id: string, change: Partial<LabelGroup>) => save((list) => list.map((g) => (g.id === id ? { ...g, ...change } : g)))
  const remove = (group: LabelGroup) => {
    let at = -1
    save((list) => {
      at = list.findIndex((g) => g.id === group.id)
      return list.filter((g) => g.id !== group.id)
    }).then((ok) => ok && notify.undo(t("Deleted the group “{name}”", { name: group.name }), () => save((list) => [...list.slice(0, Math.max(0, at)), group, ...list.slice(Math.max(0, at))])))
  }
  const add = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = name.trim()
    if (!clean) return
    save((list) => [...list, { id: newId("g"), name: clean, labels: [] }])
    setName("")
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        size="md"
        // Esc in a group's name being changed puts the name back; the dialog stays.
        onEscapeKeyDown={(e) => document.activeElement instanceof HTMLElement && document.activeElement.dataset.changed && e.preventDefault()}
      >
        <DialogHeader title={t("Label groups")} description={t("Labels that go together, like who does it or how far along it is. Each group filters and groups the lists on its own, in the order set here.")} />
        <DialogBody className="space-y-3 pb-3">
          {groups.map((g) => (
            <GroupCard key={g.id} group={g} groups={groups} known={known} onChange={(change) => edit(g.id, change)} onDelete={() => remove(g)} />
          ))}
          <form onSubmit={add} className="flex items-center gap-2">
            <Input value={name} maxLength={80} placeholder={t("Who does it")} aria-label={t("New group's name")} onChange={(e) => setName(e.target.value)} className="flex-1" />
            <Button type="submit" variant="secondary" disabled={!name.trim()}>
              <Plus />
              {t("Add group")}
            </Button>
          </form>
        </DialogBody>
        <DialogFooter>
          <Button variant="primary" onClick={onClose}>
            {t("Done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** Enter or leaving the field keeps the name; Esc, or an empty name, puts back what it was. */
function NameInput({ initial, onDone }: { initial: string; onDone: (name: string) => void }) {
  const [value, setValue] = useState(initial)
  const done = () => {
    const clean = value.trim()
    if (clean && clean !== initial) onDone(clean)
    else setValue(initial)
  }
  return (
    <input
      value={value}
      maxLength={80}
      aria-label={t("Label group name")}
      data-changed={value !== initial || undefined}
      onChange={(e) => setValue(e.target.value)}
      onBlur={done}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur()
        if (e.key === "Escape") setValue(initial)
      }}
      className="h-7 min-w-0 flex-1 rounded-sm bg-transparent px-2 text-body font-medium hover:bg-accent focus:bg-background focus-inset"
    />
  )
}

function Dot({ label }: { label: Label | undefined }) {
  // design-allow: a label's own colour from GitHub, as data
  return <span aria-hidden className="size-2 shrink-0 rounded-full bg-muted" style={label?.color ? { backgroundColor: `#${label.color}` } : undefined} />
}

function GroupCard({
  group,
  groups,
  known,
  onChange,
  onDelete,
}: {
  group: LabelGroup
  groups: LabelGroup[]
  known: ReturnType<typeof useRepoLabels>
  onChange: (change: Partial<LabelGroup>) => void
  onDelete: () => void
}) {
  const byName = useMemo(() => new Map((known.data ?? []).map((l) => [l.name, l])), [known.data])
  const move = (i: number, by: number) => {
    const labels = [...group.labels]
    ;[labels[i], labels[i + by]] = [labels[i + by], labels[i]]
    onChange({ labels })
  }
  return (
    <section className="rounded-md border">
      <div className="flex items-center gap-1 border-b p-1">
        <NameInput key={group.name} initial={group.name} onDone={(name) => onChange({ name })} />
        <IconButton label={t("Delete label group")} size="icon-sm" className="text-muted-foreground" onClick={onDelete}>
          <Trash2 />
        </IconButton>
      </div>
      {group.labels.length > 0 && (
        <ol className="py-1">
          {group.labels.map((n, i) => (
            <li key={n} className="flex h-7 items-center gap-2 pl-3 pr-1 text-body">
              <Dot label={byName.get(n)} />
              <span className="min-w-0 flex-1 truncate">{n}</span>
              {known.isSuccess && !byName.has(n) && <span className="shrink-0 text-caption text-faint-foreground">{t("Not in the repository")}</span>}
              <IconButton label={t("Move up")} size="icon-sm" className={cn("text-muted-foreground", i === 0 && "invisible")} onClick={() => move(i, -1)}>
                <ArrowUp />
              </IconButton>
              <IconButton label={t("Move down")} size="icon-sm" className={cn("text-muted-foreground", i === group.labels.length - 1 && "invisible")} onClick={() => move(i, 1)}>
                <ArrowDown />
              </IconButton>
              <IconButton label={t("Take {label} out", { label: n })} size="icon-sm" className="text-muted-foreground" onClick={() => onChange({ labels: group.labels.filter((x) => x !== n) })}>
                <X />
              </IconButton>
            </li>
          ))}
        </ol>
      )}
      <div className={cn("px-1 pb-1", !group.labels.length && "pt-1")}>
        <AddLabels group={group} groups={groups} known={known} onChange={(labels) => onChange({ labels })} />
      </div>
    </section>
  )
}

/** The repository's labels to tick into a group; one in another group says which. */
function AddLabels({ group, groups, known, onChange }: { group: LabelGroup; groups: LabelGroup[]; known: ReturnType<typeof useRepoLabels>; onChange: (labels: string[]) => void }) {
  const [q, setQ] = useState("")
  const query = q.trim().toLowerCase()
  const owner = (name: string) => groups.find((g) => g.id !== group.id && g.labels.includes(name))
  const list = (known.data ?? []).filter((l) => !query || l.name.toLowerCase().includes(query) || !!l.description?.toLowerCase().includes(query))
  return (
    <Popover onOpenChange={(o) => !o && setQ("")}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" className="text-muted-foreground">
          <Plus />
          {t("Add labels")}
        </Button>
      </PopoverTrigger>
      <PopoverContent aria-label={t("Add labels")} className="flex w-72 flex-col p-0" align="start">
        <label className="m-1.5 flex h-7 shrink-0 items-center gap-1.5 rounded-sm px-2 text-faint-foreground ring-1 ring-border focus-within:ring-ring">
          <Search className="size-3.5 shrink-0" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t("Filter labels")}
            aria-label={t("Filter labels")}
            className="w-full min-w-0 bg-transparent text-small text-foreground outline-none placeholder:text-faint-foreground"
          />
        </label>
        <div className="min-h-0 max-h-72 overflow-y-auto overscroll-contain px-1 pb-1">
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
          ) : list.length === 0 ? (
            <div className="px-2 py-3 text-small text-faint-foreground">{known.data?.length ? t("No matching labels") : t("This repository has no labels yet")}</div>
          ) : (
            list.map((l) => {
              const on = group.labels.includes(l.name)
              const other = owner(l.name)
              return (
                <button
                  key={l.name}
                  aria-pressed={on}
                  disabled={!!other}
                  onClick={() => onChange(on ? group.labels.filter((n) => n !== l.name) : [...group.labels, l.name])}
                  className="flex w-full items-center gap-2 rounded-sm px-2 py-1 text-left text-small hover:bg-accent focus-inset focus-visible:bg-accent disabled:hover:bg-transparent"
                >
                  <Check className={cn("size-3.5 shrink-0", !on && "invisible")} />
                  <Dot label={l} />
                  <span className={cn("min-w-0 wrap-anywhere", on && "font-medium", other && "text-faint-foreground")}>{l.name}</span>
                  <span className="min-w-0 flex-1 truncate text-caption text-faint-foreground">{other ? t("In “{group}”", { group: other.name }) : l.description}</span>
                </button>
              )
            })
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
