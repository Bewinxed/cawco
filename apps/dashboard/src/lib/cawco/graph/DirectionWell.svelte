<script lang="ts" module>
  /** Where a direction's live drawing stands: on its way, drawn, or failed with why. */
  export type DirectionDrawing =
    | { state: "loading" }
    | { state: "drawn" }
    | { state: "failed"; why: string };
</script>

<script lang="ts">
  import type { EmbedShape } from "@cawco/core/stage";
  /**
   * The well one direction of a design is drawn in, wherever a pick between
   * directions stands outside its graph (the composer's parked pick,
   * transcript/ParkedPrompt.svelte): the recessed ground the stage draws on,
   * its live drawing over it (`children`: a states fixture's stand-in; the
   * product draws a direction through the Preview, DirectionDrawing, and
   * stands this well only while the design is on its way or can't be drawn),
   * as tall as the drawing and no less than the well's floor.
   * The drawing is laid out at least as wide as a picture is read
   * (`zoom-to-picture`): in a well narrower than that (a compact option
   * card on a phone) it is drawn smaller, as a picture scales to its room,
   * and never reflows to the thumbnail's width.
   * On its way, the stage's own cover line names what is drawn; failed, the
   * error formula in the drawing's place, with Try again, the rest of the
   * pick still answerable.
   */
  import { graphWords } from "@cawco/core/words/graph";
  import type { Snippet } from "svelte";
  import { claimPrimary } from "#lib/components/ui/button/index.js";
  import { TryAgain } from "#lib/components/ui/try-again/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconAlert, IconRefresh } from "#lib/icons.js";
  import CoverState from "../preview/CoverState.svelte";

  const primary = claimPrimary();

  let {
    name,
    drawing,
    size,
    onretry,
    children,
  }: {
    /** The direction's name, as its well is read. */
    name: string;
    drawing: DirectionDrawing;
    /** The size its drawing stands at, once known: the well's own, at least; none, the well's floor. */
    size?: EmbedShape | undefined;
    /** Try again on a failed drawing. */
    onretry?: () => void;
    /** The live drawing; it stands under the cover until drawn. */
    children?: Snippet;
  } = $props();
</script>

<figure
  class={wellVariants({
    flush: true,
    class: [
      "@container relative grid w-full min-w-0",
      size ? "min-h-drawn" : "min-h-40",
    ],
  })}
  aria-busy={drawing.state === "loading" || undefined}
  aria-label={graphWords.directionWell(name)}
  data-drawing={drawing.state}
  data-slot="direction-well"
  style:--drawn-h={size ? `${size.h}px` : undefined}
>
  {#if drawing.state !== "failed"}
    <!-- The drawing stands from the start, unseen until it is drawn, so its
         page loads while the cover says so. The well clips it at its
         corners, so the drawing keeps the room its lifted pieces' shadow
         needs under it (`fold-room-0`, tokens.css `--fold-reach`): a field
         at its foot kept its whole shadow. -->
    <div
      class="zoom-to-picture col-start-1 row-start-1 min-w-0 fold-room-0 opacity-0 transition-fade-show data-drawn:opacity-100"
      data-drawn={drawing.state === "drawn" || undefined}
    >
      {@render children?.()}
    </div>
  {/if}
  {#if drawing.state === "loading"}
    <div class="col-start-1 row-start-1 p-inset">
      <CoverState waiting={{ line: graphWords.drawingDirection(name) }} />
    </div>
  {:else if drawing.state === "failed"}
    <div
      class="col-start-1 row-start-1 flex min-w-0 flex-col items-start gap-items p-inset"
      role="alert"
    >
      <p class="m-0 flex items-start mark-inside mark-line text-tx type-meta">
        <IconAlert
          aria-hidden="true"
          class="size-icon-16 flex-none text-danger"
        /><span class="min-w-0 text-pretty wrap-anywhere">{drawing.why}</span>
      </p>
      {#if onretry}
        <TryAgain
          said={drawing.why}
          class="ms-icon-text"
          icon={IconRefresh}
          label={graphWords.drawAgain}
          onclick={onretry}
          size="xs"
          {primary}
        />
      {/if}
    </div>
  {/if}
</figure>
