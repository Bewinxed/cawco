<script lang="ts">
  /**
   * One dot-matrix status glyph (tokens/dot-matrix.css): the 3×3 grid under
   * 14px and the 4×4 from there, each its unlit dots under a strip of its
   * lit frames, stepped by transform in the element's own ink. Sized by its
   * caller's class. A loop stands where the wall clock does in it
   * (motion/in-step), carries `loops` so a glyph nobody sees holds still
   * (motion/rest.ts), and holds its rest frame under reduced motion unless
   * it keeps turning; a done or failed mark draws in once from its start.
   */
  import type { HTMLAttributes } from "svelte/elements";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn } from "#lib/utils.js";
  import { type GlyphStatus, KEEPS, ONCE } from "./glyph.js";

  let {
    status,
    class: className,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & { status: GlyphStatus } = $props();

  const step = inStep();
  const once = $derived(ONCE.has(status));
  const strip = (n: 3 | 4) =>
    cn(
      "dm-strip",
      `dm-grid-${n}`,
      `dm-${n}-${status}`,
      once ? "dm-once" : "loops",
      KEEPS.has(status) && "dm-keep"
    );
</script>

<span
  class={cn("dm", className)}
  data-box
  data-status={status}
  {...rest}
  style:--loop-at={once ? undefined : step.delay}
>
  <span class="dm-base dm-base-3 dm-grid-3"></span>
  <span class={strip(3)} {@attach step.keep}></span>
  <span class="dm-base dm-base-4 dm-grid-4"></span>
  <span class={strip(4)} {@attach step.keep}></span>
</span>
