<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /**
   * The spinner (DESIGN.md, Spinner): the dot-matrix loading glyph (B ·
   * Micro-glyph, the owner's pick on artifact 5b3d81ce), a comet that surges
   * and brakes round the grid's rim, its centre warming with its speed: 4×4
   * at 16px and 24px, 3×3 at 12px. It keeps turning under reduced motion
   * (The Reduced Motion Rule: an indeterminate spinner keeps turning).
   */
  const spinnerVariants = tv({
    base: "size-icon-md",
    variants: {
      /** The muted ink; or the live glyph while its run is running. */
      tone: {
        muted: "text-tx-2",
        "live-running": "group-status-running/time:text-live",
      },
      /** Its box by where it stands (DESIGN.md Icons, Sizes): 16px in a
          control or a row by default; `small`, 12px beside meta text and
          in a badge; `large`, 24px, a page's own wait. */
      box: { small: "size-icon-sm", large: "size-6" },
      /** In a glyph cell that shows it only while busy (`glyph-busy`),
          fading in and out; held still while hidden. */
      reveal: {
        "glyph-busy":
          "not-group-glyph-busy:[&_.dm-strip]:animation-paused opacity-0 group-glyph-busy:opacity-100 motion-safe:transition-opacity motion-safe:duration-(--duration-fast) motion-safe:ease-out",
      },
    },
  });

  type SpinnerLooks = VariantProps<typeof spinnerVariants>;
</script>

<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";
  import DotGlyph from "#lib/components/ui/live-dot/dot-glyph.svelte";
  import { cn } from "#lib/utils.js";

  let {
    class: className,
    role = "status",
    "aria-label": ariaLabel = "Loading",
    tone,
    box,
    reveal,
    ...restProps
  }: HTMLAttributes<HTMLSpanElement> & SpinnerLooks = $props();
</script>

<DotGlyph
  aria-label={ariaLabel}
  class={cn(spinnerVariants({ tone, box, reveal }), className)}
  {role}
  status="loading"
  {...restProps}
/>
