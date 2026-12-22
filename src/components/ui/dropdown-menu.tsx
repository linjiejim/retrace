import * as React from "react"
import { DropdownMenu as MenuPrimitive } from "radix-ui"
import { Check, ChevronRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { usePortalContainer } from "./layer"

/*
 * Row actions, "more" menus, account menus. Order: frequent first,
 * destructive last behind a separator. ≤ 7 items; group with separators.
 * A submenu goes one level deep and holds one set of like choices
 * (move to a project, sort by); more than that is a dialog or a combobox.
 * ContextMenu shares these classes, so both menus always look the same.
 */
export const DropdownMenu = MenuPrimitive.Root
export const DropdownMenuTrigger = MenuPrimitive.Trigger
export const DropdownMenuGroup = MenuPrimitive.Group
export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup

// Radix maps Escape in a submenu to closing the whole menu. Use its controlled
// mode so Escape can do what ArrowLeft already does, including for a hover-opened sub.
const SubContext = React.createContext<{
  trigger: React.RefObject<HTMLDivElement | null>
  close: () => void
} | null>(null)

export function createMenuSub(Sub: typeof MenuPrimitive.Sub) {
  return function MenuSub({ open, defaultOpen, onOpenChange, children, ...props }: React.ComponentProps<typeof Sub>) {
    const [inner, setInner] = React.useState(defaultOpen ?? false)
    const trigger = React.useRef<HTMLDivElement>(null)
    const shown = open ?? inner
    React.useEffect(() => {
      const item = trigger.current
      const menu = item?.closest<HTMLElement>('[role="menu"]')
      if (!shown || !item || !menu) return
      // The submenu lives in a portal. When its row scrolls away, focus the
      // parent without scrolling it back. Radix then dismisses just this sub.
      const observer = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting || !item.isConnected) return
        const active = item.ownerDocument.activeElement
        if (active === item || active?.closest('[role="menu"]')?.getAttribute("aria-labelledby") === item.id) {
          menu.focus({ preventScroll: true })
        }
      }, { root: menu })
      observer.observe(item)
      return () => observer.disconnect()
    }, [shown])
    const change = (next: boolean) => {
      if (open === undefined) setInner(next)
      onOpenChange?.(next)
    }
    return (
      <Sub open={shown} onOpenChange={change} {...props}>
        <SubContext.Provider value={{ trigger, close: () => change(false) }}>{children}</SubContext.Provider>
      </Sub>
    )
  }
}

export function useSubTrigger(ref: React.Ref<HTMLDivElement> | undefined) {
  const sub = React.useContext(SubContext)
  const local = React.useRef<HTMLDivElement>(null)
  const trigger = sub?.trigger ?? local
  React.useImperativeHandle(ref, () => trigger.current!, [trigger])
  return trigger
}

export function useSubEscape(onEscapeKeyDown: React.ComponentProps<typeof MenuPrimitive.SubContent>["onEscapeKeyDown"]) {
  const sub = React.useContext(SubContext)
  return (e: KeyboardEvent) => {
    onEscapeKeyDown?.(e)
    if (!sub || e.defaultPrevented) return
    e.preventDefault()
    sub.close()
    sub.trigger.current?.focus()
  }
}

export const DropdownMenuSub = createMenuSub(MenuPrimitive.Sub)

export const menuClass = {
  content: cn(
    "z-(--z-overlay) rounded-lg bg-popover p-1 shadow-popover outline-none",
    "min-w-[min(11rem,var(--radix-popper-available-width,11rem))] max-w-[min(18rem,var(--radix-popper-available-width,18rem))]",
    "max-h-(--radix-popper-available-height) overflow-y-auto overscroll-contain wrap-anywhere",
    "data-[state=open]:animate-drop-in data-[state=closed]:animate-drop-out",
  ),
  // A submenu can have just a few pixels beside a wide parent. Overlap only by the
  // missing width. Individual translate composes with the existing drop-in transform.
  subContent: cn(
    "[--menu-min:min(11rem,60vw)] min-w-(--menu-min)",
    "[--overlap:max(0px,calc(var(--menu-min)-var(--radix-popper-available-width)))]",
    "data-[side=right]:-translate-x-(--overlap) data-[side=left]:translate-x-(--overlap)",
  ),
  item: cn(
    "relative flex min-h-(--control-md) cursor-default select-none items-center gap-2 rounded-sm px-2 py-1 text-body outline-hidden",
    "data-highlighted:bg-accent data-disabled:pointer-events-none data-disabled:text-faint-foreground",
    "[&_svg]:size-4 [&_svg]:text-muted-foreground",
  ),
  danger: "text-destructive [&_svg]:text-destructive",
  /** Stays highlighted while its submenu is open. */
  subTrigger: "data-[state=open]:bg-accent",
  label: "px-2 pb-1 pt-1.5 text-caption text-faint-foreground",
  separator: "-mx-1 my-1 h-px bg-border",
}

export function DropdownMenuContent({ className, align = "end", sideOffset = 4, ...props }: React.ComponentProps<typeof MenuPrimitive.Content>) {
  return (
    <MenuPrimitive.Portal container={usePortalContainer()}>
      <MenuPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={8}
        className={cn(menuClass.content, className)}
        {...props}
      />
    </MenuPrimitive.Portal>
  )
}

export function DropdownMenuItem({
  className,
  tone,
  ...props
}: React.ComponentProps<typeof MenuPrimitive.Item> & { tone?: "danger" }) {
  return <MenuPrimitive.Item className={cn(menuClass.item, tone === "danger" && menuClass.danger, className)} {...props} />
}

export function DropdownMenuRadioItem({ className, children, ...props }: React.ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem className={cn(menuClass.item, "pr-8", className)} {...props}>
      {children}
      <MenuPrimitive.ItemIndicator className="absolute right-2 inline-flex">
        <Check className="text-foreground!" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  )
}

export function DropdownMenuLabel({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Label>) {
  return <MenuPrimitive.Label className={cn(menuClass.label, className)} {...props} />
}

export function DropdownMenuSeparator({ className, ...props }: React.ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator className={cn(menuClass.separator, className)} {...props} />
}

export function DropdownMenuShortcut({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("ml-auto pl-4 text-caption text-faint-foreground", className)} {...props} />
}

export function DropdownMenuSubTrigger({ className, children, ref, ...props }: React.ComponentProps<typeof MenuPrimitive.SubTrigger>) {
  return (
    <MenuPrimitive.SubTrigger ref={useSubTrigger(ref)} className={cn(menuClass.item, menuClass.subTrigger, className)} {...props}>
      {children}
      <ChevronRight className="ml-auto" />
    </MenuPrimitive.SubTrigger>
  )
}

/** Lines up its first item with the row that opened it. */
export function DropdownMenuSubContent({ className, sideOffset = 4, alignOffset = -4, onEscapeKeyDown, ...props }: React.ComponentProps<typeof MenuPrimitive.SubContent>) {
  return (
    <MenuPrimitive.Portal container={usePortalContainer()}>
      <MenuPrimitive.SubContent
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        onEscapeKeyDown={useSubEscape(onEscapeKeyDown)}
        collisionPadding={8}
        className={cn(menuClass.content, menuClass.subContent, className)}
        {...props}
      />
    </MenuPrimitive.Portal>
  )
}

/**
 * The parts inside a menu, as one object. Write a row's items once against
 * `MenuParts` and render them in both its ⋯ menu and its right-click menu,
 * so the two never drift: `rowMenu(dropdownMenuParts)`, `rowMenu(contextMenuParts)`.
 */
export const dropdownMenuParts = {
  Group: DropdownMenuGroup,
  Label: DropdownMenuLabel,
  Item: DropdownMenuItem,
  RadioGroup: DropdownMenuRadioGroup,
  RadioItem: DropdownMenuRadioItem,
  Separator: DropdownMenuSeparator,
  Shortcut: DropdownMenuShortcut,
  Sub: DropdownMenuSub,
  SubTrigger: DropdownMenuSubTrigger,
  SubContent: DropdownMenuSubContent,
}
export type MenuParts = typeof dropdownMenuParts
