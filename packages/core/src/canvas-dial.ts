/**
 * The dials an agent declares on a component artifact's canvas, and their
 * reader: what its canvas address's spec carries (stage.ts `CanvasSpec`)
 * and what the design graph tells its stage page with each turn
 * (stage-graph.ts `StageDials`). Read without a schema library, as
 * stage.ts reads its address: the canvas page carries no validator.
 */
import { isRecord } from "./is-record";
import { withoutUndefined } from "./without-undefined";

/**
 * A property dial an agent declares on a canvas: a story arg the mounted
 * component takes as a prop, re-rendered through `update`, for a value the
 * person tunes along a bounded range. A product state is a story and a
 * choice a direction; a CSS value (a padding, a corner) is his to set with
 * Tune (core stage-tune.ts). `text` sets a line of
 * words; `action` is a button whose press sets its arg to the count of
 * presses so far, so a story replays on it; `group` is the heading it
 * stands under in the design graph's Dials face.
 */
export interface CanvasDial {
  group?: string;
  kind: "number" | "color" | "select" | "toggle" | "text" | "action";
  label?: string;
  max?: number;
  min?: number;
  name: string;
  options?: string[];
  step?: number;
  target: { arg: string };
  unit?: string;
}

const textOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
const numberOf = (value: unknown): number | undefined =>
  typeof value === "number" ? value : undefined;
const textsOf = (value: unknown): string[] | undefined =>
  Array.isArray(value) && value.every((one) => typeof one === "string")
    ? value
    : undefined;
const DIAL_KINDS: readonly CanvasDial["kind"][] = [
  "number",
  "color",
  "select",
  "toggle",
  "text",
  "action",
];

const dialOf = (value: unknown): CanvasDial | undefined => {
  if (!isRecord(value)) {
    return;
  }
  const kind = DIAL_KINDS.find((one) => one === value.kind);
  const name = textOf(value.name);
  const target = isRecord(value.target) ? value.target : undefined;
  const arg = textOf(target?.arg);
  if (!(kind && name && arg)) {
    return;
  }
  return {
    kind,
    name,
    target: { arg },
    ...withoutUndefined({
      group: textOf(value.group),
      label: textOf(value.label),
      max: numberOf(value.max),
      min: numberOf(value.min),
      options: textsOf(value.options),
      step: numberOf(value.step),
      unit: textOf(value.unit),
    }),
  };
};

/** A list of {@link CanvasDial}s as JSON carried it, read back: each that is a dial; undefined when it is no list. */
export const canvasDialsOf = (value: unknown): CanvasDial[] | undefined =>
  Array.isArray(value) ? value.flatMap((one) => dialOf(one) ?? []) : undefined;
