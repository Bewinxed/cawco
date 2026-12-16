import { Elysia } from "elysia";
import type { ReturnRecaps } from "../return-recap";

/**
 * The recap standing over a session's composer (return-recap.ts): read with
 * the session's page, and put away by the person.
 */
export const returnRecapRoutes = ({
  putAway,
  standingOn,
}: Pick<ReturnRecaps, "putAway" | "standingOn">) =>
  new Elysia()
    .get("/api/instances/:id/recap", ({ params }) => ({
      recap: standingOn(params.id),
    }))
    .post("/api/instances/:id/recaps/:line/put-away", ({ params }) =>
      putAway(params.id, params.line)
    );
