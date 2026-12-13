/**
 * New Session's check of a start: the press's own checks run alone on each
 * machine it would start on, claiming nothing, and the move it would make
 * first (server.ts `checkStarts`). The form holds and says what this says.
 */

import { Elysia, t } from "elysia";
import type { HubContext } from "../hub-context";
import { continueBody } from "./session-bodies";

/** A start as a continuation's target names one, its machine aside. */
const { machineId: _machine, ...target } =
  continueBody.properties.target.properties;

/** `POST /api/starts/check`: core `StartAsk`. */
const startAsk = t.Object({
  machineIds: t.Array(t.String({ minLength: 1 }), { minItems: 1 }),
  start: t.Object({ ...target, clean: t.Optional(t.Literal(true)) }),
  move: t.Optional(
    t.Object({
      project: t.String({ minLength: 1 }),
      from: t.Optional(t.String({ minLength: 1 })),
      path: t.Optional(t.String({ pattern: "^(/|~/)" })),
    })
  ),
});

export const startCheckRoutes = ({
  checkStarts,
}: Pick<HubContext, "checkStarts">) =>
  new Elysia().post("/api/starts/check", { body: startAsk }, ({ body }) =>
    checkStarts(body)
  );
