/**
 * What a framed preview (framed.ts) loads once the page holding it first asks
 * after one of its elements: the person comments over it, or a pin stands in
 * it. It reads its elements as the overlay reads a page's own (reading.ts),
 * and draws a mark's picture of them (picture.ts).
 */

import { answerAsks } from "./answers";
import { type FrameThere, startEmbeds } from "./embeds";
import { changesPage } from "./own-nodes";
import { cropPicture } from "./picture";
import {
  chainOf,
  contentAt,
  locate,
  nearestContent,
  readWith,
  remoteOf,
  selectorOf,
} from "./reading";

/** Answers each ask of the page holding this one from here on; `there` the frames of another origin that already said they are there. */
export function answersOf({
  pageHash,
  there,
}: {
  pageHash: string;
  there: FrameThere;
}): (event: MessageEvent) => void {
  const embeds = startEmbeds({
    changed: () => embeds.fit(),
    inUse: () => false,
    selectorOf,
    there,
    // framed.ts hears a hand on them itself.
    touched: () => undefined,
  });
  readWith({
    embeds,
    pageHash: () => pageHash,
    placed: () => undefined,
    sheet: () => false,
  });
  return answerAsks({
    at: contentAt,
    near: nearestContent,
    chain: chainOf,
    changes: changesPage,
    locate,
    // The box as this page's viewport has it, drawn from its page.
    picture: (box, undrawn) =>
      cropPicture(
        { x: box.x + scrollX, y: box.y + scrollY, w: box.w, h: box.h },
        undrawn
      ),
    read: remoteOf,
  });
}
