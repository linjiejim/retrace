import { useSyncExternalStore } from "react"

/** A tiny observable store. Selectors must return primitives or stable references. */
export function createStore<T extends object>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    get: () => state,
    set(patch: Partial<T> | ((s: T) => Partial<T>)) {
      state = { ...state, ...(typeof patch === "function" ? patch(state) : patch) }
      listeners.forEach((l) => l())
    },
    subscribe(l: () => void) {
      listeners.add(l)
      return () => {
        listeners.delete(l)
      }
    },
  }
}

export function useStore<T extends object, U>(store: ReturnType<typeof createStore<T>>, selector: (s: T) => U): U {
  return useSyncExternalStore(store.subscribe, () => selector(store.get()))
}
