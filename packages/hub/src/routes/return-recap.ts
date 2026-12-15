import { Elysia } from "elysia";
import type { ReturnRecaps } from "../return-recap";

/**
 * The recap standing over a session's composer (return-recap.ts): the
 * person puts it away.
 */
export const returnRecapRoutes = ({ putAway }: Pick<ReturnRecaps, "putAway">) =>
  new Elysia().post("/api/instances/:id/recaps/:line/put-away", ({ params }) =>
    putAway(params.id, params.line)
  );
