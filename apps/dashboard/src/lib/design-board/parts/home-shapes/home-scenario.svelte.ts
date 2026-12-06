/**
 * The situation Home's states fixture (home-shape-live.svelte) is drawn
 * in, which no press on Home reaches: how many things stand waiting on the
 * person. Each story sets it in its `beforeEach` (HomeShapes.stories.ts,
 * HomeShapesStates.stories.ts), importing this module there so the stage
 * evaluates each story in modules of its own; the fixture declares no prop
 * for it and the graph's Dials stay empty.
 */
import type { Waiting } from "./shape-fleet";

export const homeScenario = $state<{ waiting: Waiting }>({ waiting: "all" });
