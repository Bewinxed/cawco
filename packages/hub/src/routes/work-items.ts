/**
 * Work items: starting, waiting on, finishing and reading them.
 */

import { NAMED_KINDS } from "@cawco/core/linked";
import { Elysia, ElysiaStatus, problem, t, ValidationError } from "elysia";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import type { LandedFile } from "../landed";

import { BUDGET, LANDS } from "../tasks";
import { firstValidationIssue } from "../validation-issue";
import { workItemCalls } from "../work-item-calls";
import { WAIT_ITEM_LIMIT } from "../work-item-state";
import { SESSION_TITLE_DESCRIPTION } from "../work-items";
import { workItemOut } from "../work-out";
import { harnessSchema } from "./harness-schema";
import { sessionCallerRefusal } from "./session-caller";

/**
 * The most of a landing's patch a report draws in place: the diff box shows
 * one file at a time, and a patch past this opens on its forge instead.
 */
const DRAWN_PATCH_MAX = 1024 * 1024;

/** A landing's diff as a report draws it (`GET /api/work-items/:id/diff`). */
export interface DrawnDiff {
  /** Whether the patch was longer than {@link DRAWN_PATCH_MAX}. */
  cut: boolean;
  files: LandedFile[];
  patch: string;
  range: string;
  /** Why it could not be read; null when it was. */
  unread: string | null;
}

export const workItemRoutes = (
  ctx: Pick<
    HubContext,
    | "coldWork"
    | "db"
    | "delegateTypeFor"
    | "delegatedAttempt"
    | "discardAsked"
    | "discarded"
    | "identities"
    | "linked"
    | "placeWhere"
    | "readLandedDiff"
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
      // A parent's delegate tray as it opens; `work_item` frames keep it live.
      .get(
        "/api/work-items",
        { query: t.Object({ parent: t.String() }) },
        ({ query }) => workItems.trayOf(query.parent)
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
      .post(
        "/api/work-items/wait",
        {
          ...hidden,
          body: t.Object(
            {
              instanceId: t.String({ minLength: 1 }),
              minutes: t.Integer({
                minimum: 1,
              }),
              reason: t.String({ minLength: 1 }),
            },
            { additionalProperties: false }
          ),
          error({ error }) {
            if (error instanceof ValidationError) {
              return problem(400, {
                code: "wait-item-limit",
                detail: WAIT_ITEM_LIMIT,
              });
            }
          },
        },
        ({ body, request }) => {
          const stranger = sessionCallerRefusal(
            identities,
            request,
            body.instanceId,
            "Session credential does not belong to the waiting instanceId"
          );
          if (stranger !== undefined) {
            return stranger;
          }
          const text = workItems.waitItem(
            body.instanceId,
            body.minutes,
            body.reason
          );
          return text instanceof ElysiaStatus ? text : { text };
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
      // What the item made, read now: the artifacts its report named, whether
      // its landing has a diff to draw, and each linked result with its live
      // state (linked.ts): what a report's result chips draw.
      .get("/api/work-items/:id/made", async ({ params }) => {
        const made = await ctx.linked.made(params.id);
        return (
          made ??
          problem(404, {
            code: "no-work-item",
            detail: `no work item ${params.id}`,
          })
        );
      })
      // The diff the item's landing put on origin, drawn in place in its
      // report (landed.ts `landedDiff`): every file it changed, and the
      // patch's first bytes, `cut` when there was more; why it could not be
      // read (`unread`), the rest empty, when it was not.
      .get("/api/work-items/:id/diff", async ({ params }) => {
        const item = workItems.item(params.id);
        if (!item?.landedSha) {
          return problem(404, {
            code: "no-landed-diff",
            detail: `work item ${params.id} landed no commit`,
          });
        }
        const read = await ctx.readLandedDiff(
          item,
          item.landedSha,
          DRAWN_PATCH_MAX
        );
        const answer: DrawnDiff =
          "unread" in read
            ? {
                unread: read.unread,
                range: "",
                files: [],
                patch: "",
                cut: false,
              }
            : {
                unread: null,
                range: read.range,
                files: read.files,
                patch: read.patch.slice(0, DRAWN_PATCH_MAX),
                cut: read.patch.length > DRAWN_PATCH_MAX,
              };
        return answer;
      })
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
