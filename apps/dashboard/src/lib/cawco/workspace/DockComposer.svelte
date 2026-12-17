<script lang="ts">
  /**
   * A group's one composer as a root of its own, over its active
   * conversation (PaneLeaf): the server draws it from the binding its pane
   * lent (`ServedBindings`), and the group hydrates it on those nodes once
   * the hydrated pane lends it again, or mounts it for a binding lent later.
   *
   * Its box (DockBox) stands it over that conversation's page.
   */
  import type { Attachment } from "svelte/attachments";
  import RegionBoundary from "../RegionBoundary.svelte";
  import Composer from "../transcript/Composer.svelte";
  import { composerFleet } from "../transcript/composer-fleet";
  import type { TrayRow } from "../transcript/offer-stack.svelte";
  import { type ComposerBinding, composerOf } from "./composer-dock.svelte";
  import DockBox from "./DockBox.svelte";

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

<DockBox {lent}>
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
</DockBox>
