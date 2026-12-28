/**
 * The asks the hub owns (core asks.ts, its `asks` row): the one path by
 * which a session asks the person something and carries on. Its kinds:
 *
 * - **question**: the session's own `ask` call ({@link tools}), questions in
 *   the house shape and whether its work waits on them. Nothing on the
 *   session's side waits either way: the call answers at once
 *   (`askQuestionWords`), and the answer arrives as a message. A harness's
 *   own form that waits on the person is kept as one ({@link keep}), its
 *   answers granted to that form once, as a permit's call is.
 * - **approve**: whatever door an `admin_*_write` call comes in by (MCP from
 *   any harness, the REST door, `cawco tool`), and `project_settings`,
 *   opening a relay or installing a build when they ask: the hub records it
 *   naming the exact tool and arguments, and the call answers at once
 *   ({@link askRecordedWords}).
 * - **connect** and **browser**: a sign-in to a fleet MCP server
 *   (connect-asks.ts) and a take-over of the session's browser
 *   (browser-tools.ts), each answered by what the person does past its card
 *   ({@link Asks.acted}), never by an Approve. The act takes the card down
 *   and starts what the ask carries; its outcome ends it and tells the
 *   session ({@link Asks.outcome}). A decline on the card is an answer as
 *   any other.
 *
 * - **permit**: a harness's own permission prompt (an edit, a command) that
 *   waits on the person ({@link keep}): the person was not on its session's
 *   chat, or left it, so the call was refused with where it waits
 *   (ask-routing.ts `releaseTurns`) and the turn goes on; or its process went
 *   first. The same card stays; Approve grants that exact call once
 *   ({@link arrived}) and tells the session to make it again, Deny tells it
 *   no. Nothing runs on the hub. The grant holds only for the turn that
 *   reads its answer ({@link turnEnded}): ended unspent, it lapses, and
 *   the same call asks again (the owner's pick on calls-1031-evening,
 *   "Until the turn your answer starts ends"). A turn its process's end
 *   cuts is not over: the hub hands it back (cut-turns.ts), its grant with it.
 *
 * Each reaches every screen and push as a `permission_request` (pending.ts
 * `askEnvelope`), so no agent, gateway or hub restart cuts it.
 *
 * The answer is taken once, in one write with the start of what it
 * carries; a second is refused. An approved call runs once, as the session
 * that asked, with the arguments that were shown ({@link carryOut});
 * denied, nothing runs. A question, a sign-in and a take-over run nothing.
 * Either way the session is told under {@link ASK_ORIGIN}, which reaches it
 * as the person's own words do, waking it when it is at rest. What CawCo
 * says of an ask nobody answered goes under its own origin (core
 * `ASK_TOLD_ORIGIN`), never as the person's act. A hub that went while running a call
 * tells the session so as it comes back, and never runs it again.
 *
 * An ask lives as long as the work it belongs to: it stays through its
 * session's process ending, its agent or the hub restarting, and is
 * withdrawn when the session's work item ends, or when the session is
 * stopped, its workspace archived, or no one can give it a turn again
 * ({@link withdrawEnded}). Nothing else expires it, and none is asked once
 * the work is over: a delegate reopened asks anew.
 *
 * A delegate's question is told to its parent too, which may answer it with
 * `answer_delegate` (server.ts); an approve ask is the person's alone, and
 * its parent is told the person holds it (delegate-waits.ts). A
 * question is never answered by Full Send. A session in Full Send is never
 * asked to approve (the owner, 2026-10-22: "FULL SEND LITERALLY MEANS FULL
 * SEND"): its write still needs its `reason`, then runs at once, approved by
 * Full Send, with the same record an approved ask leaves in the hub's log,
 * saying Full Send approved it. Nothing is recorded, so no screen holds it.
 * The mode is read from the session's row as the call is decided, never
 * from a row its caller read earlier, and an approval the session had open
 * as it entered Full Send is approved by Full Send then ({@link
 * fullSendFiled}), so nothing of a session in Full Send waits on the
 * person, however recently the mode was set.
 */

import { harnessQuestion, waitsOf } from "@cawco/core/ask-card";
import { ASK_USER_QUESTION } from "@cawco/core/ask-tools";
import {
  type AskedBrowser,
  type AskedConnect,
  type AskedPermit,
  type AskedQuestion,
  type AskRecord,
  type AskResult,
  type AskWithdrawnBy,
  askAnsweredText,
  askLink,
  askOutcome,
  askOvertakenText,
  askPersonSaid,
  FULL_SEND_ANSWER,
  HUB_RESTARTED,
  isAdminWrite,
  isGranted,
  newAskId,
  type SourceFacts,
  sameCall,
} from "@cawco/core/asks";
import { canonicalJson } from "@cawco/core/canonical-json";
import { detach } from "@cawco/core/detach";
import type { ArrivingAsk } from "@cawco/core/frames";
import { ASK_ORIGIN } from "@cawco/core/harness/kinds";
import type { PermissionMode } from "@cawco/core/harness/modes";
import type { InstanceRow } from "@cawco/core/protocol";
import { settledQuestionResult } from "@cawco/core/question";
import type { PermissionResult } from "@cawco/core/session-messages";
import { UserAnswersSchema } from "@cawco/core/stored-shapes";
import {
  askClosedWords,
  askQuestionWords,
  askRecordedWords,
  askUnansweredWords,
  askUnreadWords,
  askWorkEndedWhy,
  askWorkEndedWords,
  browserAskedWords,
  connectAskedWords,
  promptWaitsWords,
} from "@cawco/core/words/ask-lines";
import { changingLines } from "@cawco/core/words/changing-lines";
import { noticeWords } from "@cawco/core/words/notices";
import { commentParts } from "@cawco/core/words-with-files";
import { z } from "zod";
import { QUESTION_FIELDS, questionInput, questionRefusal } from "./ask-fields";
import type { AskShown } from "./ask-shown";
import { CarriedFiles } from "./carried-files";
import type { DbShape } from "./db";
import { defineTool, sentence } from "./mcp-tool";
import { uuidOf } from "./named-uuid";
import type { AnswerFrom, AskClosed } from "./pending";
import { askEnvelope } from "./pending";
import type { ProjectSettings } from "./project-settings";
import type { AnyProblem, ProblemsOf } from "./refusal";
import type { Relay } from "./relay";
import type { Routines } from "./routines";
import type { Carried } from "./trigger-event";
import type { DiscardProblem } from "./workspace-discards";

/** The session tools asks give, by name: what a call is routed by (delegation-mcp.ts). */
export const ASK_TOOLS: ReadonlySet<string> = new Set(["ask"]);

/** The words the model reads for `ask`. */
const ASK_DESCRIPTION =
  "Questions put to the person as one card, whose answer arrives later as a message while you carry on. " +
  "Use it for what only the person holds: their taste, a fact you can't look up (what they meant, a code, a sign-in), or a one-way door (it spends real money, goes public, or can't be undone). Every other choice is yours: take the option you would recommend, carry on, and name it in your report. " +
  "They answer from the card alone, over their composer or in Needs you, often hours later and between other projects. It shows where it comes from and how long it has waited; everything else they need goes in its fields, and your reply around the ask repeats none of it. " +
  "A choice of how something looks carries a picture on each option. One drawn live in your reply is a Pick in a block there, a design to judge opens on the design graph, as the `show` skill says, and a look of an element on a screen is artifact_ask.";

/** An approve ask's own: the CawCo call it runs on yes. */
type Approve = Extract<AskRecord["asked"], { kind: "approve" }>;

/** What an ask names in the hub's log: the tool it approves, or what it asks for. */
const named = ({ asked }: AskRecord): string => {
  switch (asked.kind) {
    case "question":
      return "a question";
    case "connect":
      return `a sign-in to ${asked.connect.server}`;
    case "browser":
      return `a take-over of ${asked.browser.key} on ${asked.browser.origin}`;
    case "approve":
    case "permit":
      return asked.tool;
    default:
      return asked satisfies never;
  }
};

/** An ask the person answers by an act past its card. */
type AskedAct = AskedBrowser | AskedConnect;

/** What an Approve of an ask answered by an act is refused with: the act that answers it. */
const ACT_ANSWERS: Record<AskedAct["kind"], string> = {
  browser:
    "A browser ask is answered by taking over the browser, not by approving it. Press Take over on its card, or Decline.",
  connect:
    "A connect ask is answered by signing in. Press Connect on its card, or Not now.",
};

/**
 * A question's answer as its row keeps it: the answers folded in the shape
 * its questions read (core question.ts `settledQuestionResult`, which makes a
 * remote answerer's single label a list for a multi-select), or the
 * dismissal in words.
 */
const questionResult = (
  asked: AskedQuestion,
  result: PermissionResult
): AskResult => {
  const questions = asked.questions.map((one) => harnessQuestion(one));
  const settled = settledQuestionResult(
    { input: { questions }, questions },
    result
  );
  if (settled.behavior === "deny") {
    return { behavior: "deny", message: settled.message };
  }
  const answers = UserAnswersSchema.safeParse(settled.updatedInput?.answers);
  return {
    behavior: "allow",
    ...(answers.success ? { answers: answers.data } : {}),
  };
};

/** Throws when `result` leaves a question of `asked` without an answer: one is recorded only when each has its own, never for a question nobody answered. */
const wholeAnswer = (asked: AskedQuestion, result: AskResult): void => {
  if (result.behavior === "deny") {
    return;
  }
  const unanswered = asked.questions
    .map(({ question }) => question)
    .filter((question) => !result.answers?.[question]?.length);
  if (unanswered.length > 0) {
    throw new Error(askUnansweredWords(unanswered));
  }
};

/** The mode that approves every ask for its session (core `PermissionMode`). */
const FULL_SEND: PermissionMode = "fullSend";

/** Why an approved run the hub makes by a path of its own did not run ({@link AsksDeps.run}). */
export type ApprovedRunProblem =
  | DiscardProblem
  | ProblemsOf<ReturnType<ProjectSettings["runApproved"]>>
  | ProblemsOf<ReturnType<Relay["runApproved"]>>
  | ProblemsOf<ReturnType<Routines["createApproved"]>>
  | ProblemsOf<ReturnType<Routines["update"]>>
  | AnyProblem;

/**
 * Why a write is refused before anyone is asked: an `admin_*_write` with no
 * `reason`, which the person reads first on the approval. Undefined when it
 * may ask.
 */
const askRefusal = (
  name: string,
  input: Record<string, unknown>
): string | undefined => {
  if (!isAdminWrite(name)) {
    return;
  }
  return typeof input.reason === "string" && input.reason.trim()
    ? undefined
    : `${name} needs a \`reason\`: one sentence on why, for which task. The person reads it on the approval; nothing was asked.`;
};

export interface AsksDeps {
  /** The asker's other questions off the person's list that ask about something `ask` does (changing.ts). */
  readonly alsoOff: (ask: AskRecord) => AskRecord[];
  /** An answer's message the hub still keeps, its question settled on the machine first: it ends, saying so (sends.ts `answerClosed`). */
  readonly answerClosed: (uuid: string) => void;
  /** Whether the hub still keeps the send `uuid`, handed to no process. */
  readonly answerKept: (uuid: string) => boolean;
  /** Whether the session has read the send `uuid` (its record `read`). */
  readonly answerRead: (uuid: string) => boolean;
  /**
   * What an ask of `asker`'s is stamped with as it asks: the step of its
   * plan it is at work on (plans.ts `stepAt`), and, a question, the task of
   * its own attempt.
   */
  readonly askedAt: (asker: InstanceRow) => { step?: string; task?: string };
  readonly asks: DbShape["asks"];
  /** Runs its writes in one transaction (db `atomically`). */
  readonly atomically: DbShape["atomically"];
  /**
   * A call's input with the caller's place bound in, as it is asked
   * (delegation-mcp.ts `bindAdminInput`): asking again after what was shown
   * changed binds the input afresh. Throws, in a sentence, when it can't.
   */
  readonly bind: (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>
  ) => Promise<Record<string, unknown>>;
  /** A declined ask's own note, where its tool keeps one (project-settings.ts `runDeclined`). */
  readonly declined: (
    name: string,
    input: Record<string, unknown>,
    asker: InstanceRow
  ) => void;
  /** Whether a session may never act again: stopped, its workspace archived, stranded, or gone. */
  readonly ended: (instanceId: string) => boolean;
  /** The session that asked, as the hub holds it now. */
  readonly instance: (instanceId: string) => InstanceRow | undefined;
  /** Whether the session's work item ended (done, failed or cancelled) and has not been reopened; false for a session with none. */
  readonly itemEnded: (instanceId: string) => boolean;
  /** Says `text` to a session as the hub's quiet note: its next turn reads it, and it starts none. `line` is what the person reads of it. */
  readonly note: (instanceId: string, text: string, line: string) => void;
  /**
   * The parent a delegate's question goes to (ask-routing.ts
   * `delegateAskParent`): live, or asleep with a conversation to wake from;
   * undefined for a session with none, whose questions are the person's.
   */
  readonly parentFor: (asker: InstanceRow) => InstanceRow | undefined;
  /**
   * Puts an ask on every screen and push, and tells a delegate's parent
   * (server.ts `parkForPerson`, delegate-waits.ts): a question it may
   * answer with `answer_delegate`, an approval as the person's alone.
   */
  readonly park: (envelope: ArrivingAsk) => void;
  /**
   * Writes again the line the person's transcript says of the send `uuid`
   * (its origin's `line`, core harness.ts); what the agent read stays.
   */
  readonly reline: (uuid: string, line: string) => void;
  /**
   * Runs an approved call as the hub for the session that asked; answers
   * what the tool said, or the problem of a run the hub makes by a path of
   * its own: a relay's opening (relay.ts `runApproved`), a routine's check
   * made or changed (routines.ts `createApproved`, `update`), a project setting
   * (project-settings.ts `runApproved`) or a discard (artifact-events.ts
   * `discarded`).
   */
  readonly run: (
    name: string,
    input: Record<string, unknown>,
    asker: InstanceRow
  ) => Promise<string | ApprovedRunProblem>;
  /**
   * Takes an ask off every screen (pending.ts `resolve`): answered, with who
   * answered; answered by the person's act past its card; or withdrawn, with
   * why.
   */
  readonly settle: (
    id: string,
    outcome:
      | { answer: AnswerFrom & { behavior: "allow" | "deny" } }
      | { acted: true }
      | { cut: AskClosed }
  ) => void;
  /** What questions show (ask-shown.ts): their designs named, their pictures and clips found, and held once asked. */
  readonly shown: Pick<AskShown, "designs" | "unread"> & {
    readonly hold: (ask: AskRecord) => void;
  };
  /**
   * What an install's or a link's source is (source-facts.ts), read before
   * the ask is recorded so the card shows it; undefined for any other call.
   */
  readonly sourceFacts: (
    name: string,
    input: Record<string, unknown>
  ) => Promise<SourceFacts> | undefined;
  /**
   * Why what an approved ask showed the person no longer holds (a skill
   * folder whose files changed since the card read them), read just before
   * it runs; undefined when it still holds. A stale ask is not run: it fails
   * with this sentence and is asked again.
   */
  readonly stale: (ask: AskRecord) => Promise<string | undefined>;
  /** Tells a session the answer to its ask, under {@link ASK_ORIGIN}: the person's act. `personSaid` is what of it they wrote (core `NeutralUserMessage`); `uuid` names the send when it must be found again. */
  readonly tell: (
    instanceId: string,
    text: string,
    said: { carried?: Carried; personSaid: string[]; uuid?: string }
  ) => void;
  /** CawCo's own word to a session about its ask (core `ASK_TOLD_ORIGIN`), which starts its turn: `line` is what the person reads of it. */
  readonly word: (instanceId: string, text: string, line: string) => void;
}

/** What a pin question's asker reads when the person resolved its pin without a reply. */
const PIN_RESOLVED = "He resolved the pin without a reply.";

/** Why a session's ask goes unanswered when it ends. */
const ENDED_WHY = "its session ended before anyone answered";

/** Why a session's ask goes unanswered when nothing can start the session again. */
const CONVERSATION_LOST_WHY =
  "its session's conversation is gone, so no answer can reach it";

/** Why a session's ask goes unanswered when its work item ends. */
const ITEM_ENDED_WHY = `${askWorkEndedWhy} before anyone answered`;

/** Why an answered ask goes when the person takes their answer back. */
const ANSWER_TAKEN_BACK = "the person took back their answer";

/** Why a permit goes when its session asks the same call again with the person there to answer it. */
const ASKED_AGAIN_WHY = "its session asked the same call again";

/**
 * The send a grant's answer goes as: named by its ask, so the turn that
 * reads it is found by its record ({@link AsksDeps.answerRead}).
 */
const answerSend = (askId: string): string => uuidOf(`${askId}\u0000answer`);

/** A harness's question's questions, in its own shape (core `UserQuestion`), read as the card's: each option's line its `next`. */
const HARNESS_QUESTIONS = z
  .array(
    z.object({
      header: z.string(),
      multiSelect: z.boolean(),
      options: z.array(
        z.object({ label: z.string(), description: z.string() })
      ),
      question: z.string(),
    })
  )
  .min(1);

/**
 * What a parked prompt is kept as ({@link keep}): a harness's form (an
 * OpenCode MCP server's elicitation, a plugin's; agent opencode-session.ts
 * `#formAsked`) as the hub's question, its work waiting on the answer as the
 * harness's call does; any other prompt as a permit. A harness's own question
 * tool never parks here: every one is refused at its agent with the pointer
 * at CawCo's `ask`. Undefined for a question in no shape a card reads.
 */
const keptAsk = (
  envelope: ArrivingAsk
): AskedPermit | AskedQuestion | undefined => {
  const { destructive, grants, input, subagent, suggestions, toolName } =
    envelope.payload;
  if (toolName !== ASK_USER_QUESTION) {
    return {
      kind: "permit",
      tool: toolName,
      input,
      ...(destructive ? { destructive } : {}),
      ...(grants ? { grants } : {}),
      ...(subagent ? { subagent } : {}),
      ...(suggestions ? { suggestions } : {}),
    };
  }
  const questions = HARNESS_QUESTIONS.safeParse(input.questions);
  return questions.success
    ? {
        kind: "question",
        questions: questions.data.map((one) => ({
          question: one.question,
          header: one.header,
          multiSelect: one.multiSelect,
          options: one.options.map((option) => ({
            label: option.label,
            ...(option.description.trim()
              ? { next: option.description.trim() }
              : {}),
          })),
        })),
        blocks: true,
        form: true,
        ...(subagent ? { subagent } : {}),
      }
    : undefined;
};

/** Whether `was`, an ask kept for a prompt, is the one `now` asks again: the same call, or the same form. */
const samePrompt = (
  was: AskRecord["asked"],
  now: AskedPermit | AskedQuestion
): boolean => {
  if (now.kind === "permit") {
    return was.kind === "permit" && sameCall(was, now);
  }
  return (
    was.kind === "question" &&
    !!was.form &&
    canonicalJson(was.questions.map((one) => harnessQuestion(one))) ===
      canonicalJson(now.questions.map((one) => harnessQuestion(one)))
  );
};

/** What a granted prompt's harness is answered with: allowed as it asks, with the "Always allow" or the answers the person gave. */
const grantedResult = (
  { answer }: AskRecord,
  { payload: { input } }: ArrivingAsk
): PermissionResult => {
  const given = answer?.result.behavior === "allow" ? answer.result : undefined;
  return {
    behavior: "allow",
    updatedInput: given?.answers ? { ...input, answers: given.answers } : input,
    ...(given?.remember ? { remember: true } : {}),
    ...(given?.updatedPermissions
      ? { updatedPermissions: given.updatedPermissions }
      : {}),
  };
};

/**
 * What a prompt's process is told of the ask `ask` that waits in its place
 * (core `promptWaitsWords`); `subagent` when a subagent made the call.
 */
const waitingWords = (ask: AskRecord, subagent: boolean): string =>
  promptWaitsWords(askLink(ask), {
    form: ask.asked.kind === "question",
    routed: ask.routedTo === "parent",
    subagent,
  });

/** What becomes of a harness's prompt that is no new ask ({@link Asks.arrived}): allowed now, or refused in words saying where it waits. */
type ArrivedPrompt =
  /** Answered while its machine was away, its process on it still: `send` is the message that waits to say so. */
  | { kind: "answered"; result: PermissionResult; send: string }
  | { kind: "granted"; result: PermissionResult }
  | { kind: "waits"; words: string };

/** An ask's request id, as tools name one. */
const ASK_ID = /^ask_[0-9a-f-]{36}$/u;

/** `ask` as it is listed, its handler bound to the asks it acts through ({@link createAsks}'s `tools`). */
export const ASK_DEFINITION = defineTool(
  "ask",
  ASK_DESCRIPTION,
  {
    ...QUESTION_FIELDS,
    replaces: z
      .string()
      .regex(ASK_ID)
      .optional()
      .describe("An open question of yours (ask_…) this one replaces."),
  },
  sentence
);

/** What a question's answer adds of the asker's others off his list on the same thing; nothing with none. */
const alsoOffWords = (off: readonly AskRecord[]): string =>
  off.length > 0
    ? changingLines.alsoOff(
        off.map((ask) => ({ ask: ask.id, link: askLink(ask) }))
      )
    : "";

/** The asks a new question replaces, with those they had replaced themselves; nothing for one that replaces none. */
const replacedBy = (
  replaced: readonly AskRecord[]
): Pick<AskedQuestion, "replaces"> =>
  replaced.length > 0
    ? {
        replaces: replaced.flatMap(({ asked, id }) => [
          id,
          ...(asked.kind === "question" ? (asked.replaces ?? []) : []),
        ]),
      }
    : {};

/** Words as two questions compare: one form of each character, one space, one case. */
const plainWords = (text: string): string =>
  text.normalize("NFC").replace(/\s+/gu, " ").trim().toLowerCase();

/**
 * Whether `asked` repeats `open`, an open question of the same asker: it
 * stands in the same block's Pick, on the same pin, asks a question in the
 * same words, or blocks the same work (the same `stopped`). The newer
 * replaces it. A block's question repeats only its own Pick's: two Picks
 * of one reply stand side by side.
 */
const repeats = (open: AskRecord, asked: AskedQuestion): boolean => {
  const was = open.asked;
  if (was.kind !== "question") {
    return false;
  }
  if (was.block || asked.block) {
    return (
      was.block?.name === asked.block?.name &&
      was.block?.pick === asked.block?.pick
    );
  }
  if (was.pin && asked.pin) {
    return was.pin.id === asked.pin.id;
  }
  const held = waitsOf(was).stopped;
  const holds = waitsOf(asked).stopped;
  if (held && holds && plainWords(held) === plainWords(holds)) {
    return true;
  }
  const words = new Set(was.questions.map((one) => plainWords(one.question)));
  return asked.questions.some((one) => words.has(plainWords(one.question)));
};

/** `ask` as its answer's message says it: what the person attached to words of their own (core words-with-files.ts) named by how the message carries it, in `files`. */
const answeredWith = (ask: AskRecord, files: CarriedFiles): AskRecord => {
  const { answer } = ask;
  if (!answer) {
    return ask;
  }
  const said = (entry: string): string => {
    const { attachments, words } = commentParts(entry);
    return attachments.length > 0 ? files.said(words, attachments) : entry;
  };
  const { result } = answer;
  if (result.behavior === "deny") {
    return {
      ...ask,
      answer: {
        ...answer,
        result: { ...result, message: said(result.message) },
      },
    };
  }
  const answers = Object.entries(result.answers ?? {}).map(
    ([question, given]) =>
      [question, Array.isArray(given) ? given.map(said) : said(given)] as const
  );
  return {
    ...ask,
    answer: {
      ...answer,
      result: { ...result, answers: Object.fromEntries(answers) },
    },
  };
};

export const createAsks = (deps: AsksDeps) => {
  /** The answer's message, to the session that asked now (a fold moves its row). */
  const tellAnswered = (ask: AskRecord): void => {
    const files = new CarriedFiles();
    const text = askAnsweredText(answeredWith(ask, files));
    const { carried } = files;
    deps.tell(ask.instanceId, text, {
      ...(carried ? { carried } : {}),
      personSaid: askPersonSaid(ask),
      ...(isGranted(ask.asked) ? { uuid: answerSend(ask.id) } : {}),
    });
  };

  /** Why `instanceId`'s asks are over; undefined while the work they belong to goes on. */
  const overWhy = (instanceId: string): string | undefined => {
    if (deps.itemEnded(instanceId)) {
      return ITEM_ENDED_WHY;
    }
    if (!deps.ended(instanceId)) {
      return;
    }
    return deps.instance(instanceId)?.lastErrorKind === "conversation-gone"
      ? CONVERSATION_LOST_WHY
      : ENDED_WHY;
  };

  /** Throws, in a sentence, when `actor`'s work item ended: nothing new is asked for it. */
  const workGoesOn = (actor: InstanceRow): void => {
    if (deps.itemEnded(actor.id)) {
      throw new Error(askWorkEndedWords);
    }
  };

  /** What an approved call came to, run for `asker`: what it said, or why it failed. */
  const ranFor = async (
    tool: string,
    input: Record<string, unknown>,
    asker: InstanceRow
  ): Promise<{ said: string } | { failed: string }> => {
    try {
      const said = await deps.run(tool, input, asker);
      return typeof said === "string"
        ? { said }
        : { failed: said.response.detail };
    } catch (error) {
      return {
        failed: error instanceof Error ? error.message : String(error),
      };
    }
  };

  /** An approve ask's answer, carried out: run once when approved, and the caller told either way. */
  const carryOut = async (ask: AskRecord, asked: Approve): Promise<void> => {
    const { tool, input } = asked;
    const asker = deps.instance(ask.instanceId);
    if (ask.answer?.result.behavior !== "allow") {
      if (asker) {
        deps.declined(tool, input, asker);
      }
      tellAnswered(ask);
      return;
    }
    console.log(
      `[asks] ${tool} (${ask.id}) approved; the hub runs it for ${ask.instanceId}`
    );
    const stale = asker ? await deps.stale(ask) : undefined;
    if (asker && stale !== undefined) {
      const ended = deps.asks.carried(ask.id, {
        at: Date.now(),
        failed: stale,
      });
      tellAnswered(ended ?? ask);
      await askAgain(ask, asked, asker);
      return;
    }
    const end = asker
      ? await ranFor(tool, input, asker)
      : { failed: "The session that asked is gone; nothing changed." };
    const ended = deps.asks.carried(ask.id, { at: Date.now(), ...end });
    tellAnswered(ended ?? ask);
  };

  /**
   * Whether `instanceId` is in Full Send now, as its row reads at this
   * moment: never a row a caller read before an await, which a mode filed
   * meanwhile (a mode control's receipt, a relaunch in it) has moved past.
   */
  const inFullSend = (instanceId: string): boolean =>
    deps.instance(instanceId)?.permissionMode === FULL_SEND;

  /** The step of its plan `actor` asks at, as its ask keeps it. */
  const stepNow = (actor: InstanceRow): Pick<AskRecord, "step"> => {
    const { step } = deps.askedAt(actor);
    return step ? { step } : {};
  };

  /**
   * Records `name(input)` from `actor` as the person's ask, with its
   * source's facts, and answers the words its session reads.
   */
  const record = (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    source: SourceFacts | undefined,
    toolUseId?: string
  ): string => {
    workGoesOn(actor);
    const ask: AskRecord = {
      id: newAskId(),
      instanceId: actor.id,
      state: "open",
      raisedAt: Date.now(),
      asked: {
        kind: "approve",
        tool: name,
        input,
        carry: { by: "hub", tool: name },
        ...(source ? { source } : {}),
      },
      ...stepNow(actor),
      ...(toolUseId ? { toolUseId } : {}),
    };
    deps.asks.add(ask);
    deps.park(askEnvelope(ask, actor));
    console.log(
      `[asks] ${actor.id} asks the person to approve ${name} (${ask.id})`
    );
    return askRecordedWords({ id: ask.id, link: askLink(ask) });
  };

  /**
   * `name(input)` from `actor`, decided on its session's mode with no await
   * between that read and the record: undefined when the session is in
   * Full Send now (approved: the caller runs it), else recorded as the
   * person's ask, answering the words its session reads. A mode filed
   * before this step is the one read here; one filed after it finds the
   * ask open and approves it ({@link fullSendFiled}). So an admin write of
   * a session in Full Send never waits on the person, however recently the
   * mode was set and whichever door the call came in by.
   */
  const put = async (
    actor: InstanceRow,
    name: string,
    input: Record<string, unknown>,
    toolUseId?: string
  ): Promise<string | undefined> => {
    const source = inFullSend(actor.id)
      ? undefined
      : await deps.sourceFacts(name, input);
    if (inFullSend(actor.id)) {
      const why =
        typeof input.reason === "string" ? `: ${input.reason.trim()}` : "";
      console.log(
        `[asks] ${actor.id} runs ${name}, approved by Full Send${why}`
      );
      return;
    }
    return record(actor, name, input, source, toolUseId);
  };

  /** Throws, in a sentence, when `replaces` names no open question of `actor`'s. */
  const replaceable = (actor: InstanceRow, replaces: string | undefined) => {
    if (replaces === undefined) {
      return;
    }
    const replacing = deps.asks.get(replaces);
    if (!(replacing?.instanceId === actor.id && replacing.state === "open")) {
      throw new Error(
        `${replaces} is no open question of yours, so nothing was asked. Your open questions are listed in open_items.`
      );
    }
  };

  /**
   * Records `actor`'s question, stamped with what it is about (its task, its
   * plan's step), and parks it: on every screen and push, or, from a
   * delegate whose parent takes its asks ({@link AsksDeps.parentFor}), with
   * that parent alone, which answers it or forwards it to the person
   * ({@link forward}). An open question of the same asker that it repeats
   * ({@link repeats}) is withdrawn, replaced by it. Answers its id and the
   * words its session reads; throws, in a sentence, when it can't be asked.
   */
  const question = (
    actor: InstanceRow,
    asked: AskedQuestion,
    toolUseId?: string,
    replaces?: string
  ): { id: string; words: string } => {
    const refusal = questionRefusal(asked);
    if (refusal) {
      throw new Error(refusal);
    }
    workGoesOn(actor);
    replaceable(actor, replaces);
    const questions = deps.shown.designs(actor, asked.questions);
    if (typeof questions === "string") {
      throw new Error(questions);
    }
    const at = deps.askedAt(actor);
    const replaced = deps.asks
      .openOf(actor.id)
      .filter((one) => one.id === replaces || repeats(one, asked));
    const replacedIds = replaced.map((one) => one.id);
    const stamped: AskedQuestion = {
      ...asked,
      questions,
      ...(asked.task === undefined && at.task ? { task: at.task } : {}),
      ...replacedBy(replaced),
    };
    // A question on an artifact's screen is the person's alone: it is
    // drawn on the screen it asks about, and only his press answers it.
    const parent = stamped.on ? undefined : deps.parentFor(actor);
    const ask: AskRecord = {
      id: newAskId(),
      instanceId: actor.id,
      state: "open",
      raisedAt: Date.now(),
      asked: stamped,
      ...(at.step ? { step: at.step } : {}),
      ...(parent ? { routedTo: "parent" as const } : {}),
      ...(toolUseId ? { toolUseId } : {}),
    };
    deps.asks.add(ask);
    deps.shown.hold(ask);
    // On his screens before the ones it replaces go, so what he had typed in
    // one of them is in it (`replaces`).
    deps.park(askEnvelope(ask, actor));
    for (const old of replaced) {
      withdraw(old, `replaced by its asker's newer question ${ask.id}`, {
        by: "asker",
        session: actor.id,
      });
    }
    console.log(
      `[asks] ${actor.id} asks ${parent?.id ?? "the person"} a question (${ask.id}); it replaces ${replacedIds.join(", ") || "none"}`
    );
    return {
      id: ask.id,
      words: `${askQuestionWords(askLink(ask), stamped, {
        id: ask.id,
        replaced: replacedIds,
        routed: parent !== undefined,
      })}${alsoOffWords(deps.alsoOff(ask))}`,
    };
  };

  /**
   * A stale ask ({@link AsksDeps.stale}) put to the person again, with
   * what its source holds now, and its session told; or told why it can't be.
   */
  const askAgain = async (
    ask: AskRecord,
    asked: Approve,
    asker: InstanceRow
  ) => {
    const { tool, input } = asked;
    let said: string;
    try {
      const bound = await deps.bind(asker, tool, input);
      const recorded = await put(asker, tool, bound);
      if (recorded === undefined) {
        const ran = await deps.run(tool, bound, asker);
        said =
          typeof ran === "string"
            ? `Full Send approved it again for what it holds now and the hub ran it; it is done. It said:\n\n${ran}`
            : `It can't be asked again: ${ran.response.detail}`;
      } else {
        said = `CawCo has asked the person again for what it holds now; the hub runs it once he approves. ${recorded}`;
      }
    } catch (error) {
      said = `It can't be asked again: ${error instanceof Error ? error.message : String(error)}`;
    }
    deps.word(ask.instanceId, said, noticeWords.askTold.moved);
  };

  /**
   * An answer to the hub's own ask `id`: taken once, off every screen, then
   * carried out. Throws when it was answered or withdrawn already; false
   * when `id` is no ask the hub owns.
   */
  const take = (
    id: string,
    result: PermissionResult,
    from: AnswerFrom
  ): boolean => {
    const asked = deps.asks.get(id)?.asked;
    if (!asked) {
      return false;
    }
    if (
      result.behavior === "allow" &&
      (asked.kind === "connect" || asked.kind === "browser")
    ) {
      throw new Error(ACT_ANSWERS[asked.kind]);
    }
    let kept: AskResult;
    if (asked.kind === "question") {
      kept = questionResult(asked, result);
      wholeAnswer(asked, kept);
    } else if (result.behavior === "allow") {
      const { remember, updatedPermissions } = result;
      kept = {
        behavior: "allow",
        ...(asked.kind === "permit" && remember ? { remember } : {}),
        ...(asked.kind === "permit" && updatedPermissions
          ? { updatedPermissions }
          : {}),
      };
    } else {
      kept = { behavior: "deny", message: result.message };
    }
    // Closed and told in one step: a hub that dies in it has the ask open
    // still, never an answer its session was not told.
    return deps.atomically(() => {
      const taken = deps.asks.answer(id, {
        at: Date.now(),
        by: { ...from, behavior: result.behavior },
        result: kept,
      });
      if (!taken) {
        return false;
      }
      if (taken.kind === "closed") {
        throw new Error(askClosedWords(taken.ask));
      }
      deps.settle(id, { answer: { ...from, behavior: result.behavior } });
      // A question runs nothing, nor does a permit, whose session makes the
      // call itself: either is told the answer.
      if (taken.ask.asked.kind === "approve") {
        detach(carryOut(taken.ask, taken.ask.asked), `ask ${id}`);
      } else {
        tellAnswered(taken.ask);
      }
      return true;
    });
  };

  /**
   * An open ask withdrawn, by the hub unless `by` names its asker or
   * another session of its project, and taken off every screen. False when
   * it was not open.
   */
  const withdraw = (
    ask: AskRecord,
    why: string,
    by?: { by: AskWithdrawnBy; session?: string },
    untold?: boolean
  ): boolean => {
    if (!deps.asks.withdraw(ask.id, Date.now(), why, by)) {
      return false;
    }
    console.log(
      `[asks] ${named(ask)} (${ask.id}) withdrawn by ${by?.session ?? "the hub"}: ${why}`
    );
    deps.settle(ask.id, {
      cut: { by: by?.by ?? "hub", why, ...(untold ? { untold } : {}) },
    });
    return true;
  };

  /**
   * The ask `id` its own asker takes back: open, and one it put itself (a
   * question, a sign-in, a take-over). Throws, in a sentence, for any other.
   */
  const openOwn = (actor: InstanceRow, id: string): AskRecord => {
    const ask = deps.asks.get(id);
    if (ask?.asked.kind !== "connect" && ask?.asked.kind !== "browser") {
      return openQuestion(id);
    }
    if (ask.instanceId === actor.id && ask.state !== "open") {
      throw new Error(askClosedWords(ask));
    }
    return ask;
  };

  /**
   * The answer to `kept`, a prompt its process still holds, as that process
   * is given it: given while its machine was away, its message still at the
   * hub. Undefined when the ask waits, or its answer has gone as a message.
   */
  const stillHeld = (
    kept: AskRecord,
    prompt: ArrivingAsk
  ): ArrivedPrompt | undefined => {
    const send = answerSend(kept.id);
    if (!(kept.answer && deps.answerKept(send))) {
      return;
    }
    const { result } = kept.answer;
    return {
      kind: "answered",
      send,
      result:
        result.behavior === "allow" ? grantedResult(kept, prompt) : result,
    };
  };

  /** The asks of kind `kind` that wait on the person or on what their act led to, `instanceId`'s alone when given. */
  const standing = (kind: AskedAct["kind"], instanceId?: string): AskRecord[] =>
    [
      ...(instanceId === undefined
        ? deps.asks.open()
        : deps.asks.openOf(instanceId)),
      ...deps.asks.underWay(instanceId),
    ].filter((ask) => ask.asked.kind === kind);

  /** Throws, in a sentence, when `actor` has an ask of kind `kind` standing: a session has one at a time. */
  const oneAtATime = (actor: InstanceRow, kind: AskedAct["kind"]): void => {
    const [ask] = standing(kind, actor.id);
    if (ask) {
      throw new Error(
        `This session already has a ${kind} ask with the person, ${askLink(ask)} (request ${ask.id}); its answer arrives as a message.${ask.state === "open" ? " To ask for something else, withdraw it first with question_close." : ""}`
      );
    }
  };

  /** What the act `id` was answered by came to: recorded once, and its session told while it may still act. False when nothing of it was under way. */
  const outcome = (
    id: string,
    end: { said: string } | { failed: string }
  ): boolean =>
    deps.atomically(() => {
      const ended = deps.asks.carried(id, { at: Date.now(), ...end });
      if (!ended) {
        return false;
      }
      if (!overWhy(ended.instanceId)) {
        tellAnswered(ended);
      }
      return true;
    });

  /** Whether `ask` is a question `asker`'s session may close: one it asked, open. */
  const openQuestion = (id: string): AskRecord & { asked: AskedQuestion } => {
    const ask = deps.asks.get(id);
    if (ask?.asked.kind !== "question") {
      throw new Error(
        `${id} is no question to the person; questions are named by their request id (ask_…) in open_items.`
      );
    }
    if (ask.state !== "open") {
      throw new Error(askClosedWords(ask));
    }
    return { ...ask, asked: ask.asked };
  };

  return {
    /**
     * Records `name(input)` from `actor` as the person's ask and answers what
     * the call says at once: recorded, and how the answer reaches it. The
     * ask carries the tool call it gates (`toolUseId`, Claude Code's
     * `_meta`), so it is drawn and answered in its session. An admin write without a reason is refused before
     * anything is recorded ({@link askRefusal}); one with a reason is
     * recorded with its source's facts. Undefined for a session in Full
     * Send: approved at once, it runs now.
     */
    async ask(
      actor: InstanceRow,
      name: string,
      input: Record<string, unknown>,
      toolUseId?: string
    ): Promise<string | undefined> {
      const refusal = askRefusal(name, input);
      if (refusal) {
        throw new Error(refusal);
      }
      return await put(actor, name, input, toolUseId);
    },

    oneAtATime,
    outcome,
    standing,

    /**
     * Records the sign-in or take-over `actor` asks the person for, parks
     * its card, and answers the words its session reads: nothing waits, and
     * the answer reaches it as every ask's does.
     */
    act(actor: InstanceRow, asked: AskedAct, toolUseId?: string): string {
      workGoesOn(actor);
      oneAtATime(actor, asked.kind);
      const ask: AskRecord = {
        id: newAskId(),
        instanceId: actor.id,
        state: "open",
        raisedAt: Date.now(),
        asked,
        ...stepNow(actor),
        ...(toolUseId ? { toolUseId } : {}),
      };
      deps.asks.add(ask);
      deps.park(askEnvelope(ask, actor));
      console.log(
        `[asks] ${actor.id} asks the person for ${named(ask)} (${ask.id})`
      );
      const told = { id: ask.id, link: askLink(ask) };
      return asked.kind === "connect"
        ? connectAskedWords(told, asked.connect.server)
        : browserAskedWords(told);
    },

    /**
     * The person did what the sign-in or take-over `id` asked: it leaves
     * every screen, and its session is told once {@link outcome} says what
     * came of it. A take-over's `holds` is the browser they hold for it.
     * False when it was not open.
     */
    acted(id: string, holds?: AskedBrowser["taken"]): boolean {
      return deps.atomically(() => {
        const taken = deps.asks.answer(id, {
          at: Date.now(),
          by: { via: "page", behavior: "allow" },
          result: { behavior: "allow" },
          ...(holds ? { holds } : {}),
        });
        if (taken?.kind !== "answered") {
          return false;
        }
        console.log(`[asks] ${named(taken.ask)} (${id}): the person did it`);
        deps.settle(id, { acted: true });
        return true;
      });
    },

    /**
     * The person's answer, when `id` is an ask the hub owns: taken once, off
     * every screen, then carried out. Throws when it was answered or
     * withdrawn already; false for every other ask.
     */
    answer(id: string, result: PermissionResult, from: AnswerFrom): boolean {
      return take(id, result, from);
    },

    /**
     * `instanceId`'s permission mode was filed (a mode control's receipt,
     * its harness's own word, a start or relaunch in it): when its row reads
     * Full Send, every approval it has open is approved by Full Send and
     * carried out, as one it asks from now on runs at once ({@link put}). A
     * question stays the person's, a harness's form among them, and so does
     * a permit for one, a sign-in and a take-over.
     */
    fullSendFiled(instanceId: string): void {
      if (!inFullSend(instanceId)) {
        return;
      }
      for (const ask of deps.asks.openOf(instanceId)) {
        const { asked } = ask;
        // The person's own: a question, and what only their act answers.
        if (
          !(asked.kind === "approve" || asked.kind === "permit") ||
          (asked.kind === "permit" && asked.tool === ASK_USER_QUESTION)
        ) {
          continue;
        }
        console.log(
          `[asks] ${instanceId} is in Full Send: its open ${asked.tool} (${ask.id}) is approved by Full Send`
        );
        try {
          take(ask.id, { behavior: "allow" }, FULL_SEND_ANSWER);
        } catch (error) {
          // Answered by the person in the same moment: theirs stands.
          console.log(
            `[asks] ${ask.id} was not approved by Full Send: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    },

    /**
     * A harness's permission prompt or form that no longer holds its
     * session's turn (the person is not on its chat, or its process went),
     * kept as the hub's own ask under the same request id, so the same card
     * stays on every screen and push: a prompt as a permit, a form as the
     * hub's question. Its answer reaches the session as the person's act and
     * wakes it (the owner's pick on cold-wakes, 2026-11-23: "The hub keeps
     * it"; never a wake to ask it again). The prompt's own frame is
     * replaced, not settled; one routed to its session's parent stays routed
     * there. False for a form in no shape a card reads, which stays its
     * process's, and for a session whose work is over, which keeps none.
     */
    keep(prompt: ArrivingAsk, asker: InstanceRow): boolean {
      const { raisedAt, routedTo, step, toolUseId } = prompt.payload;
      const asked = keptAsk(prompt);
      if (!asked || overWhy(asker.id)) {
        return false;
      }
      const ask: AskRecord = {
        id: prompt.requestId ?? newAskId(),
        instanceId: asker.id,
        state: "open",
        raisedAt: raisedAt ?? Date.now(),
        asked,
        ...(routedTo === "parent" ? { routedTo } : {}),
        ...(step ? { step } : {}),
        ...(toolUseId ? { toolUseId } : {}),
      };
      deps.asks.add(ask);
      deps.park(askEnvelope(ask, asker));
      console.log(
        `[asks] ${asker.id}'s ${asked.kind === "question" ? "form" : `${asked.tool} prompt`} (${ask.id}) waits as the hub's own ask: it holds no turn`
      );
      return true;
    },

    /**
     * A prompt from `asker`'s harness that an ask already kept answers for;
     * undefined for a new one, which parks:
     *
     * - answered while its machine was away, the answer's message not gone
     *   yet: the answer is given to it where it stands ({@link stillHeld});
     * - kept itself, its process never having heard so (its machine was
     *   away as it was refused): refused again in the same words;
     * - a call the person approved, or a form they answered: its grant
     *   spent, it is allowed once;
     * - a call or form still open: it is not asked twice, so it is refused
     *   in the open ask's words. With the person on its chat (`here`) the
     *   live prompt takes the open ask's place, which is withdrawn, so their
     *   answer runs it where it stands.
     */
    arrived(
      asker: InstanceRow,
      prompt: ArrivingAsk,
      here: boolean
    ): ArrivedPrompt | undefined {
      const subagent = prompt.payload.subagent !== undefined;
      const kept = deps.asks.get(prompt.requestId ?? "");
      // Answered, taken back and asked again under an id of its own.
      const again = kept?.state === "withdrawn";
      if (kept && !again) {
        const answered = stillHeld(kept, prompt);
        return (
          answered ?? { kind: "waits", words: waitingWords(kept, subagent) }
        );
      }
      const asked = keptAsk(prompt);
      if (!asked) {
        return;
      }
      const same = (ask: AskRecord): boolean => samePrompt(ask.asked, asked);
      const grant = deps.asks.grant(asker.id, same, Date.now());
      if (grant) {
        console.log(
          `[asks] ${asker.id} makes ${prompt.payload.toolName} again: allowed once by ${grant.id}`
        );
        return { kind: "granted", result: grantedResult(grant, prompt) };
      }
      const open = deps.asks.openOf(asker.id).find(same);
      if (!open) {
        return;
      }
      if (here && !(open.routedTo || again)) {
        withdraw(open, ASKED_AGAIN_WHY);
        return;
      }
      console.log(
        `[asks] ${asker.id} makes ${prompt.payload.toolName} again while ${open.id} waits: not asked twice`
      );
      return { kind: "waits", words: waitingWords(open, subagent) };
    },

    /** Whether ask `id` was a harness's own prompt, kept under its request id ({@link keep}). */
    ofPrompt: (id: string): boolean => !ASK_ID.test(id),

    /** The answer to prompt `id` was given to the process that held it: its grant is spent. */
    given(id: string): void {
      const ask = deps.asks.get(id);
      if (ask) {
        deps.asks.grant(ask.instanceId, (one) => one.id === id, Date.now());
      }
    },

    /** Prompt `id` was answered on its machine, which was away as the person answered it here: their answer ends, as nothing waits on it. */
    closedThere(id: string): void {
      if (deps.asks.get(id)?.answer) {
        deps.answerClosed(answerSend(id));
      }
    },

    /**
     * Whether the person may take back their answer to `id` while its message
     * waits: a question's or a prompt's, whose answer has run nothing. An
     * approved call the hub ran, a sign-in and a take-over are done.
     */
    reopens(id: string): boolean {
      const ask = deps.asks.get(id);
      return (
        ask?.state === "answered" &&
        (ask.asked.kind === "question" || ask.asked.kind === "permit") &&
        !(ask.used || ask.lapsed) &&
        ask.answer?.by.via !== FULL_SEND_ANSWER.via
      );
    },

    /**
     * The person took back their answer to `id` before its session had it:
     * the question stands again, theirs, under an id of its own, as every
     * screen has put the answered one away.
     */
    takenBack(id: string): void {
      const was = deps.asks.takeBack(id, Date.now(), ANSWER_TAKEN_BACK);
      const asker = was && deps.instance(was.instanceId);
      if (!(was && asker)) {
        return;
      }
      const ask: AskRecord = {
        id: newAskId(),
        instanceId: was.instanceId,
        state: "open",
        raisedAt: was.raisedAt,
        asked: was.asked,
        ...(was.step ? { step: was.step } : {}),
        ...(was.toolUseId ? { toolUseId: was.toolUseId } : {}),
      };
      deps.asks.add(ask);
      deps.shown.hold(ask);
      deps.park(askEnvelope(ask, asker));
      console.log(
        `[asks] ${asker.id}'s ${named(ask)} (${id}) is asked again as ${ask.id}: the person took back their answer`
      );
    },

    /** What the process of the prompt kept as `id` is told of it ({@link keep}); undefined when none is. */
    waitsWords(id: string): string | undefined {
      const ask = deps.asks.get(id);
      return (
        ask &&
        waitingWords(
          ask,
          "subagent" in ask.asked && ask.asked.subagent !== undefined
        )
      );
    },

    /**
     * As the hub comes back: an approved call it was running when it went
     * is told to its session as cut short and never run again, the open
     * asks of sessions that ended meanwhile are withdrawn, as is one left
     * open past its work item's end, with no word to anyone, and so is every
     * open ask whose row does not read as one (migration 0408's
     * `record_unread`): nothing of it can be shown, answered or run, so its
     * session, while it may still act, is told to ask again.
     */
    boot(): void {
      for (const unread of deps.asks.openUnread()) {
        if (!deps.asks.withdrawUnread(unread.id, Date.now())) {
          continue;
        }
        console.log(
          `[asks] ${unread.id} of ${unread.instanceId} does not read: withdrawn unanswered`
        );
        if (!overWhy(unread.instanceId)) {
          deps.word(
            unread.instanceId,
            askUnreadWords(unread.id),
            noticeWords.askTold.unread
          );
        }
      }
      for (const ask of deps.asks.underWay()) {
        // A sign-in or a take-over goes on: its machine says how it ends.
        if (ask.asked.kind !== "approve") {
          continue;
        }
        const ended = deps.asks.carried(ask.id, {
          at: Date.now(),
          failed: HUB_RESTARTED,
        });
        console.log(
          `[asks] ${named(ask)} (${ask.id}) was running when the hub went; not run again`
        );
        tellAnswered(ended ?? ask);
      }
      for (const ask of deps.asks.open()) {
        const why = overWhy(ask.instanceId);
        if (why) {
          // Its item ended long ago: nobody is waiting to hear of this.
          withdraw(ask, why, undefined, why === ITEM_ENDED_WHY);
        }
      }
    },

    /**
     * A turn of `instanceId` ended with its result: every grant whose
     * answer that turn read lapses unspent. The turn that reads an answer is
     * the one running when its send is read: the turn the answer started in
     * a session at rest, or the running turn it reached at its next step. A
     * turn its process's end cut, or its account's limit refused, goes on
     * in the next process, and the grant with it. A grant whose answer is
     * still unread (owed to a process not yet up, or to the turn after)
     * stays. A permit's message's line in the person's transcript says it
     * lapsed, unless Full Send gave it, where the call runs unasked; the
     * session is not told, and the call asks the person again.
     */
    turnEnded(instanceId: string): void {
      const lapsed = deps.asks.lapse(
        instanceId,
        (ask) => deps.answerRead(answerSend(ask.id)),
        Date.now()
      );
      for (const ask of lapsed) {
        console.log(
          `[asks] ${named(ask)} (${ask.id}) lapsed unspent as ${instanceId}'s turn ended`
        );
        if (
          ask.asked.kind !== "permit" ||
          ask.answer?.by.via === FULL_SEND_ANSWER.via
        ) {
          continue;
        }
        deps.reline(
          answerSend(ask.id),
          noticeWords.askAnswered[askOutcome(ask)]
        );
      }
    },

    /**
     * `instanceId`'s open asks withdrawn when its work item ended or it
     * ended for good (stopped, its workspace archived, stranded, or gone);
     * kept through anything
     * else: its process ending, a restart, a finished turn. A sign-in no
     * session is left to take ends with it; a browser the person holds
     * stays theirs until they hand it back.
     */
    withdrawEnded(instanceId: string): void {
      const open = deps.asks.openOf(instanceId);
      const connecting = deps.asks
        .underWay(instanceId)
        .filter((ask) => ask.asked.kind === "connect");
      if (open.length + connecting.length === 0) {
        return;
      }
      const why = overWhy(instanceId);
      if (!why) {
        return;
      }
      for (const ask of open) {
        withdraw(ask, why);
      }
      for (const ask of connecting) {
        outcome(ask.id, { failed: why });
      }
    },

    /**
     * The question an agent's reply on a pin carries (`comment_reply`'s
     * `question`), asked as `actor`'s ({@link question}): its id, and the
     * words its session reads.
     */
    pinQuestion(
      actor: InstanceRow,
      asked: AskedQuestion
    ): { id: string; words: string } {
      return question(actor, asked);
    },

    /**
     * The questions `actor` asks on elements of an artifact's screen
     * (`artifact_ask`, its `on`), asked as `actor`'s ({@link question}) of
     * the person alone, never its parent: its id, and the words its
     * session reads.
     */
    elementQuestion(
      actor: InstanceRow,
      asked: AskedQuestion
    ): { id: string; words: string } {
      return question(actor, asked);
    },

    /**
     * The question a Pick in `actor`'s reply asks (block-picks.ts), asked
     * as `actor`'s ({@link question}), in place of `replaces`, its Pick's
     * open question that it rewords: its id, and the words its session reads.
     */
    blockQuestion(
      actor: InstanceRow,
      asked: AskedQuestion,
      replaces?: string
    ): { id: string; words: string } {
      return question(actor, asked, undefined, replaces);
    },

    /**
     * The pin question `id` stands on moved: the person's reply there
     * answers it in his words, his resolve dismisses it, and its asker's
     * resolve withdraws it. Nothing for one no longer open.
     */
    pinAnswered(
      id: string,
      by: { reply: string } | { resolved: "person" | "agent" }
    ): void {
      const ask = deps.asks.get(id);
      if (ask?.state !== "open" || ask.asked.kind !== "question") {
        return;
      }
      if ("reply" in by) {
        const answers = Object.fromEntries(
          ask.asked.questions.map((one) => [one.question, by.reply])
        );
        take(
          id,
          { behavior: "allow", updatedInput: { answers } },
          { via: "page" }
        );
      } else if (by.resolved === "person") {
        take(id, { behavior: "deny", message: PIN_RESOLVED }, { via: "page" });
      } else {
        withdraw(ask, "its asker resolved the pin it stood on", {
          by: "asker",
          session: ask.instanceId,
        });
      }
    },

    /** `actor` takes back its own open question, sign-in or take-over `id`, saying why: off every screen, waiting on no one. */
    withdrawOwn(actor: InstanceRow, id: string, why: string): string {
      const ask = openOwn(actor, id);
      if (ask.instanceId !== actor.id) {
        throw new Error(
          `${id} is another session's question. To close it as overtaken, give the evidence: the task or to-do it held closed or ticked, or a newer question on the same thing.`
        );
      }
      withdraw(ask, why, { by: "asker", session: actor.id });
      return `Withdrew ${askLink(ask)}: it no longer waits on anyone.`;
    },

    /**
     * `closer`, a session of the asker's project, closes question `id` as
     * overtaken, the evidence `why` checked by its caller (ask-closes.ts):
     * off every screen, and its asker told in a quiet note its next turn
     * reads.
     */
    overtaken(
      closer: InstanceRow,
      closerName: string,
      id: string,
      why: string
    ) {
      const ask = openQuestion(id);
      withdraw(ask, `overtaken: ${why}`, { by: "session", session: closer.id });
      if (ask.instanceId !== closer.id) {
        deps.note(
          ask.instanceId,
          askOvertakenText(ask, closerName, why),
          noticeWords.askTold.overtaken
        );
      }
      return `Closed ${askLink(ask)} as overtaken: it no longer waits on the person, and its asker reads why at its next turn.`;
    },

    /**
     * The person's words elsewhere, quoted by `recorder` (`name`) and checked
     * by its caller (ask-closes.ts), answer question `id`: `answers` keyed by
     * each question's text, an option's label or his words. It leaves every
     * screen, and its asker hears his answer with his quote, as an answer on
     * its card reaches it.
     */
    answerInWords(
      id: string,
      answers: Record<string, string>,
      from: { name: string; quote: string }
    ): string {
      const ask = openQuestion(id);
      const asked = new Set(ask.asked.questions.map((one) => one.question));
      const stray = Object.keys(answers).filter((key) => !asked.has(key));
      const missing = [...asked].filter((key) => !(key in answers));
      if (stray.length > 0 || missing.length > 0) {
        throw new Error(
          `Answers are keyed by each question's exact text: ${[...asked].map((one) => `"${one}"`).join(", ")}${stray.length > 0 ? `; not a question of it: ${stray.map((one) => `"${one}"`).join(", ")}` : ""}. Nothing was recorded.`
        );
      }
      take(
        id,
        { behavior: "allow", updatedInput: { answers } },
        { via: "words", name: from.name, quote: from.quote }
      );
      return `Recorded his answer to ${askLink(ask)} from his words; its asker hears it as his answer, with your quote.`;
    },

    /** `ask`, bound to the calling session (none for a listing). */
    tools(actor: InstanceRow | undefined, toolUseId?: string) {
      return [
        ASK_DEFINITION.run(async ({ replaces, ...given }) => {
          if (!actor) {
            throw new Error("Discovery cannot execute tools");
          }
          const asked = questionInput(given);
          const unread = await deps.shown.unread(actor, asked.questions);
          if (unread) {
            throw new Error(unread);
          }
          return question(
            actor,
            { kind: "question", ...asked },
            toolUseId,
            replaces
          ).words;
        }),
      ];
    },
  };
};

export type Asks = ReturnType<typeof createAsks>;
