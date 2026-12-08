/** The routing record's sentences for a decided card. */

import type { PickFrom, SettledBy } from "../choices";
import type { Kind, Member, RouteState } from "../decides";
import { unhandled } from "../unhandled";
import { decidesWords } from "./decides";
import { sentences } from "./helpers";

/** The fleet's kinds as every session's instructions list them: `Kinds: look (layout, copy, …); …`. */
export const kindsLine = (kinds: readonly Kind[]): string =>
  decidesWords.kindsLine(
    kinds.map((kind) => `${kind.id} (${kind.example})`).join("; ")
  );

/**
 * A member's answer in words: "Decided by Advisor, running Opus 5.5 on Claude
 * Code. Why. 2 sources"; the person's own pick says nothing more than it does.
 */
export const decidedByLine = (
  settled: Pick<SettledBy, "name" | "runs" | "sources" | "why">
): string =>
  sentences(
    decidesWords.decidedBy(settled.name, settled.runs),
    settled.why,
    settled.sources.length > 0 && decidesWords.sources(settled.sources.length)
  );

/** Where a pick recorded from the person's words came from: his comment on the page, or a message he typed. */
const sourceOf = (from: PickFrom): "comment" | "message" =>
  "pin" in from ? "comment" : "message";

/** The card's line for a pick recorded from his words: "Picked from your comment: “…”". */
export const pickedFromYourLine = (from: PickFrom): string =>
  decidesWords.pickedFromYour(sourceOf(from), from.quote);

/** What agents read before such a pick's quote: "Recorded from the person's comment on this page:". */
export const recordedFromLead = (from: PickFrom): string =>
  decidesWords.recordedFrom(sourceOf(from));

/** Where a card goes, said to the session that wrote it, after the card's link (one line per card). */
export const routeLine = (
  kind: string,
  member: string,
  where: "project" | "fleet",
  state: RouteState
): string => {
  const here = decidesWords.here(where === "project");
  switch (state.state) {
    case "you":
      return decidesWords.routedYou(kind, here);
    case "asker":
      return decidesWords.routedAsker(kind, here);
    case "failed":
      return decidesWords.routedFailed(kind, member, here, state.why);
    case "unreachable":
      return decidesWords.routedUnreachable(kind, member, here, state.reason);
    case "running":
      return decidesWords.routedMember(kind, member, here);
    default:
      return unhandled("route state", state);
  }
};

/**
 * What Marking tasks done means with `member` holding it: your review stage
 * (`review`, the project's own name for it) for you or a person or channel
 * he added, a check against the acceptance criteria for Caw or an agent,
 * the session that started the task for The agent (hub dispatch.ts
 * `acceptanceOf`).
 */
export const doneLineOf = (member: Member, review: string): string => {
  switch (member.type) {
    case "you":
    case "person":
    case "channel":
      return decidesWords.doneLines.you(review);
    case "caw":
    case "advisor":
    case "practice":
    case "agent":
      return decidesWords.doneLines.checks(member.name);
    case "asker":
      return decidesWords.doneLines.asker;
    default:
      return unhandled("member type", member);
  }
};
