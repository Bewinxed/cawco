/**
 * A permission's presentation as the parts review's open ask calls draw it
 * (review-calls.svelte.ts): today's, unchanged, until a story picks
 * another option. Goes with the calls once the owner has picked.
 */
import type { PermissionPresentation } from "@cawco/core/permission-presentation";
import { askWords } from "@cawco/core/words/asks";
import { reviewCalls } from "../review-calls.svelte";

/** A line that holds no words. */
const blank = (line: string | undefined): boolean =>
  line !== undefined && line.trim() === "";

/** An excerpt's two sides, the blank lines both open on taken off their tops (the open blank-line call). */
function trimLeadingBlank(
  before: string,
  after: string
): { before: string; after: string } {
  const was = before.split("\n");
  const now = after.split("\n");
  let k = 0;
  while (blank(was[k]) && blank(now[k])) {
    k += 1;
  }
  return k === 0
    ? { before, after }
    : { before: was.slice(k).join("\n"), after: now.slice(k).join("\n") };
}

/** `presentation` as the open ask calls draw it. */
export function withReviewCalls(
  presentation: PermissionPresentation,
  toolName: string | null
): PermissionPresentation {
  const calls = reviewCalls;
  return {
    ...presentation,
    // The stand-in asks all come from this conversation's own project.
    ...(calls.askHeadProject === "drop" ? { project: undefined } : {}),
    ...(calls.planMode === "start" && toolName === "ExitPlanMode"
      ? { summary: askWords.startOnThePlan }
      : {}),
    fields: presentation.fields
      .filter((field) => !(calls.loadsIn === "cut" && field.key === "loads in"))
      .map((field) =>
        calls.promptKey === "asks" &&
        toolName === "WebFetch" &&
        field.key === "prompt"
          ? { ...field, key: askWords.asksThePage }
          : field
      ),
    changes:
      calls.blankLine === "trim"
        ? presentation.changes.map((change) => ({
            ...change,
            ...trimLeadingBlank(change.before, change.after),
          }))
        : presentation.changes,
  };
}
