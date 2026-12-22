"use client"

/**
 * Which kind of input moved focus last, on <html data-modality="pointer|keyboard">. The theme keeps
 * the focus ring out while it is "pointer": a mouse or touch press never leaves a ring behind, even
 * where the browser's own :focus-visible would light one (the first click in a window, focus a
 * component moves by script while the press is under way). The next key brings the ring back.
 *
 * Call once when the app starts (main.tsx). Calling it again does nothing; the returned function
 * stops tracking (tests).
 */
export function trackFocusModality(root: HTMLElement = document.documentElement) {
  if (tracked.has(root)) return tracked.get(root)!
  const set = (m: "pointer" | "keyboard") => {
    if (root.dataset.modality !== m) root.dataset.modality = m
  }
  const onPointer = () => set("pointer")
  // A shortcut (⌘Z, Ctrl+S) or a modifier on its own doesn't move focus: it keeps the mode it found.
  const onKey = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || MODIFIERS.has(e.key)) return
    set("keyboard")
  }
  const doc = root.ownerDocument
  doc.addEventListener("pointerdown", onPointer, true)
  doc.addEventListener("keydown", onKey, true)
  const stop = () => {
    doc.removeEventListener("pointerdown", onPointer, true)
    doc.removeEventListener("keydown", onKey, true)
    delete root.dataset.modality
    tracked.delete(root)
  }
  tracked.set(root, stop)
  return stop
}

const MODIFIERS = new Set(["Shift", "Meta", "Control", "Alt", "CapsLock", "Fn"])
const tracked = new Map<HTMLElement, () => void>()
