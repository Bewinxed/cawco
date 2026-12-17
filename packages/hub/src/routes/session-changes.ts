/**
 * A session's changes, for its own pane (its Changes): its working folder's
 * whole change, read on its machine in one read (core
 * `CONTROL_FOLDER_PATCH`), beside the files the person marked viewed; and
 * each mark as it is made, told to every screen.
 */
import {
  CONTROL_FOLDER_PATCH,
  knowsNotControl,
  type SessionChanges,
} from "@cawco/core/session/controls";
import { sessionSideWords } from "@cawco/core/words/session-side";
import { Elysia, problem, t } from "elysia";
import type { HubContext } from "../hub-context";
import { type MachineReadsContext, unansweredProblem } from "../machine-reads";
import { unreachable } from "../unreachable";

export const sessionChangesRoutes = (
  ctx: Pick<HubContext, "machineName" | keyof MachineReadsContext>
) => {
  const { db, machineCalls, machineName, registry } = ctx;
  /** Session `asked`'s row, under the id it has now; or why there is none. */
  const sessionOf = (asked: string) => {
    const [row] = db.getInstancesByIds([db.instanceIdOf(asked)]);
    return (
      row ??
      problem(404, {
        code: "no-session",
        detail: "No session with that id on this hub.",
      })
    );
  };
  return (
    new Elysia()
      .get("/api/instances/:id/changes", async ({ params, request }) => {
        const row = sessionOf(params.id);
        if (!("id" in row)) {
          return row;
        }
        if (!(row.machineId && row.cwd)) {
          return {
            change: { repo: false },
            viewed: {},
          } satisfies SessionChanges;
        }
        const answer = await machineCalls.readStoppable(
          row.machineId,
          CONTROL_FOLDER_PATCH,
          [row.cwd],
          {
            caller: "a session's changes",
            signal: request.signal,
            whileAway: "answer",
          }
        );
        switch (answer.kind) {
          case "unanswered":
            return unansweredProblem(ctx, row.machineId, answer);
          case "answered":
            break;
          default:
            throw unreachable(answer);
        }
        const { value } = answer;
        if (value.ok) {
          return {
            change: value.result,
            viewed: db.sessionViewed.of(row.id),
          } satisfies SessionChanges;
        }
        const said = value.error ?? sessionSideWords.unread;
        return problem(502, {
          code: "changes-unread",
          detail: knowsNotControl(new Error(said), CONTROL_FOLDER_PATCH)
            ? sessionSideWords.machineBehind(machineName(row.machineId))
            : said,
        });
      })
      // The mark goes to every screen, the one that made it included: what a
      // screen shows is what the hub holds.
      .put(
        "/api/instances/:id/viewed",
        {
          body: t.Object({
            path: t.String(),
            /** What the file held as it was viewed (its digest in the change); null marks it not viewed. */
            digest: t.Nullable(t.String()),
          }),
        },
        ({ params, body: { path, digest }, status }) => {
          const row = sessionOf(params.id);
          if (!("id" in row)) {
            return row;
          }
          db.sessionViewed.set(row.id, path, digest);
          registry.broadcast({
            verb: "frames",
            machineId: "hub",
            payload: {
              kind: "changes.viewed",
              sessionId: row.id,
              path,
              digest,
            },
          });
          return status(204);
        }
      )
  );
};
