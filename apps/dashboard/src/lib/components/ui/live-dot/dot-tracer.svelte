<script lang="ts">
  /**
   * The corner tracer round an avatar (tokens/dot-matrix.css, B ·
   * Micro-glyph's corners): tight clusters of dots outside each rounded
   * corner of the avatar it stands beside, never over its face, each corner
   * filling dot by dot and handing a packet along the edge to the next. It
   * stands in its avatar's box (which is `relative` and lets it overflow),
   * reaches past it by the ring's width, takes no pointer, and plays as a
   * glyph does: stepped by transform, in step, held offscreen and still
   * under reduced motion. `size` is the avatar's side, 18 or 32px.
   */
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn } from "#lib/utils.js";

  /** Its ink: what the avatar's agent is doing. */
  const TONE = {
    live: "text-live",
    accent: "text-accent",
    caution: "text-caution",
  } as const;

  let {
    size = 18,
    tone = "live",
    class: className,
  }: {
    class?: string;
    /** The avatar's side: an 18px mark beside a name, or a 32px face. */
    size?: 18 | 32;
    /** At work (`live`), thinking (`accent`), or waiting on the person (`caution`). */
    tone?: keyof typeof TONE;
  } = $props();

  const step = inStep();
</script>

<span
  aria-hidden="true"
  class={cn("dm-tracer", `dm-tracer-box-${size}`, TONE[tone], className)}
  data-slot="dot-tracer"
  style:--loop-at={step.delay}
>
  <span class="dm-base dm-tracer-base-{size}"></span>
  <span class="dm-strip dm-tracer-{size} loops" {@attach step.keep}></span>
</span>
