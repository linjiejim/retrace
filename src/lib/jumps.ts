// The jumps a host app calls (src/ext.ts): the same as Retrace's own, but they bring Retrace's part
// of the window forward first when a host's shell shows something else.

import * as commands from "./commands"
import { activateWorkspace } from "./extensions"

export function selectProject(...a: Parameters<typeof commands.selectProject>) {
  activateWorkspace()
  return commands.selectProject(...a)
}

export function showSection(...a: Parameters<typeof commands.showSection>) {
  activateWorkspace()
  return commands.showSection(...a)
}

export function showItem(...a: Parameters<typeof commands.showItem>) {
  activateWorkspace()
  return commands.showItem(...a)
}

export function showPr(...a: Parameters<typeof commands.showPr>) {
  activateWorkspace()
  return commands.showPr(...a)
}

export function showBranch(...a: Parameters<typeof commands.showBranch>) {
  activateWorkspace()
  return commands.showBranch(...a)
}
