// Loaded lazily: the Markdown parser only comes in when a Markdown file is previewed.
import { createContext, useContext } from "react"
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
import type { Target } from "@/lib/types"
import { useFileContent, usePrImage } from "@/hooks/queries"
import { useDelayedFlag } from "@/hooks/use-delayed-flag"
import { zoomable } from "./ImageViewer"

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
 */
export default function Markdown({
  text,
  path,
  projectId,
  target,
  compact,
  remoteImages,
}: {
  text: string
  path: string
  projectId: string
  target: Target
  compact?: boolean
  remoteImages?: boolean
}) {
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
  const body = (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkCjkFriendly, remarkCjkStrikethrough]} rehypePlugins={[rehypeRaw, [rehypeSanitize, schema]]} components={components}>
      {text}
    </ReactMarkdown>
  )
  // In a card the text uses the card's full width, like GitHub's PR page.
  if (compact) return <article className="markdown">{body}</article>
  return (
    <div className="selectable h-full overflow-y-auto">
      <article data-gallery className="markdown mx-auto max-w-[860px] px-8 py-6">
        {body}
      </article>
    </div>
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
