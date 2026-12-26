<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";
  import { tickVariants } from "#lib/components/ui/checkbox/checkbox.svelte";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { IconTick } from "#lib/icons.js";
  import { cn, type WithElementRef } from "#lib/utils.js";
  import { useOptionGroup } from "./state.svelte.js";

  /**
   * One option of an OptionGroup: a `radio` (one pick) or a `checkbox`
   * (several), drawn as the kit's option chip (ui/chip `option`, which
   * carries a finger's 44px area), with its ring on its own border box
   * (`focus-inset`), so a clipping scroller round the group never cuts it.
   * In a `list` group it is a full-width row of three columns: its mark,
   * its words, and at the row's end a part its caller marks
   * `data-slot="option-end"` (a keycap), standing on the words' first line;
   * a row with no such part has no third column.
   *
   * `digit` is the keycap it wears, which picks it while focus is in its
   * group. In a `tiles` group it is a tile (`tile`): its words, on the
   * chip's own radius (one radius for every form of the option: chip, row
   * and tile), the words of an option that shows its answer (`shown`,
   * OptionShown, whose card is its frame), or a picture on a square. A click runs the option's own `onclick` first; one that prevents
   * the default (an "Other" that opens its field instead) is not a pick.
   *
   * In a `grid` group it fills its column, its words wrapping inside it.
   *
   * In a `chips`, `grid` or `list` group it leads with the mark of its kind, so the
   * set reads as a choice before anything is picked (fuck-dropdowns' peer
   * options, "a mark each"; HIG, Toggles: radio buttons and checkboxes): a
   * circle for one pick, a square for several, empty at rest, filled in
   * coral when chosen, with a dot or a tick on it. A tile is its own mark.
   */
  let {
    ref = $bindable(null),
    value,
    digit,
    tile = "words",
    head = false,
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
    /** In a `tiles` group: its name over its note, the same in the card of an option that shows its answer (`shown`, OptionShown), or a picture filling a square tile. */
    tile?: "words" | "shown" | "picture";
    /** It has grown into the field its answer is written in, as that field's first row: its mark, its words and its digit as they were, and the field's edge round them in place of its own. */
    head?: boolean;
  } = $props();

  const group = useOptionGroup();
  $effect(() => group.register(value));
  const chosen = $derived(group.chosen(value));
</script>

<!-- biome-ignore lint/a11y/useAriaPropsSupportedByRole: its role is radio or checkbox, set from the group, and both take aria-checked. -->
<button
  class={cn(
    "select-none",
    // A shown option is its card's words and press, not a chip of its own
    // (OptionShown); every other option is the kit's option chip.
    tile === "shown" && group.layout === "tiles"
      ? "group/option control hitbox pointer-coarse:hitbox:touch-area text-start type-label text-tx"
      : [chipVariants({ variant: "option" }), "focus-inset"],
    // One pick stands on its own raised ground, ringed; a shown option's
    // frame wears the ring (`option-frame`).
    !group.multiple && tile !== "shown" && "control-pick",
    // A record of a pick made: at rest under the pointer and the press;
    // else an unpicked option's hover is its ring alone (a shown option's,
    // its frame's: `option-frame`).
    group.readonly ? "control-record" : tile !== "shown" && "control-hint",
    group.layout === "list" &&
      "steps-in p-inset gap-inside [&>[data-slot=option-mark]]:mark-room grid min-w-0 grid-cols-auto-fluid auto-cols-auto content-center items-box-start [&>[data-slot=option-end]]:col-start-3 [&>[data-slot=option-end]]:row-start-1",
    group.layout === "tiles" &&
      (tile === "picture"
        ? "size-16 min-h-0 place-items-center justify-center rounded-lg p-inside"
        : [
            // Its name over its note, every tile's rows one height (the
            // group's rows, shared by subgrid), a step up off the card it
            // stands in as every option is (ui/chip `option`).
            "row-span-2 grid h-full min-w-0 grid-rows-subgrid items-box-start justify-items-start gap-y-inside text-start",
            // Shown: the words in its frame's two rows under the picture,
            // the frame its card (OptionShown, `option-cover`); else its
            // own tile, padded alike on every side.
            tile === "shown"
              ? "option-cover"
              : "control-dashed-off disabled:[--control-fill:transparent] disabled:text-tx-2 steps-in p-inset",
          ]),
    head &&
      "w-full border-transparent bg-transparent p-0 ps-0! shadow-none [--control-layer-before:none] [&>[data-slot=option-mark]]:ms-0",
    className
  )}
  aria-checked={chosen}
  aria-readonly={(group.readonly && group.multiple) || undefined}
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
  {#if group.layout !== "tiles"}
    <!-- The chip's mark (a mark box's `mark-icon`): centred on the label's
         first line however many lines the option runs to. -->
    <span
      aria-hidden="true"
      class={[
        "mark-icon grid size-icon-16 place-items-center border border-transparent",
        group.multiple ? "rounded-xs" : "rounded-pill",
        // A key, as the checkbox is (theme.css `pick-key`): unchosen it
        // stands a step above the option it is on; chosen it is pressed in a
        // step below it, filled with the accent.
        "pick-key",
      ]}
      data-on={chosen}
      data-slot="option-mark"
    >
      {#if group.multiple}
        <!-- The kit's one tick (checkbox `tickVariants`): it draws itself in
             as its option is chosen and runs back out, on the checkbox's
             clock, where it popped in and out whole. -->
        <IconTick class={[tickVariants(), "size-icon-16"]} data-on={chosen} />
      {:else}
        <!-- A radio's dot, drawn in its ring: it scales in on a spring as its
             option is chosen and out as another is, so the pick never
             crosses from one ring to the next. With less motion it fades. -->
        <span
          class={[
            "size-1.5 rounded-pill bg-on-accent motion-safe:transition-[scale,opacity] motion-reduce:transition-[opacity]",
            chosen
              ? "scale-100 opacity-100 duration-(--duration-base) motion-safe:ease-spring motion-reduce:ease-out"
              : "opacity-0 duration-(--duration-fast) ease-out motion-safe:scale-0",
          ]}
          data-slot="option-dot"
        ></span>
      {/if}
    </span>
  {/if}
  {@render children?.()}
</button>
