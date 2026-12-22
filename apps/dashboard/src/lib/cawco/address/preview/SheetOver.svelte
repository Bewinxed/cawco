<script lang="ts">
  /**
   * The tray as a phone's bottom sheet over its screen: the scrim, whose
   * press is ×, and the sheet flush on the foot, up to `room` tall, that a
   * finger drags down to put away (dragToDismiss). It rises over
   * --duration-slow on the drawer curve as it mounts (`rises`), and `leave`
   * lowers it, faster than it came (design.css `travels-as-sheet`).
   */
  import { type Snippet, tick, untrack } from "svelte";
  import { scrimVariants } from "#lib/components/ui/dialog/dialog-overlay.svelte";
  import { dragToDismiss } from "#lib/platform/motion/drag.svelte.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";

  let {
    room,
    onpark,
    dismiss,
    rises,
    children,
  }: {
    /** The sheet's most height, a CSS length. */
    room: string;
    /** A press on the scrim. */
    onpark: () => void;
    /** A drag that carried the sheet away: it is gone already. */
    dismiss: () => void;
    /** It rises as it mounts; else it stands from the first frame. */
    rises: boolean;
    children: Snippet;
  } = $props();

  let sheet = $state<HTMLElement | null>(null);
  let scrim = $state<HTMLElement | null>(null);
  const arriving = untrack(() => rises);
  let leaving = $state(false);

  /** Goes back down; resolves once it is gone, for its caller to take it away. */
  export async function leave(): Promise<void> {
    leaving = true;
    await tick();
    if (sheet) {
      await styleRan(sheet);
    }
  }
</script>

<button
  bind:this={scrim}
  aria-label="Close"
  class={scrimVariants({ class: "travels travels-as-scrim absolute inset-0" })}
  data-arriving={arriving || undefined}
  data-leaving={leaving || undefined}
  data-slot="scrim"
  onclick={onpark}
  tabindex="-1"
  type="button"
></button>
<div
  bind:this={sheet}
  class="travels travels-as-sheet absolute inset-x-0 bottom-0"
  data-arriving={arriving || undefined}
  data-leaving={leaving || undefined}
  data-slot="sheet"
  style:--sheet-room={room}
  {@attach dragToDismiss({ edge: "bottom", dismiss, fade: () => scrim })}
>
  {@render children()}
</div>
