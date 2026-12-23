<script lang="ts" module>
  /** Every shown panel's close (closePeeks). */
  const shown = new Set<() => void>();

  /**
   * Puts every shown hover panel away: a phone's preview sheet rising or
   * taking the focus (SideSheet), which no panel opened from the page
   * stands over.
   */
  export function closePeeks(): void {
    for (const close of [...shown]) {
      close();
    }
  }
</script>

<script lang="ts">
  import { detach } from "@cawco/core/detach";
  /**
   * The house hover panel: the delegate tray's chip panel, and the rail's
   * session card. One surface for whichever thing the pointer rests on; when
   * it moves to the next one the panel glides there (translate on
   * --duration-base, --ease-drawer) and takes the new content's size (morph)
   * while the content cross-fades, rather than closing and opening again.
   * It comes in with a 4px rise from .98 and leaves as a fade.
   *
   * `watch` is the session whose live tail the content draws: watched while
   * the panel shows it, and for 2s after, so a pointer that wanders off and
   * back does not drop the stream and fetch it again. Moving to a session
   * whose tail is still being read keeps the panel's size until it lands.
   *
   * Where it stands is the caller's: `beside` the chip that opened it (its
   * `aria-controls`), on the kit's layer (ui/anchored), which turns it to
   * the chip's other side, else hangs it below, where its own side has no
   * room; `above` a row of chips (`--x` along
   * the row, clamped to `--span`, growing from `--origin`), drawn in the
   * row; or to the `right` of a list at `--x`/`--y` in the viewport, where
   * it opens and in the top layer (ui/top-layer), over every clip round it.
   * Either way it climbs the ladder from where it opens (a float, theme.css
   * `surface`). On those two a 4px
   * bridge on the side facing the trigger keeps the pointer over the panel
   * as it crosses the gap. A `right` panel placed under or over its trigger
   * instead (a comment's chip) names its `edge` nearest the trigger: it
   * comes in along the vertical axis from that edge, 4px, and grows from it.
   *
   * A panel never outlives the place it was opened from. A conversation
   * left is kept mounted (SessionSurface), its panels with it, so while
   * one is shown it asks its owner to close it (`onclose`) when a link in
   * it is followed, when the page navigates (a session's tab is a shallow
   * one), and when a phone's preview sheet rises or takes the focus
   * (closePeeks).
   */
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import type { HTMLAttributes } from "svelte/elements";
  import type { TransitionConfig } from "svelte/transition";
  import { layerProps } from "#lib/components/ui/anchored.svelte.js";
  import { elevatedVariants } from "#lib/components/ui/elevated/index.js";
  import { topLayer } from "#lib/components/ui/top-layer.js";
  import { fades, turns } from "#lib/platform/arrives.js";
  import { dur, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { morph } from "#lib/platform/motion/morph.svelte.js";
  import { onNavigate } from "$app/navigation";
  import { sessionsStore } from "./stores/sessions.svelte";
  import {
    unwatchDelegate,
    watchDelegate,
  } from "./stores/subscriptions.svelte";
  import { readTranscript } from "./stores/transcript-reads.svelte";

  let {
    key,
    watch = null,
    gliding = false,
    side,
    edge,
    onclose,
    flush = false,
    fit = false,
    children,
    ...rest
  }: Omit<HTMLAttributes<HTMLDivElement>, "children"> & {
    /** What it shows draws its own inline inset (a pin's thread, PinCard), so what scrolls in it pads inside its own clip: the panel pads its block sides alone. */
    flush?: boolean;
    /**
     * What it shows fits the room by giving up rows of its own (a live
     * tail, which keeps its newest): the panel clips to the room rather than
     * scrolling, so its head and actions stay whole and nothing scrolls.
     */
    fit?: boolean;
    /** What the panel shows; null closes it. A new key cross-fades. */
    key: string | null;
    /** Its owner's close: sets `key` to null. */
    onclose: () => void;
    /** The session whose live tail the content draws. */
    watch?: string | null;
    /** Moving from one trigger to the next: the panel travels. */
    gliding?: boolean;
    side: "above" | "right" | "beside";
    /**
     * Where a `right` panel stands under (`top`) or over (`bottom`) its
     * trigger, its edge nearest it: it enters from that edge, never sideways.
     */
    edge?: "top" | "bottom";
    children: Snippet<[string]>;
  } = $props();

  /**
   * The watched session's tail is still being read. The read publishes in
   * chunks, so the first rows to arrive are not yet the tail's size: it is
   * pending until the read is done.
   */
  const pending = $derived.by(() => {
    if (!watch) {
      return false;
    }
    const branch = sessionsStore.session(watch);
    return !branch || branch.loading || branch.hydrating;
  });
  // Landed: the hold is spent, and a later re-read never brings it back.
  $effect(() => {
    if (!pending) {
      held = null;
    }
  });
  /**
   * The size the content had before the panel moved to the next trigger.
   * While the next one's tail is still on its way the new content holds it
   * (its head at once, skeleton lines under), so the panel resizes once,
   * when the tail lands, and not at all when it lands the same size.
   */
  let held = $state<{ w: number; h: number } | null>(null);
  /** The shown content's size, kept as it changes; a leaving one never counts. */
  let size: { w: number; h: number } | null = null;
  /**
   * The panel has come in: from here a change to what it holds tweens its
   * size (morph). While it is still coming in, what settles in it (a tail
   * drawn the frame after the panel mounts) is part of its entrance, and
   * the panel takes that size as it rises: its open is one motion, never
   * the rise and a size tween a frame behind it.
   */
  let entered = $state(false);
  const measure: Attachment<HTMLElement> = (node) => {
    // biome-ignore lint/style/noRestrictedGlobals: reads only: the content's size, kept in a plain variable for the next trigger's hold
    const watcher = new ResizeObserver(() => {
      if (node.style.position !== "absolute") {
        size = { w: node.offsetWidth, h: node.offsetHeight };
      }
    });
    watcher.observe(node);
    return () => watcher.disconnect();
  };
  $effect.pre(() => {
    const next = key;
    untrack(() => {
      held = next && size ? { ...size } : null;
      if (!next) {
        size = null;
        // Shut, it has come in no longer: the next open comes in afresh,
        // never morphing what lands in it before its rise has begun.
        entered = false;
      }
    });
  });
  // A tail that does not land within the wait's grace (a machine that is
  // away, a read that fails) releases the hold: the card takes its own
  // content's size rather than standing at the last one's, empty.
  $effect(() => {
    if (!held) {
      return;
    }
    const release = setTimeout(() => {
      held = null;
    }, dur("--duration-loop"));
    return () => clearTimeout(release);
  });

  const isShown = $derived(key !== null);
  $effect(() => {
    if (!isShown) {
      return;
    }
    const close = () => onclose();
    shown.add(close);
    return () => shown.delete(close);
  });
  onNavigate(() => {
    if (key !== null) {
      onclose();
    }
  });
  /** A link in it followed: the panel stays where it was opened from. */
  const followed: Attachment<HTMLElement> = (node) => {
    const click = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest("a[href]")) {
        onclose();
      }
    };
    node.addEventListener("click", click);
    return () => node.removeEventListener("click", click);
  };

  const releases = new Map<string, ReturnType<typeof setTimeout>>();
  $effect(() => {
    const id = watch;
    if (!id) {
      return;
    }
    untrack(() => {
      const release = releases.get(id);
      if (release) {
        clearTimeout(release);
        releases.delete(id);
        return;
      }
      watchDelegate(id);
      if (!sessionsStore.session(id)?.messages.length) {
        detach(readTranscript(id), "readTranscript");
      }
    });
    return () => {
      releases.set(
        id,
        setTimeout(() => {
          releases.delete(id);
          unwatchDelegate(id);
        }, 2000)
      );
    };
  });

  /** Where a `right` panel grows from, down from its trigger's top (--y): its row's centre, or its own bottom edge over its trigger. */
  const growsFrom = $derived(edge === "bottom" ? "100%" : "var(--origin)");

  /** `beside`: its box on the kit's layer, on the chip that names it (`aria-controls`). */
  const layer =
    untrack(() => side) === "beside"
      ? layerProps(() => ({
          side: "right",
          align: "start",
          sideOffset: numberOf("--spacing-inside"),
          collisionPadding: numberOf("--spacing-items"),
          below: true,
        }))
      : null;
  /**
   * What is leaving stays mounted while its fade runs. The fade is the
   * element's own transition, turned by the `inert` Svelte sets on a node on
   * its way out and takes back from one asked for again, so either way it
   * turns round from where it is.
   */
  const fadeAway = (_node: Element): TransitionConfig => ({
    duration: dur("--duration-fast"),
  });
  /**
   * The old content fades out of the flow, so the panel's size tweens once,
   * straight to the new content's (morph), under both.
   */
  const swapOut = (node: HTMLElement) =>
    turns(node, {
      lift: () => ({
        position: "absolute",
        inset: "var(--spacing-groups) var(--spacing-groups) auto",
      }),
      over: "--duration-fast",
    });
</script>

<!-- The panel comes and goes inside a box of its own that stays, so its
     opening and closing change no child of the element it is drawn in.
     Drawn in the rail (SessionHover), that element is the rail itself, which
     keeps the same children while a card opens and closes. The box draws nothing (`contents`): the panel
     places itself on its trigger, on the kit's layer or in the top layer.
     A span, since a chip stands in a line of text (a `<p>`): the page the
     server sends is parsed, and a `<div>` there closes the paragraph, so the
     words after the chip stood on lines of their own until the browser drew
     the row itself. -->
<span class="contents" data-slot="hover-panel-slot">
  {#if key}
    <!-- Over a row of chips (`above`, the base): at its chip, pulled back inside
         the row's end, and raised by --rise over whatever stands on the row
         between them. Beside a list (`right`): level with its row, pulled back
         inside the viewport by its own height (the 100%), 8px
         clear of either edge; it grows from its row's centre, which is --origin
         under the row's top (--y) wherever the panel's own top (--top) ends up;
         standing over its trigger (`edge` bottom), from its own bottom edge.
         The 4px bridge between the panel and its trigger is its `after:`. -->
    <div {...layer} class={layer ? undefined : "contents"}>
      <div
        {...rest}
        class={elevatedVariants({
          look: "float",
          flush: true,
          class: [
            "pointer-events-auto w-max hover-panel-motion starting:opacity-0 motion-safe:starting:transform-(--panel-enters) [&[inert]]:opacity-0",
            layer
              ? "relative flex max-w-full flex-col origin-(--kit-origin) in-data-placing:transition-none in-data-placing:opacity-0 motion-safe:in-data-placing:transform-(--panel-enters)"
              : "absolute start-0 bottom-(--panel-bottom) z-2 origin-(--panel-origin-above) translate-x-(--panel-x) side-right:fixed side-right:start-(--x) side-right:top-0 side-right:bottom-auto side-right:z-(--layer-float) side-right:origin-(--panel-origin-right) side-right:translate-x-0 side-right:translate-y-(--top) side-above:after:absolute side-above:after:inset-x-0 side-above:after:top-full side-above:after:h-1 side-right:after:absolute side-right:after:inset-y-0 side-right:after:end-full side-right:after:w-1",
          ],
        })}
        data-gliding={gliding || undefined}
        data-edge={edge}
        data-side={side}
        data-state={layer ? "open" : undefined}
        style:--panel-bottom={"calc(100% + var(--spacing) + var(--rise, 0px))"}
        style:--panel-origin-above="var(--origin) 100%"
        style:--panel-origin-right="0 calc(var(--y) + {growsFrom} - var(--top))"
        style:--panel-x="max(0px, min(var(--x), calc(var(--span) - 100%)))"
        style:--top={"clamp(var(--spacing-items), var(--y), calc(100dvh - 100% - var(--spacing-items)))"}
        ontransitionend={(event) => {
          if (
            key !== null &&
            event.target === event.currentTarget &&
            event.propertyName === "opacity"
          ) {
            entered = true;
          }
        }}
        out:fadeAway
        {@attach side === "right" ? topLayer : undefined}
        {@attach followed}
        {@attach entered ? morph({ width: true }) : undefined}
      >
        <!-- The content's own width, capped at 440px or the room (less the
           border): never the panel's, so the panel's size tween (morph, which
           watches this box) does not resize what it is watching. -->
        <div
          class={[
            "relative grid min-h-0 w-max max-w-(--cell-max) max-h-hover-room pt-items fold-room-items",
            fit ? "grid-rows-1 overflow-clip" : "overflow-y-auto",
            !flush && "px-inset",
          ]}
          style:--cell-max={"calc(min(calc(var(--spacing) * 110), var(--span, calc(var(--spacing) * 110))) - 2 * var(--border-w))"}
        >
          <!-- The next one fades in where one is leaving, never as the panel
             itself comes in. -->
          {#key key}
            <div
              class={[
                "col-start-1 row-start-1 min-w-0",
                fit && "flex min-h-0 flex-col",
              ]}
              style:block-size={pending && held ? `${held.h}px` : null}
              style:inline-size={pending && held ? `${held.w}px` : null}
              in:fades
              out:swapOut
              {@attach measure}
            >
              {@render children(key)}
            </div>
          {/key}
        </div>
      </div>
    </div>
  {/if}
</span>
