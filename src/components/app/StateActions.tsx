import { ChevronDown, CircleCheck, CircleDot, CircleSlash, GitPullRequest, GitPullRequestClosed, type LucideIcon } from "lucide-react"
import { stateChanges } from "@/lib/board"
import { changeState } from "@/lib/commands"
import { t } from "@/lib/i18n"
import type { ItemState, StateChange } from "@/lib/types"
import { Button } from "@/components/ui/button"
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Tooltip } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/** An issue or a pull request as closing and reopening need it. */
export type Stateful = { number: number; state: ItemState["state"]; stateReason?: ItemState["stateReason"]; closedAt: number | null }

function action(pr: boolean, change: StateChange): { label: string; icon: LucideIcon } {
  if (change === "reopen") return pr ? { label: t("Reopen pull request"), icon: GitPullRequest } : { label: t("Reopen issue"), icon: CircleDot }
  if (pr) return { label: t("Close pull request"), icon: GitPullRequestClosed }
  return change === "closeNotPlanned" ? { label: t("Close as not planned"), icon: CircleSlash } : { label: t("Close as completed"), icon: CircleCheck }
}

/** A row's menu: closing or reopening it, after a separator. Nothing for a merged pull request. */
export function StateMenuItems({ projectId, pr, item }: { projectId: string; pr: boolean; item: Stateful }) {
  const changes = stateChanges(pr, item.state)
  if (!changes.length) return null
  return (
    <>
      <ContextMenuSeparator />
      {changes.map((c) => {
        const a = action(pr, c)
        return (
          <ContextMenuItem key={c} onSelect={() => void changeState(projectId, pr, item, c)}>
            <a.icon />
            {a.label}
          </ContextMenuItem>
        )
      })}
    </>
  )
}

/**
 * Closing or reopening from an issue's or a pull request's detail. An open issue: 「关闭 issue」
 * closes it as completed, its ⌄ offers 不做 too; anything else: its one change as a button.
 */
export function StateButton({ projectId, pr, item, className }: { projectId: string; pr: boolean; item: Stateful; className?: string }) {
  const changes = stateChanges(pr, item.state)
  if (!changes.length) return null
  const run = (c: StateChange) => void changeState(projectId, pr, item, c)
  if (changes.length === 1) {
    const a = action(pr, changes[0])
    return (
      <Tooltip content={a.label}>
        <Button size="sm" variant="ghost" className={className} onClick={() => run(changes[0])}>
          <a.icon />
          {changes[0] === "reopen" ? t("Reopen") : t("Close")}
        </Button>
      </Tooltip>
    )
  }
  const rest = changes.slice(1)
  return (
    <span className={cn("inline-flex items-center", className)}>
      <Tooltip content={action(pr, changes[0]).label}>
        <Button size="sm" variant="ghost" className="rounded-r-none pr-1.5" onClick={() => run(changes[0])}>
          <CircleCheck />
          {t("Close issue")}
        </Button>
      </Tooltip>
      <DropdownMenu>
        <Tooltip content={t("More ways to close")}>
          <DropdownMenuTrigger asChild>
            <Button size="sm" variant="ghost" aria-label={t("More ways to close")} className="rounded-l-none px-1">
              <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
        </Tooltip>
        <DropdownMenuContent align="end">
          {rest.map((c) => {
            const a = action(pr, c)
            return (
              <DropdownMenuItem key={c} onSelect={() => run(c)}>
                <a.icon />
                {a.label}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  )
}
