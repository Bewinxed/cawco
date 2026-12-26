<script lang="ts" module>
  /** Where the move into the kept state stands. */
  export type MoveState =
    | { kind: "none"; state: string }
    | { kind: "reading"; from: string; to: string }
    | { kind: "failed"; from: string; to: string; why: string }
    | { kind: "ready"; from: string; to: string; clips: Clip[] };
</script>

<script lang="ts">
  import type { ClipKind } from "@cawco/core/stage-graph";
  import { graphWords as words } from "@cawco/core/words/graph";
  import { Slider } from "bits-ui";
  /**
   * The animation into the kept state (spec, The move), drawn from what the
   * person comes to do with it (the task model's T3, T9, T18; the run
   * record of 4 November names each step and the one control that serves
   * it), as the motion tools lay a timeline out (Motion Studio, Jitter).
   *
   * - **The title** is the move ("Filled in → Hub didn't answer"), a menu
   *   of every move the states file names under it, as the bar's own
   *   component title is: a press on one plays it from its from state.
   * - **The transport**, one group at the ruler's leading corner: Play,
   *   Repeat (a toggle: the move goes round again each time it ends), and
   *   the time held over the move's length.
   * - **The ruler** is the playhead's slider (bits-ui Slider): a press or a
   *   drag on it scrubs, during a play too, and the move stays held where
   *   it is let go (T3); let go within half a mark of either end, it lands
   *   on that end's state. Its handle is a flag on the ruler.
   * - **One row per thing that moves**, every row one line, a hairline
   *   between rows, read down three fixed columns: what moves and how
   *   ("Form failure unfolds", cut with the whole in its tooltip); its own
   *   length (the animations' durations as written, never a measured
   *   span); its lane. A thing that moves more than once has a disclosure
   *   triangle at its leading edge (an outline's, as Motion Studio's tracks
   *   open into their properties), opening one row per animation named by
   *   the property it animates ("opacity", "--press-by").
   * - **A press on a row, or on its bar**, selects it: the house Selected
   *   wash (coral is the selected row's alone), its bar ringed, its three
   *   settings opened under it (ClipSettings, his pick: a clip is adjusted
   *   in place). A bar's body drags its delay and its ends its length
   *   (ClipBar).
   * - **A change** is marked as the Controls face marks one (the owner's
   *   pick, graph-dials-questions `changed-mark`, and his pin on the words
   *   that said a state): a changed row keeps its own ink, and the undo
   *   glyph in the edit's ink stands at its name's end (every value of that
   *   row back), as one does after a changed setting. Reset all stands in
   *   the head once anything changed, Undo reset in its place after it.
   *
   * One scale for all of it: the lane runs from the move's start (the
   * moment it first set anything off) to the ruler's next mark a quarter
   * past its end, so a bar can always be dragged past the end it has: a
   * lane that ended on the move's last mark held every edit under it. The
   * ruler, every bar, the gridlines and the playhead are placed by one
   * rule, `t / scale` of the lane's width. The ruler's marks stand every
   * 100 ms, or every step of 1, 2 and 5 past it that keeps them
   * `8px` apart; its figures thin to the lane's width.
   *
   * Where the face is narrower than `--container-timeline` (the phone's
   * drawer, a room at its least), each row's name stands over a lane the
   * face's full width (T18): a lane of 100px left 9 ms a pixel.
   *
   * Resting on a row, or focusing in it, rings the thing it names on the
   * stage (DesignGraph `lit`); nothing else on the stage changes.
   *
   * What a timeline tool gives besides (parity.md, and the surface brief's
   * list of where each stands), on the same rows and ruler:
   * - **Replay** after Play, always from the move's start.
   * - **Zoom and pan**: a pinch on the lanes, two fingers' or a trackpad's,
   *   zooms as far as the fingers spread, round their middle, and two
   *   fingers going sideways, or the one left, pan; a Ctrl-wheel zooms round the pointer, a
   *   sideways wheel or Shift-wheel pans. While zoomed, a strip under the
   *   ruler draws the part shown, dragged to move along the move, and Fit
   *   in the transport puts the whole move back.
   * - **Scrub anywhere**: a press on an empty part of a lane scrubs as the
   *   ruler does; Shift and a press on a bar scrub over it.
   * - **Repeat from a time**: while Repeat is on, a mark on the ruler the
   *   move goes round again from, at 0 until dragged.
   * - **The agent's groups**: rows whose things stand in one of the
   *   agent's groups (`data-cawco-group`) under the house section head,
   *   its chevron folding them.
   * - **Legs and a clip's own repeat** on the bars (ClipBar), **values**
   *   and **repeats** in the settings (ClipSettings).
   * - Escape closes the open row first; the room's own Escape is next.
   */
  import { untrack } from "svelte";
  import { on } from "svelte/events";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { Unfold } from "#lib/components/ui/collapsible/index.js";
  import {
    edgeVariants,
    elevatedVariants,
  } from "#lib/components/ui/elevated/index.js";
  import * as Popover from "#lib/components/ui/popover/index.js";
  import { Toggle } from "#lib/components/ui/toggle/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import {
    IconChevronDown,
    IconChevronRight,
    IconPause,
    IconPlay,
    IconRepeat,
    IconReplay,
    IconReset,
    IconZoomOut,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk, numberOf } from "#lib/platform/motion/curves.svelte.js";
  import { pinch, wheelPinch } from "#lib/platform/motion/pinch.js";
  import {
    centreOf,
    type Held,
    scrub,
    shareAcross,
  } from "#lib/platform/motion/scrub.js";
  import { Settle } from "#lib/platform/motion/settle.js";
  import { coastTo } from "#lib/platform/motion/spring.js";
  import { browser } from "$app/env";
  import ChoiceList, { toChosen } from "./ChoiceList.svelte";
  import ClipBar from "./ClipBar.svelte";
  import ClipSettings from "./ClipSettings.svelte";
  import { figureOf, inkWidth } from "./figures";
  import {
    type Clip,
    editsOf,
    lengthOf,
    type Part,
    partsOf,
    type Run,
    releg,
    retimeRun,
    runStep,
    type Track,
    tracksOf,
    untune,
  } from "./motion";

  const primary = claimPrimary();

  let {
    move,
    playhead,
    playing,
    repeat,
    onplay,
    onpause,
    onreplay,
    onrepeat,
    loopFrom = 0,
    onloopfrom,
    onseek,
    onseekend,
    onretime,
    onreset,
    onlight,
    choices,
    chosen,
    onchoose,
    onfocusthing,
    peek = false,
    titled = true,
    onretry,
    lang,
    still = false,
    undoable = false,
    onundo,
    selected = $bindable(null),
  }: {
    move: MoveState;
    /** The playhead, ms into the move. */
    playhead: number;
    playing: boolean;
    /** Play goes round again each time the move ends. */
    repeat: boolean;
    onplay: () => void;
    onpause: () => void;
    /** Play from the move's start, wherever the playhead stands. */
    onreplay: () => void;
    onrepeat: (on: boolean) => void;
    /** Where a repeat goes round again from, ms. */
    loopFrom?: number;
    /** The repeat's mark dragged to `at` ms. */
    onloopfrom: (at: number) => void;
    /** A scrub: the move held at `t` ms. */
    onseek: (t: number) => void;
    /** The scrub let go at `t` ms (0 or the move's end when let go near either). */
    onseekend: (t: number) => void;
    /** Clips he tuned, to put in the move; a key's nudge plays nothing. */
    onretime: (clips: Clip[], replay?: boolean) => void;
    /** Clips put back as the engine ran them, by id. */
    onreset: (ids: string[]) => void;
    /** The thing a row names, rested on, by the page's id for it (null: none). */
    onlight: (thing: string | null) => void;
    /** Every move the states file names, by its states' ids. */
    choices: { from: string; key: string; name: string; to: string }[];
    /** The move on the face, `from->to`; null with none. */
    chosen: string | null;
    /** A move picked from the title's menu: played from its from state. */
    onchoose: (from: string, to: string) => void;
    /** A row took the focus (a key, or a press on it): the thing it names, to bring into view on the stage. */
    onfocusthing: (thing: string | null) => void;
    /** The phone drawer at its head stop: Play, its time and the move's name, one line. */
    peek?: boolean;
    /** The move's name heads the face; false where what stands round it names the state already (the panel's stepper). */
    titled?: boolean;
    /** A move whose play threw, played again from its from state. */
    onretry: () => void;
    /** The page's language, for the figures. */
    lang: string | undefined;
    /** Reduced motion is on: Play lands the move at its end. */
    still?: boolean;
    /** Reset all can be taken back: nothing has changed since. */
    undoable?: boolean;
    onundo: () => void;
    /** The line whose settings stand open under it, by its key (a row's first clip's id; an animation's `row/clip`). */
    selected?: string | null;
  } = $props();

  const clips = $derived(move.kind === "ready" ? move.clips : []);
  /** The rows he changed, as he sees them: one curve picked on a row of four animations is one change. */
  const changedCount = $derived(
    tracksOf(clips).filter((track) => editsOf(track).size > 0).length
  );
  const tracks = $derived(tracksOf(clips));
  const length = $derived(Math.max(1, lengthOf(clips)));

  /** The ruler's finest mark, ms. */
  const FINEST = 100;
  /** The marks a ruler draws before its lane is measured, at most. */
  const MARKS_UNMEASURED = 50;
  /** How far past the move's end the lane reaches: a quarter more, so a bar is never held under the end it has. */
  const HEADROOM = 1.25;
  /** The lane's width, px: the ruler's marks and figures thin to it. */
  let lane = $state(0);
  /** The ruler's lane, in its figures' type. */
  let ruler = $state<HTMLElement | null>(null);
  /** How far the lane must reach: the move's end and its end as the engine ran it, a quarter past. */
  const reach = $derived(
    Math.max(length, lengthOf(clips.map(untune))) * HEADROOM
  );
  /**
   * The lane's end as it last stood for this move: the lane only grows
   * while one move is on the face, so a drag, a key or a reset never
   * rescales it under him (a bar dragged 60px
   * moved 270 ms as the ruler rescaled mid-drag).
   */
  let kept = $derived<{ move: string | null; scale: number }>({
    move: chosen,
    scale: 0,
  });
  const keptScale = $derived(kept.scale);
  const span = $derived(Math.max(reach, keptScale));
  /** How far the lanes are zoomed in (1: the whole move), and where the part shown begins, ms. */
  let zoom = $state(1);
  let viewStart = $state(0);
  /** The step of a ruler `across` ms wide: 100 ms, else the least of 200, 500, 1000, 2000, 5000… whose marks stand `8px` apart on the lane. A mark every 100 ms drew 18,000 of them for a move of 30 minutes. */
  const stepFor = (across: number) => {
    const apart = browser ? numberOf("--spacing-items") : 1;
    const most = Math.max(
      1,
      lane > 0 ? Math.floor(lane / apart) : MARKS_UNMEASURED
    );
    const ladder = [1, 2, 5].map((one) => one * FINEST);
    let at = 0;
    let found = FINEST;
    while (Number.isFinite(across) && Math.ceil(across / found) > most) {
      at += 1;
      found = ladder[at % 3] * 10 ** Math.floor(at / 3);
    }
    return found;
  };
  const wholeStep = $derived(stepFor(span));
  /** The lane's end: the ruler's next mark past its reach. */
  const laneEnd = $derived(
    Math.max(wholeStep, Math.ceil(span / wholeStep) * wholeStep)
  );
  $effect(() => {
    if (kept.scale < laneEnd) {
      kept = { move: chosen, scale: laneEnd };
    }
  });
  /**
   * The lane's end as drawn, ms: `laneEnd`, and on the house spring to a new
   * one once a change reaches past the old, so the bar just let go glides to
   * its place on the longer lane with everything else on it. What glides is
   * where the new end stands, px past the lane's own, so every bar moves on
   * the spring's own curve.
   */
  let scale = $state(untrack(() => laneEnd));
  let glideTo = untrack(() => laneEnd);
  const rescale = new Settle((x) => {
    scale = x === 0 ? glideTo : (glideTo * lane) / (lane + x);
  });
  /** What the lane was last drawn for: another move's end, or one another width moved, stands at once. */
  let scaledFor = { chosen: untrack(() => chosen), lane: 0, ready: false };
  $effect.pre(() => {
    const now = { chosen, lane, ready: clips.length > 0 };
    const end = laneEnd;
    untrack(() => {
      const before = scaledFor;
      const same = before.ready && now.ready && before.chosen === now.chosen;
      scaledFor = now;
      if (end === glideTo && same) {
        return;
      }
      const speed = (rescale.speed() * end) / glideTo;
      glideTo = end;
      if (same && lane > 0 && before.lane === lane) {
        rescale.go((end / scale - 1) * lane, speed);
      } else {
        rescale.drop();
        scale = end;
      }
    });
  });
  $effect(() => () => {
    rescale.drop();
    coast.drop();
  });
  /** The most the lanes zoom in: a tenth of a second across, or eight times, whichever is more. */
  const zoomMost = $derived(Math.max(8, laneEnd / (10 * runStep())));
  /** The part of the move the lanes show, ms: the whole of it unzoomed. */
  const viewSpan = $derived(scale / Math.min(zoom, zoomMost));
  const viewFrom = $derived(
    Math.min(Math.max(0, viewStart), Math.max(0, scale - viewSpan))
  );
  const viewTo = $derived(viewFrom + viewSpan);
  const zoomed = $derived(viewSpan < scale - 0.5);
  /** The ruler's step for the part shown. */
  const step = $derived(stepFor(viewSpan));
  const marks = $derived(
    Array.from(
      {
        length: Math.floor(viewTo / step) - Math.ceil(viewFrom / step) + 1,
      },
      (_, at) => (Math.ceil(viewFrom / step) + at) * step
    )
  );
  /** The lane's inset, px (`px-items`): a figure centred on an end mark may reach into it, no further. */
  const INSET = browser ? numberOf("--spacing-items") : 0;
  /** `12px`: the least room between two figures. */
  const FIGURE_GAP = browser ? numberOf("--spacing-items") : 0;
  const FOUR_FIGURES = browser ? 8 * numberOf("--spacing") : 0;
  const figure = (n: number) => figureOf(n, lang);
  const widest = $derived(
    ruler ? inkWidth(figure(scale), ruler) : FOUR_FIGURES
  );
  /** A figure on every mark, every second, every fourth… so each centred figure stands `12px` clear of the next. */
  const figureEvery = $derived.by(() => {
    const apart = lane > 0 ? (lane * step) / viewSpan : 0;
    return apart <= 0
      ? 1
      : Math.max(
          1,
          2 ** Math.ceil(Math.log2(Math.max(1, (widest + FIGURE_GAP) / apart)))
        );
  });
  const figured = $derived(
    new Set(
      marks.filter(
        (mark, at) =>
          at % figureEvery === 0 &&
          (at < marks.length - 1 ||
            !ruler ||
            inkWidth(figure(mark), ruler) / 2 <= INSET)
      )
    )
  );
  /** Where `t` ms stands across the lanes, as a share of their width: the part shown, zoomed or whole. */
  const pct = (t: number) => `${((t - viewFrom) / viewSpan) * 100}%`;
  /** How far a ruler figure stands back from its mark: centred, or from the lane's end it stands at. */
  const shiftOf = (mark: number): string => {
    if (mark <= viewFrom) {
      return "0%";
    }
    return mark >= viewTo ? "100%" : "50%";
  };
  /** The moment at `x` on a lane, ms. */
  const momentAt = (x: number, row: Element) =>
    Math.min(length, Math.max(0, viewFrom + shareAcross(x, row) * viewSpan));
  /** The part shown let go by a finger, on at their speed to rest: `x` px from where it comes to. */
  let coastEnd = 0;
  const coast = new Settle((x) => {
    viewStart = ((coastEnd + x) / Math.max(1, lane)) * viewSpan;
  });
  /** The lanes zoomed by `by` round `at` ms, held between whole and the most. */
  const zoomBy = (by: number, at: number) => {
    coast.drop();
    if (scale !== laneEnd) {
      // Taken mid-glide: the part drawn stays, as a part of the lane's new length.
      rescale.drop();
      zoom *= laneEnd / scale;
      scale = laneEnd;
    }
    const next = Math.min(zoomMost, Math.max(1, zoom * by));
    const share = (at - viewFrom) / viewSpan;
    zoom = next;
    viewStart = at - share * (scale / next);
  };
  /** The part shown moved along the move by `ms`. */
  const panBy = (ms: number) => {
    coast.drop();
    viewStart = viewFrom + ms;
  };
  /** The whole move on the lanes again. */
  const fit = () => {
    coast.drop();
    zoom = 1;
    viewStart = 0;
  };
  /** The moment under `x` (client px) on the lanes, past their ends too. */
  const underAt = (x: number, row: Element) =>
    viewFrom + shareAcross(x, row) * viewSpan;
  /**
   * Two fingers on the lanes: what stood under each stays under it as they
   * spread or go sideways. The finger left as one lifts pans on, and the
   * part shown runs on at its speed once it lifts.
   */
  const lanesPinch = pinch({
    move: (by, from, to) => {
      if (!rulerLane) {
        return;
      }
      const at = underAt(from, rulerLane);
      zoomBy(by, at);
      panBy(at - underAt(to, rulerLane));
    },
    lift: (speed) => {
      if (!(rulerLane && zoomed)) {
        return;
      }
      const px = lane / viewSpan;
      const rtl = getComputedStyle(rulerLane).direction === "rtl";
      const onward = rtl ? speed : -speed;
      const { ms, to } = coastTo(viewFrom * px, onward, [
        0,
        (scale - viewSpan) * px,
      ]);
      if (motionOk.current && Math.abs(to - viewFrom * px) >= 1) {
        coastEnd = to;
        coast.go(viewFrom * px - to, onward, ms);
      }
    },
  });
  /**
   * A press anywhere on the timeline stops what is still gliding where it is
   * drawn, so nothing moves under the hand; the lanes' rescale goes on once
   * the last finger lifts.
   */
  const stills = (node: HTMLElement) => {
    const down = new Set<number>();
    const lifted = (event: PointerEvent) => {
      if (down.delete(event.pointerId) && down.size === 0) {
        rescale.resume();
      }
    };
    const offs = [
      on(
        node,
        "pointerdown",
        (event) => {
          down.add(event.pointerId);
          coast.drop();
          rescale.hold();
        },
        { capture: true }
      ),
      on(window, "pointerup", lifted, { capture: true }),
      on(window, "pointercancel", lifted, { capture: true }),
    ];
    return () => {
      for (const off of offs) {
        off();
      }
    };
  };
  /**
   * The wheel on the lanes: a trackpad's pinch zooms as far as its fingers
   * spread, a Ctrl- or ⌘-wheel by its notches, both round the pointer; a
   * sideways wheel or a Shift-wheel pans. A plain wheel scrolls the rows as
   * it did.
   */
  const wheel = (event: WheelEvent & { currentTarget: HTMLElement }) => {
    const box = event.currentTarget.querySelector("[data-slot=ruler-lane]");
    if (!box) {
      return;
    }
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      zoomBy(
        wheelPinch(event) ?? Math.exp(-event.deltaY / 200),
        underAt(event.clientX, box)
      );
      return;
    }
    const sideways = event.shiftKey ? event.deltaY : event.deltaX;
    if (
      zoomed &&
      Math.abs(sideways) > Math.abs(event.shiftKey ? 0 : event.deltaY)
    ) {
      event.preventDefault();
      panBy((sideways / Math.max(1, lane)) * viewSpan);
    }
  };
  /** The playhead as the ruler's handle holds it, on its 1 ms steps. */
  const handle = $derived(Math.round(Math.min(playhead, length)));
  /** A key's step of the playhead, ms; with Shift, a ruler's mark. */
  const KEY_STEP = 10;
  /**
   * The ruler's keys, held where they leave the playhead (WAI-ARIA APG,
   * Slider): the arrows 10 ms, with Shift a mark, Page Up and Page Down a
   * mark, Home and End the move's two ends. bits-ui's own steps were 1 ms,
   * each committed, and a commit within half a mark of 0 snapped back to
   * it, so the arrows never left 0.
   */
  const rulerKey = (event: KeyboardEvent) => {
    const big = event.shiftKey ? step : KEY_STEP;
    const by: Record<string, number> = {
      ArrowRight: big,
      ArrowUp: big,
      ArrowLeft: -big,
      ArrowDown: -big,
      PageUp: step,
      PageDown: -step,
      Home: -length,
      End: length,
    };
    const shift = by[event.key];
    if (shift !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      const t = Math.max(0, Math.min(length, handle + shift));
      onseek(t);
      onseekend(t);
    }
  };
  /** A scrub let go within half a mark of either end lands on that end's state (T3: letting go lands on the nearest whole state). */
  const letGo = (t: number) => {
    const near = step / 2;
    let landed = t;
    if (t <= near) {
      landed = 0;
    } else if (length - t <= near) {
      landed = length;
    }
    if (landed !== t) {
      onseek(landed);
    }
    onseekend(landed);
  };
  /** The playhead under the hand on `row`, the ruler or a lane: held where it is let go, and back where it stood when the browser takes the touch. */
  const playheadHeld = (row: Element): Held => {
    const was = handle;
    let at = was;
    return {
      move: ({ x }) => {
        at = momentAt(x, row);
        onseek(at);
      },
      lift: () => letGo(at),
      cancel: () => {
        onseek(was);
        onseekend(was);
      },
    };
  };

  /**
   * What an animation changes, in words: the property's own name where
   * the words have one ("Opacity", "Position"), else the property's name
   * said plainly ("--press-by" is "Press by"), never the CSS in code type.
   */
  const LEADING_DASHES = /^-+/u;
  const JOINERS = /[-_]+/gu;
  const propertyName = (property: string): string => {
    const said = words.properties[property];
    if (said) {
      return said;
    }
    const plain = property
      .replace(LEADING_DASHES, "")
      .replace(JOINERS, " ")
      .trim();
    return plain.charAt(0).toUpperCase() + plain.slice(1);
  };
  /** A row as a person says it: what moves and how. */
  const nameOf = (track: Track) => words.clipName(track.name, track.how);
  // Another move on the face: its rows are other rows, none selected.
  let selectedIn = chosen;
  $effect.pre(() => {
    if (chosen !== selectedIn) {
      selectedIn = chosen;
      selected = null;
      coast.drop();
      zoom = 1;
      viewStart = 0;
    }
  });
  /** The selected line's thing, rung on the stage while it is selected. */
  const keptLit = (): string | null => picked?.track.thing ?? null;
  /** Rest and focus on a row light its thing; leaving gives the ring back to the selected row's. */
  const lights = (track: Track) => ({
    onpointerenter: () => onlight(track.thing),
    onpointerleave: () => onlight(keptLit()),
    onfocusin: () => {
      onlight(track.thing);
      onfocusthing(track.thing);
    },
    onfocusout: () => onlight(keptLit()),
  });
  // A row selected rings its thing on the stage until another is.
  $effect(() => {
    onlight(picked?.track.thing ?? null);
  });

  interface Line {
    key: string;
    /** A row under its row: the animations of one property in one run. */
    part: Part | null;
    track: Track;
  }
  /** The row open on the face: the selected line's row, a row itself or one of its animations. */
  const openRow = $derived(selected ? selected.split("/")[0] : null);
  /** The agent's groups he folded, by name: their rows stand put away under their head. */
  let folded = $state<string[]>([]);
  /** The agent's group whose head stands before a row: the first row of each group, in the rows' order. */
  const headOf = $derived.by(() => {
    const seen = new Set<string>();
    const heads = new Map<string, string>();
    for (const track of tracks) {
      if (track.group && !seen.has(track.group)) {
        seen.add(track.group);
        heads.set(track.id, track.group);
      }
    }
    return heads;
  });
  /** A row's lines: itself, and while open its animations by run and property, in the order the engine ran them, so retiming one never moves it. */
  const linesOf = (track: Track): Line[] => {
    const own: Line = { key: track.id, track, part: null };
    const parts = partsOf(track);
    if (!(openRow === track.id && parts.length > 1)) {
      return [own];
    }
    return [
      own,
      ...parts.map((part) => ({ key: part.key, track: part.track, part })),
    ];
  };
  const isFolded = (track: Track) =>
    track.group !== null && folded.includes(track.group);
  /** The timeline's lines, in order, a folded group's put away. */
  const lines = $derived(
    tracks.flatMap((track) => (isFolded(track) ? [] : linesOf(track)))
  );
  /** What the timeline draws, in order: each group's head before its first row, then every line it shows. */
  const entries = $derived(
    tracks.flatMap((track) => {
      const group = headOf.get(track.id);
      const head = group
        ? [{ kind: "head" as const, key: `group:${group}`, group }]
        : [];
      return [
        ...head,
        ...(isFolded(track)
          ? []
          : linesOf(track).map((line) => ({
              kind: "line" as const,
              key: line.key,
              line,
            }))),
      ];
    })
  );
  const foldGroup = (group: string) => {
    folded = folded.includes(group)
      ? folded.filter((one) => one !== group)
      : [...folded, group];
  };

  /**
   * The ruler under a pointer. Its slider (bits-ui) keeps the keys and what
   * a reader is told; the pointer is ours, since the slider follows any
   * finger on the page and keeps the value of a touch the browser took.
   */
  const rulerScrub = scrub({
    take: (event, node) => {
      // The repeat's mark stands on the ruler, a handle of its own.
      if (
        event.target instanceof Element &&
        event.target.closest("[data-slot=repeat-from]")
      ) {
        return null;
      }
      node.querySelector<HTMLElement>("[data-slot=playhead-head]")?.focus();
      return playheadHeld(node);
    },
  });
  /**
   * A press on an empty part of a lane scrubs as the ruler does, and with
   * Shift a press on a bar does too: the playhead follows the pointer and
   * the move is held where it is let go, an end within half a mark landing
   * on that end's state. A finger's swipe up or down scrolls the rows.
   */
  const laneScrub = scrub({
    scrolls: true,
    take: (event, node) => {
      const onBar =
        event.target instanceof Element &&
        event.target.closest(
          "[data-slot=run-bar], [data-run-end], [data-slot=leg-end]"
        );
      if (onBar && !event.shiftKey) {
        return null;
      }
      // Ahead of the bar's own drag (interact.js hears a press at the document).
      event.stopPropagation();
      return playheadHeld(node);
    },
  });

  /** The repeat's mark at `t`, on the ruler's 10 ms steps, never past the move's end. */
  const setLoopFrom = (t: number) =>
    onloopfrom(
      Math.min(
        Math.max(0, length - runStep()),
        Math.max(0, Math.round(t / runStep()) * runStep())
      )
    );
  /** The repeat's mark under the hand, kept on the part of the move the lanes show. */
  const loopScrub = scrub({
    take: (_, node) => {
      const row = rulerLane;
      if (!row) {
        return null;
      }
      const was = loopFrom;
      const half = runStep() / 2;
      return {
        from: centreOf(node),
        move: ({ x }) =>
          setLoopFrom(
            Math.min(
              viewTo - half,
              Math.max(viewFrom > 0 ? viewFrom + half : 0, momentAt(x, row))
            )
          ),
        lift: () => undefined,
        cancel: () => onloopfrom(was),
      };
    },
  });
  /** The repeat mark's keys: the arrows 10 ms, Shift a mark, Home and End. */
  const loopKey = (event: KeyboardEvent) => {
    const big = event.shiftKey ? step : runStep();
    const by: Record<string, number> = {
      ArrowRight: big,
      ArrowUp: big,
      ArrowLeft: -big,
      ArrowDown: -big,
      Home: -length,
      End: length,
    };
    const shift = by[event.key];
    if (shift !== undefined) {
      event.preventDefault();
      setLoopFrom(loopFrom + shift);
    }
  };
  /**
   * The overview strip, its width the whole lane: the part shown drags from
   * wherever on it it is taken; a press beside it centres it there.
   */
  const overviewScrub = scrub({
    take: (event, strip) => {
      coast.drop();
      const was = viewStart;
      const at = shareAcross(event.clientX, strip) * scale;
      const part = strip.firstElementChild;
      return {
        from:
          part && at >= viewFrom && at <= viewTo ? centreOf(part) : undefined,
        move: ({ x }) => {
          viewStart = shareAcross(x, strip) * scale - viewSpan / 2;
        },
        lift: () => undefined,
        cancel: () => {
          viewStart = was;
        },
      };
    },
  });
  let rulerLane = $state<HTMLElement | null>(null);
  /** Escape closes the open row first (parity question 4); the room's own Escape comes after, once none is open. */
  const closeRow = (event: KeyboardEvent) => {
    if (
      event.key === "Escape" &&
      selected !== null &&
      !event.defaultPrevented
    ) {
      const field =
        event.target instanceof Element
          ? event.target.closest(
              "input, textarea, select, [contenteditable='true']"
            )
          : null;
      if (!field) {
        event.preventDefault();
        selected = null;
      }
    }
  };
  /**
   * One press on a row does one thing: it opens the row or closes it, its
   * chevron turning. An open row shows its settings under it and, where its
   * thing moves more than once, a row per animation under those; each of
   * those opens and closes its own settings the same way. Closing an
   * animation's row leaves its row open; closing a row closes all of it.
   * (A row's words and its chevron opened two different things, and
   * nothing said which: his words, "if I click the button it opens one
   * thing, but if I open the chevron it opens something completely
   * different".)
   */
  const isOpen = (line: Line) =>
    line.part ? selected === line.key : openRow === line.key;
  const press = (line: Line) => {
    if (line.part) {
      selected = selected === line.key ? (openRow ?? null) : line.key;
    } else {
      selected = openRow === line.key ? null : line.key;
    }
  };
  /** The kinds of change the bars show, in the key's order: their colours named. */
  const KINDS: ClipKind[] = ["size", "move", "fade", "tint", "effect", "other"];
  const kindsShown = $derived(
    KINDS.filter((kind) => lines.some((line) => line.track.kind === kind))
  );
  /** The selected line, while it still stands. */
  const picked = $derived(lines.find((line) => line.key === selected) ?? null);
  /** Every bar's edges but `run`'s own: where a dragged edge settles. */
  const edgesBesides = (run: Run) =>
    tracks.flatMap((track) =>
      track.runs
        .filter((one) => one.id !== run.id)
        .flatMap((one) => [one.from, one.to])
    );
  /** A line's name for a reader: a row's words, an animation's property and run. */
  const lineName = (line: Line) =>
    line.part
      ? words.clipName(line.track.name, propertyName(line.part.property))
      : nameOf(line.track);

  /** Each kind's swatch in the key: its bar's wash and edge. */
  const BAR: Record<ClipKind, string> = {
    size: "bg-label-cyan-tint border-label-cyan",
    move: "bg-label-blue-tint border-label-blue",
    fade: "bg-label-orange-tint border-label-orange",
    tint: "bg-label-purple-tint border-label-purple",
    effect: "bg-label-green-tint border-label-green",
    other: "bg-label-neutral-tint border-tx-2",
  };
  /** The drawer's head line while the move has no rows to play. */
  const peekLine = $derived.by(() => {
    if (move.kind === "none") {
      return words.noMove(move.state);
    }
    return move.kind === "reading"
      ? words.reading
      : words.move(move.from, move.to);
  });
  let titleOpen = $state(false);
  let movesList = $state<HTMLElement>();
  /** The time's widest reading, in characters of its monospaced figures: the length over the length. */
  const timeWidth = $derived(
    words.playhead(figure(Math.round(length)), figure(Math.round(length)))
      .length
  );
</script>

{#snippet title()}
  <!-- The move on the face, the list of every move under it (ChoiceList,
       as a clip's lengths and curves are listed): the bar's title pattern
       ("Routine form" with its chevron). -->
  <Popover.Root bind:open={titleOpen}>
    <Popover.Trigger>
      {#snippet child({ props })}
        <Button
          {...props}
          aria-label={move.kind === "none"
            ? words.chooseMove
            : `${words.moves}: ${words.move(move.from, move.to)}`}
          class="-ms-items max-w-full"
          data-slot="move-title"
          size="sm"
          variant="ghost"
          width="shrink"
        >
          <span class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
            >{move.kind === "none"
              ? words.chooseMove
              : words.move(move.from, move.to)}</span
          >
          <IconChevronDown
            aria-hidden="true"
            class="flex-none text-tx-2"
            data-box
          />
        </Button>
      {/snippet}
    </Popover.Trigger>
    <Popover.Content
      align="start"
      height="available"
      gap="none"
      onOpenAutoFocus={toChosen(() => movesList)}
      overflow="scroll"
      pad="rows"
      width="wide"
    >
      <ChoiceList
        bind:ref={movesList}
        label={words.moves}
        onpick={(next) => {
          titleOpen = false;
          const one = choices.find((each) => each.key === next);
          if (one) {
            onchoose(one.from, one.to);
          }
        }}
        options={choices.map((one) => ({ value: one.key, name: one.name }))}
        value={chosen}
      />
    </Popover.Content>
  </Popover.Root>
{/snippet}

{#snippet transport()}
  <!-- Play, Repeat and the time, one group at the ruler's leading corner
       (Motion Studio, Jitter). -->
  <div
    class="mark-line flex min-w-0 items-center gap-inside"
    data-slot="transport"
  >
    <Tip label={playing ? words.pause : words.play}>
      {#snippet children(tip)}
        <Button
          {...tip}
          aria-label={playing ? words.pause : words.play}
          data-box
          onclick={() => (playing ? onpause() : onplay())}
          size="icon-sm"
          variant="ghost"
        >
          {#if playing}
            <IconPause aria-hidden="true" />
          {:else}
            <IconPlay aria-hidden="true" />
          {/if}
        </Button>
      {/snippet}
    </Tip>
    <Tip label={words.replay}>
      {#snippet children(tip)}
        <Button
          {...tip}
          aria-label={words.replay}
          data-box
          data-slot="replay"
          onclick={onreplay}
          size="icon-sm"
          variant="ghost"
        >
          <IconReplay aria-hidden="true" />
        </Button>
      {/snippet}
    </Tip>
    <Tip label={words.repeat}>
      {#snippet children(tip)}
        <Toggle
          {...tip}
          aria-label={words.repeat}
          data-box
          onPressedChange={onrepeat}
          pressed={repeat}
          size="sm"
        >
          <IconRepeat aria-hidden="true" />
        </Toggle>
      {/snippet}
    </Tip>
    {#if zoomed}
      <Tip label={words.fit}>
        {#snippet children(tip)}
          <Button
            {...tip}
            aria-label={words.fit}
            data-box
            data-slot="fit"
            onclick={fit}
            size="icon-sm"
            variant="ghost"
          >
            <IconZoomOut aria-hidden="true" />
          </Button>
        {/snippet}
      </Tip>
    {/if}
    <!-- As wide as its widest reading, so nothing beside it moves while
         it counts (the move's name on a phone shifted at each figure). -->
    <span
      class="ms-inside min-w-(--time-w) type-code whitespace-nowrap text-tx-2 num"
      data-slot="time"
      style:--time-w="{timeWidth}ch"
      >{words.playhead(figure(handle), figure(Math.round(length)))}</span
    >
    {#if still}
      <!-- Why Play lands the move at its end: the reader asked for less motion. -->
      <span
        class="ms-inside min-w-0 overflow-clip text-ellipsis whitespace-nowrap type-meta text-tx-2"
        >{words.motionReduced}</span
      >
    {/if}
  </div>
{/snippet}

{#snippet back()}
  <!-- The time past the move's end, shaded, and a gridline down from each
       figured mark: drawn in each lane, so they run down the rows and stop
       where a row's settings stand. -->
  <span
    aria-hidden="true"
    class={wellVariants({
      flush: true,
      class: "pointer-events-none absolute inset-y-0 start-(--at) end-0",
    })}
    data-slot="past-end"
    style:--at={pct(length)}
  ></span>
  {#each marks as mark (mark)}
    {#if figured.has(mark) && mark > 0}
      <span
        aria-hidden="true"
        class="pointer-events-none absolute inset-y-0 start-(--at) w-px -translate-x-1/2 bg-ui rtl:translate-x-1/2"
        style:--at={pct(mark)}
      ></span>
    {/if}
  {/each}
{/snippet}

{#snippet playheadLine()}
  <span
    aria-hidden="true"
    class="pointer-events-none absolute inset-y-0 start-(--at) z-1 w-px -translate-x-1/2 bg-tx rtl:translate-x-1/2"
    data-slot="playhead"
    style:--at={pct(Math.min(playhead, length))}
  ></span>
{/snippet}

{#snippet rowWords(line: Line, tone: "open" | "rest")}
  <!-- A row's words: what moves in the row ink, how in muted; an
       animation's row says what it changes in words, its run and its
       parts; open, all in selected ink. -->
  {const name = $derived(
    {
      open: "text-accent",
      rest: "text-tx",
    }[tone]
  )}
  {const rest = $derived(tone === "open" ? "text-accent" : "text-tx-2")}
  <span class="min-w-0 truncate">
    {#if line.part}
      <span class={name}>{propertyName(line.part.property)}</span>
      {#if line.part.run !== null}
        <span class={rest}>{words.runAt(line.part.run)}</span>
      {/if}
      {#if line.part.count > 1}
        <span class={rest}>{words.partsCount(line.part.count)}</span>
      {/if}
    {:else}
      <span class={name}>{line.track.name}</span>
      <span class={rest}>{line.track.how}</span>
    {/if}
  </span>
{/snippet}

{#snippet overviewStrip()}
  <!-- While zoomed: the whole move, the part the lanes show drawn in it and
       the playhead's place; a press or a drag on it moves the part shown. -->
  <div
    {@attach overviewScrub}
    aria-label={words.overview}
    class="relative h-2 w-full cursor-ew-resize rounded-pill bg-ui"
    data-slot="overview"
    role="presentation"
  >
    <span
      aria-hidden="true"
      class={elevatedVariants({
        look: "panel",
        class: "absolute inset-y-0 start-(--from) w-(--wide) rounded-pill p-0",
      })}
      style:--from="{(viewFrom / scale) * 100}%"
      style:--wide="{(viewSpan / scale) * 100}%"
    ></span>
    <span
      aria-hidden="true"
      class="absolute inset-y-0 start-(--at) w-px bg-tx"
      style:--at="{(Math.min(playhead, length) / scale) * 100}%"
    ></span>
  </div>
{/snippet}

<div
  data-slot="move"
  class="@container/move flex min-h-0 min-w-0 flex-1 flex-col gap-items"
  {@attach (node: HTMLElement) => {
    node.addEventListener("keydown", closeRow);
    return () => node.removeEventListener("keydown", closeRow);
  }}
>
  {#if peek}
    <!-- The drawer at its head stop: Play, the time and the move on one
       line over the stage, so the move plays in sight of the stage. -->
    {#if move.kind === "ready" && clips.length > 0}
      <div class="flex min-h-control-md min-w-0 items-center gap-items">
        {@render transport()}
        <span class="min-w-0 flex-1 truncate type-label text-tx"
          >{words.move(move.from, move.to)}</span
        >
      </div>
      {#if zoomed}
        {@render overviewStrip()}
      {/if}
    {:else}
      <p class="m-0 min-w-0 truncate type-label text-tx-2">
        {peekLine}
      </p>
    {/if}
  {:else}
    <!-- The head: the move as the face's title, and once he changed any
       timing, Reset all. -->
    <!-- One line of one height, whatever it holds (the title alone, Undo
         reset, or Reset all), never wrapping, so the rows under it never
         move as it comes and goes. The title gives way first, its whole
         name in its menu. -->
    <header
      class="flex h-control-md min-w-0 flex-none items-center gap-x-items"
      data-slot="move-head"
    >
      <div class="flex min-w-0 flex-1 items-center">
        {#if titled}
          {@render title()}
        {/if}
      </div>
      {#if move.kind === "ready" && changedCount === 0 && undoable}
        <!-- Reset all taken back in place, until anything changes again
             (the house answer: undo over confirm). -->
        <Button
          data-slot="undo-reset"
          onclick={onundo}
          size="sm"
          variant="ghost">{words.undoReset}</Button
        >
      {/if}
      {#if move.kind === "ready" && changedCount > 0}
        <div class="flex flex-none items-center gap-items">
          <!-- Reset all, as the Controls face writes it: the undo glyph
               and its words, at every width. -->
          <Button
            aria-label={words.resetAllSaid}
            data-slot="reset-all"
            icon={IconReset}
            label={words.resetAll}
            onclick={() =>
              onreset(clips.filter((clip) => clip.was).map((clip) => clip.id))}
            size="sm"
            variant="ghost"
          />
        </div>
      {/if}
    </header>

    {#if move.kind === "none"}
      <p class="m-0 max-w-measure type-body text-tx-2 text-pretty">
        {words.noMove(move.state)}
      </p>
    {:else if move.kind === "reading"}
      <p class="m-0 type-meta text-tx-2" role="status">
        {words.reading}
      </p>
    {:else if move.kind === "failed"}
      <!-- Why it didn't play, and the way back: Try again plays it once
         more from its from state, as it played on arrival. -->
      <div class="flex min-w-0 flex-col items-start gap-items" role="alert">
        <p class="m-0 type-body text-danger wrap-anywhere">
          {words.moveFailed(move.why)}
        </p>
        <Button onclick={onretry} size="sm" {primary}>{words.tryAgain}</Button>
      </div>
    {:else if clips.length === 0}
      <p class="m-0 type-body text-tx-2 text-pretty">
        {words.nothingAnimated(move.from, move.to)}
      </p>
    {:else}
      <!-- The timeline: one grid of three fixed columns (what moves, its
         length, its lane), the ruler's row then a row per thing, each a
         subgrid of the timeline's columns. Narrower than a timeline's
         least, the lane takes a line of its own under its row's words. -->
      <!-- Under a finger the scroller keeps its scrollbar's room, so the
         lengths at the trailing edge never stand under it. -->
      <!-- Its scroller clips: it stands a step out on every side and pads
           the step back, so a focus ring on its edge (Play's, the first
           row's) is drawn whole (The One Ring Rule). -->
      <div
        class="-m-inside min-h-0 min-w-0 overflow-y-auto px-inside pt-inside fold-room-inside coarse:pe-inset"
      >
        <div
          data-slot="timeline"
          class="relative isolate grid min-w-0 grid-cols-(--cols) gap-x-items @max-sm/move:grid-cols-1"
          style:--cols={"minmax(calc(var(--spacing) * 48), 38%) minmax(0, 1fr)"}
          {@attach (node: HTMLElement) => {
            // Not passive: a pinch or a Ctrl-wheel zooms the lanes, never the page.
            return on(node, "wheel", wheel, { passive: false });
          }}
          {@attach stills}
          {@attach lanesPinch}
        >
          <div
            class="sticky top-0 z-2 col-span-full grid min-h-control-md grid-cols-subgrid ground-here"
          >
            <div class="flex min-w-0 items-center">
              {@render transport()}
            </div>
            <div
              class="relative flex min-w-0 flex-col justify-end gap-inside px-items"
              data-slot="ruler"
            >
              <!-- Tall enough that its figures (at its top) and the
                   playhead's flag (at its foot) never meet: at 25px the
                   flag ran 3px into a figure standing over it. -->
              <!-- The slider takes no pointer: what stands round it does (`rulerScrub`),
                   and the keys are `rulerKey`'s. What it says of its value is
                   only its own fit to the part shown, as a zoom moves that
                   part off the playhead, so nothing hears it. -->
              <div
                {@attach rulerScrub}
                class="relative h-8 w-full cursor-ew-resize select-none coarse:h-control-lg"
                role="presentation"
              >
                <Slider.Root
                  class="pointer-events-none relative block size-full"
                  max={Math.max(viewTo, viewFrom + 1)}
                  min={viewFrom}
                  step={1}
                  thumbPositioning="exact"
                  type="single"
                  value={Math.min(viewTo, Math.max(viewFrom, handle))}
                >
                  <div
                    bind:this={ruler}
                    class="absolute inset-0 overflow-clip fold-flat type-code leading-none num"
                    aria-hidden="true"
                    data-slot="ruler-lane"
                    {@attach frameSize(
                      (node: HTMLElement) => [node.clientWidth, node] as const,
                      ([width, node]) => {
                        lane = width;
                        rulerLane = node;
                      }
                    )}
                  >
                    {#each marks as mark (mark)}
                      <span
                        class="absolute start-(--at) bottom-0 h-1 w-px -translate-x-1/2 bg-ui-2 rtl:translate-x-1/2"
                        data-mark={mark}
                        style:--at={pct(mark)}
                      ></span>
                      {#if figured.has(mark)}
                        <!-- Centred on its mark; a figure at either end of the
                             lane stands from that end, so the lane's clip never
                             cuts it (its "0" stood half outside). -->
                        <span
                          class="absolute start-(--at) top-0 -translate-x-(--shift) text-tx-2 rtl:translate-x-(--shift) coarse:top-items"
                          style:--at={pct(mark)}
                          style:--shift={shiftOf(mark)}>{figure(mark)}</span
                        >
                      {/if}
                    {/each}
                  </div>
                  <!-- The playhead's flag: a pill standing on the ruler's
                     foot, its line running down the rows; under a finger
                     its area stays inside the ruler, never over a bar. -->
                  <!-- Hidden while it stands outside the part the lanes show (zoomed). -->
                  <Slider.Thumb
                    aria-label={words.scrub}
                    aria-valuetext={words.playhead(
                      figure(handle),
                      figure(Math.round(length))
                    )}
                    class={[
                      edgeVariants({ rise: "flow" }),
                      "hitbox pointer-fine:hitbox:pointer-area bottom-0 block h-4 w-2 cursor-ew-resize rounded-pill bg-tx coarse:w-3",
                      (handle < viewFrom || handle > viewTo) && "invisible",
                    ]}
                    data-slot="playhead-head"
                    index={0}
                    onkeydown={rulerKey}
                  />
                </Slider.Root>
                {#if repeat && loopFrom >= viewFrom && loopFrom <= viewTo}
                  <!-- Where a repeat goes round again from: at 0 until dragged. -->
                  <span
                    {@attach loopScrub}
                    aria-label={words.repeatFrom(figure(loopFrom))}
                    aria-valuemax={Math.round(length)}
                    aria-valuemin={0}
                    aria-valuenow={Math.round(loopFrom)}
                    class="hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area absolute top-0 start-(--at) z-1 block h-3 w-1 -translate-x-1/2 cursor-ew-resize rounded-pill bg-tx-2 rtl:translate-x-1/2"
                    data-slot="repeat-from"
                    onkeydown={loopKey}
                    role="slider"
                    style:--at={pct(loopFrom)}
                    tabindex="0"
                  ></span>
                {/if}
              </div>
              {#if zoomed}
                {@render overviewStrip()}
              {/if}
            </div>
          </div>

          {#each entries as entry (entry.key)}
            {#if entry.kind === "head"}
              {const open = $derived(!folded.includes(entry.group))}
              <!-- The agent's group: the house section head over its rows, its chevron folding them. -->
              <div
                class="col-span-full flex min-h-control-md min-w-0 items-center border-t border-ui"
                data-slot="clip-group"
              >
                <button
                  aria-expanded={open}
                  aria-label={words.groupFold(entry.group, open)}
                  class="mark-line hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area flex h-control-sm min-w-0 items-center rounded-sm pe-items type-meta text-tx-2 transition-control row-fill press-tint"
                  data-move-row
                  onclick={() => foldGroup(entry.group)}
                  type="button"
                >
                  <span class="grid w-6 flex-none place-items-center" data-box>
                    <IconChevronRight
                      aria-hidden="true"
                      class={[
                        "size-icon-16 motion-safe:transition-transform motion-safe:duration-(--duration-fast) motion-safe:ease-out rtl:-scale-x-100",
                        open && "rotate-90 rtl:-rotate-90",
                      ]}
                    />
                  </span>
                  <span
                    class="min-w-0 overflow-clip text-ellipsis whitespace-nowrap"
                    >{entry.group}</span
                  >
                </button>
              </div>
            {:else}
              {const line = $derived(entry.line)}
              {const track = $derived(line.track)}
              {const name = $derived(lineName(line))}
              {const open = $derived(isOpen(line))}
              {const chosen = $derived(picked?.key === line.key)}
              {const edited = $derived(editsOf(track).size > 0)}
              <!-- A row: one thing that moves, or under it one animation; one
               comment target named by its words, as a person says it. -->
              <div
                data-slot="clip"
                data-selected={chosen || undefined}
                class={[
                  "col-span-full grid min-w-0 grid-cols-subgrid border-t border-ui",
                ]}
                {...lights(track)}
              >
                <div
                  class={[
                    "flex min-h-control-lg min-w-0 items-center",
                    line.part && "ps-inset",
                  ]}
                >
                  <!-- The row's one press: it opens or closes the row, its
                       chevron turning; what opens is under it. -->
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={name}
                    class="hitbox pointer-fine:hitbox:pointer-area pointer-coarse:hitbox:touch-area flex h-control-sm min-w-0 flex-1 items-center rounded-sm pe-inside text-start type-label transition-control row-fill press-tint"
                    data-chosen={chosen || undefined}
                    data-move-row
                    data-row-lit={chosen || undefined}
                    onclick={() => press(line)}
                    title={name}
                  >
                    <span
                      class="grid w-6 flex-none place-items-center"
                      data-box
                    >
                      <IconChevronRight
                        aria-hidden="true"
                        class={[
                          "size-icon-16 motion-safe:transition-transform motion-safe:duration-(--duration-fast) motion-safe:ease-out rtl:-scale-x-100",
                          open && "rotate-90 rtl:-rotate-90",
                          chosen ? "text-accent" : "text-tx-2",
                        ]}
                      />
                    </span>
                    {@render rowWords(line, chosen ? "open" : "rest")}
                  </button>
                  <!-- The undo glyph's slot, held in every row (as the Controls
                       face holds its column), so the row's press and its wash
                       keep one width as the glyph comes and goes, and the
                       lanes never move. -->
                  <span
                    class="flex h-control-sm w-6 flex-none items-center justify-center"
                  >
                    {#if edited}
                      {const said = $derived(words.resetRow(name))}
                      <Tip label={said}>
                        {#snippet children(tip)}
                          <Button
                            {...tip}
                            aria-label={said}
                            data-edited
                            icon={IconReset}
                            onclick={() =>
                              onreset(
                                track.clips
                                  .filter((clip) => clip.was)
                                  .map((clip) => clip.id)
                              )}
                            size="icon-xs"
                            tone="edited"
                            variant="ghost"
                          />
                        {/snippet}
                      </Tip>
                    {/if}
                  </span>
                </div>
                <div
                  class="relative flex min-w-0 items-center px-items @max-sm/move:min-h-control-md coarse:@max-sm/move:min-h-control-lg"
                  data-slot="lane"
                >
                  <!-- A press on its empty part scrubs, as the ruler does; with Shift, a press on a bar too. -->
                  <div
                    {@attach laneScrub}
                    class={[
                      "relative flex size-full min-w-0 cursor-ew-resize items-center",
                      (zoomed || scale !== laneEnd) &&
                        "overflow-clip fold-flat",
                    ]}
                    role="presentation"
                    title={words.laneScrub}
                  >
                    {@render back()}
                    <ClipBar
                      edges={edgesBesides}
                      {lang}
                      {name}
                      onlegs={(clip, legs, replay) =>
                        onretime([releg(clip, legs)], replay)}
                      onretime={(run, from, to, replay) =>
                        onretime(retimeRun(run, from, to), replay)}
                      view={{ from: viewFrom, to: viewTo }}
                      onselect={() => {
                        if (!open) {
                          press(line);
                        }
                      }}
                      scale={laneEnd}
                      selected={chosen}
                      {track}
                    />
                    {@render playheadLine()}
                  </div>
                </div>
                {#if chosen}
                  <Unfold class="col-span-full"
                    ><div class="min-w-0 ps-inset pt-items pb-items">
                      <ClipSettings
                        {lang}
                        {name}
                        onretime={(next) => onretime(next)}
                        {track}
                      />
                    </div></Unfold
                  >
                {/if}
              </div>
            {/if}
          {/each}
        </div>
        <!-- What the bars' colours say: each kind on the face, its
             swatch the bar's own wash and edge, then its word. -->
        <ul
          aria-label={words.kindsKey}
          class="m-0 flex list-none flex-wrap gap-x-groups gap-y-inside border-t border-ui p-0 pt-items"
          data-slot="kinds"
        >
          {#each kindsShown as kind (kind)}
            <li
              class="mark-line flex items-center gap-inside type-meta text-tx-2"
            >
              <span
                aria-hidden="true"
                class={["h-2 w-4 rounded-xs border", BAR[kind]]}
                data-box
              ></span>
              <span>{words.kinds[kind]}</span>
            </li>
          {/each}
        </ul>
      </div>
    {/if}
  {/if}
</div>
