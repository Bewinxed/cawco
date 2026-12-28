/**
 * A session's plan, beside its conversation (Projects spec §5.2, "Every
 * session's plan, in a panel"): its ring on the composer and its panel, for
 * the dashboard and the native app alike.
 *
 * `bun run words` writes these into the app as `Words.Plan`
 * (CawCoCore/Words.generated.swift), and `words:check` fails the typecheck
 * chain when that file is stale. So a word is changed here or nowhere.
 */
export const planWords = {
  /** The ring's word, and the panel's title over its steps. */
  plan: "Plan",
  /** The ring, for a screen reader: how far the plan has got. */
  ringLabel: (done: number, total: number) =>
    total > 0 ? `Plan, ${done} of ${total} done` : "Plan",
  /** The ring's figure. */
  figure: (done: number, total: number) => `${done}/${total}`,
  /** The panel's title when it holds a task's to-dos alone, and their part's heading. */
  todos: "To-dos",
  /** The card's top edge, which sizes it. */
  resizeCard: "Resize the plan",
  steps: "Steps",
  /** A run of finished tasks, folded to how many. */
  finished: (n: number) => `${n} finished`,
  /** The way into the session on a task, for a screen reader: its agent and machine, what it is called and what it is doing. */
  openSession: (who: string, title: string, doing: string) =>
    `Open ${title}, ${who}: ${doing}`,
  /** An agent and the machine it runs on. */
  agentOn: (agent: string, machine: string) => `${agent} on ${machine}`,
  /** What a session on a task says when nothing of it moves, by how long: idle (session-status.ts `idle`), past its first minute. */
  idleFor: (time: string) => `Idle for ${time}`,
  /** A session whose machine does not answer, by the machine. */
  unreachable: (machine: string) => `Can't reach ${machine}`,
  /** How many of a task's to-dos are done, beside its name. */
  doneOf: (done: number, total: number) => `${done}/${total} done`,
  /** The open to-dos not shown under a task, which a press shows. */
  moreTodos: (n: number) => (n === 1 ? "1 more to-do" : `${n} more to-dos`),
  /** The same control once they show: it folds them again. */
  fewerTodos: "Show less",
  /** Under a task that waits, before the names of every task it waits on, for a screen reader ("After: Write the notes"): its lines say it on screen. */
  after: "After:",
  /** Each to-do's state, for a screen reader. */
  todoState: {
    open: "Not started",
    working: "In progress",
    needs: "Needs you",
    done: "Finished",
  },
  /** Each task's state, for a screen reader: its mark says it on screen. */
  state: {
    done: "Finished",
    needs: "Needs you",
    failed: "Failed",
    stopped: "Stopped",
    moving: "In progress",
    still: "Stalled",
    held: "Waiting",
    ahead: "Not started",
  },
  /** The tasks its steps name could not be read: who is on them and what they wait on stands as last read, or unsaid. */
  tasksUnread: (why: string) => `The tasks couldn't be read: ${why}.`,
  /** A step whose task or to-do is gone from the board, by the record it named. */
  gone: (handle: string) => `${handle} is no longer on the board`,
};
