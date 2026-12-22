<script lang="ts">
  import type { ClipKind } from "@cawco/core/stage-graph";
  import { graphWords as words } from "@cawco/core/words/graph";
  import interact from "interactjs";
  /**
   * A row's lane on the move's one scale (MoveFace: the ruler, every bar and
   * the playhead are placed by one rule, `t / scale` of the lane's width).
   * Each run of the row (motion `Run`, the clips that ran together) is a
   * bar of its own, and a gesture on one moves that run and nothing else: a
   * row of two runs drawn as one grabbed body moved both.
   *
   * The pointer is interact.js's (1.10, MIT; the run record of 4 November
   * names why: the one maintained library with a body drag, edge resizes
   * and touch on any element, our markup kept): each bar is its own
   * interactable, its body dragged (its delay) and its two ends resized
   * (its start or its length). A press does nothing; interact.js starts a
   * drag only once the pointer travels. The drag's distance from where it
   * was taken goes through one rule: a body's, motion `moveRun` (10 ms
   * steps, and another bar's edge it comes within `8px` of). An end stands
   * exactly where the hand has it (`stretchRun`) and settles as it is let
   * go, on the house spring at the hand's speed: on the duration token or
   * the other bar's edge within `8px` of it, else, or with ⌥ held, on its
   * 10 ms step. Letting go retimes that run's clips (motion `retimeRun`)
   * and the move plays once on the stage. A press on a bar still settling
   * stops it there, and takes it from there.
   *
   * Keyboard (WAI-ARIA APG, Slider): each bar's body and each end is a
   * slider of its own; the arrows move it 10 ms, with Shift 100 ms, Home and
   * End to its least and most, through the same `moveRun`. A key's nudge
   * plays nothing (T9: stillness after a keyboard nudge).
   *
   * A press on a bar, or a drag of it, selects its row (the row's settings
   * open under it) as it is let go: opened at the press, they moved the bar
   * out from under the hand.
   * Under a finger a bar's ends grip outside it, so its whole width is its
   * body's: two 44px end areas covered a 29px bar, and no finger could
   * move it. Its ends are
   * our own slider elements, not bits-ui's Slider: a Slider's track takes a
   * press and moves its nearest thumb, the jump a press on a bar once made.
   *
   * Each bar is drawn in its kind's wash and edge (the `c-clip-*` tokens),
   * thin marks inside its ends at rest. While a run is tuned, its timing as
   * the engine ran it stands as a dashed outline under it; the moment the
   * move set it off, when after the lane's start, as a dashed hairline.
   *
   * A clip of several legs (an A → B → C clip an author wrote, its frames
   * between its first and its last) draws a mark where each leg ends, a
   * slider of its own: dragged or stepped 10 ms, it moves where that leg
   * meets the next, settling on another bar's edge it comes near unless ⌥
   * is held, never past its neighbours. A clip that repeats (his pick, or
   * as written) draws its repeats as dashed outlines to the lane's end, the
   * repeat glyph after them. While the lanes are zoomed (`view`), every
   * place and length is read on the part shown.
   */
  import { IconRepeat } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dur, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { centreOf, scrub, shareAcross } from "#lib/platform/motion/scrub.js";
  import { Settle } from "#lib/platform/motion/settle.js";
  import { Release } from "#lib/platform/motion/spring.js";
  import { browser } from "$app/env";
  import { figureOf } from "./figures";
  import {
    type Clip,
    moveRun,
    RUN_BIG_STEP,
    type Run,
    type RunPart,
    runStep,
    stretchRun,
    type Track,
  } from "./motion";

  let {
    track,
    name,
    scale,
    onretime,
    lang,
    selected = false,
    onselect,
    edges,
    view = null,
    onlegs,
  }: {
    track: Track;
    /** Its row is the one whose settings are open. */
    selected?: boolean;
    /** A press or a drag on one of its bars, let go. */
    onselect: () => void;
    /** Every other bar's edges on the lane, ms: where a dragged edge settles. */
    edges: (run: Run) => number[];
    /** The row as a person says it, for each part's name. */
    name: string;
    /** The lane's end, ms: the ruler's. */
    scale: number;
    /** A run's new stretch, ms into the move. */
    onretime: (run: Run, from: number, to: number, replay: boolean) => void;
    /** The part of the move the lanes show, ms, while zoomed; null: the whole lane. */
    view?: { from: number; to: number } | null;
    /** A clip's legs meeting anew, offsets between its first frame and its last. */
    onlegs: (clip: Clip, legs: number[], replay: boolean) => void;
    /** The page's language, for the figures. */
    lang: string | undefined;
  } = $props();

  /** The part of the move the lane shows: the whole lane unzoomed. */
  const shown = $derived(view ?? { from: 0, to: scale });
  const across = $derived(Math.max(1, shown.to - shown.from));
  /** Where `t` ms stands across the lane. */
  const pct = (t: number) => `${((t - shown.from) / across) * 100}%`;
  /** How wide `ms` stands across the lane. */
  const len = (long: number) => `${(long / across) * 100}%`;
  /** The lane's width, px: what a drag's pixels are in ms. */
  let wide = $state(0);
  /** The stretch a gesture holds, by its run. */
  let held = $state<{ id: string; from: number; to: number } | null>(null);
  /** The part a pointer holds, by its run: its cursor. */
  let holding = $state<{ id: string; part: RunPart } | null>(null);
  /** An end let go, on its way to where it settles: `x` px from there, along the lane. */
  let settling = $state<{
    id: string;
    part: "start" | "end";
    x: number;
  } | null>(null);
  const settle = new Settle((x) => {
    if (settling) {
      settling = x === 0 ? null : { ...settling, x };
    }
  });
  $effect(() => () => settle.drop());
  const toMs = (px: number) => (wide > 0 ? (px / wide) * across : 0);
  /** Where a run is drawn: under the hand, or where it stands, an end still settling short of it. */
  const spanOf = (run: Run) => {
    const { from, to } = held?.id === run.id ? held : run;
    if (settling?.id !== run.id) {
      return { from, to };
    }
    const off = toMs(settling.x);
    return settling.part === "end"
      ? { from, to: Math.max(from, to + off) }
      : { from: Math.min(to, from + off), to };
  };
  const many = $derived(track.runs.length > 1);

  /** A run's name for a reader: the row's, and which run when it has several. */
  const runName = (at: number) =>
    many ? words.runOf(name, at + 1, track.runs.length) : name;

  const commit = (
    run: Run,
    next: { from: number; to: number },
    replay: boolean
  ) => {
    if (next.from !== run.from || next.to !== run.to) {
      onretime(run, next.from, next.to, replay);
    }
  };
  /** How near a dragged edge must come to another bar's to settle on it: `8px` of the lane, in ms. */
  const NEAR_PX = browser ? numberOf("--spacing-items") : 0;

  /**
   * The bar of `run` made an interact.js target: its body draggable, its
   * two ends resizable, each gesture's distance in ms through `moveRun`.
   */
  const grabbable = (run: Run) => (node: HTMLElement) => {
    let taken = { from: run.from, to: run.to };
    const sign = () => (getComputedStyle(node).direction === "rtl" ? -1 : 1);
    /** The gesture's distance from where it was taken, px along the lane. */
    let travelled = 0;
    /** The end's speed under the hand. */
    const hand = new Release();
    const near = () => ({ edges: edges(run), within: toMs(NEAR_PX) });
    const from = () => ({ ...run, ...taken });
    const follow = (part: RunPart, dx: number, free: boolean) => {
      travelled += dx * sign();
      const by = toMs(travelled);
      if (part === "body") {
        const next = moveRun(from(), part, by, scale, free ? null : near());
        held = { id: run.id, ...next };
        return;
      }
      const next = stretchRun(from(), part, by, scale);
      held = { id: run.id, ...next };
      const edge = part === "end" ? next.to : next.from;
      hand.push((edge / across) * wide, performance.now());
    };
    const start = (part: RunPart) => {
      taken = { from: run.from, to: run.to };
      if (settling?.id === run.id && settling.part === part) {
        taken = spanOf(run);
        settle.drop();
        settling = null;
      } else {
        settle.resume();
      }
      travelled = 0;
      hand.clear();
      holding = { id: run.id, part };
    };
    /** The bar let go: its row opens now, never under the hand. A drag the browser took (`dropped`) holds nothing any more. */
    const end = (event: { altKey: boolean }) => {
      const last = held;
      const part = holding?.part ?? "body";
      held = null;
      holding = null;
      if (!last) {
        return;
      }
      onselect();
      if (part === "body") {
        commit(run, last, true);
        return;
      }
      const next = moveRun(
        from(),
        part,
        toMs(travelled),
        scale,
        event.altKey ? null : near()
      );
      const off = part === "end" ? last.to - next.to : last.from - next.from;
      commit(run, next, true);
      const x = (off / across) * wide;
      settling = { id: run.id, part, x };
      settle.go(x, hand.velocity(performance.now()), dur("--duration-base"));
    };
    const dropped = () => {
      held = null;
      holding = null;
      settle.resume();
    };
    /** A press stops an end still settling; let go unmoved, it goes on. */
    const pressed = () => {
      if (settling?.id === run.id) {
        settle.hold();
      }
    };
    const lifted = () => settle.resume();
    // Heard here before interact.js hears it at the document and ends the drag as it ends a lift.
    // Its own finger taken by a pinch on the lanes (motion/pinch) is a drag dropped too.
    node.addEventListener("pointercancel", dropped);
    node.addEventListener("lostpointercapture", dropped);
    node.addEventListener("pointerdown", pressed);
    node.addEventListener("pointerup", lifted);
    const target = interact(node)
      .draggable({
        listeners: {
          start: () => start("body"),
          move: (event) => follow("body", event.dx, event.altKey),
          end,
        },
      })
      .resizable({
        edges: {
          left: "[data-run-end='start']",
          right: "[data-run-end='end']",
        },
        listeners: {
          start: (event) => start(event.edges?.left ? "start" : "end"),
          move: (event) =>
            follow(
              event.edges?.left ? "start" : "end",
              event.edges?.left ? event.deltaRect.left : event.deltaRect.right,
              event.altKey
            ),
          end,
        },
      })
      .styleCursor(false);
    return () => {
      node.removeEventListener("pointercancel", dropped);
      node.removeEventListener("lostpointercapture", dropped);
      node.removeEventListener("pointerdown", pressed);
      node.removeEventListener("pointerup", lifted);
      target.unset();
    };
  };

  /** The arrows, Shift, Home and End on a part of a run, through the drag's own rule. */
  const keyOf = (run: Run, part: RunPart) => (event: KeyboardEvent) => {
    const step = event.shiftKey ? RUN_BIG_STEP : runStep();
    const by = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      Home: -scale,
      End: scale,
    }[event.key];
    if (by === undefined) {
      return;
    }
    event.preventDefault();
    commit(run, moveRun(run, part, by, scale), false);
  };

  /** The most repeats a bar draws before the glyph, which says it goes on: a clip of a few ms in a lane of seconds would draw thousands of elements a pixel wide. */
  const GHOSTS_MOST = 24;
  /** A run whose one clip runs on past its first time: its repeats are drawn. */
  const repeats = (run: Run) =>
    run.clips.some(
      (clip) =>
        clip.repeat !== "once" || clip.iterations === 0 || clip.iterations > 1
    );
  /** A run of one clip of several legs: where each ends is a mark to drag. */
  const legged = (run: Run) =>
    run.clips.length === 1 && (run.clips[0]?.legs.length ?? 0) > 0;
  /** A stretch of the move, ms. */
  interface Span {
    from: number;
    to: number;
  }
  /** A leg's end as drawn (`w-2`), and how far outside the bar its end grips' middles stand under a finger (`coarse:w-6`), px. */
  const LEG_WIDE = browser ? 2 * numberOf("--spacing") : 0;
  const GRIP_OUT = browser ? 3 * numberOf("--spacing") : 0;
  /** The legs a drag holds, by its clip. */
  let legsHeld = $state<{ id: string; legs: number[] } | null>(null);
  /** The legs with leg `leg`'s end at `offset`: held between the legs either side, a step of the clip apart. */
  const legsWith = (
    clip: Clip,
    leg: number,
    offset: number,
    span: Span
  ): number[] => {
    const legs = [...(legsHeld?.id === clip.id ? legsHeld.legs : clip.legs)];
    const gap = runStep() / Math.max(runStep(), span.to - span.from);
    const low = (legs[leg - 1] ?? 0) + gap;
    const high = (legs[leg + 1] ?? 1) - gap;
    legs[leg] = Math.min(high, Math.max(low, offset));
    return legs;
  };
  /**
   * A leg's end dragged: its place across the bar on 10 ms steps, settling
   * on another bar's edge it comes near unless ⌥ is held. It selects its row
   * as it is let go, as the bar does.
   */
  const legGrab = (clip: () => Clip, leg: number, span: () => Span) =>
    scrub({
      take: (event, handle) => {
        const bar = handle.parentElement;
        if (!bar) {
          return null;
        }
        // The bar's own drag leaves it alone (interact.js hears a press at the document).
        event.stopPropagation();
        const taken = clip();
        const at = span();
        const long = at.to - at.from;
        const others = edges({
          id: "",
          clips: [],
          floor: 0,
          from: 0,
          to: 0,
          ran: { from: 0, to: 0 },
        });
        return {
          from: centreOf(handle),
          move: ({ x }, next) => {
            const share = shareAcross(x, bar);
            let t =
              Math.round((at.from + share * long) / runStep()) * runStep();
            if (!next.altKey) {
              const near = others.find(
                (edge) =>
                  Math.abs(edge - t) <= (NEAR_PX / Math.max(1, wide)) * across
              );
              t = near ?? t;
            }
            legsHeld = {
              id: taken.id,
              legs: legsWith(taken, leg, (t - at.from) / Math.max(1, long), at),
            };
          },
          lift: () => {
            const next = legsHeld;
            legsHeld = null;
            onselect();
            if (next && next.legs.join() !== taken.legs.join()) {
              onlegs(taken, next.legs, true);
            }
          },
          cancel: () => {
            legsHeld = null;
          },
        };
      },
    });
  /**
   * How wide a leg's end may reach under a finger, past its own width: up
   * to the middle of the way to its neighbours (another leg, the bar's end
   * grips outside it), and never so far that the bar's legs together take
   * more than half of it, so its body can still be held.
   */
  const legRoom = (legs: number[], leg: number, span: Span): string => {
    const long = ((span.to - span.from) / across) * wide;
    const at = legs[leg] * long;
    const room = Math.min(
      long / (2 * legs.length),
      leg > 0 ? at - legs[leg - 1] * long : at + GRIP_OUT,
      leg < legs.length - 1 ? legs[leg + 1] * long - at : long - at + GRIP_OUT
    );
    return `${room - LEG_WIDE}px`;
  };
  /** A leg's end stepped: the arrows 10 ms, Shift 100 ms; a key's nudge plays nothing. */
  const legKey = (
    clip: Clip,
    leg: number,
    span: Span,
    event: KeyboardEvent
  ) => {
    const step = event.shiftKey ? RUN_BIG_STEP : runStep();
    const by = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
    }[event.key];
    if (by === undefined) {
      return;
    }
    event.preventDefault();
    const long = Math.max(1, span.to - span.from);
    onlegs(
      clip,
      legsWith(clip, leg, (clip.legs[leg] ?? 0) + by / long, span),
      false
    );
  };

  /** Each kind's bar: its wash and its edge, as whole classes. */
  const BAR: Record<ClipKind, string> = {
    size: "bg-label-cyan-tint border-label-cyan",
    move: "bg-label-blue-tint border-label-blue",
    fade: "bg-label-orange-tint border-label-orange",
    tint: "bg-label-purple-tint border-label-purple",
    effect: "bg-label-green-tint border-label-green",
    other: "bg-label-neutral-tint border-tx-2",
  };
  /** Each kind's ink: an end's mark. */
  const INK: Record<ClipKind, string> = {
    size: "bg-label-cyan",
    move: "bg-label-blue",
    fade: "bg-label-orange",
    tint: "bg-label-purple",
    effect: "bg-label-green",
    other: "bg-tx-2",
  };
  const ms = (t: number) => words.ms(figureOf(Math.round(t), lang));
  /**
   * An end's grip, px wide, and the most it takes a pointer's press: the
   * bar keeps its grips inside it while it is three of either wide. Under a
   * mouse each grip takes a press 24px across (`hitbox`, the house's
   * pointer floor), so a 32px bar measured against its grips' 7px stood
   * its two press areas over its whole body, and a drag from its middle
   * took its end.
   */
  const GRIPS = 3;
  let grip = $state(0);
  const POINTER_FLOOR = browser ? 6 * numberOf("--spacing") : 0;
</script>

<div
  class="relative h-icon-20 w-full select-none"
  data-slot="run-lane"
  {@attach frameSize(
    (node: HTMLElement) =>
      [
        node.clientWidth,
        node.querySelector<HTMLElement>("[data-run-end]")?.offsetWidth ?? grip,
      ] as const,
    ([width, end]) => {
      wide = width;
      grip = end;
    }
  )}
>
  {#each track.runs as run, at (run.id)}
    {const span = $derived(spanOf(run))}
    {const tuned = $derived(
      run.ran.from !== run.from ||
        run.ran.to !== run.to ||
        run.clips.some((clip) => clip.was)
    )}
    {const narrow = $derived(
      wide > 0 &&
        grip > 0 &&
        ((span.to - span.from) / across) * wide <
          GRIPS * Math.max(grip, POINTER_FLOOR)
    )}
    {#if tuned}
      <!-- Its timing as the engine ran it, under the tuned bar. -->
      <span
        aria-hidden="true"
        class="absolute inset-y-0 start-(--from) w-(--wide) rounded-xs border border-dashed border-tx-2"
        data-slot="was"
        style:--from={pct(run.ran.from)}
        style:--wide={len(run.ran.to - run.ran.from)}
      ></span>
    {/if}
    {#if run.floor > 0}
      <!-- The moment the move set it off, after the lane's start: no
           gesture takes the bar before it. -->
      <span
        aria-hidden="true"
        class="absolute inset-y-0 start-(--at) border-s border-dashed border-ui-2"
        data-slot="floor"
        style:--at={pct(run.floor)}
      ></span>
    {/if}
    <!-- The run's bar: its body a slider of its delay, its two ends
         sliders of their own, the whole one interact.js target. -->
    <div
      {@attach grabbable(run)}
      aria-label={runName(at)}
      aria-valuemax={Math.round(scale - (span.to - span.from))}
      aria-valuemin={Math.round(run.floor)}
      aria-valuenow={Math.round(span.from)}
      aria-valuetext={ms(span.from)}
      class={[
        "absolute inset-y-0 start-(--from) w-(--wide) touch-none rounded-xs border",
        BAR[track.kind],
        selected && "ring-2 ring-tx",
        holding?.id === run.id && holding.part === "body"
          ? "cursor-grabbing"
          : "cursor-grab",
      ]}
      data-run={run.id}
      data-slot="run-bar"
      onkeydown={keyOf(run, "body")}
      onclick={onselect}
      role="slider"
      style:--from={pct(span.from)}
      style:--wide={len(span.to - span.from)}
      tabindex="0"
      title={words.runSpan(
        runName(at),
        figureOf(Math.round(span.from), lang),
        figureOf(Math.round(span.to), lang)
      )}
    >
      {#each ["start", "end"] as const as end (end)}
        {const edge = $derived(end === "start" ? span.from : span.to)}
        <div
          aria-label={end === "start"
            ? words.clipStarts(runName(at))
            : words.clipEnds(runName(at))}
          aria-valuemax={Math.round(
            end === "start" ? span.to - runStep() : scale
          )}
          aria-valuemin={Math.round(
            end === "start" ? run.floor : span.from + runStep()
          )}
          aria-valuenow={Math.round(edge)}
          aria-valuetext={ms(edge)}
          class={[
            "hitbox pointer-fine:hitbox:pointer-area absolute inset-y-0 grid w-2 cursor-ew-resize touch-none place-items-center rounded-xs",
            end === "start" ? "start-0" : "end-0",
            // A bar too narrow for its grips stands them outside its ends.
            // Under a finger every end grips outside its bar, its area
            // reaching away from the bar, never over it, so the whole bar
            // is its body's (the review of round three: a 29px bar's two
            // 44px end areas covered it).
            narrow &&
              (end === "start"
                ? "-translate-x-full rtl:translate-x-full"
                : "translate-x-full rtl:-translate-x-full"),
            "coarse:-inset-y-3 coarse:w-6",
            end === "start"
              ? "coarse:-translate-x-full coarse:justify-items-end coarse:rtl:translate-x-full"
              : "coarse:translate-x-full coarse:justify-items-start coarse:rtl:-translate-x-full",
            "focus-inset",
          ]}
          data-run-end={end}
          data-slot={end}
          onkeydown={(event) => {
            event.stopPropagation();
            keyOf(run, end)(event);
          }}
          role="slider"
          tabindex="0"
        >
          <span
            aria-hidden="true"
            class={["h-3 w-px rounded-pill", INK[track.kind]]}
          ></span>
        </div>
      {/each}
      {#if legged(run)}
        {const clip = $derived(run.clips[0])}
        {const legs = $derived(
          legsHeld?.id === clip.id ? legsHeld.legs : clip.legs
        )}
        {#each legs as offset, leg (leg)}
          <!-- Where leg `leg + 1` ends and the next begins: a slider of its own. -->
          <span
            {@attach legGrab(
              () => clip,
              leg,
              () => span
            )}
            aria-label={words.legEnds(runName(at), leg + 1, legs.length + 1)}
            aria-valuemax={Math.round(span.to)}
            aria-valuemin={Math.round(span.from)}
            aria-valuenow={Math.round(
              span.from + offset * (span.to - span.from)
            )}
            aria-valuetext={ms(span.from + offset * (span.to - span.from))}
            class={[
              "hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area coarse:hit-gap-x-(--leg-room) absolute inset-y-0 start-(--at) grid w-2 -translate-x-1/2 cursor-ew-resize place-items-center rtl:translate-x-1/2",
            ]}
            data-slot="leg-end"
            onkeydown={(event) => {
              event.stopPropagation();
              legKey(clip, leg, span, event);
            }}
            role="slider"
            style:--at="{offset * 100}%"
            style:--leg-room={legRoom(legs, leg, span)}
            tabindex="0"
          >
            <span aria-hidden="true" class={["h-full w-px", INK[track.kind]]}
            ></span>
          </span>
        {/each}
      {/if}
    </div>
    {#if repeats(run)}
      <!-- Its repeats to the lane's end, then the repeat glyph. -->
      {const period = $derived(Math.max(runStep(), span.to - span.from))}
      {const times = $derived(
        Math.min(
          GHOSTS_MOST,
          Math.max(0, Math.floor((scale - span.to) / period))
        )
      )}
      {#each { length: times } as _, ghost (ghost)}
        <span
          aria-hidden="true"
          class="pointer-events-none absolute inset-y-0 start-(--from) w-(--wide) rounded-xs border border-dashed border-tx-2"
          data-slot="repeat-ghost"
          style:--from={pct(span.to + ghost * period)}
          style:--wide={len(period)}
        ></span>
      {/each}
      <!-- Held inside the lane at its end: past it, it widened the face's scroller. -->
      <span
        aria-hidden="true"
        class="pointer-events-none absolute inset-y-0 start-(--from) grid place-items-center ps-inside text-tx-2"
        style:--from="min({pct(span.to + times * period)}, calc(100% -
        var(--spacing-icon-16) - var(--spacing-inside)))"
      >
        <IconRepeat class="size-icon-16" />
      </span>
    {/if}
  {/each}
</div>
