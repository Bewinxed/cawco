/**
 * A connect ask's answer as the asking agent reads it, and the same words
 * read back as the transcript's record of it. They stand where the agent
 * read them: in the message its answer came as (core asks.ts
 * `askAnsweredText`), or, for a server the hub was signed in to already, in
 * the call's own result. Every harness keeps both, so the record line is
 * drawn from them, whatever reloads the transcript, and nothing else keeps
 * a copy.
 */
import type { ConnectAccess, ConnectAnswer } from "./act-asks";
import { readMarkerTag } from "./injected";
import { askWords } from "./words/asks";

/** What the agent is told once its tools reach it. */
export const REACHES =
  "Its tools reach this session now; call them as you would any MCP server's.";
/** Where a declined answer's words begin. */
export const SAID = " They said: ";

const ACCESS_OF: Record<string, ConnectAccess> = {
  [askWords.recordReadOnly]: "read",
  [askWords.recordReadWrite]: "write",
};

/** Whether `text` begins with `head`, the server's name in it matched without regard to case. */
const opens = (text: string, head: string): boolean =>
  text.slice(0, head.length).toLowerCase() === head.toLowerCase();

/**
 * The answer {@link connectAnsweredWords} wrote, read back from `result`,
 * for the server the call named (`asked`, as the agent wrote it:
 * the hub matches it without regard to case and answers in the name the
 * fleet gives it); null for any other result (a refusal, the call saying it
 * asked).
 */
export const connectAnswerOf = (
  asked: string,
  result: string
): ConnectAnswer | null => {
  const text = result.trim();
  const declined = `${askWords.recordNotConnected(asked)}.`;
  if (opens(text, declined)) {
    const rest = text.slice(declined.length);
    return {
      outcome: "declined",
      server: text.slice(0, asked.length),
      words: rest.startsWith(SAID) ? rest.slice(SAID.length).trim() : "",
    };
  }
  const connected = askWords.recordConnected(asked);
  const end = text.indexOf(`. ${REACHES}`);
  if (!opens(text, connected) || end === -1) {
    return null;
  }
  const server = text.slice(connected.length - asked.length, connected.length);
  let middle = text.slice(connected.length, end);
  let access: ConnectAccess | null = null;
  const comma = middle.lastIndexOf(", ");
  const tail = comma === -1 ? undefined : ACCESS_OF[middle.slice(comma + 2)];
  if (tail) {
    access = tail;
    middle = middle.slice(0, comma);
  }
  const as = middle.startsWith(" as ") ? middle.slice(4).trim() : "";
  return { outcome: "connected", server, as: as || null, access };
};

/** The answer the message of an answered connect ask tells, read back; null for any other message, and for a sign-in whose session does not hold the tools. */
export const connectToldOf = (message: string): ConnectAnswer | null => {
  const tag = readMarkerTag(message);
  const server = tag?.fields.server;
  if (!(
    tag?.kind === "ask-answered" &&
    tag.fields.kind === "connect" &&
    server
  )) {
    return null;
  }
  return connectAnswerOf(server, tag.rest.slice(tag.rest.indexOf("\n") + 1));
};

/** The request a call's result names (words/ask-lines.ts `connectAskedWords`): the ask it put to the person. */
const ASKED_AS =
  /^\s*Asked the person as [^\n]*?\(request (ask_[0-9a-f-]{36})\)/u;

/** The ask a `connect_ask` call put to the person, by its request id, read off its result; undefined when it put none. */
export const connectAskedAs = (result: string): string | undefined =>
  ASKED_AS.exec(result)?.[1];

const CONNECT_ASK_NAME = /(?:^|_)connect_ask$/u;

/** A tool name that is the connect ask, under any harness's naming of it (`mcp__cawco__…`, `cawco_…`). */
export const isConnectAskTool = (name: string | undefined): boolean =>
  CONNECT_ASK_NAME.test(name ?? "");
