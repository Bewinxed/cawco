/**
 * The conversation's find on the composer's pill: while it stands open, its
 * field is on the pill's top and its places over it; closed, the caret goes
 * back to the message.
 *
 * The find line is built with the composer and kept in the pill (Composer's
 * `data-slot="find"`): away (`data-away`), it stands out of the pill's flow
 * and unseen; opened, it takes its place on the pill's top. It unfolds as
 * `Unfold` draws a row (ui/collapsible), the same curve, length and look, with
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
import { dur, ease, motionOk } from "#lib/platform/motion/curves.svelte.js";
import type { GrowCut } from "#lib/platform/motion/grow-cut.js";
import { styleRan } from "#lib/platform/motion/style-ran.js";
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
 * as `Unfold` grows a row and its gap together.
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
    /** The change read before the flush writes it, drawn once written. */
    let cut: (() => Animation | null) | null = null;
    // Before the flush writes the line in or out of the pill: where
    // everything stands now (grow-cut `begin`). The line itself fades by its
    // own style (`data-finding`), on the same clock.
    $effect.pre(() => {
      const { finding } = this;
      untrack(() => {
        const { row } = this;
        if (finding === shown || !row) {
          return;
        }
        if (motionOk.current) {
          const clock = {
            ms: dur("--duration-slow"),
            easing: ease("--ease-out"),
          };
          cut = parts.cut().begin({ clock, clip: () => footOf(row) });
          this.leaving = finding ? null : "cut";
        } else {
          this.leaving = finding ? null : "fade";
        }
      });
    });
    // Written: the change drawn, and the line put away once it has faded.
    $effect(() => {
      const { finding } = this;
      return untrack(() => {
        const { row } = this;
        const drawn = cut;
        cut = null;
        if (finding === shown || !row) {
          return;
        }
        shown = finding;
        drawn?.();
        if (finding) {
          return;
        }
        styleRan(row).then(() => {
          if (!this.finding) {
            this.leaving = null;
          }
        });
      });
    });
  }
}
