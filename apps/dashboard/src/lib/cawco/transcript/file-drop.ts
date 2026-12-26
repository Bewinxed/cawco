/**
 * Files dropped on a surface join the draft written there, as a pasted one
 * does: on a composer whole, its attachments with it, and on the whole card
 * of a thread that holds one, so a file let go beside the text line is taken
 * too. While one
 * is held over it the draft says so (`over`), and its composer draws where
 * the file will land. Text keeps the field's own drop.
 */

import type { Attachment } from "svelte/attachments";
import { on } from "svelte/events";
import { carriesFiles } from "../internal-drag";
import type { ComposerDraft } from "./composer-draft.svelte";

/** Whether a drag that left `node` for `event.relatedTarget` is still over it; WebKit names no target, so its point says. */
const stillOver = (node: HTMLElement, event: DragEvent): boolean => {
  if (event.relatedTarget instanceof Node) {
    return node.contains(event.relatedTarget);
  }
  const at = document.elementFromPoint(event.clientX, event.clientY);
  return at !== null && node.contains(at);
};

/** Takes files dropped on what it is attached to into `draft`. */
export const takesFiles =
  (draft: () => ComposerDraft): Attachment<HTMLElement> =>
  (node) => {
    /** A drag of files, not already taken by a surface inside this one. */
    const files = (event: DragEvent): DataTransfer | null =>
      !event.defaultPrevented && carriesFiles(event.dataTransfer)
        ? event.dataTransfer
        : null;
    const offs = [
      on(node, "dragover", (event) => {
        const data = files(event);
        if (data) {
          event.preventDefault();
          data.dropEffect = "copy";
          draft().over = true;
        }
      }),
      on(node, "dragleave", (event) => {
        if (!stillOver(node, event)) {
          draft().over = false;
        }
      }),
      on(node, "drop", (event) => {
        draft().over = false;
        // The window's guard has cancelled the browser's own drop already
        // (internal-drag `guardDrops`), so what is taken is told by the
        // event going no further.
        if (carriesFiles(event.dataTransfer)) {
          event.preventDefault();
          event.stopPropagation();
          draft().paste(event.dataTransfer);
        }
      }),
    ];
    return () => {
      draft().over = false;
      for (const off of offs) {
        off();
      }
    };
  };
