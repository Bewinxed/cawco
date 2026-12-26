import {
  askCardOf,
  type CardQuestion,
  optionNext,
  recommendedOf,
  type Shown,
} from "@cawco/core/ask-card";
import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import { controllerOf } from "@cawco/core/controller";
import { detach } from "@cawco/core/detach";
import type { ArrivingAsk, ParkedAsk } from "@cawco/core/frames";
import { DELEGATE_WAIT_ORIGIN } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import type { DelegateWaitAbout } from "@cawco/core/injected";
import {
  delegateAskText,
  delegateWaitNotice,
  reportFrom,
  reportMarker,
} from "@cawco/core/injected";
import { type InstanceRow, OVER_STATUSES } from "@cawco/core/protocol";
import { REACH_ASK_TOOL } from "@cawco/core/reach-rights";
import { sessionLink } from "@cawco/core/references";
import { artifactToolWords } from "@cawco/core/words/artifact-tools";
import {
  askStanceLine,
  askWorkEndedWhy,
  askWorkEndedWords,
  recommendedWords,
} from "@cawco/core/words/ask-lines";
import { configurePage } from "@cawco/core/words/configure";
import { controlWords } from "@cawco/core/words/control";
import { delegateWaitWords } from "@cawco/core/words/delegates";
import { ElysiaStatus } from "elysia";
import { claudeCredentialRefused, signOutRefused } from "./accounts";
import { workOf } from "./answerers";
import { AskCard } from "./ask-presentation";
import { eventContext, isProjectConversation } from "./caw";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import type { MovedAsk } from "./db/control";
import { type SentMessageRow, saidWords } from "./db/sends";
import type { StoredSendRefusal } from "./db/stored-types";
import { HELD_REPORT, type HeldTriggerRow } from "./db/triggers";
import { waitNoticeUuid } from "./delegate-waits";
import type { ReportingSession, ReportTold } from "./hub-shapes";
import { CONTROL_ORIGIN } from "./hub-words";
import { boardTitle, sessionLabel } from "./labels";
import { holdsTurn, outlivesSession } from "./pending";
import type { createSends } from "./sends";
import { sessionWord } from "./session-word";
import { turnAskersOf } from "./turn-askers";

/** `text` with `line` after its marker (core `markerTag`, its first line), when there is a line. */
const withContext = (text: string, line: string | undefined): string => {
  if (!line) {
    return text;
  }
  const at = text.indexOf("]\n") + 2;
  return `${text.slice(0, at)}${line}\n\n${text.slice(at)}`;
};

/** What a question or an option shows, as a parent reads it in words: the file or design by name, a diagram or code verbatim. */
const shownWords = (shown: Shown): string => {
  if ("image" in shown) {
    return `picture ${shown.image}${shown.alt ? ` (${shown.alt})` : ""}`;
  }
  if ("video" in shown) {
    return `clip ${shown.video}${shown.alt ? ` (${shown.alt})` : ""}`;
  }
  if ("artifact" in shown) {
    return `design ${shown.artifact}${shown.frame ? ` at ${shown.frame}` : ""}`;
  }
  if ("diagram" in shown) {
    return `diagram:\n${shown.diagram}`;
  }
  return `\n${shown.code}`;
};

/** One question of a card as its parent reads it: the question, what it shows, the recommendation, and each option with what happens next. */
const questionWords = (question: CardQuestion, index: number): string => {
  const lines = [`Q${index + 1}: ${question.question}`];
  if (question.shows) {
    lines.push(`Shows ${shownWords(question.shows)}`);
  }
  const recommended = recommendedOf(question);
  if (recommended) {
    lines.push(recommendedWords(recommended));
  }
  for (const option of question.options) {
    const next = optionNext(option);
    lines.push(
      [
        `- ${option.label}`,
        next ? `: ${next}` : "",
        option.irreversible ? " (can't be undone)" : "",
        option.shows ? ` [shows ${shownWords(option.shows)}]` : "",
      ].join("")
    );
  }
  return lines.join("\n");
};

/**
 * Renders a parked ask readably for the parent session that has to answer it:
 * a question as the person's card says it (core ask-card.ts: what waits on
 * it, what changed since, each question with what it shows, the
 * recommendation and every option with what happens next), or a tool's name
 * and its input summary, under the subagent that made the call when the
 * delegate didn't make it itself. The parent reads this off a peer message and
 * answers with the `answer_delegate` tool, so the phrasing has to carry
 * every choice it needs.
 */
const renderDelegateAsk = ({
  input,
  requestKind,
  subagent,
  toolName,
}: Pick<
  ArrivingAsk["payload"],
  "input" | "requestKind" | "subagent" | "toolName"
>): string => {
  const card =
    requestKind === "question" || toolName === ASK_USER_QUESTION
      ? askCardOf(input)
      : null;
  if (card) {
    const head = [askStanceLine(card.waits), card.since]
      .filter(Boolean)
      .join("\n");
    const body = card.questions.map(questionWords).join("\n\n");
    return head ? `${head}\n\n${body}` : body;
  }
  const summary = JSON.stringify(input);
  const asker = subagent ? `Its subagent “${subagent}” asks: ` : "";
  return `${asker}${toolName}${summary ? ` — ${summary}` : ""}`;
};

/** How the session an ask is routed to answers it, a question or a tool's prompt. */
const answerHow = (question: boolean): string =>
  question
    ? "Answer it from what you know with answer_delegate(target, requestId, answers): answers keyed by the exact question text, each the chosen option's label. When only the person can answer it, forward it as it stands: answer_delegate(target, requestId, forward=true)."
    : "Answer it with answer_delegate(target, requestId): allowed as asked, or deny=true to refuse it. When only the person can decide it, forward it: answer_delegate(target, requestId, forward=true).";

export type AskRoutingContext = Pick<
  ClosureContext,
  | "accountWords"
  | "answeringPermissions"
  | "artifacts"
  | "atLimit"
  | "awaitingFirstTurn"
  | "db"
  | "delegateWaits"
  | "endOwedNotices"
  | "endedForGood"
  | "homeLoginMoveOf"
  | "hubAsks"
  | "inCustody"
  | "inputRefusal"
  | "itemEnded"
  | "keepPrompt"
  | "lead"
  | "machineName"
  | "machinePause"
  | "machinePresence"
  | "movedFrom"
  | "notifications"
  | "pending"
  | "publishDelegateEvent"
  | "publishUsage"
  | "pulses"
  | "push"
  | "reachCalls"
  | "registry"
  | "sessionName"
  | "settleEnded"
  | "touched"
  | "transcripts"
  | "usageCounter"
  | "watch"
  | "withdrawPrompt"
  | "workItems"
> &
  Pick<ReturnType<typeof createSends>, "deliverSend">;

export const createAskRouting = (ctx: AskRoutingContext) => {
  /**
   * What `instanceId`'s process was halted on, kept as the hub's own asks
   * (server.ts `keepPrompt`): its permission prompts and its forms, which
   * stay on every screen while it may run again.
   */
  const keepParked = (instanceId: string): void => {
    for (const ask of ctx.pending.list()) {
      if (ask.instanceId === instanceId && !outlivesSession(ask)) {
        ctx.keepPrompt(ask);
      }
    }
  };
  /**
   * `instanceId`'s work item ended, and every ask of that work ends with it,
   * in the same step: the hub's own (asks.ts), its asks for reach, and the
   * prompts and forms its process still waits on, each taken back with why.
   * Nothing while the session's item is live (a newer one, a reopen).
   */
  const endItemAsks = (instanceId: string): void => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!(row && ctx.itemEnded(row))) {
      return;
    }
    ctx.hubAsks.withdrawEnded(instanceId);
    ctx.reachCalls.withdrawEnded(instanceId);
    for (const parked of ctx.pending.list()) {
      if (parked.instanceId === instanceId && holdsTurn(parked)) {
        ctx.pending.resolve(parked.requestId ?? "", "cancelled", {
          closed: { by: "hub", why: askWorkEndedWhy },
        });
        detach(
          ctx.withdrawPrompt(parked, askWorkEndedWords),
          `prompt ${parked.requestId} of an ended item`
        );
      }
    }
  };
  /**
   * Drops a dead process's parked questions, telling whoever carried them
   * elsewhere that they are over — a push whose buttons still work after the
   * session behind them is gone is a notification that lies.
   */
  const forgetPending = (
    instanceId: string,
    why: string,
    outlived = false,
    /**
     * `all`: the session runs again, so nothing it was sent fails here — what
     * its process never read is owed to the next one, as its machine hands it
     * back ({@link takeBack}) or {@link losePending} decides. `newer`: a stop
     * ended it, and only what that stop ends fails (sends.ts `stopGiven`):
     * what was sent after it is owed to the next process. `none`: it never
     * runs again (deleted, nothing to resume), and what it never read fails
     * for `why`.
     */
    keep: "none" | "newer" | "all" = "none",
    /** What its failed sends offer back, beside `why` (a wake's refusal, `wakeOf`). */
    refusal?: StoredSendRefusal
  ): void => {
    // Its asks the hub owns stay unless it ended for good, a grant its cut
    // turn read among them (asks.ts `turnEnded`).
    ctx.hubAsks.withdrawEnded(instanceId);
    if (ctx.endedForGood(instanceId)) {
      ctx.reachCalls.withdrawEnded(instanceId);
    }
    if (!outlived) {
      // If it runs again, a permission prompt or a form it was halted on
      // stays as the hub's own ask, and its answer reaches the session.
      if (keep === "all") {
        keepParked(instanceId);
      }
      ctx.pending.forget(instanceId);
    }
    // Nor is it doing anything any more: a pulse outliving its process is the
    // same stale-liveness lie in memory instead of in a column.
    ctx.pulses.delete(instanceId);
    // A turn that called finish_item ends with its process: what waited out
    // that turn is the next process's to read.
    if (!outlived) {
      // And its transcript's tail says so: a process killed or crashed
      // mid-turn sent no `result`, and the tail went on saying busy over a
      // session doing nothing (a page read then drew Stop). One that outlived
      // its agent may still be in its turn, which its adoption says.
      ctx.transcripts.turn(instanceId, false);
      ctx.workItems.turnOver(instanceId);
    }
    // A conversation's turn ends with its process.
    ctx.lead?.sessionEnded(instanceId);
    ctx.touched.delete(instanceId);
    // A session that died before it ever said anything is never going to name
    // itself; nothing should still be waiting to hear its first words. A fork
    // starts again on the history it copied, which would name it after its
    // origin: its own first words are still waited for.
    if (!ctx.db.getInstancesByIds([instanceId])[0]?.forkedFrom) {
      ctx.awaitingFirstTurn.delete(instanceId);
    }
    // Nor is anything it was sent and never read going to run — unless its
    // harness wrote it down as it went. A process that outlived its agent
    // may hold it still: custody decides that (`decideCustody`).
    if (!outlived) {
      ctx.inCustody.delete(instanceId);
      if (keep !== "all") {
        ctx.settleEnded(instanceId, why, keep, refusal);
        // Unless it never runs again: then the notices kept for it end,
        // as nothing will wake it for them (owed-ends.ts).
        ctx.endOwedNotices({ instanceId });
      }
    }
    // A session that never runs again: what fleet watch read of it is over,
    // and a triage run that was it frees its slot. One that runs again
    // (a launch, a restart) is the same session to fleet watch.
    if (keep !== "all") {
      ctx.watch?.forget(instanceId);
    }
    ctx.usageCounter.forget(instanceId);
  };

  // The hub's persisted spawn identity changes on every relaunch, but not on
  // a socket reconnect or a turn's init. A request belongs to that launch.
  const processGeneration = (
    row: ReturnType<DbShape["getInstancesByIds"]>[number]
  ): string => JSON.stringify([row.id, row.spawnedAt]);
  /**
   * A Claude session's error in place of an answer, read for what it says of
   * its account ({@link claudeCredentialRefused}). Refused for good: the
   * account is signed out where the refusal reaches ({@link signOutRefused}),
   * the session's machine or every machine it is signed in on, with the
   * refusal's words, so no new session is placed on it there and Configure →
   * Accounts offers to sign it in again. The sessions resting on it there
   * are not touched: each moves as it next launches, its leave read from
   * the sign-in (limit-moves.ts `signedOutLeave`). Any other error changes
   * nothing.
   * Only the row's live launch speaks for its account, and only one
   * reading the account's own credential: not one on the machine's own login
   * while it moves into CawCo, nor one still running from a credential that
   * has moved out of its store, whose refusal is that old credential's.
   * Answers what the live launch said, which the turn's end then answers
   * ({@link credentialTurns}): a refusal also when another session's had
   * already signed the account out there.
   */
  const settleRefusal = (
    machineId: string,
    instanceId: string,
    generation: string | undefined,
    error: string | undefined,
    text: string
  ): ReturnType<typeof claudeCredentialRefused> => {
    const word = claudeCredentialRefused(error, text);
    const [row] = word ? ctx.db.getInstancesByIds([instanceId]) : [];
    const accountId = row?.accountId;
    if (
      !(word && row && accountId && traitsOf(row.harness).accountDir) ||
      generation !== processGeneration(row) ||
      ctx.homeLoginMoveOf(machineId, row) ||
      ctx.movedFrom().has(row.id)
    ) {
      return;
    }
    const out = signOutRefused(ctx.db, machineId, accountId, word);
    if (out.length === 0) {
      return word;
    }
    const named = ctx.accountWords(accountId);
    console.warn(
      word.reach === "account"
        ? `[accounts] ${named} is signed out on ${out.map(ctx.machineName).join(", ")}: ${ctx.sessionName(row)}'s Claude Code on ${ctx.machineName(machineId)} was refused the account itself, whatever credential asks (${word.reason}). Nothing new is placed on ${named} until it is signed in again in ${configurePage("accounts")}; the session it stopped moves to another account, and every session resting on it moves as it next starts.`
        : `[accounts] ${named} on ${ctx.machineName(machineId)} is signed out: ${ctx.sessionName(row)}'s Claude Code refused its credential (${word.reason}). Nothing new is placed on ${named} there until it is signed in again on ${ctx.machineName(machineId)} in ${configurePage("accounts")}; the session it stopped moves to another account, and every session resting on it there moves as it next starts.`
    );
    for (const one of out) {
      ctx.publishUsage(one);
    }
    return word;
  };
  /** Why an ask arriving from a machine is not this row's live process's; none when it is. */
  const askRefusal = (
    owner: ReturnType<DbShape["getInstancesByIds"]>[number] | undefined,
    ask: ArrivingAsk
  ): string | undefined => {
    if (!owner) {
      return "no such session";
    }
    if (owner.machineId !== ask.machineId) {
      return `it belongs to ${ctx.machineName(owner.machineId)}`;
    }
    if (!["running", "starting", "unknown"].includes(owner.status)) {
      return `the session is ${owner.status}`;
    }
    if (ask.payload.processGeneration !== processGeneration(owner)) {
      return "an earlier launch asked it";
    }
    if (ctx.itemEnded(owner)) {
      return askWorkEndedWhy;
    }
    return undefined;
  };
  const ownsPermission = (parked: ArrivingAsk): boolean => {
    const [row] = ctx.db.getInstancesByIds([parked.instanceId ?? ""]);
    return askRefusal(row, parked) === undefined;
  };

  /**
   * The session a parked ask was routed to: its parent (work-items.ts
   * `reportees`), as the ask's record names it
   * ({@link deliverDelegateAsk}). Undefined for an ask not routed.
   */
  const routedRecipient = (parked: ArrivingAsk): string | undefined =>
    parked.payload.routedTo === "parent" && parked.requestId
      ? ctx.db.delegateAsk(parked.requestId)?.parentInstanceId
      : undefined;

  /** Whether `parked` holds its session's turn now, no answer to it on its way. */
  const holding = (parked: ParkedAsk): boolean =>
    holdsTurn(parked) && !ctx.answeringPermissions.has(parked.requestId ?? "");

  /**
   * Whether the session `id` reads nothing it is sent, however long: it
   * waits out its account's limit, or its turn is held by a prompt of its
   * own that waits on the person. One held on its own parent's answer goes
   * on once that comes.
   */
  const readsNothing = (id: string): boolean =>
    ctx.atLimit.waitsOut(id) ||
    ctx.pending
      .list()
      .some(
        (parked) =>
          parked.instanceId === id &&
          holding(parked) &&
          parked.payload.routedTo !== "parent"
      );

  /** Prompt `parked` kept as the hub's own ask (server.ts `keepPrompt`) and refused at its process, in words saying where it waits: the turn it held goes on. */
  const release = (parked: ArrivingAsk): void => {
    if (!ctx.keepPrompt(parked)) {
      return;
    }
    const words = ctx.hubAsks.waitsWords(parked.requestId ?? "");
    if (words !== undefined) {
      detach(
        ctx.withdrawPrompt(parked, words),
        `prompt ${parked.requestId} released`
      );
    }
  };

  /**
   * Every prompt session `instanceId`'s process waits on, released as it is
   * to start again: its machine lets the turn end first, which waits on the
   * prompt, and an answer the hub took meanwhile would go to the process
   * after it. One opened since is answered where it stands.
   */
  const releaseParked = (instanceId: string): void => {
    for (const parked of ctx.pending.list().filter(holding)) {
      if (parked.instanceId === instanceId) {
        release(parked);
      }
    }
  };

  /**
   * THE RULE FOR WHAT A PROMPT HOLDS: an approval that waits on the person
   * blocks the one call it is about, never its session's turn, unless they
   * are on that session's chat to answer it (the owner, 2026-12-23). Read
   * whenever what it turns on moves: a prompt parks or is said again, the
   * person changes chat or goes away, an ask becomes the person's, an
   * answer did not land, a session is held at its limit.
   *
   * - A session with a prompt that waits on the person, who is not on its
   *   chat, has every prompt of its turn kept as the hub's own ask (server.ts
   *   `keepPrompt`), its card and push as they were, and refused at its
   *   process in words saying where it waits. All of them, one its parent
   *   holds too: any one holds the turn, and OpenCode refuses a session's
   *   prompts together (its core `permission.ts` `reply`).
   * - An ask routed to a parent that reads nothing ({@link readsNothing}) is
   *   the person's, and the first rule then reads it.
   */
  const releaseTurns = (): void => {
    const { chats } = ctx.notifications.person();
    const held = ctx.pending.list().filter(holding);
    const goesOn = new Set(
      held
        .filter(
          ({ instanceId, payload }) =>
            payload.routedTo !== "parent" && !chats.includes(instanceId ?? "")
        )
        .map(({ instanceId }) => instanceId)
    );
    for (const parked of held) {
      if (goesOn.has(parked.instanceId)) {
        release(parked);
      }
    }
    const unread = ctx.pending.list().find((parked) => {
      const parent = routedRecipient(parked);
      return parent !== undefined && readsNothing(parent);
    });
    if (unread) {
      console.log(
        `[hub] ask ${unread.requestId} of ${unread.instanceId} was routed to ${routedRecipient(unread)}, which reads nothing now: it is the person's`
      );
      makePersons(unread);
      releaseTurns();
    }
  };

  /**
   * A session just died — a parent, or a project's conversation — while an ask routed
   * to it was still parked. One that is over leaves its asks to the session
   * that answers above it ({@link handUp}); else the user is the fallback:
   * re-broadcast the ask untagged so it returns to the attention queue, and
   * let push hear it like any other. A routed ask must never sit
   * unanswerable and invisible.
   */
  const escalateRoutedAsks = (recipientId: string): void => {
    handUp(recipientId);
    for (const parked of ctx.pending.list()) {
      if (routedRecipient(parked) !== recipientId) {
        continue;
      }
      console.log(
        `[hub] ask ${parked.requestId} of ${parked.instanceId} was routed to ${recipientId}, which ended: it is the person's now`
      );
      makePersons(parked);
    }
    releaseTurns();
  };

  /**
   * Each ask waiting on `recipientId` handed to the session it goes to now
   * ({@link delegateAskParent}), when that is another: the one above a
   * session that is over. One the person holds already stays theirs.
   */
  const handUp = (recipientId: string): void => {
    for (const asked of ctx.db.control.asksOf(recipientId)) {
      const parked = ctx.pending.get(asked.requestId);
      const waits = parked
        ? parked.payload.routedTo === "parent"
        : asked.toolName === REACH_ASK_TOOL;
      const [asker] = waits ? ctx.db.getInstancesByIds([asked.instanceId]) : [];
      const next = asker && delegateAskParent(asker, { unknown: true });
      if (!next || next.id === recipientId) {
        continue;
      }
      console.log(
        `[hub] ask ${asked.requestId} of ${asked.instanceId} was routed to ${recipientId}, which is over: it is ${next.id}'s now`
      );
      ctx.db.control.handAsk(asked.requestId, next.id);
      const event = ctx.db.delegateAsk(asked.requestId);
      if (event) {
        ctx.publishDelegateEvent(asker.machineId, event);
      }
      askAgain(next, asked, ctx.reachCalls.movedTo(next, asked));
    }
  };

  /**
   * The parked ask routed to a delegate's parent made the person's: its
   * routing taken off, on every screen and push, and the sessions above
   * told it is the person's now. Its parent's forward ({@link forward}), its
   * parent's end ({@link escalateRoutedAsks}) and a parent that reads
   * nothing ({@link releaseTurns}) all come here; each reads
   * {@link releaseTurns} after, as the ask may hold its session's turn.
   */
  const makePersons = (parked: ParkedAsk): void => {
    ctx.pending.unroute(parked.requestId ?? "");
    ctx.registry.broadcast(AskCard.of(parked));
    ctx.push.onAsk(parked);
    // Its parent, if it can still be woken, hears it is the person's now.
    ctx.delegateWaits.asked(parked, true);
  };

  /**
   * `parent` forwards the ask `requestId` its delegate's ask routed to it to
   * the person ({@link makePersons}): `answer_delegate` with `forward`.
   * Answers what the tool says; throws a sentence when it can't.
   */
  const forward = (parent: InstanceRow, requestId: string): string => {
    const parked = ctx.pending.get(requestId);
    if (!parked) {
      throw new Error(
        `${requestId} waits on no one now: it was answered or closed.`
      );
    }
    if (parked.payload.routedTo !== "parent") {
      throw new Error(`${requestId} is the person's already.`);
    }
    if (routedRecipient(parked) !== parent.id) {
      throw new Error(
        `${requestId} was routed to another session; that session forwards it.`
      );
    }
    console.log(
      `[hub] ask ${requestId} of ${parked.instanceId} forwarded to the person by ${parent.id}`
    );
    makePersons(parked);
    releaseTurns();
    return `Forwarded ${requestId} to the person: their answer reaches your delegate, and you hear how it ended.`;
  };

  /** Whether `row` answers nothing `sender` asks any more: it is over, or its finished work takes no word of `sender`'s. */
  const isOver = (row: InstanceRow, sender: InstanceRow): boolean =>
    OVER_STATUSES.has(row.status) ||
    ctx.workItems.refusal(row, {
      kind: "peer",
      from: sender.id,
      fromSession: sender.id,
    }) !== undefined;

  /** Whether a message reaches `row` on its machine now: live, or asleep with a conversation to wake from. */
  const wakes = (row: InstanceRow): boolean =>
    row.status === "running" ||
    row.status === "starting" ||
    (row.status === "sleeping" && row.sessionId !== null);

  /**
   * THE SESSION `sender`'S QUESTIONS AND PERMISSION PROMPTS GO TO: the one
   * that answers for it (answerers.ts: the session that directs its work, or
   * the work a check's reviewer checks), while a message reaches that; past
   * one that is over, the one above it. The person's when there is none, when
   * a project's Caw is off for that work (work-items.ts `reportees`), and
   * while the one it would go to is only away: that one is told as its
   * machine returns (delegate-waits.ts). A session with no work item answers
   * the person too: what it asks in a turn the person asked is the person's
   * (turn-askers.ts).
   */
  const delegateAskParent = (
    sender: InstanceRow,
    { unknown = false }: { unknown?: boolean } = {}
  ): InstanceRow | undefined => {
    const seen = new Set([sender.id]);
    let work = workOf(ctx.db, sender);
    if (
      controllerOf(work) === null ||
      (!work.workItemId && turnAskersOf(ctx.db, work).person.length > 0)
    ) {
      return undefined;
    }
    for (;;) {
      const [row] = ctx.workItems.reportees(work);
      if (!row || seen.has(row.id)) {
        return undefined;
      }
      seen.add(row.id);
      if (!isOver(row, sender)) {
        return wakes(row) || (unknown && row.status === "unknown")
          ? row
          : undefined;
      }
      work = workOf(ctx.db, row);
    }
  };

  /**
   * The context line a send for a delegate's report or question opens with
   * when `parent` is its project's conversation (caw.ts `eventContext`):
   * its project, what `trigger` happened, the skill. Undefined for any
   * other session.
   */
  const conversationContext = (
    parent: { id: string },
    trigger: string
  ): string | undefined => {
    const [row] = ctx.db.getInstancesByIds([parent.id]);
    const project = row?.projectId ? ctx.db.project(row.projectId) : undefined;
    return row && project && isProjectConversation(row, ctx.db.conversationOf)
      ? eventContext(project, "delegate-report", trigger)
      : undefined;
  };

  /** Hands `parent` its delegate's parked ask as its own to answer, as the ask's card (`AskCard`). */
  const deliverDelegateAsk = (
    delegate: InstanceRow,
    parent: { id: string; machineId: string },
    card: AskCard
  ): void => {
    const { ask } = card;
    const { toolName } = ask.payload;
    const question =
      ask.payload.requestKind === "question" || toolName === ASK_USER_QUESTION;
    askParent(delegate, parent, {
      body: renderDelegateAsk(ask.payload),
      instruction: answerHow(question),
      input: ask.payload.input,
      requestId: String(ask.requestId),
      requestKind: question ? "question" : "tool",
      toolName,
    });
  };

  /**
   * THE ROUTE A DELEGATE'S ASK TAKES TO ITS PARENT: a queued peer message,
   * in the same shape the auto-report block uses, which the parent reads
   * when its current turn ends and answers with `answer_delegate`, its
   * final line machine-readable so the parent's model copies the ids
   * verbatim; and the hub's record of the ask (delegate_events), which
   * every dashboard draws and the answer settles. A parked ask
   * ({@link deliverDelegateAsk}) and a delegate's `reach_ask`
   * (reach-calls.ts) both go this way. A parked one whose message the parent
   * can't be sent (its account signed out, its machine gone) is the
   * person's at once, and one whose parent's machine stays away is as its
   * window ends ({@link asksOfAway}): nobody waits on a session that was never
   * told, or can't answer.
   */
  const askParent = (
    delegate: InstanceRow,
    parent: { id: string; machineId: string },
    ask: {
      body: string;
      input: Record<string, unknown>;
      instruction: string;
      requestId: string;
      requestKind: "question" | "tool";
      toolName: string;
    }
  ): void => {
    // Its record first: the message goes only while that says the ask stands
    // ({@link askStands}).
    ctx.publishDelegateEvent(
      delegate.machineId,
      ctx.db.recordDelegateEvent({
        instanceId: delegate.id,
        parentInstanceId: parent.id,
        kind: "ask",
        requestId: ask.requestId,
        toolName: ask.toolName,
        requestKind: ask.requestKind,
        payload: { input: ask.input },
        status: "pending",
      })
    );
    if (!sendAsk(delegate, parent, ask)) {
      untold(ask.requestId);
    }
  };

  /** The parked ask `requestId`, routed to a session that was not told of it, is the person's. */
  const untold = (requestId: string): void => {
    const parked = ctx.pending.get(requestId);
    if (parked?.payload.routedTo === "parent") {
      makePersons(parked);
    }
  };

  /**
   * The ask `asked` that waited on another session, `controller`'s to answer
   * since its session was handed over (control.ts) or that other is over
   * ({@link handUp}): the same message its
   * first controller had, or `reach`, a reach ask's judged for this one
   * (reach-calls.ts `movedTo`). Its record moved with it (db/control.ts).
   */
  const askAgain = (
    controller: InstanceRow,
    asked: MovedAsk,
    reach: { body: string; instruction: string } | undefined
  ): void => {
    const [delegate] = ctx.db.getInstancesByIds([asked.instanceId]);
    if (
      delegate &&
      !sendAsk(delegate, controller, {
        body:
          reach?.body ??
          renderDelegateAsk({
            ...asked,
            subagent: ctx.pending.get(asked.requestId)?.payload.subagent,
          }),
        instruction:
          reach?.instruction ?? answerHow(asked.requestKind === "question"),
        requestId: asked.requestId,
      })
    ) {
      untold(asked.requestId);
    }
  };

  /**
   * Machine `machineId` stayed away past its window, or did as this hub was
   * down (sends.ts `failOwedAway`): each ask a session on it was to answer is
   * the person's now ({@link makePersons}), who can answer it while that
   * session can't. It changes hands once, on its record. That session hears so
   * as it is back, and how the ask ended, of one the person held from the
   * start too: what handed it the ask is let go ({@link askStands}).
   */
  const asksOfAway = (machineId: string): void => {
    for (const parked of ctx.pending.list()) {
      const asked = ctx.db.delegateAsk(parked.requestId ?? "");
      const [on] = asked
        ? ctx.db.getInstancesByIds([asked.parentInstanceId])
        : [];
      if (on?.machineId !== machineId) {
        continue;
      }
      if (parked.payload.routedTo !== "parent") {
        ctx.delegateWaits.asked(parked, true);
        continue;
      }
      console.log(
        `[hub] ask ${parked.requestId} of ${parked.instanceId} was routed to ${on.id}, whose machine ${ctx.machineName(machineId)} stayed away: it is the person's now`
      );
      makePersons(parked);
    }
    releaseTurns();
  };

  /**
   * Whether session `instanceId` may still be handed the ask `requestId` as
   * one to answer: it waits, and that session was not told since that it is
   * the person's now (delegate-waits.ts, `persons-now`).
   */
  const askStands = (requestId: string, instanceId: string): boolean => {
    const asked = ctx.db.delegateAsk(requestId);
    if (asked?.status !== "pending" || asked.parentInstanceId !== instanceId) {
      return false;
    }
    const parked = ctx.pending.get(requestId);
    return parked
      ? parked.payload.routedTo === "parent" ||
          !ctx.db.sendRecord(waitNoticeUuid(requestId, "persons-now"))
      : asked.toolName === REACH_ASK_TOOL;
  };

  /** Each ask of `sessions`, and of the runs on their work, routed to the session that directed them is the person's now (control.ts): on every screen and push. */
  const asksReturn = (sessions: readonly string[]): void => {
    for (const parked of ctx.pending.list()) {
      const [asker] = ctx.db.getInstancesByIds([parked.instanceId ?? ""]);
      if (
        parked.payload.routedTo === "parent" &&
        asker &&
        sessions.includes(workOf(ctx.db, asker).id)
      ) {
        makePersons(parked);
      }
    }
    releaseTurns();
  };

  /** An ask's message to the session it is routed to ({@link askParent}); whether it goes to it. */
  const sendAsk = (
    delegate: InstanceRow,
    parent: { id: string; machineId: string },
    ask: { body: string; instruction: string; requestId: string }
  ): boolean => {
    const { name, tag: label } = sessionLabel(delegate);
    const work = workOf(ctx.db, delegate);
    const on =
      work.id === delegate.id
        ? undefined
        : delegateWaitWords.standsOn(
            sessionLink(delegate.id, boardTitle(delegate)),
            sessionLink(work.id, boardTitle(work))
          );
    const sent = ctx.deliverSend(
      sessionWord(
        parent,
        withContext(
          delegateAskText({
            label,
            body: on ? `${on}\n\n${ask.body}` : ask.body,
            instance: delegate.id,
            request: ask.requestId,
            instruction: ask.instruction,
          }),
          conversationContext(
            parent,
            `${sessionLink(delegate.id, boardTitle(delegate))} asked a question`
          )
        ),
        {
          kind: "peer",
          from: delegate.id,
          name,
          fromSession: delegate.id,
          ask: ask.requestId,
        },
        { shouldQuery: false }
      )
    );
    let refused: string | undefined;
    if (sent instanceof ElysiaStatus) {
      refused = sent.response.detail;
    } else if (sent?.state !== "pending" && sent?.state !== "read") {
      refused = sent?.reason ?? "it takes no message";
    }
    if (refused) {
      console.warn(
        `[asks] ask ${ask.requestId} of ${delegate.id} was not handed to ${parent.id}: ${refused}`
      );
    }
    return !refused;
  };

  /**
   * The person asked `session`, which another directs, themselves, and it
   * answered them: that one is told what they asked (`asked`, each message
   * by its first line) and the first line of `answer`, in a quiet note its
   * next turn reads. The reply is the person's, in the session.
   */
  const tellPersonAsked = (
    session: InstanceRow,
    asked: readonly SentMessageRow[],
    answer: string
  ): void => {
    const named = { id: session.id, title: boardTitle(session) };
    for (const controller of ctx.workItems.reportees(session)) {
      const sent = ctx.deliverSend(
        sessionWord(
          controller,
          controlWords.personAsked(named, asked.map(saidWords), answer),
          {
            kind: "system",
            name: CONTROL_ORIGIN,
            line: controlWords.personAskedLine(named.title),
          },
          { shouldQuery: false }
        )
      );
      if (sent instanceof ElysiaStatus) {
        console.warn(
          `[asks] ${controller.id} was not told the person asked ${session.id}: ${sent.response.detail}`
        );
      }
    }
  };

  /**
   * The hub's word to `parent` while its delegate waits on the person, or of
   * how its ask ended (delegate-waits.ts): the hub's, under its own origin
   * (core `DELEGATE_WAIT_ORIGIN`), never the delegate's message, so a send
   * of it that fails tells no session it failed; a quiet note the parent's
   * next turn reads, never a turn of its own (hub-words.ts). Drawn in the parent's transcript as a note titled `line`; its
   * tag names the ask, its delegate and what it asks (`about`). Under a
   * `uuid` already sent it goes nowhere: each is told once.
   */
  const tellParentOfWait = (
    parent: InstanceRow,
    uuid: string,
    line: string,
    body: string,
    about: DelegateWaitAbout
  ): void => {
    const sent = ctx.deliverSend({
      verb: "send",
      machineId: parent.machineId,
      instanceId: parent.id,
      payload: {
        instanceId: parent.id,
        message: {
          type: "user",
          uuid,
          message: {
            role: "user",
            content: withContext(
              delegateWaitNotice(line, body, about),
              conversationContext(parent, line)
            ),
          },
          parent_tool_use_id: null,
          origin: { kind: "system", name: DELEGATE_WAIT_ORIGIN, line },
        },
      },
    });
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[asks] a delegate's wait was not told to its parent: ${sent.response.detail}`
      );
    }
  };

  /**
   * Whether `parent` takes `delegate`'s word now: not over, not continued
   * elsewhere, refused nothing by the gate on input (server.ts
   * `inputRefusal`).
   */
  const hears = (parent: InstanceRow, delegate: ReportingSession): boolean =>
    !(OVER_STATUSES.has(parent.status) || parent.continuedInto) &&
    ctx.inputRefusal(parent.id, {
      kind: "peer",
      from: delegate.id,
      name: sessionLabel(delegate).name,
      fromSession: delegate.id,
    }) === undefined;

  /** Whether a send to `row` reaches it or is kept for its machine (sends.ts `deliverToSession`): connected, inside its reconnecting window, or paused. */
  const reachable = (row: InstanceRow): boolean =>
    ctx.machinePresence(row.machineId).kind !== "offline" ||
    ctx.machinePause.until(row.machineId) !== undefined;

  /**
   * Whether `parent` is handed `delegate`'s report as it comes
   * ({@link reportToParent}): the project's Caw conversation while a send
   * can reach it, a parent outside any project, or one in a project while
   * it takes input.
   */
  const takesReport = (
    parent: InstanceRow,
    delegate: ReportingSession
  ): boolean => {
    // No work item keeps a session's own result: the send path holds it for its reader.
    if (!delegate.workItemId) {
      return true;
    }
    if (isProjectConversation(parent, ctx.db.conversationOf)) {
      return reachable(parent);
    }
    const [row] = ctx.db.getInstancesByIds([delegate.id]);
    return !row?.projectId || hears(parent, delegate);
  };

  /**
   * A report of Caw's own delegate he cannot be told now (the project's
   * triggers off and the work not the person's, his machine away), held on
   * the project beside its triggers (`held_triggers`) until he can
   * (triggers.ts `rerunHeld`, {@link reportHeld}).
   */
  const holdReport = (
    projectId: string,
    delegate: ReportingSession,
    body: string,
    failed: boolean
  ): void => {
    const link = sessionLink(delegate.id, boardTitle(delegate));
    ctx.db.triggers.hold(projectId, {
      at: new Date(),
      delta: body,
      kind: HELD_REPORT,
      thing: { kind: "session", id: delegate.id, name: link },
      what: `${link} ${failed ? "failed" : "reported"}.`,
      who: link,
    });
    console.log(
      `[asks] ${delegate.id}'s report is held on project ${projectId}: Caw can't be told now`
    );
  };

  /**
   * A delegate's report to its parent, as a queued peer message: what its
   * turn said (or why it never started), under the marker the parent's
   * transcript renders as a report. The session that directs it is the one
   * that hears it (work-items.ts `reportees`).
   * `headline` is the delegate's one-or-two-sentence outcome from
   * `finish_item`, carried on the marker.
   *
   * A project's Caw conversation hears the reports of the delegates it
   * started as they are, whatever its size (the owner's card "Where
   * triggers go": "It goes in as it is"), held while he can't be told
   * ({@link holdReport}). An attempt at a task with no parent to hear it (one
   * under its task, one whose parent has ended or takes no input) has its
   * report kept on its task (dispatch.ts `keepReport`), and nobody is
   * started to read it. Any other delegate's report such a parent takes none
   * of stays on its work item.
   */
  const reportToParent = (
    delegate: ReportingSession,
    body: string,
    failed: boolean,
    told: ReportTold = {}
  ): void => {
    const takers = ctx.workItems
      .reportees(delegate)
      .filter((parent) => takesReport(parent, delegate));
    for (const parent of takers) {
      reportTo(parent, delegate, body, failed, told);
    }
    if (takers.length > 0) {
      return;
    }
    const item =
      !told.notice && delegate.workItemId
        ? ctx.db.workItem(delegate.workItemId)
        : undefined;
    const project = item?.projectId
      ? ctx.db.project(item.projectId)
      : undefined;
    if (project && item?.parentInstanceId === project.conversationInstanceId) {
      holdReport(project.id, delegate, body, failed);
      return;
    }
    console.log(
      `[asks] ${delegate.id}'s ${told.notice ? "notice is told to nobody" : "report is kept on its work item"}: its parent takes no input now`
    );
  };

  /** A report held on its project ({@link holdReport}), handed on again: to its parent, or back on the project while Caw still can't be told. */
  const reportHeld = (held: HeldTriggerRow): void => {
    const [row] = ctx.db.getInstancesByIds([held.thingId]);
    if (!row) {
      console.log(
        `[asks] ${held.thingId}'s report, held since ${held.at.toISOString()}, is closed: the session is gone`
      );
      return;
    }
    const item = row.workItemId ? ctx.db.workItem(row.workItemId) : undefined;
    reportToParent(row, held.delta, item?.state === "failed", {
      ...(item?.headline ? { headline: item.headline } : {}),
    });
  };

  /**
   * Whether a session hears `delegate`'s report now ({@link
   * reportToParent}): what dispatch.ts reads before it leaves a task for the
   * session that started it to mark done.
   */
  const reportHeard = (delegate: ReportingSession): boolean =>
    ctx.workItems
      .reportees(delegate)
      .some((parent) => takesReport(parent, delegate));

  /**
   * The hub's own notice about the housekeeping of a delegate's work (its
   * workspace's retirement keeps failing, hub workspaces.ts
   * `settleFailed`), handed as a report's notice to each session that hears
   * the delegate's reports and takes input now: not over, not continued
   * elsewhere, refused nothing by the gate on input (server.ts
   * `inputRefusal`). Answers whether any session heard it; the caller
   * tells the person when none did.
   */
  const tellLiveReportees = (
    delegate: ReportingSession,
    body: string,
    headline: string
  ): boolean => {
    let heard = false;
    for (const parent of ctx.workItems.reportees(delegate)) {
      if (hears(parent, delegate)) {
        reportTo(parent, delegate, body, false, { notice: true, headline });
        heard = true;
      }
    }
    return heard;
  };

  /** Whether a session would hear {@link tellLiveReportees} of `delegate` now. */
  const reporteesHear = (delegate: ReportingSession): boolean =>
    ctx.workItems.reportees(delegate).some((parent) => hears(parent, delegate));

  /** One report, to one of the sessions that hears a delegate's reports. */
  const reportTo = (
    parent: InstanceRow,
    delegate: ReportingSession,
    body: string,
    failed: boolean,
    { completion, notice = false, headline, outputs }: ReportTold
  ): void => {
    const { name, tag: label } = sessionLabel(delegate);
    const link = sessionLink(delegate.id, boardTitle(delegate));
    let trigger = `${link} ${failed ? "failed" : "reported"}`;
    if (notice) {
      trigger = `CawCo's note on the workspace of ${link}`;
    }
    // What it handed this parent that is still unopened: its move, this turn.
    const handed = artifactToolWords.handedInReport(
      ctx.artifacts.handedUnopened(parent.id, delegate.id)
    );
    const item =
      !notice && delegate.workItemId
        ? ctx.db.workItem(delegate.workItemId)
        : undefined;
    const sent = ctx.deliverSend(
      sessionWord(
        parent,
        `${reportMarker(label, failed, notice, headline)}${conversationContext(parent, trigger) ?? reportFrom(link)}\n\n${body}${handed}`,
        {
          kind: "peer",
          from: delegate.id,
          name,
          fromSession: delegate.id,
          report: {
            endedAt: item?.endedAt?.getTime() ?? null,
            ...(item ? { item: item.id } : {}),
          },
        },
        { shouldQuery: false }
      )
    );
    if (sent instanceof ElysiaStatus) {
      console.warn(
        `[asks] a delegate's report was not handed to its parent: ${sent.response.detail}`
      );
    }
    ctx.publishDelegateEvent(
      delegate.machineId,
      ctx.db.recordDelegateEvent({
        instanceId: delegate.id,
        parentInstanceId: parent.id,
        kind: "report",
        payload: {
          body,
          failed,
          ...(headline ? { headline } : {}),
          ...(outputs?.length ? { outputs } : {}),
          ...(notice ? { notice: true } : {}),
          ...completion,
        },
      })
    );
  };

  return {
    endItemAsks,
    forgetPending,
    processGeneration,
    settleRefusal,
    askRefusal,
    ownsPermission,
    releaseParked,
    releaseTurns,
    escalateRoutedAsks,
    forward,
    delegateAskParent,
    askAgain,
    askParent,
    asksOfAway,
    asksReturn,
    askStands,
    deliverDelegateAsk,
    tellParentOfWait,
    tellPersonAsked,
    reportHeard,
    reportHeld,
    reportToParent,
    reporteesHear,
    tellLiveReportees,
  };
};
