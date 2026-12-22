/** Who directs a session, changed by the person from its menu (control.ts): at once, with no approval. */
import { Elysia, ElysiaStatus, t } from "elysia";
import type { Control } from "../control";

export const controlRoutes = (control: Pick<Control, "move">) =>
  new Elysia().put(
    "/api/control",
    {
      body: t.Object({
        /** Each session's id. */
        sessions: t.Array(t.String({ minLength: 1 }), { minItems: 1 }),
        /** The session that directs them from here; null: the person does. */
        to: t.Nullable(t.String({ minLength: 1 })),
      }),
    },
    ({ body: { sessions, to }, status }) => {
      const moved = control.move(sessions, to);
      return moved instanceof ElysiaStatus ? moved : status(204);
    }
  );
