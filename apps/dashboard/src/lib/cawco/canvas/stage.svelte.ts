/**
 * A canvas on screen (Projects spec §5.10, the artifact panel's surface brief, Artifact panel, canvas
 * and ink): one iframe of its host page, standing over one slot at a time,
 * the composer's or the artifact panel's. The iframe never moves in the
 * DOM: a moved iframe reloads, and the one move that keeps it (`moveBefore`)
 * is not in Safari ("Apple Safari — Unsupported",
 * nowyoucanuse.com/features--move-before.html), where the pencil draws. So
 * the stage is a fixed layer (CanvasStages, portalled to the body) laid over
 * its slot's box, and Dock is the same layer flying from one box to the
 * other: one object.
 *
 * Whoever shows a canvas holds its stage (the composer for its draft's
 * canvas, the panel for the canvas it shows) and lets go when it no longer
 * does; the last to let go removes it.
 *
 * Placement reads the slot's box and writes the layer's, only while the
 * page may be moving under it: a pointer held, a transition or animation
 * starting, a resize or scroll, a slot resizing, or a motion a holder runs
 * (`watch`), and for a short tail after each.
 */
import { Gone, QUIET_MS, readWhileLive } from "@cawco/core/bounded";
import type { FrameSays } from "@cawco/core/page-wire";
import { previewRoute } from "@cawco/core/preview/routes";
import { secondsOf } from "@cawco/core/time";
import { canvasWaitWords } from "@cawco/core/words/canvas-waits";
import { on } from "svelte/events";
import { SvelteMap } from "svelte/reactivity";
import { theme } from "#lib/theme.svelte.js";
import { artifactSyncPath } from "../preview/artifact-doc";
import type { Down } from "../preview/frame-down";
import { originAddress, untilOpen } from "../preview/page-source";
import { entryTo, turnedAwayWords } from "../preview/pass";

export type Slot = "composer" | "panel";

/** What the canvas's rail asks of whoever holds the slot it stands in. */
export interface SlotActions {
  /**
   * The page's word on a comment being written on its ink (`cawco:compose`,
   * `cawco:compose-at`, `cawco:comment-placed`): the slot's holder opens its
   * composer as it does for a page's (PreviewPane `heardComposer`).
   */
  composer?: (message: unknown) => void;
  dock?: () => void;
  done?: () => void;
  remove?: () => void;
  undock?: () => void;
}

/** How long placement keeps reading after the page last moved, ms. */
const TAIL = 500;
/**
 * How long a lost link stands before what is drawn on the page is refused,
 * ms: the page's own (preview overlay/artifact.ts `LOST_REFUSES_MS`).
 */
export const LOST_REFUSES_MS = 5000;

/** The page's doc's link to the hub, as its `cawco:sync` says (artifact.ts `Link`). */
export type Link = "connecting" | "synced" | "lost";
const LINKS: readonly Link[] = ["connecting", "synced", "lost"];

export interface Box {
  height: number;
  left: number;
  top: number;
  width: number;
}

/**
 * A handle of the composer's canvas that resizes it: the top grab its
 * height, a top corner its width (both sides at once) and its height.
 */
export type Handle = "top" | "top-left" | "top-right";

export interface GrabValue {
  max: number;
  min: number;
  now: number;
}

/** An element's box on the screen, as a stage keeps one. */
export const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/**
 * A layer's corners where it stands in the corner of the rounded box that
 * clips its slot (The Concentric Rule, as tailwind-super-corners'
 * `sc-concentric` works it out in the DOM): that box's radius less how far
 * in the layer stands, never under 0, at each corner; square where no
 * rounded box clips the slot. The stage is a layer on the body, outside
 * that box, so neither its clip nor an inherited radius reaches it.
 */
const cornersIn = (slot: Element, box: Box): string => {
  for (let at = slot.parentElement; at; at = at.parentElement) {
    const style = getComputedStyle(at);
    if (style.overflowX === "visible" && style.overflowY === "visible") {
      continue;
    }
    const radii = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ].map((radius) => Number.parseFloat(radius) || 0);
    if (radii.every((radius) => radius === 0)) {
      continue;
    }
    const outer = at.getBoundingClientRect();
    const top = box.top - outer.top;
    const right = outer.right - box.left - box.width;
    const bottom = outer.bottom - box.top - box.height;
    const left = box.left - outer.left;
    const insets = [
      Math.max(top, left),
      Math.max(top, right),
      Math.max(bottom, right),
      Math.max(bottom, left),
    ];
    return radii
      .map((radius, i) => `${Math.max(0, radius - (insets[i] ?? 0))}px`)
      .join(" ");
  }
  return "";
};

/** Each session's preview origin, as the hub last named it (`Stage.#reach`). */
const sessionOrigins = new Map<string, { origin: string }>();
/**
 * Each canvas's iframe address and the origin it was made for: a stage made
 * anew for the same canvas keeps it, so its iframe never reloads.
 */
const canvasEntries = new Map<string, { origin: string; src: string }>();

export class Stage {
  readonly id: string;
  readonly instanceId: string;
  name = $state("canvas");
  /** The slot it stands over; null while folded to its chip. */
  at = $state<Slot | null>(null);
  readonly slots: Partial<Record<Slot, HTMLElement>> = {};
  readonly actions: Partial<Record<Slot, SlotActions>> = {};
  /** The fixed layer, and the iframe in it (CanvasStages). */
  el = $state<HTMLElement>();
  frame = $state<HTMLIFrameElement>();
  /** The page has said it is ready (`cawco:ready`). Whether its doc reached the hub is `link`'s to say. */
  connected = $state(false);
  /** The page's doc's link to the hub, as the page last said (`cawco:sync`). */
  link: Link = "connecting";
  /** Why the link was lost, the page's own clause. */
  linkError: string | null = null;
  /** The page's doc has synced with the hub since its hello. */
  hasSynced = $state(false);
  /** Since when the link has stood lost, `performance.now()`. */
  #lostSince: number | null = null;
  /** Elements the page's doc holds, drawn and not deleted (`cawco:drawn`); null until it said. */
  drawn: number | null = null;
  /** A box it stands on instead of its slot's, while a flight lands there. */
  pinned: Box | null = null;
  /** The holders, by token. */
  readonly holders = new Set<symbol>();
  /** The page's answer to an asked picture. */
  pictured: (() => void) | null = null;
  /** The waits on the page, told of each message it posts and of its disconnecting ({@link picture}). */
  readonly #hearers = new Set<{ alive: () => void; gone: () => void }>();
  /** The resize handles' handlers: the composer's while it stands there. */
  grab: {
    down: (
      handle: Handle,
      event: PointerEvent & { currentTarget: HTMLElement }
    ) => void;
    key: (handle: Handle, event: KeyboardEvent) => void;
  } | null = null;
  /**
   * The handles' state for a screen reader, px: the top's the height and its
   * bounds, the corners' the width and its bounds (`text` both sizes).
   */
  grabValue = $state<{
    top: GrabValue;
    corner: GrabValue & { text: string };
  } | null>(null);
  /**
   * Where the shape's top corners stand, px: how far in from the stage's
   * box sides, and their radius, which the corner grips sit under.
   */
  corner = $state({ inset: 0, radius: 0 });

  readonly #waiting = new Set<() => void>();

  /** Something it waits for came true: the page connected, a slot registered. */
  changed(): void {
    for (const check of this.#waiting) {
      check();
    }
  }

  /** Resolves once `ok` holds, checked at each change; refused after `ms`. */
  #when<T>(ok: () => T | undefined, ms: number, why: string): Promise<T> {
    return new Promise((done, fail) => {
      const check = () => {
        const value = ok();
        if (value !== undefined) {
          this.#waiting.delete(check);
          clearTimeout(timer);
          done(value);
        }
      };
      const timer = setTimeout(() => {
        this.#waiting.delete(check);
        fail(new Error(why));
      }, ms);
      this.#waiting.add(check);
      check();
    });
  }

  /** The page has joined its doc. */
  ready(): Promise<true> {
    return this.#when(
      () => (this.connected ? true : undefined),
      10_000,
      "the canvas page didn't load within 10 s"
    );
  }

  /** The slot is on the page (the panel mounting its well). */
  slotted(slot: Slot): Promise<HTMLElement> {
    return this.#when(
      () => this.slots[slot],
      5000,
      "the artifact panel didn't open within 5 s"
    );
  }

  /**
   * What is drawn on the page wouldn't reach the hub (artifact.ts
   * `refused`): before its doc first synced, and once a lost link has stood
   * {@link LOST_REFUSES_MS}.
   */
  get refused(): boolean {
    return (
      !this.hasSynced ||
      (this.#lostSince !== null &&
        performance.now() - this.#lostSince >= LOST_REFUSES_MS)
    );
  }

  /** The page's word on its link (`cawco:sync`): a lost one keeps the time it was first lost. */
  heardLink(state: unknown, error: unknown): void {
    const link = LINKS.find((one) => one === state);
    if (!link) {
      return;
    }
    if (link === "synced") {
      this.hasSynced = true;
    }
    this.#lostSince =
      link === "lost" ? (this.#lostSince ?? performance.now()) : null;
    this.link = link;
    this.linkError = typeof error === "string" ? error : null;
    this.changed();
  }

  /** The page's count of what its doc holds (`cawco:drawn`). */
  heardDrawn(count: unknown): void {
    if (typeof count === "number" && Number.isInteger(count) && count >= 0) {
      this.drawn = count;
      this.changed();
    }
  }

  /** Resolves true once the link is synced; false if it isn't within `ms`. */
  synced(ms: number): Promise<boolean> {
    return this.#when(
      () => (this.link === "synced" ? true : undefined),
      Math.max(0, ms),
      "not synced"
    ).catch(() => false);
  }

  constructor(instanceId: string, id: string, name: string) {
    this.instanceId = instanceId;
    this.id = id;
    this.name = name;
    // The origin its session's canvases already stand on: a stage made anew
    // for the same canvas (its holder let go and took it again) keeps its
    // iframe, never reloaded for a moment with no address.
    const named = sessionOrigins.get(instanceId);
    this.origin = named?.origin ?? null;
    const held = canvasEntries.get(id);
    this.entry = held && held.origin === this.origin ? held.src : null;
    this.#reach();
  }

  /**
   * The iframe's address: the canvas's page on its origin, which the
   * browser's pass lets through (preview/pass.ts). Null until known and
   * entered.
   */
  entry = $state<string | null>(null);
  /** Entries in a row the page turned away (`cawco:locked`) without once saying it was ready. */
  #turnedAway = 0;

  /**
   * Its session's preview origin, never the dashboard's: the hub names it
   * (its listener started when it has none). Null until it has.
   */
  origin = $state<string | null>(null);
  /** Why the hub named none, its own sentence. */
  unreached = $state<string | null>(null);
  /** The proxy's own page stands in its frame (`cawco:down`, preview/frame-down.ts): nothing serves the canvas. */
  down = $state<Down | null>(null);

  /** How often its page was loaded afresh. */
  loads = $state(0);

  /** Try again on its down state: its page loaded afresh. */
  reload(): void {
    this.down = null;
    this.loads += 1;
    if (this.frame && this.entry) {
      this.frame.src = this.entry;
    }
  }

  /** Try again, once the hub named no origin: asked again. */
  again(): void {
    this.#reach();
  }

  /** Stops the last ask for its address ({@link untilOpen}). */
  #asks: () => void = () => undefined;

  #reach(): void {
    this.#asks();
    this.#asks = untilOpen(
      () => originAddress({ instance: this.instanceId }),
      (asked) => this.#heardAddress(asked)
    );
  }

  #heardAddress(asked: Awaited<ReturnType<typeof originAddress>>): void {
    if ("problem" in asked) {
      this.unreached = asked.problem;
      this.changed();
      return;
    }
    this.unreached = null;
    const route = previewRoute(asked.address, location);
    const origin = route?.origin ?? null;
    if (origin) {
      sessionOrigins.set(this.instanceId, { origin });
    }
    // Asked again each time: the fleet's preview mode may have moved it.
    if (origin !== this.origin) {
      this.origin = origin;
    }
    if (
      route &&
      !(this.entry && canvasEntries.get(this.id)?.origin === route.origin)
    ) {
      // Loaded at once: a browser without a pass is turned away, and goes
      // through the entry then (`turnedAway`, preview/pass.ts).
      const src = `${route.origin}/__cawco/canvas/${this.id}/`;
      canvasEntries.set(this.id, { origin: route.origin, src });
      this.entry = src;
    }
    this.changed();
  }

  /** The page turned the canvas away (`cawco:locked`): it goes through the entry, which lands it at its page, once in a row. */
  async turnedAway(): Promise<void> {
    const { origin, entry } = this;
    if (!(origin && entry)) {
      return;
    }
    this.#turnedAway += 1;
    if (this.#turnedAway > 1) {
      this.unreached = turnedAwayWords(origin);
      this.entry = null;
      this.changed();
      return;
    }
    const through = await entryTo(origin, new URL(entry).pathname);
    if ("refused" in through) {
      this.unreached = through.refused;
      this.entry = null;
    } else if (this.frame) {
      this.frame.src = through.url;
    }
    this.changed();
  }

  /** The page said it is ready: a later lapse may enter again. */
  admitted(): void {
    this.#turnedAway = 0;
  }

  /** The host page's address, or "" until it is known. */
  get src(): string {
    return this.entry ?? "";
  }

  /** The page posted a message: every wait on it hears it. */
  heard(): void {
    for (const hearer of this.#hearers) {
      hearer.alive();
    }
  }

  /** The page is no longer connected: every wait on it ends. */
  #disconnected(): void {
    this.connected = false;
    for (const hearer of [...this.#hearers]) {
      hearer.gone();
    }
  }

  /** The stage is let go of: what waits on its page ends. */
  dropped(): void {
    this.#asks();
    this.#disconnected();
  }

  /** To the page, on its own origin alone. */
  post(message: FrameSays): void {
    if (this.origin) {
      this.frame?.contentWindow?.postMessage(message, this.origin);
    }
  }

  /** Tells the page which artifact it is, where its doc is, the dashboard's theme, and where it stands. */
  hello(): void {
    this.#disconnected();
    // The page tells its link again once it hears this (overlay.ts); its
    // count it tells as its scene binds, which may precede the hello.
    this.link = "connecting";
    this.linkError = null;
    this.hasSynced = false;
    this.#lostSince = null;
    this.post({
      type: "cawco:hello",
      artifact: { id: this.id, kind: "canvas", name: this.name },
      sync: artifactSyncPath(this.id),
      theme: theme.resolved,
      inset: this.#inset(),
    });
    this.tellPlace();
  }

  /** The dashboard's theme changed: the canvas draws in it (never in the OS's). */
  tellTheme(scheme: "light" | "dark"): void {
    this.post({ type: "cawco:theme", theme: scheme });
  }

  tellPlace(): void {
    this.post({
      type: "cawco:place",
      docked: this.at === "panel",
      // A composer stands where the composer holds it; in the panel, only
      // where the pane's page holds the app's conversations.
      handsBack: this.at !== "panel" || !!this.actions.panel?.undock,
      inset: this.#inset(),
    });
  }

  /**
   * What of the page's edges our chrome takes, which its rail stands inside:
   * over the composer the grab band over its top (`--spacing-control-lg`: the top
   * grab in its middle, the corner handles at its ends), and at its sides
   * the grown shape's shoulders, which stand in from the page's box by the
   * corner's inset; none in the panel, whose slot starts under its head
   * (this layer stands over the head's glass, so it never runs beneath it).
   */
  #inset(): { side: number; top: number } {
    if (this.at !== "composer") {
      return { side: 0, top: 0 };
    }
    return {
      side: this.corner.inset,
      top: Number.parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue(
          "--spacing-control-lg"
        )
      ),
    };
  }

  /** Stands over `slot` (null: folded away) and places itself there now. */
  standAt(slot: Slot | null): void {
    this.at = slot;
    this.tellPlace();
    this.place();
    watch();
  }

  /** The box it stands on now: its pin, else its slot's; null when hidden. */
  target(): Box | null {
    if (this.pinned) {
      return this.pinned;
    }
    const slot = this.at ? this.slots[this.at] : undefined;
    if (!slot?.isConnected) {
      return null;
    }
    if (!slot.checkVisibility({ visibilityProperty: true })) {
      return null;
    }
    const box = boxOf(slot);
    return box.width > 0 && box.height > 0 ? box : null;
  }

  /** Writes its layer onto its box. Reads one box, writes only on change. */
  place(): void {
    const { el } = this;
    if (!el) {
      return;
    }
    const box = this.target();
    const hidden = box === null;
    if (el.hidden !== hidden) {
      el.hidden = hidden;
    }
    if (!box) {
      return;
    }
    const s = el.style;
    const set = (prop: "left" | "top" | "width" | "height", v: number) => {
      const px = `${v}px`;
      if (s[prop] !== px) {
        s[prop] = px;
      }
    };
    set("left", box.left);
    set("top", box.top);
    set("width", box.width);
    set("height", box.height);
    const panel = this.at === "panel" ? this.slots.panel : undefined;
    // Docked in a panel, its corners are the panel's where it stands in them.
    const radius = panel ? cornersIn(panel, box) : "";
    if (s.borderRadius !== radius) {
      s.borderRadius = radius;
    }
    el.toggleAttribute(
      "data-over-sheet",
      !!panel?.closest("[data-preview-sheet]")
    );
  }

  /**
   * The page draws its picture now and posts it (cawco:picture); resolves
   * once it has. Waited on while the page posts (core bounded.ts
   * `readWhileLive`: each message it posts a sign of its life), and ended
   * when it disconnects.
   */
  async picture(): Promise<void> {
    if (!this.connected) {
      throw new Error("the canvas page isn't connected to the hub");
    }
    const drawn = await readWhileLive(
      (_signal, alive) =>
        new Promise<void>((done, fail) => {
          const hearer = {
            alive,
            gone: () => {
              end();
              fail(new Gone("the canvas page"));
            },
          };
          const end = () => {
            this.#hearers.delete(hearer);
            if (this.pictured === settled) {
              this.pictured = null;
            }
          };
          const settled = () => {
            end();
            done();
          };
          this.#hearers.add(hearer);
          this.pictured = settled;
          this.post({ type: "cawco:picture" });
        })
    );
    if (drawn.kind === "unanswered") {
      this.pictured = null;
      throw new Error(
        drawn.reason === "dead"
          ? canvasWaitWords.pictureGone
          : canvasWaitWords.pictureQuiet(secondsOf(QUIET_MS))
      );
    }
  }
}

/** Every canvas on screen, by artifact id. */
export const stages = new SvelteMap<string, Stage>();

/** Holds the canvas's stage for `holder`, making it when none stands. */
export function holdStage(
  holder: symbol,
  instanceId: string,
  id: string,
  name: string
): Stage {
  let stage = stages.get(id);
  if (!stage) {
    stage = new Stage(instanceId, id, name);
    stages.set(id, stage);
  }
  stage.name = name;
  stage.holders.add(holder);
  return stage;
}

/** `holder` no longer shows it; the last to let go removes it. */
export function letGo(holder: symbol, id: string): void {
  const stage = stages.get(id);
  if (!stage) {
    return;
  }
  stage.holders.delete(holder);
  if (stage.holders.size === 0) {
    stage.dropped();
    stages.delete(id);
  }
}

/**
 * A canvas the panel gives back to the composer (Undock, or Done while
 * docked): the composer writing to its session takes it.
 */
export const handBack = $state<{
  ask: { instanceId: string; id: string; name: string; folded: boolean } | null;
}>({ ask: null });

/*
 * Placement. The frame loop runs while the page may be moving under a
 * stage, and stops `TAIL` ms after it last did.
 */
let until = 0;
let frame = 0;
let pressed = false;

function tick(now: number): void {
  for (const stage of stages.values()) {
    stage.place();
  }
  frame =
    pressed || now < until || pinnedAny() ? requestAnimationFrame(tick) : 0;
}

const pinnedAny = () => [...stages.values()].some((stage) => !!stage.pinned);

/** Keeps placing every stage for at least `ms`. */
export function watch(ms = TAIL): void {
  until = Math.max(until, performance.now() + ms);
  if (!frame && typeof requestAnimationFrame !== "undefined") {
    frame = requestAnimationFrame(tick);
  }
}

/** A slot's own size changing moves its stage too; none off the browser. */
export const slotSizes = typeof window === "undefined" ? null : slotObserver();

function slotObserver() {
  // biome-ignore lint/style/noRestrictedGlobals: writes nothing: it starts the placement loop (`watch`), which places every stage in the frames after
  return new ResizeObserver(() => watch());
}

/**
 * The page moving under a stage, followed: a transition or an animation
 * starting, a scroll, the pointer moving, pressed or let go, the window
 * resized. Each keeps placing every stage for a while. The stages' layer
 * starts it as it mounts (CanvasStages.svelte), once a page; importing this
 * module starts nothing, and until then a stage is placed only as it is
 * held and as its slot changes size. Returns its stop.
 */
export function startStages(): () => void {
  const moved = () => {
    if (stages.size > 0) {
      watch();
    }
  };
  const released = () => {
    pressed = false;
    moved();
  };
  const offs = [
    ...["transitionrun", "animationstart", "scroll", "pointermove"].map(
      (type) => on(document, type, moved, { capture: true, passive: true })
    ),
    on(
      document,
      "pointerdown",
      () => {
        pressed = true;
        moved();
      },
      { capture: true }
    ),
    on(document, "pointerup", released, { capture: true }),
    on(document, "pointercancel", released, { capture: true }),
    on(window, "resize", moved),
  ];
  return () => {
    for (const off of offs) {
      off();
    }
    pressed = false;
  };
}
