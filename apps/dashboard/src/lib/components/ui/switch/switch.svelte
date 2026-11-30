<script lang="ts" module>
  import type { VariantProps } from "tailwind-variants";
  import { tv } from "#lib/utils.js";

  /** Its callers' looks: set a hairline down, on its label's first line. */
  const switchVariants = tv({
    variants: { align: { "first-line": "mt-px" } },
  });

  type SwitchLooks = VariantProps<typeof switchVariants>;
</script>

<script lang="ts">
  import { Switch as SwitchPrimitive } from "bits-ui";
  import { cn, type WithoutChildrenOrChild } from "#lib/utils.js";

  let {
    ref = $bindable(null),
    class: className,
    checked = $bindable(false),
    size = "default",
    align,
    ...restProps
  }: WithoutChildrenOrChild<SwitchPrimitive.RootProps> &
    SwitchLooks & {
      size?: "sm" | "default";
    } = $props();
</script>

<SwitchPrimitive.Root
  class={cn(
    "peer group/switch relative inline-flex shrink-0 items-center",
    "rounded-pill p-0.5 focus-halo",
    /* Its track's colour turns over --duration-base, and it takes the press
       every compact control takes (DESIGN.md, The Press Rule) where motion
       is welcome. Its hit area (`hitbox`) is `pointer-area`'s 24px on a pointer device
       and `touch-area`'s 44px on a touch screen; the drawn track and the
       layout do not change. */
    "hitbox pointer-coarse:hitbox:touch-area pointer-fine:hitbox:pointer-area",
    "transition-[background-color,scale] duration-(--duration-base) ease-out",
    "motion-safe:active:not-data-disabled:scale-(--press-scale)",
    "aria-invalid:edge-ink-danger",
    /* Near Apple's proportions (HIG, Toggles: macOS 38 by 22 regular and
       32 by 18 small, iOS 51 by 31) on the 4px grid, the track holding its
       thumb 2px clear on every side: 24 by 40 round a 20px thumb, 28 by 48
       round a 24px one under a finger, and 20 by 32 round a 16px one small.
       Off, a groove sunk a step (the interface grey inside the edge rule's
       sunk ring, theme.css `edge-sunk`), deeper under the pointer and the
       press; on, the accent inside the neutral ring over its contact shadow
       (`edge-field`), lighter under the pointer. */
    "data-[size=default]:h-6 data-[size=default]:w-10 coarse:data-[size=default]:h-7 coarse:data-[size=default]:w-12 data-[size=sm]:h-5 data-[size=sm]:w-8",
    "edge-sunk data-unchecked:bg-ui-2 data-checked:edge-field",
    "hover:not-data-disabled:data-unchecked:bg-ui-3 active:not-data-disabled:data-unchecked:bg-ui-3",
    "data-checked:bg-accent hover:not-data-disabled:data-checked:bg-accent-surface-hover",
    "data-disabled:cursor-not-allowed data-disabled:opacity-50",
    switchVariants({ align }),
    className
  )}
  data-size={size}
  data-slot="switch"
  bind:checked
  bind:ref
  {...restProps}
>
  <!-- Its thumb: white by day; by night the text ink off and the on-accent
       ink on, lifted a step (theme.css `edge-flow`) so it stands off either
       track. -->
  <SwitchPrimitive.Thumb
    data-switch-block
    class={[
      "pointer-events-none block rounded-pill bg-on-accent edge-flow dark:data-unchecked:bg-tx dark:data-checked:bg-on-accent",
      "group-data-[size=default]/switch:size-5 coarse:group-data-[size=default]/switch:size-6 group-data-[size=sm]/switch:size-4",
      "data-unchecked:translate-x-0",
      "group-data-[size=default]/switch:data-checked:translate-x-4 coarse:group-data-[size=default]/switch:data-checked:translate-x-5 group-data-[size=sm]/switch:data-checked:translate-x-3",
      "rtl:group-data-[size=default]/switch:data-checked:-translate-x-4 rtl:coarse:group-data-[size=default]/switch:data-checked:-translate-x-5 rtl:group-data-[size=sm]/switch:data-checked:-translate-x-3",
      "motion-safe:transition-[translate] motion-safe:duration-(--duration-base) motion-safe:ease-in-out",
    ]}
    data-slot="switch-thumb"
  />
</SwitchPrimitive.Root>
