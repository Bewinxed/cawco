/**
 * The pane's frame, one no other window reaches (platform/lone-frame.svelte.ts):
 * the one an artifact's own tab started from its HTML (tab-ahead.ts), moved
 * in as it runs, else a new one. Its attributes follow the pane's, whichever
 * it is.
 */

import type { Attachment } from "svelte/attachments";
import {
  type LoneFrameAttributes,
  loneFrame,
} from "#lib/platform/lone-frame.svelte.js";
import type { PreviewFrame } from "./preview-frame.svelte";

/** What a page said before the pane held its frame, said again: its window is the event's own, since Firefox makes none whose `source` is a page of another process. */
class SaidAgain extends MessageEvent<unknown> {
  readonly #from: MessageEventSource | null;

  constructor({ data, origin, source }: MessageEvent) {
    super("message", { data, origin });
    this.#from = source;
  }

  override get source(): MessageEventSource | null {
    return this.#from;
  }
}

/** What a frame made ahead still has to tell the pane, once the pane holds it. */
const replayed = (heard: readonly MessageEvent[]): void => {
  for (const event of heard) {
    dispatchEvent(new SaidAgain(event));
  }
};

/** Stands `frame`'s iframe in the box it is attached to, with `attributes`. */
export const frameNode = (
  frame: PreviewFrame,
  attributes: () => LoneFrameAttributes
): Attachment => {
  let taken: ReturnType<PreviewFrame["takeAhead"]>;
  return loneFrame(attributes, {
    ahead: (src) => {
      taken = frame.takeAhead(src);
      return taken;
    },
    loaded: () => frame.loadedHere(),
    made: (node, again) => {
      frame.iframe = node;
      frame.made(again);
      const ahead = taken;
      taken = undefined;
      if (ahead) {
        if (ahead.loaded) {
          frame.loadedHere();
        }
        replayed(ahead.heard);
      }
    },
  });
};
