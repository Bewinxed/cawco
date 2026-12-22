/**
 * The first run's one fact the hub keeps for it: whether the fleet's first
 * machine was welcomed on this hub (the dashboard's FirstRunHere plays it
 * once, whichever browser sees it first).
 */
import { Elysia } from "elysia";
import type { HubContext } from "../hub-context";

export const firstRunRoutes = ({ db }: Pick<HubContext, "db">) => {
  const state = () => ({ machineWelcomed: db.firstMachineWelcomed() });
  return new Elysia()
    .get("/api/first-run", state)
    .post("/api/first-run/machine-welcomed", () => {
      db.setFirstMachineWelcomed();
      return state();
    });
};
