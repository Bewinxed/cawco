<script lang="ts">
  /**
   * A comment's thread as a bottom sheet: on a phone and under a finger, in
   * a preview's well (PreviewPane) and over a conversation (CommentChip);
   * and under the phone line, what rises over a design graph's drawing (its
   * map, move and dials: DesignGraph).
   * The kit's bottom sheet (ui/drawer, `hosted` in a host of its own, as
   * SideSheet's preview sheet is), with its grabber and two stops: half its
   * room, where it opens, and the whole room, where it also stands while a
   * reply in it is typed over a keyboard. A finger on the grabber drags
   * it between them, 1:1, and it goes on to the next the way the finger was
   * going; dragged below the lower one it goes, as Close does. A tap on the
   * grabber steps it to the other stop. What it holds is as tall as the part
   * of the sheet standing in its room, so the reply at its foot is always in
   * reach and the thread over it is what scrolls; the sheet itself is as
   * tall as the room, so its ground reaches the room's foot wherever a hand
   * holds it.
   *
   * Its holder keeps it drawn and drives `open`: closed, it slides out (a
   * fade under reduced motion), and says so once it has (`onclosed`),
   * however the close came: the prop, Close, Escape or a drag. Opened again
   * before then, the same sheet turns back up, its reply as it stood.
   */
  import type { Snippet } from "svelte";

  import * as Drawer from "#lib/components/ui/drawer/index.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { restand, type Stops } from "#lib/platform/motion/drag.svelte.js";

  let {
    open,
    label,
    onclose,
    onescape = onclose,
    onclosed,
    onmoved,
    surface = $bindable(),
    short = false,
    tall = false,
    flush = false,
    lift = 0,
    children,
  }: {
    open: boolean;
    /** What it holds, read out: the sheet's name. */
    label: string;
    /** Close, Escape, or the sheet dragged below its lower stop. */
    onclose: () => void;
    /** Escape: what it puts away, where that is not the whole sheet. */
    onescape?: () => void;
    /** Closed and done sliding down: its holder may stop drawing it. */
    onclosed?: () => void;
    /** It came to rest (risen, settled on a stop, or gone): it is moved by a transform, which no size observer hears. */
    onmoved?: () => void;
    /** The sheet as drawn: what covers the page, for its holder to tell. */
    surface?: HTMLElement;
    /**
     * What it holds is a line or two (an empty list), or the page above it
     * is to be tapped (a thread being placed again, its bar and Cancel at
     * the top): its lower stop is low enough to hold that, never half its
     * room standing empty or covering the page.
     */
    short?: boolean;
    /**
     * What it holds reads from its top and has no page above it to show (a
     * comment chip's thread in the transcript): it opens at its whole room,
     * so its question and first message stand in view with the reply under
     * them (HIG, Sheets: leave out the medium detent "if a sheet's content
     * is more useful when it displays at full height"). A thread over its
     * page opens at half, the page lifting its pill above the sheet.
     */
    tall?: boolean;
    /**
     * What it holds draws its own inline inset (a pin's thread, PinCard; the
     * list, CommentRail), so what scrolls in it pads inside its own clip:
     * the sheet pads none.
     */
    flush?: boolean;
    /** What stands over the room's foot already (the pane's own line), px: the sheet stands on it. */
    lift?: number;
    children: Snippet;
  } = $props();

  /** Its stops, as shares of its room: half, where it opens (the thread's head and the reply in view), and the whole room, to read a long thread. */
  const HALF = [0.5, 1];
  /** Holding a line or two: its bar and that line, and the whole room. Our call: under a quarter, which holds the bar and a line on a phone of 640px or taller. */
  const LOW = [0.22, 1];
  const SHARES = $derived(short ? LOW : HALF);

  let host = $state<HTMLDivElement>();
  let room = $state(0);
  const measured = frameSize(
    (node: HTMLDivElement) => node.offsetHeight,
    (value) => {
      room = value;
    }
  );
  /** The stop it stands at, by its place in `SHARES`. */
  let stop = $state(0);
  const stops: Stops = {
    at: () => stop,
    choose: (next) => {
      stop = next;
    },
    heights: () => SHARES.map((share) => Math.round(room * share)),
    room: () => room,
  };
  // Each opening starts at half its room, or at the whole of it (`tall`).
  $effect.pre(() => {
    if (open) {
      stop = tall ? 1 : 0;
    }
  });
  let drawer = $state<HTMLElement | null>(null);
  const keysRaise = Drawer.wholeOverKeys({
    at: () => stop,
    go: (to) => {
      stop = to;
    },
    node: () => drawer,
    whole: 1,
  });
  /** The room the sheet last stood in. */
  let roomWas = 0;
  // It goes to the stop asked; its room changed (a keyboard's lift, the
  // pane resized), its foot moves with the host's, and it with that, at once.
  $effect(() => {
    const now = room;
    if (drawer && SHARES[stop] !== undefined) {
      restand(drawer, { cut: now !== roomWas || keysRaise() });
    }
    roomWas = now;
  });
  /** How much of the sheet stands below its room at its stop: what it holds is that much shorter. */
  const below = $derived(Math.round(room * (1 - (SHARES[stop] ?? 1))));

  /*
   * A panel's floating head (SideSurface's) yields to the sheet as the
   * sheet's top comes within a head's height of its foot, and is gone by the
   * time the top reaches it, so the sheet never covers a head still drawn.
   * At half its room the head stands whole over the page; at the whole room
   * the sheet is the screen and its own bar stands where the head was, the
   * head gone under it; between, the two bars never overlap. The sheet
   * stands over the head (its host's `z-3`).
   *
   * In the phone's preview sheet (SideSheet's `data-preview-sheet`) the
   * panel is itself a sheet, its grabber over its head: the room starts
   * under the head (the host's `top`), and the head, never covered, stays.
   * Covering it there stood the panel's grabber and the sheet's own one
   * pill on pill over the sheet's bar.
   */
  let head: HTMLElement | null = null;
  /** The head's own height: its room, as laid out. */
  let headRoom = 1;
  $effect(() => {
    const card = host?.closest<HTMLElement>('[data-slot="side-card"]');
    if (!(open && card) || card.closest("[data-preview-sheet]")) {
      return;
    }
    head = card.querySelector<HTMLElement>('[data-slot="side-head"]');
    headRoom = head?.offsetHeight || 1;
    return () => {
      head?.style.removeProperty("opacity");
      head = null;
    };
  });
  /** The sheet is drawn with its top `top` px down its room. */
  function drawn(top: number): void {
    if (head) {
      head.style.opacity = String(
        Math.min(1, Math.max(0, (top - headRoom) / headRoom))
      );
    }
  }
</script>

<div
  bind:this={host}
  class="pointer-events-none absolute inset-x-0 top-0 z-3 bottom-sheet-foot overflow-clip fold-flat in-data-preview-sheet:top-side-room"
  style:--sheet-foot="{lift}px"
  data-slot="thread-sheet-host"
  {@attach measured}
></div>
<!-- Drawn once its room is measured: its stops are px of it. -->
{#if host && room > 0}
  <Drawer.Root
    onOpenChange={(next) => {
      if (!next) {
        onclose();
      }
    }}
    onOpenChangeComplete={(next) => {
      if (!next) {
        onclosed?.();
        onmoved?.();
      }
    }}
    {open}
  >
    <Drawer.Content
      container={host}
      handle="[data-sheet-grab]"
      hosted
      modal={false}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onEscapeKeydown={(event) => {
        event.preventDefault();
        onescape();
      }}
      ondrawn={drawn}
      onstood={onmoved}
      {stops}
      title={label}
      trapFocus={false}
      bind:ref={drawer}
    >
      <!-- The app's bottom sheet, as every drawer on a phone is (the kit's
           DrawerContent, DESIGN.md Sheet): edge to edge on the room's foot,
           its top corners rounded and its hairline along the top edge, the
           raised surface, at both stops; what it holds stands on that one
           surface and brings none of its own. -->
      <div
        bind:this={surface}
        class={elevatedVariants({
          look: "sheet",
          class: "relative flex h-full min-h-0 flex-col",
        })}
        data-slot="thread-sheet"
      >
        <Drawer.Grab
          more={stop === 0}
          onpress={() => {
            stop = stop === 0 ? 1 : 0;
          }}
        />
        <!-- Never a scroller, and no clip of its own: what it holds scrolls in its own
             (the rail's rows, a thread's entries), each holding its scroll
             (design.css `overflow-y-auto`). A finger's touch-action is read from its
             element up to the nearest scroller (Pointer Events, "Determining
             supported touch behavior"), and as one (`overflow-x: hidden`
             makes `overflow-y` auto) this box handed every pan on the
             Comments sheet's bar and lists back to the browser: with nothing of the sheet's
             to scroll there, the pan went on to the transcript behind. A
             clip here cut the reply's shadow at the sheet's foot; the host
             stops paint at the room's edge. -->
        <div
          class={[
            "flex h-(--sheet-shown) min-h-0 min-w-0 flex-col gap-items pt-items pb-safe-inset",
            !flush && "px-inset",
          ]}
          data-safe-bottom
          data-slot="thread-sheet-body"
          style:--sheet-shown="calc(100% - {below}px)"
        >
          {@render children()}
        </div>
      </div>
    </Drawer.Content>
  </Drawer.Root>
{/if}
