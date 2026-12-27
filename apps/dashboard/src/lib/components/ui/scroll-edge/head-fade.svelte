<!--
  The transcript's head dissolving into the chosen tab: rows scrolled up past
  the transcript's top edge blur progressively toward it, up to
  4px at the edge over 24px, and dissolve into the
  chosen tab's sheet (`--ground`, the pane's own ground, where the chosen tab
  stands: fluid-tabs strips), so
  at the edge they have become the tab's fill and the transcript and its tab
  read as one sheet (owner: "it should not just be a blur, but it should blur
  into the color of the highlighted tab"). A pane draws it beside FootFade, in
  the transcript's own layer, so the transcript's overlays stand above it and
  only its rows pass under.

  A floating bar draws the same edge under its glass groups (BarFloat): its
  band is the bar's height (`band`) and its colour the ground the surface's
  content stands on (`tint`), so what scrolls under the bar blurs and fades
  into that ground (DESIGN.md, The Title Bars Follow Liquid Glass Rule: "the
  content blurs and fades under the bar … in from the first scroll and absent
  at rest").

  The blur is the app's progressive blur (progressive-blur.ts): one blur
  ramped in by its mask, drawn from there. The colour is one layer over it,
  the tab's sheet through `--head-tint-ramp`: none at the band's foot, the
  sheet whole at the edge, on inOutCubic, the curve the blur's mask ramps
  on, so the two arrive together. Flat at both ends: no
  line where the band starts on the rows, none where it meets the tab's foot.
  It reads the very token the tab's sheet does, so whatever changes the one
  changes the other in the same frame.

  Scrolled to the very top there is nothing under it and it is clear; it comes
  in over the first 24px of scroll, written from where the
  scroller stands (head-scrub.ts). The pane marks the transcript's scroller in
  scope (`head-fade-scope` round it, Transcript's scroller
  `head-fade-scroller`). The fade-in is on each layer, never on the band:
  an ancestor below full opacity is a backdrop root, and the layers in it would
  have only each other to blur.
-->
<script lang="ts" module>
  /**
   * The ground the rows dissolve into, from the surface ladder where the fade
   * stands: that level's (`ground-here`), the well's a step down beside it
   * (`ground-below`), or that level's glass (`glass-here`). Never a ground
   * painted by hand (the decisions ledger, L3).
   */
  export type HeadFadeTint = "ground-here" | "ground-below" | "glass-here";
</script>

<script lang="ts">
  import { headScrub } from "./head-scrub";
  import {
    layerBlur,
    layerMask,
    PROGRESSIVE_BLUR,
    TITLED_BLUR,
  } from "./progressive-blur";

  let {
    band,
    tint = "ground-here",
    solid,
    ground,
    shown,
    stands = false,
    titled = false,
  }: {
    /**
     * A title stands over the rows in no glass of its own: the band holds
     * near whole down to its words' foot, then lets go, so what passes under
     * them is a trace of itself, out of focus, and they read over anything.
     */
    titled?: boolean;
    /** The colour the rows dissolve into where it is none of the ladder's: a framed page's own. */
    ground?: string;
    /** Whether anything has scrolled under it, said by a page in a frame, whose scroller no head can follow; absent, it follows the scroller in its scope. */
    shown?: boolean;
    /** The band's height, a CSS length: `24px` under a tab strip, a bar's height under a floating bar. */
    band?: string;
    /** The ground the rows dissolve into: the ladder's where it stands by default. */
    tint?: HeadFadeTint;
    /**
     * How much of the band, from its top, the ground covers whole, a CSS
     * length: a head whose title stands over the rows (a kit sheet's) keeps
     * them out from under its words, and they blur and fade in the band
     * below it. Absent, the whole band is the ramp.
     */
    solid?: string;
    /**
     * The solid ground stands at rest too, for a head no row of its surface
     * lies under there, on the surface's own opaque ground: nothing has to
     * bring it in. Safari scrolls ahead of the page's script, and drew the
     * first rows over the title until the scroll was heard.
     */
    stands?: boolean;
  } = $props();
  /** Each layer, in or out: at once where the scroll writes it, over a moment where a page says it. */
  const come = $derived([
    shown ? "opacity-100" : "invisible opacity-0",
    shown !== undefined &&
      "transition-[opacity,visibility] duration-(--duration-base) ease-out",
  ]);
</script>

<div
  data-slot="head-fade"
  aria-hidden="true"
  class="absolute inset-x-0 top-0 z-1 h-band pointer-events-none"
  style:--band={band ?? "var(--spacing-fade-run)"}
  style:--ground={ground}
  style:--solid={solid ?? "0px"}
  {@attach shown === undefined && headScrub}
>
  {#if solid}
    <!-- The ground whole under the head, coming in as the ramp does. A layer
         of its own, as the blur beside it is: painted with the page, WebKit
         left it out while the box round it moved over rows that had just slid
         (the plan's card, its top moving as it folds), and they showed whole
         under the title. -->
    <div
      data-slot={stands ? "ground" : "layer"}
      class={[
        "absolute inset-x-0 top-0 h-solid will-change-transform",
        !stands && come,
        tint,
      ]}
    ></div>
  {/if}
  <!-- Each layer clear while nothing is under it: at rest at the top, and
       whenever there is no scroller in scope. -->
  {#each PROGRESSIVE_BLUR as layer, k (k)}
    <!-- The layer's blur and its slice (progressive-blur.ts). -->
    <div
      data-slot="layer"
      class={["absolute inset-x-0 top-solid bottom-0", come]}
      style="-webkit-backdrop-filter: {layerBlur(
        titled ? TITLED_BLUR : layer
      )}; backdrop-filter: {layerBlur(
        titled ? TITLED_BLUR : layer
      )}; mask-image: {titled
        ? 'var(--head-title-blur-mask)'
        : layerMask(layer)}"
    ></div>
  {/each}
  <!-- The chosen tab's sheet, over the blur, on the ramp. -->
  <div
    data-slot="layer"
    class={[
      "absolute inset-x-0 top-solid bottom-0",
      titled ? "mask-head-title" : "mask-head-tint",
      come,
      tint,
    ]}
  ></div>
</div>
