/**
 * A machine's raw words for why a fleet item did not set up, read down to
 * what a person is told: which harnesses it failed on and one short reason.
 * A harness's reply can be a whole HTTP error page; none of it is kept or
 * shown but its status code, or a word for the cause.
 *
 * The agent keeps each reading through {@link shortDetail} as it reports,
 * and the dashboard reads every stored one through {@link readFault}, so
 * rows stored before that read the same.
 */

import { quote } from "@cawco/providers/quote";
import { HARNESSES, type HarnessKind } from "./harness/kinds";
import { saysLeftOut } from "./words/claude-settings-rows";
import { saysUnknown } from "./words/unknown-items";
import { saysUnopened } from "./words/unopened-rows";

/** What went wrong, as short as it can be said; or `said`, CawCo's own sentences on it, which are whole and stand for themselves. */
export type FaultReason =
  | { said: string }
  | { status: number }
  | { text: string }
  | { word: "timeout" | "refused" };

/** The harness names a converge's failure lines begin with (session.ts). */
const HARNESS_LINE = new RegExp(
  `^(${HARNESSES.join("|")}): (?:(applied|failed|removed|needs-auth|disabled|unsupported|pending)(?: — |$)|(?:Error: )*)`,
  "gmu"
);

const STATUS = /\b(?:status|http|error)(?: code)?\W{0,4}([45]\d\d)\b/iu;
const TIMEOUT = /timed? ?out|ETIMEDOUT/iu;
const REFUSED = /ECONNREFUSED|connection refused/iu;
/** Where a reply's body begins in raw words: a tag, or a JSON object or list. A bracket on its own is words ("Expected '}'"). */
const BODY = /<[!?/]?[a-z][^<>]*>|\{\s*(?:"|\})|\[\s*[{"\]]/iu;
/** A URL of any scheme, with the host it names: what stands before it, up to the last "@" ahead of the path, and what comes after can be a key. */
const URLS =
  /\b[a-z][a-z\d+.-]*:\/\/(?:[^\s/?#<>]*@)?(\[[\da-f:.]*\]|[^\s/?#@:"'<>]*)[^\s"'<>)]*/giu;
/** What words cut short of a body end on. */
const LEFT_OPEN = /[\s:,(-]+$/u;
/** An error's class name with nothing said after it. */
const NAME_ALONE = /^(?:\w*Error:?\s*)*$/u;

/** What `raw` says in words: up to the body it carries, each URL by its host; none when that is nothing, or an error's name alone. */
const inWords = (raw: string): string | undefined => {
  const at = raw.search(BODY);
  const words = (at < 0 ? raw : raw.slice(0, at))
    .replace(URLS, "$1")
    .replace(/\s+/gu, " ")
    .trim()
    .replace(LEFT_OPEN, "");
  return NAME_ALONE.test(words) ? undefined : words;
};

/**
 * CawCo's own 502 and 503 on the way to a remote MCP server: the hub's
 * problems (hub fleet-mcp.ts `forward`), a hub that is away (agent
 * mcp-oauth.ts `relayMcp`), a gate whose request got no answer
 * (`mcpGateWords.unreachable`). Their status is CawCo's, never the server's.
 */
const OWN_ANSWER =
  /"code":\s*"mcp-|The CawCo hub could not be reached|Couldn't reach the .+ MCP server:/u;
/** A problem's `detail` as a JSON string; one cut or altered on its way is no match. */
const PROBLEM_DETAIL =
  /"detail":\s*("(?:[^"\\\p{Cc}]|\\["\\/bfnrt]|\\u[\da-f]{4})*")/iu;

/** What {@link OWN_ANSWER} says in words: a problem's `detail`, else the sentence from where it starts, past a harness's own preface and its status. */
const ownWords = (raw: string): string => {
  const detail = PROBLEM_DETAIL.exec(raw)?.[1];
  return detail
    ? String(JSON.parse(detail))
    : raw.slice(Math.max(0, raw.search(OWN_ANSWER)));
};

/** Whether raw words carry an answer of CawCo's own, not the server's. */
export const isOwnAnswer = (raw: string): boolean => OWN_ANSWER.test(raw);

/**
 * Whether `status` is what a gateway answers for a server behind it that
 * does not: 502, 503 and 504 (RFC 9110 §15.6), and the 52x a CDN keeps for
 * an origin it cannot reach.
 */
export const isServerDown = (status: number): boolean =>
  (status >= 502 && status <= 504) || (status >= 520 && status <= 529);

/** The reason a run of raw words gives; none when they are a body alone, with no code in it. */
function faultReason(raw: string): FaultReason | undefined {
  const own = raw.trim();
  if (saysUnopened(own) || saysUnknown(own) || saysLeftOut(own)) {
    return { said: own };
  }
  if (isOwnAnswer(raw)) {
    return { text: quote(ownWords(raw)) };
  }
  const status = STATUS.exec(raw);
  if (status?.[1]) {
    return { status: Number(status[1]) };
  }
  if (TIMEOUT.test(raw)) {
    return { word: "timeout" };
  }
  if (REFUSED.test(raw)) {
    return { word: "refused" };
  }
  const text = inWords(raw);
  return text ? { text: quote(text) } : undefined;
}

/** The status a gateway answered for a remote MCP server that is down, read from `raw`; none when it says anything else. */
export function serverDownStatus(raw: string): number | undefined {
  const { reason } = readFault(raw);
  return reason && "status" in reason && isServerDown(reason.status)
    ? reason.status
    : undefined;
}

/** A reason as the agent keeps it and the dashboard reads it back. */
const reasonText = (reason: FaultReason): string => {
  if ("said" in reason) {
    return reason.said;
  }
  if ("status" in reason) {
    return `status ${reason.status}`;
  }
  return "word" in reason ? reason.word : reason.text;
};

/** A detail kept in short: its reason alone, or nothing where it is a body with none. */
export function shortDetail(raw: string): string | undefined {
  const reason = faultReason(raw);
  return reason ? reasonText(reason) : undefined;
}

/**
 * One line per harness for an item it reported on, `<harness>: <state> — <short reason>`:
 * what the agent keeps as the item's error, and {@link readFault} reads.
 */
export function readingLines(
  readings: readonly {
    kind: string;
    item: { detail?: string; state: string };
  }[]
): string {
  return readings
    .map(({ kind, item }) => {
      const why = shortDetail(item.detail ?? "");
      return `${kind}: ${item.state}${why ? ` — ${why}` : ""}`;
    })
    .join("\n");
}

/** What a failed item's words say: the harnesses it failed on, and why. */
export interface ReadFault {
  harnesses: HarnessKind[];
  reason: FaultReason | undefined;
}

/**
 * An item's raw error read: one line per harness (`claude: failed — …`, or
 * a thrown `opencode: Error: …`) or one unnamed reason. A harness that
 * applied it, or has it disabled or waiting, is not part of the fault.
 */
export function readFault(raw: string): ReadFault {
  const heads = [...raw.matchAll(HARNESS_LINE)];
  if (heads.length === 0) {
    return { harnesses: [], reason: faultReason(raw) };
  }
  const harnesses: HarnessKind[] = [];
  let reason: FaultReason | undefined;
  for (const [index, head] of heads.entries()) {
    const [whole, harness, state] = head;
    if (state && state !== "failed") {
      continue;
    }
    const named = HARNESSES.find((one) => one === harness);
    if (named) {
      harnesses.push(named);
    }
    const end = heads[index + 1]?.index ?? raw.length;
    const said = raw.slice((head.index ?? 0) + whole.length, end);
    reason ??= faultReason(said);
  }
  return { harnesses, reason };
}
