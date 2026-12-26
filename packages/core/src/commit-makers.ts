/**
 * Who made a commit, as the hub's one rule says it (hub commit-makers.ts):
 * what it asks a machine's transcript index, and how a landing's rebase
 * reads its answers. The hub hands the rebase who made each commit it may
 * write of in one variable of its environment ({@link COMMIT_MAKERS_ENV}),
 * and the two shell lines that name a session there, the link a commit
 * carries (hub landing.ts) and the copy a clash keeps (kept-both.ts), read
 * it through {@link COMMIT_MAKER_SHELL}.
 */

import type { CommitAsked, CommitsMade } from "@cawco/jsonl-parser";

/** What a commit's session was found by (hub db/schema.ts `commitMakers`). */
export const COMMIT_FOUND = ["clone", "output", "trailer"] as const;
export type CommitFound = (typeof COMMIT_FOUND)[number];

/** What the hub asks a machine's transcript index of commits (`commitMakers`). */
export interface CommitMakersAsk {
  commits: CommitAsked[];
  /** Harness session ids to answer of too, whether or not they made any. */
  sessions: string[];
}

/** A machine's answer to a {@link CommitMakersAsk}. */
export interface CommitMakersAnswer extends CommitsMade {
  /** Every transcript as it stood then is in the index, ms epoch: a commit made after it may have a maker the index has not read yet. */
  indexedThrough: number;
}

/**
 * The variable a landing's rebase finds who made its commits in: a line for
 * each session, its id then the author times of its commits, epoch seconds,
 * a space after each; and one that opens {@link NO_MAKER}, of those whose
 * link names a session that can't have made them. A commit on no line is
 * one the hub can say nothing of.
 */
export const COMMIT_MAKERS_ENV = "CAWCO_COMMIT_MAKERS";
/** In place of a session's id: none made it, whatever its link says. */
export const NO_MAKER = "-";

/** {@link COMMIT_MAKERS_ENV}'s value: `times`, each session's (or {@link NO_MAKER}'s) commits' author times. */
export const commitMakersValue = (
  times: ReadonlyMap<string, ReadonlySet<number>>
): string =>
  [...times].map(([who, at]) => `${who} ${[...at].join(" ")} `).join("\n");

/**
 * A shell function, `commit_maker <commit>`: the session that made it, or
 * {@link NO_MAKER}, by {@link COMMIT_MAKERS_ENV}; nothing where that says
 * nothing of it, as in every git no landing runs. Without a single quote,
 * or a `%` git expands in a merge driver: the driver's script holds it
 * (kept-both.ts).
 */
export const COMMIT_MAKER_SHELL = `commit_maker() { printf "%s\\n" "\${${COMMIT_MAKERS_ENV}:-}" | grep -F -m 1 " $(git log -1 --format=%at "$1") " | cut -d " " -f 1; }`;

/**
 * An agent's co-author line, `<name> <noreply@…>`: a program signs with an
 * address nobody reads, while a person who hides theirs has one of their own
 * at a `noreply` host (GitHub's `<id>+<login>@users.noreply.github.com`).
 * Group 1 is the name. It reads alike as a JavaScript pattern and as
 * `sed -E`'s.
 */
export const AGENT_AUTHOR_PATTERN = "^(.*[^ ]) *<noreply@[^>]+>$";
const AGENT_AUTHOR = new RegExp(AGENT_AUTHOR_PATTERN, "u");
/** The trailer agents sign a commit in. */
export const CO_AUTHOR_TRAILER = "Co-Authored-By";

/** The agent the last of a commit's co-author lines names; undefined when none names one. */
export const agentAuthorIn = (
  coAuthors: readonly string[]
): string | undefined =>
  coAuthors
    .map((line) => AGENT_AUTHOR.exec(line.trim())?.[1])
    .findLast((name) => name !== undefined);
