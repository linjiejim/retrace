// What the window shows when drawing it failed. Without a boundary React takes the whole page away
// on an error thrown while rendering, and the window stays blank with nothing to press. `mount`
// writes the error down (the console, a host's `onError`); here it's said in a line, with the way back.

import React from "react"
import { Button } from "@/components/ui/button"
import { StateView } from "@/components/ui/state"
import { errorLine } from "@/lib/errors"
import { t } from "@/lib/i18n"

/** Everything inside shows as usual until something in it throws while rendering: then the error page, until a reload. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: { error: unknown } | null }> {
  state: { failed: { error: unknown } | null } = { failed: null }

  // Wrapped, so that a thrown `null` or `undefined` still counts as an error.
  static getDerivedStateFromError(error: unknown) {
    return { failed: { error } }
  }

  render() {
    return this.state.failed ? <ErrorScreen error={this.state.failed.error} /> : this.props.children
  }
}

/** The whole window: room to drag it by (and for the traffic lights), what went wrong, Reload. */
function ErrorScreen({ error }: { error: unknown }) {
  return (
    <div className="flex h-full flex-col bg-background">
      <div data-tauri-drag-region className="h-[38px] shrink-0" />
      <StateView
        kind="error"
        className="min-h-0 flex-1"
        title={t("Something went wrong")}
        description={<span className="selectable line-clamp-3 break-words">{errorLine(error)}</span>}
        action={
          <Button size="sm" onClick={() => window.location.reload()}>
            {t("Reload")}
          </Button>
        }
      />
    </div>
  )
}
