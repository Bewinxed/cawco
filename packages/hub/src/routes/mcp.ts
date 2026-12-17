/**
 * The hub's MCP endpoints: CawCo's own tools and each fleet server's relay.
 */

import { isRecord } from "@cawco/core/is-record";
import { Elysia, problem } from "elysia";
import type { createDelegationMcp } from "../delegation-mcp";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import { hubRestartingAnswer, waitsForHubRestart } from "../restart-holds";
import { mcpRefused } from "../tool-call-keys";

/** The `tools/call` in an MCP body (or batch) that waits out the hub's restart, by its id; undefined when none does. */
const restartWaiter = (body: unknown): { id: unknown } | undefined => {
  for (const message of Array.isArray(body) ? body : [body]) {
    const params = isRecord(message) ? message.params : undefined;
    if (
      isRecord(message) &&
      message.method === "tools/call" &&
      isRecord(params) &&
      typeof params.name === "string" &&
      waitsForHubRestart(params.name)
    ) {
      return { id: message.id };
    }
  }
  return undefined;
};

export const mcpRoutes = (
  {
    fleetMcp,
    hubAuth,
    toolCallKeys,
  }: Pick<HubContext, "fleetMcp" | "hubAuth" | "toolCallKeys">,
  delegationMcp: ReturnType<typeof createDelegationMcp>
) =>
  new Elysia()
    .all("/mcp/cawco", hidden, ({ request, body, server }) => {
      // A call that came in while the hub restarts waits it out, before its key is taken (restart-holds.ts).
      const waiting = restartWaiter(body);
      if (waiting) {
        return hubRestartingAnswer(waiting.id);
      }
      // Tool deadlines govern long calls; the HTTP idle timer must not cut them short.
      server?.timeout(request, 0);
      return toolCallKeys.once(
        request,
        () => delegationMcp.handle(request, body),
        (words) => mcpRefused(body, words)
      );
    })
    .all(
      "/mcp/fleet/:name",
      { ...hidden, parse: "none" },
      ({ params, request, server }) => {
        // A Bearer that names no session is no credential: refused as
        // CawCo's own endpoint refuses it, before any server is relayed.
        const caller = hubAuth.callerOf(request, null);
        if (caller.kind === "session" && caller.instanceId === null) {
          return problem(401, {
            code: "invalid-session-credential",
            detail: "Invalid session credential",
          });
        }
        server?.timeout(request, 0);
        return fleetMcp.forward(params.name, request);
      }
    );
