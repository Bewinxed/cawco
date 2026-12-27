/**
 * Where a press on a row of the plan's card goes: the card says it once
 * (PlanPane), for the rows at every depth.
 */
import { createContext } from "svelte";
import type { OpenAt } from "../artifact-names.svelte";
import type { WaitingRow } from "../waiting/rows";

export interface PlanWays {
  /** An artifact a step waits on, in its panel. */
  artifact: (id: string, at: OpenAt) => void;
  /** A question, where the list of what waits sends it. */
  ask: (row: WaitingRow) => void;
  /** A task or a to-do by its step's handle, beside the conversation. */
  step: (step: string) => void;
}

export const [getPlanWays, setPlanWays] = createContext<PlanWays>();
