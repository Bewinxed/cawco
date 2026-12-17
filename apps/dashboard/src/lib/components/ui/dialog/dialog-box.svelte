<script lang="ts">
  /**
   * A dialog's own element, drawn through its Content primitive's `child`:
   * bits-ui then holds the body's lock only while it is open, and lets it go
   * at once. It stands in the top layer where it renders (ui/top-layer), and
   * closing, it lets presses through to the page (floating-presence). Its
   * style is written piece by piece (sheet/own-style): under the phone line
   * it is a sheet, drawn by a transform of its own.
   */
  import type { Snippet } from "svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  import { ownPresses, topLayer } from "#lib/components/ui/top-layer.js";
  import { ownStyle } from "../sheet/own-style.js";

  let {
    props,
    open,
    modal,
    role,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    /** It holds the page: what it says to a screen reader. */
    modal: boolean;
    role: "dialog" | "alertdialog";
    children: Snippet;
  } = $props();

  let box = $state<HTMLElement | null>(null);
  const own = $derived.by(() => {
    const { style, ...others } = props;
    return { rest: others, style: typeof style === "string" ? style : "" };
  });
  const wear = $derived(box && ownStyle(box));
  $effect(() => {
    wear?.(own.style);
  });
</script>

<!-- bits-ui (2.20.3) writes `aria-modal="true"` on every dialog's
     content: one that holds nothing says false, to a screen reader too. -->
<div
  {...own.rest}
  {...{ role, "aria-modal": modal ? "true" : "false" }}
  bind:this={box}
  style:pointer-events={pressable(open)}
  {@attach topLayer}
  {@attach ownPresses}
>
  {@render children()}
</div>
