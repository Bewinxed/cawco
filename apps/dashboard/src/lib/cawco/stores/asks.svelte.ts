/**
 * The asks parked on sessions and who waits on the person: each ask as the
 * hub parks and settles it, in the order this device heard it against the
 * reads of `/api/pending`; the asks for the person across the fleet; and
 * what each session needs from you, held per board row.
 */

import {
  type Activity,
  sessionChain,
  shownNeedingYou,
} from "@cawco/core/activity";
import { asksThroughOf } from "@cawco/core/controller";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { PermissionResult } from "@cawco/core/session-messages";
import { isHubParent, standsUnderOf } from "@cawco/core/triggers";
import { PERMISSION_DENIED } from "@cawco/core/words/permission-lines";
import { sessionActivity } from "../activity";
import { carryAskDrafts } from "../ask-drafts.svelte";
import { type FrameOf, takeFrame } from "../hub/frames";
import { parkedAsks, servedNeeds } from "../served-needs";
import { routedToParent } from "../transcript/present";
import {
  boardState,
  boardStore,
  instanceIndex,
  isStale,
  pulseOf,
  type RowsMoved,
  rowById,
} from "./board.svelte";
import { askOff } from "./changing.svelte";
import { isSubscribed } from "./follows.svelte";
import { needsStore } from "./needs.svelte";
import {
  type BlockedRequest,
  type PendingPermission,
  pendingOf,
  routedOf,
  session,
  sessionsState,
  trackWorking,
} from "./sessions.svelte";
import { workItemsState } from "./work-items.svelte";

/**
 * What each hub row's session needs from you ({@link activityNow}), held
 * per row: every list asks it of every row it holds, and asked afresh each
 * time, a turn ending somewhere re-ran it for the whole board. Each is
 * worked out again only when what it reads moves (its row, its pulse's
 * activity, its parked asks, its subscription). Made as the row arrives,
 * in the socket's or a read's handler, outside every component, so no
 * component's teardown takes it.
 */
class RowActivity {
  readonly id: string;
  readonly value = $derived.by(() => activityNow(this.id));
  constructor(id: string) {
    this.id = id;
  }
}

const rowActivity = new Map<string, RowActivity>();

/** Each row the board took holds its activity, and each row it let go lets its go. */
export function holdActivities({ moved, gone }: RowsMoved): void {
  for (const id of gone) {
    rowActivity.delete(id);
  }
  for (const row of moved) {
    if (!rowActivity.has(row.id)) {
      rowActivity.set(row.id, new RowActivity(row.id));
    }
  }
}

/**
 * The order this device hears the hub's word on asks in: each ask parked and
 * each ask settled takes the next number. A read of `/api/pending` notes the
 * number it was asked for at, and what was heard after that is newer than it.
 */
let askHeard = 0;

/** The number the last ask heard took: a read of `/api/pending` asked for now notes it. */
export const asksHeard = (): number => askHeard;

const hearAsk = (): number => {
  askHeard += 1;
  return askHeard;
};

/** The asks heard settled, by request id, with when; the oldest go past a few hundred. */
const askSettledHeard = new Map<string, number>();

const SETTLED_HEARD_KEPT = 512;

export const hearSettled = (requestId: string): void => {
  askSettledHeard.delete(requestId);
  askSettledHeard.set(requestId, hearAsk());
  if (askSettledHeard.size > SETTLED_HEARD_KEPT) {
    const [oldest] = askSettledHeard.keys();
    askSettledHeard.delete(oldest);
  }
};

/**
 * THE PRESS IS THE ANSWER. An ask this tab has answered leaves its
 * session's list at the press, on every screen that draws it (the composer's
 * stack, Needs you, the peek, the session's card), and the next comes
 * forward in the same frame; the hub's taking the answer only confirms it.
 * Kept here, by request id, until the hub takes it or the ask is over: the
 * hub refusing it puts the ask back where it stood, its refusal under its
 * buttons (commands.svelte.ts `permission.answer`). A read or a frame that
 * still lists it while the answer is out does not bring it back.
 */
const answersOut = new Map<
  string,
  { ask: PendingPermission; at: number; instanceId: string }
>();

/** The ask whose answer the hub refused last, until its conversation's run has it in front again (SessionPane `bringUp`). */
let refusedBack = $state.raw<string | null>(null);

/** The ask `requestId` is answered from this tab, and the hub has not refused the answer. */
const answerOut = (requestId: string): boolean => answersOut.has(requestId);

/** The ask `requestId` as it stood when this tab answered it, while that answer is out. */
export const askAnswered = (requestId: string): PendingPermission | null =>
  answersOut.get(requestId)?.ask ?? null;

/** This tab answered the ask `requestId`: it leaves its session's list now. */
export function answerAsk(requestId: string): PendingPermission | null {
  for (const target of Object.values(sessionsState.sessions)) {
    const at = target.pending.findIndex((p) => p.requestId === requestId);
    const ask = target.pending[at];
    if (ask) {
      answersOut.set(requestId, { ask, at, instanceId: target.instanceId });
      target.pending = target.pending.filter((p) => p !== ask);
      trackWorking(target);
      return ask;
    }
  }
  return null;
}

/** The hub took this tab's answer, or the ask is over: nothing is kept for it. */
export const answerLanded = (requestId: string): void => {
  answersOut.delete(requestId);
};

/** The hub refused this tab's answer: the ask stands again in its place on the list, newest heard, and comes back in front. */
export function answerRefused(requestId: string): void {
  const out = answersOut.get(requestId);
  answersOut.delete(requestId);
  if (!out) {
    return;
  }
  const target = session(out.instanceId);
  if (!target.pending.some((p) => p.requestId === requestId)) {
    target.pending = target.pending.toSpliced(out.at, 0, {
      ...out.ask,
      heard: hearAsk(),
    });
    trackWorking(target);
  }
  refusedBack = requestId;
}

/**
 * An ask as the hub hands it a page, on its socket (a `frames` envelope) or
 * as `/api/pending` lists it: its frame, its request, and the machine whose
 * it is.
 */
type FramedAsk = Pick<
  HubEnvelope<"frames">,
  "machineId" | "payload" | "requestId"
>;

/**
 * The hub's parked asks as `/api/pending` answered, read when `readFrom` was
 * heard. The read is the whole truth as of then: an ask settled while this
 * tab was away sent its `permission_settled` to nobody listening. What the
 * socket said since is newer than the read: an ask parked meanwhile (a
 * restarted hub hearing its agents replay theirs) stays, and one settled
 * meanwhile is not put back.
 */
export function adoptPending(pending: FramedAsk[], readFrom: number): void {
  const parked = new Set(pending.map((envelope) => envelope.requestId));
  const stands = (p: PendingPermission): boolean =>
    parked.has(p.requestId) || p.heard > readFrom;
  for (const target of Object.values(sessionsState.sessions)) {
    if (!target.pending.every(stands)) {
      target.pending = target.pending.filter(stands);
      trackWorking(target);
    }
  }
  for (const envelope of pending) {
    if (
      (askSettledHeard.get(envelope.requestId ?? "") ?? 0) <= readFrom &&
      !answerOut(envelope.requestId ?? "")
    ) {
      adoptAskMachine(envelope);
      takeFrame(envelope.payload);
    }
  }
}

/**
 * An ask the hub parked for no session it keeps a row for (a project's
 * memory proposal, hub memory.ts): its answer names the envelope's machine,
 * since no row says one.
 */
export function adoptAskMachine(envelope: FramedAsk): void {
  const frame = envelope.payload;
  if (
    frame.kind !== "permission_request" ||
    !envelope.machineId ||
    instanceIndex.byId.has(frame.instanceId)
  ) {
    return;
  }
  const target = session(frame.instanceId);
  if (!target.machineId) {
    target.machineId = envelope.machineId;
  }
}

/**
 * An ask the hub parked: on its session, and off any other it stood on
 * before (its session folded into the one it went on in).
 */
export function takePermissionRequest(
  frame: FrameOf<"permission_request">
): void {
  // Answered from here, the hub not yet having said so: it stays off.
  if (answerOut(frame.requestId)) {
    return;
  }
  const target = session(frame.instanceId);
  // One back on the list stands by the list again; one that took another's
  // place holds what he had in that one.
  askOff(frame.requestId);
  carryAskDrafts(frame.requestId, frame.input);
  // An ask is parked in one session: one the hub parked again under
  // another (its session folded into the one it went on in) leaves
  // the session it stood in.
  for (const other of Object.values(sessionsState.sessions)) {
    if (
      other !== target &&
      other.pending.some((p) => p.requestId === frame.requestId)
    ) {
      other.pending = other.pending.filter(
        (p) => p.requestId !== frame.requestId
      );
      trackWorking(other);
    }
  }
  const existing = target.pending.find((p) => p.requestId === frame.requestId);
  if (existing) {
    // A re-broadcast (the parent died) clears the tag, so the ask returns
    // to the user's queue; a fresh arrival keeps it out. Either way the
    // stored entry follows the latest word from the hub.
    existing.routedTo = routedOf(frame);
    existing.raisedAt = frame.raisedAt;
    existing.step = frame.step;
    existing.presentation = frame.presentation;
    // A proposal's session moved on (a fold): its card follows.
    existing.originInstanceId = frame.originInstanceId;
    existing.heard = hearAsk();
  } else {
    target.pending.push(pendingOf(frame, hearAsk()));
  }
  trackWorking(target);
  target.lastActivityAt = new Date();
}

/** The answers a permission card offers — the keyboard has one key for each. */
export type PermissionAnswer = "allow" | "deny" | "always";

/**
 * What an answer means on the wire. `always` has the harness save what the
 * card named (`grants`), handing back its own updates where it gave some.
 */
export function permissionAnswer(
  request: PendingPermission,
  answer: PermissionAnswer
): PermissionResult {
  // A browser ask's Deny refuses and says nothing more: its card takes no words.
  if (answer === "deny") {
    return {
      behavior: "deny",
      message: request.browserAsk ? "" : PERMISSION_DENIED,
    };
  }
  return {
    behavior: "allow",
    updatedInput: request.input,
    ...(answer === "always" && {
      remember: true,
      ...(request.suggestions && { updatedPermissions: request.suggestions }),
    }),
  };
}

/**
 * Who started each delegate, by its instance id, from its work item: a
 * delegate's row may not be on the board (asleep, its item over and taken
 * up again) while its ask stands, and its work item still names its parent.
 */
const itemParents = $derived(
  new Map(
    Object.values(workItemsState.workItems).map((item) => [
      item.instanceId,
      item.parentInstanceId,
    ])
  )
);

/**
 * The session that started `instanceId`, by its row, else by its work item;
 * null for none, for one another session took charge of (core
 * `asksThroughOf`), and for a run the hub started (core `isHubParent`: a
 * task's, a routine's or an event's run names its thing, `thing:task:<id>`,
 * which no session's row has). Such a run talks to the person itself: its
 * asks stand in its own conversation, never under an id nothing opens. One
 * on a session's work (a check's reviewer) asks through that session (core
 * `standsUnderOf`).
 */
function parentOf(instanceId: string): string | null {
  const row = rowById(instanceId);
  if (row?.parentInstanceId) {
    return asksThroughOf(row);
  }
  const parent = itemParents.get(instanceId);
  return parent && !isHubParent(parent)
    ? parent
    : (standsUnderOf(parent) ?? null);
}

/**
 * The sessions the person sees as needing him (core `shownNeedingYou`):
 * each conversation an ask for him (not one routed to a parent) or an
 * artifact in Needs you stands under, at any depth, marked on its top
 * alone ({@link parentOf}); a delegate never. The set it gave before while
 * it holds the same sessions, so a frame that moved an ask's words wakes
 * no row's activity.
 */
const waiting = $derived.by((): ReadonlySet<string> => {
  const now = shownNeedingYou({
    asks: Object.values(sessionsState.sessions).flatMap((target) =>
      target.pending.map((request) => ({
        instanceId: target.instanceId,
        routedTo: request.routedTo,
      }))
    ),
    artifacts: needsStore.artifactNeedsOpen,
    parentOf,
  });
  if (
    now.size === waitingWas.size &&
    [...now].every((id) => waitingWas.has(id))
  ) {
    return waitingWas;
  }
  waitingWas = now;
  return now;
});

let waitingWas: ReadonlySet<string> = new Set();

/**
 * What a session needs from you — `idle` for one nothing has been heard
 * from. A hub row's is held per row ({@link RowActivity}).
 */
function activityFor(instanceId: string): Activity {
  return rowActivity.get(instanceId)?.value ?? activityNow(instanceId);
}

/** What a session needs from you — `idle` for one nothing has been heard from. */
function activityNow(instanceId: string): Activity {
  const row = rowById(instanceId);
  return sessionActivity({
    waiting: waiting.has(instanceId),
    moving: row?.status === "moving",
    runningDelegates: row?.runningDelegates ?? 0,
    session: sessionsState.sessions[instanceId],
    subscribed: isSubscribed(instanceId),
    pulse: pulseOf(instanceId)?.activity,
  });
}

/**
 * Every permission waiting on the user, across every machine. This is the
 * question the fleet view exists to answer, so it is derived from the sessions
 * themselves rather than tracked separately: once per change to what it
 * reads, each asking session's own row read by its id.
 */
/**
 * The sessions holding asks, as the hub last said: until this page's own
 * read of `/api/pending` lands (`asksRead`), the asks the server read for
 * the first paint (served-needs.ts), so Caw's count and Needs you stand
 * with them from the first frame.
 */
const asking = $derived.by(
  (): readonly {
    cwd: string;
    instanceId: string;
    machineId: string;
    pending: PendingPermission[];
  }[] => {
    const served = boardState.asksRead ? null : servedNeeds();
    if (!served) {
      return Object.values(sessionsState.sessions);
    }
    const held = new Map<
      string,
      {
        cwd: string;
        instanceId: string;
        machineId: string;
        pending: PendingPermission[];
      }
    >();
    for (const { machineId, payload } of parkedAsks(served.pending)) {
      const one = held.get(payload.instanceId) ?? {
        cwd: rowById(payload.instanceId)?.cwd ?? "",
        instanceId: payload.instanceId,
        machineId,
        pending: [],
      };
      one.pending.push(pendingOf(payload, 0));
      held.set(payload.instanceId, one);
    }
    return [...held.values()];
  }
);

const blocked = $derived.by((): BlockedRequest[] => {
  const rows: BlockedRequest[] = [];
  for (const target of asking) {
    if (target.pending.length === 0) {
      continue;
    }
    // Every ask the hub holds is listed, whatever its session's row says:
    // the hub settles the asks of a process that ended, and keeps the ones
    // that outlive it (a question `ask` put, a post held for you) until they
    // are answered or the session ends for good. One whose machine the hub
    // cannot reach (`unknown`) is marked stale. Across a reconnect the asks
    // hold as last read until the hub's read replaces them (`adoptPending`).
    const row = rowById(target.instanceId);
    const machine = boardStore.machines.find(
      (one) => one.machineId === target.machineId
    );
    for (const request of target.pending) {
      // A delegate's ask is the parent's to answer, not the user's: it stays on
      // the delegate's own transcript but never lands in this queue.
      if (routedToParent(request)) {
        continue;
      }
      rows.push({
        instanceId: target.instanceId,
        machineId: target.machineId,
        hostname: machine?.hostname ?? target.machineId,
        cwd: target.cwd,
        request,
        stale: row !== undefined && isStale(row),
      });
    }
  }
  // The very list it gave before while it says the same asks the same
  // way: a frame that moved a session's transcript re-asks this, and a
  // new list woke every list that leaves the asks out.
  if (
    rows.length === blockedWas.length &&
    rows.every((one, i) => sameAsk(one, blockedWas[i]))
  ) {
    return blockedWas;
  }
  blockedWas = rows;
  return rows;
});

let blockedWas: BlockedRequest[] = [];

const sameAsk = (a: BlockedRequest, b: BlockedRequest | undefined): boolean =>
  b !== undefined &&
  a.request === b.request &&
  a.instanceId === b.instanceId &&
  a.machineId === b.machineId &&
  a.hostname === b.hostname &&
  a.cwd === b.cwd &&
  a.stale === b.stale;

/** Who waits on the person, and what each session is doing. */
export const asksStore = {
  /** The ask whose answer the hub refused, to be brought in front by the conversation that holds it. */
  get refusedBack(): string | null {
    return refusedBack;
  },
  /** The conversation holding the refused ask has it in front. */
  broughtBack(): void {
    refusedBack = null;
  },
  /**
   * What a session needs from you — `idle` for one nothing has been heard
   * from. A hub row's is held per row ({@link RowActivity}).
   */
  activityOf: activityFor,
  /**
   * Whether the session's own main loop is in a turn, its delegates and
   * subagents aside: what a project's Caw is doing himself, where
   * `activityOf` counts a conversation as working while any attempt it parents runs.
   * The same sources as `activityOf`: an open session's frames, else the
   * daemon's pulse.
   */
  busyOf: (instanceId: string): boolean => {
    const target = sessionsState.sessions[instanceId];
    if (target && isSubscribed(instanceId)) {
      return target.busy;
    }
    return pulseOf(instanceId)?.busy ?? false;
  },
  currentToolOf: (
    instanceId: string
  ): { name: string; glance: string } | null => {
    const target = sessionsState.sessions[instanceId];
    if (target && isSubscribed(instanceId)) {
      return target.currentTool;
    }
    return pulseOf(instanceId)?.currentTool ?? null;
  },
  /** The last line a session said in the turn it is in, as written; undefined until it says one. */
  saidBy: (instanceId: string): string | undefined => pulseOf(instanceId)?.said,
  get blocked(): BlockedRequest[] {
    return blocked;
  },
  /**
   * What waits on the person is known: the hub's answer to this page's own
   * read of `/api/pending`, or before it the server's for the first paint.
   */
  get read(): boolean {
    return boardState.asksRead || servedNeeds() !== null;
  },
  /** The session whose conversation holds what `instanceId` asks the person; null for a conversation of its own. */
  parentOf,
  /** The asks session `instanceId` itself holds, as {@link asking} has them: the server's read until this page's own lands. */
  askedBy: (instanceId: string): PendingPermission[] =>
    asking.find((one) => one.instanceId === instanceId)?.pending ?? [],
  /**
   * The conversation `instanceId` is part of: the session at the top of
   * its chain of parents (`parentOf`), whose composer holds what it and
   * every delegate under it ask the person (`asksUnder`); itself when it
   * has none.
   */
  conversationOf(instanceId: string): string {
    return sessionChain(instanceId, parentOf).at(-1) ?? instanceId;
  },
  /**
   * The asks for the person that delegates of `instanceId` parked, at any
   * depth under it: its pane draws each as its own (core `shownNeedingYou`
   * marks it), so an ask asked two deep reaches the session the person
   * talks to as it is asked.
   */
  asksUnder(instanceId: string): BlockedRequest[] {
    return blocked.filter(
      (row) =>
        row.instanceId !== instanceId &&
        sessionChain(row.instanceId, parentOf).includes(instanceId)
    );
  },
  /**
   * The open asks a pin's thread carries (core `ThreadEntry.ask`), by their
   * ask's id: each agent reply's question still waiting on the person,
   * drawn under its reply (PinCard). One answered or withdrawn is none.
   */
  pinQuestions(
    asks: readonly (string | undefined)[]
  ): Record<string, BlockedRequest> {
    const wanted = new Set(asks.filter((ask) => ask !== undefined));
    return Object.fromEntries(
      blocked
        .filter((row) => wanted.has(row.request.requestId))
        .map((row) => [row.request.requestId, row])
    );
  },
  /** How many conversations need the person (core `shownNeedingYou`): one per chain top, however many of its delegates' asks and cards stand under it. */
  get waitingCount(): number {
    return waiting.size;
  },
};
