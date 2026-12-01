<script lang="ts">
  /**
   * One figure on one surface, DESIGN.md's stat tile: a 10px raised card,
   * 90px tall at least, holding its recessed well 7px in (the one
   * card-in-card). In the well the label (label role, muted) stands over the
   * value (KPI role, `ink-row`, tabular) with its unit in meta on the same
   * baseline. The unit sits after the value, so it coming and going never
   * moves the figure or the tile's height. `action` is a control the figure
   * is changed with (the budget's Set budget), under the figure in the well.
   */
  import type { ViewTone } from "@cawco/core/views";
  import type { Snippet } from "svelte";
  import type { HTMLAttributes } from "svelte/elements";
  import { elevatedVariants, rise } from "#lib/components/ui/elevated/index.js";
  import MorphText from "#lib/components/ui/morph-text/morph-text.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";

  interface Props extends Omit<HTMLAttributes<HTMLElement>, "children"> {
    action?: Snippet;
    label: string;
    /**
     * A status pair the figure takes (a drawn view's tile), or a threshold
     * reading's data colour (`caution` data-warn, `bad` data-bad: a budget's
     * share, never a status pair); none by default.
     */
    tone?: ViewTone | "caution" | "bad";
    unit?: string;
    value: string | number;
  }

  let {
    label,
    value,
    unit,
    action,
    tone = "neutral",
    ...rest
  }: Props = $props();

  /** Its step on the surface ladder (ui/elevated). */
  const ownLevel = rise("panel");
</script>

<div
  data-level={ownLevel}
  class={elevatedVariants({
    look: "panel",
    pad: "tile",
    class: "group flex h-full min-h-22 flex-col",
  })}
  data-tone={tone}
  {...rest}
>
  <div
    class={wellVariants({
      pad: "tile",
      class: "flex min-w-0 flex-auto flex-col justify-between gap-space-1",
    })}
    data-slot="well"
  >
    <span class="min-w-0 type-label text-tx-2">{label}</span>
    <span class="flex flex-wrap items-baseline gap-x-space-2">
      <!-- A new figure morphs out of the old one, digit by digit, in place. -->
      <span
        data-slot="num"
        data-stat-value
        class="num min-h-lh type-kpi text-tx group-tone-live:text-cyan group-tone-attn:text-orange group-tone-done:text-green group-tone-fail:text-red group-tone-caution:text-orange group-tone-bad:text-red max-desk:type-title"
        ><MorphText steady text={String(value)} /></span
      >
      {#if unit}
        {#key unit}
          <span data-slot="num" class="num type-meta text-tx-2" data-flip="pop"
            >{unit}</span
          >
        {/key}
      {/if}
    </span>
    {#if action}
      <span class="flex flex-wrap items-center gap-space-2"
        >{@render action()}</span
      >
    {/if}
  </div>
</div>
