/**
 * How the panel's head stands over a page in a frame: the colour its row is
 * drawn in, and where the frame stands under it. The page says what is at its
 * top (`cawco:page-head`, overlay page-head.ts); nothing here reaches into it.
 *
 * A page that pads its own top for the head (an agent's page, a decision page,
 * a design's stage) has its frame run to the card's top, and its content
 * passes beneath the head as it scrolls. An app on a preview is never given
 * room inside it (the owner, 2026-12-08), so its frame gives the room instead,
 * as a browser's window does under its toolbar: at rest it stands below the
 * head, as tall as what is left, so an app as tall as its window is whole; and
 * once a mouse or a trackpad scrolls the app, the frame moves up beneath the
 * head and is the card's whole height. It stays below for an app whose own bar
 * holds its window's top, which the head would lie on, and for one that
 * scrolls inside itself.
 *
 * On a touch screen the frame stands below the head and never moves: WebKit on
 * iOS ends a finger's scroll of a frame that is moved and resized under it,
 * and the finger has to lift and drag again. Moved once the finger is off, the
 * next finger lands while it is still moving.
 */
import type { Scheme } from "@cawco/core/stage";
import { untrack } from "svelte";
import { MediaQuery } from "svelte/reactivity";

/** The lightness, OKLab, past which dark ink reads better on a colour than light ink does: where the two contrast alike (WCAG 2.2 relative luminance 0.179). */
const LIGHT_FROM = 0.57;
/** How many heads' heights a page scrolls, at least, before its frame moves beneath the head: the move takes one of them, and with none left the page would come back to its top by itself. */
const RUNS_LEAST = 2;
/** A finger can scroll the page: a touch screen is among the pointers, a laptop's beside its trackpad too. */
const fingers = new MediaQuery("(any-pointer: coarse)");

/** What the page last said of its top. */
interface PageTop {
  away: boolean;
  /** The load that said it. */
  frame: string | null;
  ground: string;
  light: number;
}

/** The page under the head, as the head draws itself over it (SideSurface `page`). */
export interface HeadPage {
  /** The page's colour at its top. */
  ground: string;
  scheme: Scheme;
  /** What the page scrolled lies under the head. */
  under: boolean;
}

interface PageHeadDeps {
  /** The page is an app on a preview, whose frame gives the head its room. */
  below: () => boolean;
  /** The frame's current load. */
  frame: () => string | null;
  /** The head's height over the well, px; null with none. */
  headRoom: () => number | null;
}

export class PageHead {
  readonly #deps: PageHeadDeps;
  #said = $state.raw<PageTop | null>(null);
  #raised = $state(false);

  /** What the page in the frame now said of its top: nothing before it has. */
  readonly #top = $derived.by(() =>
    this.#said && this.#said.frame === this.#deps.frame() ? this.#said : null
  );

  /** The frame stands below the head: an app's, until it is scrolled up beneath it. */
  readonly below = $derived.by(() => this.#deps.below());
  /** That frame, moved up beneath the head: never where a finger can be on it. */
  readonly raised = $derived.by(
    () => this.below && !fingers.current && this.#raised && this.#top !== null
  );

  /** How much of the frame's top the head covers, px. */
  readonly covers = $derived.by(() =>
    this.below && !this.raised ? 0 : (this.#deps.headRoom() ?? 0)
  );

  readonly page = $derived.by((): HeadPage | null =>
    this.#top
      ? {
          ground: this.#top.ground,
          scheme: this.#top.light >= LIGHT_FROM ? "light" : "dark",
          under: this.below ? this.raised : this.#top.away,
        }
      : null
  );

  constructor(deps: PageHeadDeps) {
    this.#deps = deps;
  }

  /** `cawco:page-head`. */
  heard(message: Record<string, unknown>): void {
    const { away, ground, light, pinned, runs } = message;
    if (
      typeof ground !== "string" ||
      !CSS.supports("background-color", ground) ||
      typeof light !== "number" ||
      typeof runs !== "number"
    ) {
      return;
    }
    untrack(() => {
      const room = this.#deps.headRoom() ?? 0;
      this.#raised =
        away === true &&
        pinned !== true &&
        (this.raised || runs >= RUNS_LEAST * room);
      this.#said = {
        away: away === true,
        frame: this.#deps.frame(),
        ground,
        light,
      };
    });
  }
}
