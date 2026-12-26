/**
 * The machines the hub knows: reading them, their media, and removing one.
 */

import { Elysia, problem, t } from "elysia";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import { awayProblem, silentProblem } from "../machine-answers";
import type { MachineReadsContext } from "../machine-reads";
import { keptRefusal } from "./kept-sends";

export const agentListRoutes = ({
  board,
  machineFault,
  machineRow,
}: Pick<HubContext, "board" | "machineFault" | "machineRow">) =>
  new Elysia()
    // The fleet's list is the person's. A machine reads its own row alone,
    // by its own id (hub-auth.ts): what its CLI's health, install and
    // service checks ask.
    .get("/api/agents", () => board.machines())
    .get("/api/agents/:machineId", hidden, ({ params }) => {
      const row = machineRow(params.machineId);
      return row
        ? row
        : problem(404, {
            code: "no-machine",
            detail: machineFault(params.machineId, "unknown"),
          });
    });

export const agentMediaRoutes = ({
  awaySends,
  contact,
  db,
  forgetInstances,
  hubAuth,
  machineCredentials,
  machineFault,
  machineRemoved,
  readMachineMedia,
  registry,
  sshTunnels,
}: Pick<
  HubContext,
  | "awaySends"
  | "contact"
  | "db"
  | "forgetInstances"
  | "hubAuth"
  | "machineCredentials"
  | "machineFault"
  | "machineRemoved"
  | "readMachineMedia"
  | "registry"
  | "sshTunnels"
> &
  MachineReadsContext) =>
  new Elysia()
    // What a restart polls to find a moment that cuts nothing in half.
    // A picture or video on a machine's disk, for the transcript's cards. No
    // caching: the file is the agent's working state and may be rewritten or
    // removed between two looks.
    .get(
      "/api/agents/:machineId/media",
      { query: t.Object({ path: t.String() }) },
      async ({ params, query, set }) => {
        const answer = await readMachineMedia(params.machineId, query.path);
        if (answer === "offline") {
          return awayProblem(
            params.machineId,
            machineFault(params.machineId, "offline")
          );
        }
        if (answer === "timeout") {
          return silentProblem(machineFault(params.machineId, "silent"));
        }
        if ("refused" in answer) {
          return problem(404, {
            code: "agent-refused",
            detail: answer.refused,
          });
        }
        // A video element asks for ranges, and Safari plays nothing from a
        // server that answers a range with the whole file: Elysia answers a
        // Blob's `Range` itself (200, 206, 416).
        set.headers["Content-Type"] = answer.mediaType;
        // On the dashboard's own origin: an SVG opened on its own runs nothing.
        set.headers["Content-Security-Policy"] = "sandbox; default-src 'none'";
        set.headers["X-Content-Type-Options"] = "nosniff";
        set.headers["Cache-Control"] = "no-store";
        return new Blob([answer.bytes]);
      }
    )
    // Forgetting a machine the fleet no longer has. Only an offline one: a
    // connected daemon would register straight back, and its sessions are
    // live. Nothing on the machine is touched — if its agent ever starts
    // again it rejoins as new, and its stored transcripts come back with it.
    // One never listed (admitted, or added over SSH, whose agent never
    // proved its key) has no row, and what the hub holds for it goes all
    // the same: its key, its held connection, its SSH connection.
    .delete("/api/agents/:machineId", ({ params, request }) => {
      const row = db.machineFactsOf(params.machineId);
      if (!row) {
        if (!(
          hubAuth.holdsMachine(params.machineId) ||
          sshTunnels.holds(params.machineId)
        )) {
          return problem(404, {
            code: "no-machine",
            detail: "No machine with that id on this hub.",
          });
        }
        hubAuth.forgetMachine(params.machineId);
        sshTunnels.forget(params.machineId);
        return { sessions: 0 };
      }
      if (registry.agent(params.machineId)) {
        return problem(409, {
          code: "online-stop-agent-first",
          detail: `${row.hostname} is online. Stop its agent first, then remove it.`,
        });
      }
      const refused = keptRefusal({ awaySends, hubAuth }, request, {
        machineId: params.machineId,
      });
      if (refused) {
        return refused;
      }
      machineRemoved(params.machineId);
      const gone = db.deleteMachine(params.machineId);
      forgetInstances(gone.instanceIds);
      contact.forget(params.machineId);
      // A removed machine proves nothing to the git remote any more.
      machineCredentials.forget(params.machineId);
      // Its key, a connection held for it and a refusal go too: if it
      // comes back, the person admits it again.
      hubAuth.forgetMachine(params.machineId);
      // The hub's SSH connection to it, if it was added over SSH, ends.
      sshTunnels.forget(params.machineId);
      // The frame that carries the machine list: every dashboard drops the
      // machine and its sessions without a reload.
      return { sessions: gone.instanceIds.length };
    });
