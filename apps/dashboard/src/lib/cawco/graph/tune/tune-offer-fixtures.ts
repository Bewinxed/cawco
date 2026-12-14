/**
 * A rail session row as the page answers its click, for the agent offer's
 * looks (the TuneOffer states files, tune-offers.ts): the row's link
 * (SessionRow.svelte) whose box is set inside the project's
 * `session-row-row` utility (design.css), shaped as plan v3 section 2
 * splits it. Its padding is written on This line (a class on the row's own
 * tag) and goes to the agent at Every use (the shared utility); its corner
 * and its fill, which the rail's selection draws under it, go to the agent
 * at both; its text colour and the rest are written at both. A source the
 * agent edits carries `agent` in its plan: the face and the marks read the
 * offer from it, and the bench draws and keeps it as any other.
 */
import type {
  TuneReach,
  TuneReached,
  TuneSelection,
  TuneStep,
} from "@cawco/core/stage-tune";
import {
  FILL,
  INK,
  part,
  RADIUS,
  SPACING,
  source,
  surfaceProps,
  TYPE,
  writes,
} from "./tune-fixtures";

/** The row's own tag. */
const ROW = "src/lib/cawco/SessionRow.svelte:583";
/** The utility every session row's link wears. */
const UTILITY = "src/design.css:3929";
/** Every list that draws session rows, beyond the rail on the drawing. */
const BEYOND = [
  "src/lib/cawco/home/RecentList.svelte",
  "src/lib/cawco/OlderRows.svelte",
];
const HERE = { here: 1, graph: 1 };
const EVERY = { here: 9, graph: 9, beyond: BEYOND };

/** A source whose edit goes to the agent. */
const agent = (one: TuneReached): TuneReached => ({
  ...one,
  plan: JSON.stringify({ at: one.at, agent: true }),
});

/** Whether a source's plan hands its edit to the agent. */
export const byAgent = (plan: string): boolean => {
  try {
    const read: unknown = JSON.parse(plan);
    return typeof read === "object" && read !== null && "agent" in read;
  } catch {
    return false;
  }
};

const line = (steps: TuneStep[]): TuneReach => writes(source(ROW, steps, HERE));
const every = (steps: TuneStep[]): TuneReach =>
  writes(source(UTILITY, steps, EVERY));
const lineByAgent = (steps: TuneStep[]): TuneReach =>
  writes(agent(source(ROW, steps, HERE)));
const everyByAgent = (steps: TuneStep[]): TuneReach =>
  writes(agent(source(UTILITY, steps, EVERY)));

/** The rail's open session row, as the page answers its click. */
export function sessionRow(id: string, name: string): TuneSelection {
  const fill = surfaceProps(
    (steps) => ({ line: line(steps), every: every(steps) }),
    {
      bg: { set: "bg-transparent", step: null, value: "transparent" },
      borderWidth: { set: "border-0", value: "0px" },
      borderColor: {
        set: "border-ui-2",
        step: "--color-ui-2",
        value: "var(--color-ui-2)",
      },
      outlineWidth: { set: "outline-0", value: "0px" },
      outlineColor: {
        set: "outline-accent",
        step: "--color-accent",
        value: "var(--color-accent)",
      },
      shadow: { set: "shadow-none", step: null, value: "none" },
    }
  ).map((read) =>
    read.property === "background-color"
      ? {
          ...read,
          parts: read.parts.map((one) => ({
            ...one,
            scopes: { line: lineByAgent(FILL), every: everyByAgent(FILL) },
          })),
        }
      : read
  );
  return {
    id,
    ladder: { parent: true, child: true },
    name,
    at: ROW,
    properties: [
      {
        property: "padding",
        steps: SPACING,
        parts: [
          part(
            "x",
            ["left", "right"],
            "pl-space-2 pr-space-2",
            "8px",
            "--spacing-space-2",
            { line: line(SPACING), every: everyByAgent(SPACING) }
          ),
          part("y", ["top", "bottom"], "py-0", "0px", null, {
            line: line(SPACING),
            every: everyByAgent(SPACING),
          }),
        ],
      },
      {
        property: "margin",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["top", "right", "bottom", "left"],
            "*, ::file-selector-button",
            "0px",
            null,
            { line: line(SPACING), every: every(SPACING) },
            "0"
          ),
        ],
      },
      {
        property: "gap",
        steps: SPACING,
        parts: [
          part(
            "all",
            ["row", "column"],
            "gap-space-2",
            "8px",
            "--spacing-space-2",
            { line: line(SPACING), every: every(SPACING) }
          ),
        ],
      },
      {
        property: "radius",
        steps: RADIUS,
        parts: [
          part(
            "all",
            ["top-left", "top-right", "bottom-right", "bottom-left"],
            "rounded-inherit",
            "8px",
            "--radius-sm",
            { line: lineByAgent(RADIUS), every: everyByAgent(RADIUS) }
          ),
        ],
      },
      {
        property: "font-size",
        steps: TYPE,
        parts: [
          part("all", ["all"], "text-base", "14px", "--text-base", {
            line: line(TYPE),
            every: every(TYPE),
          }),
        ],
      },
      {
        property: "color",
        steps: INK,
        parts: [
          part(
            "all",
            ["all"],
            "text-inherit",
            "var(--color-tx)",
            "--color-tx",
            {
              line: line(INK),
              every: every(INK),
            }
          ),
        ],
      },
      ...fill,
    ],
  };
}
