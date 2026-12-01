import { tv } from "#lib/utils.js";

/**
 * The edge alone (theme.css's edge rule: its ring, and the shadow of where
 * the piece stands) for a piece filled with what it shows, whose ground is
 * its own: a colour's thumb or swatch, a slider's knob, a QR code on its
 * white, a pin's mark, a step's number, a row or tile held under the
 * pointer, a pane in flight. A card, a well or a panel is `Elevated` or
 * `Well`, which draw their ground with their edge.
 *
 * `rise`: where it stands. `flat` lies on the surface (its ring alone),
 * `sunk` is cut into it (a slider's track), `flow` stands a step off it (a
 * knob, a swatch), `float` floats over the page (a pin's mark, anything
 * held up under the pointer: lifting a piece changes its shadow alone).
 * Written as a class while the piece's state holds it there, or in script on
 * a node it lifts (`classList`). `layer: "under"` draws a float on
 * `::before`, for a piece that fades its shadow in and out on that layer's
 * opacity.
 */
export const edgeVariants = tv({
  variants: {
    rise: {
      flat: "edge-flat",
      sunk: "edge-sunk",
      flow: "edge-flow",
      float: "",
    },
    layer: { self: "", under: "" },
  },
  compoundVariants: [
    { rise: "float", layer: "self", class: "edge-float" },
    { rise: "float", layer: "under", class: "before:edge-float" },
  ],
  defaultVariants: { rise: "float", layer: "self" },
});
