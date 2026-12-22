<script lang="ts">
  /**
   * What opens and shuts in place, always mounted: the kit's one fold
   * (design.css `fold`), the CSS's alone. Its first state stands; every change
   * after it folds from wherever it is drawn. Shut, it is inert. The body
   * brings its own box: its padding and margins stand inside the clip, so
   * they fold with it and leave no strip when it is shut.
   */
  import type { HTMLAttributes } from "svelte/elements";

  let {
    open,
    gap = "none",
    clock,
    solid = false,
    enters = false,
    still = false,
    children,
    ...rest
  }: Omit<HTMLAttributes<HTMLDivElement>, "class"> & {
    open: boolean;
    /** The gap of the column it stands in, given back while it is shut. */
    gap?: "none" | "inside" | "items" | "groups";
    /** Its curve, over --duration-slow both ways; --ease-out unset, and shutting is then the shorter. */
    clock?: "drawer" | "in-out";
    /** Its body does not fade as it folds. */
    solid?: boolean;
    /** Built by its own opening: it opens from nothing as it mounts. */
    enters?: boolean;
    /** The change it is given now lands at once. */
    still?: boolean;
  } = $props();

  const GAPS = {
    none: "",
    inside: "fold-gap-inside",
    items: "fold-gap-items",
    groups: "fold-gap-groups",
  };
</script>

<div
  data-slot="fold"
  {...rest}
  class={["fold", GAPS[gap]]}
  data-clock={clock}
  data-enter={enters || undefined}
  data-open={open || undefined}
  data-solid={solid || undefined}
  data-still={still || undefined}
  inert={!open}
>
  <div data-slot="fold-clip">{@render children?.()}</div>
</div>
