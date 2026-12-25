// Pictures opened large (components/app/ImageViewer.tsx): what is open, and the arithmetic of zooming
// and moving one. The arithmetic is pure, so it can be tested without a page.

import { createStore } from "./observable"

/** One picture in the viewer. Its bytes come from `src`, or are read when it's (nearly) shown. */
export interface ViewImage {
  /** Shown above it: a file's path, a picture's alt text; empty shows just its place in the set. */
  name: string
  src?: string
  load?: () => Promise<string>
}

export const viewer = createStore<{ images: ViewImage[]; at: number; from: HTMLElement | null }>({ images: [], at: 0, from: null })

/** Shows a set of pictures over the window, starting at one; the focus goes back to `from` (the picture clicked) after. */
export function openImages(images: ViewImage[], at = 0, from: HTMLElement | null = null) {
  if (images.length) viewer.set({ images, at: Math.min(Math.max(0, at), images.length - 1), from })
}

export const closeImages = () => viewer.set({ images: [], at: 0, from: null })

/**
 * A picture in rendered text was clicked: open it with the others in the same `data-gallery` (a pull
 * request's card with its comments, an issue, a Markdown file), in page order. Pictures inside a
 * link stay the link's (badges, mostly) and aren't in the set.
 */
export function openGallery(img: HTMLImageElement) {
  const box = img.closest("[data-gallery]")
  const all = box ? [...box.querySelectorAll<HTMLImageElement>("img[data-zoom]")] : [img]
  openImages(
    all.map((el) => ({ src: el.src, name: el.alt })),
    Math.max(0, all.indexOf(img)),
    img,
  )
}

// ---------- zooming ----------

export interface Size {
  w: number
  h: number
}

/** The picture's scale (1: one image pixel per point) and how far its middle is from the window's. */
export interface Place {
  scale: number
  x: number
  y: number
}

/** Icons are drawn up to this many times their size to be seen at all; photos and screenshots never above 1. */
const TINY = 256
const TINY_SCALE = 6

/** The scale that shows all of it. `vector`: an SVG is sharp at any size, so it fills the room. */
export function fitScale(img: Size, room: Size, vector = false): number {
  const fill = Math.min(room.w / img.w, room.h / img.h)
  if (vector) return fill
  return Math.min(fill, Math.max(img.w, img.h) <= TINY ? TINY_SCALE : 1)
}

export const maxScale = (fit: number) => Math.max(8, fit * 4)

/** Keeps the picture in sight: no emptier than it has to be, centred along a side it fits in. */
export function clampPlace(p: Place, img: Size, room: Size): Place {
  const span = (size: number, space: number) => Math.max(0, (size * p.scale - space) / 2)
  const [mx, my] = [span(img.w, room.w), span(img.h, room.h)]
  return { scale: p.scale, x: Math.min(mx, Math.max(-mx, p.x)), y: Math.min(my, Math.max(-my, p.y)) }
}

/** Scaled by `factor` around a point (from the window's middle), which stays where it is under the pointer. */
export function zoomAt(p: Place, factor: number, at: { x: number; y: number }, img: Size, room: Size, vector = false): Place {
  const fit = fitScale(img, room, vector)
  const scale = Math.min(maxScale(fit), Math.max(fit, p.scale * factor))
  const k = scale / p.scale
  return clampPlace({ scale, x: at.x - (at.x - p.x) * k, y: at.y - (at.y - p.y) * k }, img, room)
}

/** Double-click: from the whole picture to its real size (twice that when it already is), and back. */
export function toggleZoom(p: Place, at: { x: number; y: number }, img: Size, room: Size, vector = false): Place {
  const fit = fitScale(img, room, vector)
  if (p.scale > fit * 1.01) return { scale: fit, x: 0, y: 0 }
  return zoomAt(p, (fit < 0.9 ? 1 : fit * 2) / p.scale, at, img, room, vector)
}
