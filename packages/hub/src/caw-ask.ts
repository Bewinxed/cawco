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
 *   not proven cold and its context under its token cap: his panel opens on
 *   it, and the person's words go to it as any send does. So do words written
 *   while it is already going on from a summary, whose opening is made: a
 *   send goes on with it to the session it becomes.
 * - **`summary`**: it stands, cold or over its cap: his panel opens on a new
 *   conversation's field, and the person's words go on it from a summary as
 *   the same session, behind its opening (`POST …/caw/continue`).
 * - **`new`**: none stands: the words start one, as the panel's + does.
 */

import { type InstanceRow, OVER_STATUSES } from "@cawco/core/protocol";
import { Elysia, ElysiaStatus, problem, t } from "elysia";
import type { DbShape } from "./db";
import type { ContinuedForWords, GoneOn } from "./gone-on";
import { continueBody } from "./routes/session-bodies";
import type { Carried } from "./trigger-event";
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
  /** Whether the session's prompt cache is proven cold now (keep-alive.ts `provenCold`): one nothing measures or documents never is, and its token cap alone decides. */
  readonly cold: (instanceId: string) => boolean;
  /** The project's conversation goes on from a summary for the person's words (server.ts `continueForWords`). */
  readonly continueForWords: (
    owner: InstanceRow,
    words: ContinuedForWords,
    projectId: string
  ) => Promise<GoneOn>;
  readonly db: Pick<DbShape, "getInstancesByIds" | "project">;
  /** Whether the session is already going on from a summary (continuations.ts `goingOn`). */
  readonly goingOn: (instanceId: string) => boolean;
  /** Why the session's context is over its token cap, or nothing (server.ts `overCap`). */
  readonly overCap: (row: InstanceRow) => Promise<string | undefined>;
  /** The person's words as a send of theirs to the conversation's session (caw.ts `say`). */
  readonly say: (
    row: InstanceRow,
    said: { carried?: Carried; content: string }
  ) => ReturnType<ContinuedForWords["say"]>;
}

/** Why a conversation's cache being cold sends the words on from a summary. */
const COLD = "its prompt cache is cold";

export const createCawAsk = ({
  cold,
  continueForWords,
  db,
  goingOn,
  overCap,
  say,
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
    // Read after the wait: another message may have it going on meanwhile.
    const why = goingOn(row.id)
      ? undefined
      : (over ?? (cold(row.id) ? COLD : undefined));
    const ask: CawAsk = why
      ? { opens: "summary", instanceId: row.id, why }
      : standsAs(row);
    return ask;
  };

  /**
   * The person's words to Caw where the decision is `summary`: the
   * conversation goes on from a summary as the same session, and the words,
   * which `send` sends it, go in behind its opening, theirs as any message
   * of theirs is. Answers the decision as it stands now: `summary`
   * once they went, else where they go instead, nothing sent (the
   * conversation warm again or already going on, or none standing).
   */
  const continued = async (
    projectId: string,
    { focus, send }: { focus: string; send: ContinuedForWords["say"] }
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
    const went = await continueForWords(
      row,
      {
        focus,
        say: send,
        ...(project?.cawModel ? { model: project.cawModel } : {}),
      },
      projectId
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

  return { continued, decide, say };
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
          focus: body.text,
          send: (row) =>
            asks.say(row, {
              content: body.text,
              carried: {
                ...(body.images ? { images: body.images } : {}),
                ...(body.attachments ? { attachments: body.attachments } : {}),
              },
            }),
        })
    );
