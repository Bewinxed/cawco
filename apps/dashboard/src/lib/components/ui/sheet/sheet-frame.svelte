<script lang="ts">
  /**
   * A sheet's own element, drawn through its Content primitive's `child`
   * (the sheet's, the alert dialog's tray): bits-ui then holds the body's
   * lock only while it is open, and clears it at once; closing, it lets
   * presses through (floating-presence). `away` is where it travels from and
   * to (`--sheet-away`); `room`, its floating header's height
   * (`--sheet-room`), which the content's scroller pads its top by.
   *
   * `rest`: a kept sheet closed and its exit played (sheet-content `keep`).
   * It stands away and unseen (`visibility: hidden`): styled and laid out as
   * its content is built and changed, never painted, out of the
   * accessibility tree and the focus order (bits-ui still names it a modal
   * dialog, so `aria-hidden` says it too), and its loops carry no animation
   * (`data-offscreen`, design.css), so nothing in it runs while it rests.
   * An open only makes it seen and slides it in: nothing in it is styled or
   * laid out anew in the tap.
   */
  import type { Snippet } from "svelte";
  import { pressable } from "#lib/components/ui/floating-presence.js";

  let {
    props,
    open,
    away,
    room,
    rest = false,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    away: string;
    room?: number;
    rest?: boolean;
    children: Snippet;
  } = $props();
</script>

<div
  {...props}
  aria-hidden={rest || undefined}
  data-offscreen={rest || undefined}
  data-rest={rest || undefined}
  style:pointer-events={pressable(open)}
  style:--sheet-away={away}
  style:--sheet-room={room === undefined ? undefined : `${room}px`}
>
  {@render children()}
</div>
