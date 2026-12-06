/**
 * The fleet's denied tools (core `FleetConfig.deniedTools`): what every
 * session is denied, each with the tool it is told to use instead, if any.
 * Each machine takes a change on its next fleet sync, and a session as it
 * starts. The routes answer these, and the admin tools call them directly.
 */
import type { FleetDeniedTool } from "@cawco/core/fleet";
import { deniedToolWords } from "@cawco/core/words/denied-tools";
import { Elysia, problem, t } from "elysia";
import type { Static } from "typebox";
import type { HubContext } from "../hub-context";

export const deniedToolBody = t.Object({
  useInstead: t.Optional(t.String()),
});

export const deniedToolCalls = ({
  db,
  fleetChanged,
}: Pick<HubContext, "db" | "fleetChanged">) => ({
  list: (): FleetDeniedTool[] => db.deniedTools(),
  put: (tool: string, body: Static<typeof deniedToolBody>) => {
    const name = tool.trim();
    if (!name) {
      return problem(400, {
        code: "denied-tool-invalid",
        detail: deniedToolWords.blankTool,
      });
    }
    const useInstead = body.useInstead?.trim();
    if (body.useInstead !== undefined && !useInstead) {
      return problem(400, {
        code: "denied-tool-invalid",
        detail: deniedToolWords.blankInstead(name),
      });
    }
    const row: FleetDeniedTool = {
      tool: name,
      ...(useInstead ? { useInstead } : {}),
    };
    db.putDeniedTool(row);
    // Every machine is sent the policy item again; a session takes it as
    // it starts.
    fleetChanged(`the fleet's denied tools changed: ${name}`);
    return row;
  },
  remove: (tool: string) => {
    if (!db.removeDeniedTool(tool)) {
      return problem(404, {
        code: "no-denied-tool",
        detail: deniedToolWords.notDenied(tool),
      });
    }
    fleetChanged(`the fleet's denied tools changed: ${tool}`);
    return { removed: tool };
  },
});

/** `GET /api/denied-tools`, `PUT /api/denied-tools/:tool`, `DELETE /api/denied-tools/:tool`. */
export const deniedToolRoutes = (
  ctx: Pick<HubContext, "db" | "fleetChanged">
) => {
  const calls = deniedToolCalls(ctx);
  return new Elysia()
    .get("/api/denied-tools", () => calls.list())
    .put(
      "/api/denied-tools/:tool",
      { body: deniedToolBody },
      ({ params, body }) => calls.put(params.tool, body)
    )
    .delete("/api/denied-tools/:tool", ({ params }) =>
      calls.remove(params.tool)
    );
};
