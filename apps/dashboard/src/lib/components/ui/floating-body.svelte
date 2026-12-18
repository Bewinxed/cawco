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
   * none. Kept by its site (`forceMount`: built ahead of the act that opens
   * it, and left built once shut), it stands at rest while it is not drawn:
   * `data-offscreen` on its layer's box, which takes it out of the top layer
   * (top-layer.ts) and its loops off the animation path (motion/rest),
   * hidden and inert, laid out where it renders. Open in the top layer
   * unseen, it held the document there for nothing: in a Home Screen app
   * on an iPhone, an element in the top layer freezes the status bar, so it
   * no longer follows light and dark (sonner.svelte, 49e23b2f68).
   * `inertClosed`: closing, it takes no focus either (a menu whose item
   * gave the focus away). `attach`: what the surface itself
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

  /** Drawn: mounted only while drawn, or while bits-ui's presence says so. */
  const seen = $derived(mounted || drawn(snippet.props));
  /** Kept by its site and not drawn: at rest. */
  const rests = $derived(forceMount === true && !seen);
</script>

{#if seen || forceMount}
  <div
    {...wrapper}
    data-offscreen={rests || undefined}
    inert={rests || undefined}
    class={rests ? "invisible" : undefined}
  >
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
