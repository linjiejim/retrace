import * as React from "react"

/**
 * Where floating surfaces (tooltips, popovers, menus, selects) are portaled: the page's body unless
 * a provider says otherwise. A panel floating above the rest of the app puts its own surfaces inside
 * itself, so they stack above it instead of under it.
 */
export const PortalContainer = React.createContext<HTMLElement | null>(null)

/** The container for a Radix `Portal` (undefined: the body). */
export const usePortalContainer = () => React.useContext(PortalContainer) ?? undefined
