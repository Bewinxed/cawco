/**
 * What the person has seen and what waits on them: unanswered hand-offs, the pending envelopes and Needs you's artifacts.
 */

import { archiveRefusal } from "@cawco/core/archive";
import type {
  ArtifactNeedsFrame,
  ArtifactNeedsRead,
} from "@cawco/core/artifact-needs";
import { ANSWER_ACTS } from "@cawco/core/asks";
import { pageOrigin } from "@cawco/core/browser-gate";
import type { ParkedAsk } from "@cawco/core/frames";
import type { NeedsRowsRead } from "@cawco/core/needs-rows";
import type { Envelope } from "@cawco/core/protocol";
import { PermissionResultSchema } from "@cawco/core/stored-shapes";

import { Elysia, problem, t } from "elysia";
import { AskCard } from "../ask-presentation";
import { addressOf } from "../client-address";
import { askedFrom } from "../hub-auth";
import type { HubContext } from "../hub-context";
import { partUnreadProblem } from "../machine-answers";
import { isUnread, mediaAnswer } from "../media-parts";
import { askCollapseId, turnCollapseId } from "../notifications";
import { answerPermission } from "../pending";
import { ANSWER_UNREAD } from "../relay-control";

export const pendingRoutes = ({
  archiveView,
  artifactLane,
  askShown,
  db,
  handoffs,
  hubAuth,
  machineFault,
  needsRows,
  notifications,
  pending,
}: Pick<
  HubContext,
  | "archiveView"
  | "artifactLane"
  | "askShown"
  | "db"
  | "handoffs"
  | "hubAuth"
  | "machineFault"
  | "needsRows"
  | "notifications"
  | "pending"
>) =>
  new Elysia()
    // The owner looked at these sessions (a tab in front, after it ended)
    // or archived them off Finished. Every dashboard hears it on the
    // instance list it already reads.
    .post(
      "/api/seen",
      {
        body: t.Object({
          ids: t.Array(t.String(), { minItems: 1 }),
          /**
           * `archive`: taken off Finished without opening it, refused for
           * anything still doing something (`archiveRefusal`). `look`: the
           * owner had it in front after it ended, which is always so.
           * `unarchive`: clears the mark, so a session that ended is in
           * Finished again; keep-alive stays as it is.
           */
          kind: t.Union([
            t.Literal("archive"),
            t.Literal("look"),
            t.Literal("unarchive"),
          ]),
        }),
      },
      ({ body }) => {
        if (body.kind === "archive") {
          const view = archiveView();
          const refused = body.ids.flatMap((id) => {
            const why = archiveRefusal(id, view);
            return why ? [`${id}: ${why}`] : [];
          });
          if (refused.length > 0) {
            return problem(409, {
              code: "not-archived-still-doing",
              detail: `Not archived, still doing something. ${refused.join(" ")}`,
            });
          }
        }
        const instanceIds = body.ids;
        if (body.kind === "archive") {
          for (const id of instanceIds) {
            db.updateKeepAlive(id, {
              keepAliveEnabled: false,
              keepAliveStopped: null,
            });
          }
        }
        const at = body.kind === "unarchive" ? null : new Date();
        db.markSeen(instanceIds, at);
        // Done (an archive) takes it off the sidebar's Recent list until
        // the person writes to it again; an unarchive puts it back.
        if (body.kind !== "look") {
          db.markDone(instanceIds, at);
        }
        if (body.kind === "look") {
          // Looked at: a session's finished turn or failure and its
          // asks are read, so their notifications come down.
          const looked = new Set(instanceIds);
          notifications.clear(
            [
              ...instanceIds.map((id) => turnCollapseId(id)),
              ...pending
                .list()
                .flatMap((parked) =>
                  parked.requestId &&
                  parked.instanceId &&
                  looked.has(parked.instanceId)
                    ? [askCollapseId(parked.requestId)]
                    : []
                ),
            ],
            "look"
          );
        }
        return { at: at?.getTime() ?? null };
      }
    )
    // Broadcast on change *and* readable on connect: a dashboard that opens
    // after a hand-off went out would otherwise show nothing until the next
    // time anything else moved.
    .get("/api/handoffs", () => Object.fromEntries(handoffs))
    // Every ask parked on the person, and Needs you's artifacts as one
    // `artifact.needs` frame (artifacts/lane.ts): the lane whole, from
    // the hub, which no session's ask names.
    .get("/api/pending", (): (ParkedAsk | Envelope<ArtifactNeedsFrame>)[] => [
      ...pending.list().map((ask) => AskCard.of(ask).ask),
      { verb: "frames", machineId: "hub", payload: artifactLane.frame() },
    ])
    // Needs you's artifacts and their notices as they stand (core
    // artifact-needs.ts); each change after arrives as an
    // `artifact.needs` frame.
    .get("/api/artifact-needs", (): ArtifactNeedsRead => artifactLane.now())
    // A question's picture or clip (core ask-card.ts `Shown`), as the hub
    // held it when the question was asked (ask-shown.ts): every card draws
    // it while the asking machine is away. `q` is its question's place,
    // `o` its option's when it is an option's.
    .get(
      "/api/asks/:id/shown",
      {
        query: t.Object({
          q: t.String({ pattern: "^\\d+$" }),
          o: t.Optional(t.String({ pattern: "^\\d+$" })),
        }),
      },
      async ({ params, query, request, set }) => {
        const read = await askShown.read(params.id, {
          question: Number(query.q),
          ...(query.o === undefined ? {} : { option: Number(query.o) }),
        });
        if ("status" in read) {
          return problem(read.status, {
            code: read.status === 404 ? "ask-shown-unknown" : "ask-shown-away",
            detail: read.detail,
          });
        }
        const headers = {
          // On the dashboard's own origin: an SVG opened on its own runs nothing.
          "Content-Security-Policy": "sandbox; default-src 'none'",
          "X-Content-Type-Options": "nosniff",
        };
        if ("parts" in read) {
          // Not held yet: read where it is, as the transcript reads it.
          const answer = await mediaAnswer(
            read.parts,
            request.headers.get("range"),
            { ...headers, "Cache-Control": "no-store" }
          );
          return isUnread(answer)
            ? partUnreadProblem(
                read.machineId,
                answer,
                machineFault,
                "ask-shown-unknown"
              )
            : answer;
        }
        // A video element asks for ranges: Elysia answers a file's `Range`
        // itself, from the disk. What a question showed never changes once
        // held.
        Object.assign(set.headers, headers, {
          "Content-Type": read.mediaType,
          "Cache-Control": "private, max-age=86400",
        });
        return Bun.file(read.file);
      }
    )
    // One ask as it is parked, one off the person's list while what it asks
    // about is changed among them (changing.ts): what its card draws when he
    // opens it to answer as it stands.
    .get("/api/asks/:id", ({ params }) => {
      const parked: ParkedAsk | undefined =
        pending.get(params.id) ??
        pending.away().find((one) => one.requestId === params.id);
      return (
        parked ??
        problem(404, {
          code: "ask-over",
          detail: "That question waits on nobody any more.",
        })
      );
    })
    // The person's answer to a session's ask, from a page: answered once the
    // session has it, or with why it does not, on the request itself, so a
    // page that reads nothing more off its socket hears it too
    // (routes/person-stops.ts). The person's act alone (person-acts.ts).
    .post(
      "/api/asks/:id/answer",
      {
        body: t.Object({
          act: t.Optional(t.UnionEnum(ANSWER_ACTS)),
          instanceId: t.String({ minLength: 1 }),
          result: t.Unknown(),
        }),
      },
      async ({ params, body, request, server, status }) => {
        const result = PermissionResultSchema.safeParse(body.result);
        if (!result.success) {
          return problem(422, { code: "answer-unread", detail: ANSWER_UNREAD });
        }
        const caller = hubAuth.callerOf(request, addressOf(server, request));
        try {
          const refused = await answerPermission(
            pending,
            body.instanceId,
            params.id,
            result.data,
            {
              ...askedFrom(
                pageOrigin(Object.fromEntries(request.headers)),
                "device" in caller ? caller.device : null,
                request.headers.get("user-agent")
              ),
              ...(body.act ? { act: body.act } : {}),
            }
          );
          return refused ?? status(204);
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error);
          console.error(`[hub] answer to ask ${params.id} failed: ${detail}`);
          return problem(409, { code: "answer-not-taken", detail });
        }
      }
    )
    // The tasks waiting on the person by themselves, newest first
    // (needs-rows.ts): the dashboard reads them again as a project's
    // tasks move.
    .get("/api/needs-rows", (): Promise<NeedsRowsRead> => needsRows.read());
