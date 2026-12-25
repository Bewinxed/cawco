/** What a connect ask's answer says. */

import type { ConnectAccess, ConnectAnswer } from "../act-asks";
import { REACHES, SAID } from "../connect-ask";
import { askWords } from "./asks";

/** An access as the agent and the record say it. */
export const accessWords = (access: ConnectAccess): string =>
  access === "read" ? askWords.recordReadOnly : askWords.recordReadWrite;

/** An access as the card's choice names it. */
export const accessLabel = (access: ConnectAccess): string =>
  access === "read" ? askWords.readOnly : askWords.readWrite;

const NOT_NOW = " They said not now.";

/** What the record line says of an answer: who it connected to, as whom and with what access; or that it is not connected. */
export const connectRecordLine = (answer: ConnectAnswer): string => {
  if (answer.outcome === "declined") {
    return askWords.recordNotConnected(answer.server);
  }
  const head = answer.as
    ? askWords.recordConnectedAs(answer.server, answer.as)
    : askWords.recordConnected(answer.server);
  return `${head}${answer.access ? `, ${accessWords(answer.access)}` : ""}`;
};

/**
 * What the asking agent reads. Its first sentence is what the record line
 * says: "Connected figma as you@example.com, read-only." or "figma not
 * connected." with the person's words after it.
 */
export const connectAnsweredWords = (answer: ConnectAnswer): string => {
  if (answer.outcome === "declined") {
    const words = answer.words.trim();
    return `${connectRecordLine(answer)}.${words ? `${SAID}${words}` : NOT_NOW}`;
  }
  return `${connectRecordLine(answer)}. ${REACHES}`;
};

/** What a session launches with of the fleet's MCP servers that wait on the person's sign-in (hub launches.ts `launchInstructions`). Its model alone reads it. */
export const signInsWords = {
  /** What it is named among the session's instructions. */
  path: "MCP servers that wait for a sign-in",
  waiting: (servers: readonly string[]) => {
    const one = servers.length === 1;
    return `${one ? "This MCP server waits" : "These MCP servers wait"} for the person to sign in, so ${one ? "its" : "their"} tools are not in this session: ${servers.join(", ")}. When the work needs one, ask for its sign-in with connect_ask; its tools come once the person has signed in.`;
  },
};
