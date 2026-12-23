/**
 * The situation the session pane's frame (side-pane-live.svelte) opens in,
 * which no press on the screen reaches from a cold start: what the pane
 * shows, whether it is put away, how much the session has, and whether
 * Caw's panel floats over it. Each story sets it in its `beforeEach`
 * (side-scene.ts `inScene`), importing this module there, so the fixture
 * declares no prop for it.
 */
export type SideScene =
  | "open"
  | "preview"
  | "diff"
  | "many"
  | "clean"
  | "skills"
  | "narrow"
  | "roomy"
  | "wide"
  | "partway"
  | "unread"
  | "large"
  | "quiet"
  | "collapsed"
  | "split"
  | "caw";

export const sideScenario = $state<{ scene: SideScene }>({ scene: "open" });
