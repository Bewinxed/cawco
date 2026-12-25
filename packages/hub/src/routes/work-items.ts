/**
 * Work items: starting, waiting on, finishing and reading them.
 */

import { NAMED_KINDS } from "@cawco/core/linked";
import { Elysia, ElysiaStatus, problem, t, ValidationError } from "elysia";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";

import { BUDGET, LANDS } from "../tasks";
import { firstValidationIssue } from "../validation-issue";
import { workItemCalls } from "../work-item-calls";
import { SESSION_TITLE_DESCRIPTION } from "../work-items";
import { workItemOut } from "../work-out";
import { harnessSchema } from "./harness-schema";
import { sessionCallerRefusal } from "./session-caller";

export const workItemRoutes = (
  ctx: Pick<
    HubContext,
    | "coldWork"
    | "db"
    | "delegatedAttempt"
    | "discardAsked"
    | "discarded"
    | "identities"
    | "linked"
    | "placeWhere"
    | "sessionName"
    | "places"
    | "treeStops"
    | "workItems"
  >
) => {
  const { identities, workItems } = ctx;
  // The same calls a session's tools make (work-item-calls.ts), after this
  // door's checks of who calls and what the body holds.
  const calls = workItemCalls(ctx);
  return (
    new Elysia()
      // A session's delegates as a view of it opens; `work_item` frames keep
      // them live. `ended=plan`: with every ended one its present plan has a
      // step for, which a write of that plan may move with no frame
      // (work-items.ts `placeOnSteps`), so it is read again as the plan moves.
      .get(
        "/api/work-items",
        {
          query: t.Object({
            parent: t.String(),
            ended: t.Optional(t.Literal("plan")),
          }),
        },
        ({ query }) =>
          workItems.delegatesOf(query.parent, query.ended === "plan")
      )

      // Delegation: one work item, in a new workspace or as the follow-up in
      // an existing one. The hub validates, files and spawns it all here —
      // `delegate` is nothing but this request (see work-items.ts).
      .post(
        "/api/work-items",
        {
          ...hidden,
          body: t.Object({
            parentInstanceId: t.String({ minLength: 1 }),
            prompt: t.String(),
            title: t.String(),
            type: t.Optional(t.String()),
            harness: t.Optional(harnessSchema),
            model: t.Optional(t.String()),
            account: t.Optional(t.String()),
            skills: t.Optional(t.Array(t.String())),
            mayStart: t.Optional(t.Array(t.String())),
            // Its session starts clean (core `SpawnPayload.clean`).
            clean: t.Optional(t.Boolean()),
            cwd: t.Optional(t.String()),
            machineId: t.Optional(t.String()),
            workspace: t.Optional(t.String()),
            from: t.Optional(t.String()),
            fork: t.Optional(t.Boolean()),
            // Each a path or a held kind (hub handed-input.ts), checked in words by work-items.
            inputs: t.Optional(t.Array(t.Unknown())),
            lands: t.Optional(LANDS),
            host: t.Optional(t.Boolean()),
            outputs: t.Optional(t.Array(t.String())),
            group: t.Optional(t.String()),
            owns: t.Optional(t.Array(t.String())),
            budget: t.Optional(BUDGET),
            // The task of the caller's project it is an attempt at (dispatch.ts `AttemptAsk`).
            task: t.Optional(t.String({ minLength: 1 })),
          }),
          // A 400 that says which field is missing or malformed, in words:
          // a delegate without a title is refused, never named from its brief.
          error({ error }) {
            if (error instanceof ValidationError) {
              const first = firstValidationIssue(error);
              // A missing field has no path of its own; its name is in params.
              const field =
                first?.params?.requiredProperties?.[0] ??
                first?.path.slice(1) ??
                "";
              return problem(400, {
                code: "title-required",
                detail:
                  field === "title"
                    ? `title is required: ${SESSION_TITLE_DESCRIPTION}`
                    : `${field || "body"}: ${first?.message ?? error.message}`,
              });
            }
          },
        },
        async ({ body, request, server }) => {
          server?.timeout(request, 0);
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.parentInstanceId,
            "Session credential does not belong to the work item's parent"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          return await calls.delegate(body);
        }
      )
      // `finish_item`: the hub lands the item and answers what the tool
      // returns. A landing may wait its turn behind others, so the HTTP idle
      // timer does not apply.
      .post(
        "/api/work-items/finish",
        {
          ...hidden,
          body: t.Object({
            instanceId: t.String({ minLength: 1 }),
            headline: t.String({ minLength: 1 }),
            summary: t.String(),
            acceptance: t.Optional(
              t.Array(
                t.Object({
                  line: t.String(),
                  met: t.Boolean(),
                  evidence: t.String(),
                })
              )
            ),
            findings: t.Optional(
              t.Array(t.Object({ title: t.String(), detail: t.String() }))
            ),
            blocked: t.Optional(
              t.Object({ command: t.String(), error: t.String() })
            ),
            artifacts: t.Optional(t.Array(t.String({ minLength: 1 }))),
            links: t.Optional(
              t.Array(
                t.Object({
                  kind: t.UnionEnum(NAMED_KINDS),
                  url: t.String({ minLength: 1 }),
                  title: t.Optional(t.String()),
                  state: t.Optional(t.String()),
                  undo: t.Optional(t.Boolean()),
                })
              )
            ),
          }),
        },
        async ({ body, request, server }) => {
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.instanceId,
            "Session credential does not belong to the finishing instanceId"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          server?.timeout(request, 0);
          const { instanceId, ...finished } = body;
          const text = await workItems.finishItem(instanceId, finished);
          return text instanceof ElysiaStatus ? text : { text };
        }
      )
      // `stop_delegate`: a delegate and its tree stopped by its parent or its
      // project's conversation (tree-stops.ts), answering how many sessions under it
      // end first. Its report comes once every end is confirmed.
      .post(
        "/api/work-items/stop",
        {
          ...hidden,
          body: t.Object({
            from: t.String({ minLength: 1 }),
            instanceId: t.String({ minLength: 1 }),
          }),
        },
        ({ body, request }) => {
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.from,
            "Session credential does not belong to the stop's requester"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          // A delegate named by a former id is stopped by its id now.
          return calls.stop(body.from, body.instanceId);
        }
      )
      // `stop_delegate` on a queued delegate: withdrawn by its parent or its
      // project's conversation; 404 when the target names no queued delegate.
      .post(
        "/api/work-items/queued/withdraw",
        {
          ...hidden,
          body: t.Object({
            from: t.String({ minLength: 1 }),
            target: t.String({ minLength: 1 }),
          }),
        },
        ({ body, request }) => {
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.from,
            "Session credential does not belong to the withdraw's requester"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          const text = workItems.withdrawQueued(body.from, body.target);
          if (text instanceof ElysiaStatus) {
            return text;
          }
          return text === undefined
            ? problem(404, {
                code: "no-queued-delegate",
                detail: `no queued delegate ${body.target}`,
              })
            : { text };
        }
      )
      // A work item whole: what a commit's or a file's chip opens (dashboard
      // reference-things.svelte.ts), and what tools read.
      .get("/api/work-items/:id", ({ params }) => {
        const item = workItems.item(params.id);
        return item
          ? workItemOut(
              item,
              ctx.db.workItemOutputs(item.id),
              ctx.db.workItemWaits(item.id)
            )
          : problem(404, {
              code: "no-work-item",
              detail: `no work item ${params.id}`,
            });
      })
      // What the item made, read now (linked.ts): the artifacts its report
      // named, whether its landing has a diff to draw, and each linked result
      // with its live state.
      .get(
        "/api/work-items/:id/made",
        async ({ params }) =>
          (await ctx.linked.made(params.id)) ??
          problem(404, {
            code: "no-work-item",
            detail: `no work item ${params.id}`,
          })
      )
      // The diff the item's landing put on origin (linked.ts `diff`), or why
      // it could not be read.
      .get(
        "/api/work-items/:id/diff",
        async ({ params }) =>
          (await ctx.linked.diff(params.id)) ??
          problem(404, {
            code: "no-landed-diff",
            detail: `work item ${params.id} landed no commit`,
          })
      )
      // What the item's workspace holds on no remote now (workspaces.ts
      // `unlandedOf`), or why it could not be read: what `stop_delegate`
      // answers its caller about the hold its stop leaves.
      .get("/api/work-items/:id/unlanded", hidden, async ({ params }) => {
        const read = await calls.unlandedOf(params.id);
        return (
          read ??
          problem(404, {
            code: "no-work-item",
            detail: `no work item ${params.id}`,
          })
        );
      })
  );
};
