/**
 * Fleet watch: whether it runs, and its notices.
 */
import {
  FLEET_WATCH_LIMITS,
  type FleetWatchNotice,
  type FleetWatchSettings,
} from "@cawco/core/fleet-watch";
import { harnessRefusedWords } from "@cawco/core/words/harness";
import { originTrustWords } from "@cawco/core/words/origin-trust";
import { Elysia, problem, t } from "elysia";
import type { HubContext } from "../hub-context";
import { jevAccess } from "../jev";

export const fleetWatchRoutes = (
  ctx: Pick<HubContext, "changedOrigins" | "db" | "goneStores" | "watch">
) => {
  const { db } = ctx;

  return (
    new Elysia()
      // ── fleet watch (fleet-watch.ts) ──────────────────────────────────────
      // Its switch, and its limits and Jev as facts: Settings shows them.
      .get("/api/fleet-watch", (): FleetWatchSettings => ({
        on: db.fleetWatchOn(),
        jev: jevAccess(db) !== undefined,
        limits: FLEET_WATCH_LIMITS,
      }))
      .put(
        "/api/fleet-watch",
        { body: t.Object({ on: t.Boolean() }) },
        ({ body }): FleetWatchSettings => {
          db.setFleetWatchOn(body.on);
          ctx.watch?.switched(body.on);
          console.log(`[fleet-watch] turned ${body.on ? "on" : "off"}`);
          return {
            on: body.on,
            jev: jevAccess(db) !== undefined,
            limits: FLEET_WATCH_LIMITS,
          };
        }
      )
      // Its open needs-you notices, as a dashboard that connects reads them;
      // each change after arrives as a `fleet_watch.notices` frame.
      .get("/api/fleet-watch/notices", (): { notices: FleetWatchNotice[] } => ({
        notices: db.watchNotices(),
      }))
      // The store a notice says deletions wait for is gone for good
      // (gone-stores.ts): the person's word alone (person-acts.ts).
      .post("/api/fleet-watch/notices/:id/give-up", async ({ params }) =>
        (await ctx.goneStores.giveUp(params.id))
          ? { ok: true as const }
          : problem(404, {
              code: "store-not-waited",
              detail: harnessRefusedWords.storeNotWaited,
            })
      )
      // The repository a notice asks about is the same project
      // (changed-origins.ts): the person's word alone (person-acts.ts).
      .post("/api/fleet-watch/notices/:id/trust-origin", async ({ params }) =>
        (await ctx.changedOrigins.trust(params.id))
          ? { ok: true as const }
          : problem(404, {
              code: "origin-not-asked",
              detail: originTrustWords.notAsked,
            })
      )
      // A notice dismissed: gone on every device, for good. One gone already
      // is what was asked for.
      .delete("/api/fleet-watch/notices/:id", ({ params }) => {
        ctx.watch?.dismiss(params.id);
        return { ok: true };
      })
  );
};
