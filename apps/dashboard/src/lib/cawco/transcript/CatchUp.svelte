<!--
  A transcript that is catching up says so above the composer, from the
  switch until the catch-up has appended: the transcript the reader left is
  on screen already, and this says the rest is on its way.

  It floats in the dock over the foot of the list (see `Transcript`), in the
  flow at no height. Drawn as a line under the last row it made the list
  taller: at the tail it sat below the view, behind the composer, where no
  one saw it, and the rows had to be moved to show it — then moved back when
  it went. Floating, it is seen the moment it shows and moves nothing; the
  turns it stood for slide in beneath it as it fades.
-->
<script lang="ts">
  import { shellWords } from "@cawco/core/words/shell";
  import {
    above,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import { rise } from "#lib/platform/motion/curves.svelte.js";

  /** Its step on the surface ladder (ui/elevated). */
  const floatLevel = above("float");
</script>

<!-- Comes and goes as "Jump to latest" does, which shares its dock. -->
<div
  aria-busy="true"
  data-level={floatLevel}
  class={elevatedVariants({
    look: "note",
    class:
      "mark-line inline-flex items-center gap-space-2 text-base font-medium text-tx",
  })}
  role="status"
  in:rise={"--duration-slow"}
  out:rise={"--duration-base"}
>
  <!-- The one thing that moves, and only for a reader who has not asked for
       less: the dot beats on --duration-breath. Still, the tag's presence carries it. -->
  <LiveDot data-slot="beat" tone="live-ink" /><span
    >{shellWords.catchingUp}</span
  >
</div>
