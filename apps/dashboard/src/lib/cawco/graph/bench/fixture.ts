/**
 * The dials the Controls face draws, one of each kind, as an agent puts
 * them on the routine form for its design run's pages: each sets an arg
 * (a dial sets a story arg alone; a value the person tunes is Tune's). The
 * form reads `attempted`, which has every blank field show its error; the
 * others stand for the kinds a component's args take.
 */
import type { GraphDial } from "../dials";

export const ROUTINE_DIALS: GraphDial[] = [
  {
    kind: "number",
    name: "radius",
    label: "Corner radius",
    min: 0,
    max: 20,
    step: 1,
    unit: "px",
    target: { arg: "radius" },
  },
  {
    kind: "select",
    name: "height",
    label: "Field height",
    options: ["30px", "36px", "44px"],
    target: { arg: "height" },
  },
  {
    kind: "color",
    name: "fill",
    label: "Field colour",
    target: { arg: "fill" },
  },
  {
    kind: "toggle",
    name: "attempted",
    label: "Show field errors",
    target: { arg: "attempted" },
  },
];

/** The same dials under the agent's headings (a panel's folders). */
export const ROUTINE_DIALS_GROUPED: GraphDial[] = ROUTINE_DIALS.map((dial) => ({
  ...dial,
  group: dial.kind === "color" || dial.kind === "toggle" ? "Look" : "Shape",
}));

/** Each one's value as the page reads it off the drawing. */
export const ROUTINE_WRITTEN = {
  radius: 10,
  height: "36px",
  fill: "oklch(0.995 0.004 85)",
  attempted: false,
};
