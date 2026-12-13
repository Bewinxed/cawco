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
   * It stands away and unseen (its own box clear, what it holds skipped:
   * `content-visibility: hidden`), never painted, out of the accessibility
   * tree and the focus order (bits-ui still names it a modal dialog, so
   * `aria-hidden` says it too), and its loops carry no animation
   * (`data-offscreen`, design.css), so nothing in it runs while it rests.
   * An open only makes it seen and slides it in: what it holds is styled
   * anew in the tap only where it changed while it rested.
   *
   * On its way in, from the open until its own entrance has ended
   * (`stood`), it is `data-coming-in`: the loops under it carry no animation
   * yet (design.css), as they carry none while it rests. Resting and on its
   * way in it holds the highlight's layers off the compositor
   * (`data-layers-held`, design.css `--layers-held`, said on each highlight
   * host: a custom property set here and inherited restyled the whole rail,
   * 944 elements, at the open and again at the entrance's end). So nothing
   * in it is lifted onto a compositing layer of its own
   * until it stands in view. WebKit paints such a layer only once it lies in
   * view at a commit, and a sheet coming in from off screen lies there at
   * none of the first few: the phone's sidebar slid in with its Recent rows
   * missing for 6 to 8 frames, its loops' layers and the highlight's (with
   * the rows over them, which WebKit lifts too) all made in the open's first
   * frame (iOS 27.2 Simulator, 2026-12-05). Its loops start, and its layers
   * are lifted, once it stands.
   *
   * Its entrance and its exit wait at their start until frames come in
   * time again (`data-motion-waits`, motion/motion-wait): WebKit starts
   * their clock as their style is resolved, and a press that built the
   * sidebar in its own task spent the slide before the sheet's first frame.
   */
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { passThrough } from "#lib/components/ui/pass-through.svelte.js";
  import { ownPresses, raise, topLayer } from "#lib/components/ui/top-layer.js";
  import { motionWait } from "#lib/platform/motion/motion-wait.svelte.js";

  let {
    props,
    open,
    away,
    room,
    rest = false,
    scrim = null,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    away: string;
    room?: number;
    rest?: boolean;
    /** Its scrim, which waits with it: the dim never fades in ahead of the sheet it dims for. */
    scrim?: HTMLElement | null;
    children: Snippet;
  } = $props();

  let sheet = $state<HTMLElement | null>(null);
  // Kept in the page while shut, it opens over every float shown since it
  // mounted (top-layer.ts); one that mounts open stands where it was shown.
  let wasOpen = untrack(() => open);
  $effect(() => {
    if (open && !wasOpen && sheet) {
      raise(sheet);
    }
    wasOpen = open;
  });

  /** Closing, presses pass through it to the page, unless a scrim stands over it. */
  const presses = passThrough(
    () => open,
    () => sheet
  );

  /** Its entrance or exit waits for frames in time (`data-motion-waits`). */
  const moving = motionWait(() => open);
  // Its scrim holds at its start with it, so the dim and the sheet move on
  // one clock: held alone, the sheet waited while its scrim faded in, the
  // phone's sidebar dimming the page for most of a second before it came.
  $effect(() => {
    scrim?.toggleAttribute("data-motion-waits", moving.waits);
  });

  /** Its entrance has ended since it last opened: it stands in view. */
  let stood = $state(false);
  $effect(() => {
    if (!open) {
      stood = false;
    }
  });
  /** On its way in: open, its entrance not yet ended. */
  const comingIn = $derived(open && !stood);

  /**
   * The end of its own entrance (`sheet-in`, or `fade-in` with less motion),
   * or of a run cut short while it stays open (a finger taking the sheet
   * mid-way). Its exit's end, or what its content runs, is not it.
   */
  const entrance: Attachment<HTMLElement> = (node) => {
    const ended = (event: AnimationEvent) => {
      if (event.target === node && open) {
        stood = true;
      }
    };
    node.addEventListener("animationend", ended);
    node.addEventListener("animationcancel", ended);
    return () => {
      node.removeEventListener("animationend", ended);
      node.removeEventListener("animationcancel", ended);
    };
  };
</script>

<div
  {...props}
  bind:this={sheet}
  aria-hidden={rest || undefined}
  data-coming-in={comingIn || undefined}
  data-motion-waits={moving.waits || undefined}
  data-offscreen={rest || undefined}
  data-rest={rest || undefined}
  style:pointer-events={presses.value}
  style:--sheet-away={away}
  style:--sheet-room={room === undefined ? undefined : `${room}px`}
  data-layers-held={rest || comingIn || undefined}
  {@attach topLayer}
  {@attach ownPresses}
  {@attach entrance}
>
  {@render children()}
</div>
