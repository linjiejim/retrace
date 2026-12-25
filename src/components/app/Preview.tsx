import { lazy, Suspense, useEffect, useRef, useState } from "react"
import { formatBytes } from "@/lib/format"
import { isImage, isMarkdown, isSvg } from "@/lib/filetype"
import { openImages, type ViewImage } from "@/lib/image-view"
import { queryClient } from "@/lib/query"
import { prefs, ui, useStore } from "@/lib/store"
import type { FileChange, FileContent, FileList, Target } from "@/lib/types"
import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"
import { fileContentQuery, targetKey, useFileContent } from "@/hooks/queries"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"
import { Skeleton } from "@/components/ui/skeleton"
import { StateView } from "@/components/ui/state"
import { zoomable } from "./ImageViewer"
import type { NoteLayer } from "./NoteCard"

const TextPreview = lazy(() => import("./DiffViews").then((m) => ({ default: m.TextPreview })))
const Markdown = lazy(() => import("./Markdown"))

function Loading() {
  const shown = useDelayedFlag(true)
  if (!shown) return null
  return (
    <div className="space-y-2 p-3">
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-3" />
      ))}
    </div>
  )
}

const dataUrl = (c: FileContent) => `data:${c.mime};base64,${c.data}`

/** One version of an image file, for the viewer: read when it's shown there (or taken from what the page has). */
function viewImage(projectId: string, target: Target, path: string, side: "new" | "old" = "new", oldPath: string | null = null, label?: string): ViewImage {
  return {
    name: label ? `${path} · ${label}` : path,
    load: async () => {
      const c = await queryClient.fetchQuery(fileContentQuery(projectId, target, path, side, oldPath))
      if (c?.tooLarge) throw new Error(t("Images over 8 MB aren't previewed."))
      if (!c?.data || !c.mime) throw new Error(t("This file can't be previewed."))
      return dataUrl(c)
    },
  }
}

const folder = (path: string) => path.slice(0, path.lastIndexOf("/") + 1)

/** Opens an image file large, with the other images of its folder in the same version. */
function openFileImage(projectId: string, target: Target, path: string, from: HTMLElement) {
  const listed = queryClient.getQueryData<FileList>(["files", projectId, targetKey(target)])?.paths ?? []
  const near = listed.filter((p) => isImage(p) && folder(p) === folder(path)).sort((a, b) => a.localeCompare(b))
  const paths = near.includes(path) ? near : [path]
  openImages(
    paths.map((p) => viewImage(projectId, target, p)),
    paths.indexOf(path),
    from,
  )
}

/** Opens one side of a changed image large, with every changed image's before and after to page through. */
function openChangedImage(projectId: string, target: Target, images: FileChange[], path: string, side: "new" | "old", from: HTMLElement) {
  const all = images.flatMap((f) => [
    ...(f.status === "added" || f.status === "untracked" ? [] : [{ f, side: "old" as const }]),
    ...(f.status === "deleted" ? [] : [{ f, side: "new" as const }]),
  ])
  openImages(
    all.map((x) => viewImage(projectId, target, x.f.path, x.side, x.side === "old" ? x.f.oldPath : null, x.f.status === "deleted" ? t("Deleted") : x.f.status === "added" || x.f.status === "untracked" ? t("Added") : x.side === "old" ? t("Before") : t("After"))),
    all.findIndex((x) => x.f.path === path && x.side === side),
    from,
  )
}

/** A file of the selected version: highlighted text, an image, or rendered Markdown. `layer`: notes can be written on it. */
export function FilePreview({ projectId, target, path, layer }: { projectId: string; target: Target; path: string; layer?: NoteLayer }) {
  const content = useFileContent(projectId, target, path)
  const rendered = useStore(prefs, (s) => s.rendered)
  if (content.isError) return <StateView size="sm" kind="error" description={content.error.message} onRetry={() => content.refetch()} />
  if (content.data === undefined) return <Loading />
  const c = content.data
  if (!c) return <StateView size="sm" kind="empty" title={t("Not in this version")} description={t("Pick another commit, or another file on the left.")} />
  if (c.tooLarge) return <StateView size="sm" kind="empty" title={t("File too large")} description={t("{size}, over the preview limit.", { size: formatBytes(c.size) })} />
  if (c.data && c.mime && (!isSvg(path) || rendered || c.text == null)) return <ImageView src={dataUrl(c)} size={c.size} name={path} onOpen={(from) => openFileImage(projectId, target, path, from)} />
  if (c.text == null) return <StateView size="sm" kind="empty" title={t("Binary file")} description={t("{size}, can't be previewed.", { size: formatBytes(c.size) })} />
  return (
    <Suspense fallback={<Loading />}>
      {isMarkdown(path) && rendered ? <Markdown text={c.text} path={path} projectId={projectId} target={target} layer={layer} /> : <TextPreview name={path} text={c.text} layer={layer} />}
    </Suspense>
  )
}

function ImageView({ src, size, name, label, className, onOpen }: { src: string; size: number; name: string; label?: string; className?: string; onOpen: (from: HTMLElement) => void }) {
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null)
  const tiny = !!dims && dims.w <= 64 && dims.h <= 64
  return (
    <figure className={cn("flex h-full min-h-0 min-w-0 flex-col gap-2 p-4", className)}>
      <div className="flex min-h-0 flex-1 items-center justify-center">
        <img
          src={src}
          alt=""
          draggable={false}
          {...zoomable(name, onOpen)}
          onLoad={(e) => setDims({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          // Icons are shown at least 128px wide, without blurring.
          className={cn("bg-checker max-h-full max-w-full cursor-zoom-in rounded-xs object-contain ring-1 ring-border", tiny && "min-w-32 [image-rendering:pixelated]")}
        />
      </div>
      <figcaption className="shrink-0 text-center text-caption tabular text-faint-foreground">
        {label && <span className="mr-2 font-medium text-muted-foreground">{label}</span>}
        {dims && `${dims.w} × ${dims.h} · `}
        {formatBytes(size)}
      </figcaption>
    </figure>
  )
}

/**
 * A changed image: before and after, side by side or stacked like the diff. `images`: every changed
 * image, which opening one large pages through.
 */
export function ImageCompare({ projectId, target, change, images }: { projectId: string; target: Target; change: FileChange; images: FileChange[] }) {
  const old = useFileContent(projectId, target, change.path, "old", change.oldPath)
  const neu = useFileContent(projectId, target, change.path, "new")
  const diffStyle = useStore(prefs, (s) => s.diffStyle)
  const failed = old.error ?? neu.error
  if (failed) return <StateView size="sm" kind="error" description={failed.message} onRetry={() => (old.refetch(), neu.refetch())} />
  if (old.data === undefined || neu.data === undefined) return <Loading />
  const sides = [
    { label: "before", c: old.data },
    { label: "after", c: neu.data },
  ].filter((s): s is { label: string; c: FileContent } => !!s.c)
  if (sides.some((s) => s.c.tooLarge)) return <StateView size="sm" kind="empty" title={t("Image too large")} description={t("Images over 8 MB aren't previewed.")} />
  if (sides.length === 0 || sides.some((s) => !s.c.data)) return <StateView size="sm" kind="empty" title={t("Binary file")} description={t("This file can't be previewed.")} />
  return (
    <div className={cn("grid h-full min-h-0", sides.length === 2 && (diffStyle === "split" ? "grid-cols-2 divide-x" : "grid-rows-2 divide-y"))}>
      {sides.map((s) => (
        <ImageView
          key={s.label}
          src={dataUrl(s.c)}
          size={s.c.size}
          name={change.path}
          onOpen={(from) => openChangedImage(projectId, target, images, change.path, s.label === "before" ? "old" : "new", from)}
          label={sides.length === 2 ? (s.label === "before" ? t("Before") : t("After")) : s.label === "before" ? t("Deleted") : t("Added")}
          className="min-h-0"
        />
      ))}
    </div>
  )
}

/** Changed images for continuous reading, where the patch only says "binary": shown above the text diffs. */
export function ImageStrip({ projectId, target, images }: { projectId: string; target: Target; images: FileChange[] }) {
  const jump = useStore(ui, (s) => s.jump)
  const root = useRef<HTMLDivElement>(null)
  // A picked image scrolls into view; also on mount, since the strip can appear after the pick
  // (the diff view mounts its header once the patch has loaded).
  useEffect(() => {
    const path = ui.get().file?.path
    if (path && images.some((f) => f.path === path)) root.current?.querySelector(`[data-image="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "start" })
  }, [jump, images])
  return (
    <div ref={root} className="border-b">
      {images.map((c) => (
        <section key={c.path} data-image={c.path} className="border-b last:border-b-0">
          <div className="flex h-8 items-center px-3 font-mono text-caption text-muted-foreground">
            <span className="min-w-0 truncate">{c.path}</span>
          </div>
          <div className="h-[240px]">
            <WhenVisible>
              <ImageCompare projectId={projectId} target={target} change={c} images={images} />
            </WhenVisible>
          </div>
        </section>
      ))}
    </div>
  )
}

/** Mounts its children once they come near the scroll viewport, so a commit with hundreds of images reads only those in view. */
function WhenVisible({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el || seen) return
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setSeen(true), { rootMargin: "600px 0px" })
    io.observe(el)
    return () => io.disconnect()
  }, [seen])
  return (
    <div ref={ref} className="h-full">
      {seen && children}
    </div>
  )
}
