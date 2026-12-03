import type { ViewerShot } from "./photoswipe";

/** One slide in an image view: a picture PhotoSwipe zooms out of its thumbnail, or a drawing (photoswipe.ts). */
export type LightboxShot = ViewerShot;

/**
 * What the lightbox shows: the pictures of one message, swiped between, or
 * one pasted document, read.
 */
export type LightboxView =
  | { kind: "image"; shots: LightboxShot[]; index: number }
  | {
      kind: "text";
      name: string;
      content: string;
      /** The DocThumb it opened from (`data-share`), which it flies out of and back into. */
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
