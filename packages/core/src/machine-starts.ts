/**
 * Where a session start can go: the rules the hub refuses a start by and the
 * New Session form holds Start by, read from here by both, so the form holds
 * no start the hub would take.
 */

/** A machine's link as a start meets it: its agent linked, or until when its way back is held open. */
export interface StartPresence {
  /** Until when (epoch ms) the hub holds the machine's way back open; null when it does not. */
  readonly awayUntil: number | null;
  readonly linked: boolean;
}

/**
 * Whether a machine takes a session start at `now`: its agent is linked (a
 * machine installing an update or paused keeps the start for later), or its
 * link dropped inside its reconnect window, where the hub keeps the start
 * for its return (hub start-holds.ts `startHold`). Only an offline machine
 * refuses one.
 */
export const takesStarts = (machine: StartPresence, now: number): boolean =>
  machine.linked || (machine.awayUntil !== null && machine.awayUntil > now);

/** `path` ending in one slash, so a folder never matches a sibling that starts with its name. */
const slashed = (path: string): string =>
  path.endsWith("/") ? path : `${path}/`;

/**
 * The checkout of `checkouts` whose folder `cwd` (absolute, normalised) is
 * or is inside, the deepest where they nest: a start there runs in that
 * checkout's folder, which the machine never makes again once it has stood
 * there (core `SpawnPayload.place`).
 */
export const holdingCheckout = <T extends { readonly path: string }>(
  checkouts: readonly T[],
  cwd: string
): T | undefined =>
  checkouts
    .filter((one) => slashed(cwd).startsWith(slashed(one.path)))
    .sort((a, b) => b.path.length - a.path.length)[0];
