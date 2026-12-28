"use client"

import * as React from "react"
import { Dialog as DialogPrimitive } from "radix-ui"
import { X } from "lucide-react"
import { cn } from "@/lib/utils"
import { s } from "@/lib/strings"
import { useGuardedOpen } from "@/hooks/use-guarded-open"
import { IconButton } from "@/components/ui/button"
import { DiscardDialog } from "@/components/ui/confirm-dialog"
import { useReturnFocus } from "@/hooks/use-return-focus"

/*
 * Dialog = a short task that needs focus and isn't a list object: rename a
 * file, invite a member, a small form. List objects are viewed, edited and
 * created in place in a Drawer (DetailList). Irreversible confirm → ConfirmDialog.
 * Under 640px it rises from the bottom as a sheet.
 *
 * Sizes: sm 400 (short prompt), md 480 (form, default), lg 640 (two-column
 * or rich content), xl workspace min(90vw, 1200).
 *
 * `fixed`: md and lg get a fixed height (md 560, lg 640, both ≤ 85dvh) and only
 * DialogBody scrolls, so the box never resizes while its content changes —
 * use it when a dialog switches tabs, filters a list or steps through a form.
 * sm stays content-height; xl is always fixed. On phones the sheet is 92dvh.
 */
const ReturnFocusContext = React.createContext<ReturnType<typeof useReturnFocus> | null>(null)

export function Dialog({
  dirty,
  open,
  defaultOpen,
  onOpenChange,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & { dirty?: boolean }) {
  const g = useGuardedOpen({ open, defaultOpen, onOpenChange, dirty })
  const focus = useReturnFocus(g.open)
  return (
    <>
      <DialogPrimitive.Root open={g.open} onOpenChange={g.onOpenChange} {...props}>
        <ReturnFocusContext.Provider value={focus}>{children}</ReturnFocusContext.Provider>
      </DialogPrimitive.Root>
      <DiscardDialog open={g.discard.open} onKeep={g.discard.keep} onDiscard={g.discard.discard} />
    </>
  )
}

export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close

const sizes = {
  sm: "sm:max-w-[400px]",
  md: "sm:max-w-[480px]",
  lg: "sm:max-w-[640px]",
  xl: "sm:max-w-[min(90vw,1200px)] sm:h-[85dvh]",
}

const fixedHeights: Partial<Record<keyof typeof sizes, string>> = {
  md: "sm:h-[min(560px,85dvh)] max-sm:h-[92dvh]",
  lg: "sm:h-[min(640px,85dvh)] max-sm:h-[92dvh]",
}

const FIELD = 'input:not([type="hidden"]), textarea, select, [role="combobox"], [contenteditable="true"]'

/** The first focusable, visible text field or picker in the dialog. */
function firstField(content: HTMLElement) {
  return [...content.querySelectorAll<HTMLElement>(FIELD)].find(
    (el) =>
      el.tabIndex >= 0 &&
      !(el as HTMLInputElement).disabled &&
      !el.closest('[aria-hidden="true"], [inert]') &&
      el.getClientRects().length > 0,
  )
}

export function DialogContent({
  size = "md",
  fixed = false,
  className,
  children,
  hideClose,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  size?: keyof typeof sizes
  /** md / lg: fixed height, the body scrolls, the box never resizes with its content. */
  fixed?: boolean
  hideClose?: boolean
}) {
  const focus = React.useContext(ReturnFocusContext)
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay data-slot="scrim" className="fixed inset-0 z-(--z-overlay) bg-scrim data-[state=open]:animate-fade-in data-[state=closed]:animate-fade-out" />
      <DialogPrimitive.Content
        // A form starts at its first field, not at an ⓘ before it (Radix picks the first tabbable).
        onOpenAutoFocus={(e) => {
          onOpenAutoFocus?.(e)
          if (e.defaultPrevented) return
          const field = firstField(e.currentTarget as HTMLElement)
          if (!field) return
          e.preventDefault()
          field.focus()
        }}
        onCloseAutoFocus={(e) => {
          onCloseAutoFocus?.(e)
          focus?.restore(e)
        }}
        data-fixed={(fixed && size in fixedHeights) || undefined}
        className={cn(
          "fixed z-(--z-overlay) flex max-h-[85dvh] flex-col bg-popover shadow-overlay outline-none",
          // desktop: centered card. Centred by layout (inset 0, margin auto, as tall as its content up to
          // the cap), not 50% + translate(-50%): that put the box at fractional offsets (a 931-high
          // window: y 130.25) and WebKit, the Tauri window's engine, drew all its text blurred.
          "sm:inset-0 sm:m-auto sm:h-fit sm:w-[calc(100vw-2rem)] sm:rounded-xl",
          "sm:data-[state=open]:animate-pop-in sm:data-[state=closed]:animate-pop-out",
          // phone: bottom sheet
          "max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[92dvh] max-sm:rounded-t-2xl",
          "max-sm:data-[state=open]:animate-slide-in-up max-sm:data-[state=closed]:animate-slide-out-down",
          sizes[size],
          fixed && fixedHeights[size],
          className,
        )}
        {...props}
      >
        {children}
        {!hideClose && (
          <DialogPrimitive.Close asChild>
            <IconButton label={s().close} size="icon-sm" tooltip={false} className="absolute right-3 top-3 text-muted-foreground">
              <X />
            </IconButton>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}

export function DialogHeader({
  title,
  description,
  className,
}: {
  title: React.ReactNode
  /** One short line, only when the title alone is not enough. */
  description?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("shrink-0 px-5 pb-3 pr-12 pt-5", className)}>
      <DialogPrimitive.Title className="truncate text-title font-semibold">{title}</DialogPrimitive.Title>
      {description ? (
        <DialogPrimitive.Description className="mt-1 text-body text-muted-foreground">{description}</DialogPrimitive.Description>
      ) : (
        <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
      )}
    </div>
  )
}

// From its own height (`flex-auto`), not from none (`flex-1`): in a box as tall as its content (`h-fit` above)
// WebKit, the Tauri window's engine, left the body at its padding, a form 16px high. The same in Chrome.
export function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("min-h-0 flex-auto overflow-y-auto px-5 py-2 [scrollbar-gutter:stable]", className)} {...props} />
}

/** Secondary left of primary, right-aligned. On phones the buttons share the row. */
export function DialogFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-end gap-2 px-5 pb-5 pt-4",
        "max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:[&>button]:flex-1",
        className,
      )}
      {...props}
    />
  )
}
