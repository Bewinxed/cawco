/**
 * A progressive blur, the app's one: what lies under a band goes out of focus
 * toward the band's edge, from sharp at its foot to `4px` at
 * the edge. The transcript's head under the tab strip draws it (HeadFade).
 *
 * It is one uniform blur, the edge's, laid over the whole band, and a mask
 * that ramps it in from the band's sharp foot to the edge on inOutCubic
 * (the stops 0, 3.2, 25.6, 74.4, 96.8%, jh3y's easing gradients); the mask
 * is applied after the filter, so the blur fades in rather than being cut
 * (joshwcomeau.com/css/backdrop-filter: "The masking algorithm happens after
 * the filters, in all browsers"). One backdrop filter, as a glass ground
 * draws: four stacked blurs, each masked to a slice, cost four filtered
 * layers on every head on the page for a ramp the one mask draws (the
 * owner's pin on the board's cost, 2026-11-30).
 *
 * Each layer must have the page behind it to blur: an ancestor that clips,
 * masks, filters or sits below full opacity is a backdrop root, and the
 * layers in it would have only each other. So each layer is cut, masked and
 * faded on its own.
 */

/** The blur under a title that stands over the rows in no glass (HeadFade `titled`): twice the edge's, so no word under it is read as one. */
export const TITLED_BLUR: Pick<BlurLayer, "share"> = { share: 2 };

/** One layer: its share of the edge's blur, and the slice of the band it keeps. */
export interface BlurLayer {
  /** Its blur, as a share of `4px`. */
  share: number;
  /** What the layer keeps, as `linear-gradient(to top, …)` stops. */
  slice: string;
}

export const PROGRESSIVE_BLUR: readonly BlurLayer[] = [
  {
    share: 1,
    slice:
      "transparent 0%, rgb(0 0 0 / 0.032) 3.2%, rgb(0 0 0 / 0.256) 25.6%, rgb(0 0 0 / 0.744) 74.4%, rgb(0 0 0 / 0.968) 96.8%, #000 100%",
  },
];

/** A layer's backdrop blur, off the edge's token. */
export const layerBlur = (layer: Pick<BlurLayer, "share">): string =>
  `blur(calc(var(--spacing) * ${layer.share}))`;

/** A layer's mask: its slice, the band's edge at its top. */
export const layerMask = (layer: BlurLayer): string =>
  `linear-gradient(to top, ${layer.slice})`;
