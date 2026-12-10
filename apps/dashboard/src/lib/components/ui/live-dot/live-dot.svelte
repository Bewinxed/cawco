<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";
  import type { GlyphStatus } from "./glyph.js";

  /**
   * The live mark (DESIGN.md, Status dot; Live work breathes): a dot-matrix
   * glyph of what is going on, in the kit's one dot-matrix language
   * (tokens/dot-matrix.css, the live agent marks' direction A), beside the
   * words that say it, or on a speaker's mark where its answer will come;
   * never a status on its own: what it means is said in words, on screen or
   * to a screen reader. The agent marks' 5×5 of square LEDs: 2px squares on
   * a 3px step (14px) in its 12px and 16px boxes, a row mark's 3px on 4px
   * (19px) in its own 19px box, each status its own sequence: gears turning (working),
   * sparks wandering (thinking), a comet (loading), hands meeting
   * (connecting), a queue filling (queued); the core's one square waving
   * into an "!" and back (needs you), or into a check or a cross once
   * (done, failed), as a mark waves into its glyph.
   */
  const liveDotVariants = tv({
    base: "inline-block flex-none",
    variants: {
      /**
       * Its ink: the status's own unless given. `live`, the live glyph's;
       * `live-ink`, the live ink on a raised tag (the catch-up tag); `muted`,
       * a wait not yet the session's work; or a status's ink by name.
       */
      tone: {
        live: "text-live",
        "live-ink": "text-live",
        muted: "text-tx-2",
        accent: "text-accent",
        caution: "text-caution",
        needs: "text-needs",
        success: "text-success",
        danger: "text-danger",
      },
      /** `dot`, `row` and `md`, the icon scale's 16 beside a line of words (12px before the scale); `lg` the row grid's own 19px, its ink its box (dot-matrix.css `dm-fit-row`). */
      size: {
        dot: "size-icon-16",
        row: "size-icon-16",
        md: "size-icon-16",
        lg: "dm-fit-row",
      },
    },
    defaultVariants: { size: "dot" },
  });

  /**
   * The cut dot: 6px, breathing, cut round by `status-dot-cut` in the
   * raised surface, on a mark's corner too small for a glyph (a pin's pill).
   */
  const cutDotVariants = tv({
    base: "breathe loops inline-block size-1.5 flex-none rounded-pill bg-current ring-dot-cut ring-ground-here [animation-delay:var(--loop-at)]",
  });

  type LiveDotLooks = VariantProps<typeof liveDotVariants>;

  /** Each status's ink when no tone is given. */
  const STATUS_TONE: Record<GlyphStatus, NonNullable<LiveDotLooks["tone"]>> = {
    idle: "muted",
    away: "muted",
    working: "live",
    thinking: "accent",
    loading: "live",
    sending: "live",
    connecting: "muted",
    needs: "needs",
    queued: "muted",
    done: "success",
    failed: "danger",
  };
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import { inStep } from "#lib/platform/motion/in-step.svelte.js";
  import { cn } from "#lib/utils.js";
  import DotGlyph from "./dot-glyph.svelte";

  let {
    class: className,
    cut = false,
    status = "working",
    size,
    tone,
    ...rest
  }: HTMLAttributes<HTMLSpanElement> & {
    /** The 6px breathing dot cut into a raised mark's corner. */
    cut?: boolean;
    size?: LiveDotLooks["size"];
    status?: GlyphStatus;
    tone?: LiveDotLooks["tone"];
  } = $props();

  const ink = $derived(tone ?? STATUS_TONE[status]);
  const step = inStep();
</script>

{#if cut}
  <!-- Its breath on the one clock (motion/in-step), in step with every
       breathing mark. -->
  <span
    aria-hidden="true"
    class={cn(liveDotVariants({ tone: ink }), cutDotVariants(), className)}
    data-box
    data-slot="live-dot"
    {...rest}
    style:--loop-at={step.delay}
    {@attach step.keep}
  ></span>
{:else}
  <DotGlyph
    aria-hidden="true"
    class={cn(liveDotVariants({ size, tone: ink }), className)}
    data-slot="live-dot"
    {status}
    {...rest}
  />
{/if}
