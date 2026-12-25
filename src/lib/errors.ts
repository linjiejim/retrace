// Something thrown, in words: all of it for a log, one line of it to show.

const MAX = 300

/**
 * What was thrown: an Error's message (with its kind when it isn't a plain Error), a thrown string
 * as it is, JSON of anything else.
 */
export function errorText(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim()
    const kind = error.name && error.name !== "Error" ? error.name : ""
    return kind && message ? `${kind}: ${message}` : message || kind || "Error"
  }
  if (typeof error === "string") return error.trim()
  try {
    return JSON.stringify(error) ?? String(error)
  } catch {
    // Something that can't be written as JSON (a loop, a BigInt): its own name for itself.
    return String(error)
  }
}

/** `errorText` short enough to show: its first line, at most 300 characters. */
export function errorLine(error: unknown): string {
  const line = errorText(error).split("\n")[0].trim()
  return line.length > MAX ? `${line.slice(0, MAX - 1)}…` : line
}
