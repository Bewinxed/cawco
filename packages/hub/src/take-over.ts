/**
 * Taking over a pull request, a merge request or an issue (`git_take_over`):
 * an open session makes itself the owner of one no open session answers for,
 * and from then on hears what happens there as if it had opened it. It is
 * the ownership session-items.ts records, under a way of its own (core
 * `TAKEN_OVER`), so the same poll follows it (links.ts) and the same router
 * tells its owner (triggers.ts); the rows of its earlier owners stay.
 *
 * - **Never from an open session.** Who answers is the router's own word
 *   (triggers.ts `answering`), asked of every project that owns the item and
 *   of the running attempt of the caller's project's task that links it.
 * - **Only what the hub can follow.** The item is read first, through the
 *   connection the project's poll reads it with (clock.ts `readItem`): one
 *   already merged or closed, or one no connection reads, is refused.
 * - **What came before is no news.** The read goes on from where the item's
 *   follow stood, so what happened since is recorded on the item, and the
 *   router tells an owner only of what happened since the item is its own.
 * - **One at a time.** Who answers is asked again after the read, in one
 *   synchronous step with the write, so of two sessions that take one item
 *   at once the second finds the first.
 */

import { isOneOf } from "@cawco/core/one-of";
import type { InstanceRow } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import {
  OPENED_KINDS,
  type OpenedKind,
  TAKEN_OVER,
} from "@cawco/core/session-items";
import { takeOverWords } from "@cawco/core/words/take-over";
import {
  FORGE_IDS,
  type ForgeId,
  type ItemRef,
} from "@cawco/providers/provider";
import { itemOfUrl } from "@cawco/providers/registry";
import { Effect } from "effect";
import { problem } from "elysia";
import type { Clock } from "./clock";
import type { DbShape } from "./db";
import { boardTitle } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import { recordsProjectOf } from "./records-project";
import type { SessionItems } from "./session-items";
import type { Triggers } from "./triggers";

export interface TakeOverDeps {
  readonly clock: Pick<Clock, "readItem">;
  readonly db: Pick<
    DbShape,
    "getInstancesByIds" | "sessionItems" | "taskLinks" | "workItem"
  >;
  readonly lifetime: Pick<HubLifetimeShape, "run">;
  readonly sessionItems: Pick<SessionItems, "own">;
  readonly triggers: Pick<Triggers, "answering" | "neverHears">;
}

/** What came of taking over the item at `url`: whether it is the caller's now, and why, in words. */
export interface TookOver {
  says: string;
  taken: boolean;
  url: string;
}

type ForgeItem = ItemRef & { kind: OpenedKind; provider: ForgeId };

/** The pull request, merge request or issue on a forge a URL names; undefined for any other. */
const forgeItemOf = (url: string): ForgeItem | undefined => {
  const ref = itemOfUrl(url);
  return ref &&
    isOneOf(OPENED_KINDS, ref.kind) &&
    isOneOf(FORGE_IDS, ref.provider)
    ? { ...ref, kind: ref.kind, provider: ref.provider }
    : undefined;
};

const linkOf = (session: InstanceRow): string =>
  sessionLink(session.id, boardTitle(session));

export const createTakeOver = ({
  clock,
  db,
  lifetime,
  sessionItems,
  triggers,
}: TakeOverDeps) => {
  /** The links of the item's owners but `caller`, over or not. */
  const ownersBut = (caller: InstanceRow, ref: ForgeItem): string[] => {
    const ids = db.sessionItems
      .ownersAnywhere(ref)
      .flatMap(({ id }) => (id === caller.id ? [] : [id]));
    return db.getInstancesByIds([...new Set(ids)]).map(linkOf);
  };

  /** The task of project `projectId` whose attempt hears of the item: the one its events are about (links.ts `onEvent`). */
  const taskLinking = (projectId: string, ref: ForgeItem): string | undefined =>
    db.taskLinks.byItem(projectId, {
      source: ref.provider,
      number: Number(ref.key),
      container: ref.container,
      host: ref.host,
      kind: ref.kind,
    })[0]?.link.taskId;

  /** Why `caller` does not take the item now, as someone answers for it already, itself included; undefined when no one does. */
  const answered = (
    caller: InstanceRow,
    projectId: string,
    ref: ForgeItem
  ): string | undefined => {
    const owners = db.sessionItems.ownersAnywhere(ref);
    const under = (id: string) =>
      owners.filter((owner) => owner.projectId === id);
    const here = triggers.answering(
      projectId,
      ref.url,
      under(projectId),
      taskLinking(projectId, ref)
    );
    const others = new Set(owners.map((owner) => owner.projectId));
    others.delete(projectId);
    const all = [
      ...here,
      ...[...others].flatMap((id) =>
        triggers.answering(id, ref.url, under(id))
      ),
    ];
    const [first] = here;
    if (first?.as === "owner" && first.session.id === caller.id) {
      return takeOverWords.owned;
    }
    const other = all.find(({ session }) => session.id !== caller.id);
    if (other) {
      const link = linkOf(other.session);
      return other.as === "attempt"
        ? takeOverWords.attempt(link)
        : takeOverWords.answered(link);
    }
    // An attempt whose task links the item may take it: a request its task
    // only links has no more than its state read (links.ts `markIn`).
    return here.some(({ as }) => as !== "attempt")
      ? takeOverWords.heard(ownersBut(caller, ref))
      : undefined;
  };

  const takeOne = Effect.fnUntraced(function* (
    caller: InstanceRow,
    projectId: string,
    url: string
  ): Effect.fn.Return<TookOver> {
    const not = (says: string): TookOver => ({ says, taken: false, url });
    const ref = forgeItemOf(url);
    if (!ref) {
      return not(takeOverWords.notAnItem);
    }
    const already = answered(caller, projectId, ref);
    if (already !== undefined) {
      return not(already);
    }
    const read = yield* clock.readItem(projectId, ref);
    if ("refused" in read) {
      return not(
        takeOverWords.unread(takeOverWords.noConnection(ref.host, read.refused))
      );
    }
    const { problem: unread, state, title } = read.found;
    if (unread !== null || state === null) {
      return not(takeOverWords.unread(unread ?? takeOverWords.noState));
    }
    if (state !== "open" && state !== "draft") {
      return not(takeOverWords.ended(title, state));
    }
    // From here to the write nothing waits: no other take over runs between.
    const since = answered(caller, projectId, ref);
    if (since !== undefined) {
      return not(since);
    }
    const earlier = ownersBut(caller, ref);
    sessionItems.own(caller.id, ref.url, TAKEN_OVER);
    return {
      says: takeOverWords.taken(title, state, earlier),
      taken: true,
      url,
    };
  });

  return {
    /** Session `id` takes over each item `urls` name that no open session answers for: what came of each, one's refusal stopping no other. */
    take: (id: string, urls: readonly string[]) => {
      const [caller] = db.getInstancesByIds([id]);
      if (!caller) {
        return problem(404, {
          code: "unknown-calling-session",
          detail: "Unknown calling session.",
        });
      }
      const projectId = recordsProjectOf(db, caller);
      const deaf = triggers.neverHears(caller, projectId);
      if (deaf !== undefined) {
        return problem(409, {
          code: "take-over-unheard",
          detail: takeOverWords.neverHears(deaf),
        });
      }
      return lifetime.run(
        Effect.forEach(
          new Set(urls.map((url) => url.trim())),
          (url) => takeOne(caller, projectId, url),
          { concurrency: "unbounded" }
        )
      );
    },
  };
};

export type TakeOver = ReturnType<typeof createTakeOver>;
