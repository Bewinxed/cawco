import type { FileSource } from "../files/viewer/file-viewer";
import type { ViewerShot } from "./photoswipe";

/** One slide in an image view: a picture PhotoSwipe zooms out of its thumbnail, or a drawing (photoswipe.ts). */
export type LightboxShot = ViewerShot;

/**
 * What the lightbox shows: the pictures of one message, swiped between, one
 * pasted document, read, or one file that no page of its own holds (a
 * conversation's attachment, a file in a session's workspace), drawn as what
 * it is.
 */
export type LightboxView =
  | { kind: "image"; shots: LightboxShot[]; index: number }
  | {
      kind: "text";
      name: string;
      content: string;
      /** The DocThumb it opened from (`data-share`), which it flies out of and back into. */
      share?: string;
    }
  | {
      kind: "file";
      /** Its path, or its name. */
      path: string;
      source: FileSource;
      share?: string;
    };

let current = $state<LightboxView | null>(null);

export const lightbox = {
  get current() {
    return current;
  },
  open(view: LightboxView) {
    current = view;
  },
  close() {
    current = null;
  },
};
