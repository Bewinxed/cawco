/**
 * TUNE: AN ELEMENT'S SPACING, CORNER, TYPE SIZE AND COLOUR, TUNED BY
 * CLICKING IT (tsk-618's spec, its engine tsk-630). The seam between three
 * parts, each in its own process:
 *
 * - the page (the preview overlay, preview overlay tune.ts), on a design
 *   graph's stage or on a preview of a running app: it asks the browser's
 *   own cascade which declaration gives the clicked element each value,
 *   resolves the steps on the element, keeps the index of elements by the
 *   line that draws them, and draws a step live;
 * - the stage host (stage-host tune/), in the workspace with the project's
 *   own toolchain: it traces a declaration to the place in source that sets
 *   it, names the steps, and writes a kept change;
 * - the panel (the design graph's Controls face), which shows what the page
 *   answers and keeps what the person chose.
 *
 * The panel and the page speak by messages across the frame, on the path
 * the design graph's other asks take (stage-graph.ts): the panel's `post`,
 * the overlay's relay, and back. Every ask carries `ask`, a counter the
 * panel owns; every answer echoes it (a click's selection carries 0).
 *
 * The page reaches the host through the hub on its own origin
 * ({@link TUNE_TRACE_ACTION} beside the artifact's doc), whichever surface
 * it is on. A keep goes the way Save goes: the panel to the hub's sheet
 * route, the hub to the workspace's daemon, the daemon to the stage host
 * (a {@link TuneKeep} as one variant of core stage.ts `SheetWrite`), and
 * the session working there is told what was written.
 *
 * Only steps are ever written. A step is a token, a custom property the
 * design system declares (`--spacing-space-3`), or, where the design system
 * declares none (a Tailwind v3 theme), a name in that shape with the value
 * the design system gives it (`--spacing-4`, `1rem`); a keep names a step by
 * its token, and the host writes only a token on the property's scale, the
 * scale it reads itself. A value off the steps (`px-2`, `13px`) can be read
 * and moved onto a step; nothing writes one.
 */

import {
  array,
  boolean,
  type GenericSchema,
  type InferOutput,
  literal,
  nullable,
  number,
  object,
  optional,
  picklist,
  record,
  safeParse,
  string,
  tuple,
  tupleWithRest,
  union,
} from "valibot";
import { topLevel } from "./css-compare";
import { FLOWS, type Flow } from "./flow";
import { baseOf } from "./tailwind-class";
import { editedText, placedEdits } from "./tune-edits";

/** The twelve properties Tune moves (spatial on canvas + typography and surface in the floating card). */
export const TUNE_PROPERTIES = [
  "padding",
  "margin",
  "gap",
  "radius",
  "font-size",
  "color",
  "background-color",
  "border-width",
  "border-color",
  "outline-width",
  "outline-color",
  "box-shadow",
] as const;
export type TuneProperty = (typeof TUNE_PROPERTIES)[number];

/** Whether a Tune property holds a CSS colour value. */
export const isColorProperty = (property: TuneProperty): boolean =>
  property === "color" ||
  property === "background-color" ||
  property === "border-color" ||
  property === "outline-color";

/** Each property's sides: the physical longhands it is made of, in the order CSS writes them. */
export const TUNE_SIDES = {
  padding: ["top", "right", "bottom", "left"],
  margin: ["top", "right", "bottom", "left"],
  gap: ["row", "column"],
  radius: ["top-left", "top-right", "bottom-right", "bottom-left"],
  "font-size": ["all"],
  color: ["all"],
  "background-color": ["all"],
  "border-width": ["top", "right", "bottom", "left"],
  "border-color": ["top", "right", "bottom", "left"],
  "outline-width": ["all"],
  "outline-color": ["all"],
  "box-shadow": ["all"],
} as const satisfies Record<TuneProperty, readonly string[]>;

/** Every side any property has. */
const TUNE_SIDE_NAMES = [
  "top",
  "right",
  "bottom",
  "left",
  "row",
  "column",
  "top-left",
  "top-right",
  "bottom-right",
  "bottom-left",
  "all",
] as const;
export type TuneSide = (typeof TUNE_SIDE_NAMES)[number];

/** A side's physical longhand: `padding-top`, `row-gap`, `border-top-left-radius`, `border-top-width`, `font-size`, `color`. */
export const longhandOf = (property: TuneProperty, side: TuneSide): string => {
  if (property === "gap") {
    return `${side}-gap`;
  }
  if (property === "radius") {
    return `border-${side}-radius`;
  }
  if (property === "border-width") {
    return side === "all" ? "border-top-width" : `border-${side}-width`;
  }
  if (property === "border-color") {
    return side === "all" ? "border-top-color" : `border-${side}-color`;
  }
  return side === "all" ? property : `${property}-${side}`;
};

/**
 * The fields the Controls face shows a property in (the pitch's face:
 * padding across and down, one field for margin, gap, radius, size,
 * colour, fill, border width/colour, outline width/colour, and shadow),
 * each its sides.
 */
export const TUNE_FIELDS = {
  padding: [
    { field: "x", sides: ["left", "right"] },
    { field: "y", sides: ["top", "bottom"] },
  ],
  margin: [{ field: "all", sides: ["top", "right", "bottom", "left"] }],
  gap: [{ field: "all", sides: ["row", "column"] }],
  radius: [
    {
      field: "all",
      sides: ["top-left", "top-right", "bottom-right", "bottom-left"],
    },
  ],
  "font-size": [{ field: "all", sides: ["all"] }],
  color: [{ field: "all", sides: ["all"] }],
  "background-color": [{ field: "all", sides: ["all"] }],
  "border-width": [{ field: "all", sides: ["top", "right", "bottom", "left"] }],
  "border-color": [{ field: "all", sides: ["top", "right", "bottom", "left"] }],
  "outline-width": [{ field: "all", sides: ["all"] }],
  "outline-color": [{ field: "all", sides: ["all"] }],
  "box-shadow": [{ field: "all", sides: ["all"] }],
} as const satisfies Record<
  TuneProperty,
  readonly { field: string; sides: readonly TuneSide[] }[]
>;

/** The families of steps: spacing is padding's, margin's and gap's; border-width is border's and outline's. */
const TUNE_SCALES = [
  "spacing",
  "radius",
  "font-size",
  "color",
  "border-width",
  "shadow",
] as const;
export type TuneScale = (typeof TUNE_SCALES)[number];

/**
 * The steps each scale moves through, as a project's design manifest lists
 * them (`design/manifest.json`'s `tune`): each scale's tokens, by their
 * custom property's name, in the order the design system ranks them. A scale
 * the manifest leaves out takes its Tailwind theme namespace.
 */
export type TuneScales = Partial<Record<TuneScale, string[]>>;

const CUSTOM_PROPERTY = /^--[\w-]+$/u;

/** A manifest's `tune`, read: its scales, or why it is no list of steps. */
export function tuneScalesOf(
  value: unknown
): { scales: TuneScales } | { problem: string } {
  const problem = {
    problem:
      'manifest.json\'s "tune" lists each scale\'s steps: an object from "spacing", "radius", "font-size", "color", "border-width" or "shadow" to its tokens, each a custom property\'s name, like { "radius": ["--radius-sm", "--radius-md"] }.',
  };
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return problem;
  }
  const scales: TuneScales = {};
  for (const [scale, tokens] of Object.entries(value)) {
    const named = TUNE_SCALES.find((one) => one === scale);
    if (
      !(named && Array.isArray(tokens)) ||
      tokens.length === 0 ||
      !tokens.every(
        (one) => typeof one === "string" && CUSTOM_PROPERTY.test(one)
      )
    ) {
      return problem;
    }
    scales[named] = tokens as string[];
  }
  return { scales };
}

/** The scale a property moves through. */
export const SCALE_OF: Record<TuneProperty, TuneScale> = {
  padding: "spacing",
  margin: "spacing",
  gap: "spacing",
  radius: "radius",
  "font-size": "font-size",
  color: "color",
  "background-color": "color",
  "border-width": "border-width",
  "border-color": "color",
  "outline-width": "border-width",
  "outline-color": "color",
  "box-shadow": "shadow",
};

/**
 * Who a change moves: the line that draws the element (every element that
 * line draws, the pitch's "This line"), or every use of the place the value
 * is set (a class in a variants file, a rule, a token's declaration).
 */
export const TUNE_SCOPES = ["line", "every"] as const;
export type TuneScope = (typeof TUNE_SCOPES)[number];

/** Where an element is written: its file (as its dev build names it), line and column, 1-based. */
const STAMP = object({ file: string(), line: number(), column: number() });
export type TuneStamp = InferOutput<typeof STAMP>;

/** A stamp as one key: `file:line:column`. */
export const stampKey = (stamp: TuneStamp): string =>
  `${stamp.file}:${stamp.line}:${stamp.column}`;

const PACKAGES = "node_modules/";

/**
 * The package a file stands in: the folder after its last `node_modules/`
 * (`@base-ui/react` of `…/node_modules/@base-ui/react/internals/x.mjs`,
 * `torph` of a store's `…/node_modules/.bun/torph@0.2.0/node_modules/torph/…`);
 * null for a file of the project. A package's file is no element's place:
 * every element it draws stands there.
 */
export function packageOf(file: string): string | null {
  const at = file.lastIndexOf(PACKAGES);
  if (at < 0) {
    return null;
  }
  const [first = "", second = ""] = file.slice(at + PACKAGES.length).split("/");
  if (first.startsWith("@") && second) {
    return `${first}/${second}`;
  }
  return first || null;
}

/* --- What the page asks the host: the evidence the cascade gave ------- */

/**
 * The declaration that sets a value, as the page's cascade found it:
 * - `rule`: a style rule in a sheet. `sheet` is the file its sheet names
 *   (Vite's `data-vite-dev-id`, or a link's address), null for one CawCo
 *   cannot place; `selector` the rule's own selector as the page has it,
 *   `nested` the selectors of the style rules it is nested in, outermost
 *   first; `conditions` the group rules around it, outermost first, each
 *   as written (`@layer utilities`, `@media (width >= 900px)`);
 *   `property` the name the declaration is written under (`padding-inline`
 *   reaches `padding-left`); `text` its value as declared; `classes` the
 *   element's classes the selector names.
 * - `inline`: the element's own style attribute.
 * - `default`: nothing sets it; the browser's initial value.
 */
const DECLARED = union([
  object({
    kind: literal("rule"),
    sheet: nullable(string()),
    selector: string(),
    nested: array(string()),
    conditions: array(string()),
    property: string(),
    text: string(),
    important: boolean(),
    classes: array(string()),
  }),
  object({ kind: literal("inline"), property: string(), text: string() }),
  object({ kind: literal("default") }),
]);
export type TuneDeclared = InferOutput<typeof DECLARED>;

/** One of the component call sites an element stands in, innermost first, as Svelte's dev stack names it. */
const CALL = object({
  file: string(),
  line: number(),
  column: number(),
  component: string(),
});
export type TuneCall = InferOutput<typeof CALL>;

/**
 * A component that draws an element, between it and the element it stands
 * in, by the tag that uses it in the project and the use sites above that
 * one, innermost first.
 * Its code writes the element, or it was given it to draw (`<Slot>` of
 * `const Comp = asChild ? Slot : "button"`, Base UI's `render`) and may put
 * the class its tag gives it on it: which, the host tells (agent
 * setter/setters.ts `slotOf`).
 */
const WRAP = object({ calls: array(CALL), stamp: STAMP });
export type TuneWrap = InferOutput<typeof WRAP>;
/** An element's, innermost first; absent where the page can't tell. */
const WRAPS = optional(array(WRAP));

/** What a component an element stands in was given where it is used, by the names of its props: told of each the page can ask (Vue's instances), so where nothing names the use itself (an app's root, a router's page) what it leaves out is known. */
const GIVEN = object({ component: string(), props: array(string()) });
export type TuneGiven = InferOutput<typeof GIVEN>;
/** An element's, innermost first; absent where the page can't tell. */
const GIVENS = optional(array(GIVEN));

/** The element a declaration stands on when the value inherits from it (a colour, a type size, a variable): its stamp, call sites, the components round it, classes and the name a person reads. */
const HOLDER = object({
  stamp: STAMP,
  calls: array(CALL),
  given: GIVENS,
  wraps: WRAPS,
  classes: array(string()),
  name: string(),
});
export type TuneHolder = InferOutput<typeof HOLDER>;

/**
 * One declaration on the way from the winning one to where a value is set:
 * the winner itself first (`variable` null), then, while a declaration's
 * value is one variable (`token`), the declaration of that variable that
 * applies to the element (`variable` its name), on the element or the
 * ancestor it inherits from (`holder`). The host stops at the first whose
 * value is a step or a value of its own: a theme token is never followed
 * into its own declaration.
 */
const LINK = object({
  variable: nullable(string()),
  set: DECLARED,
  /** The variable its value is, when it is one (`var(--radius-sm)`): its name; null for a value of its own (`8px`) or none. */
  token: nullable(string()),
  /** The ancestor it stands on; null when it is the element's own. */
  holder: nullable(HOLDER),
  /**
   * A rule whose selector names a class before a child or descendant
   * combinator, which the element doesn't carry (`:where(.space-y-4 >
   * :not(:last-child))`): the ancestor that carries it, whose class sets
   * the value. Absent or null where the selector's classes are the
   * element's own.
   */
  bearer: optional(nullable(HOLDER)),
});
export type TuneLink = InferOutput<typeof LINK>;

/** What the element computes once something that sets a value is gone: the next rule's declared value, the parent's (`inherited`), or the browser's own (`default`, value empty). */
const RUNNER_UP = object({
  kind: picklist(["rule", "inherited", "default"]),
  value: string(),
  /** A rule's: the element's classes its selector names (`TuneDeclared`'s `classes`). */
  classes: optional(array(string())),
});
export type TuneRunnerUp = InferOutput<typeof RUNNER_UP>;

/**
 * One group of a property's sides that one declaration sets, as the page's
 * cascade answered it for the clicked element.
 */
const WINNER = object({
  property: picklist(TUNE_PROPERTIES),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  /** What the element computes for the group's first side. */
  value: string(),
  /** The winning declaration and each variable followed from it, in order: at least one. */
  chain: array(LINK),
  /** Whether another declaration of the property applies to the element at another width (one under a width condition). */
  widths: boolean(),
  /** The runner-up the page reads (plan 3.2 d), the winning declaration gone. This line's Remove adds the class that gives it (plan 3.6). */
  runnerUp: optional(nullable(RUNNER_UP)),
  /** The runner-up with the winning rule's class gone from the element, every rule it brings with it, where that is another: what deleting the class itself gives. */
  classGone: optional(nullable(RUNNER_UP)),
  /** A border or outline width's: the line style that hides it on every side of the part (`none`, `hidden`); null where its line is drawn, absent for any other property. */
  hidden: optional(nullable(string())),
});
export type TuneWinner = InferOutput<typeof WINNER>;

/**
 * What the page asks, before it offers a change its host says sorts
 * ({@link TuneSource.sorts}): the changes as a keep writes them, and each
 * class list of the elements they stand on, with the flow of each. The answer is the trace's
 * `orders`, and nothing else is traced.
 */
const ORDERS = object({
  changes: array(object({ plan: string(), step: string() })),
  lists: array(object({ classes: array(string()), flow: picklist(FLOWS) })),
});
export type TuneOrderAsk = InferOutput<typeof ORDERS>;
/** Two classes of an element that change places in Tailwind's order once a change is written: `by` comes to win over `over`. */
const TURNED = object({ by: string(), over: string() });
export type TuneTurned = InferOutput<typeof TURNED>;

/** An element as the host walks its class: its place, its use sites, the components round it, its classes, and those its attribute gave (null where they can't be read apart). */
const WALKED = object({
  attributeClasses: nullable(array(string())),
  calls: array(CALL),
  classes: array(string()),
  given: GIVENS,
  wraps: WRAPS,
  stamp: STAMP,
});
/**
 * What the page asks of elements it can't tell take a write: at a literal's
 * places but without some of its classes ({@link ADDED}), or drawn from its
 * use site at another line. The write, as its plan (a removal's too, whose
 * literals are several), and each of them. The answer is the trace's
 * `takes`, and nothing else is traced.
 */
const TAKES = object({ els: array(WALKED), plan: string() });
export type TuneTakesAsk = InferOutput<typeof TAKES>;

/** A tag a Vue component's use may be, of several that give what it is given: its place, the plain element it stands in with no component between (`within`, null for none), whether it is drawn many times there (`repeats`, by a `v-for`), and whether a `<Teleport>` holds it, which may put it elsewhere (`moves`). */
const MAY_BE = object({
  moves: boolean(),
  place: STAMP,
  repeats: boolean(),
  within: nullable(STAMP),
});
export type TuneMayBe = InferOutput<typeof MAY_BE>;

/** What an element was made as: a host element, by its `tag`, or a component, by its `name` (`tag` null). */
const MADE_AS = { name: string(), tag: nullable(string()) };
/**
 * An element whose line the page doesn't have, asked where it is written.
 * WebKit leaves no frame of a function that returns a call, so
 * `return <Comp />` and `(row) => <Row />` say no line of what they make:
 * asked by the component that made it, by its use sites (`calls`, innermost
 * first), or, where a callback did, by the call it was handed to (`at`).
 * React keeps no stack of what it makes past 10,000 elements in a second:
 * asked by the tag the same component hands it on with (`within`). Vue
 * keeps no place of a component's use at all: asked by the file whose
 * template writes it and what its tag gives (`use`). The answer is the
 * trace's `unlined`, and nothing else is traced: the place of its tag, or a
 * package's file at line 0 where that made it.
 */
const UNLINED = object({
  at: nullable(STAMP),
  calls: array(CALL),
  ...MADE_AS,
  /** A Vue component's use: its own file, or its name where a library's, and in `file` the names of the props its tag gives, with those it gives as text (`fixed`, absent where which are text isn't told). */
  use: optional(
    object({
      component: string(),
      file: string(),
      fixed: optional(record(string(), string())),
      props: array(string()),
    })
  ),
  /** The tag at `place` that was given it, by `prop` (`children` for what stands inside the tag): whole, or as the one at `index` of the `size` the tag lists there; `listed` where a list given there holds it. */
  within: optional(
    object({
      index: nullable(number()),
      listed: boolean(),
      ...MADE_AS,
      place: STAMP,
      prop: string(),
      size: nullable(number()),
    })
  ),
});
export type TuneUnlined = InferOutput<typeof UNLINED>;

/**
 * What the page asks of a write that adds a class: how it stands, in the
 * sheet Tailwind prints, to each of `classes`, those the elements it lands
 * on carry, or what they stand in does. `step` the one step it writes, where
 * it is a Remove's; every step of its plan where absent. The answer is the
 * trace's `placed`, and nothing else is traced.
 */
const PLACED = object({
  classes: array(string()),
  plan: string(),
  step: optional(string()),
});
export type TunePlacedAsk = InferOutput<typeof PLACED>;
/** Whether an added class is written after another, or a merge drops that one for it, so it wins where nothing else tells them apart: `steps` where only some of its steps are; null for a class Tailwind doesn't make, or where that can't be told. */
const PLACE = nullable(union([boolean(), literal("steps")]));
export type TuneClassPlace = InferOutput<typeof PLACE>;

/**
 * What the page asks of a class write that goes through a merger of the
 * project's ({@link TunePlan.mergers}): what each class list it lands on
 * loses by it beside the class it takes the place of (tailwind-merge drops
 * `leading-none` for a later `text-base`). The answer is the trace's
 * `merged`, and nothing else is traced.
 */
const MERGED = object({ lists: array(array(string())), plan: string() });
export type TuneMergedAsk = InferOutput<typeof MERGED>;
const MERGED_SAID = object({
  /** For each list, the classes it loses by each step's token, the empty one for a value typed by hand; none for a step that loses none. */
  lost: array(record(string(), array(string()))),
  /** For each list, by each step's token as `lost` names it, the class of the list the merge keeps in place of the step's own (`text-label`, a size the project's merger takes for a colour, before `text-red-600`); none for a step whose class stays. */
  over: array(record(string(), string())),
  /** Each class lost, with the properties it sets. */
  sets: record(string(), array(string())),
});
export type TuneMerged = InferOutput<typeof MERGED_SAID>;

/** The texts a trace read, each file by its absolute path with the version it had: what the places and plans of its answer are of. The page hands them back as they are. */
const TEXTS = record(string(), string());
export type TuneTexts = InferOutput<typeof TEXTS>;
/**
 * What the page asks of places it holds, once a file may have been written
 * since they were read (`texts`): where each stands now. The answer is the
 * trace's `since`, and nothing else is traced.
 */
const SINCE = object({ places: array(STAMP), texts: TEXTS });
export type TuneSinceAsk = InferOutput<typeof SINCE>;

/** A place the page draws an element from, with the element's tag. */
const DRAWN = object({ column: number(), line: number(), tag: string() });
export type TuneDrawn = InferOutput<typeof DRAWN>;
const LINE_PLACE = object({ column: number(), line: number() });
const MOVED = object({
  /** When the file was last written, ms since the epoch, by its machine's clock. */
  at: number(),
  file: string(),
  places: array(object({ from: LINE_PLACE, to: LINE_PLACE })),
});
export type TuneMoved = InferOutput<typeof MOVED>;

/** What the page asks the host for one clicked element (`POST` at {@link TUNE_TRACE_ACTION}). */
const ASK = object({
  stamp: STAMP,
  calls: array(CALL),
  given: GIVENS,
  wraps: WRAPS,
  /** The element's tag, lower case. */
  tag: string(),
  /** Its classes as the page has them. */
  classes: array(string()),
  /** The classes its class attribute itself gave, as the framework last set it (Svelte's `class` value); null where the framework keeps none. Never the class list, which code adds to. */
  attributeClasses: nullable(array(string())),
  /** The width it is drawn at, px: its frame's on a stage, the window's in a preview. */
  width: number(),
  /** Which way its text and lines run, as computed: what side each logical name is (`padding-inline-start`; flow.ts). */
  flow: picklist(FLOWS),
  winners: array(WINNER),
  /** The custom properties the page's sheets declare: a project without Tailwind takes its steps from these. */
  declared: array(string()),
  /** The file of the sheet that holds the page's utilities (Tailwind's `@layer utilities`); null where none does. */
  utilities: nullable(string()),
  /** The custom properties some rule of the page reads (`var(--x)`), each with the properties of the declarations that read it: a class setting one that a declaration of another property reads sets more than its property (plan 3.6). */
  reads: optional(record(string(), array(string()))),
  /** Changes as a keep would send them, asked what it would refuse of them, nothing written, in place of a trace. The answer is the trace's `writes`. */
  writes: optional(array(object({ plan: string(), step: string() }))),
  /** The order a change's write leaves asked of ({@link ORDERS}), in place of a trace. */
  orders: optional(ORDERS),
  /** Which elements take a write ({@link TAKES}), in place of a trace. */
  takes: optional(TAKES),
  /** How an added class stands to others ({@link PLACED}), in place of a trace. */
  placed: optional(PLACED),
  /** What the class lists a write lands on lose to its merge ({@link MERGED}), in place of a trace. */
  merged: optional(MERGED),
  /** The plans of writes that put a class beside another ({@link ADDED}), asked whether each would win over a class a use sets the property with itself, wherever the project draws it, in place of a trace. The answer is the trace's `elsewhere`. */
  elsewhere: optional(array(string())),
  /** Where places it holds stand now ({@link SINCE}), in place of a trace. */
  since: optional(SINCE),
  /** The sheets of CSS Modules, as the page names each, whose classes' names are asked for as they are served now, in place of a trace: a bundler may name them by the module's text. The answer is the trace's `modules`. */
  modules: optional(array(string())),
  /** Elements whose line the page's browser didn't keep, asked where each is written, in place of a trace ({@link UNLINED}). */
  unlined: optional(array(UNLINED)),
  /** The source of each file its places name that is no file on disk, by that name: a module a plugin of the page's server makes ({@link isMadeModule}), where the map the page is served it with holds it. */
  sources: optional(record(string(), string())),
  /** When the page loaded, ms since the epoch: a place read off React's fibers predates any edit of its file since (React keeps a reused fiber's first stack, and a server component's edit sends the page no word). */
  loaded: optional(number()),
  /**
   * Every place of `stamp`'s file the page draws an element from, each
   * once, by the code it runs, where an edit may have moved its lines with
   * no update sent (agent tune/moved-lines.ts): a Vue file, and a Svelte one
   * of elements alone. The answer is the trace's `moved` where they stand
   * elsewhere now, and nothing else is traced.
   */
  drawn: optional(array(DRAWN)),
  /** The places (`file:line:column`, {@link stampKey}) the page read off React's fibers at run time, not from the source's own stamp. */
  runtime: optional(array(string())),
  /** Where the element has no one place but its `class` value is written alike at several ({@link TUNE_PLACES_ATTRIBUTE}): each, `stamp` the first. The host traces each and offers them as places. */
  places: optional(array(STAMP)),
});
export type TuneAsk = InferOutput<typeof ASK>;

/* --- What the host answers ------------------------------------------- */

/**
 * One step of a scale: its token, the name the design system calls it by,
 * and, where the page can't resolve the token (a Tailwind v3 key, which is
 * no custom property; a v4 `@theme inline` token, or one no class the build
 * met uses, which the page has no variable for), the value the design
 * system gives it: the page measures and draws that in its place.
 */
const STEP_NAME = object({
  token: string(),
  name: string(),
  value: optional(string()),
});
export type TuneStepName = InferOutput<typeof STEP_NAME>;

/** Where a body stands in what took it by `@apply`. */
export interface TuneTakenAt {
  /**
   * What its block declares of the value beside the body, which stands once
   * the body's goes: the declaration, its name and value; null where it
   * can't be told; absent for none.
   */
  beneath?: [property: string, value: string] | null;
  /** Listed by its own name, under no variant: what took it has the body as it is written, `within` and nothing more round it. */
  plain: boolean;
  /** The selectors and group rules round it there, as compared (css-compare.ts), each utility's it came through among them. */
  within: string[];
}

/** A utility that has a body: its own, or one that lists it. */
export interface TuneTakingUtility extends TuneTakenAt {
  /** Its name, `tab-*` for a functional one: every class of the page written by it, under whatever variants, is a rule with the body. */
  name: string;
}

/** A rule that has a body by `@apply`, as the page finds it among its own. */
export interface TuneTakingRule extends TuneTakenAt {
  /** Its selectors, outermost first, as compared (`sameSelector`). */
  chain: string[];
  /** Its group rules, as compared (`sameCondition`). */
  conditions: string[];
  /** The files the page may name its sheet by, absolute: its own, and the stylesheet that imports it. */
  sheets: string[];
}

/**
 * Where the body a write stands in goes past its own rule: Tailwind copies
 * it into every rule that lists its class in an `@apply`, and into each of
 * a utility's variants, so the page has it as rules of their own.
 */
export interface TuneTaken {
  /** The selectors and group rules round the declaration written in the body it stands in, as {@link TuneTakenAt.within}; absent where it stands in the rule itself, copied whole (a generated file's). */
  body?: string[];
  rules: TuneTakingRule[];
  /** A style that lists it couldn't be read (Sass's, Less's): other rules may have it. */
  unread: boolean;
  utilities: TuneTakingUtility[];
}
const BENEATH = optional(nullable(tuple([string(), string()])));
// Typed by hand: inferred through the source it stands in, the schema nests past what the type checker follows.
const TAKEN: GenericSchema<TuneTaken> = object({
  body: optional(array(string())),
  rules: array(
    object({
      beneath: BENEATH,
      chain: array(string()),
      conditions: array(string()),
      plain: boolean(),
      sheets: array(string()),
      within: array(string()),
    })
  ),
  unread: boolean(),
  utilities: array(
    object({
      beneath: BENEATH,
      name: string(),
      plain: boolean(),
      within: array(string()),
    })
  ),
});

/**
 * For a write that puts a class of its own in a literal, under a width
 * (`desk:px-4`), `beside` one it has (`px-3`), where a merge may drop that
 * one for a use site's: the literal's classes, and whether it is on every
 * element of its places. The merge keeps the one added, so every element
 * that has the literal takes it, the ones that don't carry the old class
 * too: told by the rest of the literal's classes, or by the host, which
 * walks each one's own class ({@link TAKES}).
 */
const ADDED = optional(
  object({ always: boolean(), beside: string(), literal: array(string()) })
);

/**
 * Whether a reach's literal stands in for a prop its element's use leaves
 * out (a component's default class). Another use of the line may pass
 * classes that read the same, which the write doesn't touch: the host says
 * which of the elements that carry them take it ({@link TAKES}).
 */
const UNPASSED = optional(boolean());

/**
 * Who a source moves, as the page finds them:
 * - `stamp`: every element line `stamp` draws (the clicked element's, or
 *   the ancestor's it inherits from) that carries every class of
 *   `signature` (a literal in a branch: the elements drawn while its
 *   condition holds);
 * - `call`: every element of the clicked one's stamp drawn from component
 *   call site `call` (a class passed at a kit component's use);
 * - `stamps`: every element drawn at one of `stamps` (its own line or a
 *   call site up its stack) that carries `token` (a variants function's
 *   uses), and every class of `signature` with it (a literal in a branch
 *   or a variant: the elements drawn while its condition holds, where
 *   another branch writes the token too), but an element drawn at an
 *   `except` stamp that carries any class of its `any` (none: every element
 *   there), where a later class in the use's own list sets the token again
 *   and wins;
 * - `rule`: every element the winning rule's declaration wins on, or the
 *   same declaration of a rule that has its body too (`taken`).
 */
const REACH_RULE = union([
  object({
    kind: literal("stamp"),
    stamp: STAMP,
    signature: array(string()),
    added: ADDED,
    unpassed: UNPASSED,
  }),
  /**
   * The elements drawn at `stamp` from the use site `call`: the clicked
   * one's, or those of the one the class is written on; those that carry
   * `signature`, where its literal applies under a condition. A use site
   * may give its class to elements of other lines too: its component hands
   * one prop to several, or is any of several (`<Mark class="…">` drawing
   * each harness's logo). They show it by the classes written there
   * (`literal`), carried as the clicked one carries them; where the write
   * puts a class of its own there, beside one of those (`added`) or to the
   * whole (`adds`), one may take it and show none. The host says which do
   * ({@link TAKES}).
   */
  object({
    kind: literal("call"),
    call: STAMP,
    stamp: STAMP,
    signature: array(string()),
    added: ADDED,
    unpassed: UNPASSED,
    adds: optional(boolean()),
    literal: optional(array(string())),
  }),
  object({
    kind: literal("stamps"),
    stamps: array(STAMP),
    token: string(),
    signature: array(string()),
    added: ADDED,
    unpassed: UNPASSED,
    except: array(object({ stamp: STAMP, any: array(string()) })),
  }),
  object({ kind: literal("rule"), taken: optional(TAKEN) }),
]);
export type TuneReachRule = InferOutput<typeof REACH_RULE>;

/**
 * Where a declaration of a class's CSS counts on the element the class
 * stands on, where it doesn't always: its rule's selector with the class put
 * as `:scope` (a group's or a peer's state, a pseudo-element, an element
 * through a combinator), and the group rules round it, outermost first
 * (`@media`, `@container`, `@supports`). The page judges both on the
 * element where it stands, at rest: a declaration of a rule that doesn't
 * hold there is none of the element's.
 */
export interface TuneWhen {
  conditions: string[];
  selector: string;
}
const WHEN: GenericSchema<TuneWhen> = object({
  selector: string(),
  conditions: array(string()),
});

/** A declaration a write gives: `[name, value]`, and where it counts ({@link TuneWhen}) for one of a rule that doesn't always hold. */
export type TuneGives = [string, string, ...TuneWhen[]];
const GIVES: GenericSchema<TuneGives> = tupleWithRest(
  [string(), string()],
  WHEN
);

/**
 * How the page draws a step before it is written:
 * - `after`: a rule the page owns, put directly after the winning rule in
 *   its parent (its layer and conditions), its selector the winner's with
 *   the class `replaces` stands for given to the reach's marker;
 * - `in-place`: the winning rule's own declarations set (a rule written in
 *   a file, a token's declaration);
 * - `inline`: a rule over every other for the reach alone, as a style on
 *   the element is;
 * - `utilities`: a class added to the element (`css`), drawn on each one it
 *   wins on where Tailwind prints it ({@link PLACED}).
 *
 * `steps` holds, for each step's token, the declarations the written
 * change gives (`[name, value]`, Tailwind's own CSS for a class, each of a
 * rule that counts only where it holds with where: {@link TuneGives});
 * `band` the widths they apply at when the write adds a width condition. A
 * step missing from `steps` (and `css`) can't be written at this source.
 * `typed` is what a value typed by hand declares beside itself once written
 * here (a border's class sets its line style too), so it is drawn as it
 * will be written; where one of them reads `{value}`, the value typed, they
 * are all it declares (`space-y`'s, which gives each side its own share).
 */
const PREVIEW_RULE = object({
  kind: picklist(["after", "in-place", "inline", "utilities"]),
  replaces: nullable(string()),
  steps: record(string(), array(GIVES)),
  /** For `utilities`: each step's class as Tailwind writes it whole (its conditions too), put at the end of the page's utilities, its class given to the reach's marker. */
  css: record(string(), string()),
  band: nullable(object({ from: nullable(number()), to: nullable(number()) })),
  typed: array(GIVES),
});
export type TunePreviewRule = InferOutput<typeof PREVIEW_RULE>;

/** What a width only drawn declares beside itself (`TunePreviewRule.typed` of an `agent` offer's source): where the line style of its sides hides a width (`hidden`, {@link TuneWinner.hidden}), the solid line that shows it on those sides alone, which the agent's edit gives them too; nothing where each side draws its line as written, a dashed one dashed. */
export const drawnBeside = (
  property: TuneProperty,
  sides: readonly TuneSide[],
  hidden: string | null | undefined
): [string, string][] => {
  if (!hidden) {
    return [];
  }
  if (property === "border-width") {
    return sides.map((side): [string, string] => [
      `border-${side}-style`,
      "solid",
    ]);
  }
  return property === "outline-width" ? [["outline-style", "solid"]] : [];
};

/**
 * Why a scope can't be written, in the product's words, with what the
 * person can do instead (`offers`): the other scope, or a pin for the
 * agent. `pin` is that pin's words, the from → to and where the trace
 * stopped, with `{to}` standing for the step he chose.
 */
const REFUSAL = object({
  code: string(),
  words: string(),
  offers: array(picklist(["line", "every", "pin"])),
  pin: string(),
});
export interface TuneRefusal {
  code: string;
  offers: ("line" | "every" | "pin")[];
  pin: string;
  words: string;
}

/** The widths a change covers, px: from (null: the narrowest) up to before `to` (null: the widest). */
const COVERS = object({ from: nullable(number()), to: nullable(number()) });
export type TuneCovers = InferOutput<typeof COVERS>;

/** A class of the element's that wins over what a source writes from a width up: a rule written in a layer Tailwind orders under its utilities (`base`, `components`) loses to a wider class there. */
const BEATEN = object({
  /** The class, as the element carries it: `xl:px-6`. */
  by: string(),
  /** From which width it wins, px. */
  from: number(),
});
export type TuneBeaten = InferOutput<typeof BEATEN>;

/** One place a change can write, as the host traced it. */
/**
 * A source write the page shows only once a generator runs: the generated
 * file the page reads the value from copies it from the source (the design
 * manifest's token source), and no dev server runs the generator. `by` is
 * the generator as the file's head names it (`` `bun run tokens` ``), null
 * where it names none; `built` the generated file, from the toolchain root.
 */
const REBUILD = object({ by: nullable(string()), built: string() });
export type TuneRebuild = InferOutput<typeof REBUILD>;

const SOURCE = object({
  /** Where it is written, `file:line`, from the toolchain root. */
  at: string(),
  /** What stands there now, as a person reads it: the class (`px-3`), the rule's selector, `style`. */
  set: string(),
  /** The widths what it writes covers: a class from its breakpoint up to the element's next wider class of the property; a rule as its condition is written. */
  covers: COVERS,
  /** A wider class of the element's that wins over it inside its range; null for none. */
  beaten: nullable(BEATEN),
  reach: REACH_RULE,
  /** Every file that uses it, from the toolchain root: the page names those it draws nothing from. */
  files: array(string()),
  /** The condition it applies under, as a person reads it (`size: small`, `while open`); null for none. */
  note: nullable(string()),
  preview: PREVIEW_RULE,
  /** The host's own plan of the write, passed back on a keep as it came; empty for a source only drawn (an `agent` offer's). */
  plan: string(),
  /** Where the page reads the value from a file the project generates from this source ({@link TuneRebuild}): the page shows the write once the generator builds that file again. */
  rebuild: optional(nullable(REBUILD)),
  /** The write changes what an `@utility` declares, which Tailwind sorts the utility by: it may come to stand before or after another class of an element it is on, which the page asks before it offers the write ({@link ORDERS}). */
  sorts: optional(boolean()),
});
export type TuneSource = InferOutput<typeof SOURCE>;

/**
 * One place Remove can delete, as the host traced it: the declaration that
 * gives the element the value (the winning one, its chain's first link) or
 * the class that holds it, deleted from where source writes it for the
 * scope (`plan`, a {@link TuneRemovePlan}). `alone` names the part's sides
 * that can each go without the others (a shorthand split into the sides
 * that stay); `reach` who the deletion moves, each place's.
 */
const REMOVAL = object({
  /**
   * The class the deletion takes off the element, where it deletes a class
   * (none for a declaration, or a class added): what the element falls back
   * to is read with every rule of that class gone.
   */
  gone: optional(nullable(string())),
  /** The custom properties the deleted class declares, which go with it (`shadow-xs`'s `--tw-shadow`): what the element falls back to may read them. */
  takes: optional(array(string())),
  /** The class that applies again once `gone` is (a merge had dropped it): the element falls back to what it gives. */
  back: optional(
    nullable(
      object({
        class: string(),
        /** Each longhand it sets, by its declaration of it: its own name and value. */
        gives: record(string(), tuple([string(), string()])),
      })
    )
  ),
  /** The classes of each literal that holds one `gone` hides behind a merge, or may: an element of the reach that carries other ones of them than the clicked one does may get another class back, and one that carries the same falls back as it does. */
  hides: optional(array(array(string()))),
  at: string(),
  set: string(),
  alone: array(picklist(TUNE_SIDE_NAMES)),
  covers: COVERS,
  reach: array(REACH_RULE),
  files: array(string()),
  note: nullable(string()),
  /** How the page draws and proves the class a keep adds where `step` names one; none for a deletion. */
  adds: optional(nullable(PREVIEW_RULE)),
  /** Empty for a removal only drawn (an `agent` offer's). */
  plan: string(),
  /** It takes out something an `@utility` declares ({@link TuneSource}'s `sorts`). */
  sorts: optional(boolean()),
  /** The step a keep writes with `plan` where this line's Remove adds the runner-up's class (plan 3.6) rather than deleting; null for a deletion. */
  step: optional(nullable(string())),
});
export type TuneRemoval = InferOutput<typeof REMOVAL>;

/**
 * What one control does (plan section 2, the owner's decision 1): every
 * control is drawn from one offer, and the offer alone decides what it does.
 *
 * - `write`: one proven setter (`sources`, one). Keep splices it.
 * - `places`: the setter isn't proven, but every place the value could come
 *   from is writable (`sources`, each with what stands there and its
 *   condition); he edits one, written as he asked. `why` says in one plain
 *   line why Tune can't pick.
 * - `agent`: no candidate is writable. `sources` holds one source only drawn
 *   (no plan) so the control behaves as a write; Keep hands `brief` to the
 *   agent working in the workspace, `why` in it.
 *
 * `brief` is the agent's whole brief for the change (the element's place
 * and use sites, the property and sides, the value now, the scope, the
 * winning declaration, each candidate with its file and line), `{to}`
 * standing for the step he chose or the removal and `{why}` for what is
 * wrong, which is the offer's own `why`, the line he reads before Keep: the
 * panel puts it in as it hands the brief over, so the two are never two
 * reasons. Every offer carries a brief, for when a write's proof fails on
 * the page.
 */
const OFFER_KIND = picklist(["write", "places", "agent"]);
// Typed by hand, as TAKEN is: inferred through the winner and the trace they stand in, their sources nest past what the type checker follows once a control's reply is read off the table.
const CHANGE_OFFER: GenericSchema<TuneOffer<TuneSource>> = object({
  kind: OFFER_KIND,
  sources: array(SOURCE),
  why: string(),
  brief: string(),
});
const REMOVE_OFFER: GenericSchema<TuneOffer<TuneRemoval>> = object({
  kind: OFFER_KIND,
  sources: array(REMOVAL),
  why: string(),
  brief: string(),
});

/** An offer's three outcomes. */
type TuneOfferKind = "write" | "places" | "agent";

/** One control's offer, its sources of type `T` (a {@link TuneSource} or {@link TuneRemoval} from the host; their counted forms from the page). */
export interface TuneOffer<T> {
  brief: string;
  kind: TuneOfferKind;
  sources: T[];
  why: string;
}

/** The host's answer for one of the asked winners. */
const TRACED_WINNER = object({
  /** Which link of the winner's chain sets it, by its place: what a preview draws after or edits. */
  link: number(),
  /** What sets it, as a person reads it: `rounded-sm`, `.card`, `style`. */
  set: string(),
  /** The step it stands on, by token; null off the steps or for none. */
  step: nullable(string()),
  /** The value off the steps, as written (`px-2`, `13px`); null on a step or for none. */
  off: nullable(string()),
  /** The four offers: change and remove, each at This line and Every use; Remove none where nothing on the element sets the value. */
  offers: object({
    change: object({ line: CHANGE_OFFER, every: CHANGE_OFFER }),
    remove: object({
      line: nullable(REMOVE_OFFER),
      every: nullable(REMOVE_OFFER),
    }),
  }),
});
export type TuneTracedWinner = InferOutput<typeof TRACED_WINNER>;

/** Every place `value` names, wherever it stands in it: a trace's own, its use sites', its reaches'. */
export function placesIn(value: unknown): TuneStamp[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const { column, file, line } = value as Partial<TuneStamp>;
  const own =
    typeof file === "string" &&
    typeof line === "number" &&
    typeof column === "number"
      ? [value as TuneStamp]
      : [];
  return [...own, ...Object.values(value).flatMap(placesIn)];
}

/** A module's name no file has: a scheme of a plugin's own (`~icons/…`, `virtual:…`), or Rollup's mark of one. */
const MADE_MODULE = /^(?:~|virtual:|\0)/u;
/** Whether a module's name is one no file has, so a plugin of the page's server makes it. */
export const isMadeModule = (name: string): boolean => MADE_MODULE.test(name);

/** A class a write makes Tailwind read that it read nowhere in the file before; `at` where else in the source a tag gives it and Tailwind doesn't read it, `file:line`, null for nowhere. Where the page serves no style for it, the write gives it one. */
const WAKE = object({ at: nullable(string()), name: string() });
export type TuneWake = InferOutput<typeof WAKE>;

/** What a keep does with a change it is asked of ({@link TuneAsk.writes}): why it wouldn't write it, null where it would; the classes it writes where Tailwind reads none of them, and those it makes Tailwind read. */
const WRITE_SAID = object({
  refused: nullable(string()),
  unread: array(string()),
  wakes: array(WAKE),
});
export type TuneWriteSaid = InferOutput<typeof WRITE_SAID>;

/** What the host answers the page for one element (`TuneAsk`): each scale's steps, and each winner traced. */
const TRACED = object({
  /** Asked winners, each by its place, whose sides several declarations set in source, by those: the page asks again of each by itself, and nothing else is traced. */
  apart: optional(
    array(
      object({
        sides: array(array(picklist(TUNE_SIDE_NAMES))),
        winner: number(),
      })
    )
  ),
  /** For an ask of `writes`: what a keep of them all does with each of its changes. */
  writes: optional(array(WRITE_SAID)),
  /** For an ask of `orders`: for each of its lists, the first two of its classes the change turns; null for none. */
  orders: optional(array(nullable(TURNED))),
  /** For an ask of `takes`: whether each of its elements takes the write; `hides` where it takes a removal, and a merge dropped another class of its for the one that goes, which comes back; null where that can't be told. */
  takes: optional(array(nullable(union([boolean(), literal("hides")])))),
  /** For an ask of `placed`: for each of its classes, how the added one stands to it. */
  placed: optional(array(PLACE)),
  /** For an ask of `merged`: what each of its lists loses. */
  merged: optional(MERGED_SAID),
  /** Where the places an ask's `drawn` names stand now, where any stands elsewhere. */
  moved: optional(MOVED),
  /** For an ask of `elsewhere`: for each of its plans, why it isn't written; null for one that wins over no use's own class. */
  elsewhere: optional(array(nullable(string()))),
  /** By the sheet the page names each by, the CSS Modules among its rules: each class it serves, and the one its file writes. */
  modules: optional(record(string(), record(string(), string()))),
  /** For an ask of `unlined`: where each of its elements is written; each tag a Vue component's use may be, where several give what it is given; null for one no tag is told for. */
  unlined: optional(array(nullable(union([STAMP, array(MAY_BE)])))),
  /** What a trace's answer is of: the texts it read, and the element's own place as the host found it, in the file that writes it (agent svelte-place.ts). */
  read: optional(object({ stamp: STAMP, texts: TEXTS })),
  /**
   * For an ask of `since`: the files written since their texts were read,
   * each with when (epoch ms by its machine's clock), whether someone but a
   * keep wrote in it (`edited`), and the version it has now, which the
   * places are of from here on; and each place as the
   * files stand, with whether someone but a keep wrote in its start tag
   * meanwhile, or null where an edit took it away or left which it is
   * untold. Null while one of the files doesn't parse: someone is typing in it.
   */
  since: optional(
    nullable(
      object({
        files: array(
          object({
            at: number(),
            edited: boolean(),
            file: string(),
            version: string(),
          })
        ),
        places: array(nullable(object({ stamp: STAMP, touched: boolean() }))),
      })
    )
  ),
  /** The toolchain root's path, as an element's stamp may name its file from it: the page's stamps and the host's are compared from it. */
  root: string(),
  /** Each property's steps, by the property. */
  scales: record(string(), array(STEP_NAME)),
  winners: array(TRACED_WINNER),
  /** When the last written of the files it read was (`at`), and when it answered (`now`), epoch ms by its machine's clock, which the page's dev server stamps its updates by: one written a moment ago is in the source and may not be on the page yet. */
  written: optional(object({ at: number(), now: number() })),
});
export type TuneTraced = InferOutput<typeof TRACED>;

/* --- What the page answers the panel --------------------------------- */

/** One step as the clicked element resolves it: `space-3`, `12px`. */
export interface TuneStep {
  /** Its name as the design system has it. */
  name: string;
  /** The custom property it is, or, where the design system declares none, its name in that shape (`--spacing-4`). */
  token: string;
  /** Its value where the element resolves it (a card on the 4px grid gives space-3 as 12px). */
  value: string;
}

/** A source as the panel reads it: where it writes, and what a keep of it sends back. How many elements it moves is said once it is drawn ({@link TunePreviewed}): until then the page knows only which its rule could. */
export interface TuneReached {
  at: string;
  beaten: TuneBeaten | null;
  /** Files that use it which draw nothing on this page. */
  beyond: string[];
  /** The widths what it writes covers ({@link TuneSource}). */
  covers: TuneCovers;
  /** Every file that uses it, on this page or not, from the toolchain root. */
  files: string[];
  /** Of `steps`, what each gives this side once written here where that isn't the step's own value, as the element computes it: at the class's alpha (`bg-red-50/50`), less the text's room (a functional `@utility`), a side's share (`space-y-4`). */
  gives: Record<string, string>;
  /** The condition it applies under; null for none. */
  note: string | null;
  /** The host's plan of the write: what a keep sends back with the step, untouched; empty for an `agent` offer's. */
  plan: string;
  /** The generated file the page reads the value from, which shows the write once its generator runs ({@link TuneRebuild}); null for none. */
  rebuild: TuneRebuild | null;
  /** What stands there now: `px-3`, `.card`, `style`. */
  set: string;
  /** The steps it can write, by token: a step the project's Tailwind makes no class for at this source is none of them. */
  steps: string[];
  /** Of `steps`, those that give the element the value it computes now on this side (the step it stands on, a token of the same value): no change of its, so no write. One that only looks the same (a corner rounder than half its box) is a change. */
  still: string[];
}

/** A removal as the panel reads it: where it deletes, and the plan a keep sends back. */
export interface TuneRemoveReached {
  alone: TuneSide[];
  at: string;
  /** Files that use it which draw nothing on this page. */
  beyond: string[];
  covers: TuneCovers;
  files: string[];
  note: string | null;
  /** Empty for an `agent` offer's. */
  plan: string;
  set: string;
  /** The step a keep writes with `plan` where this line's Remove adds the runner-up's class; null for a deletion. */
  step?: string | null;
}

/** A part's four offers as the panel reads them: change and remove at each scope; Remove null where nothing on the element sets the value. */
export interface TuneOffers {
  change: Record<TuneScope, TuneOffer<TuneReached>>;
  remove: Record<TuneScope, TuneOffer<TuneRemoveReached> | null>;
}

/**
 * What the element computes for a side once the declaration that gives it
 * now is gone: the next rule that sets it (`kind`
 * `rule`, `from` its class or selector), the value its parent hands down
 * (`inherited`, `from` the parent's name), or the browser's own
 * (`default`, `from` null).
 */
export interface TuneFallback {
  from: string | null;
  kind: "rule" | "inherited" | "default";
  value: string;
}

/** What some of a part's sides fall back to: sides one declaration sets may fall to different rules (`m-0` over `mb-4`). */
export interface TuneSideFallback extends TuneFallback {
  sides: TuneSide[];
}

/** Some sides of a part, and the value each of them computes. */
export interface TuneSideValue {
  sides: TuneSide[];
  value: string;
}

/** One group of a field's sides that one declaration sets, as the panel shows it. */
export interface TunePart {
  /** Its sides by the value each computes: one group where they show one value, else each value's sides (`border-radius: 6px 6px 0 0`). */
  each: TuneSideValue[];
  /** What each of its sides falls back to once removed; none where nothing on the element sets it. */
  fallbacks: TuneSideFallback[];
  /** The field it is of ({@link TUNE_FIELDS}). */
  field: string;
  /** Where it inherits from, when it does: the element's name. */
  inherited: string | null;
  /** Off the steps, the class or value as written (`px-2`); null on a step. */
  off: string | null;
  /** What each control of it does. */
  offers: TuneOffers;
  /** What sets it, as a person reads it. */
  set: string;
  sides: TuneSide[];
  /** The step it stands on, by token; null off the steps, and where its sides show values of their own. */
  step: string | null;
  /** What the element computes now: one value where its sides show one, else each side's in order (`6px 6px 0px 0px`). */
  value: string;
}

/** One property of the clicked element. */
export interface TuneRead {
  parts: TunePart[];
  property: TuneProperty;
  steps: TuneStep[];
}

/** The clicked element, read whole: what the panel draws its controls from ({@link TUNE_SELECTED}). */
export interface TuneSelection {
  /** Where it is written, `file:line`. */
  at: string;
  /** The page's id for it while it is chosen: a preview and a keep name it. */
  id: string;
  /** Whether a step out to its parent, or in toward where the click landed, chooses another element. */
  ladder: { child: boolean; parent: boolean };
  /** What a person calls it: its component, else its tag. */
  name: string;
  properties: TuneRead[];
}

/** One change the panel holds for a chosen element: a group of a property's sides moved to a step, at a scope's source. */
export interface TuneChange {
  property: TuneProperty;
  scope: TuneScope;
  sides: TuneSide[];
  /** Which of the scope's sources, by its place in `sources` (0 where there is one). */
  source: number;
  /** The step, by token; or a removal of the part's sides ({@link removeStep}). */
  step: string;
}

/**
 * Why a kept change's check read none of its elements, which proves the
 * write neither way, so it stands: they left the page (`left`: its own
 * update took them away, their layer closed, the route changed); they
 * stand, but at a width the change doesn't cover or one a wider class wins
 * at (`width`), or out of the state its rule needs (`state`); the check
 * can't tell where the change's declarations count (`undecided`: a
 * container query the judge leaves undecided there); or the page was
 * loaded anew since the element was chosen, and holds no element of the
 * pick's to read (`anew`: a page served as written reloads for the keep's
 * write before the agent's part of it reaches the page); or the page didn't
 * have the write yet when the check had to answer (`late`): nothing said
 * its files' update had landed, so a change that doesn't show is no miss;
 * or a later keep wrote over the change before its check answered
 * (`later`), whose own check says what stands there now.
 */
export const TUNE_UNREAD = [
  "left",
  "width",
  "state",
  "undecided",
  "anew",
  "late",
  "later",
] as const;
export type TuneUnread = (typeof TUNE_UNREAD)[number];

/** A change after a keep, as the page reads it once the written file has reached it. */
export interface TuneHeld {
  change: TuneChange;
  /**
   * Whether the write shows: true where every element of the reach the
   * page still has carries the step; false where the page has the write and
   * one doesn't, or the write moved a longhand beside it (`moved`); null
   * where the check read none of them, or the page hasn't the write
   * (`unread` says why), which proves the write neither way, so it stands.
   */
  held: boolean | null;
  /** How many of the reach the page has do not. */
  missed: number;
  /** The longhands of the declarations it wrote that it wasn't offered for and that moved on an element of the reach (`border-top-style` for a border colour): what makes a keep hold none. */
  moved?: string[];
  /** Why the check read none of its elements, where `held` is null. */
  unread?: TuneUnread;
}

/* --- The messages ---------------------------------------------------- */

/** Panel → page: a click on the page chooses an element (`on`), or presses it again. */
export const TUNE_PICK = "cawco:tune-pick";
/** Panel → page: choose the element at a point of the page's viewport. */
export const TUNE_SELECT = "cawco:tune-select";
/** Page → panel: a click chose an element, which the page reads and traces now (`name`); its selection or refusal follows. */
export const TUNE_READING = "cawco:tune-reading";
/** Page → panel: the element chosen, read whole (`selection`), or why it can't be (`refusal`). */
export const TUNE_SELECTED = "cawco:tune-selected";
/** Panel → page: draw a chosen element's changes, replacing what it drew of them before. */
export const TUNE_PREVIEW = "cawco:tune-preview";
/** Page → panel: which of the changes it draws, and why each one it doesn't can't be drawn. */
export const TUNE_PREVIEWED = "cawco:tune-previewed";
/** Panel → page: stop drawing a chosen element's changes, or every element's (`id` null). */
export const TUNE_CLEAR = "cawco:tune-clear";
/** Panel → page: these changes were written (or handed to the agent, `by`); draw them from the files once they arrive, and say whether every element carries them. Said again, as it was, to a page that loads in place of the one told of it, for each keep with no answer yet: it goes on with the check that one left. */
export const TUNE_KEPT = "cawco:tune-kept";
/** Page → panel: the page has read what the check of a keep compares with ({@link TuneChecking}): its files may be written. */
export const TUNE_CHECKING = "cawco:tune-checking";
/** Page → panel: what the written changes give once the files reached the page. */
export const TUNE_CHECKED = "cawco:tune-checked";
/** Panel → page: a keep's writes are in the files now ({@link TuneWrittenMessage}), so an update stamped since holds them. A page its server sends as a file of the project's ({@link TUNE_AS_WRITTEN_DATA}) loads again for them: nothing that server runs updates it. */
export const TUNE_WRITTEN = "cawco:tune-written";
/** The overlay's tag's `data-*` on a page nothing updates for a write (agent served-stamp.ts): its server sends a file of the project's as it stands, or renders the project's templates with no dev server of a build to update the page; a keep loads it again. */
export const TUNE_AS_WRITTEN_DATA = "as-written";
/** The overlay's tag's `data-*` on a Django, Rails or Laravel page none of whose elements carries PortBay's stamp: the engine (`TuneStamperEngine`), whose stamper every brief names (words `stamperSetup`). */
export const TUNE_STAMPER_DATA = "stamper";
/** The overlay's tag's `data-*` on a page whose build's dev server runs with no stamp (agent preview-stamp.ts): why, which the panel says of an element no place names (words `unstamped`). */
export const TUNE_UNSTAMPED_DATA = "unstamped";
/** An element's attribute the preview proxy puts where its `class` value is written alike at several places of the project's templates and nowhere else (agent served-stamp.ts): each place, `file:line:column:tag`, as JSON. The host traces each, and offers them as places (plan section 2). */
export const TUNE_PLACES_ATTRIBUTE = "data-cawco-places";
/**
 * Panel → page: what the page draws over a chosen element (the pitch's
 * glass layer): its edge, its content box, the capsule over its top edge
 * with `tag`, the grips on its padding and corner, and a dashed edge on
 * every other element `outline`'s source moves. `id` null draws nothing.
 */
export const TUNE_MARK = "cawco:tune-mark";
/** Page → panel: a grip on the chosen element moved its value `by` steps (dragged, or a key on a focused grip). */
export const TUNE_GRIP = "cawco:tune-grip";

/** A grip on the chosen element: padding across/down, corners, gap between children, outer margin. */
export const TUNE_GRIPS = [
  "across",
  "down",
  "corner",
  "gap",
  "margin",
] as const;
export type TuneGrip = (typeof TUNE_GRIPS)[number];

/** The field each grip moves ({@link TUNE_FIELDS}). */
export const GRIP_FIELD: Record<
  TuneGrip,
  { field: string; property: TuneProperty }
> = {
  across: { property: "padding", field: "x" },
  down: { property: "padding", field: "y" },
  corner: { property: "radius", field: "all" },
  gap: { property: "gap", field: "all" },
  margin: { property: "margin", field: "all" },
};

/** One place a `places` offer lists, as a grip draws it: where, what stands there, under what condition, and its place in the offer. */
interface TunePlace {
  at: string;
  index: number;
  note: string | null;
  set: string;
}

/** A grip's offers as the marks draw them: what a change does, and Remove's sides; nothing else decides what a grip does. */
export interface TuneGripOffer {
  /** A change: its first side's outcome and what is wrong with it, the places he picks among where a side's offer lists several, and which one a change writes. */
  change: {
    chosen: number;
    kind: TuneOfferKind;
    places: TunePlace[];
    why: string;
  };
  /** Remove: the field's sides it takes away and those that go each alone; null where nothing on the element sets the field. */
  remove: { alone: TuneSide[]; sides: TuneSide[] } | null;
}

/** Everything an on-canvas grip and its click-to-open token popover need. */
export interface TuneGripState {
  changed: boolean;
  /** What is wrong, read before Keep: why the value isn't written where it stands, or what each side does where they differ; none where every side is written. */
  lines: string[];
  manual: string | null;
  off: string | null;
  offer: TuneGripOffer;
  /** A change handed to the agent, waiting on the file to change. */
  pending: boolean;
  /** The sides a Remove waiting on the field takes away; none while none waits. */
  removed: TuneSide[];
  said: string;
  short: string;
  steps: TuneStep[];
  token: string | null;
  value: string;
  was: string;
}

/** A grip state with nothing on it: before the panel sends the chosen element's mark. */
export const blankGripState = (): TuneGripState => ({
  short: "",
  said: "",
  lines: [],
  token: null,
  manual: null,
  value: "",
  changed: false,
  was: "",
  off: null,
  steps: [],
  offer: {
    change: { kind: "write", why: "", places: [], chosen: 0 },
    remove: null,
  },
  pending: false,
  removed: [],
});

/** Blank grip states used before the panel sends the chosen element's full mark. */
export const emptyGripStates = (): Record<TuneGrip, TuneGripState> => ({
  across: blankGripState(),
  down: blankGripState(),
  corner: blankGripState(),
  gap: blankGripState(),
  margin: blankGripState(),
});

export interface TunePick {
  on: boolean;
}
/**
 * Choose the element at a point of the page's viewport, or (`id`) read
 * again the element chosen as `id`, found again by its line and place
 * where the page has drawn it anew since; with `step`, choose its parent,
 * or its child toward where the click that chose it landed.
 */
export type TuneSelect =
  | { ask: number; x: number; y: number }
  | { ask: number; id: string; step?: "parent" | "child" };
export interface TuneReading {
  name: string;
}
/** Who a mark outlines: the reach of one part's source at a scope. */
interface TuneOutline {
  property: TuneProperty;
  scope: TuneScope;
  sides: TuneSide[];
  source: number;
}
export interface TuneMark {
  /** Each grip's state and steps, drawn on-canvas and offered in its click popover. */
  grips: Record<TuneGrip, TuneGripState>;
  id: string | null;
  outline: TuneOutline | null;
  /** The chosen element's active scope, so a refused grip's popover offers the other scope. */
  scope: TuneScope;
  /** The capsule's words beside the element's name: what a change moves, or the held grip's step. */
  tag: string;
}
export interface TuneGripped {
  by?: number;
  grip: TuneGrip;
  id: string;
  point?: string | null;
  /** Remove these sides of the grip's field. */
  remove?: TuneSide[];
  reset?: boolean;
  source?: number;
  step?: string;
}
export type TuneSelected =
  | {
      ask: number;
      /** The element held already that this reads or offers anew on the page's own account, by the id it was last said under: it changes what is said of that one, its line too where an edit moved it, never which is chosen. */
      own?: string;
      /** Where each other element the page holds stands now, by its id: an edit moves the lines of several, and one said at another's old line would be taken for it. One whose line isn't known to be of the text as it is isn't among them. */
      lines: Record<string, string>;
      selection: TuneSelection | null;
    }
  | {
      ask: number;
      /** The element held already that this lets go, by the id it was last said under: an edit took it away, wrote in it, or left which it is untold. */
      own?: string;
      refusal: TuneRefusal;
    };
export interface TunePreview {
  ask: number;
  changes: TuneChange[];
  id: string;
  /** Which of them, by their place, the person has just set: they stand on the element as it is now, whatever was edited before. */
  set?: number[];
}
/**
 * How many elements of the chosen one's frame a keep of its changes moves,
 * each once: those each written change wins on and gives another value, read
 * one by one once drawn. Or why that isn't known, in the person's words
 * (`Not counted: …`): one is made on a variable (all that read it move), its
 * class's own variables set the property on others inside (a corner that
 * follows its container's), an element it may move can't be told, or it
 * isn't drawn.
 */
const MOVES = union([
  object({ count: number(), kind: literal("counted") }),
  object({ kind: literal("uncounted"), why: string() }),
]);
export type TuneMoves = InferOutput<typeof MOVES>;
const PREVIEWED = object({
  ask: number(),
  id: string(),
  /** What a keep of the changes moves; null only where it writes none of them: each is in `refused`. */
  moves: nullable(MOVES),
  /** Each change that a keep of them all wouldn't write, by its place in the ask, and why: the agent's by its offer as the page holds it now, or however that reads. Any other is written, and `moves` says what of. */
  refused: array(object({ change: number(), words: string() })),
  /** Each change, by its place in the ask, that the element would show as it does now (a value typed by hand equal to its own, in any unit): no change of it, so nothing is written or asked for it. */
  still: array(number()),
});
export type TunePreviewed = InferOutput<typeof PREVIEWED>;
/** A chosen element's drawing taken off, or every one's (a null id). */
export interface TuneClear {
  ask: number;
  /** The panel holds that element no more: the page lets go of all it read of it. */
  gone?: true;
  id: string | null;
}
export interface TuneKeptMessage {
  ask: number;
  /** The same keep's changes on its other elements, each by its id: they land in the same files, and may move what this one's elements compute (another side of the rule two of them were picked by). */
  beside: { changes: TuneChange[]; id: string }[];
  /** Who writes the files: Tune's keep, which lands at once, or the agent handed the changes, which may take minutes. */
  by: "tune" | "agent";
  changes: TuneChange[];
  id: string;
  /** When the write began, epoch ms: an update that landed since may be the write's, one that reached the page before this word among them. */
  since: number;
}
/** The files a keep wrote, or put back, each with when ({@link TuneWrote.at}); and the changes of its checks that weren't written (the write failed, or the hub refused them), by the ask of each. Said again to a page that loads after it: one that loaded while the files were written may hold them as they were. */
export interface TuneWrittenMessage {
  /** From when to when they were written, by the browser's clock: the keep's press, and the answer that they are. */
  since: number;
  until: number;
  unwritten: { ask: number; changes: TuneChange[] }[];
  wrote: { at: number; file: string }[];
}
/** A keep's check is made: what its elements computed before a file it writes could land. */
export interface TuneChecking {
  ask: number;
}
export interface TuneChecked {
  ask: number;
  held: TuneHeld[];
  id: string;
  /** The page's read of it failed: nothing was read. */
  unseen: boolean;
}

/**
 * Where the page asks the host to trace an element: an action beside its
 * artifact's doc on its own origin (`<artifact path>/tune`, `POST` a
 * {@link TuneAsk}, answered a {@link TuneTraced}), which the hub answers
 * through the workspace's stage host.
 */
export const TUNE_TRACE_ACTION = "/tune";

/** Where the daemon asks the stage host to trace (`POST` a {@link TuneAsk}), next to the stage: under the hub's own prefix, so no preview reaches it. */
export const TUNE_PATH = "/__cawco/tune";

/** The daemon's control method that asks a workspace's stage host to trace an element. */
export const STAGE_TUNE = "stageTune";

/* --- A keep ---------------------------------------------------------- */

/** A kept change as the host writes it: the plan its trace made, and the step it moves to, by token. */
const KEPT_CHANGE = object({ plan: string(), step: string() });

/** What a keep writes ({@link TUNE_SELECTED}'s sources' plans, each with its step): one variant of core stage.ts `SheetWrite`. */
const KEEP = object({
  changes: array(KEPT_CHANGE),
  undo: optional(array(string())),
});
export interface TuneKeep {
  changes: { plan: string; step: string }[];
  /** Writes to put back (each a `TuneWrote.undo`): their text as it stood before, where the written text still stands. */
  undo?: string[];
}

/** One change the host wrote: where, which property, from → to, at which scope; what the session is told. */
const WROTE = object({
  change: optional(number()),
  file: string(),
  lines: object({ from: number(), to: number() }),
  property: picklist(TUNE_PROPERTIES),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  from: string(),
  to: string(),
  scope: picklist(TUNE_SCOPES),
  removed: optional(boolean()),
  at: optional(number()),
  undo: optional(string()),
});
export interface TuneWrote {
  /** When its file was written, epoch ms by the clock of the machine that holds it: a dev server there stamps its updates by the same one. */
  at?: number;
  /** Which of the keep's changes it is, by its place there. */
  change?: number;
  file: string;
  /** What stood there: the step's class or value it replaced, or the class or declaration a removal took away. */
  from: string;
  lines: { from: number; to: number };
  property: TuneProperty;
  /** A removal: `sides` of `property` taken away, `to` the classes or declarations of the sides that stay (none where every side went). */
  removed?: boolean;
  scope: TuneScope;
  sides: TuneSide[];
  to: string;
  /** How to put the write back: its file, the text it wrote with the text round it, and the text it replaced (a keep's `undo`). */
  undo?: string;
}

/** What a keep did: each change written, and each refused by its place in the keep; each write it was asked to put back, put back or not with why. */
const WRITTEN = object({
  tuned: array(WROTE),
  refused: array(object({ change: number(), refusal: REFUSAL })),
  undone: optional(
    array(
      object({
        at: optional(number()),
        file: string(),
        done: boolean(),
        why: nullable(string()),
      })
    )
  ),
});
export interface TuneWritten {
  refused: { change: number; refusal: TuneRefusal }[];
  tuned: TuneWrote[];
  undone?: {
    /** When its file was written, as {@link TuneWrote.at} says; none for one left as it stood. */
    at?: number;
    done: boolean;
    file: string;
    why: string | null;
  }[];
}

/* --- Readers --------------------------------------------------------- */

/** A value read as `schema` says, or null. The schema reads a `T`: one left behind as its type changed refused every message of the new shape. */
const readAs =
  <T>(schema: GenericSchema<unknown, T>) =>
  (value: unknown): T | null => {
    const read = safeParse(schema, value);
    return read.success ? read.output : null;
  };

/** The page's ask, as the host reads its body; null for any other shape. */
export const tuneAskOf = readAs<TuneAsk>(ASK);
/** The host's trace, as the page reads it; null for any other shape. */
export const tuneTracedOf = readAs<TuneTraced>(TRACED);
/** What a keep wrote, as the hub reads it; null for any other shape. */
export const tuneWrittenOf = readAs<TuneWritten>(WRITTEN);

/** The schemas the control's arguments are read by (core control-args.ts). */
export const TUNE_SCHEMAS = { ask: ASK, keep: KEEP } as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const CHANGE = object({
  property: picklist(TUNE_PROPERTIES),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  scope: picklist(TUNE_SCOPES),
  source: number(),
  step: string(),
});
const readChange = readAs<TuneChange>(CHANGE);

/** A change a page kept (its after-keep check, across a reload), as it reads it back; null for any other shape. */
export const tuneChangeOf = readChange;

/** The changes a message carries; null when one is in no shape a change has. */
const changesOf = (value: unknown): TuneChange[] | null => {
  if (!Array.isArray(value)) {
    return null;
  }
  const changes = value.map(readChange);
  return changes.every((one) => one !== null) ? changes : null;
};

const askOf = (value: Record<string, unknown>): number | null =>
  typeof value.ask === "number" ? value.ask : null;

/** The panel's pick switch, as the page reads it. */
export const tunePickOf = (value: unknown): TunePick | null =>
  isRecord(value) && typeof value.on === "boolean" ? { on: value.on } : null;

/** A point to choose at, or a chosen element to read again, as the page reads it. */
export const tuneSelectOf = (value: unknown): TuneSelect | null => {
  if (!isRecord(value)) {
    return null;
  }
  const ask = askOf(value);
  if (ask !== null && typeof value.id === "string") {
    return value.step === "parent" || value.step === "child"
      ? { ask, id: value.id, step: value.step }
      : { ask, id: value.id };
  }
  return ask !== null &&
    typeof value.x === "number" &&
    typeof value.y === "number"
    ? { ask, x: value.x, y: value.y }
    : null;
};

const STEP = object({ name: string(), token: string(), value: string() });
const SIDES = array(picklist(TUNE_SIDE_NAMES));
const GRIP_STATE = object({
  changed: boolean(),
  lines: array(string()),
  manual: nullable(string()),
  off: nullable(string()),
  offer: object({
    change: object({
      chosen: number(),
      kind: OFFER_KIND,
      places: array(
        object({
          at: string(),
          index: number(),
          note: nullable(string()),
          set: string(),
        })
      ),
      why: string(),
    }),
    remove: nullable(object({ alone: SIDES, sides: SIDES })),
  }),
  pending: boolean(),
  removed: SIDES,
  said: string(),
  short: string(),
  steps: array(STEP),
  token: nullable(string()),
  value: string(),
  was: string(),
});
const OUTLINE = object({
  property: picklist(TUNE_PROPERTIES),
  scope: picklist(TUNE_SCOPES),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  source: number(),
});
const MARK = object({
  id: nullable(string()),
  tag: string(),
  scope: picklist(TUNE_SCOPES),
  outline: nullable(OUTLINE),
  grips: object({
    across: GRIP_STATE,
    down: GRIP_STATE,
    corner: GRIP_STATE,
    gap: GRIP_STATE,
    margin: GRIP_STATE,
  }),
});
/** A mark, as the page reads it. */
export const tuneMarkOf = readAs<TuneMark>(MARK);

/* --- What the page answers, as the panel reads it (the page is not trusted) */

const REACHED = object({
  at: string(),
  beaten: nullable(BEATEN),
  covers: COVERS,
  beyond: array(string()),
  files: array(string()),
  note: nullable(string()),
  plan: string(),
  set: string(),
  steps: array(string()),
  still: array(string()),
  gives: record(string(), string()),
  rebuild: nullable(REBUILD),
});
const REMOVE_REACHED = object({
  step: optional(nullable(string())),
  alone: SIDES,
  at: string(),
  beyond: array(string()),
  covers: COVERS,
  files: array(string()),
  note: nullable(string()),
  plan: string(),
  set: string(),
});
/** An offer as the panel reads it (the page is not trusted with its shape either). */
const CHANGE_READ = object({
  kind: OFFER_KIND,
  sources: array(REACHED),
  why: string(),
  brief: string(),
});
const REMOVE_READ = nullable(
  object({
    kind: OFFER_KIND,
    sources: array(REMOVE_REACHED),
    why: string(),
    brief: string(),
  })
);
const PART = object({
  each: array(
    object({ sides: array(picklist(TUNE_SIDE_NAMES)), value: string() })
  ),
  fallbacks: array(
    object({
      from: nullable(string()),
      kind: picklist(["rule", "inherited", "default"]),
      sides: array(picklist(TUNE_SIDE_NAMES)),
      value: string(),
    })
  ),
  field: string(),
  inherited: nullable(string()),
  off: nullable(string()),
  offers: object({
    change: object({ line: CHANGE_READ, every: CHANGE_READ }),
    remove: object({ line: REMOVE_READ, every: REMOVE_READ }),
  }),
  set: string(),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  step: nullable(string()),
  value: string(),
});
const SELECTION = object({
  at: string(),
  id: string(),
  ladder: object({ child: boolean(), parent: boolean() }),
  name: string(),
  properties: array(
    object({
      parts: array(PART),
      property: picklist(TUNE_PROPERTIES),
      steps: array(STEP),
    })
  ),
});
const SELECTED = union([
  object({
    ask: number(),
    own: optional(string()),
    lines: record(string(), string()),
    selection: nullable(SELECTION),
  }),
  object({ ask: number(), own: optional(string()), refusal: REFUSAL }),
]);
/** The page's chosen element, or why it can't be chosen, as the panel reads it. */
export const tuneSelectedOf = readAs<TuneSelected>(SELECTED);
/** Which changes the page drew, as the panel reads it. */
export const tunePreviewedOf = readAs<TunePreviewed>(PREVIEWED);
/** What the written changes gave on the page, as the panel reads it. */
export const tuneCheckedOf = readAs<TuneChecked>(
  object({
    ask: number(),
    id: string(),
    unseen: boolean(),
    held: array(
      object({
        change: CHANGE,
        held: nullable(boolean()),
        missed: number(),
        moved: optional(array(string())),
        unread: optional(picklist(TUNE_UNREAD)),
      })
    ),
  })
);
/** A keep's check made, as the panel reads it. */
export const tuneCheckingOf = readAs<TuneChecking>(object({ ask: number() }));
/** A read under way, as the panel reads it. */
export const tuneReadingOf = readAs<TuneReading>(object({ name: string() }));
/** A grip moved or acted on, as the panel reads it. */
export const tuneGrippedOf = readAs<TuneGripped>(
  object({
    id: string(),
    grip: picklist(TUNE_GRIPS),
    by: optional(number()),
    step: optional(string()),
    point: optional(nullable(string())),
    remove: optional(array(picklist(TUNE_SIDE_NAMES))),
    reset: optional(boolean()),
    source: optional(number()),
  })
);

/**
 * What the panel tells the session about Tune beyond a keep's own record
 * (the hub owes each one to it as a save): a kept change the page read and
 * found missing on `missed` of the elements it should move, or moving
 * longhands it wasn't offered for (`moved`); a kept change
 * whose read on the page failed (`unseen`); one whose check read none of its
 * elements (`unchecked`, {@link TuneUnread} saying why); or the person's
 * Ask the agent on a value Tune can't write, its pin's words whole.
 */
export type TuneTold =
  | { kind: "missed"; missed: number; moved?: string[]; wrote: TuneWrote }
  | { kind: "unseen"; wrote: TuneWrote }
  | { kind: "unchecked"; why: TuneUnread; wrote: TuneWrote }
  | { kind: "ask"; pin: string };

/** A preview ask, as the page reads it. */
export const tunePreviewOf = (value: unknown): TunePreview | null => {
  if (!isRecord(value) || typeof value.id !== "string") {
    return null;
  }
  const ask = askOf(value);
  const changes = changesOf(value.changes);
  const set = Array.isArray(value.set)
    ? value.set.filter((one) => typeof one === "number")
    : [];
  return ask === null || changes === null
    ? null
    : { ask, id: value.id, changes, set };
};

/** A clear, as the page reads it. */
export const tuneClearOf = (value: unknown): TuneClear | null => {
  if (!isRecord(value)) {
    return null;
  }
  const ask = askOf(value);
  return ask !== null && (typeof value.id === "string" || value.id === null)
    ? { ask, id: value.id, ...(value.gone === true ? { gone: true } : {}) }
    : null;
};

/** A keep's word to the page, as the page reads it. */
export const tuneKeptOf = (value: unknown): TuneKeptMessage | null => {
  if (!isRecord(value) || typeof value.id !== "string") {
    return null;
  }
  const ask = askOf(value);
  const changes = changesOf(value.changes);
  return ask === null || changes === null
    ? null
    : {
        ask,
        id: value.id,
        beside: (Array.isArray(value.beside) ? value.beside : []).flatMap(
          (one: unknown) => {
            const others = isRecord(one) ? changesOf(one.changes) : null;
            return isRecord(one) && typeof one.id === "string" && others
              ? [{ changes: others, id: one.id }]
              : [];
          }
        ),
        changes,
        by: value.by === "agent" ? "agent" : "tune",
        since: typeof value.since === "number" ? value.since : Date.now(),
      };
};

const WROTE_AT = object({
  since: number(),
  until: number(),
  unwritten: array(object({ ask: number(), changes: array(CHANGE) })),
  wrote: array(object({ at: number(), file: string() })),
});
export const tuneWroteAtOf = readAs<TuneWrittenMessage>(WROTE_AT);

/* --- The host's plan of a write -------------------------------------- */

/**
 * How the host writes one source, made by its trace and read back on a
 * keep (the page and the panel carry it as `plan`, untouched):
 *
 * - `file`: where, from the toolchain root; `start`/`end` the span the
 *   edit replaces, `text` what stood there at the trace, `anchor` a longer
 *   stretch round it (the whole literal or declaration, a start tag) that
 *   is found again, and the span with it, when an edit elsewhere in the
 *   file moved it.
 * - `edit`: what is written in the span for a step: the class with the
 *   step's key (`class`, from `candidate` with `{key}` standing for it), a
 *   class added (`add`: the span is where it goes, written `prefix`, class,
 *   `suffix`), a `class` key added to a variants call, a style directive,
 *   or a declaration's value (`value`, its other sides kept from
 *   `sides`).
 * - `from`: what the session is told it was; `keys` each step's token and
 *   the text its key writes; `property`, `sides`, `scope` what it moved.
 */
export interface TunePlan extends TunePlanned {
  /** What else the same step writes in the file, each a place of its own: the rule's other declarations that give the part's other sides (`padding-right` beside `padding-left`), what opens round an expression a class is added to. Written with the plan's own, or none of it is. */
  also?: TunePlanned[];
  anchor: { start: number; end: number; text: string };
  /** The version of the file's text its offsets are of ({@link TuneTexts}): an edit since moves them (agent since.ts). */
  at: string;
  /** The widths a class it writes is for: what its list gives at every other stands as it was. */
  covers?: TuneCovers;
  /** It writes a CSS value (a rule's declaration, an inline style), not a class: a typed value goes in as it is. */
  css: boolean;
  file: string;
  /** The flow of the element it was made for, by which a logical name in what it writes is read ({@link TuneAsk.flow}). */
  flow: Flow;
  from: string;
  /** Each step's token, and the text it writes for `{step}`. */
  keys: Record<string, string>;
  /** The project's mergers it goes through, by their names in the stage host that made it (agent setter/merger.ts); empty for one that can't be called. */
  mergers?: string[];
  /** Whether what a class is added to merges it with the element's others; null, or absent, where that isn't known. */
  merges?: boolean | null | undefined;
  /** For a class added at a component's use, whose tag `anchor` is: the prop it goes in. */
  prop?: string;
  property: TuneProperty;
  scope: TuneScope;
  sides: TuneSide[];
  /** The stylesheet the project's Tailwind was loaded from, from the toolchain root; null where none was. */
  tailwind: string | null;
  /** The class a value typed by hand is written as, where a class is written: `{class}` the property's own for it (`desk:{class}`, under the variants and importance every step's class has), or `{value}` the value in a variable's (`[--btn-gap:{value}]`) or in another utility's (`space-y-[{value}]`); empty where a CSS value is written. */
  typed: string;
}

/** One stretch of the file a plan writes: where it stands, the text there at the trace, and what goes in its place. */
export interface TunePlanned {
  /** A write in, beside or after a rule's or a style's declaration: its name, and its value as the trace read it from `start` in the file, by which a keep is checked to move no longhand it doesn't offer. */
  declared?: { name: string; start: number; text: string };
  end: number;
  start: number;
  text: string;
  /** What goes in the span for a step: `{step}` stands for the step's text from `keys`. */
  write: string;
}

/** A plan as the page and panel carry it. */
export const planText = (plan: TunePlan): string => JSON.stringify(plan);

const PLANNED = {
  start: number(),
  end: number(),
  text: string(),
  write: string(),
  declared: optional(
    object({ name: string(), start: number(), text: string() })
  ),
};
const PLAN = object({
  ...PLANNED,
  also: optional(array(object(PLANNED))),
  covers: optional(COVERS),
  css: boolean(),
  tailwind: nullable(string()),
  file: string(),
  at: string(),
  anchor: object({ start: number(), end: number(), text: string() }),
  typed: string(),
  flow: picklist(FLOWS),
  keys: record(string(), string()),
  from: string(),
  merges: optional(nullable(boolean())),
  mergers: optional(array(string())),
  prop: optional(string()),
  property: picklist(TUNE_PROPERTIES),
  sides: array(picklist(TUNE_SIDE_NAMES)),
  scope: picklist(TUNE_SCOPES),
});

/** A plan read back on a keep; null for text that is none. */
export const planOf = (text: string): TunePlan | null => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return readAs<TunePlan>(PLAN)(value);
};

/** Prefix marking a manual (off-token) CSS value carried in a change's `step` field. */
const MANUAL_PREFIX = "raw:";

export const isManualStep = (step: string): boolean =>
  step.startsWith(MANUAL_PREFIX);

export const manualValueOf = (step: string): string | null =>
  isManualStep(step) ? step.slice(MANUAL_PREFIX.length) : null;

export const manualStep = (value: string): string =>
  `${MANUAL_PREFIX}${value.trim()}`;

const PLAIN_NUMBER = /^-?(?:\d+|\d*\.\d+)$/u;
const CSS_LENGTH =
  /^-?(?:\d+|\d*\.\d+)(?:px|rem|em|%|vw|vh|dvw|dvh|svw|svh|ch|ex)$/iu;
/** What a colour or a shadow is typed with: nothing that ends a declaration or opens a string. */
const TYPED_SAFE = /^[a-z0-9#(),.\s/%+*-]+$/iu;
/** What stands for another value, which no one can say is the property's: a variable, an environment's or an attribute's value, a condition. */
const STANDS_FOR = /(?:^|[^\w-])(?:var|env|attr|if)\(/iu;
/** The words every property takes, which name no value of one. */
const CSS_WIDE = /^(?:inherit|initial|unset|revert|revert-layer)$/iu;
const TYPED_LONGEST = 200;

/** Whether every bracket of `value` is closed, and none that wasn't opened: a browser closes what a value leaves open, and a stylesheet takes the rest of its rule for it. */
const closes = (value: string): boolean => {
  let open = 0;
  for (const one of value) {
    if (one === "(") {
      open += 1;
    } else if (one === ")") {
      open -= 1;
    }
    if (open < 0) {
      return false;
    }
  }
  return open === 0;
};

/** The browser's own word on whether it takes a value for a property; none on the stage host, which reads back what it writes. */
const { CSS: browserCss } = globalThis as {
  CSS?: { supports?: (property: string, value: string) => boolean };
};

/** Whether `value`, typed by hand, is a `kind` of one (`color`, whichever property's it is to be: `border-color` takes two), by what the browser that draws it says ({@link browserCss}). */
const isTaken = (kind: "box-shadow" | "color", value: string): boolean =>
  value.length <= TYPED_LONGEST &&
  TYPED_SAFE.test(value) &&
  closes(value) &&
  !(STANDS_FOR.test(value) || CSS_WIDE.test(value)) &&
  browserCss?.supports?.(kind, value) !== false;

/** Value `raw`, typed by hand for `property`, as it is written; null for one the property doesn't take. */
export function validManualValue(
  property: TuneProperty,
  raw: string
): string | null {
  const trimmed = raw.trim().replace(/\s+/gu, " ");
  if (!trimmed) {
    return null;
  }
  if (isColorProperty(property)) {
    return isTaken("color", trimmed) ? trimmed : null;
  }
  if (property === "box-shadow") {
    if (trimmed.toLowerCase() === "none") {
      return "none";
    }
    return isTaken("box-shadow", trimmed) ? trimmed : null;
  }
  const withUnit = PLAIN_NUMBER.test(trimmed) ? `${trimmed}px` : trimmed;
  if (!CSS_LENGTH.test(withUnit)) {
    return null;
  }
  const num = Number.parseFloat(withUnit);
  if (!Number.isFinite(num)) {
    return null;
  }
  if (num < 0 && property !== "margin") {
    return null;
  }
  if (num === 0) {
    return "0px";
  }
  return withUnit.toLowerCase();
}

/**
 * The utility roots Tailwind names a side set by, for each property with
 * sides: the root for a set of sides (by the sides joined, in the order
 * TUNE_SIDES writes them: `right,left` is `px`).
 */
export const TUNE_ROOTS: Partial<Record<TuneProperty, Record<string, string>>> =
  {
    padding: {
      "top,right,bottom,left": "p",
      "right,left": "px",
      "top,bottom": "py",
      top: "pt",
      right: "pr",
      bottom: "pb",
      left: "pl",
    },
    margin: {
      "top,right,bottom,left": "m",
      "right,left": "mx",
      "top,bottom": "my",
      top: "mt",
      right: "mr",
      bottom: "mb",
      left: "ml",
    },
    gap: { "row,column": "gap", column: "gap-x", row: "gap-y" },
    radius: {
      "top-left,top-right,bottom-right,bottom-left": "rounded",
      "top-left,top-right": "rounded-t",
      "bottom-right,bottom-left": "rounded-b",
      "top-left,bottom-left": "rounded-l",
      "top-right,bottom-right": "rounded-r",
      "top-left": "rounded-tl",
      "top-right": "rounded-tr",
      "bottom-right": "rounded-br",
      "bottom-left": "rounded-bl",
    },
    "background-color": { all: "bg" },
    "border-width": {
      "top,right,bottom,left": "border",
      "right,left": "border-x",
      "top,bottom": "border-y",
      top: "border-t",
      right: "border-r",
      bottom: "border-b",
      left: "border-l",
    },
    "border-color": {
      "top,right,bottom,left": "border",
      "right,left": "border-x",
      "top,bottom": "border-y",
      top: "border-t",
      right: "border-r",
      bottom: "border-b",
      left: "border-l",
    },
    "outline-width": { all: "outline" },
    "outline-color": { all: "outline" },
    "box-shadow": { all: "shadow" },
  };

/** The utility root that writes exactly `sides` of `property` (`px` for padding across), null where no one does; a type size and a colour are `text`. */
export function utilityRoot(
  property: TuneProperty,
  sides: readonly TuneSide[]
): string | null {
  const roots = TUNE_ROOTS[property];
  return roots ? (roots[sidesKey(property, sides)] ?? null) : "text";
}

const NAMED_WIDTH: Record<string, string> = {
  "0px": "-0",
  "1px": "",
  "2px": "-2",
  "4px": "-4",
  "8px": "-8",
};

/**
 * The values a property with no scale of its own (no `--border-width-*`,
 * no `--shadow-*` tokens) is set to by name: the face's presets, and the
 * steps the host writes for them (each as `raw:<value>`, its class the
 * value's arbitrary or named utility).
 */
export const TUNE_PRESETS: Partial<
  Record<TuneProperty, readonly { name: string; value: string }[]>
> = {
  "border-width": [
    { name: "0", value: "0px" },
    { name: "1", value: "1px" },
    { name: "2", value: "2px" },
    { name: "4", value: "4px" },
  ],
  "outline-width": [
    { name: "0", value: "0px" },
    { name: "1", value: "1px" },
    { name: "2", value: "2px" },
    { name: "4", value: "4px" },
  ],
  "box-shadow": [
    { name: "xs", value: "0 1px 2px 0 rgb(0 0 0 / 0.06)" },
    {
      name: "sm",
      value: "0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)",
    },
    {
      name: "md",
      value: "0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)",
    },
    {
      name: "lg",
      value:
        "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
    },
    {
      name: "xl",
      value:
        "0 20px 25px -5px rgb(0 0 0 / 0.12), 0 8px 10px -6px rgb(0 0 0 / 0.1)",
    },
  ],
};

/** The custom properties that name a scale's family in a project without Tailwind (the guides' rule for spacing, stage-host canvas guides.ts). */
const TUNE_FAMILIES: Record<TuneScale, RegExp> = {
  spacing: /^--(?:spacing-)?space-[\w-]+$|^--spacing-[\w-]+$/u,
  radius: /^--(?:radius|rounded)-[\w-]+$/u,
  "font-size": /^--(?:text|font-size|fs|type)-[\w-]+$/u,
  color: /^--colou?r-[\w-]+$/u,
  "border-width": /^--border-width-[\w-]+$/u,
  shadow: /^--shadow-[\w-]+$/u,
};

/** Whether custom property `name` names a family of some scale's steps ({@link familySteps}). */
export const isFamilyStep = (name: string): boolean =>
  Object.values(TUNE_FAMILIES).some((family) => family.test(name));

const LEADING_DASHES = /^--/u;

/** A scale's steps among the custom properties the page's sheets declare (`declared`): those that name its family, each called by its name less the dashes. */
export const familySteps = (
  scale: TuneScale,
  declared: readonly string[]
): TuneStepName[] =>
  [...new Set(declared)]
    .filter((one) => TUNE_FAMILIES[scale].test(one))
    .map((one) => ({ token: one, name: one.replace(LEADING_DASHES, "") }));

/**
 * The steps a page names for a property on its own, where the host gives
 * none (it refused the trace): the project's tokens the page's sheets
 * declare for its scale, else Tune's presets for it, each a typed value
 * (`raw:<value>`); none where neither has one.
 */
export const pageSteps = (
  property: TuneProperty,
  declared: readonly string[]
): TuneStepName[] => {
  const named = familySteps(SCALE_OF[property], declared);
  return named.length > 0
    ? named
    : (TUNE_PRESETS[property] ?? []).map((preset) => ({
        token: manualStep(preset.value),
        name: preset.name,
        value: preset.value,
      }));
};

/** Maps a manual CSS value to its Tailwind v4 utility (`px-[13px]`, `border-2`, `shadow-none`, `bg-[#f5f3ee]`). */
export function arbitraryClassOf(
  property: TuneProperty,
  sides: readonly TuneSide[],
  cssValue: string
): string | null {
  const prefix = utilityRoot(property, sides);
  if (!prefix) {
    return null;
  }
  const value = cssValue.trim();
  if (property === "box-shadow" && value.toLowerCase() === "none") {
    return "shadow-none";
  }
  if (isColorProperty(property) && value.toLowerCase() === "transparent") {
    return `${prefix}-transparent`;
  }
  if (property === "border-width" || property === "outline-width") {
    const named = NAMED_WIDTH[value.toLowerCase()];
    if (named !== undefined) {
      return `${prefix}${named}`;
    }
  }
  const encoded = value.replace(/\s+/gu, "_");
  return `${prefix}-[${encoded}]`;
}

/** Whether a plan writes CSS values (a declaration's, an inline style's) rather than Tailwind classes. */
export const planWritesCssValue = (plan: TunePlan): boolean => plan.css;

/** A value typed by hand as {@link TunePlan.typed} writes it: `made` the property's own class for it. */
export const typedIn = (typed: string, made: string, value: string): string =>
  typed
    .replace("{class}", made)
    .replace("{value}", value.replace(/\s+/gu, "_"));

/** A value typed by hand where a declaration reads it (`TunePreviewRule.typed`). */
export const TYPED_VALUE = "{value}";
const CHANNELS_OF = `rgb(from ${TYPED_VALUE}`;
/** A colour typed by hand at the opacity `alpha`, which a class beside its own gives it: Tailwind 3 prints a colour's channels over a variable (`rgb(254 220 186 / var(--tw-bg-opacity, 1))`), which a later `bg-opacity-50` sets. */
export const typedAt = (alpha: string): string =>
  `${CHANNELS_OF} r g b / ${alpha})`;
/** The colours Tailwind 3 reads the channels of: a hex, a name, `rgb()` or `hsl()`, with no alpha of its own. One it doesn't stands as it is typed. */
const HAS_CHANNELS =
  /^(?:#(?:[0-9a-f]{3}|[0-9a-f]{6})|[a-z]+|(?:rgb|hsl)a?\((?:[^,/]+,){2}[^,/]+\)|(?:rgb|hsl)a?\([^,/]+\))$/iu;
/**
 * A shadow typed by hand, each layer's colour left to the class that
 * colours the element's shadows (`shadow-brand-700`): its own where none
 * does, or (`coloured`, Tailwind 3's second copy of it) that class's alone.
 */
export const TYPED_SHADOW = { coloured: "{shadow coloured}", own: "{shadow}" };
/** A part of a shadow's layer that is no colour: a length, or the side it falls on. */
const SHADOW_PART = /^(?:[-+.\d]|inset$|(?:calc|min|max|clamp)\()/iu;

/** A shadow layer that paints nothing, whatever colours the element's shadows. */
export const NO_SHADOW = "0 0 #0000";

const shadowPut = (value: string, coloured: boolean): string =>
  topLevel(value === NO_SHADOW ? "" : value, ",")
    .map((layer) => {
      const parts = topLevel(layer, " ");
      const own = parts.find((one) => !SHADOW_PART.test(one)) ?? "currentcolor";
      const colour = `var(--tw-shadow-color${coloured ? "" : `, ${own}`})`;
      return [...parts.filter((one) => one !== own), colour].join(" ");
    })
    .join(", ") || value;

/** Declaration `text` with the typed value `value` where it reads it. */
export const typedPut = (text: string, value: string): string =>
  text.startsWith(CHANNELS_OF) && !HAS_CHANNELS.test(value.trim())
    ? value
    : text
        .replaceAll(TYPED_VALUE, value)
        .replaceAll(TYPED_SHADOW.own, () => shadowPut(value, false))
        .replaceAll(TYPED_SHADOW.coloured, () => shadowPut(value, true));
/** Whether declaration `text` reads the value typed. */
export const readsTyped = (text: string): boolean =>
  [TYPED_VALUE, ...Object.values(TYPED_SHADOW)].some((one) =>
    text.includes(one)
  );

/** The key string a plan writes for `token` (either a named scale step or a validated manual value). */
export const planKeyOf = (plan: TunePlan, token: string): string | null => {
  if (Object.hasOwn(plan.keys, token)) {
    return plan.keys[token] ?? null;
  }
  const raw = manualValueOf(token);
  if (raw === null) {
    return null;
  }
  const valid = validManualValue(plan.property, raw);
  if (valid === null) {
    return null;
  }
  if (planWritesCssValue(plan)) {
    return valid;
  }
  if (!plan.typed.includes("{class}")) {
    return typedIn(plan.typed, "", valid);
  }
  const made = arbitraryClassOf(plan.property, plan.sides, valid);
  return made === null ? null : typedIn(plan.typed, made, valid);
};

/** The text a plan writes in its span for the step `token`; null for a token that is none of its steps. */
export const plannedText = (plan: TunePlan, token: string): string | null => {
  const key = planKeyOf(plan, token);
  return key === null ? null : plan.write.replaceAll("{step}", key);
};

/* --- Remove ---------------------------------------------------------- */

/** The step a removal takes: `remove` every side of the part, `remove:<sides>` (`remove:bottom`) those alone. */
const REMOVE = "remove";
const REMOVE_PREFIX = `${REMOVE}:`;

/** A removal's step: every side of the part (no sides), or the sides named. */
export const removeStep = (sides: readonly TuneSide[] = []): string =>
  sides.length === 0 ? REMOVE : `${REMOVE_PREFIX}${sides.join(",")}`;

/** Whether a change's step is a removal. */
export const isRemoveStep = (step: string): boolean =>
  step === REMOVE || step.startsWith(REMOVE_PREFIX);

/** `sides` in the order {@link TUNE_SIDES} writes `property`'s, each once. */
export const sidesInOrder = (
  property: TuneProperty,
  sides: readonly TuneSide[]
): TuneSide[] =>
  (TUNE_SIDES[property] as readonly TuneSide[]).filter((one) =>
    sides.includes(one)
  );

/** A set of sides as one key: their names in {@link TUNE_SIDES} order, joined. */
export const sidesKey = (
  property: TuneProperty,
  sides: readonly TuneSide[]
): string => sidesInOrder(property, sides).join(",");

/** The sides a removal step takes off a part of `sides`: every one for `remove`, the named ones for `remove:<sides>`; null for a step that is no removal, or names a side the part hasn't. */
export const removedSides = (
  step: string,
  sides: readonly TuneSide[]
): TuneSide[] | null => {
  if (step === REMOVE) {
    return [...sides];
  }
  if (!step.startsWith(REMOVE_PREFIX)) {
    return null;
  }
  const named = step.slice(REMOVE_PREFIX.length).split(",");
  const picked = sides.filter((one) => named.includes(one));
  return picked.length === named.length && picked.length > 0 ? picked : null;
};

/**
 * One place a removal deletes, as the host traced it: the class or the
 * declaration that writes the value (`start`/`end`, `text` as it stood),
 * found again by `anchor` where an edit elsewhere moved it.
 *
 * - `sides`: every side of the property it sets, in {@link TUNE_SIDES}
 *   order (`p-space-2` sets all four);
 * - `wipe`: what goes when every one of them goes: a declaration or a
 *   directive with what parts it from its neighbours; a class alone, whose
 *   space goes as the `list` it stands in is left (tune-edits.ts);
 * - `list`: the class list a class stands in, and what goes with its last
 *   class (`wipe`: its attribute, a class object's entry, its `@apply`);
 * - `keeps`: what it becomes when some of them go, by the sides that go
 *   ({@link sidesKey}): the classes or declarations of the sides that stay
 *   (`px-space-2 pt-space-2`). A set of sides missing can't go alone.
 */
export interface TuneRemoveSpan {
  anchor: { end: number; start: number; text: string };
  /** The version of the file's text its offsets are of ({@link TunePlan.at}). */
  at: string;
  end: number;
  file: string;
  keeps: Record<string, string>;
  list?: {
    end: number;
    start: number;
    wipe: { end: number; start: number; text: string } | null;
  };
  sides: TuneSide[];
  start: number;
  text: string;
  wipe: { end: number; start: number; text: string };
}

/** How the host writes a removal (the page and panel carry it as `plan`, untouched): the part's property and sides, and every place it deletes at the scope. */
export interface TuneRemovePlan {
  kind: "remove";
  property: TuneProperty;
  scope: TuneScope;
  sides: TuneSide[];
  spans: TuneRemoveSpan[];
  /** The stylesheet the project's Tailwind was loaded from ({@link TunePlan.tailwind}). */
  tailwind?: string | null;
}

const SPAN = object({ start: number(), end: number(), text: string() });
const REMOVE_PLAN = object({
  kind: literal("remove"),
  property: picklist(TUNE_PROPERTIES),
  scope: picklist(TUNE_SCOPES),
  sides: SIDES,
  tailwind: optional(nullable(string())),
  spans: array(
    object({
      file: string(),
      at: string(),
      start: number(),
      end: number(),
      text: string(),
      anchor: SPAN,
      list: optional(
        object({ start: number(), end: number(), wipe: nullable(SPAN) })
      ),
      wipe: SPAN,
      sides: SIDES,
      keeps: record(string(), string()),
    })
  ),
});

/**
 * What a place a removal deletes is written as once `goes` of its sides go:
 * nothing (its `wipe`) where every side it sets goes, else the classes or
 * declarations of the sides that stay ({@link TuneRemoveSpan.keeps}); null
 * where it can't be split so, or none of its sides go. The one rule the
 * page's offer and the keep's write both ask: a Remove it says null of is
 * the agent's before Keep.
 */
export const spanAfter = (
  span: TuneRemoveSpan,
  property: TuneProperty,
  goes: readonly TuneSide[]
): string | null => {
  const taken = span.sides.filter((side) => goes.includes(side));
  if (taken.length === 0) {
    return null;
  }
  return taken.length === span.sides.length
    ? ""
    : (span.keeps[sidesKey(property, taken)] ?? null);
};

/** A step's write beside a removal: what it puts where, for which sides of which property, a class or a CSS value. */
export interface TuneStepWrite {
  css: boolean;
  end: number;
  made: string;
  property: TuneProperty;
  sides: readonly TuneSide[];
  start: number;
}

/** Whether a step's write adds a class or a declaration right after the one `span` deletes, for sides of it, a class in the same states: the sides it writes again go with the removal, and what it adds takes the removed one's place. */
export const writesAgain = (
  span: TuneRemoveSpan,
  property: TuneProperty,
  step: TuneStepWrite
): boolean =>
  step.start === span.end &&
  step.end === span.end &&
  step.property === property &&
  step.sides.every((side) => span.sides.includes(side)) &&
  (step.css ||
    baseOf(step.made.trim()).variants === baseOf(span.text).variants);

/**
 * What a place is left as by a keep whose removals take `goes` of it and
 * whose steps write `again` sides of it right after ({@link writesAgain}):
 * those go too where what stays can be written without them, else both
 * stand, the step's after. Null where the sides that go can't go apart.
 */
export function spanLeft(
  span: TuneRemoveSpan,
  property: TuneProperty,
  goes: readonly TuneSide[],
  again: readonly TuneSide[]
): { again: boolean; kept: string } | null {
  const whole = spanAfter(span, property, [...goes, ...again]);
  const kept = whole ?? spanAfter(span, property, goes);
  return kept === null ? null : { again: whole !== null, kept };
}

/** A removal a keep makes: its plan, and the sides it takes. */
export interface TuneTaking {
  goes: readonly TuneSide[];
  plan: TuneRemovePlan;
}

/** A place a removal deletes as one key: two parts' Removes that delete it are one delete on a keep. */
export const spanKeyOf = (span: TuneRemoveSpan): string =>
  [span.file, span.start, span.end, span.text].join("\0");

/** The places every side of goes once a keep makes all of `taking`, each once: a class of both ways goes whole where one removal takes it across and another down. */
export function goneTogether(taking: readonly TuneTaking[]): TuneRemoveSpan[] {
  const places = new Map<
    string,
    { goes: TuneSide[]; property: TuneProperty; span: TuneRemoveSpan }
  >();
  for (const { goes, plan } of taking) {
    for (const span of plan.spans) {
      const key = spanKeyOf(span);
      const had = places.get(key)?.goes ?? [];
      places.set(key, {
        goes: [...had, ...goes],
        property: plan.property,
        span,
      });
    }
  }
  return [...places.values()].flatMap(({ goes, property, span }) =>
    spanAfter(span, property, goes) === "" ? [span] : []
  );
}

/** An `@utility`'s head as a removal's anchor opens with it, its name kept. */
const UTILITY_HEAD = /^\s*(@utility\s+[^\s{]+)\s*\{/u;
const CSS_COMMENT = /\/\*[\s\S]*?\*\//gu;

/** Each `@utility` that taking away `gone`, each a place whose every side goes, leaves with nothing in it, which Tailwind refuses to build, with those of them it holds: as a keep takes them away together (tune-edits.ts `placedEdits`). */
export const emptiedUtilities = (
  gone: readonly TuneRemoveSpan[]
): { name: string; spans: TuneRemoveSpan[] }[] => {
  const held = new Map<string, TuneRemoveSpan[]>();
  for (const span of gone) {
    const key = `${span.file}\0${span.anchor.start}`;
    held.set(key, [...(held.get(key) ?? []), span]);
  }
  return [...held.values()].flatMap((spans) => {
    const { start, text } = spans[0]?.anchor ?? { start: 0, text: "" };
    const [head, name] = text.match(UTILITY_HEAD) ?? [];
    if (!(head && name)) {
      return [];
    }
    const at = <T extends { end: number; start: number }>(one: T) => ({
      start: one.start - start,
      end: one.end - start,
    });
    const { edits } = placedEdits(
      text,
      spans.map(({ list, wipe }) => ({
        ...at(wipe),
        made: "",
        ...(list
          ? { list: { ...at(list), wipe: list.wipe && at(list.wipe) } }
          : {}),
      }))
    );
    const left = editedText(text, edits).out;
    const body = left.slice(head.length, left.lastIndexOf("}"));
    return body.replace(CSS_COMMENT, "").trim() === "" ? [{ name, spans }] : [];
  });
};

/** A removal's plan as the page and panel carry it. */
export const removePlanText = (plan: TuneRemovePlan): string =>
  JSON.stringify(plan);

/** A removal's plan read back on a keep; null for text that is none. */
export const removePlanOf = (text: string): TuneRemovePlan | null => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return readAs<TuneRemovePlan>(REMOVE_PLAN)(value);
};

/** Whether a computed value is nothing drawn: a zero length, `none`, or a colour with no ink. */
export const isNothing = (value: string): boolean => {
  const one = value.trim().toLowerCase();
  return (
    one === "" ||
    one === "none" ||
    one === "transparent" ||
    one === "rgba(0, 0, 0, 0)" ||
    (Number.parseFloat(one) === 0 && !one.includes(" "))
  );
};
