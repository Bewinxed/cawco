import { IMAGE_PROVIDERS } from "@cawco/core/image-generation";
import { Elysia, problem, t } from "elysia";
import { hidden } from "../hidden";
import type { HubContext } from "../hub-context";
import type { MachineReadsContext } from "../machine-reads";
import { mediaCalls } from "../session-calls";

export const instanceMediaRoutes = (
  ctx: Pick<
    HubContext,
    | "db"
    | "lifetime"
    | "machineCalls"
    | "sessionPulls"
    | "sessionWorkspace"
    | "writes"
  > &
    MachineReadsContext
) => {
  const { forgePost, generateImage } = mediaCalls(ctx);
  return (
    new Elysia()
      // A session's forge_post, through the write door (writes.ts): what
      // it says is the tool's answer; a write that did not go is a refusal
      // in its words.
      .post(
        "/api/instances/:id/forge-post",
        {
          ...hidden,
          body: t.Object({
            repo: t.Optional(t.String({ minLength: 1 })),
            op: t.Any(),
          }),
        },
        ({ params, body, request, server }) => {
          server?.timeout(request, 0);
          return forgePost(params.id, body);
        }
      )
      // A request recorded on the session that opened it, by the person
      // (session-pulls.ts, via `person`): one opened where the hub saw it
      // nowhere, so its updates reach that session from now on.
      .post(
        "/api/instances/:id/pulls",
        { ...hidden, body: t.Object({ url: t.String({ minLength: 1 }) }) },
        ({ params, body }) => {
          const owned = ctx.sessionPulls.own(params.id, body.url, "person");
          return owned
            ? {
                ...owned,
                pulls:
                  ctx.db.sessionPulls.ofSessions([params.id]).get(params.id) ??
                  [],
              }
            : problem(400, {
                code: "pull-unowned",
                detail: `Nothing was recorded: ${body.url} names no pull or merge request, or ${params.id} no session.`,
              });
        }
      )
      .post(
        "/api/instances/:id/generate-image",
        {
          body: t.Object({
            prompt: t.String(),
            output_path: t.String(),
            reference_images: t.Optional(t.Array(t.String())),
            size: t.Optional(t.String()),
            quality: t.Optional(
              t.Union([
                t.Literal("auto"),
                t.Literal("low"),
                t.Literal("medium"),
                t.Literal("high"),
              ])
            ),
            provider: t.Optional(t.UnionEnum(IMAGE_PROVIDERS)),
            model: t.Optional(t.String()),
          }),
        },
        ({ params, body, request, server }) => {
          server?.timeout(request, 0);
          return generateImage(params.id, body);
        }
      )
  );
};
