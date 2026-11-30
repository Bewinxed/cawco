<script lang="ts">
  /**
   * The ring round an avatar (tokens/dot-matrix.css), in the kit's
   * dot-matrix language: one ring of square dots outside the avatar, never
   * over its face, a comet running clockwise round it a dot a step. It
   * stands in its avatar's box (which is `relative` and lets it overflow),
   * reaches past it, takes no pointer, and plays as a glyph does: stepped
   * by transform, in step, held offscreen and still under reduced motion.
   * `size` is the avatar's side: 18px takes 3px squares on a 4px step, 32px
   * 4px squares on a 6px step.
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
  class={cn(
    "dm-win dm-ring",
    `dm-ring-box-${size}`,
    `dm-ring-${size}`,
    TONE[tone],
    className
  )}
  data-slot="dot-tracer"
  style:--loop-at={step.delay}
>
  <span class="dm-strip loops" {@attach step.keep}></span>
</span>
