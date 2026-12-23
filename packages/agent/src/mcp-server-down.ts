/** A remote MCP server's answer on its way to a harness, one for a server that is down named as such. */
import { isOwnAnswer, isServerDown } from "@cawco/core/fleet-fault-reason";
import { HOP_BY_HOP_HEADERS } from "@cawco/core/preview/hop-headers";
import { mcpGateWords } from "@cawco/core/words/mcp-gate";
import { fieldOf } from "./json-field";

/** An answer's headers as the gateway hands them on: fetch hands the body on decoded, so its encoding and length go, with the connection's own headers. */
export const answerHeaders = (response: Response): Headers => {
  const outgoing = new Headers(response.headers);
  for (const name of [
    "Content-Encoding",
    "Content-Length",
    ...HOP_BY_HOP_HEADERS,
  ]) {
    outgoing.delete(name);
  }
  return outgoing;
};

/** Whether a body is JSON-RPC, so its harness reads it as a message. */
const isJsonRpc = (body: string): boolean => {
  try {
    return fieldOf(JSON.parse(body), "jsonrpc") !== undefined;
  } catch {
    return false;
  }
};

/**
 * A remote server's answer as a harness is handed it: a gateway's for a
 * server that is down says so with its status, the raw answer after it.
 * The MCP SDK's error holds a body and drops its status, so an empty 502
 * told a harness nothing. An answer in JSON-RPC is the server's own, and
 * one of CawCo's (hub fleet-mcp.ts `forward`) says why itself: both go on
 * as they came.
 */
export async function namedDown(
  name: string,
  response: Response
): Promise<Response> {
  if (!isServerDown(response.status)) {
    return response;
  }
  const said = await response.text();
  const { status } = response;
  const headers = answerHeaders(response);
  if (isJsonRpc(said) || isOwnAnswer(said)) {
    return new Response(said, { status, headers });
  }
  headers.set("Content-Type", "text/plain; charset=utf-8");
  return new Response(
    mcpGateWords.serverDown(decodeURIComponent(name), status, said.trim()),
    { status, headers }
  );
}
