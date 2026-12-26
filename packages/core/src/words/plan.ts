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
  openInCanvas: "Open in canvas",
  /** How many of a step's to-dos are done, beside its name. */
  doneOf: (done: number, total: number) => `${done} of ${total}`,
  /** A step not started that waits on nothing, in a plan where others wait. */
  canStart: "Can start now",
  /** Under a step that waits, before the names of everything it waits on. */
  after: "After",
  /** A session a step waits on, where its title is not known. */
  anotherSession: "another session",
  /** What a session on a step says when nothing of it moves, by how long. */
  quietFor: (time: string) => `Quiet for ${time}`,
  /** A session whose machine does not answer, by the machine. */
  unreachable: (machine: string) => `${machine} doesn't answer`,
  /** How a step stands, for a screen reader: its mark says it on screen. */
  stands: {
    done: "Finished",
    needs: "Needs you",
    failed: "Failed",
    stopped: "Stopped",
    moving: "Being worked on",
    quiet: "Quiet",
    held: "Waiting",
    ahead: "Not started",
  },
  /** A step whose task or to-do is gone from the board, by the record it named. */
  gone: (handle: string) => `${handle} is no longer on the board`,
};
