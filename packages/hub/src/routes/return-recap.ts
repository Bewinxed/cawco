import { Elysia } from "elysia";
import type { ReturnRecaps } from "../return-recap";

/**
 * The recap standing over a session's composer (return-recap.ts): the
 * person asks the session to catch them up, one turn, once (`wake`), or
 * puts the recap away (`put-away`).
 */
export const returnRecapRoutes = ({
  wake,
  putAway,
}: Pick<ReturnRecaps, "wake" | "putAway">) =>
  new Elysia()
    .post("/api/instances/:id/recaps/:line/wake", ({ params }) =>
      wake(params.id, params.line)
    )
    .post("/api/instances/:id/recaps/:line/put-away", ({ params }) =>
      putAway(params.id, params.line)
    );
