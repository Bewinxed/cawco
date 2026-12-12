/** A states file's fixture: what provides planted-context.ts's contexts, as a story's stand-in would. */
import { setContext } from "svelte";
import {
  PLANTED_KEY,
  plantedSet,
  provideShared,
  provideStandIn,
} from "./planted-context";

export function standIn(): void {
  provideStandIn("stand-in");
  provideShared("stand-in");
  plantedSet("stand-in");
  setContext(PLANTED_KEY, "stand-in");
}
