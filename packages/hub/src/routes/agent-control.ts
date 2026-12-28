/**
 * What a machine is asked to do: whether it is busy, updating it, and reading its folder's configuration and commands.
 */

import { accountNameAmong, accountRunsIn } from "@cawco/core/accounts";
import type { Bounded } from "@cawco/core/bounded";
import { INSPECT_CONFIG } from "@cawco/core/fleet";
import { maskInspection } from "@cawco/core/fleet-secrets";
import { harnessName } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { AGENT_BUSY, UPDATE_CAWCO } from "@cawco/core/protocol";
import { CONTROL_FOLDER_COMMANDS } from "@cawco/core/session/controls";
import { secondsOf } from "@cawco/core/time";
import { Elysia, problem, t } from "elysia";
import type { Static } from "typebox";
import { machineAccount } from "../accounts";
import type { HubContext } from "../hub-context";
import {
  awayProblem,
  type CallAnswer,
  silentProblem,
} from "../machine-answers";
import type { MachineReadsContext } from "../machine-reads";
import { unansweredProblem } from "../machine-reads";
import { unreachable } from "../unreachable";
import { harnessSchema } from "./harness-schema";

/** What an update is asked with. */
export const agentUpdateBody = t.Object({
  restartAgent: t.Optional(t.Boolean()),
  force: t.Optional(t.Boolean()),
  // One per press of Install now: the machine acts on a command once.
  commandId: t.Optional(t.String()),
  // The build the person was shown; the machine applies that one only.
  version: t.Optional(t.String()),
});

/**
 * A machine's update, what its route answers: the machine pulls, installs,
 * rebuilds and restarts what it serves, then says what it actually did; a
 * machine not connected is `awayProblem`.
 */
export const agentUpdate =
  (
    ctx: Pick<HubContext, "machineCalls" | "machineName"> & MachineReadsContext
  ) =>
  async (machineId: string, body: Static<typeof agentUpdateBody>) => {
    const { machineName } = ctx;
    const { callAgent } = ctx.machineCalls;
    const answer = await callAgent(machineId, UPDATE_CAWCO, [body]);
    switch (answer.kind) {
      case "unanswered":
        // A machine that restarts the hub as part of its update answers
        // into a socket that no longer exists, so this is not proof that
        // nothing happened — only that the hub stopped hearing about it.
        return answer.reason === "dead"
          ? awayProblem(machineId, ctx.machineFault(machineId, "offline"))
          : silentProblem(
              `${machineName(machineId)} didn't finish the update within ${secondsOf(answer.after)} s. Check it once it's back.`
            );
      case "answered":
        return answer.value.ok
          ? answer.value.result
          : problem(502, {
              code: "update-failed",
              detail: answer.value.error ?? "the update failed",
            });
      default:
        throw unreachable(answer);
    }
  };

export const agentControlRoutes = (
  ctx: Pick<
    HubContext,
    "db" | "machineFault" | "machineName" | keyof MachineReadsContext
  >
) => {
  const { db, machineName } = ctx;
  const { readStoppable } = ctx.machineCalls;
  const update = agentUpdate(ctx);
  /** A read's result, or what the route answers: its machine silent or away, or its refusal as `code`, in the machine's words or `detail`. */
  const resultOr = <T, const Code extends string>(
    machineId: string,
    answer: Bounded<CallAnswer<T>>,
    code: Code,
    detail: string
  ) => {
    switch (answer.kind) {
      case "unanswered":
        return unansweredProblem(ctx, machineId, answer);
      case "answered":
        return answer.value.ok
          ? answer.value.result
          : problem(502, { code, detail: answer.value.error ?? detail });
      default:
        throw unreachable(answer);
    }
  };
  return (
    new Elysia()
      .get("/api/agents/:machineId/busy", async ({ params, request }) => {
        const answer = await readStoppable(params.machineId, AGENT_BUSY, [], {
          caller: "a machine's busy probe",
          signal: request.signal,
        });
        return resultOr(
          params.machineId,
          answer,
          "busy-probe-failed",
          "the busy probe failed"
        );
      })
      // And the update itself: the machine pulls, installs, rebuilds and restarts
      // what it serves, then says what it actually did.
      .post(
        "/api/agents/:machineId/update",
        { body: agentUpdateBody },
        ({ params, body }) => update(params.machineId, body)
      )
      // What a machine really has, fleet or not (NEW.md §11) — and what a session
      // in `cwd` would see. Nothing is stored: this is the machine's own word at
      // the moment it was asked, and a stale copy of it would be worse than none.
      .post(
        "/api/agents/:machineId/inspect",
        { body: t.Object({ cwd: t.Optional(t.String()) }) },
        async ({ params, body, request }) => {
          const answer = await readStoppable(
            params.machineId,
            INSPECT_CONFIG,
            [body.cwd],
            { caller: "a machine's inspection", signal: request.signal }
          );
          switch (answer.kind) {
            case "unanswered":
              return unansweredProblem(ctx, params.machineId, answer);
            case "answered":
              return answer.value.ok
                ? // A machine's own connectors carry their keys: said as set.
                  maskInspection(answer.value.result)
                : problem(502, {
                    code: "config-unread",
                    detail:
                      answer.value.error ??
                      "the machine could not read its config",
                  });
            default:
              throw unreachable(answer);
          }
        }
      )
      // The `/` menu a session of `harness` would open with in `cwd` on this
      // machine on `model`, before one exists: the machine's harness reads it
      // the way that session's own `supportedCommands` does (core
      // `CONTROL_FOLDER_COMMANDS`), so the New Session form lists what the
      // session's composer will. A Claude session's on the account it names,
      // else the machine's. Nothing is stored, like `/inspect` beside it.
      .get(
        "/api/agents/:machineId/commands",
        {
          query: t.Object({
            harness: harnessSchema,
            cwd: t.String({ minLength: 1 }),
            account: t.Optional(t.String()),
            model: t.Optional(t.String()),
          }),
        },
        async ({ params, query, request }) => {
          const named = query.account
            ? db.accounts.get(query.account)
            : undefined;
          // Its harness would make a home of its own in another's account.
          if (named && !accountRunsIn(query.harness, named.provider)) {
            return problem(400, {
              code: "account-other-harness",
              detail: `${accountNameAmong(named, db.accounts.list())} is no ${harnessName(query.harness)} account, so no commands were read on it.`,
            });
          }
          const account = traitsOf(query.harness).accountDir
            ? (query.account ?? machineAccount(db, params.machineId))
            : undefined;
          const answer = await readStoppable(
            params.machineId,
            CONTROL_FOLDER_COMMANDS,
            [query.cwd, account, query.model],
            {
              caller: "a folder's commands",
              harness: query.harness,
              signal: request.signal,
            }
          );
          return resultOr(
            params.machineId,
            answer,
            "config-not-written",
            `${machineName(params.machineId)} could not list the commands of ${query.cwd}`
          );
        }
      )
  );
};
