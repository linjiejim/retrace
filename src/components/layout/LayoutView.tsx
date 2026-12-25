import { createContext, Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { GripVertical } from "lucide-react"
import { edgesOf, hostView, isBuiltin, minSize, movePanel, PANEL_TITLE, removePanel, resize, type Edges, type Node, type PanelId, type Side } from "@/lib/layout"
import { createStore, prefs, previewPrefs, savePrefs, useStore } from "@/lib/store"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"
import { ResizeHandle } from "@/components/ui/resize-handle"
import { Tooltip } from "@/components/ui/tooltip"
import { Logo } from "@/components/app/Logo"
import { shell } from "@/lib/extensions"

interface PanelInfo extends Edges {
  id: PanelId
  /** False for focus mode: no grips to rearrange the views (its split still resizes). */
  editable: boolean
}
const PanelContext = createContext<PanelInfo>({ id: "graph", top: true, left: true, editable: true })
export const usePanel = () => useContext(PanelContext)

const INSIDE: PanelInfo = { id: "diff", top: false, left: false, editable: false }
/** A part inside a view with a `PanelHeader` of its own: a plain one, no grip, no title bar. */
export const InsidePanel = ({ children }: { children: ReactNode }) => <PanelContext.Provider value={INSIDE}>{children}</PanelContext.Provider>

/** A view's name, as shown: the built-in ones through t(), a host's as the host gave it. */
const titleOf = (id: PanelId) => (isBuiltin(id) ? t(PANEL_TITLE[id]) : (hostView(id)?.title ?? id))

const drag = createStore<{ id: PanelId | null; target: PanelId | null; side: Side | null; x: number; y: number }>({
  id: null,
  target: null,
  side: null,
  x: 0,
  y: 0,
})

/** Which part of a view the pointer is over: the middle swaps, the edges dock. */
function sideAt(rect: DOMRect, x: number, y: number): Side {
  const fx = (x - rect.left) / rect.width
  const fy = (y - rect.top) / rect.height
  if (fx > 0.3 && fx < 0.7 && fy > 0.3 && fy < 0.7) return "center"
  const d = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy }
  return (Object.keys(d) as (keyof typeof d)[]).reduce((a, b) => (d[a] <= d[b] ? a : b))
}

function startDrag(id: PanelId, e: React.PointerEvent) {
  e.preventDefault()
  drag.set({ id, target: null, side: null, x: e.clientX, y: e.clientY })
  document.body.style.cursor = "grabbing"
  const move = (ev: PointerEvent) => {
    const slot = document.elementsFromPoint(ev.clientX, ev.clientY).find((el) => el instanceof HTMLElement && el.dataset.panel) as HTMLElement | undefined
    const target = (slot?.dataset.panel as PanelId | undefined) ?? null
    const side = slot && target !== id ? sideAt(slot.getBoundingClientRect(), ev.clientX, ev.clientY) : null
    drag.set({ target: target !== id ? target : null, side, x: ev.clientX, y: ev.clientY })
  }
  const end = (commit: boolean) => {
    const { id: from, target, side } = drag.get()
    if (commit && from && target && side) prefs.set((p) => ({ layout: movePanel(p.layout, from, target, side) }))
    drag.set({ id: null, target: null, side: null })
    document.body.style.cursor = ""
    window.removeEventListener("pointermove", move)
    window.removeEventListener("pointerup", up)
    window.removeEventListener("keydown", key)
  }
  const up = () => end(true)
  const key = (ev: KeyboardEvent) => ev.key === "Escape" && end(false)
  window.addEventListener("pointermove", move)
  window.addEventListener("pointerup", up)
  window.addEventListener("keydown", key)
}

/**
 * The bar on top of every view: title-bar height and traffic-light inset when it touches those
 * edges. It is a size container (`@container/header`), so views hide secondary controls when narrow.
 * The view in the window's top-left corner also carries the logo (not in a host's shell, src/ext.ts).
 */
export function PanelHeader({ children, className }: { children?: ReactNode; className?: string }) {
  const { id, top, left, editable } = usePanel()
  // In a host's shell its sidebar has the window's corner (the traffic lights and the logo).
  const corner = top && left && !shell()
  // With no grip in front (a host's shell, focus mode) the content starts where the rows under it do:
  // the graph's sections over its second row's first icon (20px), the others over their list (12px).
  const start = editable ? "pl-0.5" : id === "graph" ? "pl-5" : "pl-3"
  return (
    <div
      data-tauri-drag-region={top || undefined}
      className={cn(
        "group/header @container/header flex min-w-0 shrink-0 items-center gap-1 overflow-hidden border-b pr-2",
        top ? "h-[38px]" : "h-[34px]",
        corner ? "pl-[74px]" : start,
        className,
      )}
    >
      {editable && <Tooltip content={t("Drag “{name}” to rearrange", { name: titleOf(id) })} delayDuration={600}>
        <button
          aria-label={t("Move “{name}”", { name: titleOf(id) })}
          onPointerDown={(e) => startDrag(id, e)}
          className="inline-flex h-6 w-4 shrink-0 cursor-grab items-center justify-center rounded-xs text-faint-foreground opacity-0 hover:bg-accent hover:text-foreground focus-visible:opacity-100 group-hover/header:opacity-100"
        >
          <GripVertical className="size-3.5" />
        </button>
      </Tooltip>}
      {corner && <Brand />}
      {children}
    </div>
  )
}

function Brand() {
  return <Logo className="mr-1.5" />
}

const OVERLAY: Record<Side, string> = {
  left: "inset-y-0 left-0 w-1/2",
  right: "inset-y-0 right-0 w-1/2",
  top: "inset-x-0 top-0 h-1/2",
  bottom: "inset-x-0 bottom-0 h-1/2",
  center: "inset-[12%]",
}
const SIDE_LABEL: Record<Side, string> = { left: "Dock left", right: "Dock right", top: "Dock above", bottom: "Dock below", center: "Swap places" }

/** Only this subscribes to the drag store, so dragging repaints overlays, not the views. */
function DropOverlay({ id }: { id: PanelId }) {
  const dragging = useStore(drag, (s) => s.id)
  const target = useStore(drag, (s) => s.target)
  const side = useStore(drag, (s) => s.side)
  if (!dragging || dragging === id) return null
  return (
    <div className="pointer-events-none absolute inset-0 z-(--z-float)">
      {target === id && side && (
        <div className={cn("absolute flex items-center justify-center rounded-md bg-primary-subtle/90 ring-2 ring-primary transition-all duration-(--duration-fast)", OVERLAY[side])}>
          <span className="rounded-sm bg-popover px-2 py-1 text-small font-medium shadow-popover">{t(SIDE_LABEL[side])}</span>
        </div>
      )}
    </div>
  )
}

function Slot({ id, edges, editable, render }: { id: PanelId; edges: Edges; editable: boolean; render: (id: PanelId) => ReactNode }) {
  const info = useMemo(() => ({ id, editable, ...edges }), [id, editable, edges])
  const content = useMemo(() => render(id), [render, id])
  return (
    <PanelContext.Provider value={info}>
      <div data-panel={id} className="relative flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden">
        {content}
        <DropOverlay id={id} />
      </div>
    </PanelContext.Provider>
  )
}

function DragLabel() {
  const dragging = useStore(drag, (s) => s.id)
  const x = useStore(drag, (s) => s.x)
  const y = useStore(drag, (s) => s.y)
  if (!dragging) return null
  return (
    <div className="pointer-events-none fixed z-(--z-overlay) rounded-sm bg-inverse px-2 py-1 text-caption text-inverse-foreground" style={{ left: x + 12, top: y + 12 }}>
      {t("Move “{name}”", { name: titleOf(dragging) })} · {t("Esc to cancel")}
    </div>
  )
}

function visible(node: Node, hidden: Set<PanelId>): boolean {
  return node.type === "panel" ? !hidden.has(node.id) : node.children.some((c) => visible(c.node, hidden))
}

/** Which saved layout a view tree is: the main one, or focus mode's. */
type LayoutKey = "layout" | "focusLayout" | "shellLayout"

function Divider(props: { dir: "row" | "column"; path: number[]; a: number; b: number; mins: [number, number]; layout: Node; layoutKey: LayoutKey }) {
  const { dir, path, a, b, mins, layout, layoutKey } = props
  const ref = useRef<HTMLDivElement>(null)
  /** Sizes of the two neighbours along the split, in pixels. */
  const measure = useCallback((): [number, number] | null => {
    const prev = ref.current?.previousElementSibling?.getBoundingClientRect()
    const next = ref.current?.nextElementSibling?.getBoundingClientRect()
    if (!prev || !next) return null
    return dir === "row" ? [prev.width, next.width] : [prev.height, next.height]
  }, [dir])
  // Kept current for the handle's value (the first neighbour's size) and its bounds.
  const [size, setSize] = useState<[number, number] | null>(null)
  // Measured right after every layout change, not only when the observer next reports: a held arrow
  // key steps from the size the last press made.
  useLayoutEffect(() => {
    setSize(measure())
  }, [measure, layout])
  useEffect(() => {
    const prev = ref.current?.previousElementSibling
    const next = ref.current?.nextElementSibling
    if (!prev || !next) return
    const observer = new ResizeObserver(() => setSize(measure()))
    observer.observe(prev)
    observer.observe(next)
    return () => observer.disconnect()
  }, [measure, a, b])
  return (
    <div ref={ref} className={cn("relative shrink-0 bg-border", dir === "row" ? "w-px" : "h-px")}>
      {/* The first neighbour's trailing edge: the handle's value is that view's size along the split.
          No double-click reset: views dock anywhere, so a split has no default size of its own
          (the menu's layout reset puts back the whole default layout, focus mode's too). */}
      {size && (
        <ResizeHandle
          side={dir === "row" ? "right" : "bottom"}
          value={Math.round(size[0])}
          min={mins[0]}
          max={Math.max(mins[0], Math.round(size[0] + size[1] - mins[1]))}
          label={t("Resize the views")}
          onValueChange={(next) => {
            const px = measure()
            if (px) previewPrefs({ [layoutKey]: resize(layout, path, a, b, next - px[0], px, mins) })
          }}
          onValueCommit={savePrefs}
          // The kit's handle layer (--z-sticky) is above anything layered inside the views it reaches
          // over (the diff's sticky headers stay below 5); the drop preview (--z-float) covers it.
        />
      )}
    </div>
  )
}

function NodeView(props: {
  node: Node
  path: number[]
  layout: Node
  hidden: Set<PanelId>
  edges: Map<PanelId, Edges>
  editable: boolean
  layoutKey: LayoutKey
  render: (id: PanelId) => ReactNode
}) {
  const { node, path, layout, hidden, edges, editable, layoutKey, render } = props
  if (node.type === "panel") return <Slot id={node.id} edges={edges.get(node.id) ?? { top: false, left: false }} editable={editable} render={render} />
  const shown = node.children
    .map((c, i) => ({ c, i, w: minSize(c.node, "row", hidden), h: minSize(c.node, "column", hidden) }))
    .filter(({ c }) => visible(c.node, hidden))
  // A lone visible child of a fixed-size slot still fills the whole split.
  const lone = shown.length === 1
  // Weights of the visible slots, scaled to sum to 1: flex-grow factors summing below 1 would leave
  // space unclaimed (a view hidden next to them took the rest of the weight).
  const weight = shown.reduce((sum, { c }) => sum + (c.fixed ? 0 : c.size), 0) || 1
  const along = (s: (typeof shown)[number]) => (node.dir === "row" ? s.w : s.h)
  return (
    <div className={cn("flex h-full min-h-0 w-full min-w-0", node.dir === "row" ? "flex-row" : "flex-col")}>
      {shown.map((s, k) => {
        const { c, i } = s
        // Weighted slots share what's left from 0; fixed slots give way (down to their minimum) when
        // the window is too small; no slot goes below the minimum of what it holds.
        const flex = lone ? "1 1 0px" : c.fixed ? `0 1 ${c.size}px` : `${c.size / weight} 1 0px`
        return (
        <Fragment key={i}>
          {k > 0 && <Divider dir={node.dir} path={path} a={shown[k - 1].i} b={i} mins={[along(shown[k - 1]), along(s)]} layout={layout} layoutKey={layoutKey} />}
          <div className="relative overflow-hidden" style={{ flex, minWidth: s.w, minHeight: s.h }}>
            <NodeView {...props} node={c.node} path={[...path, i]} />
          </div>
        </Fragment>
        )
      })}
    </div>
  )
}

/**
 * Renders a saved layout (`layoutKey` says which; dividers write back to it); `hidden` views keep
 * their place in the tree but take no space. `editable` false: the views can't be rearranged.
 */
export function LayoutView({
  layout,
  layoutKey = "layout",
  hidden,
  editable = true,
  render,
}: {
  layout: Node
  layoutKey?: LayoutKey
  hidden: PanelId[]
  editable?: boolean
  render: (id: PanelId) => ReactNode
}) {
  const hiddenSet = useMemo(() => new Set(hidden), [hidden])
  const edges = useMemo(() => {
    let shown: Node | null = layout
    for (const id of hidden) shown = shown && removePanel(shown, id)
    return edgesOf(shown ?? layout)
  }, [layout, hidden])
  return (
    <>
      <NodeView node={layout} path={[]} layout={layout} hidden={hiddenSet} edges={edges} editable={editable} layoutKey={layoutKey} render={render} />
      <DragLabel />
    </>
  )
}
