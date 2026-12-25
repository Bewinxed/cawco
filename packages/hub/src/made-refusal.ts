/**
 * What `finish_item` answers a report whose made things do not read, or
 * that names nothing it made and lands nothing (core linked.ts): what was
 * wrong, and what to hand back for each kind of work, so the next call goes
 * through.
 */
import {
  isLinkedState,
  LINKED_STATES,
  type NamedLink,
} from "@cawco/core/linked";

const WEB = /^https?:\/\/[^\s/]+/iu;

export const madeRefusal = {
  /** An artifact in `artifacts` names none the session can name. */
  artifact: (asked: string, why: string): string =>
    `Not finished: "${asked}" in artifacts names no artifact of yours. ${why} Name each by the handle, id or link artifact_create answered, then call finish_item again.`,
  /** A link's address or state does not read; undefined when it does. */
  link: (link: NamedLink): string | undefined => {
    if (!WEB.test(link.url.trim())) {
      return `Not finished: the ${link.kind} link "${link.url}" is no web address. Give the address where it lives, starting https://, then call finish_item again.`;
    }
    if (link.state !== undefined && !isLinkedState(link.kind, link.state)) {
      return `Not finished: "${link.state}" is no state of a ${link.kind}. Its states are ${LINKED_STATES[link.kind].join(", ")}; leave state out when none fits. Then call finish_item again.`;
    }
    return undefined;
  },
  /**
   * The report names nothing it made, and its landing put nothing anywhere:
   * what to hand back, by kind of work. `files`: the hub collects what is
   * left in $TMPDIR/outputs/, into the item's project.
   */
  nothing: ({ files }: { files: boolean }): string =>
    `Not finished: your report names nothing you made, and nothing landed. Hand back what the work made:
- a code change: committed; the hub lands it and shows its diff
- research, an answer, a report or data: a page made with artifact_create, named in artifacts
- a changed screen or part: its design graph, named in artifacts${files ? "\n- files, pictures or video: left in $TMPDIR/outputs/" : ""}
- a pull or merge request, an issue, a sent message or post, a release or deploy: its address in links, with its kind
Then call finish_item again.`,
};
