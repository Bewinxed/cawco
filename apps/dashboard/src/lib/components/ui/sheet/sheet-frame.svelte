<script lang="ts">
  /**
   * A sheet's own element, drawn through its Content primitive's `child`,
   * and its motion: the kit's side sheet (sheet-content) and bottom sheet
   * (ui/drawer). bits-ui then holds the body's lock only while it is open,
   * and clears it at once; closing, it lets presses through
   * (floating-presence). It stands in the top layer where it renders
   * (ui/top-layer), unless a host holds it (`hosted`). `room`, its floating
   * header's height (`--sheet-room`), is what the content's scroller pads
   * its top by.
   *
   * It comes in from `side` and leaves by it, opened and closed by its owner
   * or drawn by a finger, as one motion (motion/drag `slides`), its scrim as
   * clear as it is off the screen. `handle`, `stops` and `ondrawn` are that
   * motion's. A finger puts it away where its root lets it be closed.
   *
   * `rest`: a kept sheet closed and off the screen (sheet-content `keep`).
   * It stands away and unseen (its own box clear, what it holds skipped:
   * `content-visibility: hidden`), never painted, out of the accessibility
   * tree and the focus order (bits-ui still names it a modal dialog, so
   * `aria-hidden` says it too), and its loops carry no animation
   * (`data-offscreen`, design.css), so nothing in it runs while it rests.
   * An open only makes it seen and slides it in: what it holds is styled
   * anew in the tap only where it changed while it rested.
   *
   * On its way in, from the open until it stands (`stood`), and on its way
   * out, it is `data-coming-in`: the loops under it carry no animation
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
   */
  import { type Snippet, untrack } from "svelte";
  import { passThrough } from "#lib/components/ui/pass-through.svelte.js";
  import { ownPresses, raise, topLayer } from "#lib/components/ui/top-layer.js";
  import {
    dragToDismiss,
    type Edge,
    type Stops,
  } from "#lib/platform/motion/drag.svelte.js";
  import { ownStyle } from "./own-style.js";
  import { closer } from "./sheet.svelte";

  let {
    props,
    open,
    side,
    hosted = false,
    room,
    rest = false,
    scrim = null,
    handle,
    stops,
    stands,
    ondrawn,
    onstood,
    children,
  }: {
    props: Record<string, unknown>;
    open: boolean;
    side: Edge;
    hosted?: boolean;
    room?: number;
    rest?: boolean;
    scrim?: HTMLElement | null;
    handle?: string;
    stops?: Stops;
    /** Whether this opening stands it at its rest at once. */
    stands?: () => boolean;
    /** Drawn `at` px toward its edge, in every frame it moves. */
    ondrawn?: (at: number) => void;
    /** It stands open: slid in, or let go there by a hand. */
    onstood?: () => void;
    children: Snippet;
  } = $props();

  /** Where it stands while it is away: out past the edge it comes in from. */
  const AWAY: Record<Edge, string> = {
    left: "translate3d(-100%, 0, 0)",
    right: "translate3d(100%, 0, 0)",
    top: "translate3d(0, -100%, 0)",
    bottom: "translate3d(0, 100%, 0)",
  };

  let sheet = $state<HTMLElement | null>(null);
  // Kept in the page while shut, it opens over every float shown since it
  // mounted (top-layer.ts), as soon as it stops resting: a finger that may
  // draw it out (sheet-content `warm`) raises it then, off the screen, not
  // in the frame its pull takes it in (21ms of that frame's 63 in Chromium).
  // One that mounts open stands where it was shown.
  let wasUp = untrack(() => open || !rest);
  $effect(() => {
    const up = open || !rest;
    if (up && !wasUp && sheet && !hosted) {
      raise(sheet);
    }
    wasUp = up;
  });

  const own = $derived.by(() => {
    const { style, ...others } = props;
    return { rest: others, style: typeof style === "string" ? style : "" };
  });
  const wear = $derived(sheet && ownStyle(sheet));
  $effect(() => {
    wear?.(own.style);
  });

  /** Closing, presses pass through it to the page, unless a scrim stands over it. */
  const presses = passThrough(
    () => open,
    () => sheet
  );

  /** It stands in view since it last opened. */
  let stood = $state(false);
  $effect(() => {
    if (!open) {
      stood = false;
    }
  });
  /** On its way in, or warmed for a finger, or leaving: not standing in view. */
  const comingIn = $derived(!(rest || stood));

  const close = closer();
  const closes = $derived(close() !== null);
  $effect(() => {
    const node = sheet;
    if (!node) {
      return;
    }
    const dismiss = closes ? () => close()?.() : undefined;
    const edge = side;
    const grabbed = handle;
    const heights = stops;
    return untrack(() =>
      dragToDismiss({
        dismiss,
        edge,
        fade: () => scrim,
        handle: grabbed,
        scrolls: edge === "top" || edge === "bottom",
        slides: {
          drawn: (at) => ondrawn?.(at),
          stood: () => {
            if (open) {
              stood = true;
            }
            onstood?.();
          },
          stands: () => stands?.() ?? false,
          stops: heights,
        },
      })(node)
    );
  });
</script>

<div
  {...own.rest}
  bind:this={sheet}
  aria-hidden={!open || undefined}
  data-coming-in={comingIn || undefined}
  data-offscreen={rest || undefined}
  data-rest={rest || undefined}
  data-side={side}
  data-stood={(open && stood) || undefined}
  style:pointer-events={presses.value}
  style:--sheet-away={AWAY[side]}
  style:--sheet-room={room === undefined ? undefined : `${room}px`}
  data-layers-held={rest || comingIn || undefined}
  {@attach hosted ? undefined : topLayer}
  {@attach ownPresses}
>
  {@render children()}
</div>
