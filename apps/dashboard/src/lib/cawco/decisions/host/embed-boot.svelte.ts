/**
 * One frame of a decision page's Preview from its place in the page's queue
 * to the day it stands or says why it can't: a whole screen's
 * (Preview.svelte) and a build's drawing's (StoryFrame.svelte) alike. Its
 * turn among the page's frames (embed-turns.ts), the address it loads once
 * that starts, whether its box has stood in the view, how long it may take,
 * and why this browser doesn't reach its origin.
 */

import { detach } from "@cawco/core/detach";
import {
  askHubReach,
  PREVIEW_REACH_PATH,
  type PreviewWays,
  probePreview,
  unreachedOf,
} from "@cawco/core/preview/reach";
import { decisionsWords } from "@cawco/core/words/decisions";
import {
  previewsNeedWords,
  previewUnreachedWords,
} from "@cawco/core/words/preview-reach";
import { dur } from "#lib/platform/motion/curves.svelte.js";
import { track } from "#lib/platform/track.js";
import {
  FrameAgain,
  type Kept,
  MACHINE_SILENT_MS,
} from "../../preview/frame-again.svelte";
import type { Down } from "../../preview/frame-down";
import { type EmbedTurn, embedTurn, scrollerOf } from "./embed-turns.js";

/**
 * Why a frame can't stand: its origin unreached, in the shared classifier's
 * words (core `previewUnreachedWords`); the proxy's own page in it, naming
 * the hop that didn't answer (`cawco:down`), drawn as every frame draws it
 * (FrameDown); or its own failure, one line (`decisionsWords.previewFailed`):
 * the page's own why, or a draw that never came ({@link DRAW_MS}).
 */
export type EmbedFault =
  | { cause: string; kind: "unreached" }
  | ({ kind: "down" } & Down)
  | { kind: "failed"; line: string };

/** The kit's image edge (theme.css `image-edge`), drawn inside the box of what a Preview shows. */
export const IMAGE_EDGE = "outline-1 -outline-offset-1 outline-image-edge";

/**
 * The look of a frame that isn't shown yet: too faint to see, never at no
 * opacity. Chromium draws nothing of a layer at `opacity: 0`, so a
 * cross-origin frame under one had every frame it submitted go undrawn, and
 * past three of those its display compositor sends it one animation frame a
 * second (viz `CompositorFrameSinkSupport::ShouldSendBeginFrame`,
 * `ThrottleUndrawnFrames`): whatever in it waited on `requestAnimationFrame`
 * waited that second. Traced on 2026-12-22: a Preview's frames came at 115
 * ms and next at 1,115.
 */
export const UNSHOWN = "opacity-1";

/**
 * How long a frame may take to draw what it frames, once it has loaded and
 * its box has stood in the view, before its Preview says it didn't. Our
 * call: past any page's evaluation, short of a wait nobody reads as loading.
 */
export const DRAW_MS = 30_000;

/**
 * How long a frame has to say anything before its origin is probed, to word
 * why it hasn't: the frame's own load is the probe, and nothing waits on this
 * one. The brief's "about 2 s" (tsk-396).
 */
const PROBE_AFTER_MS = 2000;

/** Calls `came` once `place` comes into its scroller's view. */
export const onceInView = (place: Element, came: () => void) => {
  const comes = new IntersectionObserver(
    (entries) => {
      if (entries.some((one) => one.isIntersecting)) {
        came();
        comes.disconnect();
      }
    },
    { root: scrollerOf(place) }
  );
  comes.observe(place);
  return () => comes.disconnect();
};

export interface EmbedBooting {
  /** The address its frame loads, or why it can't have one, in plain words; null while neither is known. Read as text, so media taken again that leave it as it was leave its frame loaded. */
  address: () => { at: string } | { why: string } | null;
  /** A whole screen's frame, which boots alone (embed-turns.ts). */
  alone: boolean;
  /** What it says once {@link DRAW_MS} has passed with nothing drawn. */
  late: () => string;
  /** Read to start its clock again: its page is still arriving. */
  moves?: () => unknown;
  /** Where its picture stands on the page. */
  place: () => Element | null | undefined;
  /** It draws what it frames. */
  shown: () => boolean;
}

/** One frame's boot, for as long as the component that makes it stands. */
export class EmbedBoot {
  /** Each Try again asks its origin again from the start. */
  #attempt = $state(0);
  #failed = $state<EmbedFault | null>(null);
  /** The wait has outlasted `--duration-loop` (DESIGN.md, The Real Wait Rule): a failure may show. */
  #slow = $state(false);
  /** Its page has said anything at all: its origin answered. */
  #spoke = $state(false);
  #turn: EmbedTurn | undefined;
  #ways: PreviewWays | null = null;
  /** Its way back by itself, from what kept its page from being served. */
  readonly #again: FrameAgain;

  /** The frame it loads now: its address, on its turn, and which boot of it this is; null until its turn comes. */
  now = $state<{ at: string; boot: number } | null>(null);
  /** The address it last booted at: another is another page's. */
  #asked: string | null = null;
  /** Which boot this is: each new address and each Try again is one, whether its turn has come or not. */
  boot = $state(0);
  /** The frame of this boot has loaded its document. */
  loaded = $state(false);
  /** Its box has stood in the view: a browser gives a cross-origin frame off it no rendering steps, so its clock runs from then. */
  seen = $state(false);
  /** Where it stands among the page's boots. */
  turn = $state<"waiting" | "booting" | "booted">("waiting");

  constructor(ask: EmbedBooting) {
    const asked = $derived(ask.address());
    const at = $derived(asked && "at" in asked ? asked.at : null);
    const why = $derived(asked && "why" in asked ? asked.why : null);

    // Every frame of the page takes its place among its boots, the one in view first (embed-turns.ts).
    $effect(() => {
      const address = at;
      const fault = why;
      if (address !== this.#asked) {
        this.#asked = address;
        this.#again.afresh();
      }
      track(this.#attempt);
      this.now = null;
      this.loaded = false;
      this.#spoke = false;
      this.#failed = null;
      boots += 1;
      this.boot = boots;
      if (fault !== null) {
        this.fail(fault);
        return;
      }
      if (address === null) {
        return;
      }
      const boot = boots;
      let gone = false;
      this.turn = "waiting";
      this.#turn = embedTurn(
        ask.place,
        () => {
          if (!gone) {
            this.turn = "booting";
            this.now = { at: address, boot };
          }
        },
        ask.alone
      );
      return () => {
        gone = true;
        this.#turn?.done();
        this.#turn = undefined;
      };
    });

    $effect(() => {
      const place = ask.place();
      if (place && !this.seen) {
        return onceInView(place, () => {
          this.seen = true;
        });
      }
    });

    $effect(() => {
      track(this.#attempt);
      this.#slow = false;
      const after = setTimeout(() => {
        this.#slow = true;
      }, dur("--duration-loop"));
      return () => clearTimeout(after);
    });

    $effect(() => {
      track(ask.moves?.());
      if (!this.awaited || ask.shown() || this.#failed) {
        return;
      }
      const late = setTimeout(() => this.fail(ask.late()), DRAW_MS);
      return () => clearTimeout(late);
    });

    this.#again = new FrameAgain({
      awaits: () =>
        this.seen && !(this.#spoke || this.loaded || this.#failed)
          ? this.now
          : null,
      hop: () => this.#kept,
      load: (elsewhere) => {
        if (elsewhere) {
          // Its view's media taken again, its address where it is served now among them.
          dispatchEvent(
            new CustomEvent("cawco:revision", { cancelable: true })
          );
        }
        this.#attempt += 1;
      },
      origin: () => (at === null ? null : new URL(at).origin),
      seen: () => this.seen,
      silentMs: () => (ask.alone ? MACHINE_SILENT_MS : undefined),
      stands: () => ask.shown(),
    });

    // Loaded again as often as it is, and still nothing of it: said as a draw that never came.
    $effect(() => {
      if (this.#again.silent && !this.#again.coming) {
        this.fail(ask.late());
      }
    });

    // Loading and silent for PROBE_AFTER_MS of standing in the view: its
    // origin is probed, and one this browser doesn't reach says why in its
    // place. Off the view a frame is silent by design, so its silence there
    // says nothing of its origin and its time there never counts.
    $effect(() => {
      const loading = this.now;
      const place = ask.place();
      if (!(loading && place)) {
        return;
      }
      let gone = false;
      let late: ReturnType<typeof setTimeout> | undefined;
      const inView = new IntersectionObserver(
        (entries) => {
          clearTimeout(late);
          if (entries.at(-1)?.isIntersecting) {
            late = setTimeout(() => {
              const settled = () => gone || this.#answered();
              if (!settled()) {
                detach(
                  this.#probe(new URL(loading.at), settled),
                  "a preview's origin probed"
                );
              }
            }, PROBE_AFTER_MS);
          }
        },
        { root: scrollerOf(place) }
      );
      inView.observe(place);
      return () => {
        gone = true;
        inView.disconnect();
        clearTimeout(late);
      };
    });
  }

  /** Its draw's clock runs: its frame loaded, its box in the view. */
  get awaited(): boolean {
    return this.seen && this.loaded;
  }

  /** Why this boot can't stand, once the grace is over: inside it the wait shows nothing of its own. */
  get #over(): EmbedFault | null {
    return this.#slow && !this.#again.coming ? this.#failed : null;
  }

  /** This boot is over, and its frame with it: what is wrong stands in its place. */
  get stopped(): boolean {
    return this.#over !== null;
  }

  /** What is wrong, drawn over its place: this boot's fault, or a server still down as its page boots again by itself. */
  get fault(): EmbedFault | null {
    if (this.#over) {
      return this.#over;
    }
    const { byItself, down } = this.#again;
    return byItself && down ? { kind: "down", ...down } : null;
  }

  /** What keeps its page from being served, which may come back; null for a fault of its own. */
  get #kept(): Kept | null {
    const failed = this.#failed;
    if (failed?.kind === "down") {
      return failed;
    }
    return failed?.kind === "unreached" ? { down: "unreached" } : null;
  }

  /** It can't stand, whether its grace is over or not. */
  get failed(): boolean {
    return this.#failed !== null;
  }

  /** Try again. */
  again(): void {
    this.#again.afresh();
    this.#attempt += 1;
  }

  /** Its page said something: its origin answered, so no probe words a failure to reach it. */
  heard(): void {
    this.#spoke = true;
  }

  /** Its page has said anything at all. */
  #answered(): boolean {
    return this.#spoke;
  }

  /** It has drawn: the page's next frame may boot. */
  booted(): void {
    this.turn = "booted";
    this.#turn?.done();
  }

  /** It can't stand, for `why` (plain words, after "This preview didn't load:"). */
  fail(why: string): void {
    this.#fault({ kind: "failed", line: decisionsWords.previewFailed(why) });
  }

  /** The proxy's own page stands in its frame: nothing serves it. */
  down(down: Down): void {
    this.#fault({ kind: "down", ...down });
  }

  /** Its wait ends, and its turn with it. */
  #fault(fault: EmbedFault): void {
    this.#failed = fault;
    this.#turn?.done();
  }

  /** What previews need from this browser: a host-mode name stands on another host than this page's; a port on this one. */
  #need(at: URL): string {
    return at.hostname === location.hostname
      ? previewsNeedWords({
          byHost: false,
          hostname: at.hostname,
          ports: this.#ways?.ports ?? null,
          hostMode: this.#ways?.hostMode ?? false,
        })
      : previewsNeedWords({ byHost: true, host: at.host });
  }

  /** Why this browser doesn't reach origin `at`, said in the frame's place; nothing where it does, or once the page has spoken. */
  async #probe(at: URL, gone: () => boolean): Promise<void> {
    const hubReach = (origin: string) =>
      askHubReach(
        `${PREVIEW_REACH_PATH}?origin=${encodeURIComponent(origin)}`,
        (heard) => {
          this.#ways = heard;
        }
      );
    const why = unreachedOf(await probePreview(at.origin, hubReach));
    // Its server down or still starting is the origin reached: the proxy's page in the frame says that hop (`cawco:down`).
    if (gone() || !why || why.cause === "down" || why.cause === "status") {
      return;
    }
    if (!this.#ways) {
      // An answered probe never asked the hub, whose answer names how its previews are reached: asked once, for the words' fix.
      await hubReach(at.origin);
    }
    if (!gone()) {
      this.#fault({
        kind: "unreached",
        cause: previewUnreachedWords(at.host, why, this.#need(at)),
      });
    }
  }
}

/** How many boots this page has had: each frame's is told apart by it. */
let boots = 0;
