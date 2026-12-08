import { sectionAvailable } from "@/lib/commands"
import { ui, useStore, type Section } from "@/lib/store"
import { useOverview } from "./queries"

/**
 * The section the graph area shows. A project without a GitHub remote has only its commits (and the
 * host sections that say it has them); the section chosen stays as it was, for the next project that has it.
 */
export function useSection(): Section {
  const section = useStore(ui, (s) => s.section)
  const projectId = useStore(ui, (s) => s.projectId)
  const ov = useOverview(projectId).data
  return sectionAvailable(section, projectId, ov) ? section : "commits"
}
