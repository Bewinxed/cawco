<script lang="ts">
  /**
   * A floating surface's own elements, drawn through its static Content
   * primitive's `child` (the popover's, the dropdown and context menus' and
   * their submenus', the select's): its layer's box (`wrapper`,
   * anchored.svelte.ts `layerProps`), which stands it on its anchor, round
   * the surface, drawn while bits-ui's presence says so, and closing, it
   * takes no press (floating-presence). A surface under bits-ui's
   * forceMount hands its presence among its props (`shouldRender`); a
   * submenu, mounted by bits-ui only while it is drawn (`mounted`), hands
   * none. `inertClosed`: closing, it takes no focus either (a
   * menu whose item gave the focus away). `attach`: what the surface itself
   * carries while it is open, let go as it closes.
   */
  import type { Snippet } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import type { HTMLAttributes } from "svelte/elements";
  import { drawn, own, pressable } from "./floating-presence.js";

  let {
    snippet,
    wrapper,
    forceMount,
    mounted = false,
    children,
    inertClosed = false,
    attach,
  }: {
    snippet: { open: boolean; props: Record<string, unknown> };
    wrapper: HTMLAttributes<HTMLDivElement>;
    forceMount?: boolean;
    mounted?: boolean;
    children?: Snippet;
    inertClosed?: boolean;
    attach?: Attachment<HTMLElement>;
  } = $props();

  /** Kept drawn by its site, mounted only while drawn, or drawn while bits-ui's presence says so. */
  const shown = $derived(forceMount || mounted || drawn(snippet.props));
</script>

{#if shown}
  <div {...wrapper}>
    <div
      {...own(snippet.props)}
      inert={inertClosed ? !snippet.open : undefined}
      style:pointer-events={pressable(snippet.open)}
      {@attach snippet.open ? attach : undefined}
    >
      {@render children?.()}
    </div>
  </div>
{/if}
