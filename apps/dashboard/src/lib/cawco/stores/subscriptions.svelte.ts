/**
 * What this page follows (follows.svelte.ts), applied on the socket: a
 * session no longer followed has its stream let go, its place kept, and one
 * followed resumes from the place it holds, or is read again, its page
 * subscribing it. The sessions whose plan alone something reads go to the
 * hub as one set (`plan.follow`).
 */

import { detach } from "@cawco/core/detach";
import { untrack } from "svelte";
import {
  connectionCount,
  connectionState,
  hubRun,
  socketProven,
} from "../hub/socket.svelte";
import { following, followUnread, letGoUnwatched, resumeHeld } from "../stream";
import {
  peek,
  planReaders,
  subscriptionIds,
  watchedDelegates,
  watchedIds,
} from "./follows.svelte";
import { streamHost, streamState } from "./ledger.svelte";
import { plansState } from "./plans.svelte";
import { hydrate, session, sessionsState } from "./sessions.svelte";
import { pageReads, readTranscript } from "./transcript-reads.svelte";
import { loadWorkItems } from "./work-items.svelte";

/** Opens a session's view state — the route's half of arriving at `/session/[id]`. */
export function openSession(instanceId: string): void {
  hydrate(session(instanceId));
  detach(loadWorkItems(instanceId), "loadWorkItems");
  // Opening a view is the moment its frames become this browser's to render.
  // (The subscription effect in the route layout already names its tab; this makes
  // the direct route the only trigger the store needs to know about.)
  syncSubscriptions();
}

/** The last watched set synced, so an unchanged set of tabs stays quiet. */
let lastSubscriptionKey = "";

/**
 * The watched set, applied: every session the dashboard no longer watches
 * has its stream let go, its place kept, and every watched one whose
 * transcript this tab holds and does not follow on this socket resumes from
 * its place, or is read, the read's page subscribing it ({@link followHeld}).
 * A session a tab, the peek or a delegate card holds nothing of yet is read
 * by what shows it ({@link readTranscript}). A no-op when the set is
 * unchanged since the last sync.
 */
export function syncSubscriptions(): void {
  const ids = subscriptionIds().sort();
  const key = ids.join("\u0000");
  if (key === lastSubscriptionKey) {
    return;
  }
  lastSubscriptionKey = key;
  untrack(() => {
    dropPlans(letGoUnwatched(streamState, streamHost, watchedIds()));
    followHeld(ids, "follow");
  });
}

/**
 * A watched transcript this tab holds (its rows, or a read of it that went
 * out, landed or failed) and does not follow on the socket open now, followed
 * from where its rows stand. Held rows stand for everything the session said
 * up to the moment its stream was let go (its tab closed or re-addressed, its
 * read landing while it was not watched, as a conversation read ahead of its
 * press does, the socket gone), and a reader shown them with nothing
 * following them sees that moment for good.
 *
 * A stream whose place counts in this socket's hub run resumes from it
 * ({@link resumeHeld}): the `seq` of the page its rows came from, or the last
 * event applied to them before the stream was let go or the socket dropped.
 * The hub replays what came after out of its ring, or resets when it cannot
 * (the ring moved past it, the hub cut the stream since), and the reset reads
 * the page again. The rows are read again instead, their page subscribing
 * them from its own `seq` ({@link adoptPage}), where the place counts in
 * another run (the hub restarted), where no place is held, and while the
 * socket is not proved (a page back from a suspension, `socketProven`),
 * whose resume may go nowhere. A read that landed holds the transcript though
 * it held no rows: a session just started is empty, and a page's first visit
 * names its tabs again (workspace `restore`), unwatching the pane's tab while
 * its read is out; landing then, its place is kept, and followed again it
 * resumes from it.
 *
 * `reconnect`: the socket is new, and a read in flight was asked of the
 * connection before: it is ended and read again. A page's first connection
 * had none before it: a read in flight is joined, and one whose read failed
 * is left to the read again that failure scheduled.
 */
function followHeld(ids: string[], cause: "follow" | "reconnect"): void {
  if (connectionState.status !== "connected") {
    return;
  }
  const fresh = cause === "reconnect" && connectionCount() > 1;
  const first = connectionCount() === 1;
  const run = socketProven() ? hubRun() : null;
  for (const id of ids) {
    if (resumedAt(id, run)) {
      continue;
    }
    const held = sessionsState.sessions[id];
    // A read that failed before the first board already waits on what can
    // answer it (`readFailed`: the backoff, the machine's deadline, or the
    // board listing its machine online), and a 404 is the hub's answer. Its
    // stream is followed now, as `readFailed` follows one on an open socket
    // (stream.ts `followUnread`): a send the hub refuses meanwhile reaches
    // its row. A 404's cursor still reads, and is left.
    // One that failed for the hub being away waits on nothing now it is here.
    const fault = held?.readFault ?? held?.behind;
    const hubWasAway = fault?.reason === "failed" && fault.hubAway === true;
    if (first && !pageReads.has(id) && fault && !hubWasAway) {
      if (streamState.cursors[id] && !following(streamState, id)) {
        followUnread(streamState, streamHost, id, true);
      }
      continue;
    }
    const holds = Boolean(
      streamState.cursors[id] ||
      held?.blocks.length ||
      held?.reads ||
      held?.loading ||
      held?.readFault ||
      held?.behind
    );
    if (holds && (cause === "reconnect" || !following(streamState, id))) {
      detach(readTranscript(id, cause, fresh), "readTranscript");
    }
  }
}

/**
 * Whether session `id`'s stream resumed from the place its rows stand at, on
 * a socket of hub run `run` ({@link resumeHeld}). The place stands for rows
 * a page brought: with them gone (a session discarded), it stands for
 * nothing.
 */
const resumedAt = (id: string, run: string | null): boolean =>
  run !== null &&
  Boolean(sessionsState.sessions[id]?.reads) &&
  resumeHeld(streamState, streamHost, id, run);

/**
 * The page shown again after it was away, its socket reading open: every
 * watched transcript this tab holds is read now, over HTTP, beside the
 * socket's proof (hub/socket.svelte.ts `wake`). A phone can hand a resumed
 * page a socket it let go that still reads open, and the proof that finds
 * it dead waits `WAKE_PROOF_MS` (lib/config.ts) for an answer that never comes:
 * meanwhile the conversation stood as it was before the page went away,
 * read as live (2026-12-15). The read is history (stores/transcripts
 * `place`), so what it brings lands still; on a socket that was alive it
 * brings nothing the stream had not.
 */
export function readFollowedNow(): void {
  for (const id of subscriptionIds()) {
    const held = sessionsState.sessions[id];
    if (streamState.cursors[id] || held?.blocks.length) {
      detach(readTranscript(id, "return", true), "readTranscript");
    }
  }
}

/** The board peeking a session subscribes it for frames; `null` closes the peek. */
export function setPeeked(id: string | null): void {
  if (peek.id === id) {
    return;
  }
  peek.id = id;
  syncSubscriptions();
}

/** One more reader of this delegate: its frames stream while any reader remains. */
export function watchDelegate(instanceId: string): void {
  watchedDelegates.set(instanceId, (watchedDelegates.get(instanceId) ?? 0) + 1);
  syncSubscriptions();
}

/** A reader let go; the last one stops the instance's frames. */
export function unwatchDelegate(instanceId: string): void {
  const count = watchedDelegates.get(instanceId);
  if (count === undefined) {
    return;
  }
  if (count > 1) {
    watchedDelegates.set(instanceId, count - 1);
    return;
  }
  watchedDelegates.delete(instanceId);
  syncSubscriptions();
}

/**
 * A new connection: every session no longer watched is let go, its place
 * kept, and every transcript the dashboard follows resumes its stream from
 * the place it holds when that place counts in the board's hub run
 * ({@link followHeld}), and is read again otherwise, merged into the rows
 * held ({@link mergeRows}), with this tab's own sends kept in `local` until
 * the hub places them, the read's page subscribing it on this socket
 * ({@link adoptPage}). Never resumed across hub runs: the hub numbers a
 * session's stream in memory, from 1 again after a restart, so a place from
 * another run sits inside another process's numbering, and a resume from it
 * would replay that process's events onto rows they do not follow. An open
 * tab never read yet waits for its pane's own read.
 */
export function rereadFollowed(): void {
  const ids = subscriptionIds().sort();
  lastSubscriptionKey = ids.join("\u0000");
  dropPlans(letGoUnwatched(streamState, streamHost, watchedIds()));
  followHeld(ids, "reconnect");
}

/** Whether this page follows a session's plan: with its stream, or alone. */
export const followsPlan = (instanceId: string): boolean =>
  planReaders.has(instanceId) ||
  streamState.cursors[instanceId]?.subscribed === true;

/** The plans of sessions just let go, dropped where nothing follows them any more. */
function dropPlans(letGo: string[]): void {
  for (const id of letGo) {
    if (!followsPlan(id)) {
      delete plansState.plans[id];
    }
  }
}

/** The set the hub was last told, or would have been had the socket been open: a new socket is told it whole. */
let planSet = new Set<string>();
let planSyncAsked = false;

/** Tells the hub the whole set of sessions whose plan alone this page follows. */
function sendPlanSet(): void {
  streamHost.sendToHub({ type: "plan.follow", instanceIds: [...planSet] });
}

/** The readers' set, applied where it changed: a plan nothing reads is dropped, and the hub told. */
function syncPlans(): void {
  planSyncAsked = false;
  const before = planSet;
  planSet = new Set(planReaders.keys());
  if (before.symmetricDifference(planSet).size === 0) {
    return;
  }
  dropPlans([...before.difference(planSet)]);
  sendPlanSet();
}

/**
 * Applied once this task's takes and releases are all in: a list drawn, or an
 * effect run again over nearly the same sessions, is one message, and a
 * session let go and taken again in it keeps its plan.
 */
function askPlanSync(): void {
  if (!planSyncAsked) {
    planSyncAsked = true;
    queueMicrotask(syncPlans);
  }
}

/**
 * One more reader of these sessions' plans, none of their streams needed: each
 * plan arrives in `plansStore.planOf` and is kept live while any reader
 * remains, across reconnects. A session the hub keeps no more (ended for good,
 * its machine removed) is answered with none. Returns the release, so an effect
 * is `$effect(() => followPlans(ids))`.
 */
export function followPlans(instanceIds: readonly string[]): () => void {
  const ids = new Set(instanceIds);
  for (const id of ids) {
    planReaders.set(id, (planReaders.get(id) ?? 0) + 1);
  }
  askPlanSync();
  return () => {
    for (const id of ids) {
      const left = (planReaders.get(id) ?? 0) - 1;
      if (left > 0) {
        planReaders.set(id, left);
      } else {
        planReaders.delete(id);
      }
    }
    ids.clear();
    askPlanSync();
  };
}

/** A new connection: its hub follows no plan for it yet, and is told the set whole. */
export function refollowPlans(): void {
  if (planSet.size > 0) {
    sendPlanSet();
  }
}
