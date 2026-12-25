import React from "react"
import ReactDOM from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { LucideProvider } from "lucide-react"
import "@fontsource-variable/inter/opsz.css"
import "./index.css"
import { TooltipProvider } from "@/components/ui/tooltip"
import { Toaster } from "@/components/ui/toast"
import { trackFocusModality } from "@/lib/focus-modality"
import { queryClient } from "@/lib/query"
import { api } from "@/lib/api"
import { resolveLang, setLang, type Lang } from "@/lib/i18n"
import { fitHostViews, prefs, useStore } from "@/lib/store"
import { extensions as hostExtensions, setExtensions } from "@/lib/extensions"
import { watchTextExcerpts } from "@/lib/excerpt"
import type { ExtShell, RetraceExtensions } from "./ext"
import { ErrorBoundary } from "@/components/app/ErrorScreen"
import { ImageViewer } from "@/components/app/ImageViewer"
import App from "./App"

// Language updates reach the backend one after another, so an older one can't land last.
let backendLang: Promise<unknown> = Promise.resolve()

/** Applies the UI language and remounts the app when it changes (strings are read at render). */
function Localized({ overlay: Overlay, fixed, shell }: { overlay?: React.ComponentType; fixed?: Lang; shell?: ExtShell }) {
  const pref = useStore(prefs, (s) => s.language)
  const lang = fixed ?? resolveLang(pref)
  setLang(lang)
  React.useEffect(() => {
    // Backend errors follow the UI language.
    backendLang = backendLang.then(() => api.setLanguage(lang)).catch(() => {})
  }, [lang])
  return (
    <React.Fragment key={lang}>
      {shell ? <shell.Frame workspace={<App />} /> : <App />}
      {Overlay && <Overlay />}
      <ImageViewer />
    </React.Fragment>
  )
}

/**
 * Toasts sit below the 38px title bar, clear of its buttons (sonner resets a side missing from
 * `offset` to 24px, so `right` is given too). Re-renders with the language for the kit's
 * screen-reader names (close, notifications); it comes after `Localized`, which applies it first.
 */
function AppToaster() {
  useStore(prefs, (s) => s.language)
  return <Toaster offset={{ top: 46, right: 16 }} />
}

// The web view's own right-click menu offers little more than Reload: keep it in text fields and on
// selected text (Cut / Copy / Paste / Look Up), show nothing elsewhere. Our own menus have handled
// the event before it gets here. In development ⇧-right-click still reaches Inspect Element.
function quietContextMenu(e: MouseEvent) {
  if (e.defaultPrevented || (import.meta.env.DEV && e.shiftKey)) return
  const el = e.target instanceof Element ? e.target : null
  if (el?.closest("input, textarea, [contenteditable]:not([contenteditable=false])")) return
  // On the selected text itself, not just somewhere in the element that holds it.
  const selection = window.getSelection()
  const rects = selection && !selection.isCollapsed && selection.rangeCount ? [...selection.getRangeAt(0).getClientRects()] : []
  if (rects.some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)) return
  e.preventDefault()
}

/**
 * An error thrown while rendering: to the console (React's own note of it is replaced by this), and
 * to the host for its log. The boundary below then shows the error page in the window's place.
 */
function reportError(error: unknown, info: { componentStack?: string }) {
  console.error(error, info.componentStack ?? "")
  try {
    hostExtensions().onError?.(error, info.componentStack)
  } catch (e) {
    console.error("onError", e)
  }
}

/**
 * Starts the app in `#root`: Retrace's own entry calls it with nothing, a host app (see ext.ts) with
 * its extensions.
 */
export function mount(extensions: RetraceExtensions = {}) {
  setExtensions(extensions)
  fitHostViews()
  trackFocusModality()
  watchTextExcerpts()
  window.addEventListener("contextmenu", quietContextMenu)
  // Caught: by the boundary. Uncaught: the error page itself failed, and the window is blank after all.
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement, { onCaughtError: reportError, onUncaughtError: reportError }).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <LucideProvider strokeWidth={1.75}>
          <TooltipProvider>
            <ErrorBoundary>
              <Localized overlay={extensions.overlay} fixed={extensions.language} shell={extensions.shell} />
              <AppToaster />
            </ErrorBoundary>
          </TooltipProvider>
        </LucideProvider>
      </QueryClientProvider>
    </React.StrictMode>,
  )
}
