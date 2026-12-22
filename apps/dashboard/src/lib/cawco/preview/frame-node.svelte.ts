/**
 * The pane's iframe, made by hand in the box it stands in: the one an
 * artifact's own tab started from its HTML (tab-ahead.ts), moved in as it
 * runs, else a new one. Its attributes follow the pane's, whichever it is.
 */

import { untrack } from "svelte";
import type { Attachment } from "svelte/attachments";
import { moveInto } from "#lib/platform/move-node.js";
import type { PreviewFrame } from "./preview-frame.svelte";

/** Each attribute's value: true stands with none, false is left out. */
type Attributes = Record<string, boolean | string> & { src: string };

/** What a frame made ahead still has to tell the pane, once the pane holds it. */
const replayed = (heard: readonly MessageEvent[]): void => {
  for (const { data, origin, source } of heard) {
    dispatchEvent(new MessageEvent("message", { data, origin, source }));
  }
};

/** Stands `frame`'s iframe in the box it is attached to, with `attributes`. */
export const frameNode =
  (frame: PreviewFrame, attributes: () => Attributes): Attachment =>
  (box) => {
    const ahead = untrack(() => frame.takeAhead(attributes().src));
    const node = ahead?.node ?? document.createElement("iframe");
    node.addEventListener("load", frame.loadedHere);
    // As `src` is set the frame loads what it names: an address it already holds is left.
    let src = ahead?.src ?? null;
    $effect.pre(() => {
      const { src: to, ...rest } = attributes();
      for (const [name, value] of Object.entries(rest)) {
        if (value === false) {
          node.removeAttribute(name);
        } else {
          node.setAttribute(name, value === true ? "" : value);
        }
      }
      if (to !== src) {
        src = to;
        node.src = to;
      }
    });
    node.style.cssText = "";
    moveInto(box, node);
    untrack(() => {
      frame.iframe = node;
      frame.made();
      if (ahead) {
        if (ahead.loaded) {
          frame.loadedHere();
        }
        replayed(ahead.heard);
      }
    });
    return () => node.remove();
  };
