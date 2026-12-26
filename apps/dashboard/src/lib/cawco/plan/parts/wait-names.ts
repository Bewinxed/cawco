/**
 * What a step waits on, by name, for the sentence under it (PlanWaits). A
 * wait on a card or a pin is the person's: the step's mark says it needs
 * them and its question stands under it (PlanAsk), so it is named there.
 */
import { type WaitTarget, waitTarget } from "@cawco/core/wait-targets";
import { whenWords } from "@cawco/core/words/account-lines";
import { planWords } from "@cawco/core/words/plan";
import { taskLinkWords } from "@cawco/core/words/task-links";

/** What a target is called where nothing here knows its name; null for one that waits on the person. */
const calledOf = (target: WaitTarget): string | null => {
  switch (target.kind) {
    case "card":
    case "pin":
      return null;
    case "task":
      return target.id;
    case "pr":
      return `${taskLinkWords.changeRequest(target.provider)} ${target.ref}`;
    case "run":
      return `${taskLinkWords.actionsRun} ${target.id}`;
    case "session":
      return planWords.anotherSession;
    case "time":
      return whenWords(target.at);
    default:
      return target satisfies never;
  }
};

/**
 * The names of `waits`, each a wait as its step or task keeps it (`tsk-12`, a
 * pull request's address), once each. `known` answers what its caller holds a
 * name for: a task's title, a session's, a pull request's with its title.
 */
export const waitNames = (
  waits: readonly string[],
  known: (target: WaitTarget) => string | undefined
): string[] => [
  ...new Set(
    waits.flatMap((wait) => {
      const target = waitTarget(wait);
      const called = target ? calledOf(target) : null;
      return target && called !== null ? [known(target) ?? called] : [];
    })
  ),
];
