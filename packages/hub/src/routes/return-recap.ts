import { Elysia } from "elysia";
import type { ReturnRecaps } from "../return-recap";

/**
 * The return's recap line's button (return-recap.ts `wake`): the person
 * asks the session the line is drawn in to catch them up, one turn, once.
 */
export const returnRecapRoutes = ({ wake }: Pick<ReturnRecaps, "wake">) =>
  new Elysia().post("/api/instances/:id/recaps/:line/wake", ({ params }) =>
    wake(params.id, params.line)
  );
