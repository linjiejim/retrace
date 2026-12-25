// Loaded lazily: the Markdown parser only comes in when a Markdown file is previewed.
import { createContext, useContext, useMemo, useRef, useState } from "react"
import { Plus } from "lucide-react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import remarkCjkFriendly from "remark-cjk-friendly/parseOnly"
import remarkCjkStrikethrough from "remark-cjk-friendly-gfm-strikethrough/parseOnly"
import rehypeRaw from "rehype-raw"
import rehypeSanitize, { defaultSchema } from "rehype-sanitize"
import { openLink, openPreview } from "@/lib/commands"
import { resolvePath } from "@/lib/filetype"
import { openGallery } from "@/lib/image-view"
import { t } from "@/lib/i18n"
import { fenceHeader, rehypeNoteBlocks, ROW_SLOT, SLOT } from "@/lib/note-blocks"
import { blockFor } from "@/lib/notes"
import type { Target } from "@/lib/types"
import { useFileContent, usePrImage } from "@/hooks/queries"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"
import { zoomable } from "./ImageViewer"
import { NoteStack, type NoteLayer } from "./NoteCard"

const EXTERNAL = /^(https?:|mailto:)/i
/** `//host/path` is a web link too (protocol-relative). */
const web = (href: string) => (href.startsWith("//") ? `https:${href}` : href)

/**
 * Inline HTML is common in READMEs (`<p align="center"><img …>`): it is parsed, then cleaned with
 * GitHub's own allow-list, so no scripts, styles or event handlers survive.
 */
const schema = {
  ...defaultSchema,
  // <picture><source srcset> would let the browser fetch a remote image instead of the repository's.
  tagNames: (defaultSchema.tagNames ?? []).filter((tag) => tag !== "source" && tag !== "picture"),
  attributes: { ...defaultSchema.attributes, "*": [...(defaultSchema.attributes?.["*"] ?? []), "align"] },
}
/**
 * `compact`: inline in a card (a pull request's description), full width, without the page's own scroller and margins.
 * `remoteImages`: written on GitHub (a pull request and its comments), where screenshots are links to
 * the web: the backend fetches them (gh for GitHub's own, curl for other hosts). A Markdown file in
 * the repository never loads remote images.
 * `layer`: notes can be written on its paragraphs, list items and rows, and stand under them.
 */
export default function Markdown({
  text,
  path,
  projectId,
  target,
  compact,
  remoteImages,
  layer,
}: {
  text: string
  path: string
  projectId: string
  target: Target
  compact?: boolean
  remoteImages?: boolean
  layer?: NoteLayer
}) {
  const on = !!layer
  // Parsed again only when the text changes or notes are turned on: a note being typed or saved
  // redraws its own place (the slots read `Layer`), and nothing on the page loses its state.
  const { body, blocks } = useMemo(() => {
    const blocks: [number, number][] = []
    return { blocks, body: render(text, path, projectId, target, remoteImages, compact, on ? blocks : null) }
  }, [text, path, projectId, target, remoteImages, compact, on])
  // In a card the text uses the card's full width, like GitHub's PR page.
  if (compact) return <article className="markdown">{body}</article>
  return (
    <div className="selectable h-full overflow-y-auto">
      {layer ? (
        <Layer.Provider value={{ layer, blocks }}>
          <Noted layer={layer}>{body}</Noted>
        </Layer.Provider>
      ) : (
        <article data-gallery className="markdown mx-auto max-w-[860px] px-8 py-6">
          {body}
        </article>
      )}
    </div>
  )
}

function render(text: string, path: string, projectId: string, target: Target, remoteImages: boolean | undefined, compact: boolean | undefined, blocks: [number, number][] | null) {
  const components: Components = {
    a: ({ href, children }) => (
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault()
          if (!href) return
          // Web links go to the browser; links into the repository open here.
          if (EXTERNAL.test(web(href))) return openLink(web(href))
          const to = resolvePath(path, href)
          if (to) openPreview(to)
        }}
      >
        <Linked.Provider value>{children}</Linked.Provider>
      </a>
    ),
    img: ({ src, alt, width, height }) => <RepoImage src={typeof src === "string" ? src : ""} alt={alt ?? ""} size={{ width, height }} from={path} projectId={projectId} target={target} remote={remoteImages} />,
  }
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkCjkFriendly, remarkCjkStrikethrough]}
      rehypePlugins={[rehypeRaw, [rehypeSanitize, schema], ...(blocks ? [rehypeNoteBlocks(blocks)] : [])]}
      components={blocks ? { ...components, ...slots } : components}
    >
      {compact ? text : fenceHeader(text)}
    </ReactMarkdown>
  )
}

// ---------- notes ----------

/** The notes for the slots in the text, and the blocks they can stand under (filled as the text is rendered). */
const Layer = createContext<{ layer: NoteLayer; blocks: [number, number][] } | null>(null)

interface SlotNode {
  properties?: Record<string, unknown>
}

/** What belongs under the block that ends here: nothing to draw for most. */
function useSlot(node?: SlotNode) {
  const at = useContext(Layer)
  const [start, end] = [Number(node?.properties?.dataStart), Number(node?.properties?.dataEnd)]
  if (!at) return null
  const here = (line: number) => {
    const b = blockFor(at.blocks, line)
    return !!b && b[0] === start && b[1] === end
  }
  const any = (at.layer.draft && here(at.layer.draft[1])) || at.layer.notes.some((n) => n.at && here(n.at[1]))
  return any ? <NoteStack layer={at.layer} at={here} /> : null
}

const slots = {
  [SLOT]: function Slot({ node }: { node?: SlotNode }) {
    const notes = useSlot(node)
    return notes && <div className="my-2">{notes}</div>
  },
  [ROW_SLOT]: function RowSlot({ node }: { node?: SlotNode }) {
    const notes = useSlot(node)
    return (
      notes && (
        <tr>
          <td colSpan={Number(node?.properties?.dataCells) || 1}>
            {/* As wide as a note needs, however narrow the table is. */}
            <div className="w-[480px] max-w-[50vw]">{notes}</div>
          </td>
        </tr>
      )
    )
  },
} as Components

/** The text with a + in the margin beside the block under the pointer, which starts a note on it. */
function Noted({ layer, children }: { layer: NoteLayer; children: React.ReactNode }) {
  const page = useRef<HTMLElement>(null)
  const [over, setOver] = useState<{ lines: [number, number]; top: number; height: number } | null>(null)
  const find = (e: React.PointerEvent) => {
    const box = page.current
    // The margin has no block of its own: the one level with the pointer stays, so the + can be reached.
    const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-lines]") : null
    if (!box || !el || !box.contains(el) || (e.target as Element).closest("[data-note], textarea")) return
    const [a, b] = el.dataset.lines!.split("-").map(Number)
    if (over?.lines[0] === a && over.lines[1] === b) return
    const r = el.getBoundingClientRect()
    // A list item's box also holds the lists inside it; the bar stands beside its own text.
    const inner = el.tagName === "LI" ? el.querySelector("ul, ol")?.getBoundingClientRect() : undefined
    const p = box.getBoundingClientRect()
    setOver({ lines: [a, b], top: r.top - p.top, height: (inner && inner.top > r.top ? inner.top : r.bottom) - r.top })
  }
  return (
    <article ref={page} data-gallery onPointerMove={find} onPointerLeave={() => setOver(null)} className="markdown relative mx-auto max-w-[860px] px-10 py-6">
      {children}
      {over && (
        <>
          <span aria-hidden className="pointer-events-none absolute left-[34px] w-0.5 rounded-full bg-primary" style={{ top: over.top, height: over.height }} />
          <button
            type="button"
            aria-label={t("Write a note here")}
            title={t("Write a note here")}
            onClick={() => {
              layer.onDraft(over.lines)
              setOver(null)
            }}
            className="absolute left-1.5 grid size-6 place-items-center rounded-sm bg-primary text-primary-foreground hover:bg-primary-hover"
            style={{ top: over.top }}
          >
            <Plus className="size-4" />
          </button>
        </>
      )}
    </article>
  )
}

type Size = { width?: number | string; height?: number | string }

/** Inside a link: a picture there is the link's to click. */
const Linked = createContext(false)

/** A picture that loaded: a click opens it large, with the others of its gallery (the file, the pull request, the issue). */
function Picture({ src, alt, size }: { src: string; alt: string; size: Size }) {
  const linked = useContext(Linked)
  return <img src={src} alt={alt} {...size} {...(linked ? {} : zoomable(alt, openGallery))} />
}

/** Images next to the Markdown file come from the same version; remote ones only when `remote`. */
function RepoImage({
  src,
  alt,
  size,
  from,
  projectId,
  target,
  remote,
}: {
  src: string
  alt: string
  size: Size
  from: string
  projectId: string
  target: Target
  remote?: boolean
}) {
  if (remote && /^(https?:)?\/\//i.test(src)) return <WebImage url={web(src)} alt={alt} size={size} projectId={projectId} />
  return <LocalImage src={src} alt={alt} size={size} from={from} projectId={projectId} target={target} />
}

function LocalImage({ src, alt, size, from, projectId, target }: { src: string; alt: string; size: Size; from: string; projectId: string; target: Target }) {
  const local = !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith("//") ? resolvePath(from, src) : null
  const content = useFileContent(projectId, target, local)
  if (src.startsWith("data:image/")) return <Picture src={src} alt={alt} size={size} />
  const c = content.data
  if (local && c?.data && c.mime) return <Picture src={`data:${c.mime};base64,${c.data}`} alt={alt} size={size} />
  return <span className="md-missing-image">{alt || t("Image")}</span>
}

/** Fetched by the backend and shown from a data URL: the page's CSP allows no remote images. */
function WebImage({ url, alt, size, projectId }: { url: string; alt: string; size: Size; projectId: string }) {
  const image = usePrImage(projectId, url)
  const slow = useDelayedFlag(image.isPending)
  if (image.data) return <Picture src={`data:${image.data.mime};base64,${image.data.data}`} alt={alt} size={size} />
  if (image.isPending) return slow ? <span aria-label={t("Loading the image")} className="md-image-loading" /> : null
  return (
    <span className="md-missing-image" title={image.error instanceof Error ? image.error.message : String(image.error ?? "")}>
      {alt || t("Image")}
    </span>
  )
}
