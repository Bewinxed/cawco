/**
 * What of the person's a deletion would take with it: their messages,
 * comments and answers the hub still keeps for a session, a machine's
 * sessions or a project's, read as they are asked (the question's own line),
 * and the refusal of whoever would delete them without asking.
 */
import { awaySendWords } from "@cawco/core/words/held-sends";
import { Elysia, problem, t } from "elysia";
import type { HubContext } from "../hub-context";

type KeptOf = Parameters<HubContext["awaySends"]["kept"]>[0];

/**
 * Why a deletion of `of` is refused to `request`, when it is not the person
 * asking and the person's messages wait there: their page's question names
 * them first, and an agent's request names them to nobody.
 */
export const keptRefusal = (
  ctx: Pick<HubContext, "awaySends" | "hubAuth">,
  request: Request,
  of: KeptOf
) => {
  if (ctx.hubAuth.callerOf(request, null).kind === "owner") {
    return;
  }
  const kept = ctx.awaySends.kept(of);
  return kept > 0
    ? problem(403, {
        code: "person-messages-wait",
        detail: awaySendWords.refusedToAgents(kept),
      })
    : undefined;
};

export const keptSendRoutes = ({ awaySends }: Pick<HubContext, "awaySends">) =>
  new Elysia().get(
    "/api/kept-sends",
    {
      query: t.Object({
        kind: t.UnionEnum(["machine", "project", "session"]),
        id: t.String({ minLength: 1 }),
      }),
    },
    ({ query: { id, kind } }) => {
      const of: Record<typeof kind, KeptOf> = {
        machine: { machineId: id },
        project: { projectId: id },
        session: { instanceId: id },
      };
      return { count: awaySends.kept(of[kind]) };
    }
  );
