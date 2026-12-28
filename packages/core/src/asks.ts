/**
 * The ask: one record the hub owns of what a session asked the person, who
 * answered, and what the hub did with the answer. The asking call answers
 * at once ({@link askRecordedWords}); nothing on the session's side waits.
 * The answer reaches the session as one send under {@link ASK_ORIGIN}, owed
 * until delivered, so neither an agent, gateway or hub restart nor the
 * session being at rest loses it.
 *
 * An `approve` ask is a CawCo call the hub runs itself on yes, once, with
 * the arguments the person was shown (hub asks.ts): an `admin_*_write`,
 * `project_settings`, opening a relay, installing a build. A `question` is
 * the session's own `ask` call: questions in the card's shape
 * (core ask-card.ts), and whether its work waits on the answer. A `permit` is
 * a harness's own permission prompt that waits on the person while its
 * session goes on: the call was refused as it was asked, since they were not
 * on its chat (hub ask-routing.ts `releaseTurns`), or its process went first.
 * The hub keeps it, and on yes grants that exact call once, for the session
 * to make again in the turn the answer reaches it in; the turn ending
 * without it lapses the grant (hub asks.ts `turnEnded`). A harness's form
 * kept so is a `question` ({@link QUESTION_ASKED} `form`), its answers
 * granted to the same form once in the same way.
 *
 * A `connect` ask (hub connect-asks.ts) and a `browser` ask (hub
 * browser-tools.ts) are answered by what the person does past their card: a
 * sign-in, a take-over. That act answers the ask and starts what it
 * carries, as an approval starts its call; the outcome ends it and is what
 * the session is told: what the session holds of the server's tools, or the
 * browser handed back.
 */
import { z } from "zod";
import type { BrowserAskFrame, ConnectAskFrame } from "./act-asks";
import { CARD_QUESTION, CARD_WAITS } from "./ask-card";
import { saidWithNames } from "./attachments";
import { canonicalJson } from "./canonical-json";
import { ASKED_ON } from "./element-asks";
import { everyOf } from "./every-of";
import { markerTag, readMarkerTag } from "./injected";
import { answerShare } from "./prompt-budget";
import { plainReferences } from "./reference-faces";
import { sessionLink } from "./references";
import type { UserAnswers } from "./session-messages";
import { STANDING_GRANT } from "./standing-grants";
import { askLinkWords } from "./words/ask-link";
import { UNDER, underItem } from "./words/comment-lines";
import { connectAnsweredWords } from "./words/connect-lines";
import { commentParts } from "./words-with-files";

export type AskState = "open" | "answered" | "withdrawn";

const SOURCE_FACTS = z.object({
  at: z.string(),
  since: z.string().optional(),
  stars: z.number().optional(),
  unknown: z.string().optional(),
  weeklyDownloads: z.number().optional(),
  skill: z
    .object({
      description: z.string(),
      files: z.array(z.object({ hash: z.string(), path: z.string() })),
      hash: z.string(),
      name: z.string(),
    })
    .optional(),
}) satisfies z.ZodType<SourceFacts>;

/** Who runs an approved call: the hub, as the asker, through admin-tools `run`. */
const CARRY = z.object({ by: z.literal("hub"), tool: z.string() });

/**
 * What an `approve` ask asks: the CawCo call the hub runs on yes, by the
 * tool's own name and the input the card shows, and what its source is (an
 * install's or a link's, hub source-facts.ts) as read when it was asked.
 */
const APPROVE_ASKED = z.object({
  tool: z.string(),
  input: z.record(z.string(), z.unknown()),
  carry: CARRY,
  source: SOURCE_FACTS.optional(),
});
const APPROVE = APPROVE_ASKED.extend({ kind: z.literal("approve") });

/**
 * What a `permit` ask asks: the tool call a session's harness asked about,
 * by the harness's own tool name and input, with what its card's "Always
 * allow" would save (`grants`) and the harness's own updates that save it
 * (core `PermissionRequestFrame.grants` and `suggestions`), and the subagent
 * that made it (`subagent`).
 * Approved, it is granted once ({@link sameCall}); nothing runs until the
 * session makes the call again, in the turn that reads the answer.
 */
const PERMIT_ASKED = z.object({
  tool: z.string(),
  input: z.record(z.string(), z.unknown()),
  suggestions: z.array(z.unknown()).optional(),
  grants: z.array(STANDING_GRANT).optional(),
  subagent: z.string().optional(),
  /** Its tool says it may destroy something (`PermissionRequestFrame.destructive`), kept as the prompt said it. */
  destructive: z.literal(true).optional(),
});
const PERMIT = PERMIT_ASKED.extend({ kind: z.literal("permit") });
export type AskedPermit = z.infer<typeof PERMIT>;

/** What a `connect` ask asks: its card (core act-asks.ts `ConnectAskFrame`), whole. */
const CONNECT_ASKED = z.object({
  connect: z.object({
    access: z.enum(["read", "write"]).nullable(),
    again: z.boolean(),
    reason: z.string(),
    server: z.string(),
    url: z.string(),
  }) satisfies z.ZodType<ConnectAskFrame>,
});
const CONNECT = CONNECT_ASKED.extend({ kind: z.literal("connect") });
export type AskedConnect = z.infer<typeof CONNECT>;

const SHARED_BROWSER_KEY = z.union([
  z.templateLiteral(["project:", z.string()]),
  z.templateLiteral(["machine:", z.string()]),
]);
const BROWSER_KEY = z.union([
  ...SHARED_BROWSER_KEY.options,
  z.templateLiteral(["agent:", z.string()]),
  z.templateLiteral(["signin:", z.string()]),
]);
export const SIGN_IN_SHARE = z.enum(["agent", "project", "everyone"]);

/**
 * What a `browser` ask asks: its card (core act-asks.ts `BrowserAskFrame`),
 * whole, and the page it is pinned to, which no screen is sent.
 */
const BROWSER_ASKED = z.object({
  browser: z.object({
    artifactId: z.string(),
    key: SHARED_BROWSER_KEY,
    machineId: z.string(),
    origin: z.string(),
    reason: z.string(),
    share: z
      .object({ share: SIGN_IN_SHARE, why: z.string().optional() })
      .optional(),
    site: z.string().optional(),
  }) satisfies z.ZodType<BrowserAskFrame>,
  targetId: z.string(),
});
/**
 * `pinned`: the browser that page is open in, when it is the session's own
 * and not the one it shares. `taken`, once the person took it: the browser
 * they hold for it, which a sign-in's keeper decides, and that keeper.
 */
const BROWSER = BROWSER_ASKED.extend({
  kind: z.literal("browser"),
  pinned: BROWSER_KEY.optional(),
  taken: z
    .object({ key: BROWSER_KEY, share: SIGN_IN_SHARE.optional() })
    .optional(),
});
export type AskedBrowser = z.infer<typeof BROWSER>;

/** The tools whose `description` only words the call: a shell command's, and Codex's reason for a patch. */
const DESCRIBED: ReadonlySet<string> = new Set(["bash", "apply_patch"]);

/**
 * Whether two tool calls are the same call, as a permit's grant matches the
 * one its session makes again: the same tool with the same input, but for
 * what the model words afresh each time and runs nothing: the `description`
 * of {@link DESCRIBED}, and the `toolSummary` Antigravity has on any call.
 */
export const sameCall = (
  a: { tool: string; input: Record<string, unknown> },
  b: { tool: string; input: Record<string, unknown> }
): boolean => a.tool === b.tool && callKey(a) === callKey(b);

const callKey = ({
  tool,
  input,
}: {
  tool: string;
  input: Record<string, unknown>;
}): string => {
  const { toolSummary: _summary, ...call } = input;
  if (!DESCRIBED.has(tool.toLowerCase())) {
    return canonicalJson(call);
  }
  const { description: _description, ...runs } = call;
  return canonicalJson(runs);
};

/** A question's answers, keyed by question text (core harness.ts `UserAnswers`). */
const UserAnswersShape = z.record(
  z.string(),
  z.union([z.string(), z.array(z.string())])
);

/**
 * What a `question` ask asks: its questions in the card's shape (core
 * ask-card.ts), what waits on the answer, and what changed since the
 * person left. `blocks` is whether something is stopped until the answer
 * (ask-card.ts `stops`), kept beside it so the hub's order and its answer's
 * words read one fact. A row stored before 2026-12-25 says what waits in
 * `waiting` (what was paused) or `meanwhile` (what went ahead), read as
 * `waits` by ask-card.ts `waitsOf`; nothing writes them now. Either way the
 * asking call answers at once.
 */
const QUESTION_ASKED = z.object({
  questions: z.array(CARD_QUESTION).min(1),
  blocks: z.boolean(),
  waits: CARD_WAITS.optional(),
  /** What he asked for and what changed or surprised the asker since, written as it asked. */
  since: z.string().optional(),
  waiting: z.string().optional(),
  meanwhile: z.string().optional(),
  /**
   * The task it is about, by handle (`tsk-12`), in its asker's project: the
   * asker's own attempt's task unless it named another; its open asks
   * name it (hub open-asks.ts, open-items.ts).
   */
  task: z.string().optional(),
  /**
   * The pin it stands on: an agent's reply in a pin's thread that needs the
   * person's choice (`comment_reply`'s `question`). His reply in that
   * thread answers it in his words; his resolve dismisses it.
   */
  pin: z
    .object({ artifact: z.string(), id: z.string(), number: z.number() })
    .optional(),
  /**
   * The block it stands in: a Pick an agent drew in its reply (core
   * inline-blocks.ts `pickQuestion`, hub block-picks.ts), by the block's
   * name, the Pick's id, and the uuid of the reply that drew it. His press
   * on an option answers it, as an answer anywhere else does. `shows`: the
   * designs that block previews beside it, by id.
   */
  block: z
    .object({
      name: z.string(),
      pick: z.string(),
      at: z.string(),
      shows: z.array(z.string()).optional(),
    })
    .optional(),
  /**
   * The artifact it asks about and each question's element on its screen
   * (`artifact_ask`, element-asks.ts): drawn on the artifact's live
   * preview, and answered only by the person's own press there.
   */
  on: ASKED_ON.optional(),
  /** The asker's earlier questions this one replaced, by id: what the person had typed in one is in this one. */
  replaces: z.array(z.string()).optional(),
  /**
   * A harness's own form (an MCP server's elicitation, a plugin's) that the
   * hub keeps: the call that asked was refused or cut, and its answers go
   * once to the same form when the session makes that call again.
   */
  form: z.literal(true).optional(),
  /** The subagent whose call asked that form (core `PermissionRequestFrame.subagent`). */
  subagent: z.string().optional(),
});
const QUESTION = QUESTION_ASKED.extend({ kind: z.literal("question") });
export type AskedQuestion = z.infer<typeof QUESTION>;

/** What a question is asked with: `ask`'s input, or `comment_reply`'s `question`. */
export type QuestionInput = Pick<
  AskedQuestion,
  "blocks" | "questions" | "since" | "task" | "waits"
>;

/** How an answer was given on a dashboard page: a press (a click, a tap) or the keyboard. */
export const ANSWER_ACTS = ["press", "key"] as const;

const ANSWER_BY = z.object({
  act: z.enum(ANSWER_ACTS).optional(),
  behavior: z.enum(["allow", "deny"]).optional(),
  client: z.string().optional(),
  name: z.string().optional(),
  quote: z.string().optional(),
  via: z.enum(["page", "app", "session", "harness", "fullSend", "words"]),
}) satisfies z.ZodType<AskAnswer>;

/**
 * Who withdrew an ask: the hub (its session ended, a prompt asked again),
 * its asker (taken back, or replaced by its newer ask), or another session
 * of its project, with evidence that the work it held was overtaken.
 */
const WITHDRAWN_BY = z.enum(["hub", "asker", "session"]);
export type AskWithdrawnBy = z.infer<typeof WITHDRAWN_BY>;

const RESULT = z.discriminatedUnion("behavior", [
  /**
   * `answers`: a question's, keyed by the question's text. The rest is a
   * permit's "Always allow", handed to the harness with the granted call
   * (core session-messages.ts `PermissionResult`).
   */
  z.object({
    behavior: z.literal("allow"),
    answers: UserAnswersShape.optional(),
    remember: z.boolean().optional(),
    updatedPermissions: z.array(z.unknown()).optional(),
  }),
  z.object({ behavior: z.literal("deny"), message: z.string() }),
]);
export type AskResult = z.infer<typeof RESULT>;

/**
 * What each kind of ask is, as its row's `kind` column holds it (hub
 * db/asks.ts); a connect or browser ask is written as {@link ACT_KEPT}, its
 * column null.
 */
export const ASK_KINDS = [
  "approve",
  "question",
  "permit",
  "connect",
  "browser",
] as const;
export type AskKind = (typeof ASK_KINDS)[number];

/**
 * The kinds an answer that allows starts something for, whose end is what
 * the session is told: an approved call, a sign-in's tools reaching the
 * session, a browser in the person's hands.
 */
export const carries = (kind: AskKind): boolean =>
  kind === "approve" || kind === "connect" || kind === "browser";

/**
 * A question that was off the person's list while what it asks about was
 * being changed (core changing.ts), back on it: when, from which he has
 * waited on it since, and what is said first of it.
 */
const BACK = z.object({ at: z.number(), said: z.string() });

/**
 * An ask as the hub reads it, its row's columns and its kept record
 * ({@link ASK_KEPT}) put together (hub db/asks.ts), beside the asker's id,
 * its state and when it was raised.
 */
const ASK_RECORD = z.object({
  back: BACK.optional(),
  /** The step of its asker's plan it was asked at, by id (core plan.ts `stepAt`), whatever its kind; none when it was at work on none. */
  step: z.string().optional(),
  /** The tool call the card is drawn at. */
  toolUseId: z.string().optional(),
  asked: z.discriminatedUnion("kind", [
    APPROVE,
    QUESTION,
    PERMIT,
    CONNECT,
    BROWSER,
  ]),
  /**
   * A permit whose prompt the hub routed to its session's parent (server.ts
   * `deliverDelegateAsk`): kept so, it stays that parent's to answer and off
   * the person's screens and push until the parent's process goes or it
   * reads nothing (ask-routing.ts `escalateRoutedAsks`, `releaseTurns`).
   */
  routedTo: z.literal("parent").optional(),
  answer: z
    .object({ at: z.number(), by: ANSWER_BY, result: RESULT })
    .optional(),
  /** What the answer started ({@link carries}), in the answer's own write: an approved call, so it runs at most once; or what the person's act led to. */
  carried: z
    .object({
      startedAt: z.number(),
      endedAt: z.number().optional(),
      said: z.string().optional(),
      failed: z.string().optional(),
    })
    .optional(),
  withdrawn: z
    .object({
      at: z.number(),
      by: WITHDRAWN_BY,
      /** The session that closed it, when another than the hub. */
      session: z.string().optional(),
      why: z.string(),
    })
    .optional(),
  /** An approved permit's grant, spent: the hub allowed the same call when the session's harness asked it again. */
  used: z.object({ at: z.number() }).optional(),
  /**
   * An approved permit's grant, gone unspent: the turn that read its answer
   * ended (or its process did, mid-turn) without the call, so the same call
   * asks the person again (the owner's pick, "Until the turn your answer
   * starts ends").
   */
  lapsed: z.object({ at: z.number() }).optional(),
});

/**
 * What an ask's row keeps as JSON (hub db/asks.ts `record`): what was
 * asked, who answered and what they wrote, and what the carried call said.
 * Everything the hub decides on is a column of the row: the ask's kind,
 * whether it is routed to its session's parent, when it was answered and
 * whether it was allowed, when its call started and ended, when it was
 * withdrawn, and when its grant was spent or lapsed. What was asked is one
 * kind's fields without the kind, which is the column's: an approve ask's
 * names who carries it, a question's holds its questions, a permit's
 * neither. A connect or browser ask is written as {@link ACT_KEPT}; its card
 * is read here from the rows of the one build that wrote it here (6850e4b335).
 */
export const ASK_KEPT = z.object({
  back: BACK.optional(),
  step: z.string().optional(),
  toolUseId: z.string().optional(),
  asked: z.union([
    APPROVE_ASKED,
    // A question asked before every kind had its step kept its own here.
    QUESTION_ASKED.extend({ step: z.string().optional() }),
    PERMIT_ASKED,
    CONNECT_ASKED,
    BROWSER_ASKED,
  ]),
  /** Who answered, and a question's answers, a permit's "Always allow" or a denial's message; whether it allowed is the row's. */
  answer: z
    .object({
      by: ANSWER_BY,
      result: z.object({
        answers: UserAnswersShape.optional(),
        message: z.string().optional(),
        remember: z.boolean().optional(),
        updatedPermissions: z.array(z.unknown()).optional(),
      }),
    })
    .optional(),
  /** What the carried call or the person's act came to, or why it failed; when it started and ended are the row's. */
  carried: z
    .object({ said: z.string().optional(), failed: z.string().optional() })
    .optional(),
  /** Who withdrew it (absent: the hub) and why; when is the row's. */
  withdrawn: z
    .object({
      by: WITHDRAWN_BY.optional(),
      session: z.string().optional(),
      why: z.string(),
    })
    .optional(),
});
export type AskKept = z.infer<typeof ASK_KEPT>;

/**
 * What a connect or browser ask's row keeps, its kind with it (hub db/asks.ts
 * `record_unread`): {@link ASK_KEPT} of an ask the person's act answers.
 */
export const ACT_KEPT = ASK_KEPT.extend({
  asked: z.discriminatedUnion("kind", [CONNECT, BROWSER]),
});
export type ActKept = z.infer<typeof ACT_KEPT>;

export type AskRecord = z.infer<typeof ASK_RECORD> & {
  /** `ask_<uuid>`: the request id on every screen, and the id the answer's message names. */
  id: string;
  instanceId: string;
  raisedAt: number;
  state: AskState;
};

/** The tool that changes a project's settings, asking the person first unless it is in Full Send. */
export const PROJECT_SETTINGS = "project_settings";

/**
 * The task tools a session's call of reaches the person as an approval when
 * it sets the command a routine's check runs and the session's permission
 * mode would ask before a shell command (hub routines.ts `createdFor`,
 * `updatedFor`): an ask under the tool's own name, run by the hub once
 * approved.
 */
export const COMMAND_CHECK_CREATE_TOOL = "task_create";
export const COMMAND_CHECK_UPDATE_TOOL = "task_update";

const ADMIN_WRITE_TOOL = /^admin_[a-z_]+_write$/u;

/** Whether a tool is an admin write: the hub records an approve ask before each call runs, unless its session is in Full Send (hub asks.ts). */
export const isAdminWrite = (name: string): boolean =>
  ADMIN_WRITE_TOOL.test(name);

/**
 * Full Send's answer: an approval or a harness's prompt its session held
 * open as it entered Full Send, approved by it (hub asks.ts
 * `fullSendFiled`, the agent's harnesses as the mode is set).
 */
export const FULL_SEND_ANSWER = {
  behavior: "allow",
  via: "fullSend",
} as const satisfies AskAnswer;

/**
 * Whether an answer that allows `asked` is a grant: spent once on the same
 * call when its session makes it again, or lapsed as the turn that read it
 * ends (hub asks.ts). A permit's, and a harness's form's.
 */
export const isGranted = (asked: AskRecord["asked"]): boolean =>
  asked.kind === "permit" || (asked.kind === "question" && !!asked.form);

/** A new ask's id. */
export const newAskId = (): string => `ask_${crypto.randomUUID()}`;

/** What an ask is called where its link names it: "approval of admin_hooks_write", "question: Keep /v1?". */
const askLabel = (asked: AskRecord["asked"]): string => {
  switch (asked.kind) {
    case "question":
      return askLinkWords.question(
        plainReferences(asked.questions[0]?.question ?? "")
      );
    case "connect":
      return askLinkWords.connect(asked.connect.server);
    case "browser":
      return askLinkWords.browser(new URL(asked.browser.origin).host);
    case "approve":
    case "permit":
      return askLinkWords.approval(asked.tool);
    default:
      return asked satisfies never;
  }
};

/** An ask's link, in the session that asked it. */
export const askLink = (ask: Pick<AskRecord, "asked" | "instanceId">): string =>
  sessionLink(ask.instanceId, askLabel(ask.asked));

/**
 * How an answered ask went, as its message's marker says it: an approve
 * ask's call ran, failed, was declined or cut short; a permit was granted,
 * and lapsed if its turn ended unspent; a question was answered or
 * dismissed; a sign-in left its session holding the server's tools
 * (`connected`), or not shown to hold them (`signedin`); a browser was
 * handed back.
 */
export type AskOutcome =
  | "ran"
  | "failed"
  | "declined"
  | "cut"
  | "granted"
  | "lapsed"
  | "answered"
  | "dismissed"
  | "connected"
  | "signedin"
  | "handedback";

/** Why a carried call has no end of its own: the hub that ran it went. */
export const HUB_RESTARTED =
  "the hub restarted while running it; not run again";

/** How an answered ask went, as its record says it now. */
export const askOutcome = (ask: AskRecord): AskOutcome => {
  if (ask.asked.kind === "question") {
    return ask.answer?.result.behavior === "allow" ? "answered" : "dismissed";
  }
  if (ask.answer?.result.behavior !== "allow") {
    return "declined";
  }
  if (ask.asked.kind === "permit") {
    return ask.lapsed ? "lapsed" : "granted";
  }
  if (ask.asked.kind === "connect") {
    return ask.carried?.said === undefined ? "signedin" : "connected";
  }
  if (ask.asked.kind === "browser") {
    return "handedback";
  }
  if (ask.carried?.said !== undefined) {
    return "ran";
  }
  return ask.carried?.failed === HUB_RESTARTED ? "cut" : "failed";
};

/**
 * Who answered an ask, as its answer's message opens: the person, or the
 * session that answered for them (a delegate's parent, or its project's
 * conversation), by its title, or Full Send.
 */
const answeredBy = (ask: AskRecord): string => {
  const by = ask.answer?.by;
  if (by?.via === "fullSend") {
    return "Full Send";
  }
  if (by?.via !== "session") {
    return "The person";
  }
  return by.name ? `Your parent session "${by.name}"` : "Your parent session";
};

const MARKER = "ask-answered";

/**
 * The message an answered ask arrives as: a marker carrying its id, kind and
 * outcome, read back by {@link parseAskAnswered}, then the outcome in words.
 */
export const askAnsweredText = (ask: AskRecord): string => {
  const outcome = askOutcome(ask);
  const { asked } = ask;
  const tag = markerTag(MARKER, {
    id: ask.id,
    kind: asked.kind,
    outcome,
    ...(asked.kind === "connect" ? { server: asked.connect.server } : {}),
  });
  if (asked.kind === "question") {
    return `${tag}${questionAnsweredText(ask, asked)}`;
  }
  if (asked.kind === "permit") {
    return `${tag}${permitAnsweredText(ask, asked)}`;
  }
  if (asked.kind === "connect") {
    return `${tag}${connectAnsweredText(ask, asked)}`;
  }
  if (asked.kind === "browser") {
    return `${tag}${browserAnsweredText(ask)}`;
  }
  const { tool } = asked;
  switch (outcome) {
    case "ran":
      return `${tag}${answeredBy(ask)} approved ${tool}. The hub ran it once with the arguments shown; it said:\n\n${ask.carried?.said ?? ""}`;
    case "failed":
      return `${tag}${answeredBy(ask)} approved ${tool}, and it failed when the hub ran it: ${ask.carried?.failed ?? ""}`;
    case "cut":
      return `${tag}${answeredBy(ask)} approved ${tool}, but ${HUB_RESTARTED}. Check whether it took effect before you ask again.`;
    case "declined": {
      const reason =
        ask.answer?.result.behavior === "deny"
          ? ask.answer.result.message.trim()
          : "";
      return `${tag}The person declined ${tool}${reason ? `: ${reason}` : ""}. Nothing ran, and that work stays undone.`;
    }
    case "granted":
    case "lapsed":
    case "answered":
    case "dismissed":
    case "connected":
    case "signedin":
    case "handedback":
      throw new Error(`An approve ask has no ${outcome} outcome.`);
    default:
      return outcome satisfies never;
  }
};

/**
 * What the person wrote of {@link askAnsweredText}'s message, as it stands
 * there: the answers they typed, a decline's reason, their quoted words. An
 * option they picked is its asker's wording, and an answer a parent session
 * or Full Send gave is not theirs: neither is here.
 */
export const askPersonSaid = ({ answer, asked }: AskRecord): string[] => {
  if (!answer || answer.by.via === "session" || answer.by.via === "fullSend") {
    return [];
  }
  const { by, result } = answer;
  if (by.via === "words") {
    return by.quote ? [`“${by.quote}”`] : [];
  }
  if (result.behavior === "deny") {
    const reason = commentParts(result.message).words;
    return reason && asked.kind !== "question" ? [reason] : [];
  }
  if (asked.kind !== "question") {
    return [];
  }
  return asked.questions.flatMap(({ options, question }) => {
    const labels = new Set((options ?? []).map((option) => option.label));
    return [result.answers?.[question] ?? []]
      .flat()
      .flatMap((said, at) =>
        labels.has(said)
          ? []
          : [`${at === 0 ? ": " : ", "}${underItem(commentParts(said).words)}`]
      );
  });
};

/** The longest input a permit's answer quotes whole; a longer one is quoted to here, and is whole in the session's own conversation. */
const PERMIT_INPUT_MAX = answerShare(2000);

/** A permit's call as its answer quotes it, so a session with several waiting knows which. */
const permitCall = ({ input, subagent }: AskedPermit): string => {
  const text = JSON.stringify(input, null, 2);
  return text.length <= PERMIT_INPUT_MAX
    ? text
    : `${text.slice(0, PERMIT_INPUT_MAX)}…\n(cut here; the whole input is the refused call's in ${subagent ? "your subagent's" : "your"} conversation)`;
};

/** A permit's answer, in words: the call granted once, or declined. */
const permitAnsweredText = (ask: AskRecord, asked: AskedPermit): string => {
  const { subagent, tool } = asked;
  const result = ask.answer?.result;
  const call = permitCall(asked);
  // A subagent's answer comes to the session it works for: its own run may be over.
  const whose = subagent
    ? `the ${tool} call of your subagent “${subagent}”`
    : `the ${tool} call of yours`;
  if (result?.behavior !== "allow") {
    const reason = result?.message.trim() ?? "";
    return `${answeredBy(ask)} declined ${whose} that waited on an answer${reason ? `: ${reason}` : ""}. Leave that call, and the work it was for, undone; don't get it done another way.\n\n${call}`;
  }
  const make = subagent ? "Make that call yourself" : "Make that call again";
  const again =
    ask.answer?.by.via === "fullSend"
      ? `${make} with the same input: this session is in Full Send now, so it runs without asking.`
      : `${make} with the same input in this turn and it runs without asking, once; when this turn ends, the approval lapses and the call asks again. If you no longer need it, leave it.`;
  return `${answeredBy(ask)} approved ${whose} that waited on an answer. ${again}\n\n${call}`;
};

/**
 * A connect ask's answer, in words: whose act it was, then on a line of its
 * own what the session holds now, or that it is not connected, as
 * connect-ask.ts `connectToldOf` reads it back.
 */
const connectAnsweredText = (ask: AskRecord, asked: AskedConnect): string => {
  const link = askLink(ask);
  const result = ask.answer?.result;
  if (result?.behavior !== "allow") {
    const { server } = asked.connect;
    return `The person declined ${link}.\n${connectAnsweredWords({ outcome: "declined", server, words: result?.message ?? "" })}`;
  }
  return `The person signed in for ${link}.\n${ask.carried?.said ?? ask.carried?.failed ?? ""}`;
};

/** A browser ask's answer, in words: handed back and on which origin, or declined. */
const browserAnsweredText = (ask: AskRecord): string => {
  const link = askLink(ask);
  const result = ask.answer?.result;
  if (result?.behavior !== "allow") {
    const words = result?.message.trim();
    return `The person declined ${link}.${words ? ` They said: ${words}` : ""}\nNobody took over the browser.`;
  }
  return `The person is done with ${link}.\n${ask.carried?.said ?? ""}`;
};

/** One answer as its line reads: the labels chosen, joined, or the words typed. */
const answerWords = (answer: string | string[] | undefined): string => {
  if (answer === undefined) {
    return "(no answer)";
  }
  return Array.isArray(answer) ? answer.join(", ") : answer;
};

/** A question's questions, each with its answer when it has one, a list item whose further lines stand under it. */
const questionLines = (
  questions: readonly { question: string }[],
  answers?: UserAnswers
): string =>
  questions
    .map((one) =>
      answers
        ? `- ${one.question}: ${underItem(answerWords(answers[one.question]))}`
        : `- ${one.question}`
    )
    .join("\n");

/** A question's answer, in words: the questions and the answers, or the dismissal. */
const questionAnsweredText = (ask: AskRecord, asked: AskedQuestion): string => {
  const link = askLink(ask);
  const result = ask.answer?.result;
  if (result?.behavior !== "allow") {
    return `${answeredBy(ask)} dismissed ${link} without answering:\n${questionLines(asked.questions)}\nDecide what you can and say what you assumed.`;
  }
  const differs = asked.blocks
    ? ""
    : "\nIf this differs from what you went ahead with, change course.";
  if (asked.form) {
    const call = asked.subagent
      ? `The call of your subagent “${asked.subagent}” that asked it did not finish. Make that call yourself`
      : "The call that asked it did not finish. Make it again";
    return `${answeredBy(ask)} answered ${link}:\n${questionLines(asked.questions, result.answers ?? {})}\n${call} with the same input in this turn and these answers go to it, once; when this turn ends, they lapse and it asks again.`;
  }
  const by = ask.answer?.by;
  if (by?.via === "words") {
    const recorder = by.name ? `"${by.name}"` : "a session";
    return `The person answered ${link} in his own words elsewhere, recorded by ${recorder}: “${by.quote ?? ""}”\n${questionLines(asked.questions, result.answers ?? {})}${differs}`;
  }
  return `${answeredBy(ask)} answered ${link}:\n${questionLines(asked.questions, result.answers ?? {})}${differs}`;
};

/**
 * What an asker is told of its question closed by another session of its
 * project, the work it held overtaken (hub asks.ts `close`): a note its
 * next turn reads, never a turn of its own.
 */
export const askOvertakenText = (
  ask: Pick<AskRecord, "asked" | "instanceId">,
  closer: string,
  why: string
): string =>
  `${closer} closed your question ${askLink(ask)}: the work it held was overtaken (${why}). It no longer waits on the person. If it still needs them, ask again with what changed.`;

/** Every way an ask ends ({@link AskOutcome}). */
const OUTCOMES = everyOf<AskOutcome>()([
  "ran",
  "failed",
  "declined",
  "cut",
  "granted",
  "lapsed",
  "answered",
  "dismissed",
  "connected",
  "signedin",
  "handedback",
]);

/** Where a question ends and its answer opens, in its item's line. */
const ASKED_END = "?: ";

/**
 * The answers an answered question's message gives (`questionAnsweredText`),
 * in the order asked, each on one line: each `- <question>: <answer>`
 * item's answer, its further lines with it, and the names of what the
 * person attached to it.
 */
export const answersOf = (text: string): string[] => {
  const items: string[] = [];
  let open = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("- ")) {
      items.push(line);
      open = true;
    } else if (open && line.startsWith(UNDER)) {
      items.push(`${items.pop()}\n${line.slice(UNDER.length)}`);
    } else {
      open = false;
    }
  }
  return items.flatMap((item) => {
    const [first = ""] = item.split("\n");
    const asked = first.indexOf(ASKED_END);
    const at = asked < 0 ? first.lastIndexOf(": ") : asked + 1;
    if (at < 0) {
      return [];
    }
    const { names, words } = saidWithNames(item.slice(at + 2));
    return [
      [words.replace(/\s*\n\s*/gu, " "), ...names].filter(Boolean).join(", "),
    ];
  });
};

/**
 * The questions a dismissed question's message names (`questionAnsweredText`),
 * in the order asked: each `- <question>` line, whole.
 */
export const dismissedOf = (text: string): string[] =>
  text
    .split("\n")
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2));

/** An answered ask's message read back: its id, kind and outcome; null for any other text. */
export const parseAskAnswered = (
  text: string
): {
  id: string;
  kind: AskRecord["asked"]["kind"];
  outcome: AskOutcome;
} | null => {
  const tag = readMarkerTag(text);
  const { id, kind, outcome: said } = tag?.fields ?? {};
  const outcome = OUTCOMES.find((known) => known === said);
  const asked = ASK_KINDS.find((known) => known === kind);
  return tag?.kind === MARKER && id && asked && outcome
    ? { id, kind: asked, outcome }
    : null;
};

/**
 * An answered ask's answer as the hub took it, and where it came from, so a
 * screen that held the ask and did not answer it says what won and where
 * (JOURNEY.md Flow 2: "the answer row resolves to the answer that won,
 * naming where it came from").
 */
export interface AskAnswer {
  /** The act that sent it, as its page said; absent from a client that says none (the app), and from an answer no page gave. */
  act?: (typeof ANSWER_ACTS)[number];
  /** Approve or deny; absent when the harness settled the ask itself and did not say. */
  behavior?: "allow" | "deny";
  /** The browser it came from, by its user agent ("Safari on iPhone"): kept so an answer the person doesn't know as theirs can be traced. */
  client?: string;
  /**
   * The paired device that answered (a page or the app), or the session that
   * did (a delegate's parent, its project's conversation), by name; absent when the
   * hub knows no name (a page or app it trusts by its network).
   */
  name?: string;
  /**
   * His words that answered it, quoted as he wrote them, when a session
   * recorded his answer from a message or a pin of his (`via` words); `name`
   * is the session that recorded it.
   */
  quote?: string;
  /**
   * Where it was answered: a dashboard page; the app (a client that is no
   * page: the iOS and Mac app); another session; the harness itself, in
   * its own interface; Full Send, the mode the person put its session in,
   * which approves an approval the session had open as it entered it (hub
   * asks.ts `fullSendFiled`); or his own words elsewhere (a message to any
   * session, a pin), quoted by the session that recorded them and checked
   * by the hub (`record_pick`).
   */
  via: "page" | "app" | "session" | "harness" | "fullSend" | "words";
}

/**
 * Where an install fetches from, as the hub read it when the call was
 * proposed (hub source-facts.ts): a skill's source, a marketplace's.
 */
export interface SourceFacts {
  /** The source as read: `github.com/owner/repo`, `npm package`, `/path on machine`. */
  at: string;
  /** When it first came out: the repository's creation, the package's first publish (ISO). */
  since?: string;
  /**
   * A skill read from a folder on a machine before the person is asked: what
   * its SKILL.md declares and every file the install carries, by path.
   */
  skill?: {
    description: string;
    /** Every file, by path, with the hash of its content. */
    files: { hash: string; path: string }[];
    /** The hash of every file together: what the approval pins. */
    hash: string;
    name: string;
  };
  /** The repository's GitHub stars. */
  stars?: number;
  /** Why there are no facts: a source that carries none, or the registry's answer. */
  unknown?: string;
  /** The package's npm downloads in the last week. */
  weeklyDownloads?: number;
}
