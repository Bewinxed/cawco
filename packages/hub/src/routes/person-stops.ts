/**
 * The person stops a session, or the turn it is in, from a page. Each is a
 * request answered with what became of it, never a frame on the page's
 * socket: a page built for an older wire reads nothing off its socket
 * (`WIRE_PROTOCOL`), and a stop is the last thing it may lose the answer to.
 * The status is the whole answer, with no body whose shape the wire could
 * move: 204 it ended, 202 the stop is recorded and what it waits on is still
 * ending, anything else the problem that says why not.
 */

import { Elysia, problem, t } from "elysia";
import type { HubContext } from "../hub-context";
import { keptRefusal } from "./kept-sends";

export const personStopRoutes = ({
  awaySends,
  db,
  hubAuth,
  interruptByPerson,
  stopByPerson,
}: Pick<
  HubContext,
  "awaySends" | "db" | "hubAuth" | "interruptByPerson" | "stopByPerson"
>) =>
  new Elysia()
    // The session ends, or with `discard` goes with its transcript and its
    // folder: 204 once its machine confirmed, 202 while the sessions it
    // started end first (tree-stops.ts).
    .post(
      "/api/instances/:id/stop",
      { body: t.Object({ discard: t.Optional(t.Boolean()) }) },
      async ({ params, body, request, status }) => {
        const [row] = db.getInstancesByIds([params.id]);
        if (!row) {
          return problem(404, {
            code: "no-session",
            detail: "No session with that id on this hub.",
          });
        }
        const refused = body.discard
          ? keptRefusal({ awaySends, hubAuth }, request, { instanceId: row.id })
          : undefined;
        if (refused) {
          return refused;
        }
        const receipt = await stopByPerson({
          discard: body.discard === true,
          instanceId: row.id,
          machineId: row.machineId,
          requestId: crypto.randomUUID(),
        });
        if (!receipt.ok) {
          return problem(409, {
            code: "session-not-stopped",
            detail: receipt.error ?? "The machine could not stop the session.",
          });
        }
        const [now] = db.getInstancesByIds([row.id]);
        return status(now?.status === "stopping" ? 202 : 204);
      }
    )
    // The turn ends and the session stays, as interrupt_delegate stops one.
    .post(
      "/api/instances/:id/interrupt",
      {
        body: t.Object({
          clientId: t.Optional(t.String()),
          presenceId: t.Optional(t.String()),
        }),
      },
      async ({ params, body, status }) =>
        (await interruptByPerson(params.id, body)) ?? status(204)
    );
