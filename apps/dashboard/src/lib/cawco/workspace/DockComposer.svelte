<script lang="ts">
  /**
   * A group's one composer as a root of its own, over its active
   * conversation (PaneLeaf): the server draws it from the binding its pane
   * lent (`ServedBindings`), and the group hydrates it on those nodes once
   * the hydrated pane lends it again, or mounts it for a binding lent later.
   *
   * Its box positions the composer at the foot of the group and lets every
   * touch outside it through to the transcript, above the panes and under a
   * drop preview. A side surface expanded over the whole conversation
   * (SideSplit) leaves the transcript no share: the composer is put away
   * with it. Before its pane is measured (the server's paint) it sits over
   * what the stylesheet leaves the transcript, as the split does (Split
   * `drawerFirst`): beside the surface's floor, or the whole group where
   * the surface will be the sheet.
   */
  import type { Attachment } from "svelte/attachments";
  import RegionBoundary from "../RegionBoundary.svelte";
  import Composer from "../transcript/Composer.svelte";
  import { composerFleet } from "../transcript/composer-fleet";
  import type { TrayRow } from "../transcript/offer-stack.svelte";
  import { type ComposerBinding, composerOf } from "./composer-dock.svelte";

  const {
    lent,
    held,
    landing,
    trayRows,
    showing,
    switchDir,
    recapSwipe,
  }: {
    /** The binding of the conversation it writes to, kept as last lent while it goes. */
    lent: ComposerBinding;
    /** The group's swipe is moving its panes. */
    held: boolean;
    /** The last switch's transcript motion (PaneLeaf `landing`). */
    landing: { done: Promise<void>; ms: () => number };
    trayRows: TrayRow[];
    /** The active tab. */
    showing: string;
    /** Which way the last switch went along the strip. */
    switchDir: number;
    /** The group's swipe, on the recaps standing over its panes (gesture.svelte.ts `cards`). */
    recapSwipe: Attachment<HTMLElement>;
  } = $props();
</script>

<div
  data-slot="dock"
  data-pane-leaf-away={lent.transcriptShare === 0 || undefined}
  data-side-unmeasured={lent.sideUnmeasured || undefined}
  class="pointer-events-none absolute inset-y-0 start-0 z-1 w-(--transcript-share) data-pane-leaf-away:invisible data-side-unmeasured:w-transcript-unmeasured data-side-unmeasured:side-drawer:visible-inherit data-side-unmeasured:side-drawer:w-full"
  inert={lent.transcriptShare === 0}
  style:--transcript-share="{lent.transcriptShare * 100}%"
>
  <RegionBoundary face="composer" part="composer">
    <Composer
      fleet={composerFleet}
      {...composerOf(lent)}
      {held}
      {landing}
      {recapSwipe}
      {showing}
      {switchDir}
      {trayRows}
    />
  </RegionBoundary>
</div>
