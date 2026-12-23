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
import {
  markdownLink,
  referenceHref,
  referenceIn,
} from "@cawco/core/references";
import { getToolGlance, sessionOfResult } from "@cawco/core/transcript-rules";
import { delegateReachWords } from "@cawco/core/words/delegates";
import { cutShort } from "@cawco/core/words/helpers";
import { reachAskRead } from "@cawco/core/words/reach";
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
 * JSON — the first question where the ask is a question. The tool name is what
 * the hub recorded, and an ask that never named one still reads as an ask.
 */
export function askShortOf(
  toolName: string | null,
  input: Record<string, unknown>
): string {
  const questions = questionBlocks(input);
  if (questions.length > 0) {
    return questions[0].split("\n")[0];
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

/** A thing named by its `cawco:` link, and what it is called where the link names nothing the dashboard holds. */
export interface Named {
  href: string;
  label: string;
}

/** A session's handle or id as a tool call writes one: `cockpit#5a167bde`, a short id, a whole one. */
const HANDLE = /^(?:[\w.-]*#)?[0-9a-f]{6,8}(?:-[0-9a-f-]{27})?$/iu;

/** What `written` names, a tool call's `target` or `at`: a link in either form, a session's handle or id, or its words. */
function namedBy(written: string): Named {
  const reference = referenceIn(written);
  if (reference) {
    return {
      href: `cawco:${reference.kind}/${encodeURI(reference.id)}`,
      label: delegateReachWords.unnamed,
    };
  }
  const word = written.trim();
  return {
    href: referenceHref("session", word),
    label: !word || HANDLE.test(word) ? delegateReachWords.unnamed : word,
  };
}

/** Whom a `handoff` call went to: the session its answer names, else the target it was given. */
export function messagedTo(call: Message): Named {
  const reached = sessionOfResult(call.metadata?.toolResult);
  if (reached) {
    return {
      href: referenceHref("session", reached.id),
      label: reached.title || delegateReachWords.unnamed,
    };
  }
  const target = call.metadata?.toolInput?.target;
  return namedBy(typeof target === "string" ? target : "");
}

/** What a delegate's reach ask asks (hub reach-calls.ts `ask`): the right, the thing, why, and whether its parent can't grant it. */
export interface ReachAsked {
  /** Null for an ask made before the hub said. */
  onlyPerson: boolean | null;
  reason: string;
  right: ReachRight;
  thing: Named;
}

/** {@link ReachAsked} off an ask's tool input; null for any other ask. */
export function reachAsked(
  toolName: string | null,
  input: Record<string, unknown>
): ReachAsked | null {
  const { at, onlyPerson, reason, right, thing } = input;
  return toolName === REACH_ASK_TOOL &&
    typeof at === "string" &&
    isReachRight(right)
    ? {
        onlyPerson: typeof onlyPerson === "boolean" ? onlyPerson : null,
        reason: typeof reason === "string" ? reason : "",
        right,
        // An ask made before the hub linked its thing is named as it was written.
        thing: namedBy(typeof thing === "string" ? thing : at),
      }
    : null;
}

/** {@link ReachAsked} off a transcript-derived ask's body, in either form the hub writes it. */
export function reachAskedIn(body: string): ReachAsked | null {
  const parts = askBodyParts(body);
  if (parts) {
    return reachAsked(parts.tool, parts.input);
  }
  const read = reachAskRead(body);
  return read
    ? {
        onlyPerson: null,
        reason: read.reason,
        right: read.right,
        thing: {
          href: `cawco:${read.kind === "session" || read.kind === "workspace" ? read.kind : "artifact"}/${read.id ?? encodeURI(read.name)}`,
          label: read.name || delegateReachWords.unnamed,
        },
      }
    : null;
}

/**
 * {@link askShortOf} for a transcript-derived ask: the body is parsed first,
 * and one that never parsed (a question list) keeps its own first line.
 */
export function askShort(body: string): string {
  const reach = reachAskedIn(body);
  if (reach) {
    return delegateReachWords.asked(reach.right, reach.thing.label);
  }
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

/** A transcript-derived ask as markdown: a reach ask in words with its thing linked, a tool's input as code, a question as written. */
export function askProse(body: string): string {
  const reach = reachAskedIn(body);
  if (reach) {
    const { label, href } = reach.thing;
    return [
      delegateReachWords.asked(reach.right, markdownLink(label, href)),
      reach.reason,
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  return askBodyParts(body) ? `~~~~\n${askDetail(body)}\n~~~~` : body;
}

/** A link written to any address but a `cawco:` one: said by its label in a line of bare words. */
const LINK = /\[((?:\\.|[^\\\]])*)\]\((?!cawco:)[^)\s]*\)/gu;
/** Emphasis, code ticks, and a line's heading and quote marks: noise in one line. An underscore inside a name is the name's. */
const MARKUP = /[*`]|^\s*[#>]+\s*|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu;

/** Words bare of markup, the spaces round them kept. */
export const bareWords = (text: string): string =>
  text.replace(LINK, "$1").replace(MARKUP, "");

/** A delegate's or a branch's headline: the first line of its words that says something, as written; LineWords draws it. */
export const headline = (text: string): string =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => bareWords(line).trim()) ?? "";
