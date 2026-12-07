import { ui, useStore, type Section } from "@/lib/store"
import { useOverview } from "./queries"

/**
 * The section the graph area shows. A project without a GitHub remote has only its commits; the
 * section chosen stays as it was, for the next project that has one.
 */
export function useSection(): Section {
  const section = useStore(ui, (s) => s.section)
  const projectId = useStore(ui, (s) => s.projectId)
  const ov = useOverview(projectId).data
  return section !== "commits" && ov && !ov.webUrl ? "commits" : section
}
