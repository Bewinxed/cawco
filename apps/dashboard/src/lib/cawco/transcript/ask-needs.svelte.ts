/**
 * What a card grown out of the composer can't do without, for its height
 * (theme.css `--spacing-ask-room`). The card stands at its share of the
 * composer's column, so the conversation stays in view over it, and what is
 * read scrolls in what its answer leaves; it passes that share only by what
 * is measured here, and never the most a card takes (`--pane-most`). In two
 * columns (theme.css `ask-columns`, `--spacing-ask-room-wide`) what is read
 * stands beside the answer, and each says its whole height.
 */
import {
  deliveringNow,
  deliverWithRoot,
  frameObserver,
} from "#lib/platform/frame-observer.js";
import { track } from "#lib/platform/track.js";
import { type AskNeeds, type AskParts, needsOf } from "./stack-floors";

/**
 * The needs of the card `parts` names, kept while it stands, as the lengths
 * its height is worked out from; none for a card with no height of its own
 * to keep (`parts` null). `on` reads what changes its height by itself, so
 * the card is measured in the frame that draws the change. `first`: what
 * the first paint measured it at before the page was drawn (first-measure.ts),
 * where the page hydrates its card: it starts there, so its first render
 * draws what was drawn, and measures the same.
 */
export function askNeeds(
  parts: () => AskParts | null,
  on: () => unknown,
  first?: AskNeeds
) {
  let needs = $state<AskNeeds | null>(first ?? null);
  $effect(() => {
    const standing = parts();
    if (!standing) {
      needs = null;
      return;
    }
    track(on());
    // Read inside the size observer's delivery, on the layout the frame
    // has just done: the first report in the frame the card mounts or
    // changes in, written there, and a resize written in the next frame.
    // Read in the effect and in the next frame's callbacks instead, each
    // reading laid the page out under the writes around it (the owner's
    // trace of the side pane beside a conversation, nightly 9611: 20ms and
    // 14ms forced layouts).
    const inFrame = !deliveringNow();
    let measured: AskNeeds | null = null;
    const take = () => {
      if (measured) {
        needs = measured;
        measured = null;
      }
    };
    const sizes = frameObserver(take, {
      read: () => {
        measured = needsOf(standing);
      },
      first: () => {
        if (!inFrame) {
          sizes.request();
          return;
        }
        return take;
      },
    });
    sizes.observe(standing.card);
    for (const part of [standing.through, standing.answer, standing.read]) {
      if (part) {
        sizes.observe(part);
      }
    }
    // What its first write resizes is delivered again in the same frame.
    if (inFrame) {
      deliverWithRoot();
    }
    return () => sizes.disconnect();
  });
  return {
    /** What its answer needs, as `--ask-answer`. */
    get answer(): string | undefined {
      return needs ? `${needs.answer}px` : undefined;
    },
    /** The least the card stands whole at, px: its question, one answer and its foot (`oneColumnFloor` in one column). */
    get floor(): number {
      return needs?.floor ?? 0;
    },
    /** What always shows of what scrolls, as `--ask-read`. */
    get read(): string | undefined {
      return needs ? `${needs.read}px` : undefined;
    },
  };
}
