<script lang="ts">
  /**
   * The composer's recall: what the reader sent in this conversation rolls
   * down into the field as ghost text, on a wheel grown up out of the pill
   * (grown.ts). The row on the field's line is the pick, its words and time
   * in the selected ink; the reader's own draft is the first row, the newest
   * message the next, and older ones stand above, as many as fit under a
   * line half the window's height up on a compact window and 40% up on a
   * wider one, never fewer than five (three on a compact one). Their depth
   * is spread over however many show: each row up leans further back,
   * narrows, softens and fades a touch, evenly, the topmost ending where the
   * fifth row stood before (the third on a compact window): 30° back, 11%
   * narrower, 0.1px soft, at 94%. Every row that stands in the shape is
   * whole and holds 4.5:1; only a row rolling up past the top row goes out
   * of focus and out of sight, through the room over it. Each row stands
   * inside the shape's sides at its height, less the pill's padding; on the
   * field's line it stops short of the pill's buttons, folded into a deck
   * at the trailing end while it is up (Composer), at every frame of the
   * deck's slide (`deck`). Only the rows in the shape, and one past each end
   * of it, are mounted.
   *
   * The draft is the field's own text, not a copy: rolling up, the field's
   * words leave downward as every row leaves the line, and rolling back to
   * the draft brings them back up into place on the same spring (`--roll-y`,
   * `--roll-o` on the field, Composer). An empty draft's row is a hint, and
   * the field's own hint is not drawn while the wheel is up (Composer).
   *
   * It is mounted while it is up. ↑ and ↓ step (the composer hands it its
   * keys, `key`), a scroll or a drag rolls it, Enter takes the pick into
   * the field unsent, mod+Enter sends it as it is, Esc rolls back to the
   * draft (clearing a search first), and ↓ past the draft closes. With the
   * composer empty, typing searches what was sent (recall.ts) and the best
   * match lands on the line. On a touch screen a held press or a swipe up
   * brings it up under the finger and drags it (`follow`, `release`); a tap
   * on a row takes it, and a tap anywhere else puts it away.
   *
   * It rolls on the app's 0.3s glide spring, critically damped (the tab
   * track's, fluid-tabs/TabsList), and every entry it lands on is a detent
   * the reader hears and feels (feel.svelte.ts). Its sizes are read once,
   * by the composer before it opens (grown.ts `measureShape`), and the
   * shape's sides are its own outline's arithmetic; a frame only writes.
   * With reduced motion it steps without rolling and stands up without
   * growing, with the same outcomes.
   */
  import { transcriptWords } from "@cawco/core/words/transcript";
  import { onMount, tick, untrack } from "svelte";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { DRAWER_QUERY, PHONE_QUERY } from "#lib/hooks/is-mobile.svelte.js";
  import { IconSearch } from "#lib/icons.js";
  import { felt } from "#lib/platform/feel.svelte.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { dur, motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { keyed } from "#lib/platform/motion/keyed.svelte.js";
  import {
    integrate,
    Release,
    type Sample,
    sampleAt,
  } from "#lib/platform/motion/spring.js";
  import { styleRan } from "#lib/platform/motion/style-ran.js";
  import { track } from "#lib/platform/track.js";
  import { formatAgeShort } from "#lib/utils/time.js";
  import type { OpenedOutline } from "./composer-stack.svelte";
  import type { GrownShape, LineBox, ShapeSize, ViewBox } from "./grown";
  import { marked, oneLine, type Part, type Sent, SentIndex } from "./recall";

  let {
    shell,
    field,
    measured,
    outline,
    deck,
    draft,
    id,
    sent,
    more,
    older,
    keys,
    queuedWord,
    active = $bindable(),
    ontake,
    onback,
    ondone,
  }: {
    /** The box the shape and the rows stand in, the pill at its foot. */
    shell: HTMLElement;
    /** The field's box: its text is the draft's row. */
    field: HTMLElement;
    /**
     * The composer's sizes and its field, read by the composer before it
     * wrote anything for the wheel (grown.ts `measureShape`).
     */
    measured: { size: ShapeSize; line: LineBox; view: ViewBox };
    /** Its outline, grown out of the pill and folded back into it by the composer's stack. */
    outline: OpenedOutline;
    /**
     * Where the deck of the pill's buttons starts this frame (from the
     * shell's inline start), and whether it has stopped sliding.
     */
    deck: () => { at: number; still: boolean };
    /** The composer's text when it came up: the first row. */
    draft: string;
    /** The list's id; each row's is the list's and its place. */
    id: string;
    /** What was sent here, newest first. */
    sent: Sent[];
    /** Older history exists that is not read yet. */
    more: boolean;
    /** Reads the next older page. */
    older: () => void;
    /** Keys reach it from the field; a held press leaves the keyboard down. */
    keys: boolean;
    /** What a queued send is called on this harness, if anything. */
    queuedWord?: string;
    /** The row on the line, for the field's `aria-activedescendant`. */
    active?: string;
    /**
     * The pick goes into the field (`send`: and is sent as it is). Resolves
     * to the pill's height once the field has fitted the pick.
     */
    ontake: (text: string, send: boolean) => Promise<number>;
    /** Back to the draft, as it was. */
    onback: () => void;
    /** Folded away: the composer can let it go. */
    ondone: (send: boolean) => void;
  } = $props();

  /**
   * A compact window (DESIGN.md: narrower than 640px, or a coarse pointer
   * narrower than the drawer's line): a phone.
   */
  const COMPACT = `${PHONE_QUERY}, (pointer: coarse) and ${DRAWER_QUERY}`;
  /** How far up its room (the window, or the pane that clips it) the shape's top reaches, as a share of the room's height. */
  const REACH = { compact: 0.5, wide: 0.4 } as const;
  /**
   * The rows the depth ends at, and the fewest that stand above the line:
   * five, three on a compact window (as many as stood there before).
   */
  const DEPTH_ROWS = { compact: 3, wide: 5 } as const;
  /**
   * How many rows stand above the line, read once as it opens: as many as
   * fit under the reach, never fewer than `depthRows`. A taller draft stands
   * the shape that much higher, and the rows fill the rest.
   */
  let above = 3;
  let depthRows: number = DEPTH_ROWS.compact;
  /** Each depth row's share of the top row's depth: lean (deg), narrowing, softness (px), fading. */
  const LEAN = 6;
  const NARROW = 0.022;
  const SOFT = 0.02;
  const FAINT = 0.015;
  /** The rows' perspective (px), from the line's foot at the shape's middle. */
  const DEPTH = 900;
  /** The tab track's glide: the house spring at a 300ms response. */
  const GLIDE = 300;
  /** How far a let-go wheel coasts: its speed held for this long, ms. */
  const COAST = 216;
  /** How far a press may travel and still be a click on the row under it, px. */
  const SLOP = 8;

  /** One row on the wheel: the draft, a send, or the line that says there is none. */
  interface Row {
    entry?: Sent;
    key: string;
    kind: "draft" | "sent" | "none";
    parts?: Part[];
  }

  // Held from the moment it opens: an older page read while it is up adds
  // to the end, so the rows above the line never shift under the reader.
  let entries = $state<Sent[]>(untrack(() => [...sent]));
  const index = untrack(() => new SentIndex(entries));
  $effect(() => {
    const known = new Set(entries.map((entry) => entry.id));
    const last = entries.at(-1)?.at ?? Number.POSITIVE_INFINITY;
    const fresh = sent.filter(
      (entry) => !known.has(entry.id) && (entry.at ?? 0) <= last
    );
    if (fresh.length > 0) {
      entries = [...entries, ...fresh];
      index.add(fresh);
    }
  });

  let query = $state("");
  /** An empty composer searches as the reader types; a draft takes the keys back. */
  const typing = untrack(() => draft === "");

  const rows = $derived.by((): Row[] => {
    const q = query.trim();
    if (q) {
      const found = index.search(q).map(({ entry, terms }): Row => ({
        key: entry.id,
        kind: "sent",
        entry,
        parts: marked(oneLine(entry.text), terms),
      }));
      return found.length ? found : [{ key: "none", kind: "none" as const }];
    }
    const own: Row[] = [
      { key: "draft", kind: "draft" },
      ...entries.map((entry): Row => ({ key: entry.id, kind: "sent", entry })),
    ];
    return entries.length || more
      ? own
      : [...own, { key: "none", kind: "none" }];
  });
  /**
   * The rows mounted, by place: those the shape holds where the roll
   * stands, and two past each end of it, so a roll never draws a row that
   * is not there yet. Moved as the roll crosses a row (`draw`).
   */
  let span = $state({ from: 0, to: 0 });
  const mounted = $derived(
    rows
      .slice(span.from, span.to + 1)
      .map((entry, i) => ({ entry, k: span.from + i }))
  );
  /** How many rows can be picked: the line never rests on "none". */
  const pickable = $derived(rows.filter((each) => each.kind !== "none").length);
  const last = () => Math.max(0, pickable - 1);
  const clamp = (v: number) => Math.max(0, Math.min(last(), v));
  /** Past either end it gives this share of the way, as a scroll view does. */
  const GIVE = 0.35;
  const pastEnds = (v: number, share: number) => {
    const end = Math.max(0, Math.min(last(), v));
    return end + (v - end) * share;
  };
  /** Where the wheel is drawn for a hand at `v`, and the hand it is drawn at `v` for. */
  const soft = (v: number) => pastEnds(v, GIVE);
  const handAt = (v: number) => pastEnds(v, 1 / GIVE);

  let ghosts = $state<HTMLElement>();
  /** The query chip's width: read as it mounts, and a change in the next frame (frameSize). */
  let chipWidth = $state(0);
  const measureChip = frameSize(
    (node: HTMLElement) => node.offsetWidth,
    (value) => {
      chipWidth = value;
    }
  );
  /** The row on the line. */
  let pick = $state(0);
  $effect(() => {
    active = `${id}-${pick}`;
  });

  let pos = 0;
  let target = 0;
  /** The roll's speed, px/s: 0 unless it is rolling or a press holds it mid-roll. */
  let speed = 0;
  /** The roll's frame, 0 while it stands or a hand has it. */
  let frame = 0;
  /** The roll under way: the row it goes to, its spring's response, ms, and its path there, px. */
  let goal = 0;
  let glide = GLIDE;
  let path: Sample[] = [];
  /** How far into the path the roll is, s, and when its last frame was. */
  let along = 0;
  let lastAt = 0;
  let detent: number | null = null;
  let closing = false;
  /** The rows are up in the shape: they fade in as it fits them and out as it folds. */
  let raised = $state(false);
  /** The row picked, whose ink is its own from then on (`data-taken`): it comes whole, then dissolves over the field's text. */
  let taken = $state<{ as: "goes" | "lit"; k: number } | null>(null);
  let shape: GrownShape | null = null;
  /** Sizes, read once as it opens. */
  let row = $state(0);
  let box = $state({ bottom: 0, width: 0, height: 0 });
  /**
   * The room over the top row a row rolling past it goes out of sight
   * through: the shape's headroom and the pill's sill. A row standing in
   * the shape is never in it.
   */
  let band = 1;
  /** The blur a row has as it leaves the band's top (px). */
  let haze = 0;
  /** A row's room above and below its words (px). */
  let inkPad = 1;
  /** Where the deck starts this frame, read once per frame. */
  let deckEdge = Number.POSITIVE_INFINITY;
  /** Called once the roll stands still (back to the draft, then close). */
  let settled: (() => void) | null = null;

  /** The room over the top row, grown. */
  let headroom = 0;
  /** The pill's own room over the field: from the field's top to the pill's edge. */
  let sill = 0;
  /** How far above the pill the shape reaches: what the rows need, never less than one. */
  const extFor = () => {
    const tall = query.trim()
      ? Math.min(Math.max(pickable - 1, 1), above)
      : above;
    return tall * row + headroom + sill;
  };

  /**
   * The draft's row is the field's own text, every line of it: it is as
   * tall as the field. An empty draft's row is its hint, one row.
   */
  const ownText = untrack(() => draft !== "");
  const draftTall = () => (ownText ? measured.line.height : row);
  /** How far up the line's foot row `k`'s foot stands with the roll at 0. */
  const rest = (k: number) => (k === 0 ? 0 : draftTall() + (k - 1) * row);
  /** How far the rows have rolled down past the line's foot, the roll at `p`. */
  function rolled(p: number): number {
    if (p <= 0) {
      return p * row;
    }
    return p <= 1 ? p * draftTall() : draftTall() + (p - 1) * row;
  }

  /**
   * How deep a row `up` rows above the line stands: 0 on the line, 1 at
   * the top row the shape holds and past it, evenly between.
   */
  const depthOf = (up: number) => Math.min(1, Math.max(0, up) / above);
  /**
   * How strongly a row shows: at full strength on the line, a touch fainter
   * by its depth (never below 4.5:1 for its age's muted ink: the top row at
   * what the fifth stood at before, 94%), and gone as it leaves `off` rows
   * below the line.
   */
  function presence(up: number, off: number): number {
    if (off < 0) {
      return Math.max(0, 1 + off * 1.6);
    }
    return 1 - FAINT * Math.min(depthRows, 4) * depthOf(up);
  }

  /**
   * How far over the line's foot the top of a row whose foot stands `y` px
   * over it is drawn, leaning back `lean` degrees and narrowed to `s` about
   * its foot: its top leans away, and the perspective draws it lower.
   */
  function topOf(y: number, lean: number, s: number): number {
    const th = (lean * Math.PI) / 180;
    const tall = row * s;
    return ((y + tall * Math.cos(th)) * DEPTH) / (DEPTH + tall * Math.sin(th));
  }

  /**
   * The inline insets of a row whose foot stands `y` px over the line's
   * foot, whose top is drawn `top` px over it and which is narrowed to `s`
   * about its middle: inside the shape's sides at the row's middle as it is
   * drawn, less the pill's padding. On the field's line it stops a step
   * short of the buttons' deck, where the deck is this frame, and of a
   * search's chip.
   */
  function edges(y: number, top: number, s: number): [number, number] {
    const { line, size } = measured;
    const pad = line.left;
    const half = size.w / 2;
    const inset = shape?.inset(line.bottom + (y + top) / 2) ?? 0;
    const side = Math.max(pad, half - (half - inset - pad) / s);
    // While its words stand beside the deck (the deck is a row tall, on the
    // line) a row stops short of it whole; its words clear of the deck's
    // top, it widens to the shape's side as its foot reaches it.
    const onLine = Math.min(1, Math.max(0, (row - y) / inkPad));
    if (onLine === 0) {
      return [side, side];
    }
    const gap = size.headroom;
    let stop = size.w - deckEdge + gap;
    if (query.trim()) {
      stop = Math.max(
        stop,
        size.w - (line.left + line.width - chipWidth) + gap
      );
    }
    return [side, side + Math.max(0, stop - side) * onLine];
  }

  /** Places row `k` where the roll has it. Writes only. */
  function place(node: HTMLElement, k: number): void {
    // The rows over the one on the line stand from the pill's top edge,
    // never across it: the pill comes back under them as it folds.
    const y = rest(k) - rolled(pos) + sill * Math.min(1, Math.max(0, k - pos));
    const off = k - pos;
    if (y > box.height || off < -1.2) {
      node.style.visibility = "hidden";
      return;
    }
    node.style.visibility = "visible";
    const up = Math.max(0, y / row);
    const depth = depthOf(up) * depthRows;
    const lean = depth * LEAN;
    const s = 1 - depth * NARROW;
    node.style.translate = `0 ${(-y).toFixed(2)}px`;
    node.style.rotate = `x ${lean.toFixed(3)}deg`;
    node.style.scale = s.toFixed(4);
    const top = topOf(y, lean, s);
    const [start, end] = edges(y, top, s);
    node.style.left = `${start}px`;
    node.style.right = `${end}px`;
    if (k === taken?.k) {
      return;
    }
    // A row rolling up past the top row leaves through the room over it,
    // by its top: whole while it stands in the shape, gone as it reaches the
    // edge, so the edge never cuts a row that can be seen.
    const clear = Math.min(1, Math.max(0, (box.height - top) / band));
    node.style.opacity = String(presence(up, off) * clear);
    const softness = depth * SOFT + haze * (1 - clear);
    // Blurred only where it is soft at all: the line's row draws no filter.
    const blur = softness > 0.005 ? `blur(${softness.toFixed(2)}px)` : "";
    if (node.style.filter !== blur) {
      node.style.filter = blur;
    }
  }

  /**
   * The field's text as the draft's row: down by as far as the rows have
   * rolled past it, leaving as a row leaves; home and untouched at 0.
   */
  function placeDraft(): void {
    if (!ownText) {
      return;
    }
    if (pos === 0) {
      field.style.removeProperty("--roll-y");
      field.style.removeProperty("--roll-o");
      return;
    }
    field.style.setProperty("--roll-y", `${rolled(pos).toFixed(2)}px`);
    field.style.setProperty("--roll-o", String(presence(0, -Math.max(0, pos))));
  }

  /** The roll stands at `at`, and aims there. */
  function stand(at: number): void {
    pos = at;
    target = at;
  }

  /** Places every row, and the draft, where the roll and the deck have them. */
  function placeAll(): void {
    placeRows();
    placeDraft();
  }

  /** Places every row where the roll and the deck have it. Writes only. */
  function placeRows(): void {
    deckEdge = deck().at;
    for (const node of ghosts?.children ?? []) {
      if (node instanceof HTMLElement) {
        place(node, Number(node.dataset.k));
      }
    }
  }

  /** The row standing at place `k`, if it is mounted. */
  const rowAt = (k: number) =>
    ghosts?.querySelector<HTMLElement>(`[data-k="${k}"]`) ?? undefined;

  /**
   * While the deck slides (folding in as it opens, fanning out as it folds),
   * the rows follow its edge every frame, whether or not the roll moves.
   * The draft is the roll's alone: a pick taken has let go of it.
   */
  let deckFrame = 0;
  function followDeck(): void {
    cancelAnimationFrame(deckFrame);
    const trail = () => {
      placeRows();
      deckFrame = deck().still ? 0 : requestAnimationFrame(trail);
    };
    deckFrame = requestAnimationFrame(trail);
  }

  /** Places every row and the draft, and keeps the pick. Writes only. */
  function draw(): void {
    // The rows the shape holds where the roll stands, and two past each end.
    const from = Math.max(0, Math.floor(pos) - 2);
    const to = Math.ceil(pos) + above + 2;
    if (from !== span.from || to !== span.to) {
      span = { from, to };
    }
    placeAll();
    if (closing) {
      return;
    }
    const k = clamp(Math.round(pos));
    if (k !== detent) {
      // A detent the reader feels; overshooting past an end is not one.
      if (detent !== null && pickable > 0 && Math.round(pos) === k) {
        felt("detent", k > detent ? "older" : "newer");
      }
      detent = k;
      pick = k;
    }
    // Nearing the oldest row read so far, the page before it is read.
    const fit = Math.ceil(box.height / row) + 1;
    if (more && target >= pickable - fit && !query.trim()) {
      older();
    }
  }

  /** The first time the roll stands still: the shape's drop and blur may come in. */
  let rested: (() => void) | null = null;
  function atRest(): void {
    settled?.();
    rested?.();
    rested = null;
  }

  /** The roll stops where it is drawn, keeping its speed. */
  function halt(): void {
    cancelAnimationFrame(frame);
    frame = 0;
  }

  /** Rolls from where it is drawn, at the speed it has, to the nearest row to `target`. */
  function roll(response = GLIDE): void {
    goal = clamp(Math.round(target));
    // A key's roll lands at once (DESIGN.md, The Frequency Rule).
    if (!motionOk.current || keyed.current) {
      halt();
      speed = 0;
      stand(goal);
      draw();
      atRest();
      return;
    }
    glide = response;
    path = integrate((pos - goal) * row, speed, glide);
    along = 0;
    if (frame) {
      return;
    }
    lastAt = 0;
    const step = (now: number) => {
      along += lastAt
        ? Math.min(
            /* @limit measured: two frames at 60 Hz; a longer gap is a stalled tab, not motion */ 0.032,
            (now - lastAt) / 1000
          )
        : 1 / 60;
      lastAt = now;
      const at = sampleAt(path, along);
      speed = at.v;
      if (at === path.at(-1)) {
        frame = 0;
        stand(goal);
        draw();
        atRest();
        return;
      }
      pos = goal + at.x / row;
      draw();
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  }

  /** Rolls to row `k`: a move of the reader's, so a pending close is off. */
  function spinTo(k: number): void {
    settled = null;
    target = clamp(k);
    roll();
  }

  async function setQuery(next: string): Promise<void> {
    query = next;
    await tick();
    // The best match lands on the line; with no query, the newest message.
    detent = null;
    halt();
    stand(clamp(query.trim() ? 0 : 1));
    speed = 0;
    draw();
    // The shape keeps only the room the matches need, and the rows stand
    // up to its top.
    const ext = extFor();
    if (shape && ext !== shape.ext) {
      box.height = shape.base + ext - measured.line.bottom;
      shape.morphTo(1, ext, dur("--duration-base"));
    }
  }

  /** Rolls back to the draft; resolves once it stands there. */
  function rollHome(): Promise<void> {
    if (pos === 0 && speed === 0) {
      return Promise.resolve();
    }
    return new Promise((done) => {
      settled = done;
      target = 0;
      roll();
    });
  }

  /**
   * Folds away. `text`: the pick goes into the field (and is sent, `andSend`);
   * none: back to the draft, as it was.
   */
  async function close(text?: string, andSend = false): Promise<void> {
    if (closing) {
      return;
    }
    closing = true;
    settled = null;
    const picked = Math.round(pos);
    const line = rowAt(picked);
    let base = shape?.base;
    let home = Promise.resolve();
    if (text === undefined) {
      onback();
      followDeck();
      felt("close");
      // The draft rolls home on the wheel's own spring as the shape folds.
      home = rollHome();
    } else {
      halt();
      // The ghost on the line becomes the field's own text.
      if (line && motionOk.current) {
        taken = { as: "lit", k: picked };
        await tick();
        line.style.opacity = "1";
        await styleRan(line);
      }
      field.style.removeProperty("--roll-y");
      field.style.removeProperty("--roll-o");
      const fitted = ontake(text, andSend);
      followDeck();
      // The field's text stands where the ghost stood: the ghost blurs out
      // over it, so what they share reads as one and only the rest (a
      // longer pick's further lines, flattened onto the row) dissolves.
      if (line) {
        taken = { as: "goes", k: picked };
        line.style.opacity = "0";
        line.style.filter = "blur(var(--spacing))";
      }
      base = await fitted;
    }
    // It folds back into the pill it came out of, the rows inside it,
    // fading as they go, its foot on the pill as the field fits.
    raised = false;
    if (shape) {
      await Promise.all([outline.fold(base), home]);
    }
    ondone(andSend);
  }

  /** Takes the row on the line. */
  function choose(andSend: boolean): void {
    const chosen = rows[Math.round(pos)];
    if (!chosen || chosen.kind === "none") {
      return;
    }
    if (chosen.kind === "draft") {
      close();
    } else {
      close(chosen.entry?.text, andSend);
    }
  }

  /** Rolls back to the draft and closes there; from a search, closes at once. */
  export function back(): void {
    if (closing) {
      return;
    }
    if (query || Math.round(pos) === 0) {
      close();
      return;
    }
    // Told first: a key's roll, and one under reduced motion, lands at once.
    settled = () => close();
    target = 0;
    roll();
  }

  /**
   * A key from the field. True when the wheel took it; a key it leaves goes
   * on to the field (typing into a draft of your own goes back to it).
   */
  export function key(event: KeyboardEvent): boolean {
    if (closing) {
      // Folding away, the field already holds what it keeps, and takes
      // keys as usual.
      return false;
    }
    // Rolling back to the draft after Esc, any other key means the reader
    // changed their mind: it stays up instead of closing where it stops.
    // (A search changes the rows without a roll, so this is not left to spinTo.)
    if (event.key !== "Escape") {
      settled = null;
    }
    if (event.key === "ArrowUp") {
      spinTo(Math.round(target) + 1);
    } else if (event.key === "ArrowDown") {
      if (!query && Math.round(target) <= 0) {
        close();
      } else {
        spinTo(Math.round(target) - 1);
      }
    } else if (event.key === "Enter") {
      choose(event.metaKey || event.ctrlKey);
    } else if (event.key === "Escape") {
      if (query) {
        setQuery("");
      } else {
        back();
      }
    } else if (!typed(event)) {
      return false;
    }
    event.preventDefault();
    return true;
  }

  /**
   * Typing while it is up: into an empty composer it searches; into a draft
   * of your own it goes back to the draft, the key landing where the caret
   * was. False when the key goes on to the field.
   */
  function typed(event: KeyboardEvent): boolean {
    const printable =
      event.key.length === 1 &&
      !(event.ctrlKey || event.metaKey || event.altKey);
    if (event.isComposing || !typing) {
      if (event.isComposing || printable || event.key === "Backspace") {
        close();
        return false;
      }
    } else if (printable) {
      setQuery(query + event.key);
    } else if (event.key === "Backspace" && query) {
      setQuery(query.slice(0, -1));
    }
    return true;
  }

  function onwheel(event: WheelEvent): void {
    event.preventDefault();
    if (closing || press) {
      return;
    }
    settled = null;
    let delta = event.deltaY;
    if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
      delta *= row;
    }
    target = Math.max(
      -0.4,
      Math.min(last() + 0.4, target + (delta / row) * 0.5)
    );
    roll();
  }

  /** The one press that has the wheel, from its landing to its lift. */
  interface Press {
    /** It stopped a roll under way, which was going at this speed, px/s. */
    caught: number | null;
    hand: Release;
    id: number;
    /** The roll it stopped was still passing rows, not settling onto its own. */
    passing: boolean;
    /** It has gone past the slop: it rolls the wheel. */
    rolling: boolean;
    /** Where the pointer landed, and where it was last, px. */
    start: number;
    y: number;
  }
  let press: Press | null = null;
  /** The press just lifted rolled the wheel, or stopped it as rows went by: its click takes no row. */
  let spent = false;

  function land(event: PointerEvent, rolling: boolean): void {
    // One press has the wheel: a second finger, or another button, is no one's.
    if (closing || press || event.button > 0) {
      return;
    }
    press = {
      id: event.pointerId,
      start: event.clientY,
      y: event.clientY,
      caught: frame ? speed : null,
      hand: new Release(),
      passing: frame !== 0 && Math.round(pos) !== goal,
      rolling,
    };
    press.hand.push(pos * row, event.timeStamp);
    spent = false;
    halt();
    speed = 0;
  }

  /** A press on the rows, or on the grown shape around them: it stops the wheel under it. */
  export function grab(event: PointerEvent): void {
    land(event, false);
  }

  /**
   * The held press that brought the wheel up takes it, from where it is
   * drawn: past its own slop already, it rolls from here on.
   */
  export function take(event: PointerEvent): void {
    land(event, true);
  }

  /**
   * A press moved or let go anywhere on the page: the composer's stack
   * hears every one from its mount and hands it on while the wheel stands.
   */
  export function pointer(event: PointerEvent): void {
    if (event.type === "pointermove") {
      drag(event);
    } else {
      letGo(event);
    }
  }

  /** The press moved: the wheel moves with it, 1:1. Dragging down pulls older messages down into the field. */
  function drag(event: PointerEvent): void {
    if (event.pointerId !== press?.id || closing) {
      return;
    }
    // From the hand the wheel is drawn for, so it is the same place however
    // many moves it took to get there, and whatever older page came in since.
    const at = handAt(pos) + (event.clientY - press.y) / row;
    press.y = event.clientY;
    if (!press.rolling && Math.abs(press.y - press.start) > SLOP) {
      press.rolling = true;
      // Held from here, not from the landing: a captured press gives its
      // click to what captured it, and a click takes the row under it.
      ghosts?.setPointerCapture(press.id);
    }
    // A key may have set it rolling under the press.
    halt();
    pos = soft(at);
    press.hand.push(pos * row, event.timeStamp);
    if (press.rolling) {
      settled = null;
      target = pos;
    }
    draw();
  }

  /** The press lifted: the wheel goes on at the hand's speed, or with the roll it had stopped. */
  function letGo(event: PointerEvent): void {
    if (event.pointerId !== press?.id) {
      return;
    }
    const { caught, hand, passing, rolling } = press;
    press = null;
    spent = rolling || passing;
    if (closing) {
      return;
    }
    if (!rolling) {
      speed = caught ?? 0;
      roll(caught === null ? GLIDE : glide);
      return;
    }
    // No fling where the reader asked for less motion: the nearest row.
    const flung = motionOk.current ? hand.velocity(event.timeStamp) : 0;
    speed = flung * 1000;
    target = clamp(Math.round(pos + (flung * COAST) / row));
    if (target === clamp(Math.round(pos))) {
      roll();
      return;
    }
    // The response at which a spring leaves at the hand's speed and only
    // slows from there, for as far as it has to go.
    const coast = Math.PI * Math.abs(((target - pos) * row) / flung);
    roll(Math.min(Math.PI * COAST, Math.max(GLIDE, coast)));
  }

  function pickRow(k: number): void {
    if (closing || spent || rows[k]?.kind === "none") {
      return;
    }
    if (Math.round(pos) === k) {
      choose(false);
    } else {
      spinTo(k);
    }
  }

  // Rows that come or go (a search, an older page, the roll crossing into
  // rows not mounted yet) are placed in the frame they are drawn.
  $effect(() => {
    track(mounted);
    if (row > 0) {
      untrack(draw);
    }
  });

  onMount(() => {
    const { size, line, view } = measured;
    ({ row, headroom } = size);
    sill = Math.max(0, size.base - line.bottom - line.height);
    band = Math.max(1, headroom + sill);
    const compact = matchMedia(COMPACT).matches;
    depthRows = compact ? DEPTH_ROWS.compact : DEPTH_ROWS.wide;
    // As many rows over the line as stand under the reach: the shape's top
    // at that share of its room's height (grown.ts `ViewBox`) up from its
    // foot.
    const reach = view.height * (1 - (compact ? REACH.compact : REACH.wide));
    const room = view.bottom - reach - size.base - headroom - sill;
    above = Math.max(depthRows, Math.floor(room / row));
    span = { from: 0, to: above + 3 };
    haze = Number.parseFloat(
      getComputedStyle(shell).getPropertyValue("--spacing")
    );
    const first = ghosts?.firstElementChild;
    if (first) {
      inkPad = Math.max(
        1,
        Number.parseFloat(getComputedStyle(first).paddingTop)
      );
    }
    // Solid to its edge: nothing behind it shows through. Its shoulders
    // curve in as far as the depth's top row narrows, however tall it is.
    // The rows stand from the field's line up to the shape's top, across
    // it; its drop and its far edge's blur come in once the rows stand
    // still too.
    shape = outline.grow(() => size, extFor, {
      fit: (grown) => {
        shape = grown;
        box = {
          bottom: line.bottom,
          width: size.w,
          height: size.base + grown.ext - line.bottom,
        };
        if (ghosts) {
          grown.clip(ghosts, () => ({ left: 0, ...box }));
        }
        draw();
        followDeck();
        if (keys) {
          felt("open");
        }
        raised = true;
        grown.settleAfter(
          new Promise((done) => {
            rested = done;
          })
        );
      },
      options: { taperRows: depthRows },
    });
    // The newest message rolls down into the field as it grows.
    spinTo(1);
    return () => {
      halt();
      cancelAnimationFrame(deckFrame);
      field.style.removeProperty("--roll-y");
      field.style.removeProperty("--roll-o");
    };
  });

  /** What a send's row says after its words: its state, then its age. */
  const meta = (entry: Sent | undefined): string => {
    if (!entry) {
      return "";
    }
    let state: string | undefined;
    if (entry.state === "pending") {
      state = queuedWord;
    } else if (entry.state === "failed" || entry.state === "unreached") {
      state = transcriptWords.recallNotSent;
    }
    const age = entry.at === null ? "" : formatAgeShort(entry.at);
    return [state, age].filter(Boolean).join(", ");
  };
</script>

<!-- The field keeps focus and points at the row on the line
     (aria-activedescendant): the list and its rows are never focused. The
     rows stand on the field's line and above it to the shape's top, across
     the shape, each one row tall, set as the field sets its text. Each one
     blurs and fades out on its own through the band at the shape's top
     (`place`), so none is cut through, in every engine. Each row's inline
     edges are the roll's. -->
<div
  data-slot="ghosts"
  aria-label={transcriptWords.recallList}
  class="absolute z-3 start-0 overflow-hidden fold-flat opacity-0 transition-[opacity] duration-(--duration-base) ease-linear data-raised:opacity-100 data-raised:ease-out data-raised:starting:opacity-0 perspective-origin-bottom touch-none select-none cursor-ns-resize"
  data-raised={raised || undefined}
  {id}
  onpointerdown={grab}
  {onwheel}
  role="listbox"
  tabindex="-1"
  bind:this={ghosts}
  style:bottom="{box.bottom}px"
  style:height="{box.height}px"
  style:perspective="{DEPTH}px"
  style:width="{box.width}px"
>
  {#each mounted as { entry, k } (entry.key)}
    <!-- The keys are the field's (↑ ↓ Enter); a click is the pointer's way
         to the same pick. Drawn where the roll puts it, once it has a place
         (invisible until then). A draft of your own is drawn by the field
         itself (its row is read out, not drawn twice). The pick: what sits
         on the field's line, what Enter or a tap takes, its words and its
         time in the selected ink; the reader's own draft on the line is not
         a pick and keeps the field's ink.
         specificity-trap: `data-own` stands only on a draft, and the pick's
         selected ink holds only off one (`not-data-draft`). -->
    <!-- svelte-ignore a11y_click_events_have_key_events: the field owns the keys for every row (aria-activedescendant) -->
    <!-- biome-ignore lint/a11y/useKeyWithClickEvents: the field owns the keys for every row (aria-activedescendant) -->
    <div
      data-slot="ghost"
      aria-selected={k === pick}
      class="group/ghost absolute bottom-0 h-control-md py-ghost-pad grid grid-cols-(--ghost-cols) gap-x-items items-baseline type-body text-input-floor text-tx origin-bottom invisible will-change-(--ghost-moves) transition-[color] duration-(--duration-fast) ease-out motion-safe:data-taken:transition-[opacity,filter] data-[taken=lit]:ease-linear data-[taken=goes]:duration-(--duration-base) data-own:text-transparent aria-selected:not-data-draft:not-data-none:text-accent"
      data-k={k}
      id="{id}-{k}"
      onclick={() => pickRow(k)}
      role="option"
      tabindex="-1"
      data-draft={entry.kind === "draft" || undefined}
      data-none={entry.kind === "none" || undefined}
      data-own={(entry.kind === "draft" && ownText) || undefined}
      data-taken={k === taken?.k ? taken.as : undefined}
      style:--ghost-cols="minmax(0, 1fr) auto"
      style:--ghost-moves="translate, rotate, scale, opacity"
    >
      <span class="min-w-0 truncate group-data-none/ghost:text-tx-2">
        {#if entry.kind === "none"}
          {query.trim()
            ? transcriptWords.recallNoMatch
            : transcriptWords.recallNone}
        {:else if entry.kind === "draft"}
          {#if draft}
            {oneLine(draft)}
          {:else}
            <span class="text-tx-2">{transcriptWords.recallDraft}</span>
          {/if}
        {:else if entry.parts}
          {#each entry.parts as part, p (p)}
            {#if part.mark}
              <mark class="bg-highlight text-inherit rounded-xs"
                >{part.text}</mark
              >
            {:else}
              {part.text}
            {/if}
          {/each}
        {:else}
          {oneLine(entry.entry?.text ?? "")}
        {/if}
      </span>
      <!-- specificity-trap: as the row's ink, `data-own` stands only on a draft. -->
      <span
        data-slot="num"
        class="num type-meta text-tx-2 whitespace-nowrap transition-[color] duration-(--duration-fast) ease-out group-data-own/ghost:text-transparent group-aria-selected/ghost:group-not-data-draft/ghost:text-accent"
        >{meta(entry.entry)}</span
      >
    </div>
  {/each}
</div>
{#if query.trim()}
  <!-- The query, on the field's line at its end, wherever the rows roll. -->
  <div
    class="absolute z-4 flex items-center justify-end pointer-events-none"
    style:bottom="{box.bottom}px"
    style:height="{row}px"
    style:left="{measured.line.left}px"
    style:width="{measured.line.width}px"
  >
    <span
      class={wellVariants({
        flush: true,
        class:
          "mark-line inline-flex items-center gap-inside max-w-9/20 py-inside px-items rounded-pill type-meta font-medium text-tx whitespace-nowrap",
      })}
      {@attach measureChip}
    >
      <IconSearch aria-hidden="true" class="flex-none size-icon-16 text-tx-2" />
      <span class="min-w-0 overflow-clip text-ellipsis">{query}</span>
      <span data-slot="num" class="num text-tx-2"
        >{rows[0]?.kind === "none" ? 0 : pickable}</span
      >
    </span>
  </div>
{/if}
