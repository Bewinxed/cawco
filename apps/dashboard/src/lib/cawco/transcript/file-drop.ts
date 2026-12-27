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
    /**
     * The draft that says a file is held over it: it is told the file has
     * left even where `draft` answers with another one by then, or with none,
     * as it does once the composer that held it closes.
     */
    let over: ComposerDraft | null = null;
    const left = (): void => {
      if (over) {
        over.over = false;
        over = null;
      }
    };
    const offs = [
      on(node, "dragover", (event) => {
        const data = files(event);
        if (data) {
          event.preventDefault();
          data.dropEffect = "copy";
          const into = draft();
          if (over !== into) {
            left();
          }
          over = into;
          into.over = true;
        }
      }),
      on(node, "dragleave", (event) => {
        if (!stillOver(node, event)) {
          left();
        }
      }),
      on(node, "drop", (event) => {
        left();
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
      left();
      for (const off of offs) {
        off();
      }
    };
  };
