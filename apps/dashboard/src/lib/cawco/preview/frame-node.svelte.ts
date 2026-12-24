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

/** What a frame made ahead still has to tell the pane, once the pane holds it. */
const replayed = (heard: readonly MessageEvent[]): void => {
  for (const { data, origin, source } of heard) {
    dispatchEvent(new MessageEvent("message", { data, origin, source }));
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
