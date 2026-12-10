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
   * Its entrance waits (`data-entrance-waits`, paused at its start, where the
   * sheet stands off the screen's edge) until frames come in time again, and
   * runs from the first frame after one drawn in two 60Hz frames or less
   * (`IN_TIME_MS`). WebKit starts an animation's clock as the style that runs
   * it is resolved, and the frame carries it to the screen only once its
   * layout and paint are done: a press 0.5s after the page showed built the
   * phone's sidebar in its own task, its next frames took 250 to 380ms each,
   * the slide stood 280ms on by the second and was over by the third, and
   * the sheet showed up whole where it rests with no slide seen (iOS 27.2
   * Simulator, 2026-12-05). Where the frames after a press are short, as
   * with the sidebar built ahead, the slide begins a frame later. A page
   * whose frames stay long does not hold it past `WAIT_MS`.
   */
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { pressable } from "#lib/components/ui/floating-presence.js";
  import { ownPresses, raise, topLayer } from "#lib/components/ui/top-layer.js";

  /** A frame drawn in time, ms: two frames at 60Hz. */
  const IN_TIME_MS = 34;
  /**
   * The longest its entrance waits for frames in time, ms: past the longest
   * run of long frames measured after a press (about 650ms, the sidebar
   * pressed 0.5s after the page showed, in the iOS 27.2 Simulator).
   */
  const WAIT_MS = 1000;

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

  /** The frame its entrance runs from has come (`data-entrance-waits`). */
  let begun = $state(false);
  $effect(() => {
    if (!open) {
      begun = false;
      return;
    }
    // A frame's callbacks run before its style and layout, so the time from
    // one frame's callbacks to the next is how long that frame took. The
    // first is the frame that lays the sheet out open.
    let frame = 0;
    let opened: number | null = null;
    let last = 0;
    const tick = (at: number) => {
      opened ??= at;
      if (at > opened && (at - last <= IN_TIME_MS || at - opened >= WAIT_MS)) {
        begun = true;
        return;
      }
      last = at;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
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
  data-entrance-waits={(open && !begun) || undefined}
  data-offscreen={rest || undefined}
  data-rest={rest || undefined}
  style:pointer-events={pressable(open)}
  style:--sheet-away={away}
  style:--sheet-room={room === undefined ? undefined : `${room}px`}
  data-layers-held={rest || comingIn || undefined}
  {@attach topLayer}
  {@attach ownPresses}
  {@attach entrance}
>
  {@render children()}
</div>
