/**
 * What a session is doing now: a turn, something waiting on the owner, or
 * nothing. The fleet view's whole vocabulary, what the daemon folds its
 * frames into (index.ts `SessionPulse`), and what decides whether a
 * session may be archived (archive.ts).
 */
import type { ArtifactNeed } from "./artifact-needs";

export const ACTIVITIES = ["working", "blocked", "idle"] as const;
export type Activity = (typeof ACTIVITIES)[number];

/**
 * What holds each session on the person: the asks and the Needs you
 * artifacts of its own that wait on them, each as the caller gave it. A
 * session held so is one the person sees as needing them ({@link
 * shownNeedingYou}), and an account's admission reads it; whether a session
 * waits on anyone's answer at all is a wider question (hub
 * answer-waits.ts). Something of a session holds it while:
 *
 * - an ask is parked under it for the person: a permission, a question
 *   `ask` put, a post held for them. One routed to the session's parent
 *   (`routedTo: "parent"`) waits on that agent, not on the person, until
 *   the parent hands it up (the hub's `unroute` takes the routing off);
 * - an artifact it holds is in Needs you (artifact-needs.ts): a decision
 *   page with a card not picked, a design graph's directions not picked.
 *   One put away with Not now (`parked`) is out of Needs you, and out of
 *   here.
 *
 * The daemon's pulse sees only the first: an artifact is the hub's. Where
 * the person sees it is {@link shownNeedingYou}'s.
 */
export const heldOnPerson = <
  A extends { instanceId?: string | null; routedTo?: unknown },
  N extends Pick<ArtifactNeed, "instanceId" | "parked">,
>(sources: {
  artifacts: Iterable<N>;
  asks: Iterable<A>;
}): Map<string, { artifacts: N[]; asks: A[] }> => {
  const held = new Map<string, { artifacts: N[]; asks: A[] }>();
  const of = (id: string) => {
    let one = held.get(id);
    if (!one) {
      one = { artifacts: [], asks: [] };
      held.set(id, one);
    }
    return one;
  };
  for (const ask of sources.asks) {
    if (ask.instanceId && ask.routedTo !== "parent") {
      of(ask.instanceId).asks.push(ask);
    }
  }
  for (const need of sources.artifacts) {
    if (!need.parked) {
      of(need.instanceId).artifacts.push(need);
    }
  }
  return held;
};

/**
 * The sessions the person sees as needing him: for each session
 * {@link heldOnPerson} holds, the session at the top of its chain of
 * parents (`parentOf`), the one he talks to, whose conversation draws what
 * its delegates at any depth put to him (the dashboard's SessionPane). A
 * delegate is never one: what it waits on reaches him through its top, so
 * one ask or card marks one session and is counted once. Every mark that
 * says a session needs you reads this (a tab's glyph, a row's mark, a
 * card's tone, the fleet count, Find's state), and such a session is
 * `blocked` whatever its turn is doing.
 */
export const shownNeedingYou = (sources: {
  artifacts: Iterable<Pick<ArtifactNeed, "instanceId" | "parked">>;
  asks: Iterable<{ instanceId?: string | null; routedTo?: unknown }>;
  /** The session that started a session, when one did and it talks to the person through it. */
  parentOf: (instanceId: string) => string | null | undefined;
}): Set<string> =>
  new Set(
    [...heldOnPerson(sources).keys()].map(
      (id) => sessionChain(id, sources.parentOf).at(-1) ?? id
    )
  );

/**
 * `instanceId` and every session above it, nearest first, by `parentOf`;
 * `instanceId` alone without one. A chain that comes back on itself (a
 * row that names a descendant as its parent) ends where it would repeat.
 */
export const sessionChain = (
  instanceId: string,
  parentOf?: (instanceId: string) => string | null | undefined
): string[] => {
  const chain = [instanceId];
  let parent = parentOf?.(instanceId);
  while (parent && !chain.includes(parent)) {
    chain.push(parent);
    parent = parentOf?.(parent);
  }
  return chain;
};
