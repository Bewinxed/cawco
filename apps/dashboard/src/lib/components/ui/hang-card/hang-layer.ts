/**
 * The layer a hanging card stands in, given by whatever draws the card's
 * screen: the Shell's (as wide as the window, on the floating layer), or a
 * states frame's (its own box). Its width is the window's, which HangCard's
 * frame rules read (`max-phone`, `100vw`: a states frame is a window of its
 * own width), and it says its height as `--shell-h`: the window's `100dvh`
 * in the Shell, the frame's own height in a frame. The room a card is placed in is the layer's box (`room`), never
 * the window. A unique selector each, so a canvas's frames each keep their
 * own.
 */
export interface HangLayer {
  /** The attribute value that marks the layer's element (`data-hang-layer`). */
  readonly id: string;
  /** The room a card is placed in: the layer's box, on the screen. */
  room: () => DOMRect;
}

/** The layer marked `data-hang-layer={id}`. */
export function hangLayer(id: string): HangLayer {
  const to = `[data-hang-layer="${id}"]`;
  const layer: HangLayer = {
    id,
    room: () => {
      const element = document.querySelector(to);
      if (!element) {
        throw new Error(`The hang layer ${to} is not drawn.`);
      }
      return element.getBoundingClientRect();
    },
  };
  return layer;
}
