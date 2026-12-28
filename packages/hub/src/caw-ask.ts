/**
 * Ask Caw (tsk-701, spec C): every Ask Caw, the project head's, the set-up
 * bar's and Routines', reaches the project's conversation by the one
 * decision a message to a standing session takes (the owner's picks
 * "What a trigger wakes" and "When is a standing session too big to be
 * woken": cold cache or over its token cap, it goes on from a summary
 * first; decisions/trigger-wakes). His words on it (decisions/project-review,
 * the Ask Caw card): "it is based on the context, i'm not waking up a 990k
 * existing session just to say hi".
 *
 * - **`conversation`**: the project's conversation stands, its prompt cache
 *   warm and its context under its token cap: his panel opens on it, and
 *   the person's words go to it as any send does. So do words written
 *   before its first answer, with nothing yet to summarise, and while it is
 *   already going on from a summary, whose opening is made: a send goes on
 *   with it to the session it becomes.
 * - **`summary`**: it stands, cold or over its cap: his panel opens on a new
 *   conversation's field, and the person's words go on it from a summary as
 *   the same session, riding its opening (`POST …/caw/continue`).
 * - **`new`**: none stands: the words start one, as the panel's + does.
 */

import { type InstanceRow, OVER_STATUSES } from "@cawco/core/protocol";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { DbShape } from "./db";
import type { ContinueRequest } from "./db/stored-types";
import type { GoneOn } from "./gone-on";
import { continueBody } from "./routes/session-bodies";
import { unreachable } from "./unreachable";

/**
 * Where the person's words to Caw go now, and why not to the conversation as
 * it stands. A warm one names its machine too: a send is addressed to both.
 */
export type CawAsk =
  | { opens: "conversation"; instanceId: string; machineId: string }
  | { opens: "summary"; instanceId: string; why: string }
  | { opens: "new" };

export interface CawAskDeps {
  /** Whether the session's prompt cache is warm now (keep-alive.ts `cacheState`). */
  readonly cacheWarm: (instanceId: string) => boolean;
  /** `owner` goes on from a summary as the same session, `ride` on its opening (server.ts `continueOwner`). */
  readonly continueOwner: (
    owner: InstanceRow,
    ride: Pick<ContinueRequest, "attachments" | "images" | "note"> & {
      model?: string;
    },
    asker: { id: string; kind: "caw" }
  ) => Promise<GoneOn>;
  readonly db: Pick<DbShape, "getInstancesByIds" | "project">;
  /** Whether the session is already going on from a summary (continuations.ts `goingOn`). */
  readonly goingOn: (instanceId: string) => boolean;
  /** Why the session's context is over its token cap, or nothing (server.ts `overCap`). */
  readonly overCap: (row: InstanceRow) => Promise<string | undefined>;
}

/** Why a conversation's cache being cold sends the words on from a summary. */
const COLD = "its prompt cache is cold";

export const createCawAsk = ({
  cacheWarm,
  continueOwner,
  db,
  goingOn,
  overCap,
}: CawAskDeps) => {
  const projectOf = (projectId: string) =>
    db.project(projectId) ??
    problem(404, {
      code: "caw-project-unknown",
      detail: `The hub keeps no project ${projectId}.`,
    });

  /** The project's conversation, while it stands: named, in the project, not over. */
  const standing = (projectId: string, named: string | null) => {
    const [row] = named ? db.getInstancesByIds([named]) : [];
    return row && row.projectId === projectId && !OVER_STATUSES.has(row.status)
      ? row
      : undefined;
  };

  /** The words go into the conversation as it stands, as any send does. */
  const standsAs = (row: InstanceRow): CawAsk => ({
    opens: "conversation",
    instanceId: row.id,
    machineId: row.machineId,
  });

  /** Where Ask Caw takes the person's words in `projectId` now. */
  const decide = async (projectId: string) => {
    const project = projectOf(projectId);
    if (project instanceof ElysiaStatus) {
      return project;
    }
    const row = standing(project.id, project.conversationInstanceId);
    if (!row) {
      const none: CawAsk = { opens: "new" };
      return none;
    }
    const over = await overCap(row);
    // Not answered yet, it has no context to summarise. Going on is read
    // after the wait: another message may have started it meanwhile.
    const why =
      row.contextTokens === null || goingOn(row.id)
        ? undefined
        : (over ?? (cacheWarm(row.id) ? undefined : COLD));
    const ask: CawAsk = why
      ? { opens: "summary", instanceId: row.id, why }
      : standsAs(row);
    return ask;
  };

  /**
   * The person's words to Caw where the decision is `summary`: the
   * conversation goes on from a summary as the same session, the words
   * riding its opening. Answers the decision as it stands now: `summary`
   * once they went, else where they go instead, nothing sent (the
   * conversation warm again or already going on, or none standing).
   */
  const continued = async (
    projectId: string,
    said: Pick<ContinueRequest, "attachments" | "images" | "note">
  ) => {
    const ask = await decide(projectId);
    if (ask instanceof ElysiaStatus || ask.opens !== "summary") {
      return ask;
    }
    const [row] = db.getInstancesByIds([ask.instanceId]);
    if (!row) {
      const none: CawAsk = { opens: "new" };
      return none;
    }
    const project = db.project(projectId);
    const went = await continueOwner(
      row,
      { ...said, ...(project?.cawModel ? { model: project.cawModel } : {}) },
      { kind: "caw", id: projectId }
    );
    switch (went.kind) {
      case "filed":
        return ask;
      // Another message, at the same moment, has it going on already.
      case "going-on":
        return standsAs(row);
      case "refused":
        return problem(409, { code: "caw-ask-refused", detail: went.why });
      default:
        throw unreachable(went);
    }
  };

  return { continued, decide };
};

export type CawAskShape = ReturnType<typeof createCawAsk>;

export const cawAskRoutes = (asks: CawAskShape) =>
  new Elysia()
    .get(
      "/api/projects/:id/caw/ask",
      { params: t.Object({ id: t.String() }) },
      ({ params }) => asks.decide(params.id)
    )
    .post(
      "/api/projects/:id/caw/continue",
      {
        params: t.Object({ id: t.String() }),
        body: t.Object({
          text: t.String({ minLength: 1 }),
          images: continueBody.properties.images,
          attachments: continueBody.properties.attachments,
        }),
      },
      ({ params, body }) =>
        asks.continued(params.id, {
          note: body.text,
          ...(body.images ? { images: body.images } : {}),
          ...(body.attachments ? { attachments: body.attachments } : {}),
        })
    );
