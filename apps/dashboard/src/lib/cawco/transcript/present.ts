/**
 * How the hub's blocks read on screen: an ask's one-line and expanded forms,
 * a delegate's live line. Formatting only — every block was built by the hub
 * (`TranscriptBuilder`, @cawco/core). Which tools draw a picture or a
 * preview is the tool presentation's (@cawco/core tool-presentation).
 */

import { isObject } from "@cawco/core/comments/model";
import {
  isReachRight,
  REACH_ASK_TOOL,
  type ReachRight,
} from "@cawco/core/reach-rights";
import { getToolGlance } from "@cawco/core/transcript-rules";
import { delegateReachWords } from "@cawco/core/words/delegates";
import { cutShort } from "@cawco/core/words/helpers";
import type { SubagentState } from "#lib/utils/flow-types.js";
import type { Message } from "../types";

/**
 * Whether a parked ask was routed to its parent session rather than to the
 * user's attention queue. The hub tags such a frame's payload with
 * `routedTo: 'parent'`; the attention queue reads this back to keep it out
 * while the delegate's own transcript still shows the ask.
 */
export function routedToParent(request: { routedTo?: string }): boolean {
  return request.routedTo === "parent";
}

/**
 * The asks a session's own composer parks: every pending ask but the ones
 * routed to its parent, and a connect ask, which is a card in the
 * transcript at its call (ConnectCard). The composer's stack draws exactly
 * these, and the transcript leaves out the rows of the calls they gate, so
 * a parked ask is drawn once, the composer grown into it, until it is
 * answered and its row is drawn.
 */
export function parkedAsks<
  T extends { routedTo?: string; connectAsk?: unknown },
>(pending: T[]): T[] {
  return pending.filter(
    (request) => !(routedToParent(request) || request.connectAsk)
  );
}

/**
 * A subagent branch as something to WATCH rather than a string to print: what it
 * is doing right now, what it finally reported, and how many steps that took.
 */
export interface SubagentView {
  /** Present tense, what it is doing NOW. Empty once the branch has settled. */
  currentStep: string;
  /** Its final report: the Task result, or the last thing it said. */
  report: string;
  /** Whether the branch is still working. */
  running: boolean;
  /** Tool calls it has made — what the status pill counts. */
  steps: number;
}

/**
 * Present-tense verbs for the tools a delegate's live line names. Anything not
 * listed says its own name, which reads as a step already (`WebSearch cawco`).
 */
const STEP_VERB: Record<string, string> = {
  Read: "Reading",
  Write: "Writing",
  Edit: "Editing",
  NotebookEdit: "Editing",
  Bash: "Running",
  Grep: "Searching",
  Glob: "Globbing",
  WebFetch: "Fetching",
  WebSearch: "Searching the web",
  Task: "Delegating",
  TodoWrite: "Updating its plan",
};

/** An MCP tool's own name, out of the `mcp__<server>__<tool>` it is called by. */
const stepVerb = (name: string): string => {
  const tool = name.split("__").pop() ?? name;
  return STEP_VERB[tool] ?? tool;
};

const stepLine = (message: Message): string => {
  const verb = stepVerb(message.metadata?.toolName ?? message.content);
  const glance = getToolGlance(message.metadata?.toolInput);
  return glance ? `${verb} ${glance}` : verb;
};

/**
 * What the delegate is doing at this instant. The call still in flight is the
 * truest answer — it is literally what it is inside — and the progress summary,
 * the text it is writing, and the last call it made are what is left when there
 * is none.
 */
function currentStep(branch: SubagentState, tools: Message[]): string {
  const inFlight = [...tools]
    .reverse()
    .find((m) => m.metadata?.toolStatus === "pending");
  if (inFlight) {
    return stepLine(inFlight);
  }
  if (branch.summary) {
    return branch.summary;
  }
  const writing = branch.streaming.trim().split("\n").filter(Boolean).pop();
  if (writing) {
    return writing;
  }
  const last = tools.at(-1);
  if (last) {
    return stepLine(last);
  }
  if (branch.lastToolName) {
    return stepVerb(branch.lastToolName);
  }
  return branch.description ?? "Working";
}

/** {@link SubagentView} for a branch, recomputed as its blocks arrive. */
export function subagentView(branch: SubagentState): SubagentView {
  const running = branch.status === "starting" || branch.status === "running";
  const tools = branch.messages.filter((m) => m.type === "tool.use");
  const said = [...branch.messages]
    .reverse()
    .find((m) => m.type === "assistant" && m.content.trim());
  return {
    running,
    steps: tools.length,
    currentStep: running ? currentStep(branch, tools) : "",
    report: branch.result?.trim() || said?.content.trim() || "",
  };
}

/**
 * Whether a message's `peerSession` names this session. A live copy carries the
 * full id; a stored report carries only its 8-char prefix — so the match is
 * exact or by prefix, and never on anything shorter than 8 characters.
 */
export function matchesSession(
  peerSession: string | undefined,
  id: string
): boolean {
  if (!peerSession) {
    return false;
  }
  return (
    peerSession === id ||
    (peerSession.length >= 8 && id.startsWith(peerSession))
  );
}

/**
 * A routed ask's body as the hub serialises it: `<tool> — <input JSON>`
 * (`renderDelegateAsk`, packages/hub). Question-form bodies (`Q1: …`) and
 * anything that does not parse return null and render as plain text.
 */
const ASK_BODY_PATTERN = /^([A-Za-z_][\w-]*) — (\{.*\})$/su;

function askBodyParts(
  body: string
): { tool: string; input: Record<string, unknown> } | null {
  const match = ASK_BODY_PATTERN.exec(body);
  if (!match) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(match[2]);
    return isObject(parsed) ? { tool: match[1], input: parsed } : null;
  } catch {
    return null;
  }
}

/** A question ask's questions, each with its options' labels; empty for any other ask. */
function questionsOf(
  input: Record<string, unknown>
): { text: string; options: string[] }[] {
  const { questions } = input;
  if (!Array.isArray(questions)) {
    return [];
  }
  return questions.map((entry: unknown) => {
    const question: Record<string, unknown> = isObject(entry) ? entry : {};
    return {
      text: typeof question.question === "string" ? question.question : "",
      options: Array.isArray(question.options)
        ? question.options
            .map((option: unknown) => (isObject(option) ? option.label : null))
            .filter((label): label is string => typeof label === "string")
        : [],
    };
  });
}

/** A question's text, numbered only where the ask holds more than one. */
const numbered = (text: string, index: number, count: number): string =>
  count > 1 ? `Q${index + 1}: ${text}` : text;

/**
 * A question ask's input as the hub words it (`renderDelegateAsk`): one block
 * per question, its options listed under it. Empty for anything else, which is
 * how the callers below tell a question ask from a tool ask.
 */
function questionBlocks(input: Record<string, unknown>): string[] {
  const questions = questionsOf(input);
  return questions.map(({ text, options }, index) => {
    const lines = options.map((label) => `- ${label}`).join("\n");
    return `${numbered(text, index, questions.length)}${lines ? `\n${lines}` : ""}`;
  });
}

/**
 * What a question ask asks, its questions alone, one to a line: the note a
 * session's card ends on, where the options are the ask card's to show.
 * Null for any other ask.
 */
export function askQuestionsOf(input: Record<string, unknown>): string | null {
  const questions = questionsOf(input);
  return questions.length > 0
    ? questions
        .map(({ text }, index) => numbered(text, index, questions.length))
        .join("\n")
    : null;
}

/** A line that holds no words. */
const blank = (line: string | undefined): boolean =>
  line !== undefined && line.trim() === "";

/**
 * A change's two sides with the blank lines both open on taken off their
 * tops: an excerpt starts on its first line of code.
 */
export function trimLeadingBlank(
  before: string,
  after: string
): { before: string; after: string } {
  const was = before.split("\n");
  const now = after.split("\n");
  let k = 0;
  while (blank(was[k]) && blank(now[k])) {
    k += 1;
  }
  return k === 0
    ? { before, after }
    : { before: was.slice(k).join("\n"), after: now.slice(k).join("\n") };
}

/**
 * An ask's one-line form: the tool plus its most telling argument, never raw
 * JSON — the first question where the ask is a question, and a reach ask's
 * session by its title. The tool name is what
 * the hub recorded, and an ask that never named one still reads as an ask.
 */
export function askShortOf(
  toolName: string | null,
  input: Record<string, unknown>,
  /** What a reach ask's handle names, by its title (session-names `sessionTitle`); null where it names none it knows. */
  titleOf: (handle: string) => string | null = () => null
): string {
  const questions = questionBlocks(input);
  if (questions.length > 0) {
    return questions[0].split("\n")[0];
  }
  const reach = reachAsked(toolName, input);
  if (reach) {
    return delegateReachWords.asks(reach.right, titleOf(reach.at) ?? reach.at);
  }
  const tool = toolName ?? "ask";
  const filepath = input.filepath ?? input.filePath ?? input.path;
  if (typeof filepath === "string") {
    return `${tool} ${filepath.split("/").filter(Boolean).pop() ?? filepath}`;
  }
  if (typeof input.command === "string") {
    return `${tool} ${cutShort(input.command, 80)}`;
  }
  return tool;
}

/**
 * An ask's expanded detail: a diff shown as the diff (file path above), a
 * command as the command, a question ask as its questions and their options,
 * anything else as formatted JSON.
 */
export function askDetailOf(
  _toolName: string | null,
  input: Record<string, unknown>
): string {
  const questions = questionBlocks(input);
  if (questions.length > 0) {
    return questions.join("\n");
  }
  if (typeof input.diff === "string") {
    const filepath = input.filepath ?? input.filePath ?? input.path;
    return (typeof filepath === "string" ? `${filepath}\n\n` : "") + input.diff;
  }
  if (typeof input.command === "string") {
    return input.command;
  }
  const reach = reachAsked(_toolName, input);
  if (reach) {
    return reach.reason;
  }
  return JSON.stringify(input, null, 2);
}

/** What a delegate's reach ask asks (hub reach-calls.ts `ask`): the right, the handle it names, and why; null for any other ask. */
function reachAsked(
  toolName: string | null,
  input: Record<string, unknown>
): { at: string; reason: string; right: ReachRight } | null {
  const { at, reason, right } = input;
  return toolName === REACH_ASK_TOOL &&
    typeof at === "string" &&
    isReachRight(right)
    ? { at, reason: typeof reason === "string" ? reason : "", right }
    : null;
}

/**
 * {@link askShortOf} for a transcript-derived ask: the body is parsed first,
 * and one that never parsed (a question list) keeps its own first line.
 */
export function askShort(body: string): string {
  const parts = askBodyParts(body);
  if (!parts) {
    return body.split("\n")[0];
  }
  return askShortOf(parts.tool, parts.input);
}

/** {@link askDetailOf} for a transcript-derived ask; an unparsed body is itself. */
export function askDetail(body: string): string {
  const parts = askBodyParts(body);
  if (!parts) {
    return body;
  }
  return askDetailOf(parts.tool, parts.input);
}

/** A delegate's or a branch's headline: the first line of its words; the element wraps it. */
export const headline = (text: string): string => {
  const line =
    text
      .split("\n")
      .map((each) => each.trim())
      .find(Boolean) ?? "";
  return line;
};
