/**
 * What `finish_item` answers a report whose made things do not read, or
 * that names nothing it made and lands nothing (core linked.ts): what was
 * wrong, and what to hand back for each kind of work, so the next call goes
 * through. The parent judges the result itself, drawn in the report, never
 * a line of words about it.
 */
import {
  isLinkedState,
  LINKED_STATES,
  type NamedLink,
} from "@cawco/core/linked";

/** What to hand back, by kind of work: the one list every refusal ends on. */
const HAND_BACK =
  "Hand back what the work made: a code change committed (the hub lands it and draws its diff); research, a report or data as a page made with artifact_create, named in artifacts; a UI change as the design graph of the changed screen or part, named in artifacts; files, pictures or video left in $TMPDIR/outputs/; a pull or merge request, an issue or ticket, a sent message or post, or a release or deploy as its address in links, with its kind.";

const WEB = /^https?:\/\/[^\s/]+/iu;

export const madeRefusal = {
  /** An artifact in `artifacts` names none the session can name. */
  artifact: (asked: string, why: string): string =>
    `Not finished: "${asked}" in artifacts names no artifact of yours (${why}). Name each by the handle, id or link artifact_create answered, then call finish_item again.`,
  /** A link's address or state does not read; undefined when it does. */
  link: (link: NamedLink): string | undefined => {
    if (!WEB.test(link.url.trim())) {
      return `Not finished: the ${link.kind} link "${link.url}" is no web address. Give the address where it lives, starting https://, then call finish_item again.`;
    }
    if (link.state !== undefined && !isLinkedState(link.kind, link.state)) {
      return `Not finished: "${link.state}" is no state of a ${link.kind}. Its states are ${LINKED_STATES[link.kind].join(", ")}; leave state out to have it read where it lives. Then call finish_item again.`;
    }
    return undefined;
  },
  /** The report names nothing it made, and its landing put nothing anywhere. */
  nothing: `Not finished: your report names nothing you made, and nothing landed. ${HAND_BACK} Then call finish_item again.`,
};
