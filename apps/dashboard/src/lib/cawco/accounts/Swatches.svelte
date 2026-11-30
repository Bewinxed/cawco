<script lang="ts">
  /** The seven account colours; the chosen one ringed. */
  import type { AccountHue } from "@cawco/core/accounts/kinds";
  import { accountsWords } from "@cawco/core/words/accounts";
  import { accountMark, markColour } from "../mark";

  let {
    value = $bindable(),
    label = accountsWords.colour,
  }: { value: AccountHue; label?: string } = $props();
</script>

<!-- Each swatch's touch area stops at the midpoint to its neighbour's
     (DESIGN.md, The 44 Touch Rule: `--hit-gap-x`, `--hit-gap-y`). -->
<div
  aria-label={label}
  class="flex flex-wrap gap-space-3 hit-gap-x-space-3 hit-gap-y-space-3"
  role="radiogroup"
>
  {#each accountsWords.swatches as swatch (swatch.hue)}
    <!-- biome-ignore lint/a11y/useSemanticElements: a colour swatch ringed when chosen; a native radio cannot draw it -->
    <button
      aria-checked={value === swatch.hue}
      aria-label={swatch.name}
      class="touch-hit select-none size-space-6 rounded-sm border-none border-current bg-(--c) transition-[box-shadow,scale] duration-(--duration-fast) ease-out focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent focus-visible:outline-offset-(--spacing-space-1) aria-checked:shadow-(--swatch-on) motion-safe:active:scale-(--press-scale)"
      onclick={() => {
        value = swatch.hue;
      }}
      role="radio"
      type="button"
      style:--c={markColour(accountMark(swatch.hue))}
      style:--swatch-on={"0 0 0 2px var(--swatch-ground, var(--color-bg)), 0 0 0 var(--spacing-space-1) var(--c)"}
    ></button>
  {/each}
</div>
