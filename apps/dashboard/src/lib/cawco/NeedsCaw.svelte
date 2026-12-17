<script lang="ts" module>
  import { cawHeadWords } from "@cawco/core/words/caw-head";
  import { needs as needCount } from "@cawco/core/words/helpers";
  import { askCount, home } from "./home/home-state.svelte";
  import { boardStore } from "./stores/board.svelte";

  /**
   * What he says with nothing to count: "All caught up" only once the fleet
   * is read over a live hub (PRODUCT.md: an empty answer is only given when
   * it is known); before that, that he has nothing to count from yet. Why
   * the hub is away is the connection band's to say (HubBand), never his.
   */
  export function cawQuiet(): string {
    switch (home.status) {
      case "connected":
        return cawHeadWords.caughtUp;
      case "reading":
        return cawHeadWords.reading;
      case "connecting":
      case "unreachable":
        break;
    }
    return cawHeadWords.waiting;
  }
</script>

<script lang="ts">
  /**
   * Caw's head in the top bar: the way into what needs the operator (the
   * home's Needs you: every parked ask, a project past its cap; home-state `needs`, the rows Home's Needs you section shows).
   *
   * He is his compacted head (assets/mascot/README.md, `compacted`: a head
   * that fills its box, built for 18 px), one of the bar's own items (Shell),
   * the kit's BarItem as each of them is.
   * His head's optical centre, not his drawing's box, stands at the item's
   * centre (CAW_HEAD_CENTRE), since his beak and note reach out to one side. The
   * count rides his corner in the bar's badge, morphing digit by digit,
   * while anything waits. When something new arrives he plays his needs-you
   * beat once (`head-beat`: he blinks, stretches up into his alert face,
   * holds it and settles back; his guide: "a gentle beat… never a hello")
   * and holds still again. With less motion only the badge changes.
   *
   * He smiles back at the operator's own pointer (owner: "show the smiling
   * ^^ caw's face/animation on hover and on click"): a pointer coming onto
   * him plays `head-smile`, his eyes squeezing into ^^, which holds while it
   * stays, and leaving plays `head-unsmile` back to rest; a press, by mouse or
   * finger, squashes his head once on --press-scale and smiles, then the
   * drawer opens as it always has. The beat, when one plays, goes first.
   * With less motion nothing plays: his face is simply the ^^ one while the
   * pointer is on him, and his resting one again once it leaves.
   *
   * Each move is a clip of the bar's own files (assets/mascot/README.md,
   * Contract), drawn on a canvas over his face: each opens on the drawing
   * his face shows, so the face stays up until the clip's first frame is
   * drawn, and in the frame it lands his face becomes the drawing it landed
   * on and the clip's Rive is gone. Every drawing keeps two device pixels
   * inside his circle (assets/mascot/scripts/head_circle.py).
   *
   * A tap on him opens his panel, which the Shell stands where the width
   * keeps it (`toggle`): the floating panel on a desk, a card under him on a
   * phone (ShellCards). Inside, Needs you, longest wait first, then the Notices; choosing
   * a row closes it and opens what the row is.
   */
  import { untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { type CawFile, type CawHead, stageCaw } from "./home/Caw.svelte";
  import CawFace, { servedFaceSets } from "./home/CawFace.svelte";
  import { cawNotices } from "./home/caw-notices.svelte";
  import {
    CAW_HEAD_CENTRE,
    CAW_STILL_BLEED,
    cawStill,
  } from "./home/caw-still.svelte";

  let {
    open,
    toggle,
    controls,
    size,
  }: {
    /** His panel stands. */
    open: boolean;
    /** Opens his panel, or shuts it. */
    toggle: () => void;
    /** The id of his panel, where it has one. */
    controls?: string;
    /** His item's size (BarItem `size`): `compact` on the top bar, the least room on a phone. */
    size?: "regular" | "compact";
  } = $props();

  /**
   * His head's side, px: the compacted still fills it, drawn at the size his
   * box lays out at (`--spacing-icon-24`), read back for a page zoomed or
   * scaled; that size before it is read.
   */
  let measured = $state<number | null>(null);
  const head = $derived(measured ?? 24);
  // Read in the frame deliveries (frameSize), on the layout each frame has
  // done, never as it mounts: read in the mount, and again in a frame's
  // callbacks after other writes, each read laid the page out on its own
  // (48 ms of a 209 ms task on a session page's load at 4x). His face is
  // drawn at the side its box lays out at (a border box, unscaled).
  const faceSide: Attachment<HTMLElement> = frameSize(
    (node: HTMLElement) => node.offsetWidth,
    (side) => {
      measured = side;
    }
  );

  const needs = $derived(home.needs);
  const count = $derived(askCount(needs));
  const noticeCount = $derived(cawNotices.count);
  const quiet = $derived(cawQuiet());
  /** "2 notices" after what he says, while any notice stands. */
  const label = $derived(
    [
      count > 0 ? cawHeadWords.needs(count) : quiet,
      noticeCount > 0 && cawHeadWords.notices(noticeCount),
    ]
      .filter(Boolean)
      .join(", ")
  );

  const tipText = $derived(
    [
      count > 0 ? needCount(count, "you") : quiet,
      noticeCount > 0 && cawHeadWords.notices(noticeCount),
    ]
      .filter(Boolean)
      .join(", ")
  );

  /* ── His head: the beat and the smile ─────────────────────────────── */
  /**
   * What his head is doing: resting, or playing one of the bar's clips
   * (`beat`, `in` to his ^^ face, `out` of it), or holding his ^^ face
   * (`smiled`). Each clip opens on the drawing his face shows and lands on
   * the one he rests on after it.
   */
  type Phase = "rest" | "beat" | "in" | "smiled" | "out";
  let phase = $state<Phase>("rest");
  /** The drawing his face shows: his resting head, or his ^^ one. */
  let face = $state<CawFile>("compacted");
  /** The clip playing over his face, a fresh id each time. */
  let clip = $state<{ file: CawHead; id: number } | null>(null);
  /** The clip's first frame is drawn: it stands in for his face. */
  let covering = $state(false);
  let clips = 0;
  /**
   * A beat came while he smiled: it plays the moment he is back at rest, so
   * every clip opens on the drawing his face shows (a cut from ^^ to the
   * beat's resting head would jump).
   */
  let beatNext = false;
  /** A fine pointer is on him. */
  let hovered = false;
  /** A press is down on him. */
  let pressing = false;
  /** A pressed head, squashed while the press lasts. */
  let pressed = $state(false);

  // His ^^ face is drawn ahead, so the frame a smile lands in can show it;
  // and the way back out of it, so its file is read before his first smile
  // goes out over his open panel, not as it does.
  $effect(() => {
    for (const file of ["head-smile", "head-unsmile"] as const) {
      cawStill(file, head).drawn.catch(() => {
        // Drawn again when he smiles.
      });
    }
  });

  function play(file: CawHead, next: Phase) {
    clips += 1;
    covering = false;
    clip = { file, id: clips };
    phase = next;
  }

  /** The clip landed: his face becomes the drawing it landed on, in this frame. */
  function landed() {
    const from = phase;
    clip = null;
    covering = false;
    if (from === "in") {
      face = "head-smile";
      phase = "smiled";
      // A tap's smile: in, and out again once it has landed; and out before
      // a beat waiting on it.
      if (beatNext || !(hovered || pressing)) {
        smileOut();
      }
      return;
    }
    face = "compacted";
    phase = "rest";
    if (beatNext) {
      beatNext = false;
      play("head-beat", "beat");
      return;
    }
    // Still under the pointer when the beat ends, or back under it while the
    // smile went out: he smiles at it.
    if (hovered || pressing) {
      smileIn();
    }
  }

  /**
   * The canvas every clip plays on over his face: one, kept, shown only
   * while a clip's frame is on it (`covered`). A canvas made for each clip
   * and dropped as it landed was a press's work and a landing's.
   */
  let clipCanvas = $state<HTMLCanvasElement | null>(null);
  // Its backing, its 2d context and a smile's first frame made as it
  // mounts, not by the first press: the smile is staged on it and drawn
  // once, unseen (it is hidden until a clip covers his face), then let go.
  $effect(() => {
    const canvas = clipCanvas;
    if (!canvas) {
      return;
    }
    const still = untrack(() => cawStill("head-smile", head));
    canvas.width = still.backing;
    canvas.height = still.backing;
    let here = true;
    let done: (() => void) | undefined;
    stageCaw("head-smile", canvas, still.box, still.dark)
      .then((stage) => {
        if (!here) {
          stage.dispose();
          return;
        }
        let stop: (() => void) | undefined;
        done = () => {
          stop?.();
          stage.dispose();
          done = undefined;
        };
        // Let go once the frame's tick has returned: `drawn` is called in
        // it, before it asks for its next frame.
        const letGo = () => queueMicrotask(() => done?.());
        stop = stage.enter(letGo, letGo);
      })
      .catch(() => {
        // Staged again by his first smile.
      });
    return () => {
      here = false;
      done?.();
    };
  });
  $effect(() => {
    const playing = clip;
    const canvas = clipCanvas;
    if (!(playing && canvas)) {
      return;
    }
    return untrack(() => playClip(playing.file, canvas));
  });

  /** Plays `file` once on `canvas` over his face; returns its stop. */
  function playClip(file: CawHead, canvas: HTMLCanvasElement) {
    const still = cawStill(file, head);
    if (canvas.width !== still.backing) {
      canvas.width = still.backing;
      canvas.height = still.backing;
    }
    let here = true;
    let stop: (() => void) | undefined;
    let dispose: (() => void) | undefined;
    stageCaw(file, canvas, still.box, still.dark)
      .then((stage) => {
        if (!here) {
          stage.dispose();
          return;
        }
        dispose = () => stage.dispose();
        stop = stage.enter(landed, () => {
          covering = true;
        });
      })
      .catch((error: unknown) => {
        console.error(`Caw ${file} did not play`, error);
        landed();
      });
    return () => {
      here = false;
      stop?.();
      dispose?.();
    };
  }

  /** What he has already seen, by key; null until the hub's parked asks are first read (`fleetRead`). */
  let seen: Set<string> | null = null;

  // A new ask, or a new notice: his beat, once. A notice counts for
  // nothing on his badge (it is needs you's), so the beat is how it arrives.
  $effect(() => {
    const keys = [...needs.map((item) => item.key), ...cawNotices.keys];
    if (!boardStore.fleetRead) {
      return;
    }
    untrack(() => {
      const before = seen;
      seen = new Set(keys);
      if (before && keys.some((key) => !before.has(key)) && motionOk.current) {
        beat();
      }
    });
  });

  /**
   * The beat goes first: it plays now from rest, and from a smile as soon as
   * his eyes are open again, whatever the pointer does meanwhile.
   */
  function beat() {
    if (phase === "rest") {
      play("head-beat", "beat");
    } else if (phase !== "beat") {
      beatNext = true;
      smileOut();
    }
  }

  function smileIn() {
    // During the beat he smiles once it lands; while the smile goes out, once
    // he is back at rest; never ahead of a beat.
    if (phase !== "rest" || beatNext) {
      return;
    }
    if (!motionOk.current) {
      face = "head-smile";
      phase = "smiled";
      return;
    }
    play("head-smile", "in");
  }

  function smileOut() {
    // A smile still coming in goes out once it has landed.
    if (phase !== "smiled") {
      return;
    }
    if (!motionOk.current) {
      face = "compacted";
      phase = "rest";
      return;
    }
    play("head-unsmile", "out");
  }

  function pointerOn(event: PointerEvent) {
    if (event.pointerType !== "mouse") {
      return;
    }
    hovered = true;
    smileIn();
  }

  function pointerOff(event: PointerEvent) {
    if (event.pointerType !== "mouse") {
      return;
    }
    hovered = false;
    if (!pressing) {
      smileOut();
    }
  }

  /** A press: one squash, and the smile; the panel is the popover's. */
  function press(event: PointerEvent) {
    if (!event.isPrimary || event.button > 0) {
      return;
    }
    pressing = true;
    pressed = true;
    smileIn();
    const lift = () => {
      pressing = false;
      pressed = false;
      window.removeEventListener("pointerup", lift);
      window.removeEventListener("pointercancel", lift);
      // A finger has no hover to hold the smile: it goes once it has landed.
      if (!hovered) {
        smileOut();
      }
    };
    window.addEventListener("pointerup", lift);
    window.addEventListener("pointercancel", lift);
  }

  /**
   * His face as the server draws it, fetched from the page's head: asked
   * for by his box's style alone, it came the frame the page first painted,
   * and a launch on a phone drew the bar without him for 0.35s (Simulator,
   * iOS 27.2). Both schemes: the page picks its scheme only as it starts.
   */
  const servedSets = untrack(() => servedFaceSets(face, head));

  /* ── His panel ─────────────────────────────────────────────────────── */
  /** The open asked for by the press now drawing its own frame, if any. */
  let opening = 0;
  /**
   * His panel, opened or shut. A close is at once. An open waits for the press's frame (his squash, his smile's
   * first frame) to be drawn and then comes in a task of its own: opening
   * the card (its focus scope, `inert` lifted, the contents it changes to)
   * was work enough to hold that frame back, and it is the frame the
   * operator is waiting on.
   */
  function choose() {
    cancelAnimationFrame(opening);
    opening = 0;
    if (open) {
      toggle();
      return;
    }
    opening = requestAnimationFrame(() => {
      setTimeout(() => {
        if (opening !== 0) {
          opening = 0;
          toggle();
        }
      });
    });
  }
</script>

<svelte:head>
  {#if servedSets}
    <link as="image" imagesrcset={servedSets.light} rel="preload" />
    <link as="image" imagesrcset={servedSets.dark} rel="preload" />
  {/if}
</svelte:head>

<!-- A bar item in Caw's head's form (BarItem `head`: a square whatever the
     beat's reach past it), what waits on the person its count. -->
<BarItem
  aria-controls={controls}
  aria-haspopup="dialog"
  {count}
  countLook="attn"
  data-glass-opens="caw"
  data-needs-caw
  expanded={open}
  form="head"
  {label}
  {size}
  onclick={choose}
  props={{
    onpointerdown: press,
    onpointerenter: pointerOn,
    onpointerleave: pointerOff,
  }}
  tip={tipText}
  tipOff={open}
>
  <!-- His head: his face and the clip playing over it in one cell,
           squashed once under a press (DESIGN.md, The Press Rule) with
           motion allowed, on his own layer from the start: made by his first
           press's squash, it was work in the frame that press was waiting
           on. -->
  <span
    class="pointer-events-none grid place-items-center motion-safe:will-change-transform motion-safe:transition-[transform] motion-safe:duration-(--duration-base) motion-safe:ease-out motion-safe:data-pressed:transform-(--mug-squash)"
    data-pressed={pressed || undefined}
    style:--mug-squash="scale(var(--press-scale))"
  >
    <!-- His head's optical centre at the centre, not his box
             (CAW_HEAD_CENTRE): moved in layout, not by a transform, so his
             picture stays on whole pixels. A clip's first frame is drawn
             over him: it stands in for his face, which is drawn and ready
             under it for the frame the clip lands. -->
    <span
      data-needs-caw-covered={covering || undefined}
      class="group/face relative col-start-1 row-start-1 start-(--face-x) top-(--face-y) grid size-needs-caw-side caw-head-side data-needs-caw-covered:invisible"
      data-caw-phase={phase}
      {@attach faceSide}
      style:--bleed="{CAW_STILL_BLEED}px"
      style:--dx={0.5 - CAW_HEAD_CENTRE.x}
      style:--dy={0.5 - CAW_HEAD_CENTRE.y}
      style:--face-x="calc(var(--dx) * var(--side))"
      style:--face-y="calc(var(--dy) * var(--side))"
    >
      <!-- His box, its offsets and his canvas at the side the bar
           gives (`--side`, design.css `caw-head-side`), from the first
           paint, whatever the side: sized from `head` until the box was
           read, the desk's 16px face stood at the phone's 24px for a frame
           and moved (a layout shift on every load). `head` is only the size
           his still is drawn at. -->
      <CawFace inherit size={head} status={face} />
      <!-- The clip, on his face's own canvas box: his box and its
               bleed. Shown only while a clip's frame is drawn on it: between
               clips it holds the last one's. -->
      <canvas
        aria-hidden="true"
        class="invisible absolute inset-clip-inset size-clip-side group-data-needs-caw-covered/face:visible"
        bind:this={clipCanvas}
      ></canvas>
    </span>
  </span>
</BarItem>
