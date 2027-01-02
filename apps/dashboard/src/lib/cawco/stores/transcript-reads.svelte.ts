/**
 * A transcript's reads from the hub: its newest page (which subscribes it
 * on this socket), the older pages before it, the page the server served
 * with the route, and what a read that failed says and when it reads again.
 */

import { atMost } from "@cawco/core/at-most";
import { detach } from "@cawco/core/detach";
import { LET_GO } from "@cawco/core/let-go";
import { shortId } from "@cawco/core/short-id";
import { reachesBack } from "@cawco/core/transcript-order";
import type {
  TranscriptBlock,
  TranscriptPage,
  TranscriptPageBranch,
} from "@cawco/core/transcript-types";
import { HarnessKindSchema } from "#lib/cawco/stored-shapes.js";
import { TRANSCRIPT_OLDER_PAGE } from "#lib/config.js";
import { hub } from "#lib/platform/hub.js";
import {
  deadlineIn,
  failureClause,
  type HubFailure,
  hubAsk,
  hubFailure,
  machineAway,
  misread,
  pageOutOfDate,
  type Refused,
  refusalClause,
} from "#lib/platform/hub-read.js";
import { whenIdle } from "#lib/platform/idle-build.svelte.js";
import { pressTiming } from "#lib/platform/press-timing.js";
import { connectionCount, connectionState, hubRun } from "../hub/socket.svelte";
import { chatShown } from "../presence";
import { adoptPage, beginRead, followUnread } from "../stream";
import {
  boardState,
  instanceIndex,
  type Machine,
  machineName,
} from "./board.svelte";
import { ahead } from "./clock.svelte";
import {
  subscriptionIds,
  tabAlone,
  tabMachine,
  tabNamed,
} from "./follows.svelte";
import { streamHost, streamState } from "./ledger.svelte";
import {
  type ReadFault,
  type SessionState,
  session,
  sessionsState,
  trackWorking,
} from "./sessions.svelte";
import {
  adoptTranscriptPage,
  prependTranscriptPage,
} from "./transcripts.svelte";

/**
 * How long one transcript page request may go without an answer, its body
 * read with it (Eden reads both in one call). Past it the request is
 * aborted and made once more ({@link readPage}); a phone on a flaky link
 * otherwise leaves a request hanging, and the pane waiting on it, forever.
 */
const TRANSCRIPT_READ_LIMIT_MS = 30_000;

/** What a read past {@link TRANSCRIPT_READ_LIMIT_MS} says of itself. */
const READ_LIMIT_SENTENCE = `The hub didn't answer within ${TRANSCRIPT_READ_LIMIT_MS / 1000} seconds`;

/**
 * How long after a failed read, the hub answering, the transcript is read
 * again: the nth failure in a row waits the nth delay, and every one past
 * the last waits the last. A success starts it over. Our choice: a blip is
 * caught up within seconds, a hub that keeps failing is asked about once a
 * minute.
 */
const READ_AGAIN_MS = [2000, 4000, 8000, 16_000, 32_000, 60_000];

/**
 * The newest-page read in flight per view: a second ask joins it. `cancel`
 * ends it without an answer — the view's own reader is asking for a fresh one.
 */
export const pageReads = new Map<
  string,
  { read: Promise<TranscriptOutcome>; cancel: () => void }
>();

/**
 * `machineId` is online: every transcript the dashboard follows whose last
 * read, of its newest page or of an older one, found that machine offline is
 * read again now ({@link readWhatFailed}), unless a read is already out or
 * the backoff is already reading it again ({@link readAgainLater}).
 */
export function readBehind(machineId: string): void {
  for (const id of subscriptionIds()) {
    const held = sessionsState.sessions[id];
    const fault = held && faultOf(held);
    if (
      held &&
      !held.loading &&
      failedReads.get(id)?.timer === undefined &&
      fault?.reason === "offline" &&
      fault.machineId === machineId
    ) {
      readWhatFailed(held, "machineOnline");
    }
  }
}

/**
 * The fault a view's next read again answers: its newest page's first, as
 * that read lands the older page's answer with it ({@link readNewestPage}),
 * then the older page's ({@link SessionState.olderFault}).
 */
function faultOf(held: SessionState): ReadFault | null {
  return held.behind ?? held.readFault ?? held.olderFault;
}

/**
 * The read that failed, asked again by what can answer it now
 * ({@link readAgainOn}): the newest page while its read is the one that
 * failed, else the older page at the cursor the view still holds, its fault
 * kept on the strip before the list until the answer replaces it.
 */
function readWhatFailed(
  held: SessionState,
  cause: "backoff" | "deadline" | "machineOnline"
): void {
  if (held.behind ?? held.readFault) {
    detach(readTranscript(held.instanceId, cause), "readTranscript");
  } else if (held.olderFault) {
    detach(readOlder(held.instanceId, false), "readOlderPage");
  }
}

/**
 * How a stored transcript read ended. A read that fails with nothing on screen
 * has to be *said* — a stored session whose machine is asleep otherwise sits on
 * an empty pane forever, which reads as a broken link rather than an
 * unreachable machine.
 */
export type TranscriptOutcome =
  /**
   * `skipped` marks an `ok` that read nothing because a read was already in
   * hand — in flight, or landed — so a caller looking at an empty view knows
   * the emptiness is not this read's answer.
   */
  | { ok: true; skipped?: boolean }
  /**
   * `status` is the hub's HTTP answer where there was one: 404 is "no such
   * session", not a fault.
   */
  | ({ ok: false; status?: number } & ReadFault);

/** Puts a session back to "nothing has been said about the read" — Try again's first move. */
export function clearReadFault(instanceId: string): void {
  const held = sessionsState.sessions[instanceId];
  if (held) {
    held.readFault = null;
  }
}

/**
 * The server's read of this load found the view's machine away (its served
 * tail's 503): that is this load's read, kept as the view's fault, and the
 * view is read again on what can answer it ({@link readFailed}: the machine's
 * deadline, the board listing it online), never asked again meanwhile.
 */
export function keepServedAway(viewId: string, fault: ReadFault): void {
  if (fault.reason === "offline") {
    readFailed(session(viewId), fault);
  }
}

/**
 * The server's read of this load answered (its served tail's page): that is
 * this view's newest read, taken as {@link readNewestPage} takes one, and
 * nothing reads the page again. Its stream resumes from the page's `seq`
 * ({@link adoptPage}): on the socket open now when its board names the
 * page's hub run, else on the first board that does (subscriptions.svelte.ts `followHeld`),
 * the hub replaying what came after out of its ring or resetting. A page of
 * another run than the open socket's, or a view this tab already holds or
 * is reading, is no page to take: false, and the view is read as ever.
 */
export function keepServedPage(viewId: string, page: TranscriptPage): boolean {
  const target = session(viewId);
  const run = page.hubRun ?? null;
  const connected = connectionState.status === "connected";
  if (
    target.reads > 0 ||
    target.blocks.length > 0 ||
    pageReads.has(viewId) ||
    (connected && run !== hubRun())
  ) {
    return false;
  }
  target.readFault = null;
  target.behind = null;
  readLanded(viewId);
  adoptTranscriptPage(target, page);
  adoptPage(streamState, streamHost, viewId, {
    seq: page.seq ?? 0,
    run,
    connected,
  });
  trackWorking(target);
  pageOfAway(target, page);
  return true;
}

/**
 * The newest transcript page the server read for a view, or how the hub
 * refused it — what `/session/[id]`'s server load hands the pane it names.
 */
export type ServerTail =
  | { ok: true; page: TranscriptPage; viewId: string }
  | (HubFailure & {
      /** The machine a 503 named as not connected, else null. */
      machineId: string | null;
      ok: false;
      /**
       * How long more that machine is on its way back, ms, as the hub said
       * it (`machineAway`); else null. Relative: the pane makes it a
       * deadline on the browser's clock once, as it takes the tail.
       */
      reconnectingMs: number | null;
      viewId: string;
    });

/**
 * The hub's codes for a read its machine's harness CLI stands in the way of
 * (hub routes/instance-edits.ts): the machine refuses that CLI, or an
 * install of it runs there now. Either is read again once the machine runs
 * it, and the pane shows the machine's block, the install under way with it.
 */
const HARNESS_WAITS = new Set(["harness-refused", "harness-updating"]);

/**
 * Why a transcript read failed, said the way the pane says it: one sentence
 * of why ({@link hubFailure}), never the hub's body as it came. `away` is
 * the machine a 503 named: that is the hub saying the machine is not
 * connected, a state of the fleet, not a fault in the read, and a different
 * sentence. `reconnectingUntil`: the machine on its way back, until when.
 * The hub's `harness-refused` is the machine refusing the harness CLI the
 * conversation is read through: a state of the machine too, read again once
 * it runs one CawCo runs, never a read that failed.
 */
function readFaultOf(
  failure: HubFailure,
  away: string | null,
  reconnectingUntil: number | null = null
): ReadFault {
  if (away) {
    return awayFault(away, reconnectingUntil);
  }
  const message = refusalClause(failure);
  if (!HARNESS_WAITS.has(failure.code ?? "")) {
    return { reason: "failed", message };
  }
  const harness = HarnessKindSchema.safeParse(failure.harness).data;
  const where = {
    ...(failure.machine ? { machineId: failure.machine } : {}),
    ...(harness ? { harness } : {}),
  };
  return failure.code === "harness-updating"
    ? { reason: "refused", updating: true, message, ...where }
    : { reason: "refused", message, ...where };
}

type RefusedTail = Extract<ServerTail, { ok: false }>;

/** What each refused tail came to, made the first time it is read: its refusal, or its machine's deadline on this clock. */
const refusedTails = new WeakMap<
  RefusedTail,
  { refusal: ReadFault | null; until: number | null }
>();

/**
 * Why the server's read of this load was refused ({@link readFaultOf}). A
 * refusal is one object for as long as its tail stands, as the store's own
 * reads' are: the pane tells the read a block stood under from the next one
 * by it. A machine away is said by its name as the board has it now.
 */
export function servedFaultOf(tail: RefusedTail): ReadFault {
  let kept = refusedTails.get(tail);
  if (!kept) {
    kept = {
      refusal: tail.machineId ? null : readFaultOf(tail, null),
      until: deadlineIn(tail.reconnectingMs),
    };
    refusedTails.set(tail, kept);
  }
  return kept.refusal ?? readFaultOf(tail, tail.machineId, kept.until);
}

/** A read's machine away, as its fault says it ({@link readFaultOf}). */
function awayFault(
  machineId: string,
  reconnectingUntil: number | null
): ReadFault {
  return {
    reason: "offline",
    machineId,
    ...(reconnectingUntil === null ? {} : { reconnectingUntil }),
    message: `${machineName(machineId)} is offline, so its stored transcript can't be read right now`,
  };
}

/**
 * Whether a read's machine is on its way back now: its hub's deadline still
 * ahead on the clock ({@link ahead}). Past it, the machine is offline with
 * nothing having to say so.
 */
export function reconnectingNow(fault: ReadFault | null | undefined): boolean {
  return (
    fault?.reason === "offline" &&
    fault.reconnectingUntil !== undefined &&
    ahead(fault.reconnectingUntil)
  );
}

/**
 * Whether a view's read waits for the hub: it failed with the hub away, and
 * the hub is away still, or was reached again and the read is out. Never a
 * read that failed: the connection says what is wrong, in its own place
 * (pane-said.svelte.ts; HubBand.svelte on a page that never had the hub),
 * and the view stands as it stood.
 */
export function waitsForHub(
  fault: ReadFault | null | undefined,
  reading: boolean
): boolean {
  return (
    fault?.reason === "failed" &&
    fault.hubAway === true &&
    (reading || connectionState.status !== "connected")
  );
}

/** What a read fault says now: a machine on its way back, or the fault's own sentence. */
export function faultMessage(fault: ReadFault): string {
  return fault.reason === "offline" && reconnectingNow(fault)
    ? `${machineName(fault.machineId)} is reconnecting, so its stored transcript is read once it's back`
    : fault.message;
}

/**
 * Why a read that brought nothing failed, in one sentence: the read's own
 * limit says itself, and so does an answer this page can't read; anything
 * else the network threw is said by what it means, not by the browser's
 * words for it.
 */
function thrownFault(error: unknown): Extract<ReadFault, { reason: "failed" }> {
  if (pageOutOfDate(error)) {
    return {
      reason: "failed",
      version: "page-old",
      message: failureClause(error),
    };
  }
  if (misread(error)) {
    return {
      reason: "failed",
      version: "misread",
      message: failureClause(error),
    };
  }
  if (error instanceof Error && error.message === READ_LIMIT_SENTENCE) {
    return { reason: "failed", message: READ_LIMIT_SENTENCE };
  }
  return { reason: "failed", message: "The hub couldn't be reached" };
}

/**
 * A page of a conversation whose machine is away (core `TranscriptPage.away`)
 * holds only what waits for it there: the view says so and is read again as
 * one whose read found that machine away is ({@link readFailed}).
 */
function pageOfAway(
  target: SessionState,
  { away }: Pick<TranscriptPage, "away">
): void {
  if (away) {
    readFailed(
      target,
      awayFault(away.machineId, deadlineIn(away.reconnectingMs || null))
    );
  }
}

/** Why a page read ended with nothing, said the way the pane says it. */
function pageFault(refused: Refused): TranscriptOutcome {
  const failure = hubFailure(refused);
  const { away, reconnectingMs } = machineAway(refused.response);
  return {
    ok: false,
    status: refused.response.status,
    ...readFaultOf(failure, away, deadlineIn(reconnectingMs)),
  };
}

/** Why the newest page is read: each caller of {@link readTranscript} names itself. */
export type ReadCause =
  /** A reader opened the session: a pane, a peek, a hover, a delegate card. */
  | "open"
  /** The hub's ring could not replay the gap (`stream.reset`). */
  | "streamReset"
  /** The replay came back broken {@link MAX_RESYNC_ATTEMPTS} times. */
  | "backlogBroken"
  /** The reader asked again after a failed read. */
  | "retry"
  /** The socket came back: every transcript the dashboard follows is read again. */
  | "reconnect"
  /**
   * A transcript this tab holds is watched again, its stream let go
   * meanwhile, and its place does not resume on this socket (none held, one
   * of another hub run, a socket not proved).
   */
  | "follow"
  /** The machine the last read found offline is online again. */
  | "machineOnline"
  /** The machine whose harness CLI refused the last read runs it now. */
  | "harnessRuns"
  /**
   * The hub's reconnecting deadline for the last read's machine passed: its
   * data read afresh. The view already says offline, on the clock.
   */
  | "deadline"
  /** The last read failed while the hub answered: read again on {@link READ_AGAIN_MS}. */
  | "backoff"
  /**
   * The page was shown again after it was away, its socket reading open but
   * not yet proved (hub/socket.svelte.ts `proveOpen`): what the session
   * said meanwhile is read over HTTP at once, beside the proof.
   */
  | "return";

/**
 * A session's transcript, read once: the newest page the hub built, then its
 * stream from the `seq` that page was read at. An `open` read is skipped when
 * the view already follows the stream; every other cause reads it again. A
 * read already in flight answers for any ask that lands meanwhile, unless
 * `fresh`: its reader left the view and came back, so that read is ended
 * unanswered and a new one starts.
 */
export function readTranscript(
  viewId: string,
  cause: ReadCause = "open",
  fresh = false
): Promise<TranscriptOutcome> {
  // A tab the hub has not named yet is read once it has (workspace
  // `named`), if it names one.
  if (!tabNamed(viewId)) {
    return Promise.resolve({ ok: true, skipped: true });
  }
  const target = session(viewId);
  const inFlight = pageReads.get(viewId);
  if (inFlight && !fresh) {
    return inFlight.read;
  }
  inFlight?.cancel();
  // A stream this view already follows carries everything after the page it
  // was read at — or, for a session this tab just started, everything there
  // is.
  if (cause === "open" && streamState.cursors[viewId]?.subscribed) {
    return Promise.resolve({ ok: true, skipped: true });
  }
  // A conversation stored on a machine the board lists away is not asked:
  // the hub could only refuse it (503). The view says the machine is away,
  // as that refusal would have, and the board listing it online reads it
  // (`readBehind`).
  const away = storedAwayOn(viewId);
  if (away) {
    const fault = awayFault(away.machineId, away.reconnectingUntil ?? null);
    fallBehind(target);
    readFailed(target, fault);
    return Promise.resolve({ ok: false, ...fault });
  }
  const controller = new AbortController();
  pressTiming.mark(`read ${cause}`, viewId);
  const read: Promise<TranscriptOutcome> = readNewestPage(
    target,
    cause,
    controller.signal
  ).finally(() => {
    pressTiming.mark(`answered ${cause}`, viewId);
    // Only this read's own entry: a fresh one may have taken the slot.
    if (pageReads.get(viewId)?.read === read) {
      pageReads.delete(viewId);
    }
  });
  pageReads.set(viewId, { read, cancel: () => controller.abort(LET_GO) });
  return read;
}

/**
 * A conversation read before anything shows it, as the person comes to
 * what opens it (read-ahead.ts, the session card): its newest page, unless
 * this page holds its rows, a read of it is out, or its last read failed
 * and waits on what can answer it (`readFailed`). The read follows nothing:
 * its rows stand as the conversation's history for the pane that opens on
 * them, and its page's `seq` as their place (stream.ts `adoptPage`), which
 * the tab's own follow resumes the stream from (subscriptions `followHeld`).
 * Answers once the read out for it, if any, has ended.
 */
export function readAhead(viewId: string): Promise<unknown> {
  const held = sessionsState.sessions[viewId];
  const out = pageReads.get(viewId)?.read;
  if (out || held?.messages.length || held?.readFault || held?.behind) {
    return out ?? Promise.resolve();
  }
  const read = readTranscript(viewId);
  detach(read, "readTranscript");
  return read;
}

/**
 * The machine a view's conversation is stored on, when the hub holds no row
 * for it and the board lists that machine away: the hub reads such a
 * conversation off its machine alone. A row is read whatever its machine:
 * the hub may hold its transcript built. Null before the first board, whose
 * machines are not known yet.
 */
function storedAwayOn(viewId: string): Machine | null {
  const waits = storedReadWaits(viewId);
  return waits?.on === "machine" ? waits.machine : null;
}

/** What a read off a stored conversation's machine waits on ({@link storedReadWaits}). */
export type StoredWait = { on: "board" } | { machine: Machine; on: "machine" };

/**
 * What a read off a view's stored conversation waits on before it asks the
 * hub, when the hub holds no row for it and the view names its machine: the
 * hub reads it off that machine alone. `machine` while the board lists that
 * machine away, its row; `board` before the first board, whose machines are
 * not known yet; null when it can be asked. Read reactively: the board, the
 * machines and the rows are all `$state`.
 */
export function storedReadWaits(viewId: string): StoredWait | null {
  // Read first, so a reader that runs before the first board runs again
  // when the board's machines land.
  const { machines } = boardState;
  if (instanceIndex.byId.has(viewId)) {
    return null;
  }
  const machineId = tabMachine(viewId);
  if (!machineId) {
    return null;
  }
  if (hubRun() === null) {
    return { on: "board" };
  }
  const machine = machines.find((row) => row.machineId === machineId);
  return machine && machine.status !== "online"
    ? { on: "machine", machine }
    : null;
}

/** A transcript page as the route answers it. */
type TranscriptPageRead = Extract<PageAsked, { ok: true }>["value"];

/** The page asked for: before `cursor` (the newest when absent), reaching back through the place `through` (core transcript-place.ts) when given. */
interface PageAsk {
  cursor?: string;
  limit?: number;
  through?: string;
}

/** One request for a transcript page, as Eden reads it ({@link hubAsk}). */
const askPage = (viewId: string, page: PageAsk, signal: AbortSignal) =>
  hubAsk(
    hub.api.instances({ id: viewId }).transcript.get({
      query: {
        ...(page.cursor ? { before: page.cursor } : {}),
        ...(page.limit ? { limit: String(page.limit) } : {}),
        ...(page.through ? { through: page.through } : {}),
        kept: "1",
      },
      fetch: { signal },
    })
  );

/** How a transcript page request ended: the page, or the hub's refusal of it. */
type PageAsked = Awaited<ReturnType<typeof askPage>>;

/**
 * The transcript requests of tabs behind another, two at a time. One that
 * only a machine connected but not answering could answer holds its
 * connection until the hub gives up on it (30 s, its 504), and a browser on
 * HTTP/1.1 (plain HTTP, an agent's browser, a scratch hub) has six to the
 * hub for everything it asks: eight held a read of an artifact's name back
 * 29.9 s, two 0.3 s (scratch hub, 2026-12-25). HTTP/2, which the tailnet's
 * HTTPS offers, has no such six.
 */
// @limit measured: a browser opens six HTTP/1.1 connections to an origin; two leave four for what the person asks
const unseenReads = atMost(2);

/** {@link requestPage}, waiting its turn among {@link unseenReads} where its chat is a tab behind another. */
const requestInTurn = (
  viewId: string,
  page: PageAsk,
  cancel?: AbortSignal
): Promise<PageAsked> =>
  tabAlone(viewId) && !chatShown(viewId)
    ? unseenReads(() => {
        // Let go while it waited: its turn is the next one's.
        cancel?.throwIfAborted();
        return requestPage(viewId, page, cancel);
      })
    : requestPage(viewId, page, cancel);

/**
 * One request for a transcript page, aborted when it takes longer than
 * {@link TRANSCRIPT_READ_LIMIT_MS} to be answered and read, or when `cancel`
 * fires.
 */
async function requestPage(
  viewId: string,
  page: PageAsk,
  cancel?: AbortSignal
): Promise<PageAsked> {
  const request = new AbortController();
  const stop = () => request.abort(cancel?.reason);
  cancel?.addEventListener("abort", stop, { once: true });
  // WebKit rejects an aborted fetch with its own "Fetch is aborted", whatever
  // reason the abort carried, so the limit's sentence is thrown from here.
  const late = new Error(READ_LIMIT_SENTENCE);
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    request.abort(late);
  }, TRANSCRIPT_READ_LIMIT_MS);
  try {
    return await askPage(viewId, page, request.signal);
  } catch (error) {
    throw timedOut ? late : error;
  } finally {
    clearTimeout(timer);
    cancel?.removeEventListener("abort", stop);
  }
}

/**
 * A transcript page, requested and — when that request fails or times out —
 * requested once more at once. A hub that answers, with a page or a refusal,
 * is an answer and is not asked twice. The second failure is thrown.
 */
async function readPage(
  viewId: string,
  page: PageAsk,
  cancel?: AbortSignal
): Promise<PageAsked> {
  try {
    return await requestInTurn(viewId, page, cancel);
  } catch (error) {
    if (cancel?.aborted) {
      throw error;
    }
    return await requestInTurn(viewId, page, cancel);
  }
}

/**
 * The pages read back from the newest, as one read: its rows oldest first,
 * the cursor before them, the branches read, and why a page before them
 * could not be read.
 */
interface ReadBack {
  blocks: TranscriptBlock[];
  branches: TranscriptPageBranch[];
  cursor: string | null;
  older: OlderMiss | null;
}

/**
 * The view may miss rows from here on, until a page is read back to the ones
 * it holds now ({@link readBackToMeet}): its read starts, or can't be asked.
 * Behind already, it stays behind from where it was: what the stream said
 * since (`followUnread`) came after what is missing. Rows held with no page
 * ever read are all such.
 */
function fallBehind(target: SessionState): void {
  target.beforeGap ??= new Set(
    target.reads === 0 ? [] : target.blocks.map((message) => message.id)
  );
}

/**
 * The newest page, and the pages before it until they go back to what the
 * view held before it fell behind (core `reachesBack`), less what the hub has
 * taken out since; held nothing then, back to its first row. Read back no
 * further than the conversation's start, or a page that cannot be read (then
 * the strip before the first row says why, {@link SessionState.olderFault},
 * and the view is behind still). The hub's row ids are the same on every
 * read, so rows meet by id; what the read holds is merged into the rows held
 * ({@link mergeRows}).
 */
async function readBackToMeet(
  target: SessionState,
  page: TranscriptPage,
  cancel: AbortSignal
): Promise<ReadBack> {
  // Every row in `blocks` is one the hub placed (`take`): this tab's own
  // sends wait in `local` until it does.
  const gone = new Set(page.removed);
  const before = new Set(
    [...(target.beforeGap ?? [])].filter((id) => !gone.has(id))
  );
  const first = target.blocks.find((message) => !gone.has(message.id))?.id;
  const meets = (blocks: TranscriptBlock[]): boolean =>
    before.size > 0
      ? reachesBack(blocks, before)
      : first === undefined || blocks.some((block) => block.id === first);
  let read = page.blocks;
  let { branches, cursor } = page;
  let met = meets(read);
  while (!met && cursor !== null) {
    const previous = await olderPage(target.instanceId, cursor, cancel);
    if (!("blocks" in previous)) {
      return { blocks: read, branches, cursor, older: previous };
    }
    met = meets(previous.blocks);
    const have = new Set(read.map((block) => block.id));
    read = [...previous.blocks.filter((block) => !have.has(block.id)), ...read];
    const listed = new Set(branches.map((branch) => branch.toolUseId));
    branches = [
      ...previous.branches.filter((branch) => !listed.has(branch.toolUseId)),
      ...branches,
    ];
    ({ cursor } = previous);
  }
  return { blocks: read, branches, cursor, older: null };
}

/**
 * Why a read failed, where the view says it: over rows held, they stay where
 * the reader has them and the view is behind ({@link SessionState.behind}):
 * the composer's connection row says so, with its way back (pane-said.svelte.ts
 * `notCaughtUp`), never a toast (DESIGN.md, The Work Outlives Its Surface Rule); with nothing
 * held, the pane says why in their place. A read the hub failed is read again on {@link READ_AGAIN_MS}; one
 * that found the machine offline waits for it ({@link readBehind}), unless
 * the hub already lists that machine online: then the machine list has
 * nothing more to say, and its every change would read again at once, so it
 * is read again on the backoff too. One that found it reconnecting waits for
 * it as well; the view says offline once the hub's deadline for it passes,
 * on the clock ({@link reconnectingNow}), and the data is read again then
 * ({@link readAtDeadline}). One the hub answered with nothing by its id
 * (`again` false, a 404) is not read again by itself, and neither is one
 * its machine's harness CLI refuses: the view reads it again once the
 * machine runs one CawCo runs (SessionPane).
 */
function readFailed(
  target: SessionState,
  failed: ReadFault,
  again = true
): void {
  const fault: ReadFault =
    failed.reason === "failed" && connectionState.status !== "connected"
      ? { ...failed, hubAway: true }
      : failed;
  if (target.blocks.length > 0) {
    target.behind = fault;
  } else {
    target.readFault = fault;
  }
  if (!again) {
    return;
  }
  // A session there is, its stream followed whatever became of its read: a
  // send's record the hub made meanwhile is said on its row (stream.ts
  // `followUnread`).
  followUnread(
    streamState,
    streamHost,
    target.instanceId,
    connectionState.status === "connected"
  );
  readAgainOn(target.instanceId, fault);
}

/**
 * The page before the rows held could not be read: the strip before the
 * list says why ({@link SessionState.olderFault}), and the page is read
 * again by the newest page's rules ({@link readFailed}, {@link readAgainOn}):
 * a hub failure on the backoff, a machine away once it is back or at its
 * reconnecting deadline. A 404 (`again` false) and a harness CLI's refusal
 * wait for the person's Try again, or the next newest read.
 */
function olderFailed(target: SessionState, miss: OlderMiss): void {
  target.olderFault = miss.fault;
  if (miss.again) {
    readAgainOn(target.instanceId, miss.fault);
  }
}

/**
 * Schedules a failed read of `viewId` again by what can answer it
 * ({@link readFailed}): the read that failed is the one asked
 * ({@link readWhatFailed}).
 */
function readAgainOn(viewId: string, fault: ReadFault): void {
  const listedOnline =
    fault.reason === "offline" &&
    boardState.machines.some(
      (machine) =>
        machine.machineId === fault.machineId && machine.status === "online"
    );
  if (fault.reason === "failed" && fault.version === "page-old") {
    // Asked again, it says the same: the page's update reads it.
    return;
  }
  if (fault.reason === "failed" || listedOnline) {
    readAgainLater(viewId);
  } else if (
    fault.reason === "offline" &&
    fault.reconnectingUntil !== undefined
  ) {
    readAtDeadline(viewId, fault.reconnectingUntil);
  }
}

/** The read each view waits for while its machine reconnects: at the hub's deadline for it. */
const deadlineReads = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Reads the view's data again at `deadline`, when the hub stops reading its
 * machine as reconnecting, unless a read has landed meanwhile (the machine
 * back, {@link readBehind}) or a newer one answered by then. Only the data:
 * the view turns from reconnecting to offline on the clock, read or not.
 */
function readAtDeadline(viewId: string, deadline: number): void {
  clearTimeout(deadlineReads.get(viewId));
  deadlineReads.set(
    viewId,
    setTimeout(
      () => {
        deadlineReads.delete(viewId);
        const held = sessionsState.sessions[viewId];
        const fault = held && faultOf(held);
        if (
          held &&
          !held.loading &&
          fault?.reason === "offline" &&
          fault.reconnectingUntil === deadline &&
          subscriptionIds().includes(viewId)
        ) {
          readWhatFailed(held, "deadline");
        }
      },
      Math.max(0, deadline - Date.now())
    )
  );
}

/** The failed reads in a row, by view, and the read again each waits for. */
const failedReads = new Map<
  string,
  { count: number; timer: ReturnType<typeof setTimeout> | undefined }
>();

/** Schedules the read again after the latest failure, on {@link READ_AGAIN_MS}. */
function readAgainLater(viewId: string): void {
  const failed = failedReads.get(viewId) ?? { count: 0, timer: undefined };
  clearTimeout(failed.timer);
  const wait = READ_AGAIN_MS[Math.min(failed.count, READ_AGAIN_MS.length - 1)];
  failed.count += 1;
  failed.timer = setTimeout(() => {
    failed.timer = undefined;
    const held = sessionsState.sessions[viewId];
    if (
      held &&
      !held.loading &&
      faultOf(held) &&
      subscriptionIds().includes(viewId)
    ) {
      readWhatFailed(held, "backoff");
    }
  }, wait);
  failedReads.set(viewId, failed);
}

/** A read landed: the next failure waits the first delay again. */
function readLanded(viewId: string): void {
  clearTimeout(failedReads.get(viewId)?.timer);
  failedReads.delete(viewId);
  clearTimeout(deadlineReads.get(viewId));
  deadlineReads.delete(viewId);
}

/**
 * The newest page into the view, and its stream resumed from the page's
 * `seq` on the socket whose board names the page's hub run; a page that
 * lands before any board keeps its place for the first one
 * (subscriptions.svelte.ts `followHeld`); one of another run than the open
 * socket's keeps its place for the next socket the same way.
 *
 * A READ AGAIN KEEPS EVERY ROW THE READER HAS. Over rows already held (a
 * resync, a retry, the socket or the machine back, the hub restarted), the
 * newest page, read back until it meets them ({@link readBackToMeet}), is
 * merged into them by id ({@link mergeRows}): what was missed comes in at its
 * place, and the list keeps the reader's by the row they see. Nothing held, the
 * page is the transcript, and the view asks for older pages itself as its
 * reader nears the first rows ({@link readOlderPage}).
 *
 * A read that fails leaves the stream waiting for the next one (its cursor
 * stays `reading`), and that read is made on the next event that can answer
 * it: the machine online again ({@link readBehind}), the socket back
 * (hub/socket.svelte.ts `hubReached`), the backoff after a read the hub failed
 * ({@link readAgainLater}), or the reader's retry. None of these is a
 * catch-up: the pane's "Catching up…" follows the pane, never a read.
 *
 * `cancel` fires when a fresh read took this one's place: whatever this one
 * would have said is dropped, and it answers `skipped`.
 */
async function readNewestPage(
  target: SessionState,
  cause: ReadCause,
  cancel: AbortSignal
): Promise<TranscriptOutcome> {
  const viewId = target.instanceId;
  fallBehind(target);
  beginRead(streamState, viewId);
  target.loading = true;
  /** The socket the read was asked over: one reached after it is newer than its page may be. */
  const asked0 = connectionCount();
  try {
    const asked = await readPage(viewId, {}, cancel);
    const answer:
      | { page: TranscriptPageRead; fault?: undefined }
      | { fault: TranscriptOutcome; page?: undefined } = asked.ok
      ? { page: asked.value }
      : { fault: pageFault(asked.refused) };
    if (cancel.aborted) {
      return { ok: true, skipped: true };
    }
    if (answer.fault) {
      if (!answer.fault.ok) {
        const { ok: _ok, status, ...fault } = answer.fault;
        // A 404 is the hub's answer that nothing goes by this id: asked
        // again, it says the same.
        readFailed(target, fault, status !== 404);
      }
      return answer.fault;
    }
    const heldBefore = target.blocks.length;
    const back = await readBackToMeet(target, answer.page, cancel);
    if (cancel.aborted) {
      return { ok: true, skipped: true };
    }
    // A page of another hub run than the open socket's. Asked over a
    // socket that has since reached the hub again, the page is the older:
    // it is read again of the hub that answers now, once for each such
    // reach. Asked over the socket open now, the hub that answered
    // restarted after that socket's board, and the socket, still on the run
    // before, is about to drop: the page's rows are taken, and its place is
    // held for the socket that names its run (`adoptPage`, not connected),
    // which resumes the stream from it (`resumeHeld`), or reads the
    // transcript again if it names yet another run. Read again at once
    // instead, the page answered the same run each time: about 80 reads a
    // second until the socket came back (phone bench, 2026-12-04).
    const run = answer.page.hubRun ?? null;
    const connected = connectionState.status === "connected";
    const onSocket = connected && run === hubRun();
    if (connected && !onSocket && connectionCount() !== asked0) {
      return await readNewestPage(target, "reconnect", cancel);
    }
    target.readFault = null;
    target.behind = null;
    readLanded(viewId);
    adoptTranscriptPage(
      target,
      {
        ...answer.page,
        blocks: back.blocks,
        branches: back.branches,
        cursor: back.cursor,
      },
      !(back.older || answer.page.away)
    );
    if (back.older) {
      olderFailed(target, back.older);
    } else {
      target.olderFault = null;
    }
    adoptPage(streamState, streamHost, viewId, {
      seq: answer.page.seq ?? 0,
      run,
      connected: onSocket,
    });
    trackWorking(target);
    pageOfAway(target, answer.page);
    console.info(
      `[cawco] read ${shortId(viewId)} because ${cause}: ${answer.page.blocks.length} newest, ${back.blocks.length} read, ${heldBefore} held, ${target.blocks.length} rows`
    );
  } catch (error) {
    if (cancel.aborted) {
      return { ok: true, skipped: true };
    }
    const fault = thrownFault(error);
    readFailed(target, fault);
    return { ok: false, reason: "failed", message: fault.message };
  } finally {
    // A read that was replaced leaves `loading` to the one that replaced it.
    if (!cancel.aborted) {
      target.loading = false;
    }
  }
  return { ok: true };
}

/**
 * An older page that could not be read: why, and whether asking again may
 * answer otherwise. A 404 is the hub's answer that nothing goes by this id:
 * asked again, it says the same.
 */
interface OlderMiss {
  again: boolean;
  fault: ReadFault;
}

/** The page that ends at `cursor`, back through the place `through` when given, or why it could not be read. */
async function olderPage(
  viewId: string,
  cursor: string,
  cancel?: AbortSignal,
  through?: string
): Promise<TranscriptPage | OlderMiss> {
  try {
    const asked = await readPage(
      viewId,
      {
        cursor,
        // @limit measured: a page; the pane asks for the next older page as the person scrolls up, so its size sets one read's weight and no limit on what can be read
        limit: TRANSCRIPT_OLDER_PAGE,
        ...(through ? { through } : {}),
      },
      cancel
    );
    if (asked.ok) {
      return asked.value;
    }
    const { away, reconnectingMs } = machineAway(asked.refused.response);
    return {
      again: asked.refused.response.status !== 404,
      fault: readFaultOf(
        hubFailure(asked.refused),
        away,
        deadlineIn(reconnectingMs)
      ),
    };
  } catch (error) {
    return {
      again: true,
      fault: thrownFault(error),
    };
  }
}

/**
 * The one page older than what a view holds, put in front of it. Asked for by
 * whoever is reading toward the first rows held, as far ahead of the reader
 * as they choose (transcript/older-pages.svelte.ts `askOlder`). One page is
 * out at a time, and nothing is asked once the conversation's start is in
 * hand or while the newest page is itself being read. An answer that comes
 * back to a transcript read again since, or to a cursor that has moved, is
 * dropped. A page that could not be read leaves the cursor where it was and
 * says why ({@link SessionState.olderFault}), and is read again by the
 * newest page's rules ({@link olderFailed}): asking again asks for the same
 * page. The page before it is read as it lands ({@link olderAhead}), so the
 * next ask is answered from memory.
 */
export function readOlderPage(viewId: string): Promise<void> {
  return readOlder(viewId, true);
}

/**
 * How a read back to a place ended: `held`, its rows are in the view's;
 * `lacks`, the hub read the conversation to its start and it is not there;
 * `failed`, the hub or the machine did not answer ({@link
 * SessionState.olderFault} says which); `overtaken`, the transcript was read
 * again under it, so it is asked again.
 */
export type ReadTo = "failed" | "held" | "lacks" | "overtaken";

/**
 * The rows back through `place` (core transcript-place.ts), put in front of
 * what a view holds in one read, however far back it is: the hub cuts the
 * page there, and says whether the conversation holds it. A walk of pages
 * each folded in its turn took a second for every few thousand rows, and
 * could only infer that a record was not there. A page already out is waited
 * for first.
 */
export async function readBackTo(
  viewId: string,
  place: string
): Promise<ReadTo> {
  await olderReads.get(viewId);
  const target = sessionsState.sessions[viewId];
  const cursor = target?.cursor;
  if (!(target && cursor) || target.loading || olderReads.has(viewId)) {
    return "overtaken";
  }
  let ended: ReadTo = "overtaken";
  const read = readOlderInto(target, cursor, true, place).then((to) => {
    ended = to;
  });
  olderReads.set(viewId, read);
  await read;
  return ended;
}

/**
 * {@link readOlderPage}, `clear` saying whether the fault before it goes as
 * the read starts: the person's ask (Try again) shows the read under way at
 * once; a read again by the rules ({@link readWhatFailed}) keeps the fault
 * on the strip until its answer replaces it, so a hub that keeps failing
 * does not swap the strip for the room and back on every try. The page that
 * failed under a view still behind is one between the rows held, not before
 * them: the newest is read back to it again.
 */
function readOlder(viewId: string, clear: boolean): Promise<void> {
  // The page already out answers for any ask that lands meanwhile.
  const inFlight = olderReads.get(viewId);
  if (inFlight) {
    return inFlight;
  }
  const target = sessionsState.sessions[viewId];
  if (target?.olderFault && target.beforeGap) {
    return readTranscript(viewId, clear ? "retry" : "backoff").then(
      () => undefined
    );
  }
  const cursor = target?.cursor;
  if (!(target && cursor) || target.loading) {
    return Promise.resolve();
  }
  const read = readOlderInto(target, cursor, clear).then(() => undefined);
  olderReads.set(viewId, read);
  return read;
}

/** The older-page reads in flight, by view: one page is out at a time. */
const olderReads = new Map<string, Promise<void>>();

/**
 * THE NEXT OLDER PAGE IS ALREADY HERE WHEN IT IS ASKED FOR.
 *
 * A page is up to {@link TRANSCRIPT_OLDER_PAGE} blocks, a megabyte or more of
 * tool output in a working session (14 pages of one, 0.6-1.8MB each), and a
 * phone reads it over its own network: read only once asked, it came a read's
 * time after the reader's scroll had used up the rows before it. So as each
 * older page lands, the page before it is read at the next idle moment and
 * held here, under the transcript it was read for: the next ask puts it in
 * front from memory.
 * Held by the session's own state, so a transcript dropped drops it too; an
 * answer that could not be read is not kept for the ask, which reads again.
 */
const olderAhead = new WeakMap<
  SessionState,
  {
    answer: Promise<TranscriptPage | OlderMiss>;
    cursor: string;
    reads: number;
  }
>();

async function readOlderInto(
  target: SessionState,
  cursor: string,
  clear: boolean,
  through?: string
): Promise<ReadTo> {
  const viewId = target.instanceId;
  const { reads } = target;
  target.hydrating = true;
  if (clear) {
    target.olderFault = null;
  }
  const kept = olderAhead.get(target);
  olderAhead.delete(target);
  const held =
    through === undefined && kept?.cursor === cursor && kept.reads === reads
      ? await kept.answer
      : null;
  const answer =
    held && "blocks" in held
      ? held
      : await olderPage(viewId, cursor, undefined, through);
  // The read is over before anything it brought is written. Whoever its page
  // wakes asks for the next one in that same pass — a transcript reading back
  // to its reader's place, an open well reading to its start — and handed
  // this read again, they waited on a page already in: cleared behind the
  // writes, a reload far up a long transcript read one page and stopped,
  // with the tab blank behind its skeleton.
  olderReads.delete(viewId);
  target.hydrating = false;
  if (target.reads !== reads || target.cursor !== cursor) {
    return "overtaken";
  }
  if (!("blocks" in answer)) {
    olderFailed(target, answer);
    return "failed";
  }
  target.olderFault = null;
  // The newest page's own fault keeps its read again waiting; else the
  // backoff starts over, as a newest page landing starts it.
  if (!(target.behind ?? target.readFault)) {
    readLanded(viewId);
  }
  prependTranscriptPage(target, answer);
  // The page before it, read once the page is idle: a page landing as the
  // page loads (the room before a short first screen, read at once) had the
  // next one read and parsed among the load's own work, for a reader who
  // may never scroll to it.
  const next = target.cursor;
  if (next !== null) {
    whenIdle(() => {
      if (
        target.cursor === next &&
        target.reads === reads &&
        !olderAhead.has(target) &&
        !olderReads.has(viewId)
      ) {
        olderAhead.set(target, {
          answer: olderPage(viewId, next),
          cursor: next,
          reads,
        });
      }
    });
  }
  return answer.reach ?? "overtaken";
}
