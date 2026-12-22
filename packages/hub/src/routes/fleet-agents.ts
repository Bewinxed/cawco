/**
 * The fleet's subagents.
 */

import { agentProblem, parseAgentFrontMatter } from "@cawco/core/fleet";
import { Elysia, problem, status, t } from "elysia";
import type { Static } from "typebox";
import { undoable } from "../db/trash";
import type { HubContext } from "../hub-context";

/**
 * Why a write naming `expectedHash` may not land on subagent `name`: the
 * stored file when it moved since that read or when "" asked for a new one
 * under a taken name (409), a refusal when the read file is gone (404).
 * Undefined when it may, or when no hash was named.
 */
const agentMoved = (
  db: Pick<HubContext["db"], "listFleetAgents">,
  name: string,
  expectedHash: string | undefined
) => {
  if (expectedHash === undefined) {
    return;
  }
  const current = db.listFleetAgents().find((row) => row.name === name);
  if (!current) {
    return expectedHash === ""
      ? undefined
      : problem(404, {
          code: "no-subagent",
          detail: `the fleet keeps no subagent ${name}`,
        });
  }
  return current.hash === expectedHash ? undefined : status(409, current);
};

export const agentBody = t.Object({
  content: t.String(),
  expectedHash: t.Optional(t.String()),
});

/**
 * A subagent is its markdown file (NEW.md §11): front matter over a body
 * that becomes the system prompt. The file is stored verbatim, and the only
 * thing parsed out of it is what a broken one has to be refused on — the
 * name a delegation asks for, and the description it decides to delegate on.
 * The routes answer these writes, and the admin tools call them directly.
 *
 * `expectedHash` is the hash the writer read, "" for a new file, as the
 * memory routes take it: a save against a row that moved, or a new file
 * under a name that is taken, answers with what is really there. A save that
 * says what is there already is saved, the file as it stands.
 */
export const fleetAgentCalls = ({
  db,
  fanOutAgents,
}: Pick<HubContext, "db" | "fanOutAgents">) => ({
  put: (name: string, body: Static<typeof agentBody>) => {
    const misfit = agentProblem(parseAgentFrontMatter(body.content), name);
    if (misfit) {
      return problem(400, { code: "agent-invalid", detail: misfit });
    }
    const moved = agentMoved(db, name, body.expectedHash);
    if (moved) {
      const stored = db.listFleetAgents().find((row) => row.name === name);
      return stored?.content === body.content ? stored : moved;
    }

    const agent = db.putFleetAgent({ name, content: body.content });
    fanOutAgents();
    return agent;
  },
  /**
   * Forgotten here, and left where it is out there: the `fs` verb has list,
   * read and write and no delete, so every machine keeps the file until Phase
   * B's daemon-side sync can take it away. Discovery then shows the leftover
   * as unmanaged, which is the truth rather than a comforting silence.
   */
  remove: (name: string, expectedHash: string | undefined) => {
    const moved = agentMoved(db, name, expectedHash);
    if (moved) {
      return moved;
    }
    const trashed = db.trash.put({ kind: "agent", key: name }, Date.now());
    if (trashed === undefined) {
      return problem(404, {
        code: "no-subagent",
        detail: `the fleet keeps no subagent ${name}`,
      });
    }
    return undoable(trashed);
  },
});

export const fleetAgentRoutes = (
  ctx: Pick<
    HubContext,
    "db" | "fanOutAgents" | "pushAgents" | "registry" | "unpushable"
  >
) => {
  const { pushAgents, registry, unpushable } = ctx;
  const calls = fleetAgentCalls(ctx);
  return (
    new Elysia()
      .put("/api/fleet/agents/:name", { body: agentBody }, ({ params, body }) =>
        calls.put(params.name, body)
      )
      .delete(
        "/api/fleet/agents/:name",
        { query: t.Object({ expectedHash: t.Optional(t.String()) }) },
        ({ params, query }) => calls.remove(params.name, query.expectedHash)
      )
      // The click for a machine that was asleep when a definition was written, and
      // for one whose home the hub could only work out later. Awaited, so the
      // answer carries what this attempt could not reach rather than the last one.
      .post("/api/fleet/agents/push", async () => {
        await Promise.all(
          registry.machineIds().map((machineId) => pushAgents(machineId))
        );
        return { ok: true, unpushable: Object.fromEntries(unpushable) };
      })
  );
};
