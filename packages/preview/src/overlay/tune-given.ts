/**
 * What a source gives a side of the element once it writes a step or a
 * typed value: the number and the colour Tune shows before a press, which
 * has to be the one the page computes after it.
 *
 * A step's own value (`space-1`, 4px) is what it gives only where the
 * source declares the side as the step itself (`padding-top:
 * var(--spacing-space-1)`). A class may make another value of it: at half
 * its alpha (`bg-red-50/50`), less the text's own room (a functional
 * `@utility`), each side its own share (`space-y-1` gives a child's bottom
 * margin 4px and its top none). So a source's declarations are the only
 * ones asked: where the side's isn't the step itself, every declaration the
 * source makes is measured on a box like the element (tune-outside.ts), as
 * it stands written.
 */

import { FLOWS, type Flow, isLogicalName } from "@cawco/core/flow";
import { styleOf } from "@cawco/core/realm";
import {
  longhandOf,
  manualValueOf,
  type TuneChange,
  type TuneGives,
  type TuneProperty,
  type TuneSide,
  type TuneSource,
  type TuneStepName,
  type TuneTracedWinner,
  validManualValue,
} from "@cawco/core/stage-tune";
import { flatParent } from "./tune-cascade";
import {
  logicalNamesOf,
  shorthandsOf,
  shownOf,
  varOf,
} from "./tune-cascade-names";
import type { Answer } from "./tune-cascade-read";
import type { Holds } from "./tune-holds";
import { declareOn, measureNodeIn } from "./tune-outside";

type Declared = [string, string];

/** One group of a field's sides as what it is given is asked: its side read, the values it goes through, and where the host writes. */
export interface GivenPart {
  answer: Answer;
  longhand: string;
  property: TuneProperty;
  sides: TuneSide[];
  traced: TuneTracedWinner | null;
}

/** One source's declarations on a measure node: what the element's longhand would compute with them. */
export interface GivenJob {
  declarations: readonly (readonly [string, string])[];
  key: string;
  longhand: string;
  property: TuneProperty;
}

/** One value read on a measure node as the element computes it (tune-outside.ts): its node put in the wrap, then its value. */
export interface Measure {
  key: string;
  /** The longhand read of it. */
  longhand: string;
  place: (wrap: HTMLElement) => () => string;
  /** What its node declares: the custom properties these read are the element's. */
  values: readonly string[];
}

/** What of the element says how a declaration shows on it: the line style that draws a width or hides it, and which way its text runs, by which a logical name is a side. */
type ShownBy = Pick<
  CSSStyleDeclaration,
  "borderStyle" | "direction" | "outlineStyle" | "writingMode"
>;

/** A measure for each job: what the element's longhand shows with its declarations, as it stands ({@link ShownBy}). */
export function jobMeasures(el: Element, jobs: readonly GivenJob[]): Measure[] {
  const { borderStyle, direction, outlineStyle, writingMode } = styleOf(el);
  return jobs.map((job) => ({
    key: job.key,
    longhand: job.longhand,
    values: job.declarations.map(([, value]) => value),
    place: (wrap) => {
      const node = jobNode(
        wrap,
        { borderStyle, direction, outlineStyle, writingMode },
        job
      );
      return () => shownOf(styleOf(node), job.longhand);
    },
  }));
}

function jobNode(
  wrap: HTMLElement,
  { borderStyle, direction, outlineStyle, writingMode }: ShownBy,
  job: GivenJob
): HTMLElement {
  const node = measureNodeIn(wrap);
  if (job.declarations.some(([name]) => isLogicalName(name))) {
    node.style.setProperty("direction", direction);
    node.style.setProperty("writing-mode", writingMode);
  }
  if (job.property === "border-width") {
    node.style.setProperty("border-style", borderStyle);
  } else if (job.property === "outline-width") {
    node.style.setProperty("outline-style", outlineStyle);
  }
  declareOn(node, job.declarations);
  return node;
}

/**
 * A write at a later link (a variable) reaches the longhand through the
 * links before it: each declared on its measure node too. One written on
 * an element of its own (`on`) reaches those that stand in it alone: what
 * an ancestor made of the variable, the element has as it was made.
 */
export const throughOf = (
  answer: Answer,
  link: number,
  on: Element | null = null
): (readonly [string, string])[] =>
  answer.links.slice(0, link).flatMap((one) => {
    if (!one.setter || (on && one.holder && !standsIn(one.holder, on))) {
      return [];
    }
    const { declared, value } =
      one.setter.kind === "rule" ? one.setter.declaration : one.setter;
    return [[declared, value] as const];
  });

/** Whether `el` is `holder` or stands in it, through the shadow roots between them. */
function standsIn(el: Element, holder: Element): boolean {
  for (let at: Element | null = el; at; at = flatParent(at)) {
    if (at === holder) {
      return true;
    }
  }
  return false;
}

/** The names a declaration may set `longhand` by in `flow`, its own and every shorthand's, kept: every step of every source is asked for each side's. */
const namesKept = new Map<string, Set<string>>();
const namesOfSide = (longhand: string, flow: Flow): Set<string> => {
  const key = `${longhand} ${flow}`;
  let names = namesKept.get(key);
  if (!names) {
    const own = [longhand, ...logicalNamesOf(longhand, flow)];
    names = new Set(own.flatMap((one) => [one, ...shorthandsOf(one)]));
    namesKept.set(key, names);
  }
  return names;
};

const SPACES = /\s+/gu;
const plain = (text: string): string => text.replace(SPACES, "").toLowerCase();

/** Whether a declaration gives a step as it stands: its token read whole, or the value it carries where the page can't resolve its token (core `STEP_NAME`). */
const isStep = (text: string, { token, value }: TuneStepName): boolean =>
  varOf(text) === token ||
  (value !== undefined && plain(text) === plain(value));

/** A typed value's place in what its source declares of it (core `TunePreviewRule.typed`). */
const TYPED_VALUE = "{value}";
/** A shadow layer that paints nothing. */
const NO_SHADOW = "0 0 #0000";

/** The names a source's own steps set the change's sides by, where those say them by the text's direction (`padding-inline-start`): each element a typed value lands on takes it on its own side, as it takes a step. None for a source that names the sides themselves. */
const logicalNames = (
  { preview: { steps } }: TuneSource,
  { property, sides }: Pick<TuneChange, "property" | "sides">
): string[] =>
  (Object.values(steps)[0] ?? [])
    .map(([name]) => name)
    .filter(
      (name) =>
        isLogicalName(name) &&
        sides.some((side) =>
          FLOWS.some((flow) =>
            namesOfSide(longhandOf(property, side), flow).has(name)
          )
        )
    );

/** A value typed by hand as `source` writes it: the change's sides, and what its class declares beside them (core `TunePreview.typed`), or what that says each side takes of it; null for a value the property can't take. */
function manualDeclarations(
  source: TuneSource,
  change: Pick<TuneChange, "property" | "sides">,
  manual: string
): TuneGives[] | null {
  const { typed } = source.preview;
  const valid = validManualValue(change.property, manual);
  if (valid === null) {
    return null;
  }
  // Among other layers (an element's ring beside its shadow), no shadow is a clear one.
  const put =
    change.property === "box-shadow" && valid === "none" ? NO_SHADOW : valid;
  const given = typed.map(([name, value, ...when]): TuneGives => [
    name,
    value.replaceAll(TYPED_VALUE, put),
    ...when,
  ]);
  if (typed.some(([, value]) => value.includes(TYPED_VALUE))) {
    return given;
  }
  const logical = logicalNames(source, change);
  const names =
    logical.length > 0
      ? logical
      : change.sides.map((side) => longhandOf(change.property, side));
  return [...given, ...names.map((name): TuneGives => [name, valid])];
}

/** Two values typed by hand no element shows both of, for every property: where a source gives a side the same for each (`space-y`'s top margin, `divide-y`'s top width), no value moves it. */
const TYPED_SAMPLES: Record<TuneProperty, [string, string]> = {
  padding: ["13px", "17px"],
  margin: ["13px", "17px"],
  gap: ["13px", "17px"],
  radius: ["13px", "17px"],
  "font-size": ["13px", "17px"],
  "border-width": ["13px", "17px"],
  "outline-width": ["13px", "17px"],
  color: ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
  "background-color": ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
  "border-color": ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
  "outline-color": ["rgb(1, 2, 3)", "rgb(4, 5, 6)"],
  "box-shadow": ["0 0 0 1px rgb(1, 2, 3)", "0 0 0 2px rgb(4, 5, 6)"],
};

const jobOf = (
  part: GivenPart,
  declarations: readonly Declared[]
): GivenJob => {
  const all = [
    ...throughOf(part.answer, part.traced?.link ?? 0),
    ...declarations,
  ];
  return {
    declarations: all,
    key: `given\u0000${part.longhand}\u0000${JSON.stringify(all)}`,
    longhand: part.longhand,
    property: part.property,
  };
};

/** What each step of each source of one element gives the side its part reads. */
export class Given {
  private readonly bySource = new WeakMap<
    TuneSource,
    { steps: Map<string, GivenJob>; typed: GivenJob[] }
  >();
  private values: ReadonlyMap<string, string> = new Map();
  private readonly holds: Holds;

  /** `holds`: the pick's judge of where a declaration counts (tune-holds.ts). */
  constructor(holds: Holds) {
    this.holds = holds;
  }

  /**
   * The measures `source` takes for `part`, whose sides stand in `flow`:
   * one for each step it makes another value of, and, where each side
   * takes its own share of a typed value, one for each of two typed ones.
   * Each of the declarations that count on `on`, where the source's class
   * stands.
   */
  ask(
    part: GivenPart,
    source: TuneSource,
    scale: readonly TuneStepName[],
    flow: Flow,
    on: Element
  ): GivenJob[] {
    const link = part.traced?.link ?? 0;
    const at = link > 0 ? part.answer.links[link]?.name : part.longhand;
    const names =
      link > 0 ? new Set([at ?? ""]) : namesOfSide(part.longhand, flow);
    const named = new Map(scale.map((step) => [step.token, step]));
    const steps = new Map<string, GivenJob>();
    for (const [token, gives] of Object.entries(source.preview.steps)) {
      // A step under a container condition the judge can't decide here gives nothing told: no measure, never one guessed.
      if (this.holds.undecided(on, gives)) {
        continue;
      }
      const declared = this.holds.on(on, gives);
      const text = declared.findLast(([name]) => names.has(name))?.[1];
      const step = named.get(token) ?? { name: token, token };
      if (text !== undefined && !isStep(text, step)) {
        steps.set(token, jobOf(part, declared));
      }
    }
    const shared =
      !this.holds.undecided(on, source.preview.typed) &&
      this.holds
        .on(on, source.preview.typed)
        .some(([, value]) => value.includes(TYPED_VALUE));
    const typed = (shared ? TYPED_SAMPLES[part.property] : []).flatMap(
      (sample) => {
        const gives = manualDeclarations(source, part, sample);
        return gives ? [jobOf(part, this.holds.on(on, gives))] : [];
      }
    );
    this.bySource.set(source, { steps, typed });
    return [...steps.values(), ...typed];
  }

  /** The measures' values, by their keys. */
  take(values: ReadonlyMap<string, string>): void {
    this.values = values;
  }

  /** What `source` gives its part's side for step `token`, where that isn't the step's own value; undefined where it is. */
  step(source: TuneSource | undefined, token: string): string | undefined {
    const job = source && this.bySource.get(source)?.steps.get(token);
    return job ? this.values.get(job.key) || undefined : undefined;
  }

  /** The one value `source` gives its part's side whatever is typed; null where a typed value moves it. */
  fixed(source: TuneSource): string | null {
    const [one, other] = this.bySource.get(source)?.typed ?? [];
    const value = one ? this.values.get(one.key) : undefined;
    return value && other && this.values.get(other.key) === value
      ? value
      : null;
  }
}

/** What a change gives where `source` writes it: the step's declarations as the host sent them, or a typed value's as its source writes it, each with where it counts (tune-holds.ts judges them on an element); null for a step it has none for, and for a Remove. */
export const stepGives = (
  source: TuneSource,
  change: Pick<TuneChange, "property" | "sides" | "step">
): TuneGives[] | null => {
  const manual = manualValueOf(change.step);
  const sent = source.preview.steps[change.step];
  if (sent) {
    return sent;
  }
  return manual === null ? null : manualDeclarations(source, change, manual);
};

/** What `part`'s side is given by a change `source` writes, as one measure. */
export const changeJob = (
  part: GivenPart,
  declarations: readonly Declared[]
): GivenJob => jobOf(part, declarations);
