<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { useOptionGroup } from "./state.svelte.js";

  /**
   * One option of an OptionGroup: a `radio` (one pick) or a `checkbox`
   * (several), drawn as the kit's option chip (ui/chip `option`, which
   * carries a finger's 44px area), with its ring on its own border box
   * (`focus-inset`), so a clipping scroller round the group never cuts it.
   * In a `list` group it is a full-width row whose keycap stands on the
   * label's first line.
   *
   * `swatch`: a mark alone, as a colour well's preset (an ink's swatch),
   * on a round chip the option chip's height, its name its accessible name.
   *
   * `digit` is the keycap it wears, which picks it while focus is in its
   * group. In a `tiles` group it is a tile (`tile`): its words, on the
   * chip's own radius (one radius for every form of the option: chip, row
   * and tile), or a picture on a square. A click runs the option's own `onclick` first; one that prevents
   * the default (an "Other" that opens its field instead) is not a pick.
   */
  let {
    ref = $bindable(null),
    value,
    digit,
    tile = "words",
    swatch = false,
    disabled = false,
    class: className,
    onclick,
    onfocus,
    children,
    ...restProps
  }: WithElementRef<
    Omit<HTMLButtonAttributes, "value" | "type" | "role">,
    HTMLButtonElement
  > & {
    value: string;
    digit?: number;
    /** In a `tiles` group: its name over its note, or a picture filling a square tile. */
    tile?: "words" | "picture";
    /** A mark alone on a round chip (an ink's swatch). */
    swatch?: boolean;
  } = $props();

  const group = useOptionGroup();
  $effect(() => group.register(value));
  const chosen = $derived(group.chosen(value));
</script>

<!-- biome-ignore lint/a11y/useAriaPropsSupportedByRole: its role is radio or checkbox, set from the group, and both take aria-checked. -->
<button
  class={cn(
    "select-none",
    chipVariants({ variant: "option" }),
    "focus-inset",
    // Gliding, the group's pill is the pick (look "card": the picked edge
    // over the picked fill); the option stands over it, clear while chosen.
    group.glide &&
      "relative z-2 bg-transparent aria-checked:border-transparent aria-checked:bg-transparent",
    swatch && "size-c-btn-h-sm justify-center rounded-full p-0",
    group.layout === "list" &&
      "items-box-start grid min-w-0 grid-cols-auto-fluid",
    group.layout === "tiles" &&
      (tile === "picture"
        ? "size-c-pose-tile min-h-0 place-items-center justify-center rounded-lg p-space-1"
        : "h-full min-w-0 flex-col items-start justify-start gap-0 px-space-3 py-space-2 disabled:border-dashed disabled:bg-transparent disabled:text-ink-muted"),
    className
  )}
  aria-checked={chosen}
  aria-keyshortcuts={digit === undefined ? undefined : String(digit)}
  data-digit={digit}
  data-slot="option"
  disabled={disabled || group.disabled}
  onclick={(event) => {
    onclick?.(event);
    if (!event.defaultPrevented) {
      group.pick(value);
    }
  }}
  onfocus={(event) => {
    onfocus?.(event);
    group.active = value;
  }}
  role={group.multiple ? "checkbox" : "radio"}
  tabindex={group.stop === value ? 0 : -1}
  type="button"
  bind:this={ref}
  {...restProps}
>
  {@render children?.()}
</button>
