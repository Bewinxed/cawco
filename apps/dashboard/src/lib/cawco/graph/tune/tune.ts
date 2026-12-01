/**
 * Tune (tsk-618), as its shapes read it: the element he clicked on the
 * stage, each of its six values (padding, margin, gap, corner radius, font
 * size, colour) on its property's own steps, where each is set in source,
 * which widths a change covers, and the two scopes a change can take with
 * the reach each moves, or the reason it can't be written. The shapes'
 * fixtures stand at these records; the build answers them from the stage
 * host (the cascade probe and the trace, tsk-618's Decisions).
 */

/** The six values, one row each (padding split by axis, as Tailwind writes it). */
type TuneProp =
  "padX" | "padY" | "margin" | "gap" | "radius" | "size" | "colour";

/** One step of a property's scale: its token and what it draws. */
export interface Step {
  /** A colour: its CSS variable. */
  paint?: string;
  /** Spacing, radius and font size: px. */
  px?: number;
  token: string;
}

/** What a change moves: elements in this frame, on the graph's frames, and the files that draw them. */
export interface Reach {
  /** Where the write lands, `file:line`. */
  at: string;
  /** The files it moves beyond the stage, the first few by name. */
  elsewhere?: readonly string[];
  files: number;
  graph: number;
  here: number;
}

/** Why a scope can't be written, and what he can do instead. */
export interface Stop {
  /** The expression or line that stopped the trace, shown as code. */
  code?: string;
  /** What is offered in its place. */
  offer: "every" | "one" | "agent";
  why: string;
}

export type Scope = "one" | "every";

export interface TuneValue {
  /** Its step now; null while it is off the scale. */
  at: number | null;
  every: Reach | Stop;
  /** Its name on the row. */
  name: string;
  one: Reach | Stop | "same";
  prop: TuneProp;
  /** Off the scale: what it draws, as written ("8 px", `px-2`). */
  raw?: { said: string; code: string };
  scale: readonly Step[];
  /** Where it is set, `file:line`, with the class or rule there. */
  set: { at: string; code: string };
  /** The width band the value covers, said in words, and the base it moves from. */
  widths: string;
}

export interface TunedElement {
  /** What he clicked, as the product names it. */
  name: string;
  /** Its stamp: the line that draws it. */
  stamp: string;
  values: readonly TuneValue[];
}

/** The house spacing steps (theme.css `--spacing-space-*`), None first. */
export const SPACE: readonly Step[] = [
  { token: "none", px: 0 },
  { token: "space-1", px: 4 },
  { token: "space-2", px: 7 },
  { token: "space-3", px: 11 },
  { token: "space-4", px: 14 },
  { token: "space-5", px: 18 },
  { token: "space-6", px: 21 },
  { token: "space-7", px: 25 },
  { token: "space-8", px: 32 },
];

/** The radius tokens (theme.css `--radius-*`). */
const RADIUS: readonly Step[] = [
  { token: "none", px: 0 },
  { token: "hair", px: 2 },
  { token: "xs", px: 5 },
  { token: "well", px: 7 },
  { token: "sm", px: 8 },
  { token: "md", px: 10 },
  { token: "lg", px: 12 },
  { token: "modal", px: 18 },
];

/** The type roles (theme.css `--type-*`), by size. */
const TYPE: readonly Step[] = [
  { token: "meta", px: 12 },
  { token: "label", px: 13 },
  { token: "body", px: 14 },
  { token: "row", px: 16 },
  { token: "title", px: 20 },
];

/** The ink roles a text colour takes (theme.css `--color-ink-*`, brand ink). */
const INK: readonly Step[] = [
  { token: "ink-strong", paint: "var(--color-ink-strong)" },
  { token: "ink-row", paint: "var(--color-ink-row)" },
  { token: "ink-muted", paint: "var(--color-ink-muted)" },
  { token: "ink-subtle", paint: "var(--color-ink-subtle)" },
  { token: "brand-ink", paint: "var(--color-brand-ink)" },
];

/** The project's breakpoints, widest first (theme.css `--breakpoint-*`). */
const BREAKPOINTS = [1025, 900, 640] as const;

/**
 * The widths a change at `width` covers, for a value with no width variant
 * (tsk-618 story 8): from that width's breakpoint up; under the first, the
 * base, with the old value kept from the first breakpoint.
 */
export const widthsCovered = (width: number): string => {
  const from = BREAKPOINTS.find((one) => width >= one);
  return from === undefined ? "Under 640 px" : `${from} px and up`;
};

/** A step's figure as the row writes it. */
const stepSaid = (step: Step | undefined): string =>
  step?.px === undefined ? "" : `${step.px} px`;

const OPTION_ITEM = "option-group-item.svelte:63";
const CHIP_RECIPE = "chip/index.ts:69";
const TILES_CALL = "option-tiles.svelte:84";

/** The tile's padding and gap are set once, in the item's tiles branch: one scope, its reach every tile. */
const TILES_EVERYWHERE: Reach = {
  here: 4,
  graph: 8,
  files: 9,
  at: OPTION_ITEM,
  elsewhere: ["RepoGit.svelte", "TasksEnter.svelte", "MemberSetup.svelte"],
};
/** A class at the tiles' own call, merged over the chip's recipe: every option tile, never a chip. */
const AT_TILES_CALL: Reach = {
  here: 4,
  graph: 8,
  files: 6,
  at: TILES_CALL,
  elsewhere: ["RepoGit.svelte", "AccountColumn.svelte", "TasksEnter.svelte"],
};
/** The chip's recipe: every option chip, tile, setting chip and tray chip. */
const CHIP_EVERYWHERE: Reach = {
  here: 4,
  graph: 8,
  files: 31,
  at: CHIP_RECIPE,
  elsewhere: ["NewSessionForm.svelte", "ChoiceChip.svelte", "SkillChip.svelte"],
};

/**
 * The option tile "Separate branch" in Where code goes, as the trace reads
 * it: its padding in the item's tiles branch, its radius, type and ink in
 * the chip recipe it wears.
 */
export const OPTION_TILE: TunedElement = {
  name: "Option tile",
  stamp: TILES_CALL,
  values: [
    {
      prop: "padX",
      name: "Padding across",
      scale: SPACE,
      at: 3,
      set: { at: OPTION_ITEM, code: "px-space-3" },
      widths: "every",
      one: "same",
      every: TILES_EVERYWHERE,
    },
    {
      prop: "padY",
      name: "Padding down",
      scale: SPACE,
      at: 2,
      set: { at: OPTION_ITEM, code: "py-space-2" },
      widths: "every",
      one: "same",
      every: TILES_EVERYWHERE,
    },
    {
      prop: "margin",
      name: "Margin",
      scale: SPACE,
      at: 0,
      set: { at: TILES_CALL, code: "" },
      widths: "every",
      one: AT_TILES_CALL,
      every: {
        why: "Nothing sets this margin, so there is no shared value to change.",
        offer: "one",
      },
    },
    {
      prop: "gap",
      name: "Gap",
      scale: SPACE,
      at: 0,
      set: { at: OPTION_ITEM, code: "gap-0" },
      widths: "every",
      one: "same",
      every: TILES_EVERYWHERE,
    },
    {
      prop: "radius",
      name: "Corner radius",
      scale: RADIUS,
      at: 4,
      set: { at: CHIP_RECIPE, code: "rounded-sm" },
      widths: "every",
      one: AT_TILES_CALL,
      every: CHIP_EVERYWHERE,
    },
    {
      prop: "size",
      name: "Font size",
      scale: TYPE,
      at: 1,
      set: { at: CHIP_RECIPE, code: "type-label" },
      widths: "every",
      one: AT_TILES_CALL,
      every: CHIP_EVERYWHERE,
    },
    {
      prop: "colour",
      name: "Colour",
      scale: INK,
      at: 0,
      set: { at: CHIP_RECIPE, code: "text-ink-strong" },
      widths: "every",
      one: AT_TILES_CALL,
      every: CHIP_EVERYWHERE,
    },
  ],
};

const BUTTON_XS = "button/button.svelte:51";
const BUTTON_BASE = "button/button.svelte:13";
const TRY_AGAIN_CALL = "RowFault.svelte:172";
/** A class at Retry change's own call, merged over the button's recipe. */
const AT_TRY_AGAIN: Reach = { here: 1, graph: 1, files: 1, at: TRY_AGAIN_CALL };
/** The extra-small button's size: every one in the product. */
const XS_EVERYWHERE: Reach = {
  here: 1,
  graph: 1,
  files: 112,
  at: BUTTON_XS,
  elsewhere: ["RowFault.svelte", "CopyButton.svelte", "PinCard.svelte"],
};
/** The button's base: every button in the product. */
const BUTTON_EVERYWHERE: Reach = {
  here: 1,
  graph: 1,
  files: 386,
  at: BUTTON_BASE,
  elsewhere: ["Composer.svelte", "SessionPane.svelte", "TaskBoard.svelte"],
};

/**
 * Retry change under a refused pick (RowFault), the kit's extra-small ghost
 * button: its padding across is `px-2`, 8 px, on Tailwind's base scale and
 * off the house steps (tsk-618 story 5).
 */
export const TRY_AGAIN: TunedElement = {
  name: "Button “Retry change”",
  stamp: TRY_AGAIN_CALL,
  values: [
    {
      prop: "padX",
      name: "Padding across",
      scale: SPACE,
      at: null,
      raw: { said: "8 px", code: "px-2" },
      set: { at: BUTTON_XS, code: "px-2" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: XS_EVERYWHERE,
    },
    {
      prop: "padY",
      name: "Padding down",
      scale: SPACE,
      at: 0,
      set: { at: BUTTON_XS, code: "h-6" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: XS_EVERYWHERE,
    },
    {
      prop: "margin",
      name: "Margin",
      scale: SPACE,
      at: 0,
      set: { at: TRY_AGAIN_CALL, code: "" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: {
        why: "Nothing sets this margin, so there is no shared value to change.",
        offer: "one",
      },
    },
    {
      prop: "gap",
      name: "Gap",
      scale: SPACE,
      at: 1,
      set: { at: BUTTON_XS, code: "[--btn-gap:var(--spacing-space-1)]" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: XS_EVERYWHERE,
    },
    {
      prop: "radius",
      name: "Corner radius",
      scale: RADIUS,
      at: 5,
      set: { at: BUTTON_BASE, code: "rounded-md" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: BUTTON_EVERYWHERE,
    },
    {
      prop: "size",
      name: "Font size",
      scale: TYPE,
      at: 1,
      set: { at: BUTTON_XS, code: "type-label" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: XS_EVERYWHERE,
    },
    {
      prop: "colour",
      name: "Colour",
      scale: INK,
      at: 0,
      set: { at: BUTTON_BASE, code: "text-ink-strong" },
      widths: "every",
      one: AT_TRY_AGAIN,
      every: BUTTON_EVERYWHERE,
    },
  ],
};

/** The situations no press reaches: which value the trace can't write. */
export type Blocked = "none" | "computed" | "unmerged";

/** An element as the trace reads it in `blocked`'s situation. */
export const traced = (
  element: TunedElement,
  blocked: Blocked
): TunedElement => {
  if (blocked === "none") {
    return element;
  }
  return {
    ...element,
    values: element.values.map((value) => {
      if (blocked === "computed" && value.prop === "padX") {
        const code = ["px-$", "{pad}"].join("");
        const stop: Stop = {
          why: "Built in code, so it can't be written here",
          code: `${code}  ${value.set.at}`,
          offer: "agent",
        };
        return {
          ...value,
          set: { ...value.set, code },
          one: stop,
          every: stop,
        };
      }
      if (blocked === "unmerged" && value.prop === "radius") {
        return {
          ...value,
          one: {
            why: "Keeps its own corner beside one passed in, so this use can't differ",
            offer: "every",
          },
        };
      }
      return value;
    }),
  };
};

/** A scope's reach, or the reason it can't be written. */
export const isStop = (scope: Reach | Stop | "same"): scope is Stop =>
  typeof scope === "object" && "why" in scope;

/** The reach a change at `scope` moves, or the stop: "same" reads as every use, the one place it is set. */
export const reachOf = (value: TuneValue, scope: Scope): Reach | Stop =>
  scope === "one" && value.one !== "same" ? value.one : value.every;

/** His changes, by row: the step he moved each to. */
export type Tuned = Partial<Record<TuneProp, number>>;

/** A change he made on one element, as the review lists it. */
export interface Change {
  element: string;
  scope: Scope;
  /** The line that draws the element. */
  stamp: string;
  to: number;
  value: TuneValue;
}

/** The changes on one element: each row he moved off the drawing's value. */
export const changedOf = (element: TunedElement, tuned: Tuned): TuneValue[] =>
  element.values.filter(
    (value) => tuned[value.prop] !== undefined && tuned[value.prop] !== value.at
  );

/** A step said as its token and figure: "space-3, 11 px". */
export const stepWords = (value: TuneValue, at: number | null): string => {
  if (at === null) {
    return value.raw ? `${value.raw.code}, ${value.raw.said}` : "";
  }
  const step = value.scale[at];
  return step?.px === undefined
    ? (step?.token ?? "")
    : `${step.token}, ${stepSaid(step)}`;
};

/** A file's extension. */
const EXTENSION = /\.[a-z]+$/u;
/** A file's name as the reach says it: its stem. */
const stemOf = (file: string): string => file.replace(EXTENSION, "");

/**
 * What a reach moves beyond the stage, in words: "also RepoGit,
 * TasksEnter, MemberSetup and 5 more files"; nothing where it moves only
 * the stage's own file.
 */
export const beyondSaid = (reach: Reach): string | null => {
  const names = (reach.elsewhere ?? []).map(stemOf);
  const others = reach.files - 1;
  if (others <= 0 || names.length === 0) {
    return null;
  }
  const rest = others - names.length;
  return rest > 0
    ? `Also ${names.join(", ")} +${rest}`
    : `Also ${names.join(", ")}`;
};
