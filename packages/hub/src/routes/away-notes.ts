import { Elysia, t } from "elysia";
import type { AwayNotes } from "../away-notes";

/**
 * The note standing over a session's composer (away-notes.ts): read with
 * the session's page, and put away by the person.
 */
export const awayNoteRoutes = ({
  on,
  putAway,
}: Pick<AwayNotes, "on" | "putAway">) =>
  new Elysia()
    .get("/api/instances/:id/away-note", ({ params }) => ({
      note: on(params.id),
    }))
    .post(
      "/api/instances/:id/away-note/put-away",
      { body: t.Object({ at: t.Number() }) },
      ({ params, body }) => putAway(params.id, body.at)
    );
