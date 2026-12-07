import { createContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type RefObject } from "react"

/**
 * How much the graph area's title row is simplified to fit, measured rather than guessed from the
 * panel's width (the sections, groups and the shown tab's name vary): 0 shows everything; 1 drops
 * the main tree's branch name and shortens the shown tab's; 2 drops the group names (主树, 进行中…);
 * 3 drops the section names (提交, Issues…); 4 drops the counts and badges; 5 drops the shown tab's
 * name (still highlighted, the name is on hover); 6 drops the groups' ⌄ and tightens them. Icons
 * always stay. Nothing in the row shrinks, so a row that still doesn't fit is cut at its end,
 * never drawn over itself.
 */
export const FIT_MAX = 6
export const Fit = createContext(0)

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
    if (el.scrollWidth > el.clientWidth && level < max) setLevel(level + 1)
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let width = el.clientWidth
    const observer = new ResizeObserver(() => {
      const now = el.clientWidth
      if (now === width) return
      // Wider: try the full form again; narrower: step on from where it is.
      if (now > width) setLevel(0)
      else remeasure()
      width = now
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return level
}
