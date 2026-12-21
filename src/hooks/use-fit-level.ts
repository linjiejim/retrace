import { createContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from "react"

/**
 * How much a row of the graph area's header is simplified to fit, measured rather than guessed from
 * the panel's width (the groups, counts and the shown tab's name vary). Icons always stay. Nothing
 * in a row shrinks, so a row that still doesn't fit is cut at its end, never drawn over itself.
 *
 * The trees and branches row (`FIT_MAX`): 0 shows everything; 1 drops the main tree's branch name
 * and shortens the shown tab's; 2 drops the group names (主树, 进行中…); 3 drops the counts and
 * badges; 4 drops the shown tab's name (still highlighted, the name is on hover); 5 drops the
 * groups' ⌄ and tightens them.
 */
export const FIT_MAX = 5
/**
 * The sections in the title row, once the filter after them is as narrow as it goes: 1 drops their
 * counts, 2 their names (提交, Issues…).
 */
export const SECTIONS_FIT_MAX = 2
export const Fit = createContext(0)

/**
 * More in the row than it shows. scrollWidth and clientWidth are each rounded to whole pixels: at a
 * fractional width (WebKit with the window zoomed, 1016.73px) they can differ by 1 with nothing cut,
 * which used to drop the sections' names in a header with room to spare. A pixel's slack.
 */
export const overflows = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1

/** The level `ref`'s row needs. `content` changing (other tabs, counts) starts again from 0. */
export function useFitLevel(ref: RefObject<HTMLElement | null>, max: number, content: string) {
  const [level, setLevel] = useState(0)
  const [, remeasure] = useReducer((n: number) => n + 1, 0)
  const seen = useRef(content)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    if (seen.current !== content) {
      seen.current = content
      if (level > 0) return setLevel(0)
    }
    if (overflows(el) && level < max) setLevel(level + 1)
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      const now = el.clientWidth
      // The row as wide as before, but what is in it grew (a count arrived): check again.
      if (now === width) return remeasure()
      // Wider: try the full form again; narrower: step on from where it is.
      if (now > width) setLevel(0)
      else remeasure()
      width = now
    })
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
    return () => observer.disconnect()
  }, [ref])
  return level
}
