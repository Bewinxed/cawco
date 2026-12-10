<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /**
   * The spinner (DESIGN.md, Spinner): the dot-matrix loading glyph in the
   * kit's dot-matrix language (tokens/dot-matrix.css), on the agent marks'
   * 5×5 grid, a comet running round its rim a dot a step while its inner
   * ring breathes: 2px squares on a 3px step (14px) in its 12px and 16px
   * boxes, a row mark's 3px on 4px (19px) at 24px. It keeps turning under reduced motion (The
   * Reduced Motion Rule: an indeterminate spinner keeps turning).
   */
  const spinnerVariants = tv({
    base: "size-icon-16",
    variants: {
      /** The muted ink; or the live glyph while its run is running. */
      tone: {
        muted: "text-tx-2",
        "live-running": "group-status-running/time:text-live",
      },
      /** Its box by where it stands (DESIGN.md Icons, Sizes): 16px in a
          control or a row by default; `small`, 12px beside meta text and
          in a badge; `large`, 24px, a page's own wait. */
      box: { small: "size-icon-16", large: "size-icon-24" },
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
    status = "loading",
    ...restProps
  }: HTMLAttributes<HTMLSpanElement> &
    SpinnerLooks & {
      /** What it plays: the comet round the rim, or a send's arrow flying out. */
      status?: "loading" | "sending";
    } = $props();
</script>

<DotGlyph
  aria-label={ariaLabel}
  class={cn(spinnerVariants({ tone, box, reveal }), className)}
  {role}
  {status}
  {...restProps}
/>
