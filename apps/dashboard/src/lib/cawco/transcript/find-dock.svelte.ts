/**
 * The conversation's find on the composer's pill: while it stands open, its
 * field is on the pill's top and its places over it; closed, the caret goes
 * back to the message.
 *
 * The find line is built with the composer and kept in the pill (Composer's
 * `data-slot="find"`): away (`data-away`), it stands out of the pill's flow
 * and unseen; opened, it takes its place on the pill's top. It unfolds as
 * `unfold` drew it (motion/fold), the same curve, length and look, with
 * nothing laid out frame by frame: the pill is laid out once, its head drawn
 * rising by its cut (motion/grow-cut, the pill's `cut`), and the line
 * carried up from under the field into its place, its foot cut as the gap
 * under it opens and its words fading in. Closed, it stands out of the
 * pill's flow where it is (`data-folding`), the pill held at its height
 * while its head comes down over the line, which is carried down, cut and
 * faded out the same way back, and is away once that has run. With less
 * motion it fades in place, in the pill's flow until it has faded out. A
 * key's action lands at once (motion/keyed).
 */
import { untrack } from "svelte";
import { animate } from "#lib/platform/motion/animate.js";
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type { GrowCut } from "#lib/platform/motion/grow-cut.js";
import type { ConversationFind } from "../find/conversation-find.svelte";

export interface FindDockParts {
  /** The drawing of the pill's height changes (motion/grow-cut), shared with the field's lines. */
  cut: () => GrowCut;
  field: () => HTMLDivElement | null;
  /** The conversation's find; none where the composer writes to no conversation. */
  find: () => ConversationFind | undefined;
}

/**
 * How much of how far the line is drawn below its place its foot is cut,
 * read as it stands in the pill's flow: its height's share of its height
 * and the gap under it, so its foot comes up with the gap as the gap opens,
 * as `unfold` grew the row and its gap together.
 */
function footOf(row: HTMLElement): ReadonlyMap<HTMLElement, number> {
  const gap =
    Number.parseFloat(
      row.parentElement ? getComputedStyle(row.parentElement).rowGap : ""
    ) || 0;
  const height = row.offsetHeight;
  return new Map([[row, height + gap > 0 ? height / (height + gap) : 1]]);
}

export class FindDock {
  readonly #parts: FindDockParts;
  /** Find stands open on this composer's conversation: its field is on the pill's top. */
  readonly finding = $derived.by(() => !!this.#parts.find()?.open);
  /** The find line's height on the pill: with the places' over it (the stack's card), what the transcript's foot grows by while find stands. */
  findLineH = $state(0);
  /**
   * The find line is on its way out of the pill: carried down under the
   * pill's head, out of its flow (`cut`), or fading in its flow with less
   * motion (`fade`).
   */
  leaving = $state<"cut" | "fade" | null>(null);
  /** The find line is away: out of the pill's flow, unseen and skipped (motion/rest `holdSkipped`). */
  readonly away = $derived(!this.finding && this.leaving === null);
  /** The find line's row in the pill. */
  row: HTMLElement | null = null;
  /** Its fade in or out, on the pill's run. */
  #fade: Animation | null = null;

  constructor(parts: FindDockParts) {
    this.#parts = parts;
    // Find closed: the caret goes back to the message, as it was left.
    let messageAsked = untrack(() => parts.find()?.messageAsked ?? 0);
    $effect(() => {
      const asked = parts.find()?.messageAsked ?? 0;
      if (asked !== messageAsked) {
        messageAsked = asked;
        untrack(() => parts.field()?.focus());
      }
    });

    // Find standing on the composer as it mounts stands at once.
    let shown = untrack(() => this.finding);
    /** The change read before the flush writes it, and what draws it once written. */
    let begun: {
      drawn: (() => Animation | null) | null;
      opacity: number;
      ms: number;
      easing: string;
    } | null = null;
    // Before the flush writes the line in or out of the pill: where
    // everything stands now (grow-cut `begin`).
    $effect.pre(() => {
      const { finding } = this;
      untrack(() => {
        const { row } = this;
        if (finding === shown || !row) {
          return;
        }
        const opacity = this.#fade
          ? Number(getComputedStyle(row).opacity)
          : Number(!finding);
        this.#fade?.cancel();
        this.#fade = null;
        if (!motionOk.current) {
          begun = {
            drawn: null,
            opacity,
            ms: dur("--duration-fast"),
            easing: "linear",
          };
          this.leaving = finding ? null : "fade";
          return;
        }
        const ms = dur("--duration-slow");
        const easing = ease("--ease-out");
        begun = {
          drawn: parts
            .cut()
            .begin({ clock: { ms, easing }, clip: () => footOf(row) }),
          opacity,
          ms,
          easing,
        };
        this.leaving = finding ? null : "cut";
      });
    });
    // Written: the change drawn, the line fading with it.
    $effect(() => {
      const { finding } = this;
      untrack(() => {
        const { row } = this;
        const change = begun;
        begun = null;
        if (finding === shown || !(row && change)) {
          return;
        }
        shown = finding;
        const run = change.drawn?.() ?? null;
        const fade = animate(
          row,
          [{ opacity: change.opacity }, { opacity: Number(finding) }],
          { duration: change.ms, easing: change.easing, fill: "forwards" }
        );
        if (run?.startTime !== null && run?.startTime !== undefined) {
          fade.startTime = run.startTime;
        }
        this.#fade = fade;
        fade.finished.then(
          () => {
            if (this.#fade !== fade) {
              return;
            }
            this.#fade = null;
            fade.cancel();
            if (!this.finding) {
              this.leaving = null;
            }
          },
          () => undefined
        );
      });
    });
  }
}
