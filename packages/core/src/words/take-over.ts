/**
 * What `git_take_over` answers a session for each URL it names (hub
 * take-over.ts). A session is named by its link.
 */
import type { MirrorState } from "@cawco/providers/provider";

export const takeOverWords = {
  /** The caller hears no outside event, whatever it owns: `why` it is over to the router. */
  neverHears: (why: string) =>
    `Nothing was taken over, as you would hear nothing of it: ${why}. Have another session take it over.`,
  notAnItem:
    "Not taken: this names no pull request, merge request or issue on a git host CawCo knows. Give its page, like https://github.com/owner/repo/pull/12.",
  owned: "Already yours: what happens on it comes to you.",
  /** The caller hears it already, as the nearest open session above an owner that is over. */
  heard: (owners: readonly string[]) =>
    `Already comes to you, as the nearest open session above its owner, ${owners.join(" and ")}.`,
  /** Another session owns it, or is the nearest open one above an owner that is over. */
  answered: (session: string) =>
    `Not taken: ${session} answers for it. Tell that session what you know of it (handoff).`,
  /** A running attempt's task links it; the attempt may take it, which is how it hears the comments on a request its task only links. */
  attempt: (session: string) =>
    `Not taken: ${session} answers for it, at work on the task that links it. That session can take it over itself, and hears its comments and reviews once it has.`,
  unread: (why: string) => `Not taken, as the hub can't follow it: ${why}`,
  noState: "its host didn't say whether it is open.",
  /** No connection reads its host for the project; `refused`: each that could not sign in, and why. */
  noConnection: (host: string, refused: readonly string[]) =>
    `no connection of your project's reads ${host}${refused.length > 0 ? ` (${refused.join("; ")})` : ""}.`,
  ended: (title: string, state: MirrorState) =>
    `Not taken: "${title}" is already ${state}, so nothing more is followed on it.`,
  /** `earlier`: the sessions that owned it before. */
  taken: (title: string, state: MirrorState, earlier: readonly string[]) =>
    `Yours now: "${title}" (${state}). What happens on it from now on comes to you; read what was said before on its page${earlier.length > 0 ? `, and what was done for it in ${earlier.join(" and ")}` : ""}.`,
} as const;
