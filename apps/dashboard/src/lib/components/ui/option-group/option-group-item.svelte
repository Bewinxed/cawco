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
   * In a `list` group it is a full-width row whose keycap stands on the
   * label's first line.
   *
   * `digit` is the keycap it wears, which picks it while focus is in its
   * group. In a `tiles` group it is a tile (`tile`): its words, on the
   * chip's own radius (one radius for every form of the option: chip, row
   * and tile), a picture on a square, or a picture under glass with its words over
   * its foot (`shown`: its first child, `data-slot="tile-picture"`, every tile's picture at one height). A click runs the option's own `onclick` first; one that prevents
   * the default (an "Other" that opens its field instead) is not a pick.
   *
   * In a `chips` or `list` group it leads with the mark of its kind, so the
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
    /** In a `tiles` group: its name over its note, the same with no card of its own until picked or pointed at (`bare`, under a drawing that is its picture), a picture filling a square tile, or a picture under its name and note on glass (`shown`, its first child, `data-slot="tile-picture"`). */
    tile?: "words" | "bare" | "picture" | "shown";
  } = $props();

  /**
   * Its paddings and rooms read `--tile-py`, `--tile-px`, `--tile-gap` and
   * `--tile-picture-gap` where a pick page's dials set them, the kit's own
   * steps until then.
   *
   * A `shown` tile's picture, under glass (the owner's pick on the picture
   * tiles, 2026-11-30): the picture fills the tile to its edges, spanning
   * its rows (subgrid) with its drawing in the first, a space-3 clear of the
   * name; the name and its note stand on a glass strip over its foot.
   */
  const SHOWN =
    "overflow-clip [&>[data-slot=tile-picture]]:row-span-3 [&>[data-slot=tile-picture]]:-mx-(--mark-gap) [&>[data-slot=tile-picture]]:-my-(--mark-py) [&>[data-slot=tile-picture]]:recess [&>[data-slot=tile-picture]]:px-(--mark-gap) [&>[data-slot=tile-picture]]:grid-rows-subgrid [&>[data-slot=tile-picture]]:pt-space-3 [&>[data-slot=tile-picture]>*]:row-start-1 [&>[data-slot=tile-picture]>*]:mb-(--tile-picture-gap,var(--spacing-space-3)) [&>:not([data-slot=tile-picture])]:relative [&>:not([data-slot=tile-picture])]:z-2 [&>:not([data-slot=tile-picture])]:col-start-1 [&>:nth-child(2)]:row-start-2 [&>:nth-child(3)]:row-start-3 [&>[data-slot=tile-picture]]:row-start-1 [&>[data-slot=tile-picture]]:col-start-1 after:relative after:z-1 after:col-start-1 after:row-start-2 after:row-span-2 after:self-stretch after:-mx-(--mark-gap) after:-mb-(--mark-py) after:-mt-space-2 after:content-[''] after:glass-ground";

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
    // over the recess); the option stands over it, clear while chosen.
    group.glide && "relative z-2 control-glide",
    // A record of a pick made: at rest under the pointer and the press;
    // else an unpicked option's hover is its ring alone.
    group.readonly ? "control-record" : "control-hint",
    group.layout === "list" &&
      "grid min-w-0 grid-cols-auto-fluid content-center items-box-start",
    group.layout === "tiles" &&
      (tile === "picture"
        ? "size-16 min-h-0 place-items-center justify-center rounded-lg p-space-1"
        : [
            "grid h-full min-w-0 grid-rows-subgrid items-box-start justify-items-start gap-y-(--tile-gap,var(--spacing-space-1)) control-dashed-off mark-py-(--tile-py,var(--spacing-space-2)) mark-px-(--tile-px,var(--spacing-space-2)) text-start disabled:bg-transparent disabled:text-tx-2",
            // A picture under its words: every tile's rows one height (the
            // group's rows, shared by subgrid).
            tile === "shown"
              ? [
                  "row-span-3 [&>[data-slot=tile-picture]]:self-stretch [&>[data-slot=tile-picture]]:justify-self-stretch",
                  SHOWN,
                ]
              : "row-span-2",
            // Bare: no fill and no edge at rest; the pick's pill and the
            // pointer's ring still mark it.
            tile === "bare" && "control-quiet",
          ]),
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
        "mark-icon grid size-icon-md place-items-center border border-transparent edge-field transition-[background-color] duration-(--duration-fast) ease-out",
        group.multiple ? "rounded-xs" : "rounded-pill",
        chosen ? ["bg-accent", group.multiple && "text-on-accent"] : "bg-bg",
      ]}
      data-slot="option-mark"
    >
      {#if group.multiple}
        <!-- The kit's one tick (checkbox `tickVariants`): it draws itself in
             as its option is chosen and runs back out, on the checkbox's
             clock, where it popped in and out whole. -->
        <IconTick class={[tickVariants(), "size-icon-sm"]} data-on={chosen} />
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
