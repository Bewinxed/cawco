/**
 * THE PROVIDER-RETRY DEADLINE. A work item whose session sits in its
 * provider's retry (core `PROVIDER_RETRY`: the provider refused the turn,
 * and the harness waits to try again) ends at its deadline for that, in
 * plain words, and its parent is told (work-items.ts `retryPassed`).
 *
 * The workflow engine ended a step's attempt whose provider would only try
 * again past the attempt's deadline (4141893c0): run d1ee813a sat 30
 * minutes in OpenCode's `retry` status (an account rate limit, the next
 * attempt about 2 h out) and learned nothing. Work items have no attempt
 * deadline, so this is theirs: from the first retry of a stretch,
 * {@link PROVIDER_RETRY_DEADLINE_MS}, or the item's own minutes budget when
 * that ends sooner. A retry whose next attempt is past the deadline ends
 * the item now, since the wait would run past it; else the item ends at the
 * deadline if the session still has not moved. Anything the session's model
 * says (an assistant message, a turn's end) is progress, and ends the
 * stretch. OpenCode and Codex say when they retry (agent opencode-session.ts
 * `#retry`); a retry at the limit of an account of CawCo's is the at-limit
 * controller's, whose harness ends the turn on it (server.ts). One at a
 * limit that says when it resets is waited for until then: a usage limit
 * ends no work.
 *
 * THE TURN A PROVIDER'S FAULT ENDS. A harness that spends its own retries
 * ends the turn on the error (Claude Code, pi, Codex, agy). When that error
 * is the provider's own fault (core `providerFault`: a 5xx, an overload, a
 * connection lost), or a limit no controller of the hub's carries, nothing
 * of the work failed: its item stays open, and its session is told to carry
 * on {@link PROVIDER_AGAIN_MS} later, again and again until the model
 * answers or the stretch's deadline comes, when the last fault fails the
 * item as any failed turn does.
 */

import { atProviderLimit, providerFault } from "@cawco/core/accounts";
import type { NeutralMessage } from "@cawco/core/session-messages";
import { workWords } from "@cawco/core/words/work";
import type { DbShape } from "./db";
import type { WorkItemRow } from "./db/project-work";
import type { HubLifetimeShape, HubTimer } from "./lifetime";
import { isLive } from "./work-item-state";

/**
 * How long a work item may sit in its provider's retry: our call, the half
 * hour run d1ee813a sat in OpenCode's before its attempt timed out.
 */
const PROVIDER_RETRY_DEADLINE_MS = 30 * 60_000;

/** How long after a turn its provider failed the session tries again: the harness has spent its own quick retries by then. */
const PROVIDER_AGAIN_MS = 5 * 60_000;

/** What a provider's retry says: its words, and when the harness tries again (ms epoch) if it said. */
export interface ProviderRetry {
  /** The refusal is the account's usage limit. */
  atLimit?: true;
  message: string;
  nextAttemptAt?: number;
}

interface Stretch {
  /** The session's next try after a turn the provider failed ({@link createProviderRetries} `takesEnd`). */
  again?: HubTimer;
  deadline: number;
  last: ProviderRetry;
  /** When the provider's retry began. */
  since: number;
  timer: HubTimer;
}

/** What a frame says of a provider that failed the session's turn, its harness's retries spent: its words; none for any other frame. */
const faultOf = (neutral: NeutralMessage): string | undefined => {
  if (neutral.type === "assistant") {
    const type = neutral.error;
    return !neutral.parent_tool_use_id &&
      type !== undefined &&
      (providerFault({ type }) || atProviderLimit({ type }))
      ? neutral.message.content
          .flatMap((block) => (block.type === "text" ? [block.text] : []))
          .join(" ")
          .trim() || type
      : undefined;
  }
  return neutral.type === "result" &&
    neutral.is_error &&
    (neutral.providerFault === true || neutral.atLimit === true)
    ? neutral.errors?.join(" ") || neutral.subtype
    : undefined;
};

const clock = (at: number): string =>
  `${new Date(at).toISOString().slice(0, 19).replace("T", " ")} UTC`;

export const createProviderRetries = ({
  again,
  db,
  lifetime,
  ended,
  online,
}: {
  /** Tells `instanceId`'s session, whose turn its provider failed, to carry on (work-items.ts `tellSession`). */
  again: (instanceId: string, words: string) => void;
  db: Pick<DbShape, "getInstancesByIds" | "workItem">;
  lifetime: HubLifetimeShape;
  /** The item of `instanceId` ends with `why`, its turn halted and its parent told (server.ts). */
  ended: (instanceId: string, why: string) => void;
  /** Whether the session's machine is connected: one that is away settles its sessions as it registers. */
  online: (machineId: string) => boolean;
}) => {
  /** Each session sitting in a provider's retry now, by id. */
  const stretches = new Map<string, Stretch>();
  /** The sessions whose running turn its provider failed: that turn's end is this module's to answer ({@link takesEnd}). */
  const faulted = new Set<string>();

  /** The live item `instanceId` runs that a stop or a landing does not hold. */
  const itemOf = (instanceId: string): WorkItemRow | undefined => {
    const [row] = db.getInstancesByIds([instanceId]);
    const item = row?.workItemId ? db.workItem(row.workItemId) : undefined;
    return item && isLive(item.state) && !item.stoppingAt && !item.landingSince
      ? item
      : undefined;
  };

  /** The deadline a stretch begun at `since` has: the hub's, or the item's minutes budget when that ends sooner. */
  const deadlineOf = (item: WorkItemRow, since: number): number => {
    const minutes = item.budgetMinutes;
    const budgeted =
      minutes === null
        ? Number.POSITIVE_INFINITY
        : item.createdAt.getTime() + minutes * 60_000;
    return Math.min(since + PROVIDER_RETRY_DEADLINE_MS, budgeted);
  };

  const forget = (instanceId: string): void => {
    const stretch = stretches.get(instanceId);
    if (stretch) {
      lifetime.cancel(stretch.again);
      lifetime.cancel(stretch.timer);
      stretches.delete(instanceId);
    }
  };

  /** The stretch's deadline came, or a retry lands past it: the item ends. */
  const end = (instanceId: string): void => {
    const stretch = stretches.get(instanceId);
    forget(instanceId);
    const [row] = db.getInstancesByIds([instanceId]);
    if (!(stretch && row && online(row.machineId) && itemOf(instanceId))) {
      return;
    }
    const { last, deadline } = stretch;
    const next =
      last.nextAttemptAt !== undefined && last.nextAttemptAt > deadline
        ? clock(last.nextAttemptAt)
        : undefined;
    const why = workWords.providerRetryEnded(
      last.message,
      clock(deadline),
      next
    );
    console.log(`[provider-retries] ${instanceId}: ${why}`);
    ended(instanceId, why);
  };

  /** The stretch `instanceId` is in, begun now when it is in none, its deadline no sooner than a limit's reset it is told of. */
  const stretchOf = (
    instanceId: string,
    item: WorkItemRow,
    retry: ProviderRetry
  ): Stretch => {
    const since = stretches.get(instanceId)?.since ?? Date.now();
    const deadline = Math.max(
      stretches.get(instanceId)?.deadline ?? deadlineOf(item, since),
      retry.atLimit && retry.nextAttemptAt !== undefined
        ? retry.nextAttemptAt + PROVIDER_RETRY_DEADLINE_MS
        : 0
    );
    const stands = stretches.get(instanceId);
    if (stands?.deadline === deadline) {
      stands.last = retry;
      return stands;
    }
    forget(instanceId);
    const stretch: Stretch = {
      deadline,
      since,
      last: retry,
      timer: lifetime.after(
        "provider retries ended",
        Math.max(0, deadline - Date.now()),
        () => end(instanceId)
      ),
    };
    stretches.set(instanceId, stretch);
    return stretch;
  };

  return {
    /** The session's provider refused its turn and its harness retries, as `retry` says. */
    retry(instanceId: string, retry: ProviderRetry): void {
      const item = itemOf(instanceId);
      if (!item) {
        forget(instanceId);
        return;
      }
      const { deadline } = stretchOf(instanceId, item, retry);
      if (retry.nextAttemptAt !== undefined && retry.nextAttemptAt > deadline) {
        end(instanceId);
      }
    },

    /**
     * Whether `neutral` belongs to a turn the provider failed on its own
     * side, of a live item's session, which stays open through it: read
     * before anything fails what the turn read (sends.ts `observeTurn`).
     * False past the stretch's deadline, where the turn fails its item.
     */
    faults(instanceId: string, neutral: NeutralMessage): boolean {
      const answers =
        neutral.type === "assistant" &&
        !neutral.parent_tool_use_id &&
        neutral.error === undefined;
      // The model answered: a mark left by a turn whose end never came goes.
      if (answers) {
        faulted.delete(instanceId);
      }
      if (faulted.has(instanceId)) {
        return true;
      }
      const message = faultOf(neutral);
      const item = message === undefined ? undefined : itemOf(instanceId);
      if (message === undefined || !item) {
        return false;
      }
      const { deadline } = stretchOf(instanceId, item, { message });
      if (Date.now() + PROVIDER_AGAIN_MS > deadline) {
        forget(instanceId);
        return false;
      }
      faulted.add(instanceId);
      return true;
    },

    /** Whether the turn that just ended was one its provider failed ({@link faults}): nothing ended, and its session tries again later. */
    takesEnd(instanceId: string): boolean {
      if (!faulted.delete(instanceId)) {
        return false;
      }
      const stretch = stretches.get(instanceId);
      if (stretch) {
        lifetime.cancel(stretch.again);
        stretch.again = lifetime.after(
          "provider tried again",
          PROVIDER_AGAIN_MS,
          () => {
            if (itemOf(instanceId)) {
              again(instanceId, workWords.providerAgain(stretch.last.message));
            }
          }
        );
        console.log(
          `[provider-retries] ${instanceId}: its provider failed its turn; it tries again in ${PROVIDER_AGAIN_MS / 60_000} minutes: ${stretch.last.message}`
        );
      }
      return true;
    },

    /** The session's model said something, or its turn ended: the retry is over. */
    progress(instanceId: string): void {
      if (!faulted.has(instanceId)) {
        forget(instanceId);
      }
    },
  };
};
