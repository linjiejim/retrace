import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { createPortal } from "react-dom"
import { ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react"
import { closeImages, fitScale, toggleZoom, viewer, zoomAt, clampPlace, type Place, type Size } from "@/lib/image-view"
import { useStore } from "@/lib/observable"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"
import { PortalContainer } from "@/components/ui/layer"
import { IconButton } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { StateView } from "@/components/ui/state"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"

/**
 * Pictures opened large over the whole window (`openImages`): always dark, one at a time, ← / → to
 * the others of the set. The browser's own modal <dialog> keeps the focus in it and the page behind still.
 * It can open over a dialog of the kit's (a host's): it's a child of the body, takes its own clicks,
 * and its Esc and clicks aren't the other dialog's to close on.
 */
export function ImageViewer() {
  const open = useStore(viewer, (s) => s.images.length > 0)
  return open ? createPortal(<Viewer />, document.body) : null
}

/** Room left around a whole picture: the page buttons stand at its sides. */
const PAD = { x: 64, y: 20 }

/** A pinch on a Mac trackpad, as WebKit (the app's window) tells it; Chromium sends a wheel with ctrlKey. */
type GestureEvent = Event & { scale: number; clientX: number; clientY: number }

function Viewer() {
  const images = useStore(viewer, (s) => s.images)
  const at = useStore(viewer, (s) => s.at)
  const dialog = useRef<HTMLDialogElement>(null)
  const [layer, setLayer] = useState<HTMLDialogElement | null>(null)

  useLayoutEffect(() => {
    const el = dialog.current
    if (!el) return
    const { from } = viewer.get()
    if (!el.open) el.showModal()
    el.focus()
    setLayer(el)
    return () => {
      el.close()
      if (from?.isConnected) from.focus({ preventScroll: true })
    }
  }, [])

  // Before anything else that listens for Esc: one press closes just the picture.
  useEffect(() => {
    const onEscape = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return
      e.preventDefault()
      e.stopImmediatePropagation()
      closeImages()
    }
    window.addEventListener("keydown", onEscape, true)
    return () => window.removeEventListener("keydown", onEscape, true)
  }, [])

  // The one shown and its neighbours are read ahead, so paging doesn't wait.
  const asked = useRef(new Set<number>())
  const [read, setRead] = useState<Record<number, { src?: string; error?: string }>>({})
  const load = useCallback(
    (i: number) => {
      const image = images[i]
      if (!image?.load || image.src || asked.current.has(i)) return
      asked.current.add(i)
      image.load().then(
        (src) => setRead((r) => ({ ...r, [i]: { src } })),
        (e) => setRead((r) => ({ ...r, [i]: { error: e instanceof Error ? e.message : String(e) } })),
      )
    },
    [images],
  )
  useEffect(() => [at, at + 1, at - 1].forEach(load), [at, load])

  const image = images[at]
  const src = image.src ?? read[at]?.src
  const error = read[at]?.error
  const page = (dir: 1 | -1) => {
    const next = at + dir
    if (next >= 0 && next < images.length) viewer.set({ at: next })
  }

  const stage = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const measure = () => setRoom({ w: Math.max(1, el.clientWidth - 2 * PAD.x), h: Math.max(1, el.clientHeight - 2 * PAD.y) })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  // Its size once loaded, and where it is; no place of its own: the whole picture, in the middle.
  const [size, setSize] = useState<{ src: string; size: Size } | null>(null)
  const [moved, setMoved] = useState<{ src: string; place: Place } | null>(null)
  const img = size && size.src === src ? size.size : null
  const vector = !!src?.startsWith("data:image/svg")
  const fit = img && room ? fitScale(img, room, vector) : 1
  const placeOf = (m: typeof moved): Place => (m && m.src === src && img && room ? clampPlace({ ...m.place, scale: Math.max(fit, m.place.scale) }, img, room) : { scale: fit, x: 0, y: 0 })
  const place = placeOf(moved)
  const zoomed = place.scale > fit * 1.01
  // From where it is by then, not as last drawn: a pinch or a wheel can come several times a frame.
  const go = (next: (p: Place, img: Size, room: Size) => Place) => {
    if (src && img && room) setMoved((m) => ({ src, place: next(placeOf(m), img, room) }))
  }
  /** A point in the window, from the middle of the room. */
  const from = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect()
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) }
  }
  const step = (factor: number, point = { x: 0, y: 0 }) => go((p, i, r) => zoomAt(p, factor, point, i, r, vector))

  // Wheel and pinch: listened to by hand, since React's wheel listener can't keep the page from zooming.
  const latest = useRef({ step, from })
  latest.current = { step, from }
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const lines = e.deltaMode === 1 ? 16 : 1
      latest.current.step(Math.exp(-e.deltaY * lines * (e.ctrlKey ? 0.01 : 0.002)), latest.current.from(e))
    }
    let pinch = 1
    const start = (e: Event) => {
      e.preventDefault()
      pinch = 1
    }
    const change = (e: Event) => {
      e.preventDefault()
      const g = e as GestureEvent
      latest.current.step(g.scale / pinch, latest.current.from(g))
      pinch = g.scale
    }
    el.addEventListener("wheel", wheel, { passive: false })
    el.addEventListener("gesturestart", start)
    el.addEventListener("gesturechange", change)
    return () => {
      el.removeEventListener("wheel", wheel)
      el.removeEventListener("gesturestart", start)
      el.removeEventListener("gesturechange", change)
    }
  }, [])

  // Dragged while zoomed in; a click beside the picture that isn't a drag closes.
  const grab = useRef<{ x: number; y: number; place: Place; dragged: boolean; beside: boolean } | null>(null)
  const down = (e: PointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button")) return
    grab.current = { x: e.clientX, y: e.clientY, place, dragged: false, beside: !(e.target instanceof HTMLImageElement) }
  }
  const move = (e: PointerEvent) => {
    const g = grab.current
    if (!g) return
    const [dx, dy] = [e.clientX - g.x, e.clientY - g.y]
    if (!g.dragged && Math.hypot(dx, dy) < 4) return
    // Held only once it's a drag: a captured pointer's double-click would land on the stage, not the picture.
    if (!g.dragged) e.currentTarget.setPointerCapture(e.pointerId)
    g.dragged = true
    if (zoomed) go((_, i, r) => clampPlace({ ...g.place, x: g.place.x + dx, y: g.place.y + dy }, i, r))
  }
  const up = () => {
    const g = grab.current
    grab.current = null
    if (g && g.beside && !g.dragged) closeImages()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const act = {
      ArrowLeft: () => page(-1),
      ArrowRight: () => page(1),
      "+": () => step(1.5),
      "=": () => step(1.5),
      "-": () => step(1 / 1.5),
      "0": () => setMoved(null),
    }[e.key]
    if (!act) return
    e.preventDefault()
    e.stopPropagation()
    act()
  }

  const many = images.length > 1
  const label = image.name || t("Image")
  const slow = useDelayedFlag(!src && !error)
  return (
    <dialog
      ref={dialog}
      role="dialog"
      tabIndex={-1}
      aria-label={many ? t("{name}, image {n} of {total}", { name: label, n: at + 1, total: images.length }) : label}
      onCancel={(e) => {
        e.preventDefault()
        closeImages()
      }}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => e.stopPropagation()}
      // design-allow: the kit has no picture viewer; jim-uiux asks for the browser's own modal <dialog> here.
      className="dark pointer-events-auto fixed inset-0 m-0 h-dvh max-h-none w-dvw max-w-none select-none overflow-hidden bg-background text-foreground outline-none open:flex open:flex-col"
    >
      <PortalContainer.Provider value={layer}>
        {/* The window's title bar is under it: room for the traffic lights, and it still moves the window. */}
        <div data-tauri-drag-region className="flex h-[38px] shrink-0 items-center gap-1 pl-[84px] pr-2">
          <span data-tauri-drag-region className="flex min-w-0 flex-1 items-center gap-2 text-small">
            <span className="truncate">{image.name}</span>
            {many && (
              <span className="shrink-0 tabular text-muted-foreground">
                {at + 1} / {images.length}
              </span>
            )}
          </span>
          {img && (
            <>
              <IconButton label={`${t("Zoom out")}  -`} tooltipSide="bottom" size="icon-sm" disabled={!zoomed} onClick={() => step(1 / 1.5)}>
                <Minus />
              </IconButton>
              <span className="w-10 text-center text-caption tabular text-muted-foreground">{Math.round(place.scale * 100)}%</span>
              <IconButton label={`${t("Zoom in")}  +`} tooltipSide="bottom" size="icon-sm" onClick={() => step(1.5)}>
                <Plus />
              </IconButton>
            </>
          )}
          <IconButton label={`${t("Close")}  Esc`} tooltipSide="bottom" size="icon-sm" onClick={closeImages}>
            <X />
          </IconButton>
        </div>
        <div
          ref={stage}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={() => (grab.current = null)}
          onDoubleClick={(e) => e.target instanceof HTMLImageElement && go((p, i, r) => toggleZoom(p, from(e), i, r, vector))}
          className="relative min-h-0 flex-1 touch-none overflow-hidden"
        >
          {src && (
            <img
              key={src}
              src={src}
              alt={label}
              draggable={false}
              onLoad={(e) => setSize({ src, size: { w: e.currentTarget.naturalWidth || 512, h: e.currentTarget.naturalHeight || 512 } })}
              className={cn("bg-checker absolute left-1/2 top-1/2 max-w-none ring-1 ring-border", !img && "opacity-0", zoomed ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in", !vector && place.scale >= 3 && "[image-rendering:pixelated]")}
              style={img ? { width: img.w * place.scale, height: img.h * place.scale, transform: `translate(calc(-50% + ${place.x}px), calc(-50% + ${place.y}px))` } : undefined}
            />
          )}
          {error && (
            <div className="absolute inset-0 grid place-items-center">
              <StateView
                size="sm"
                kind="error"
                description={error}
                onRetry={() => {
                  asked.current.delete(at)
                  setRead(({ [at]: _, ...rest }) => rest)
                  load(at)
                }}
              />
            </div>
          )}
          {slow && (
            <div className="absolute inset-0 grid place-items-center">
              <Spinner />
            </div>
          )}
          {many && (
            <>
              <IconButton label={`${t("Previous image")}  ←`} tooltipSide="right" variant="secondary" disabled={at === 0} onClick={() => page(-1)} className="absolute left-4 top-1/2 -translate-y-1/2 rounded-full">
                <ChevronLeft />
              </IconButton>
              <IconButton label={`${t("Next image")}  →`} tooltipSide="left" variant="secondary" disabled={at === images.length - 1} onClick={() => page(1)} className="absolute right-4 top-1/2 -translate-y-1/2 rounded-full">
                <ChevronRight />
              </IconButton>
            </>
          )}
        </div>
      </PortalContainer.Provider>
    </dialog>
  )
}

/** What makes a picture on the page open large: a click, or Enter / Space with the focus on it. */
export function zoomable(name: string, open: (img: HTMLImageElement) => void) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": name ? t("Enlarge {name}", { name }) : t("Enlarge the image"),
    "data-zoom": "",
    onClick: (e: React.MouseEvent<HTMLImageElement>) => open(e.currentTarget),
    onKeyDown: (e: React.KeyboardEvent<HTMLImageElement>) => {
      if (e.key !== "Enter" && e.key !== " ") return
      e.preventDefault()
      open(e.currentTarget)
    },
  } as const
}
