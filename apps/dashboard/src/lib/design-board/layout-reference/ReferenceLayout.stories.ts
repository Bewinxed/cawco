/**
 * The reference layout drawn in CawCo's parts (Component Story Format 3,
 * live components): the top bar, the sidebar on the page's ground, a
 * project's page on a panel one step up, and Caw's panel beside it, over
 * the parts' fleet (fleet.ts) with caw-landing on the page. One live story:
 * its toggles, folds and chip answer by themselves, and the graph's View
 * draws it at each width and in either scheme.
 */
import ReferenceLayoutLive from "./reference-layout-live.svelte";

export default {
  title: "Layout reference/Project page",
  component: ReferenceLayoutLive,
  parameters: { viewport: 1440 },
};

/** caw-landing open, the sidebar and Caw's panel both out. */
export const Live = {};
