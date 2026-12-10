<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants/lite";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: a card's pick box, shown while its card is in
      reach (under the pointer, focused, picked, its column picking, or under
      a finger), fading over --duration-fast. Its hiding and showing hold over
      the kit's disabled dimming, as the board's own rules did: the rest's
      `disabled:` and field-disabled `opacity-0` take the kit's dimming's
      place (the same modifiers, so `cn` keeps only these), and each state
      shows in all four of their combinations, the variant sort never
      choosing between them. */
  const checkboxVariants = tv({
    variants: {
      reveal: {
        "card-pick":
          "coarse:not-disabled:not-group-data-[disabled=true]/field:opacity-100 opacity-0 transition-[opacity,background-color,border-color,scale] duration-(--duration-fast) ease-out coarse:disabled:not-group-data-[disabled=true]/field:opacity-100 disabled:opacity-0 group-focus-within/card:not-disabled:not-group-data-[disabled=true]/field:opacity-100 group-focus-within/card:disabled:not-group-data-[disabled=true]/field:opacity-100 group-hover/card:not-disabled:not-group-data-[disabled=true]/field:opacity-100 group-hover/card:disabled:not-group-data-[disabled=true]/field:opacity-100 group-data-picked/card:not-disabled:group-data-[disabled=true]/field:opacity-100 group-data-picking/col:not-disabled:group-data-[disabled=true]/field:opacity-100 coarse:not-disabled:group-data-[disabled=true]/field:opacity-100 group-data-[disabled=true]/field:opacity-0 group-data-picked/card:not-disabled:not-group-data-[disabled=true]/field:opacity-100 group-data-picking/col:not-disabled:not-group-data-[disabled=true]/field:opacity-100 group-hover/card:not-disabled:group-data-[disabled=true]/field:opacity-100 group-focus-within/card:not-disabled:group-data-[disabled=true]/field:opacity-100 group-data-picked/card:disabled:group-data-[disabled=true]/field:opacity-100 group-data-picking/col:disabled:group-data-[disabled=true]/field:opacity-100 coarse:disabled:group-data-[disabled=true]/field:opacity-100 group-data-picked/card:disabled:not-group-data-[disabled=true]/field:opacity-100 group-data-picking/col:disabled:not-group-data-[disabled=true]/field:opacity-100 group-hover/card:disabled:group-data-[disabled=true]/field:opacity-100 group-focus-within/card:disabled:group-data-[disabled=true]/field:opacity-100",
      },
    },
  });

  type CheckboxLooks = VariantProps<typeof checkboxVariants>;

  /**
   * A tick that draws itself (DESIGN.md, Ticks and dots: "a checkbox tick
   * draws itself along its stroke over 160ms (120ms in a menu)"; "With
   * reduced motion both only fade"), the kit's one tick: the checkbox's, a
   * menu item's, a select item's, an option's mark and a button's done
   * check. Its stroke is dashed to the tick's length, which Tick.svelte
   * sets to 1 (`pathLength`):
   * one dash a little longer than the path, then a gap longer than it, the
   * dash offset past the path's start so that no dash end (and no round
   * cap) sits on the path until it draws, and it draws in over its clock
   * and runs back out the same way. Off, it is also hidden once it has run
   * out (its opacity, stepped at the end of its clock), so no cap can leave
   * a speck however the browser rounds the offset. On by `data-on="true"`.
   * Its clock:
   * --duration-base in a checkbox, --duration-fast in a menu, and in a button's
   * slot the --duration-base its label crosses on.
   */
  export const tickVariants = tv({
    base: "opacity-0 [--tick-dur:var(--duration-base)] [transition:opacity_var(--tick-dur)_var(--ease-out)] data-[on=true]:opacity-100 motion-safe:[transition:opacity_0s_linear_var(--tick-dur)] motion-safe:data-[on=true]:[transition-delay:0s] motion-safe:[&_path]:[stroke-dasharray:1.05_2] motion-safe:[&_path]:[stroke-dashoffset:1.1] motion-safe:[&_path]:[transition:stroke-dashoffset_var(--tick-dur)_var(--ease-out)] motion-safe:data-[on=true]:[&_path]:[stroke-dashoffset:0]",
    variants: {
      clock: {
        menu: "[--tick-dur:var(--duration-fast)]",
        morph: "[--tick-dur:var(--duration-base)]",
      },
    },
  });
</script>

<script lang="ts">
  import { Checkbox as CheckboxPrimitive } from "bits-ui";
  import { IconMinus, IconTick } from "#lib/icons.js";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    checked = $bindable(false),
    indeterminate = $bindable(false),
    class: className,
    reveal,
    ...restProps
  }: WithoutChildrenOrChild<CheckboxPrimitive.RootProps> &
    CheckboxLooks = $props();
</script>

<!-- Invalid shows its danger ring only while unticked: ticked or part
     ticked, the neutral ring round its fill stands (pins 112, 113). -->
<CheckboxPrimitive.Root
  class={cn(
    "peer relative flex size-icon-20 coarse:size-6 shrink-0 items-center",
    "justify-center rounded-xs border border-transparent focus-halo [--focus-border:transparent]",
    /* Drawn at 20px under a pointer and 24px under a finger, matching Switch's
       20px/24px thumb and HIG proportions, with a 16px/20px glyph; its hit
       area reaches 44px under a finger and 24px under a fine pointer
       (DESIGN.md, The 44 Touch Rule, The 24 Pointer Rule). */
    "hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area hit-edge-hair",
    /* A box that takes a tick: cut into the surface it stands on, the
       ladder's recess one step down from it, its ring over the sunk shadow
       (theme.css `recess`; the owner's ruling, 2026-12-09: "it should always
       be the current level - 1"); ticked or part ticked it fills with the
       accent inside the same neutral ring. Under the pointer the box tints, under a press it tints
       further and shrinks (DESIGN.md, Motion: a compact control shrinks);
       a filled box lightens under the pointer. Its transparent border is
       what forced colours draw. */
    "recess",
    "transition-[background-color,scale] duration-(--duration-fast) ease-out",
    "hover:not-disabled:data-unchecked:bg-ui",
    "active:not-disabled:data-unchecked:bg-ui-2",
    "hover:not-disabled:not-data-unchecked:bg-accent-surface-hover",
    "motion-safe:active:not-disabled:scale-(--press-scale)",
    "disabled:cursor-not-allowed disabled:opacity-50",
    "group-data-[disabled=true]/field:opacity-50",
    "aria-invalid:data-unchecked:not-data-[state=indeterminate]:edge-ink-danger",
    "data-checked:bg-accent data-checked:text-on-accent",
    "data-[state=indeterminate]:bg-accent data-[state=indeterminate]:text-on-accent",
    checkboxVariants({ reveal }),
    className
  )}
  data-slot="checkbox"
  bind:checked
  bind:indeterminate
  bind:ref
  {...restProps}
>
  {#snippet children({ checked, indeterminate })}
    <div
      data-grid
      class="grid place-content-center text-current [&>svg]:size-icon-16 coarse:[&>svg]:size-icon-20"
      data-slot="checkbox-indicator"
    >
      <!-- Both glyphs stay mounted in one cell: the dash fades in and out on
           the box's clock, the tick draws in and runs out (tickVariants), so
           a turn between ticked, part ticked and clear never cuts. -->
      <IconMinus
        class="opacity-0 transition-[opacity] duration-(--duration-fast) ease-out [grid-area:1/1] data-[on=true]:opacity-100"
        data-on={indeterminate}
      />
      <IconTick
        class={[tickVariants(), "[grid-area:1/1]"]}
        data-on={checked && !indeterminate}
      />
    </div>
  {/snippet}
</CheckboxPrimitive.Root>
