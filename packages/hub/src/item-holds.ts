import { isBlocked, type WorkItemRow } from "./db/project-work";

/**
 * What holds a live work item right now: each reason the hub leaves it
 * alone, named, in the one order its holds are read. A guard reads the
 * holds it cares about ({@link itemHold}) and acts on the first.
 *
 * From its row:
 * - `held`: an interrupt, or a sleep past its limit, holds it (`heldAt`):
 *   only its parent, its conversation or the person wakes it.
 * - `stopping`: a stop asked for it is under way (`stoppingAt`).
 * - `blocked`: its delegate type, machine or account is missing
 *   (`blocked`).
 * - `landing`: its landing runs (`landingSince`, any
 *   phase but `completing`).
 * - `completing`: its submission waits on its own delegates (`landingSince`
 *   in phase `completing`).
 *
 * From what the hub knows now ({@link ItemFacts}):
 * - `paused`: the machine under its workspace is paused.
 * - `custody`: its machine's reconnect has not decided whether its
 *   session's process is still there.
 * - `waiting`: a step of its session's plan waits on something
 *   (step-waits.ts): that wait's end wakes it.
 * - `verifying`: its result is being checked (a design's, or a task's
 *   acceptance), or it is a reviewer between rounds.
 * - `finishing`: this hub runs its landing, or a stop's landing is still
 *   ending.
 * - `movedOn`: its session has moved on to another item.
 * - `offline`: its session's machine is not connected.
 * - `hearerUnknown`: whether anyone is left to hear its reports is not known:
 *   the machine of the one it reports to is away, or can't say which sessions
 *   it runs (work-items.ts `hearing`). That machine's return says, or its
 *   removal.
 * - `accountHeld`: its session waits for an account: at its account's limit
 *   or for its sign-in (at-limit.ts `stall`), or on none since its account
 *   went. The controller carries it on once one can take it.
 * - `sendComing`: a send on its way to its session is its next turn.
 * - `onAnswer`: its session has an open question of its own, whoever is to
 *   answer it (work-items.ts `onAnswer`): the answer is its next turn.
 * - `othersAtWork`: its own delegates, or sessions it directs, are at work
 *   (work-items.ts `othersAtWork`): their report is its next turn.
 */
export const HOLD_ORDER = [
  "held",
  "stopping",
  "blocked",
  "paused",
  "custody",
  "waiting",
  "verifying",
  "landing",
  "completing",
  "finishing",
  "movedOn",
  "offline",
  "hearerUnknown",
  "accountHeld",
  "sendComing",
  "onAnswer",
  "othersAtWork",
] as const;

/** One hold of {@link HOLD_ORDER}: a hold is named there, in its place in the order, or not at all. */
export type ItemHold = (typeof HOLD_ORDER)[number];

/** The holds read from what the hub knows now rather than from the item's row. */
type FactHold = Extract<
  ItemHold,
  | "accountHeld"
  | "custody"
  | "finishing"
  | "hearerUnknown"
  | "movedOn"
  | "offline"
  | "onAnswer"
  | "othersAtWork"
  | "paused"
  | "sendComing"
  | "verifying"
  | "waiting"
>;

/**
 * What the hub knows of an item now, beyond its row: one read for each such
 * hold among those asked, read only once the holds before it are not.
 */
type ItemFacts<T extends ItemHold> = {
  readonly [Hold in Extract<T, FactHold>]: () => boolean;
};

/** The columns of an item its holds read. */
type HoldColumns = Pick<
  WorkItemRow,
  | "blockedKind"
  | "blockedUnread"
  | "heldAt"
  | "landingPhase"
  | "landingSince"
  | "stoppingAt"
>;

/** Each hold read from the item's row. */
const ROW_HOLDS: Record<
  Exclude<ItemHold, FactHold>,
  (item: HoldColumns) => boolean
> = {
  held: (item) => item.heldAt !== null,
  stopping: (item) => item.stoppingAt !== null,
  blocked: isBlocked,
  landing: (item) => !!item.landingSince && item.landingPhase !== "completing",
  completing: (item) =>
    !!item.landingSince && item.landingPhase === "completing",
};

const isRowHold = (hold: ItemHold): hold is Exclude<ItemHold, FactHold> =>
  hold in ROW_HOLDS;

/**
 * THE ONE READING of what holds an item: the first hold among `among` that
 * is true of `item` and `facts`, in the order of {@link ItemHold}, or
 * nothing. Each fact a hold asked for reads must be given, and is read only
 * when the holds before it are not.
 */
export const itemHold = <T extends ItemHold>(
  item: HoldColumns,
  among: readonly T[],
  facts: ItemFacts<T>
): T | undefined => {
  const asked: readonly ItemHold[] = among;
  const known: Partial<Record<FactHold, () => boolean>> = facts;
  return HOLD_ORDER.find(
    (hold): hold is T =>
      asked.includes(hold) &&
      (isRowHold(hold) ? ROW_HOLDS[hold](item) : known[hold]?.() === true)
  );
};
