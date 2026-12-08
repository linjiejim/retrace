import { Button, type ButtonProps } from "@/components/ui/button"
import { taskSubject, type TaskThing } from "@/lib/context"
import { extensions } from "@/lib/extensions"

/**
 * A host app's buttons where a task can start (src/ext.ts `taskActions`): after "Copy as task" on an
 * issue or a failed run, on a pull request's card. Retrace on its own has none, and shows nothing here.
 */
export function TaskActions({ thing, variant = "secondary", className }: { thing: TaskThing; variant?: ButtonProps["variant"]; className?: string }) {
  const actions = extensions().taskActions
  if (!actions?.length) return null
  return actions.map((a) => (
    <Button
      key={a.id}
      type="button"
      size="sm"
      variant={variant}
      className={className}
      onClick={() => {
        const subject = taskSubject(thing)
        if (subject) a.run(subject)
      }}
    >
      {a.icon}
      {a.label}
    </Button>
  ))
}
