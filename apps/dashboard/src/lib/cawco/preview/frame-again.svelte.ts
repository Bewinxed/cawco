/**
 * A frame's own way back from a page nothing served, with no press: the
 * proxy's down page (frame-down.ts), an origin that wasn't reached, or a load
 * whose page never said a word. One rule for every frame of a preview origin
 * (the pane's, the Decisions tab's, a reply's block's, a decision page's
 * Previews and Canvases, a canvas's stage).
 *
 * - A hop that comes back by itself once what didn't answer does: its
 *   origin's ping is asked on a backoff while the frame is on screen, and the
 *   page loads again once it answers.
 * - `closed`: the origin serves something else by now, or nothing. Nothing
 *   there comes back, so the page is loaded where the hub says it is served
 *   now, a few times, and only then said to be closed: one deleted, or one
 *   its session closed, is told so each time and stands so, until a press.
 * - `silent`: the browser drew no page (a connection cut or refused, a frame
 *   refused): loaded again the same few times, once its origin answers. Heard
 *   by the page's silence alone, never waited for from its load: WebKit says
 *   no `load` of a frame whose load failed, nor does Firefox of one cut short
 *   (measured on WebKit 27.2 and Firefox 162), and a frame that waited for one
 *   stood on its loading drawing for good.
 *
 * `gone`, whose version can't be cut again, and `error` and `crashed`, whose
 * server answers and whose page is what is broken, come back by no load.
 *
 * A server down for good is loaded for again and again, each load starting
 * it once more: what its frame said of it stands meanwhile
 * ({@link FrameAgain.down}), until the page does or a person presses.
 */
import { type BackoffPolicy, backoffStep } from "@cawco/core/backoff";
import type { PreviewDown } from "@cawco/core/preview/protocol";
import { previewHeld, probePreview } from "@cawco/core/preview/reach";
import { untrack } from "svelte";
import { track } from "#lib/platform/track.js";
import { pageVisible } from "../page-visible.svelte";
import type { Down } from "./frame-down";

/**
 * A down page's origin, probed again while the frame is on screen: from 2 s,
 * doubling to 30 s, for as long as it is down: its words say the page loads
 * once it answers. Our calls.
 */
const DOWN_PROBES: BackoffPolicy = {
  firstMs: 2000,
  mostMs: 30_000,
  giveUp: {
    never:
      "the down cover says the page loads by itself once it answers; one ping per 30 s while the frame is on screen bounds it",
  },
};
/** A closed page's loads: three, over about three seconds. Our calls. */
const CLOSED_LOADS: BackoffPolicy = {
  firstMs: 500,
  mostMs: 2000,
  giveUp: { afterTries: 4 },
};
/** A silent page's: three as well, each waited on for its first word, and the first no sooner than a page a busy machine is slow to run would say one. Our calls. */
const SILENT_LOADS: BackoffPolicy = {
  firstMs: 4000,
  mostMs: 8000,
  giveUp: { afterTries: 4 },
};

/** Whether the hub reaches the origin only words a failure, and none is said here. */
const unasked = (): Promise<null> => Promise.resolve(null);

/** What keeps a frame's page from standing there. */
export type FrameHop = PreviewDown | "silent" | "unreached";

/** The proxy's word on a hop that didn't answer, or what the frame found itself. */
export type Kept = Down | { down: "silent" | "unreached" };

const POLICY: Record<FrameHop, BackoffPolicy | null> = {
  server: DOWN_PROBES,
  machine: DOWN_PROBES,
  hub: DOWN_PROBES,
  workspace: DOWN_PROBES,
  reach: DOWN_PROBES,
  unreached: DOWN_PROBES,
  silent: SILENT_LOADS,
  closed: CLOSED_LOADS,
  gone: null,
  error: null,
  crashed: null,
};

/** How long a page has for its first word before it counts as {@link FrameHop} `silent`, ms: every page the hub serves says one within a second, a busy machine's a few after. Our call. */
const SILENT_AFTER_MS = 10_000;
/** The same of a page a machine serves, whose server may be waking or compiling. Our call. */
export const MACHINE_SILENT_MS = 30_000;

export interface FrameAgainDeps {
  /** The load its frame waits on a first word of, another each time it loads; null once its page spoke, or with no frame of it to be seen. */
  readonly awaits: () => unknown;
  /** What keeps the page from standing now; null while nothing does. */
  readonly hop: () => Kept | null;
  /** Loads the page again; `elsewhere`, where the hub says it is served now. */
  readonly load: (elsewhere: boolean) => void;
  /** The origin its frame loads from; null while it has none. */
  readonly origin: () => string | null;
  /** The frame is on screen, in a tab in view or not: only a page being looked at is asked for. */
  readonly seen: () => boolean;
  /** How long a load may say nothing, ms; {@link SILENT_AFTER_MS} where it isn't said. */
  readonly silentMs?: () => number | undefined;
  /** Its page stands: the tries start over. */
  readonly stands: () => boolean;
}

export class FrameAgain {
  /** The tries in a row, across the loads: a hop that stays down is asked ever less often. */
  #tries = $state(0);
  /** Each one asks the origin again: a probe that failed, waiting out its backoff. */
  #probe = $state(0);

  /** Told closed, or told nothing, and loading again: its page is on its way as far as anyone knows, so its frame waits as for any load and says neither. */
  readonly coming: boolean = $derived.by(() => {
    const hop = this.#hop;
    return (
      (hop === "closed" || hop === "silent") && this.#next?.kind === "wait"
    );
  });

  readonly #deps: FrameAgainDeps;

  /** Its load said nothing for as long as one may. */
  silent = $state(false);

  readonly #hop = $derived.by(
    (): FrameHop | null =>
      this.#deps.hop()?.down ?? (this.silent ? "silent" : null)
  );

  /** The load on its way, or the last one, is made here, with no press; the page standing, a press and another page end it. */
  byItself = $state(false);

  /** What the proxy last said of a server that is down, while its page is loaded for again by itself. */
  #server = $state.raw<Down | null>(null);

  /** The hop its frame draws as down: what the proxy's page names now, or a server still down as far as anyone knows, its page loading again by itself. */
  readonly down = $derived.by((): Down | null => {
    if (this.#hop === null || this.coming) {
      return this.byItself && !this.#deps.stands() ? this.#server : null;
    }
    const kept = this.#deps.hop();
    return kept && "why" in kept ? kept : null;
  });

  /** What the next try waits; null while nothing keeps the page, or what does comes back by no load. */
  readonly #next = $derived.by(() => {
    const hop = this.#hop;
    const policy = hop && POLICY[hop];
    return policy ? backoffStep(policy, this.#tries + 1, 0, 0) : null;
  });

  constructor(deps: FrameAgainDeps) {
    this.#deps = deps;
    $effect.pre(() => {
      const { down } = this;
      this.#server = down?.down === "server" ? down : null;
    });
    $effect(() => {
      const awaited = deps.awaits();
      untrack(() => {
        this.silent = false;
      });
      if (awaited === null || awaited === undefined) {
        return;
      }
      const waited = setTimeout(
        () => {
          this.silent = true;
        },
        untrack(() => deps.silentMs?.()) ?? SILENT_AFTER_MS
      );
      return () => clearTimeout(waited);
    });
    $effect(() => {
      const hop = this.#hop;
      const origin = deps.origin();
      track(this.#probe);
      const step = untrack(() => this.#next);
      if (!(
        hop &&
        origin &&
        step?.kind === "wait" &&
        pageVisible.current &&
        deps.seen()
      )) {
        return;
      }
      let live = true;
      const tried = (answers: boolean) => {
        if (!live) {
          return;
        }
        this.#tries += 1;
        if (answers) {
          this.byItself = true;
          deps.load(hop === "closed");
        } else {
          this.#probe += 1;
        }
      };
      const timer = setTimeout(() => {
        // Asked of the origin first, but for a closed one, whose ping answers for whatever stands there.
        if (hop === "closed") {
          tried(true);
          return;
        }
        probePreview(origin, unasked).then(async (failed) => {
          // Its server still makes the page: it is on its way, however long that takes.
          if (
            failed === null &&
            hop === "silent" &&
            (await previewHeld(origin))
          ) {
            if (live) {
              this.#probe += 1;
            }
            return;
          }
          tried(failed === null);
        });
      }, step.ms);
      return () => {
        live = false;
        clearTimeout(timer);
      };
    });
    $effect(() => {
      if (deps.stands()) {
        this.#tries = 0;
        this.byItself = false;
      }
    });
  }

  /** A press, or another page: the load it makes is on its way like a first one. */
  afresh(): void {
    this.byItself = false;
  }
}
