/**
 * The step a chip brought the person to in the plan's card (PlanLinePane),
 * a task or a to-do by its handle: it wears what the pointer gives a row
 * until their next act, and what it was folded under unfolds to it.
 */
import { createContext } from "svelte";

export class PlanLinked {
  step = $state<string | null>(null);
}

export const [getPlanLinked, setPlanLinked] = createContext<PlanLinked>();
