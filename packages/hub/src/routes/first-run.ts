/**
 * A hub's onboarding, as the dashboard asks of it: whether it is still owed
 * (no session or project of a person's yet, and nobody skipped it), and
 * whether the fleet's first machine was welcomed, which plays once, whichever
 * browser sees it first.
 */
import { Elysia } from "elysia";
import type { HubContext } from "../hub-context";

export const firstRunRoutes = ({ db }: Pick<HubContext, "db">) => {
  const state = () => ({
    machineWelcomed: db.firstMachineWelcomed(),
    owed: db.firstRunOwed(),
  });
  return new Elysia()
    .get("/api/first-run", state)
    .post("/api/first-run/machine-welcomed", () => {
      db.setFirstMachineWelcomed();
      return state();
    })
    .post("/api/first-run/ended", () => {
      db.endFirstRun();
      return state();
    });
};
