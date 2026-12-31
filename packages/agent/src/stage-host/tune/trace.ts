/**
 * Tune's trace on the stage host (tsk-618, Decisions: "Finding the
 * declaration"; click-to-tune-mechanics.md §2, §3, §5): from the
 * declaration the page's cascade named for each part of a clicked
 * element's values, the place in source that sets it, the steps it may
 * move to, and, for each scope, what writes it and who it moves, or why it
 * can't be written.
 *
 * A class Tailwind makes is traced to the literals that hold it (source.ts),
 * a rule written in a file to its declaration (css-source.ts), an inline
 * style to the stamped tag. "Every use" writes where the value is set;
 * "This line" writes at the line that draws the element: the same place
 * when the value is set there, else a class added on that line (a `class`
 * key on a variants call, a class at a kit component's call site where the
 * component merges classes), or, where a scoped rule wins, a style
 * directive reading the token. Each write is a plan (core stage-tune
 * `TunePlan`) the keep carries back; nothing is offered that the host
 * can't trace and write.
 */

import { existsSync, statSync } from "node:fs";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { sameCondition, sameSelector, varOf } from "@cawco/core/css-compare";
import { type Flow, isLogicalName } from "@cawco/core/flow";
import {
  arbitraryClassOf,
  drawnBeside,
  isColorProperty,
  longhandOf,
  manualStep,
  packageOf,
  placesIn,
  planKeyOf,
  plannedText,
  planOf,
  planText,
  readsTyped,
  removePlanOf,
  removePlanText,
  SCALE_OF,
  sidesInOrder,
  sidesKey,
  spanAfter,
  stampKey,
  TUNE_PRESETS,
  TUNE_ROOTS,
  TUNE_SIDES,
  type TuneAsk,
  type TuneBeaten,
  type TuneCall,
  type TuneCovers,
  type TuneGives,
  type TuneHolder,
  type TuneLink,
  type TunePlan,
  type TunePreviewRule,
  type TuneProperty,
  type TuneReachRule,
  type TuneRebuild,
  type TuneRefusal,
  type TuneRemoval,
  type TuneRemoveSpan,
  type TuneScale,
  type TuneScope,
  type TuneSide,
  type TuneSinceAsk,
  type TuneSource,
  type TuneStamp,
  type TuneStepName,
  type TuneTaken,
  type TuneTakesAsk,
  type TuneTexts,
  type TuneTraced,
  type TuneTracedWinner,
  type TuneUnlined,
  type TuneWhen,
  type TuneWinner,
  type TuneWrap,
  TYPED_SHADOW,
  TYPED_VALUE,
  typedAt,
  typedIn,
  utilityRoot,
} from "@cawco/core/stage-tune";
import { baseOf } from "@cawco/core/tailwind-class";
import { STYLESHEET } from "@cawco/core/tune-files";
import { tuneWords as words } from "@cawco/core/words/tune";
import { HTML_FILE } from "@cawco/preview/html-places";
import { Effect } from "effect";
import { runPromise } from "../../daemon-runtime";
import { fromPromise } from "../../rejected";
import { vueUnplaced } from "../place-confirm";
import { appliedUnder, bodyTakenBy, classesIn } from "./applied";
import { callersOf } from "./callers";
import {
  APPLY,
  type Asked,
  appliedIn,
  type CssParse,
  type Written as DeclaredAt,
  declarationIn,
  declarationsIn,
  declarationsOf,
  type Found,
  rootDeclaration,
  sheetOrder,
  valueParts,
} from "./css-source";
import {
  type Built,
  builtWords,
  type Place,
  placeIn,
  readOnDisk,
} from "./generated";
import {
  asLocal,
  isModuleSheet,
  type ModuleNames,
  moduleNames,
} from "./module-names";
import { listsMerged, ordersTurned, placesOf } from "./order";
import {
  type CssPipeline,
  compileServed,
  type ServedClass,
  servedClass,
  valueClass,
} from "./pipeline";
import { rulesMatching, SKIPPED, stylesheetsIn } from "./rule-search";
import { manifestTailwind, type Step, stepCss, stepsOf } from "./scale";
import { overriddenElsewhere, type Readers } from "./setter/elsewhere";
import { droppedFor, setBy } from "./setter/merged";
import { TuneProject } from "./setter/project";
import {
  elementsAt,
  type LineFacts,
  type LineMerges,
  type LiteralSpan,
  type SetterAnswer,
  type SetterElement,
  type SetterWinner,
  settersOf,
  takesWrite,
  type WritePlace,
} from "./setter/setters";
import { placesUnlined } from "./setter/unlined";
import {
  type Beneath,
  isProjectUtility,
  pastClass,
  type UtilitySetter,
} from "./setter/utility";
import type { Open } from "./setter/walk";
import {
  componentOf,
  declarationsAs,
  declarationsFor,
  declaredIn,
  fedBy,
  givesLonghand,
  isCustomProperty,
  longhandsOf,
  placeInBox,
  propertyName,
} from "./shorthand";
import {
  elementSince,
  filesSince,
  isEditedSince,
  startTagOf,
  versionRead,
} from "./since";
import {
  attributeName,
  attributesOf,
  type Code,
  childrenOf,
  elementAt,
  elementAtOffset,
  findNode,
  type Hit,
  isImportantDirective,
  lineAt,
  type Node,
  nameOf,
  nodeAt,
  nodesAt,
  offsetAt,
  type Parsers,
  propertiesOf,
  propsOf,
  type Reader,
  readCodeCached,
  type Shared,
  sharedAt,
  tagNameOf,
  textOf,
} from "./source";
import { stepCheck } from "./step-check";
import { placedStamp } from "./svelte-place";
import {
  COLOUR_SAMPLE,
  classAs,
  classOf,
  cssOfMany,
  overridden,
  ownVariablesIn,
  PLAIN,
  readsStep,
  rootOfClass,
  rootSwapped,
  sampleOf,
  servedAt,
  servedToken,
  stateVariantsOf,
  stepClass,
  type Tailwind,
  tailwindAt,
  themeValueOf,
  underVariants,
  valueKey,
  variantsBefore,
  variantsOf,
  type Written,
  withoutDeclarations,
  withThemeValues,
  writtenAfter,
  writtenBy,
  writtenPlainly,
} from "./tailwind";
import { isTailwind3, preflightOf } from "./tailwind-v3";
import { sourceText } from "./text";
import { variantsPlaced } from "./variants";
import { vueUsePlaced } from "./vue-uses";
import { givenByEach, movedElsewhere } from "./widths";
import { writesSaid } from "./write";

/** What the trace reaches of the stage host: its root, the project's resolver and parsers, and its CSS pipeline. */
export interface TuneHost {
  /** The project's own parsers for its component files. */
  parsers: () => Promise<Parsers>;
  /** The dev server's CSS pipeline (pipeline.ts); null on a stage that runs none (a tune-only stage's page is the project's own server's). */
  pipeline: () => CssPipeline | null;
  postcss: () => Promise<CssParse>;
  resolve: (source: string, importer: string) => Promise<string | null>;
  root: string;
}

/** Why a scope can't be written, and the places the value could come from that the agent's brief names. */
type Refusal = TuneRefusal & { candidates?: string[] };

/** A scope refused, thrown from inside its trace. */
class Refused extends Error {
  readonly refusal: Refusal;
  constructor(said: Refusal, options?: ErrorOptions) {
    super(said.words, options);
    this.refusal = said;
  }
}

/** A scope traced: writable at one source, or at several places he picks among (a setter not proven among writable holders); or refused. */
type Scoped =
  | { sources: TuneSource[]; writable: true }
  | { refusal: Refusal; writable: false };

/** Remove at a scope traced: what it deletes, or why it can't. */
type RemoveScoped =
  ({ removable: true } & TuneRemoval) | { refusal: Refusal; removable: false };

/** A refusal with what the person can do instead. */
const refusalOf = (
  code: string,
  said: string,
  offers: TuneRefusal["offers"],
  pin: string
): TuneRefusal => ({ code, words: said, offers, pin });

/** Everything one trace reads. */
interface Ctx {
  /** Each winner's setter answers, by its chain's links (null for a link no rule sets): the class path's one source of where a class is written. */
  answers: Map<TuneWinner, (SetterAnswer | null)[]>;
  /** What each style of the project applies as it stands now (applied.ts), read once a trace. */
  applied: ReadonlyMap<string, string[]>;
  ask: TuneAsk;
  /** The ask as the page sent it: its places as the page named them, before any was put right or left out ({@link askPlaced}). */
  asked: TuneAsk;
  css: CssParse;
  host: TuneHost;
  /** Where This line can add a class to the clicked element (setter/setters.ts `lineFacts`); null where its place isn't confirmed. */
  line: LineFacts | null;
  /** The names the CSS Modules of the ask's rules serve their classes under, by the sheet the page names each by (module-names.ts). */
  modules: ReadonlyMap<string, ModuleNames>;
  reader: Reader;
  /** The classes the trace draws that the pipeline hasn't compiled yet ({@link pipelineServed}); null where the stage runs no pipeline. */
  served: { missed: Set<string> } | null;
  /** Each answer that is a slot's (setter/setters.ts `slotOf`), with the slot's tag, and where This line can add a class to an element drawn there. */
  slots: ReadonlyMap<SetterAnswer, SlotAt>;
  tw: Tailwind | null;
}

/** A slot's tag as an element drawn there stands: its place, its use sites, and its {@link Ctx.line}. */
interface SlotAt extends Pick<TuneWrap, "calls" | "stamp"> {
  line: LineFacts | null;
}

/**
 * Class `made` as the project's CSS pipeline serves it once written
 * (pipeline.ts): what the page draws, measures and keeps of it. Null where
 * the stage runs no pipeline or it serves no rule of the class, and where
 * the class isn't compiled yet: the trace then compiles it and runs again
 * ({@link traced}).
 */
function pipelineServed(ctx: Ctx, made: string): ServedClass | null {
  if (!(ctx.served && ctx.tw)) {
    return null;
  }
  const served = servedClass(ctx.tw, made);
  if (served === undefined) {
    ctx.served.missed.add(made);
    return null;
  }
  return served;
}

/**
 * A declaration written in a rule of file `file`, as the page will serve
 * it: through the project's CSS pipeline where the file is one of the
 * Tailwind entry's sheet (the entry, or a file it imports, which its build
 * inlines), compiled as an arbitrary property's class ({@link valueClass});
 * else, or where no class can carry the value, as written.
 */
function pipelineValue(
  ctx: Ctx,
  file: string,
  [property, value]: [string, string]
): [string, string] {
  const { tw } = ctx;
  const candidate =
    tw && sheetOrder(tw.entry).includes(file)
      ? valueClass(tw, property, value)
      : null;
  const served = candidate ? pipelineServed(ctx, candidate) : null;
  const one = served?.written.findLast(
    (each) =>
      each.property === property &&
      candidate !== null &&
      countsWhere(each, candidate) === null
  );
  return [property, one?.value ?? value];
}

/** The element a value is set on: the clicked one, or the ancestor it inherits from. */
interface Owner {
  calls: TuneCall[];
  classes: string[];
  name: string;
  stamp: TuneStamp;
}

/**
 * A write in the token source a generated file copies ({@link unbuilt}):
 * what builds the file and the file, from the root; and the rules the file
 * prints the declaration into, each a rule of the generated file that
 * declares the property with the source's value, as the page compares it.
 */
interface Rebuilt {
  by: string | null;
  copies: { chain: string[]; conditions: string[]; file: string }[];
  file: string;
}

/** Where a part's value is set, as the trace placed it. */
type Setter =
  | ({
      kind: "class";
      link: TuneLink;
      /** What the class stands among: the element that carries it, or the body whose `@apply` lists it ({@link heldIn}), its classes the ones that compete with it. */
      owner: Owner;
      /** The class, as the element carries it, or the `@apply` lists it. */
      token: string;
      /** The group rules round the `@apply` that lists it, in its body, outermost first; none for a class on an element. */
      within?: readonly string[];
    } & Served)
  | {
      /** Where the page's sheet names no file (a bundler's chunk), the other rules of the project's written the same (rule-search.ts): places the person picks among. */
      also?: Found[];
      /** The generated file the page's rule stands in, where `found` is the source declaration it copies ({@link declaredFrom}). */
      built: Rebuilt | null;
      found: Found;
      kind: "rule";
      link: TuneLink;
      owner: Owner;
      scoped: boolean;
    }
  | { kind: "inline"; link: TuneLink; owner: Owner }
  | { kind: "default"; link: TuneLink; owner: Owner };

/** A component's style block's sheet: Svelte's `<file>.svelte?svelte&type=style&lang.css`, Vue's `<file>.vue?vue&type=style&index=0&scoped=…`, Astro's `<file>.astro?astro&type=style&index=0&lang.css`. */
const STYLE_SHEET =
  /\.(?:svelte\?svelte|vue\?vue|astro\?astro)&type=style(?:&index=(\d+))?/u;
const PREPROCESSED = /\.(?:s[ac]ss|less|styl(?:us)?)$/u;
const QUERY = /\?.*$/u;
const LEADING_SLASH = /^\//u;
/** A file's extension, which a library's component name (`Button.js`) leaves off. */
const EXTENSION = /\.[^.]+$/u;
/** A width condition's lower bound and its unit: `width >= 900px`, `min-width: 48rem`. */
const MIN_WIDTH = /(?:width\s*>=?|min-width:)\s*(\d+(?:\.\d+)?)(px|r?em)/u;
/** A font-relative length in a media query is of the browser's own type size, whatever the page sets. */
const MEDIA_EM_PX = 16;
/** A media condition turned over: what it bounds is the other side. */
const NEGATED = /\bnot\b/u;
const IMPORTANT_TAIL = /\s*!important\s*$/u;
const IMPORTANT_HEAD = /^\s*!\s*important/iu;
const SPACES = /\s+/u;
/** What stands between classes in a planned write: white space, and the quotes, backticks and braces of an attribute or key it adds. */
const CLASS_BOUNDS = /[\s"`{}]+/u;
const SPACE_RUNS = /\s+/gu;
/** Where an `@apply`'s list ends: its `;`, or its block's brace where it has none. */
const APPLY_END = /[;}]/u;
/** A negative utility's sign before its root (`-mx` of `-mx-inside`). */
const NEGATIVE_ROOT = /^-/u;
/** A class a `class:` directive can name: no variant, no bracket. */
const DIRECTIVE_CLASS = /^[\w-]+$/u;
/** The theme namespaces whose presence marks a stylesheet as a Tailwind entry. */
const THEME_MARKS = ["--spacing", "--color"] as const;

/**
 * The file a sheet names, absolute; null for an address no file of the
 * project stands behind. A link's address names the file at its path from
 * the root where one stands there (a server that sends the project's files
 * as they are, a page with no build); a bundler's chunk names none.
 */
const sheetFile = (root: string, sheet: string): string | null => {
  const path = sheet.replace(QUERY, "");
  if (path.startsWith("http:") || path.startsWith("https:")) {
    let at: string;
    try {
      at = resolve(root, `.${decodeURIComponent(new URL(path).pathname)}`);
    } catch {
      return null;
    }
    // A build's output (a Tailwind CLI's `dist/`) is no file of the project's to write: its rule is searched for in the project's own.
    const inside = relative(root, at).split(sep);
    return !(
      inside[0]?.startsWith("..") || inside.some((one) => SKIPPED.has(one))
    ) && existsSync(at)
      ? at
      : null;
  }
  const abs = isAbsolute(path)
    ? path
    : resolve(root, path.replace(LEADING_SLASH, ""));
  return abs.includes("/node_modules/") ? null : abs;
};

/** An element as the page names it, a stamp's file absolute. */
const fileOf = (root: string, file: string): string =>
  isAbsolute(file) && file.startsWith(root) ? file : resolve(root, file);

const fromRoot = (root: string, file: string): string => relative(root, file);

/** The stylesheet the project's Tailwind was loaded from, from the root, for a plan; null where none was. */
const twEntry = (ctx: Ctx): string | null =>
  ctx.tw ? relative(ctx.host.root, ctx.tw.entry) : null;

/** The project's mergers a class of the element's goes through, as a plan names them. */
const mergersOf = (line: LineFacts | null): string[] =>
  (line?.merges ?? []).map((one) => one?.key ?? "");

/** Where a plan writes, as it carries it: the file from the root, and the version of its text the plan's offsets are of. */
const writesIn = (
  ctx: Ctx,
  file: string,
  text: string
): Pick<TunePlan, "at" | "file"> => ({
  at: versionRead(file, text),
  file: fromRoot(ctx.host.root, file),
});

/** `file:line` from the root. */
const placeOf = (root: string, file: string, text: string, offset: number) =>
  `${fromRoot(root, file)}:${lineAt(text, offset)}`;

/** A stamp's place, `file:line`; the file alone for a place with no line (a Vue library component's, overlay tune-choose.ts `vueLibraryPlace`). */
const stampPlace = (
  stamp: TuneStamp,
  calls: readonly TuneCall[] = []
): string => {
  const pkg = packageOf(stamp.file);
  if (pkg === null) {
    return stamp.line > 0 ? `${stamp.file}:${stamp.line}` : stamp.file;
  }
  // A package's file is no element's place: its nearest use in the project is, else the component and its package.
  const use = calls.find((one) => packageOf(one.file) === null);
  return use
    ? stampPlace(use)
    : words.library(basename(stamp.file).replace(EXTENSION, ""), pkg);
};

/* --- The scale and the band ------------------------------------------- */

/** Whether `token` is one of `scale`'s steps as this project lists them. */
const isStep = (ctx: Ctx, scale: TuneScale, token: string): boolean =>
  stepsOf(ctx.host.root, scale, token, ctx.tw, ctx.ask.declared).some(
    (one) => one.token === token
  );

/** The width a write covers at the asked width: from the narrowest of the project's breakpoints at or under it up, or under the narrowest. */
interface Band {
  covers: TuneCovers;
  /** `up`: from breakpoint `name` up; `narrow`: under the narrowest, whose breakpoint `name` keeps the old value; `none`: every width. */
  kind: "up" | "narrow" | "none";
  name: string;
  px: number;
}

const EVERY_WIDTH: TuneCovers = { from: null, to: null };

const NO_BAND: Band = {
  covers: EVERY_WIDTH,
  kind: "none",
  name: "",
  px: 0,
};

/**
 * Where a class written from breakpoint `from` px up stops, mobile-first:
 * the narrowest of `owner`'s classes of a wider breakpoint that sets the
 * part's property in the same states (`rest`, {@link ClassVariants}), as
 * Tailwind reads what each class writes, and the width it wins from. Null
 * where none does: the class reaches the widest.
 */
function widerClass(
  ctx: Ctx,
  owner: Owner,
  winner: TuneWinner,
  from: number,
  rest: string
): TuneBeaten | null {
  const { tw } = ctx;
  if (!tw) {
    return null;
  }
  const longhands = winner.sides.map((side) =>
    longhandOf(winner.property, side)
  );
  const pxOf = new Map(tw.breakpoints.map((one) => [one.name, one.px]));
  let at: TuneBeaten | null = null;
  for (const token of owner.classes) {
    const variants = variantsOf(tw, token);
    const [name] = variants?.widths ?? [];
    const px = name === undefined ? undefined : pxOf.get(name);
    if (
      variants?.rest === rest &&
      variants.widths.length === 1 &&
      px !== undefined &&
      px > from &&
      (at === null || px < at.from) &&
      (writtenBy(tw, token) ?? []).some((one) =>
        longhands.some((longhand) =>
          givesLonghand(one.property, longhand, ctx.ask.flow)
        )
      )
    ) {
      at = { by: token, from: px };
    }
  }
  return at;
}

/** The layers Tailwind declares before its utilities (`@layer theme, base, components, utilities`): a rule in one loses to any utility class. */
const UNDER_UTILITIES = new Set(["theme", "base", "components"]);
const LAYER = /^@layer\s+([\w-]+)\s*$/u;

/** Whether a rule standing in `conditions` (its group rules, outermost first) is in a layer Tailwind orders under its utilities. */
const underUtilities = (conditions: string[]): boolean =>
  conditions.some((one) => UNDER_UTILITIES.has(one.match(LAYER)?.[1] ?? ""));

/**
 * The band a change at the asked width covers, for a value set at every
 * width (story 8: mobile-first at the project's breakpoint): from the
 * breakpoint at or under it up to where another of `owner`'s classes sets
 * the property, or under the narrowest, where the breakpoint keeps the old
 * value.
 */
function bandAt(ctx: Ctx, owner: Owner, winner: TuneWinner): Band {
  const points = ctx.tw?.breakpoints ?? [];
  const [first] = points;
  if (!first) {
    return NO_BAND;
  }
  const under = points.filter((one) => one.px <= ctx.ask.width).at(-1);
  if (under) {
    return {
      covers: {
        from: under.px,
        to: widerClass(ctx, owner, winner, under.px, PLAIN)?.from ?? null,
      },
      kind: "up",
      name: under.name,
      px: under.px,
    };
  }
  return {
    covers: { from: null, to: first.px },
    kind: "narrow",
    name: first.name,
    px: first.px,
  };
}

/** The width what stands in group rules `conditions` holds from, px: the widest of their lower bounds; null where none has one (`not all and (min-width: 900px)`, which `(width < 900px)` is compared as, is an upper one). */
const widthFrom = (conditions: readonly string[]): number | null => {
  const bounds = conditions.flatMap((one) => {
    const width = NEGATED.test(one) ? null : one.match(MIN_WIDTH);
    const scale = width?.[2] === "px" ? 1 : MEDIA_EM_PX;
    return width ? [Number(width[1]) * scale] : [];
  });
  return bounds.length > 0 ? Math.max(...bounds) : null;
};

/** The band a written width condition already covers (`desk:` on a class, from its breakpoint up to where a wider class beside it sets the property; `@media (width >= 900px)` round a rule or an `@apply`); null where none does. */
function bandWritten(
  ctx: Ctx,
  setter: Setter,
  winner: TuneWinner
): TuneCovers | null {
  if (setter.kind === "rule") {
    const from = widthFrom(setter.found.conditions);
    return from === null ? null : { from, to: null };
  }
  const variants =
    setter.kind === "class" && ctx.tw ? variantsOf(ctx.tw, setter.token) : null;
  if (!(setter.kind === "class" && variants)) {
    return null;
  }
  const [name] = variants.widths;
  const own = ctx.tw?.breakpoints.find((one) => one.name === name)?.px ?? null;
  const round = widthFrom(setter.within ?? []);
  const from =
    own === null || round === null ? (own ?? round) : Math.max(own, round);
  return from === null
    ? null
    : {
        from,
        to:
          widerClass(ctx, setter.owner, winner, from, variants.rest)?.from ??
          null,
      };
}

/** The widths a change of `setter` is written for: those it covers already ({@link bandWritten}), written over as it stands, else the band at the asked width ({@link bandAt}). */
function bandFor(
  ctx: Ctx,
  setter: Setter,
  winner: TuneWinner
): Pick<Part, "band" | "covers"> {
  const written = bandWritten(ctx, setter, winner);
  const band = written ? NO_BAND : bandAt(ctx, setter.owner, winner);
  return { band, covers: written ?? band.covers };
}

/* --- Where a link is set ---------------------------------------------- */

/** The element a link stands on. */
const ownerOf = (ctx: Ctx, holder: TuneHolder | null): Owner =>
  holder ?? {
    stamp: ctx.ask.stamp,
    calls: ctx.ask.calls,
    classes: ctx.ask.classes,
    name: ctx.ask.tag,
  };

/** The trace a part is of: where `answer`, of a link that stands on the element itself, is a slot's, as of an element drawn at the slot's tag, where the class is written and who has it is counted from. */
function ctxAt(
  ctx: Ctx,
  link: TuneLink,
  answer: SetterAnswer | null
): Pick<Part, "ctx" | "line"> {
  const slot = answer && ctx.slots.get(answer);
  return slot && !(link.bearer ?? link.holder)
    ? {
        ctx: {
          ...ctx,
          ask: { ...ctx.ask, calls: slot.calls, stamp: slot.stamp },
          line: slot.line,
        },
        line: ctx,
      }
    : { ctx };
}

/** A part as the element's own line writes it: beside the class a slot's tag gives ({@link Part.line}), that one the element's as any other. */
const onLine = (part: Part): Part =>
  part.line
    ? {
        ...part,
        ctx: part.line,
        setter: { ...part.setter, owner: ownerOf(part.line, null) },
      }
    : part;

/** What a link of a winner's chain is asked for in source: its variable, or the longhand of the part's first side. */
const longhandAt = (link: TuneLink, winner: TuneWinner): string =>
  link.variable ?? longhandOf(winner.property, winner.sides[0] ?? "all");

/** Where one link of a winner's chain is set: a class, a rule in a file, an inline style, or nothing. */
function placed(
  ctx: Ctx,
  link: TuneLink,
  winner: TuneWinner,
  answer: SetterAnswer | null
): Setter {
  // A class an ancestor carries for the rule (`space-y-4` on a child's parent) is set on that ancestor.
  const on = ownerOf(ctx, link.bearer ?? link.holder);
  const slot = answer && ctx.slots.get(answer);
  const owner = slot ? { ...on, calls: slot.calls, stamp: slot.stamp } : on;
  const { set } = link;
  if (set.kind === "inline") {
    return { kind: "inline", link, owner };
  }
  if (set.kind === "default") {
    return { kind: "default", link, owner };
  }
  const pin = words.pin(
    stampPlace(owner.stamp, owner.calls),
    winner.property,
    set.text,
    "{to}",
    ""
  );
  // A sheet that names no file of the project (a bundler's chunk): its rule is found by what it is (C9), a class's by Tailwind's print.
  const file = set.sheet ? sheetFile(ctx.host.root, set.sheet) : null;
  if (file && PREPROCESSED.test(file)) {
    throw new Refused(
      refusalOf(
        "preprocessor",
        words.preprocessor(fromRoot(ctx.host.root, file)),
        ["pin"],
        pin
      )
    );
  }
  const longhand = longhandAt(link, winner);
  // A class's own rule: the class the setter answer names (a rule no class of the element prints is the rule path's, plan 3.4).
  const written =
    ctx.tw &&
    (file === null || STYLESHEET.test(file)) &&
    answer &&
    answer.kind !== "not-a-class"
      ? classSetting(
          ctx.tw,
          answer.kind === "literal" || answer.kind === "utility"
            ? [answer.token, ...set.classes]
            : set.classes,
          {
            flow: ctx.ask.flow,
            longhand,
            property: set.property,
            text: set.text,
          },
          pin
        )
      : null;
  if (written) {
    return { kind: "class", link, owner, ...written };
  }
  return file
    ? ruleSetter(ctx, { link, longhand, owner, file, pin })
    : searchedRule(ctx, { link, longhand, owner, pin });
}

/** A file's text, as the trace reads it; null where it can't be read. */
function readText(ctx: Ctx, file: string): string | null {
  try {
    return ctx.reader.read(file).text;
  } catch {
    return null;
  }
}

/** Why a place can't be written, as a keep would refuse it. */
interface Unkept {
  code: string;
  said: string;
}

/** Where a write into `file` goes, by the keep's own rule (generated.ts `placeIn`): the project's own file, or why it is none (generated, outside it), read as the trace reads files. */
const writePlace = (ctx: Ctx, file: string): Place =>
  placeIn(ctx.host.root, file, (abs) => readText(ctx, abs));

/** Whether `file` is one the project generates ({@link writePlace}), and how; null for one written by hand or unread. */
function builtFile(ctx: Ctx, file: string): Built | null {
  const place = writePlace(ctx, file);
  return place.abs === undefined ? place.built : null;
}

/** A write into generated `file` refused: the next build prints it again and the write is lost. */
const builtRefused = (ctx: Ctx, file: string, built: Built, pin: string) =>
  new Refused(
    refusalOf("built", builtWords(ctx.host.root, file, built), ["pin"], pin)
  );

/** Custom properties' values as two sides compare them: white space gone round punctuation, else one space. */
const SPACE_AROUND = /\s*([(),/])\s*/gu;
const sameValue = (value: string): string =>
  value.replace(SPACE_AROUND, "$1").replace(SPACES_ALL, " ").trim();

/**
 * The declaration generated `found` copies from the token source its
 * generated file is built from (`built.source`): the custom property the
 * source gives the whole page (on `:root` or in `@theme`) with the same
 * value, which the generator prints again into the file. Null where the
 * source declares none, or another value (the generator works the value
 * out, and no write to the source sets it).
 */
function declaredFrom(ctx: Ctx, found: Found, built: Built): Found | null {
  if (built.source === null || !isCustomProperty(found.property)) {
    return null;
  }
  const text = readText(ctx, built.source);
  const source =
    text === null
      ? null
      : rootDeclaration(ctx.css, built.source, text, found.property);
  return source && sameValue(source.value.text) === sameValue(found.value.text)
    ? source
    : null;
}

/**
 * A rule found for a link as a place to write: the project's own as it is;
 * in a file the project generates, the source declaration it copies
 * ({@link declaredFrom}), with what builds the file; refused where the
 * generated file copies it from no source Tune reads.
 */
function unbuilt(
  ctx: Ctx,
  found: Found,
  pin: string
): { built: Rebuilt | null; found: Found } {
  const built = builtFile(ctx, found.file);
  if (!built) {
    return { built: null, found };
  }
  const source = declaredFrom(ctx, found, built);
  if (!source) {
    throw builtRefused(ctx, found.file, built, pin);
  }
  const value = sameValue(source.value.text);
  const copies = declarationsOf(
    ctx.css,
    found.file,
    found.text,
    found.property
  ).flatMap(({ chain, conditions, value: copied }) =>
    sameValue(copied) === value ? [{ chain, conditions, file: found.file }] : []
  );
  return {
    built: { by: built.by, copies, file: fromRoot(ctx.host.root, found.file) },
    found: source,
  };
}

/** Rules found for a link as places to write ({@link unbuilt}): each the project's own or a source a generated one copies; refused where none is. */
function unbuiltAll(
  ctx: Ctx,
  rules: Found[],
  pin: string
): {
  also: Found[];
  built: Rebuilt | null;
  found: Found;
} | null {
  const places: {
    built: Rebuilt | null;
    found: Found;
  }[] = [];
  let refusal: unknown = null;
  for (const one of rules) {
    try {
      places.push(unbuilt(ctx, one, pin));
    } catch (error) {
      if (!(error instanceof Refused)) {
        throw error;
      }
      refusal ??= error;
    }
  }
  const [first, ...rest] = places;
  if (!first) {
    if (refusal) {
      throw refusal;
    }
    return null;
  }
  return {
    found: first.found,
    built: first.built,
    also: rest.map((one) => one.found),
  };
}

/** A rule the page serves from a sheet that names no file of the project, found in its stylesheets and CSS Modules by what it is (rule-search.ts). */
function searchedRule(
  ctx: Ctx,
  at: { link: TuneLink; longhand: string; owner: Owner; pin: string }
): Setter {
  const { link, longhand, owner, pin } = at;
  const set = link.set as Extract<TuneLink["set"], { kind: "rule" }>;
  const asked = {
    selector: set.selector,
    nested: set.nested,
    conditions: set.conditions,
    flow: ctx.ask.flow,
    longhand,
  };
  const writable = unbuiltAll(
    ctx,
    rulesMatching(ctx.css, ctx.host.root, asked),
    pin
  );
  if (!writable) {
    const reset = isPackagesReset(ctx, set, asked);
    throw new Refused(
      refusalOf(
        reset ? "reset" : "no-rule",
        reset
          ? words.reset(set.property, set.selector)
          : words.notInProject(set.selector),
        ["pin"],
        pin
      )
    );
  }
  const { also, built, found } = writable;
  return {
    kind: "rule",
    built,
    found,
    ...(also.length > 0 ? { also } : {}),
    link,
    owner,
    scoped: false,
  };
}

/**
 * The class among `classes` whose Tailwind CSS gives `longhand` the page's
 * declaration (`set`): its token and that declaration as the page serves
 * it; null where none gives it. Refused where the class prints the property
 * but none of its values is the one the page serves. A name the class
 * doesn't print is the browser's own for sides it prints apart, and its
 * text theirs together.
 */
function classSetting(
  tw: Tailwind,
  classes: string[],
  set: { flow: Flow; longhand: string; property: string; text: string },
  pin: string
): ({ token: string } & Served) | null {
  for (const token of classes) {
    const served = servedOf(tw, token, set, set);
    if (served === UNSERVED) {
      throw new Refused(
        refusalOf(
          "unserved",
          words.unserved(token, set.property, set.text),
          ["pin"],
          pin
        )
      );
    }
    if (served) {
      return { token, ...served };
    }
  }
  return null;
}

/**
 * A class's declaration for a property as the page serves it. Tailwind
 * prints a class as one rule (`candidatesToCss`), a plugin's declarations
 * and core's merged in an order that need not be the page's: the print of
 * `rounded-sm` ends with core's `border-radius: var(--radius-sm)` after
 * tailwind-super-corners' `border-radius: 8px`, where the page serves the
 * two as rules of their own and the plugin's wins. So the page's value
 * picks the declaration where the class prints the property more than once.
 */
interface Served {
  /** Its place among the class's declarations of the property: every class of the utility prints them in one order, and the page serves the same one of each. */
  at: number;
  /** The token it gives the property: its own `var()`, else a sibling declaration's whose theme value it is (`8px` for `var(--radius-sm)`). */
  reads: string | null;
  /** The declaration the page serves. */
  written: { property: string; value: string };
}

/** A class prints the property, but none of its values is the page's. */
const UNSERVED = "unserved";

/** The declaration that gives `longhand` in class `token` as the page serves it: the last it prints, or, where it prints that property more than once, the one of the text the page reads (`set`, a runner-up's without its name; null: the last); null where it prints none. A name it doesn't print it under is the browser's own, for sides it prints apart. */
function servedOf(
  tw: Tailwind,
  token: string,
  { flow, longhand }: { flow: Flow; longhand: string },
  set: { property?: string; text: string } | null
): Served | typeof UNSERVED | null {
  const reaching = (writtenBy(tw, token) ?? []).filter((each) =>
    givesLonghand(each.property, longhand, flow)
  );
  const property = reaching.at(-1)?.property;
  if (property === undefined) {
    return null;
  }
  const all = reaching.filter((each) => each.property === property);
  const at =
    all.length === 1 || set === null || (set.property ?? property) !== property
      ? all.length - 1
      : all.findIndex((each) => valueKey(each.value) === valueKey(set.text));
  const written = all[at];
  if (!written) {
    return UNSERVED;
  }
  return {
    at,
    reads: servedToken(tw, token, written, all),
    written: { property: written.property, value: written.value },
  };
}

/**
 * The rule of the project's that Tailwind's CLI printed into the stylesheet
 * a page links (`dist.css`): in what it reads, a stylesheet that loads
 * Tailwind and every file that imports, which is where a write of it goes,
 * and the CLI prints it again. Refused for a rule none of them writes (a
 * reset, a utility's), which is that stylesheet's alone, and for any of a
 * sheet another generator prints whole, from no source Tune reads.
 */
function printedRule(
  ctx: Ctx,
  asked: Asked,
  { built, file, pin }: { built: Built; file: string; pin: string }
): NonNullable<ReturnType<typeof unbuiltAll>> {
  const inputs = new Set(
    built.by === words.tailwind
      ? tailwindEntries(ctx.host.root).flatMap((entry) => sheetOrder(entry))
      : []
  );
  const written =
    inputs.size > 0
      ? unbuiltAll(
          ctx,
          rulesMatching(ctx.css, ctx.host.root, asked).filter((one) =>
            inputs.has(one.file)
          ),
          pin
        )
      : null;
  if (!written) {
    throw builtRefused(ctx, file, built, pin);
  }
  return written;
}

/** The rule `asked` names, where a write of it goes: the sheet's own or one of a file it imports, and in a file the project generates the source it comes from. Null where none is found. */
function writableRule(
  ctx: Ctx,
  asked: Asked,
  {
    block,
    built,
    file,
    pin,
  }: {
    block: RegExpMatchArray | null;
    built: Built | null;
    file: string;
    pin: string;
  }
): ReturnType<typeof unbuiltAll> {
  if (built?.source === null) {
    return printedRule(ctx, asked, { built, file, pin });
  }
  const found = block
    ? styleBlockRules(ctx, ctx.css, file, Number(block[1] ?? 0), asked)
    : [sheetRule(ctx, ctx.css, file, asked)].filter((one) => one !== null);
  return unbuiltAll(ctx, found, pin);
}

/** A link set by a rule written in a file: its declaration found in the file its sheet names (a component's style block, or a stylesheet and every file it imports). */
function ruleSetter(
  ctx: Ctx,
  at: {
    file: string;
    link: TuneLink;
    longhand: string;
    owner: Owner;
    pin: string;
  }
): Setter {
  const { file, link, longhand, owner, pin } = at;
  const set = link.set as Extract<TuneLink["set"], { kind: "rule" }>;
  const where = fromRoot(ctx.host.root, file);
  // A CSS Module's rule, by the classes the file writes in place of those it is served under.
  const names = ctx.modules.get(set.sheet ?? "");
  const local = names ? asLocal(set.selector, names) : null;
  const asked = {
    selector: local ?? set.selector,
    nested: set.nested.map((one) => (names && asLocal(one, names)) ?? one),
    conditions: set.conditions,
    flow: ctx.ask.flow,
    longhand,
  };
  const block = set.sheet?.match(STYLE_SHEET) ?? null;
  const inBlock = block !== null;
  if (!(inBlock || STYLESHEET.test(file))) {
    throw new Refused(
      refusalOf("unsupported", words.unsupported(where), ["pin"], pin)
    );
  }
  const sheetBuilt = builtFile(ctx, file);
  const writable = writableRule(ctx, asked, {
    block,
    built: sheetBuilt,
    file,
    pin,
  });
  if (writable) {
    const { also, built, found } = writable;
    // Several rules of one style block alike (its selector written twice): each a place he picks among.
    return {
      kind: "rule",
      built,
      found,
      ...(also.length > 0 ? { also } : {}),
      link,
      owner,
      scoped: inBlock && built === null,
    };
  }
  if (sheetBuilt) {
    throw builtRefused(ctx, file, sheetBuilt, pin);
  }
  if (set.classes.length > 0 && !ctx.tw && isTailwindServed(ctx.asked)) {
    throw new Refused(refusalOf("no-tailwind", words.noTailwind, ["pin"], pin));
  }
  // A reset a package's sheet brings in (Tailwind's preflight through `@import "tailwindcss"`): no one's to edit.
  if (isPackagesReset(ctx, set, asked)) {
    throw new Refused(
      refusalOf("reset", words.reset(set.property, set.selector), ["pin"], pin)
    );
  }
  const applied = appliedRule(ctx, file, block, asked);
  if (applied) {
    throw new Refused(
      refusalOf(
        "applied-rule",
        words.appliedRule(
          asked.selector,
          applied.name,
          placeOf(
            ctx.host.root,
            applied.file,
            ctx.reader.read(applied.file).text,
            applied.at
          )
        ),
        ["pin"],
        pin
      )
    );
  }
  const isUntold =
    names !== undefined && local === null && set.selector.includes(".");
  throw new Refused(
    refusalOf(
      "no-rule",
      isUntold
        ? words.moduleUntold(set.selector, where)
        : words.noRule(asked.selector, where),
      ["pin"],
      pin
    )
  );
}

/**
 * The class an `@apply` in the rule the page named lists that writes its
 * property (`body { @apply text-tx; }` sets `color`), in a component's
 * style block or a stylesheet and every file it imports; the last, as the
 * cascade has it. Null where the rule applies none.
 */
function appliedRule(
  ctx: Ctx,
  file: string,
  block: RegExpMatchArray | null,
  asked: Asked
): { at: number; file: string; name: string } | null {
  const { css, tw } = ctx;
  if (!tw) {
    return null;
  }
  const places = block
    ? [{ file, offset: ctx.reader.read(file).styles[Number(block[1] ?? 0)] }]
    : sheetOrder(file).map((one) => ({ file: one, offset: undefined }));
  let out: { at: number; file: string; name: string } | null = null;
  for (const place of places) {
    const { text } = ctx.reader.read(place.file);
    const applied = place.offset
      ? appliedIn(css, place.file, place.offset.text, place.offset.start, asked)
      : appliedIn(css, place.file, text, 0, asked);
    for (const one of applied) {
      const name = one.classes.find((each) =>
        (writtenBy(tw, each) ?? []).some((written) =>
          givesLonghand(written.property, asked.longhand, asked.flow)
        )
      );
      if (name) {
        out = { at: one.at, file: one.file, name };
      }
    }
  }
  return out;
}

/** The rules of a component's style block `index` (Svelte's one, a Vue or Astro file's in its order) that the page's rule names alike. */
function styleBlockRules(
  ctx: Ctx,
  css: CssParse,
  file: string,
  index: number,
  asked: Asked
): Found[] {
  const block = ctx.reader.read(file).styles[index];
  return block
    ? declarationsIn(
        css,
        file,
        ctx.reader.read(file).text,
        block.text,
        block.start,
        asked
      )
    : [];
}

/** A rule of a stylesheet or a file it imports: the last that matches in the order its build inlines them (an import's rules before the importer's own). */
function sheetRule(
  ctx: Ctx,
  css: CssParse,
  file: string,
  asked: Asked
): Found | null {
  let found: Found | null = null;
  for (const one of sheetOrder(file)) {
    const { text } = ctx.reader.read(one);
    found = declarationIn(css, one, text, text, 0, asked) ?? found;
  }
  return found;
}

/**
 * Where a step goes in a rule's or an inline style's declaration: into its
 * value (the whole value, or the one component of a shorthand that gives
 * exactly the part's sides), or, where no component does, beside it:
 * declarations of exactly those sides, right after it.
 */
type ValueSpot =
  | {
      kind: "in";
      /** The span the step's `var()` replaces. */
      end: number;
      /** What a step there declares (shorthand.ts `declaredIn`). */
      names: string[];
      start: number;
      /** What stands there now. */
      text: string;
    }
  | {
      kind: "beside";
      /** Where the longhands go: past the value and its `!important`. */
      at: number;
      /** The declaration's `!important`, which each longhand carries to win after it. */
      bang: string;
      /** What sets the part's sides alone: one shorthand of exactly them (`border-color`), else each longhand, in order. */
      names: string[];
      /** The declaration's whole value, what stands now. */
      text: string;
    };

const FONT_SIZE_TOKEN = /^var\(\s*--(?:text|type|font-size|fs)-[\w-]+/u;
const FONT_SIZE_LENGTH =
  /^(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|%|ch|vw|vh|ex|cap|ic|lh|rlh)$|^(?:calc|clamp|min|max)\(/iu;

/** The index of the first top-level `/` outside parentheses, or -1. */
function topSlash(text: string): number {
  let depth = 0;
  for (let at = 0; at < text.length; at += 1) {
    const c = text[at];
    if (c === "(") {
      depth += 1;
    } else if (c === ")") {
      depth -= 1;
    } else if (c === "/" && depth === 0) {
      return at;
    }
  }
  return -1;
}

/** The `<font-size>` part of a multi-part CSS `font:` shorthand, with its offset; null when the value is a single part or has no recognizable size. */
function fontSizePart(value: string): { at: number; text: string } | null {
  const parts = valueParts(value);
  if (parts.length <= 1) {
    return null;
  }
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index];
    if (!part) {
      continue;
    }
    if (part.text === "/" && index > 0) {
      return parts[index - 1] ?? null;
    }
    const slash = topSlash(part.text);
    if (slash > 0) {
      return { at: part.at, text: part.text.slice(0, slash) };
    }
  }
  return (
    parts.find(
      (part) =>
        FONT_SIZE_TOKEN.test(part.text) || FONT_SIZE_LENGTH.test(part.text)
    ) ?? null
  );
}

/** The longhands a part's sides are (`padding-left` and `padding-right` for padding across). */
const offeredOf = (winner: TuneWinner): string[] =>
  winner.sides.map((side) => longhandOf(winner.property, side));

/** What a write at declaration `property` is for: a custom property (a variable link, `--card-pad`) itself, whole; else the part's sides' longhands. */
const writtenFor = (property: string, winner: TuneWinner): string[] =>
  isCustomProperty(property) ? [property] : offeredOf(winner);

/**
 * Whether a variable link written whole moves exactly the part's sides:
 * the longhands the winning declaration takes from the variable (the
 * first of the chain's variables, each variable between it and `link` a
 * bare alias of the next, `--a: var(--b)`) are the part's own. `given` is
 * the variable's value as written.
 */
function feedsOnlyThePart(
  winner: TuneWinner,
  link: TuneLink,
  given: string,
  flow: Flow
): boolean {
  const at = winner.chain.indexOf(link);
  const first = winner.chain[0]?.set;
  const variable = winner.chain[1]?.variable;
  if (at < 1 || !first || first.kind === "default" || !variable) {
    return false;
  }
  for (let one = 1; one < at; one += 1) {
    const set = winner.chain[one]?.set;
    const next = winner.chain[one + 1]?.variable;
    if (!(set && set.kind !== "default" && next && isAliasOf(set.text, next))) {
      return false;
    }
  }
  const fed = fedBy(first.property, first.text, variable, given, flow);
  const offered = offeredOf(winner);
  return (
    fed !== null &&
    fed.length === offered.length &&
    fed.every((one) => offered.includes(one))
  );
}

/** Whether a setter is a variable (`--card-pad: 8px`) that, written whole, would move more than the part's sides, or can't be told not to. */
function feedsMore(setter: Setter, winner: TuneWinner, flow: Flow): boolean {
  const { set } = setter.link;
  if (set.kind === "default" || !isCustomProperty(set.property)) {
    return false;
  }
  const given =
    setter.kind === "rule"
      ? setter.found.value.text.replace(IMPORTANT_TAIL, "")
      : set.text;
  return !feedsOnlyThePart(winner, setter.link, given, flow);
}

/** Whether a value is a bare `var()` of `variable` (`var(--b)`), no fallback. */
const isAliasOf = (text: string, variable: string): boolean =>
  text.replace(SPACES_ALL, "") === `var(${variable})`;
const SPACES_ALL = /\s+/gu;

/**
 * Where a step goes in declaration `found` for the part's sides: the one
 * component of its value that gives them and nothing else, read by the
 * property's grammar (shorthand.ts); else beside it, their longhands
 * written after it. A variable (`--card-pad`) is written whole: the trace
 * stops at one only where it feeds the part's sides and no other
 * ({@link feedsMore}). `important` is the declaration's `!important` where
 * the value's span leaves it out.
 */
function valueSpot(
  found: {
    property: string;
    value: { end: number; start: number; text: string };
  },
  winner: TuneWinner,
  flow: Flow,
  important: string
): ValueSpot {
  const whole = found.value;
  const value = whole.text.replace(IMPORTANT_TAIL, "");
  const offered = writtenFor(found.property, winner);
  const component = componentOf(found.property, value, offered, flow);
  if (component) {
    return {
      kind: "in",
      names: declaredIn(found.property, component.longhands, flow),
      start: whole.start + component.start,
      end: whole.start + component.end,
      text: component.text,
    };
  }
  return {
    kind: "beside",
    at: whole.end + important.length,
    bang: bangOf(found, important),
    names: declarationsAs(found.property, offered, flow),
    text: value.trim(),
  };
}

/** The `!important` a declaration written in `found`'s place, or beside it, carries to win as it does; `important` as the value's span leaves it out. */
const bangOf = (
  found: { value: { text: string } },
  important: string
): string =>
  important || IMPORTANT_TAIL.test(found.value.text) ? " !important" : "";

/** Where a plan writes at `spot` in `text`: into the value's component, the step in its place; or beside the declaration at `start`. */
const spotWrite = (
  text: string,
  start: number,
  spot: ValueSpot
): Pick<TunePlan, "end" | "start" | "text" | "write"> =>
  spot.kind === "in"
    ? { start: spot.start, end: spot.end, text: spot.text, write: "{step}" }
    : {
        start: spot.at,
        end: spot.at,
        text: "",
        write: besideWrite(text, start, spot),
      };

/** The longhands written beside a declaration at `start` in `text`, one per line where it stands on its own line, else after it on its line. */
function besideWrite(
  text: string,
  start: number,
  spot: Extract<ValueSpot, { kind: "beside" }>
): string {
  const lineStart = text.lastIndexOf("\n", start - 1) + 1;
  const indent = text.slice(lineStart, start);
  const between = indent.trim() === "" ? `;\n${indent}` : "; ";
  return spot.names
    .map((one) => `${between}${one}: {step}${spot.bang}`)
    .join("");
}

/** The sides of a property a declaration named `written` sets on an element of `flow`. */
const sidesSet = (
  property: TuneProperty,
  written: string,
  flow: Flow
): TuneSide[] =>
  TUNE_SIDES[property].filter(
    (side) =>
      side === "all" || givesLonghand(written, longhandOf(property, side), flow)
  );

/** Each step's class for a part: the class `token` with the step (`stepClass`), else a new class of `root` with `variants`. */
function classKeys(
  steps: Step[],
  make: (step: Step) => string | null
): Record<string, string> {
  const keys: Record<string, string> = {};
  for (const step of steps) {
    const made = make(step);
    if (made) {
      keys[step.token] = made;
    }
  }
  return keys;
}

/** The channels of the colour a class is tried with, as Tailwind v3 prints an arbitrary colour, its opacity variable after them (`rgb(18 52 86 / var(--tw-divide-opacity, 1))`). */
const COLOUR_SAMPLE_CHANNELS = "rgb(18 52 86 ";

/**
 * The class a value typed by hand is written as in `token`'s place (core
 * `TunePlan.typed`): under its variants and importance, in the variable it
 * sets, or of `own`, its utility where that isn't the property's
 * ({@link ownRootOf}).
 */
function typedAs(
  tw: Tailwind,
  setter: ClassSetter,
  variants: string,
  own: string | null
): string {
  const { base } = baseOf(setter.token);
  return classOf(
    tw,
    variants,
    setter.link.variable
      ? `[${setter.link.variable}:{value}]`
      : asImportant(base, own ? `${own}-[{value}]` : "{class}")
  );
}

/** The utility root of a class replaced whole that gives its own value to the part though it isn't the property's root for those sides (`space-y`, its children's margins); null for any other. */
function ownRootOf(part: Part, setter: ClassSetter): string | null {
  const { property, sides } = part.winner;
  const tw = part.ctx.tw as Tailwind;
  // A negative utility (`-mx`) gives the value it is written with negated, and a value typed by hand is the value the element is to show: it is written by the root that gives it as typed (`mx-[13px]` for 13px, `mx-[-13px]` for -13px).
  const root = rootOfClass(tw, setter.token)?.replace(NEGATIVE_ROOT, "");
  if (!root || root === utilityRoot(property, sides)) {
    return null;
  }
  const sample = sampleOf(property);
  const longhand = longhandOf(property, sides[0] ?? "all");
  // Not as a variable's fallback, which gives nothing where the variable is set (a concentric corner's).
  const fallback = `, ${sample})`;
  const written = writtenBy(
    tw,
    classOf(tw, "", `${root}-[${sample.replaceAll(" ", "_")}]`)
  );
  const gives = written?.some(
    (one) =>
      givesLonghand(one.property, longhand, part.ctx.ask.flow) &&
      printedAs(sample).some((form) =>
        one.value.replaceAll(fallback, ")").includes(form)
      )
  );
  return gives ? root : null;
}

/** The ways Tailwind prints {@link sampleOf}'s value in a declaration: as written, and (a colour, in v3) as its channels. */
const printedAs = (sample: string): string[] =>
  sample === COLOUR_SAMPLE ? [sample, COLOUR_SAMPLE_CHANNELS] : [sample];

/** How Tailwind prints {@link sampleOf}'s shadow: its colour left to a shadow colour class, and (v3) as that class alone colours it. */
const SHADOW_SAMPLE = "0 1px 2px var(--tw-shadow-color, #123456)";
const SHADOW_COLOURED = "0 1px 2px var(--tw-shadow-color)";

/** Declaration `text` of the class that is a sample colour, as it stands for one typed by hand: Tailwind 3 prints its channels at the opacity the class sets, or that a class beside it does (core `typedAt`). */
const typedWhere = (text: string): string => {
  if (!(text.startsWith(COLOUR_SAMPLE_CHANNELS) && text.endsWith(")"))) {
    return text;
  }
  const alpha = text.slice(COLOUR_SAMPLE_CHANNELS.length, -1).replace(OVER, "");
  return alpha === "1" ? TYPED_VALUE : typedAt(alpha);
};
/** What parts a colour's channels from its opacity. */
const OVER = /^\/\s*/u;

/**
 * What a value typed by hand declares beside itself once `plan` writes it
 * (core `TunePreviewRule.typed`): a border's class sets its line style too.
 * Where the class puts the value in one of its own, every declaration it
 * gives, `{value}` standing for the value: a shadow's, beside the element's
 * ring; `space-y`'s, which gives a child's top none of it; a corner's, whose
 * variable the corners inside it are worked out from.
 */
function typedBeside(part: Part, plan: TunePlan): TuneGives[] {
  const { winner } = part;
  const longhands = winner.sides.map((side) =>
    longhandOf(winner.property, side)
  );
  const sample = sampleOf(winner.property);
  const written = writtenWith(part, plan, manualStep(sample));
  const standing = (
    written ? standingOf(part, written.made, written.beside) : []
  ).map((one) => ({
    ...one,
    value: typedWhere(one.value.replace(IMPORTANT_TAIL, ""))
      .replaceAll(SHADOW_SAMPLE, TYPED_SHADOW.own)
      .replaceAll(SHADOW_COLOURED, TYPED_SHADOW.coloured)
      .replaceAll(sample, TYPED_VALUE),
  }));
  const ofValue = (one: { property: string }): boolean =>
    longhands.some((longhand) =>
      givesLonghand(one.property, longhand, part.ctx.ask.flow)
    );
  const within = standing.some(
    (one) =>
      readsTyped(one.value) && (one.value !== TYPED_VALUE || !ofValue(one))
  );
  return [
    ...standing
      .filter((one) => within || !ofValue(one))
      .map((one) =>
        givesOf(
          one.property,
          withThemeValues(
            part.ctx.tw as Tailwind,
            one.value,
            written?.made ?? null
          ),
          one.when
        )
      ),
    ...lineStyleOf(part),
  ];
}

/** The line style a write gives with a width it would otherwise hide ({@link styledKeys}); none for any other. */
const lineStyleOf = ({ styled, winner }: Part): [string, string][] =>
  styled ? [[lineStyleName(winner.property), "solid"]] : [];

/** A class of `base`'s importance, as `base` writes it: before its utility (`!p-4`) or after it (`p-4!`). */
const asImportant = (base: string, made: string): string => {
  const lead = base.startsWith("!") ? "!" : "";
  return `${lead}${made}${!lead && base.endsWith("!") ? "!" : ""}`;
};

/** The class a setter's own is written over by, its base: none for another setter's. */
const baseOfSetter = (setter: Setter): string =>
  setter.kind === "class" ? baseOf(setter.token).base : "";

/** A class of utility `root` with the step's key, under the variants given, as important as class `over`'s base: null where Tailwind makes none that reads the step. */
function rootClass(
  tw: Tailwind,
  { over, root, variants }: { over: string; root: string; variants: string },
  token: string,
  {
    flow,
    property,
    sides,
  }: { flow: Flow } & Pick<TuneWinner, "property" | "sides">
): string | null {
  const longhand = longhandOf(property, sides[0] ?? "all");
  let sample = "[0px]";
  if (isColorProperty(property)) {
    sample = "[#000]";
  } else if (property === "box-shadow") {
    sample = "[0_1px_2px_#000]";
  }
  const seed = classOf(tw, variants, asImportant(over, `${root}-${sample}`));
  return stepClass(tw, seed, token, longhand, flow, property !== "font-size");
}

/** A step's class as a plan's write puts it on the element, and the element's other classes then: the owner's, those its span replaces taken out, those it writes beside added (`sm:p-4` of `p-5 sm:p-4`); null for a token the plan has no class for. */
function writtenWith(
  part: Part,
  plan: TunePlan,
  token: string
): { beside: string[]; made: string } | null {
  const [key] = (planKeyOf(plan, token) ?? "").split(SPACES).filter(Boolean);
  // The classes the planned text holds, past any attribute or key it adds round them (` class="xl:mx-4"`).
  const planned = (plannedText(plan, token) ?? "")
    .split(CLASS_BOUNDS)
    .filter(Boolean);
  const made = key ? planned.find((one) => one === key) : undefined;
  if (!made) {
    return null;
  }
  const replaced = new Set(plan.text.split(SPACES));
  return {
    made,
    beside: [
      ...part.setter.owner.classes.filter(
        (one) => !replaced.has(one) && one !== part.dropped
      ),
      ...planned.filter((one) => one !== made),
    ],
  };
}

/**
 * What class `made` declares that stands once written beside `beside`, as
 * the project's CSS pipeline serves it ({@link pipelineServed}; Tailwind's
 * print where the stage runs none): its declarations but those a later
 * class sets again (`bg-opacity-50`'s opacity over a colour's own), of a
 * property written more than once the one the page serves (in the
 * pipeline's sheet its last; in the print the one at the place the page's
 * served value has, {@link Served}), and in each value the class's own
 * variables put in place ({@link ownVariablesIn}), so a value drawn
 * anywhere in the sheet reads as the write will: `bg-brand-500` beside a
 * later `bg-opacity-50` reads the element's opacity, `desk:bg-brand-500`
 * (written after it) its own. Each says where it counts on the element
 * ({@link countsWhere}): a rule of the class that doesn't always hold (a
 * group's state, a width, its `::before`, a child) stands apart from the
 * class's own, for the page to judge on the element.
 */
function standingOf(part: Part, made: string, beside: string[]): Standing[] {
  const { ctx, setter } = part;
  const tw = ctx.tw as Tailwind;
  const served = pipelineServed(ctx, made);
  const at = setter.kind === "class" && !served ? setter.at : null;
  const written = (served?.written ?? writtenBy(tw, made) ?? []).flatMap(
    (one) => {
      const when = countsWhere(one, made);
      return when === false ? [] : [{ ...one, when }];
    }
  );
  const over = overridden(tw, made, beside, ctx.ask.width);
  const alike = (a: Standing, b: Standing) =>
    a.property === b.property && sameWhen(a.when, b.when);
  const standing = written.filter(
    (one) =>
      !over.has(one.property) &&
      servedAt(
        written.filter((each) => alike(each, one)),
        at
      ) === one
  );
  return standing.map((one) => {
    // The class's own variables where this one counts: those it always declares, and those of its rule's own.
    const own = new Map(
      standing
        .filter((each) => each.when === null || sameWhen(each.when, one.when))
        .map((each) => [each.property, each.value])
    );
    return {
      property: one.property,
      value: ownVariablesIn(one.value, own),
      when: one.when,
    };
  });
}

/** A declaration class `made` stands with once written ({@link standingOf}), and where it counts on the element ({@link countsWhere}). */
interface Standing {
  property: string;
  value: string;
  when: TuneWhen | null;
}

/**
 * Where declaration `one` of class `made`'s CSS counts on the element the
 * class stands on (core `TuneWhen`): null where always (the class's own
 * rule, under no group rule); false where never (one in no style rule, an
 * `@property`'s descriptors, or in a rule that doesn't name the class).
 * The page judges the rest on the element at rest.
 */
function countsWhere(one: Written, made: string): TuneWhen | null | false {
  const selector =
    one.selector === null ? null : classAs(one.selector, made, ":scope");
  if (selector === null) {
    return false;
  }
  return selector === ":scope" && one.conditions.length === 0
    ? null
    : { selector, conditions: one.conditions };
}

const sameWhen = (a: TuneWhen | null, b: TuneWhen | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.selector === b.selector &&
    a.conditions.join("\0") === b.conditions.join("\0"));

/** A declaration as the page is sent it: where it counts with it where it doesn't always. */
const givesOf = (
  property: string,
  value: string,
  when: TuneWhen | null
): TuneGives => (when ? [property, value, when] : [property, value]);

/** Each step's declarations as its class stands once the plan writes it ({@link standingOf}), for the page's preview: a drawing is the write as it will stand (plan 3.5a). */
function previewSteps(part: Part, plan: TunePlan): Record<string, TuneGives[]> {
  const out: Record<string, TuneGives[]> = {};
  for (const token of Object.keys(plan.keys)) {
    const written = writtenWith(part, plan, token);
    if (written && writtenBy(part.ctx.tw as Tailwind, written.made)) {
      out[token] = [
        ...standingOf(part, written.made, written.beside).map((one) =>
          givesOf(
            one.property,
            withThemeValues(part.ctx.tw as Tailwind, one.value, written.made),
            one.when
          )
        ),
        ...lineStyleOf(part),
      ];
    }
  }
  return out;
}

/** Each step's class whole (`keys`) as the project's CSS pipeline serves it ({@link pipelineServed}; as Tailwind writes it where the stage runs none), but the declarations a later class of the element's sets again once the plan writes it, for a preview at the end of the page's utilities. */
function previewCss(
  part: Part,
  plan: TunePlan,
  keys: Record<string, string>
): Record<string, string> {
  const tw = part.ctx.tw as Tailwind;
  // The step's own class alone: a line style written beside it is proven where it is added.
  const entries = Object.entries(keys).map(
    ([token, key]) => [token, key.split(SPACES)[0] ?? key] as const
  );
  const compiled = cssOfMany(
    tw,
    entries.map(([, made]) => made)
  );
  const out: Record<string, string> = {};
  for (const [token, made] of entries) {
    const css = pipelineServed(part.ctx, made)?.css ?? compiled.get(made);
    const beside = writtenWith(part, plan, token)?.beside ?? [];
    if (css) {
      out[token] = withThemeValues(
        tw,
        withoutDeclarations(
          css,
          overridden(tw, made, beside, part.ctx.ask.width)
        )
      );
    }
  }
  return out;
}

/**
 * A part's steps, each with the value it carries where the page can't
 * resolve its token: a theme whose tokens are no custom properties
 * (Tailwind v3's), or a v4 token no rule of the page declares (`@theme
 * inline`'s, or one no class the build met uses). The value is the step's
 * class as it stands on the element once the part's first write puts it
 * there ({@link standingOf}): a v3 colour reads `var(--tw-bg-opacity, 1)`
 * with the element's opacity where a later `bg-opacity-50` stays beside
 * it, and its own where nothing does; each theme token it reads given its
 * value in place. Steps no write places a class for keep the theme's value.
 */
function standingSteps(
  part: Part,
  scopes: (readonly [as: Part, traced: Scoped])[]
): Step[] {
  const { ctx, winner, steps } = part;
  const { tw } = ctx;
  if (!tw) {
    return steps;
  }
  const declared = new Set(ctx.ask.declared);
  const first = scopes
    .flatMap(([as, one]) =>
      one.writable ? one.sources.map(({ plan }) => ({ as, plan })) : []
    )
    .map(({ as, plan }) => ({ as, plan: planOf(plan) }))
    .find(({ plan }) => plan !== null);
  const longhand = longhandOf(winner.property, winner.sides[0] ?? "all");
  return steps.map((step) => {
    if (step.value === undefined && declared.has(step.token)) {
      return step;
    }
    const written = first?.plan
      ? writtenWith(first.as, first.plan, step.token)
      : null;
    // The page judges where a rule of the class holds; a step's value here is the class's own rule's alone.
    const standing = written
      ? standingOf(first?.as ?? part, written.made, written.beside)
          .filter(
            (one) =>
              one.when === null &&
              givesLonghand(one.property, longhand, part.ctx.ask.flow)
          )
          .at(-1)?.value
      : undefined;
    const value =
      standing === undefined
        ? (step.value ?? themeValueOf(tw, step.token) ?? undefined)
        : withThemeValues(tw, standing, written?.made ?? null);
    const stood = value === undefined ? step : { ...step, value };
    return part.setter.kind === "rule" && standing === undefined
      ? servedStep(part, part.setter.found.file, longhand, stood)
      : stood;
  });
}

/** A step of a rule written in `file` as the page will serve the rule with it ({@link pipelineValue}): its value where the project's CSS pipeline serves it otherwise, else as it was. */
function servedStep(
  part: Part,
  file: string,
  longhand: string,
  step: Step
): Step {
  const written = step.value ?? `var(${step.token})`;
  const [, value] = pipelineValue(part.ctx, file, [longhand, written]);
  return value === written ? step : { ...step, value };
}

/* --- One part traced -------------------------------------------------- */

/** What a part's trace answers: its own answer, and its scale's steps. */
interface PartTraced {
  /** Its scale's steps as named, each with the value its token stands for. */
  named: Step[];
  /** Its steps with the value each gives this part's side as its class will stand ({@link standingSteps}). */
  steps: Step[];
  traced: TuneTracedWinner;
}

/** Why a part has no class to write: Tailwind writes its sides with no one class, whatever the value; else its scale has no step, or Tailwind makes none at its first. */
const noUtilityWords = ({ steps, winner }: Part): string => {
  if (utilityRoot(winner.property, winner.sides) === null) {
    return words.noSides(winner.property);
  }
  const [first] = steps;
  return first
    ? words.noUtility(winner.property, first.name)
    : words.noScale(winner.property);
};

/** Whether a property is driven by inline presets/manual CSS values when the design system defines no theme tokens for its scale. */
const allowsEmptyScale = (property: TuneProperty, steps: Step[]): boolean =>
  steps.length === 0 && TUNE_PRESETS[property] !== undefined;

/** A scale-less property's presets as steps a class writes (core `TUNE_PRESETS`): each `raw:<value>` keyed to the value's own utility as a value typed by hand is written (`typed`, core `TunePlan.typed`), so a write of one is proven and drawn as a step is; none where the sides have no utility of their own. */
const presetKeys = (
  property: TuneProperty,
  sides: TuneSide[],
  typed: string
): Record<string, string> => {
  const keys: Record<string, string> = {};
  for (const preset of TUNE_PRESETS[property] ?? []) {
    const made = arbitraryClassOf(property, sides, preset.value);
    if (made) {
      keys[manualStep(preset.value)] = typedIn(typed, made, preset.value);
    }
  }
  return keys;
};

/** A part's chain followed to where its value is set: the first link whose value is a step or a value of its own. */
function setterOf(
  ctx: Ctx,
  winner: TuneWinner
): { link: number; setter: Setter; token: string | null } {
  const scale = SCALE_OF[winner.property];
  let last: { link: number; setter: Setter; token: string | null } | null =
    null;
  for (const [index, link] of winner.chain.entries()) {
    let setter: Setter;
    try {
      setter = placed(
        ctx,
        link,
        winner,
        ctx.answers.get(winner)?.[index] ?? null
      );
    } catch (error) {
      if (error instanceof Refused && last !== null) {
        break;
      }
      throw error;
    }
    if (last !== null && feedsMore(setter, winner, ctx.ask.flow)) {
      // Written whole, this variable would move what the part isn't: the link that reads it takes the write.
      break;
    }
    const token = tokenSet(setter, winner, ctx.ask.flow) ?? link.token;
    last = { link: index, setter, token };
    if (token === null || isStep(ctx, scale, token)) {
      break;
    }
  }
  if (!last) {
    throw new Refused(
      refusalOf(
        "no-setter",
        words.noSetter(winner.property),
        ["line", "pin"],
        ""
      )
    );
  }
  return last;
}

/** The token a setter's value reads for the part's sides, read off the source (a page's text may have the token written in place). */
function tokenSet(
  setter: Setter,
  winner: TuneWinner,
  flow: Flow
): string | null {
  if (setter.kind === "class") {
    return setter.written.property === "font"
      ? varOf(fontSizePart(setter.written.value)?.text ?? setter.written.value)
      : setter.reads;
  }
  if (setter.kind === "rule") {
    const spot = valueSpot(setter.found, winner, flow, "");
    return spot.kind === "in" ? varOf(spot.text) : null;
  }
  return null;
}

/** One part of the clicked element traced: its steps, what sets it, and each scope. */
async function tracePart(ctx: Ctx, winner: TuneWinner): Promise<PartTraced> {
  const scale = SCALE_OF[winner.property];
  let placedSetter: { link: number; setter: Setter; token: string | null };
  try {
    placedSetter = setterOf(ctx, winner);
  } catch (error) {
    if (!(error instanceof Refused)) {
      throw error;
    }
    const steps = stepsOf(
      ctx.host.root,
      scale,
      winner.chain[0]?.token ?? null,
      ctx.tw,
      ctx.ask.declared
    );
    const refused: Scoped = {
      writable: false,
      refusal: error.refusal,
    };
    const fallbackLink = winner.chain[0] ?? {
      variable: null,
      set: { kind: "default" as const },
      token: null,
      holder: null,
    };
    const fallbackSetter: Setter = {
      kind: "default",
      link: fallbackLink,
      owner: ownerOf(ctx, null),
    };
    const shown =
      winner.chain[0]?.set.kind === "rule" ? winner.chain[0].set.selector : "";
    const fallbackPart: Part = {
      answer: null,
      ctx,
      winner,
      setter: fallbackSetter,
      steps,
      ...bandFor(ctx, fallbackSetter, winner),
      token: winner.chain[0]?.token ?? null,
      from: shown,
    };
    const line = await scoped(() => lineScope(fallbackPart, refused));
    return {
      named: standingSteps(fallbackPart, []),
      steps: standingSteps(fallbackPart, [[fallbackPart, line]]),
      traced: {
        link: 0,
        set: shown,
        step: null,
        off: null,
        offers: offersOf(
          fallbackPart,
          { line, every: refused },
          await removals(ctx, winner, null)
        ),
      },
    };
  }
  const { setter, token } = placedSetter;
  const answer = ctx.answers.get(winner)?.[placedSetter.link] ?? null;
  const steps = stepsOf(ctx.host.root, scale, token, ctx.tw, ctx.ask.declared);
  const onStep = token !== null && steps.some((one) => one.token === token);
  const shown = shownSet(setter);
  const off =
    onStep || setter.kind === "default"
      ? null
      : offOf(setter, winner, ctx.ask.flow);
  const part: Part = {
    answer,
    ...ctxAt(ctx, setter.link, answer),
    winner,
    setter,
    steps,
    ...bandFor(ctx, setter, winner),
    token,
    from: shown,
  };
  const held = heldPart(part);
  const every = await scoped(() => everyScope(held));
  const own = onLine(part);
  const line = await scoped(() => lineScope(shownPart(own), every));
  return {
    named: standingSteps(part, []),
    steps: standingSteps(part, [
      [own, line],
      [held, every],
    ]),
    traced: {
      link: placedSetter.link,
      set: shown,
      step: onStep ? token : null,
      off,
      offers: offersOf(
        part,
        { line, every },
        await removals(ctx, winner, placedSetter)
      ),
    },
  };
}

/** What a person reads for what sets a value. */
const shownSet = (setter: Setter): string => {
  switch (setter.kind) {
    case "class":
      return setter.token;
    case "rule":
      return setter.found.rule.selector;
    case "inline":
      return "style";
    case "default":
      return "";
  }
};

/** A value off the steps as written: its class, or its declared value. */
const offOf = (
  setter: Setter,
  winner: TuneWinner,
  flow: Flow
): string | null => {
  if (setter.kind === "class") {
    return setter.token;
  }
  if (setter.kind === "rule") {
    return valueSpot(setter.found, winner, flow, "").text;
  }
  return setter.link.set.kind === "inline" ? setter.link.set.text : null;
};

/** A scope's trace, a refusal thrown inside it answered as refused. */
async function scoped(
  trace: () => Promise<TuneSource[]> | TuneSource[]
): Promise<Scoped> {
  try {
    return { writable: true, sources: await trace() };
  } catch (error) {
    if (error instanceof Refused) {
      return { writable: false, refusal: error.refusal };
    }
    throw error;
  }
}

/* --- One offer per control (plan section 2, 3.7) ---------------------------- */

type ChangeOffer = TuneTracedWinner["offers"]["change"]["line"];
type RemoveOffer = NonNullable<TuneTracedWinner["offers"]["remove"]["line"]>;

const NODE_MODULES = "/node_modules/";
/** How many of the element's use sites the brief names, innermost first: past them the chain is the app's shell. */
const USES_SAID = 4;

/** The winning declaration as the agent's brief names it. */
function declaredOf(part: Part): string {
  const set = part.winner.chain[0]?.set;
  if (set?.kind === "rule") {
    const file = set.sheet ? sheetFile(part.ctx.host.root, set.sheet) : null;
    const where = file ? ` in ${fromRoot(part.ctx.host.root, file)}` : "";
    return `\`${set.selector} { ${set.property}: ${set.text} }\`${where}`;
  }
  if (set?.kind === "inline") {
    return `its style attribute (\`${set.property}: ${set.text}\`)`;
  }
  return "the browser's default";
}

/** The agent's whole brief for one of a part's controls (core words `brief`). */
const briefOf = (
  part: Part,
  action: "change" | "remove",
  scope: TuneScope,
  candidates: string[]
): string => {
  const { ask } = part.ctx;
  const own = part.line?.ask ?? ask;
  return words.brief({
    action,
    at: `${stampPlace(own.stamp, own.calls)} (<${ask.tag}>)`,
    uses: ask.calls
      .filter((one) => !one.file.includes(NODE_MODULES))
      .slice(0, USES_SAID)
      .map((one) => `${one.component} at ${stampPlace(one)}`),
    property: part.winner.property,
    value: part.winner.value,
    scope,
    declared: declaredOf(part),
    candidates,
  });
};

/** A place as the brief lists it: what stands there, where, under what condition. */
const candidateOf = (place: {
  at: string;
  note: string | null;
  set: string;
}): string =>
  `${place.set ? `\`${place.set}\` at ` : ""}${place.at}${place.note ? ` (${place.note})` : ""}`;

/** A source an `agent` change is drawn by and never written: each step's CSS ({@link stepCss}) inline on the element, so its control behaves as a write's. */
function drawnSource(part: Part): TuneSource {
  const { winner, steps, ctx } = part;
  const longhands = winner.sides.map((side) =>
    longhandOf(winner.property, side)
  );
  return {
    at: stampPlace(ctx.ask.stamp, ctx.ask.calls),
    set: part.from,
    covers: part.covers,
    beaten: null,
    reach: { kind: "stamp", stamp: ctx.ask.stamp, signature: [] },
    files: [ctx.ask.stamp.file],
    note: null,
    preview: {
      kind: "inline",
      replaces: null,
      steps: Object.fromEntries(
        steps.map((step) => [
          step.token,
          longhands.map((one): [string, string] => [one, stepCss(step)]),
        ])
      ),
      css: {},
      band: null,
      typed: drawnBeside(winner.property, winner.sides, winner.hidden),
    },
    plan: "",
  };
}

/** A removal an `agent` Remove is drawn by and never written: the element's own. */
const drawnRemoval = (part: Part): TuneRemoval => ({
  at: stampPlace(part.ctx.ask.stamp, part.ctx.ask.calls),
  set: part.from,
  note: null,
  alone: sidesInOrder(part.winner.property, part.winner.sides),
  covers: part.covers,
  reach: [{ kind: "stamp", stamp: part.ctx.ask.stamp, signature: [] }],
  files: [part.ctx.ask.stamp.file],
  plan: "",
});

/** Why a keep writes none of a source's steps, by why it writes each: what is said of every one of them; else what is true of them all, since one step's own words would name a step nobody chose. */
function unkeptWhy(
  { css, from, property }: TunePlan,
  refusals: readonly { code: string; said: string }[]
): Unkept {
  const [first, ...rest] = refusals;
  if (first && rest.every(({ said }) => said === first.said)) {
    return { code: first.code, said: first.said };
  }
  return css || !first
    ? { code: "off-step", said: words.noScale(property) }
    : { code: first.code, said: words.noStepLike(from, property) };
}

/**
 * A source with the steps a keep writes there alone, each asked by the rule
 * the keep asks it by (step-check.ts), in a file the keep writes; or, where
 * it writes none of those it has, why.
 */
function keepable(ctx: Ctx, source: TuneSource): TuneSource | Unkept {
  const plan = planOf(source.plan);
  if (!plan) {
    return source;
  }
  const place = writePlace(ctx, plan.file);
  if (place.abs === undefined) {
    return place;
  }
  const checks = Object.keys(plan.keys).map(
    (step) =>
      [
        step,
        stepCheck({ css: ctx.css, root: ctx.host.root }, plan, step, ctx.tw),
      ] as const
  );
  const writes = new Set(
    checks.flatMap(([step, check]) => ("code" in check ? [] : [step]))
  );
  if (writes.size === checks.length) {
    return source;
  }
  if (writes.size === 0) {
    return unkeptWhy(
      plan,
      checks.flatMap(([, check]) => ("code" in check ? [check] : []))
    );
  }
  const only = <T>(of: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(of).filter(([step]) => writes.has(step)));
  return {
    ...source,
    preview: {
      ...source.preview,
      steps: only(source.preview.steps),
      css: only(source.preview.css),
    },
    plan: planText({ ...plan, keys: only(plan.keys) }),
  };
}

/** A scope's sources as a keep writes them ({@link keepable}); refused where the keep would refuse every one. */
function kept(ctx: Ctx, said: Scoped): Scoped {
  if (!said.writable) {
    return said;
  }
  const sources: TuneSource[] = [];
  let why: Unkept | null = null;
  for (const one of said.sources) {
    const checked = keepable(ctx, one);
    if ("said" in checked) {
      why ??= checked;
    } else {
      sources.push(checked);
    }
  }
  return sources.length === 0 && why
    ? {
        writable: false,
        refusal: refusalOf(why.code, why.said, ["pin"], ""),
      }
    : { writable: true, sources };
}

/** A change at a scope as one offer: one source a write, several the places he picks among, a refusal the agent's. */
function changeOffer(
  part: Part,
  scope: TuneScope,
  scopeTraced: Scoped
): ChangeOffer {
  const said = kept(part.ctx, scopeTraced);
  if (said.writable) {
    const [one, ...more] = said.sources;
    const candidates = said.sources.map(candidateOf);
    if (one && more.length === 0) {
      return {
        kind: "write",
        sources: [one],
        why: "",
        brief: briefOf(part, "change", scope, candidates),
      };
    }
    if (one) {
      const why = words.placesWhy(
        said.sources.length,
        conditionsOf(said.sources.flatMap((source) => source.note ?? []))
      );
      return {
        kind: "places",
        sources: said.sources,
        why,
        brief: briefOf(part, "change", scope, candidates),
      };
    }
  }
  const refusal = said.writable ? null : said.refusal;
  const why = refusal?.words ?? words.noSetter(part.winner.property);
  return {
    kind: "agent",
    sources: [drawnSource(part)],
    why,
    brief: briefOf(part, "change", scope, refusal?.candidates ?? []),
  };
}

/** Refusals of Remove that leave no control: nothing on the element sets the value, or it comes down from an ancestor. */
const NO_REMOVE = new Set(["unset", "inherited"]);

/** Remove at a scope as one offer; null where nothing on the element sets the value. */
function removeOffer(
  part: Part,
  scope: TuneScope,
  said: RemoveScoped
): RemoveOffer | null {
  if (said.removable) {
    const { removable: _removable, ...removal } = said;
    return {
      kind: "write",
      sources: [removal],
      why: "",
      brief: briefOf(part, "remove", scope, [candidateOf(removal)]),
    };
  }
  if (NO_REMOVE.has(said.refusal.code)) {
    return null;
  }
  return {
    kind: "agent",
    sources: [drawnRemoval(part)],
    why: said.refusal.words,
    brief: briefOf(part, "remove", scope, said.refusal.candidates ?? []),
  };
}

const VARIANT_NOTE = /^([\w$-]+): .*$/u;
const NOT_NOTE = /^not /u;

/** What a place's condition depends on: a variant group's name (`size: small` → `size`), a conditional's test (`not open` → `open`). */
const conditionOf = (note: string): string =>
  note.replace(VARIANT_NOTE, "$1").replace(NOT_NOTE, "");

/** A preview the page can draw before its stylesheet has what it reads ({@link withThemeValues}): each step's CSS, whatever it is written in, and its value alone: the page draws every one important. */
function drawable(ctx: Ctx, preview: TunePreviewRule): TunePreviewRule {
  const { tw } = ctx;
  if (!tw) {
    return preview;
  }
  const given = (declarations: TuneGives[]): TuneGives[] =>
    declarations.map(([name, value, when]) =>
      givesOf(
        name,
        withThemeValues(tw, value.replace(IMPORTANT_TAIL, "")),
        when ?? null
      )
    );
  return {
    ...preview,
    steps: Object.fromEntries(
      Object.entries(preview.steps).map(([step, declarations]) => [
        step,
        given(declarations),
      ])
    ),
    typed: given(preview.typed),
  };
}

/** A part's four offers: change and remove at each scope. */
function offersOf(
  part: Part,
  scopes: { every: Scoped; line: Scoped },
  removes: Removals
): TuneTracedWinner["offers"] {
  const change = (scope: TuneScope): ChangeOffer => {
    const offer = changeOffer(part, scope, scopes[scope]);
    return {
      ...offer,
      sources: offer.sources.map((source) => ({
        ...source,
        preview: drawable(part.ctx, source.preview),
      })),
    };
  };
  const remove = (scope: TuneScope): RemoveOffer | null => {
    const offer = removeOffer(part, scope, removes[scope]);
    return (
      offer && {
        ...offer,
        sources: offer.sources.map((removal) =>
          removal.adds
            ? { ...removal, adds: drawable(part.ctx, removal.adds) }
            : removal
        ),
      }
    );
  };
  return {
    change: { line: change("line"), every: change("every") },
    remove: { line: remove("line"), every: remove("every") },
  };
}

/* --- The class path: a setter answer (setter/setters.ts) as sources ------------ */

type ClassSetter = Extract<Setter, { kind: "class" }>;
type RuleSetter = Extract<Setter, { kind: "rule" }>;

/** A list's element as a choice's branch point: an index read off a list (setter/walk.ts `arrayMember`), or a list's item (`pickValues`: `items.map`, `{#each}`, `v-for`). */
const LIST_POINT = /^(?:index|item):/u;
/** A prop's default as a choice's branch point (setter/walk.ts `propValues`): what its use passes says no condition of the file's. */
const DEFAULT_POINT = /^default:/u;

/** A choice's id after its instance: a branch point's file and offset, a variant group's name after it, or a class key's object (`key:`). */
const CHOICE = /^(key:)?(.+):(\d+)(?::([\w$-]+))?$/u;

/** The node of `code` that starts at `start` and is a branch point (a conditional, a class object). */
const pointAt = (code: Code, start: number): Node | null => {
  for (const root of [code.fragment, ...code.programs]) {
    const found = root
      ? findNode(
          root,
          (node) =>
            node.start === start &&
            (node.type === "ConditionalExpression" ||
              node.type === "ObjectExpression")
        )
      : null;
    if (found) {
      return found;
    }
  }
  return null;
};

/** The condition one branch a literal stands in applies under, as a person reads it; null where the walk's branch point names none. */
function whenOfChoice(
  ctx: Ctx,
  choice: LiteralSpan["choices"][number]
): string | null {
  const id = choice.id.slice(choice.id.lastIndexOf("|") + 1);
  if (LIST_POINT.test(id)) {
    // One element of a list (`items.map(…)`, `{#each}`, `v-for`): the elements its literal reaches are those that carry its classes.
    return words.listItem(Number(choice.branch) + 1);
  }
  if (DEFAULT_POINT.test(id)) {
    return null;
  }
  const [, key, file, at, group] = CHOICE.exec(id) ?? [];
  if (group) {
    return words.variantIs(group, choice.branch);
  }
  let code: Code;
  try {
    code = ctx.reader.read(file ?? "");
  } catch {
    return null;
  }
  const point = pointAt(code, Number(at));
  if (key && point?.type === "ObjectExpression") {
    const value = propertiesOf(point).get(choice.branch);
    return value ? textOf(code, value) : null;
  }
  const test =
    point?.type === "ConditionalExpression" ? nodeAt(point, "test") : null;
  if (!test) {
    return null;
  }
  const said = textOf(code, test);
  return choice.branch === "0" ? said : words.notWhile(said);
}

/** The conditions a literal applies under, as a person reads them: `size: small`, the conditional's test, the class key's value. */
const whenOf = (ctx: Ctx, span: LiteralSpan): string[] =>
  span.choices.flatMap((choice) => whenOfChoice(ctx, choice) ?? []);

/** The use site a literal standing at one of the element's use sites is in: its file and the tag's offset. */
function useSiteOf(
  ctx: Ctx,
  owner: Owner,
  file: string
): { file: string; offset: number } | null {
  const call = owner.calls.find(
    (one) => fileOf(ctx.host.root, one.file) === file
  );
  if (!call) {
    return null;
  }
  try {
    const code = ctx.reader.read(file);
    return { file, offset: offsetAt(code.text, call.line, call.column) };
  } catch {
    return null;
  }
}

/** A literal the setter answer names, as the trace's hit: its class's span, the literal round it, and how it reaches the element. */
function hitOf(part: Part, span: LiteralSpan): Hit {
  const { ctx, setter } = part;
  const code = ctx.reader.read(span.file);
  return {
    classes: span.classes,
    lasting: span.lasting,
    conditional: span.conditional,
    when: [
      ...whenOf(ctx, span),
      ...(span.stands === "use" ? [words.passedIn] : []),
    ],
    directive: span.kind === "directive",
    end: span.token.at + span.token.name.length,
    ...(span.entry ? { entry: span.entry } : {}),
    file: span.file,
    literal: { start: span.start, end: span.end },
    prop:
      span.stands === "use" ? useSiteOf(ctx, setter.owner, span.file) : null,
    shared: span.stands === "shared" ? sharedAt(code, span.start) : null,
    spares: span.spares,
    start: span.token.at,
    unpassed: span.unpassed,
  };
}

/** A class an `@apply` lists, in a project utility's body or a rule's. */
type AppliedSetter = Extract<UtilitySetter, { kind: "applied" }>;

/** The class an `@apply` in a project utility's or a rule's body lists, as the trace's hit: the `@apply` its literal, with every class it lists. */
function appliedHit(ctx: Ctx, setter: AppliedSetter): Hit {
  const { text } = ctx.reader.read(setter.file);
  const start = text.lastIndexOf(APPLY, setter.applied.start);
  const ends = text.slice(setter.applied.end).search(APPLY_END);
  const end = ends === -1 ? text.length : setter.applied.end + ends;
  const classes = text
    .slice(start + APPLY.length, end)
    .split(SPACES)
    .filter((one) => one && one !== "!important");
  return {
    applied: setter.block,
    classes,
    lasting: classes,
    conditional: false,
    when: [],
    directive: false,
    end: setter.applied.end,
    file: setter.file,
    literal: { start, end },
    prop: null,
    shared: null,
    spares: null,
    start: setter.applied.start,
    unpassed: false,
  };
}

/** The class setter for another class of the element's than the one placed: what Tailwind writes for it. */
function classNamed(
  { ask, tw }: Ctx,
  winner: TuneWinner,
  setter: ClassSetter,
  token: string
): ClassSetter {
  if (token === setter.token || !tw) {
    return setter;
  }
  const set = winner.chain[0]?.set;
  const served = servedOf(
    tw,
    token,
    {
      flow: ask.flow,
      longhand: longhandOf(winner.property, winner.sides[0] ?? "all"),
    },
    set?.kind === "rule" ? set : null
  );
  return served && served !== UNSERVED
    ? { ...setter, token, ...served }
    : setter;
}

const UTILITY_NAME = /^@utility\s+(\S+)/u;

/** The rule a write stands in the body of: a project utility, or a plain rule, by the classes its selector names; and the rules round the declaration there, the plain rule's own first. */
interface BodyOf {
  chain: readonly string[];
  groups: readonly string[];
  names: readonly string[];
  utility: boolean;
}

/**
 * The reach of a write in a rule's body: what the page's rule wins on, and
 * where that body goes besides ({@link bodyTakenBy}). A utility's goes to
 * its variants, as Tailwind v3 makes them of any class it finds in a layer,
 * and any class's to what applies it.
 */
function bodyReach(
  part: Part,
  { chain, groups, names, utility }: BodyOf
): TuneReachRule {
  const [name] = names;
  if (name === undefined) {
    return { kind: "rule" };
  }
  const { ctx, setter, winner } = part;
  const v3 = ctx.tw !== null && isTailwind3(ctx.host.root);
  const { variable } = setter.link;
  const taken: TuneTaken = {
    ...bodyTakenBy(
      {
        applied: ctx.applied,
        css: ctx.css,
        read: (file) => ctx.reader.read(file),
        tw: ctx.tw,
        v3,
      },
      names,
      {
        flow: ctx.ask.flow,
        longhands: variable
          ? [variable]
          : winner.sides.map((side) => longhandOf(winner.property, side)),
      }
    ),
    body: [...groups, ...pastClass(chain, name)],
  };
  return utility || v3
    ? { kind: "rule", taken }
    : {
        kind: "rule",
        // A plain rule's own class is no utility: another rule of that class is another rule.
        taken: {
          ...taken,
          utilities: taken.utilities.filter((one) => !names.includes(one.name)),
        },
      };
}

/** The reach of a write in rule `found`'s body. */
const ruleReach = (part: Part, found: Found): TuneReachRule => {
  const { chain, conditions, rule } = found;
  const utility = conditions[0]?.match(UTILITY_NAME)?.[1];
  return bodyReach(part, {
    chain,
    groups: utility ? conditions.slice(1) : conditions,
    names: utility ? [utility] : classesIn(rule.selector),
    utility: utility !== undefined,
  });
};

/** The reach of a write in an `@apply`: the body of the last utility it was reached through, or, reached through none, the rule the page names (`body { @apply text-tx; }`). */
const applierReach = (part: Part, found: AppliedSetter): TuneReachRule => {
  const utility = found.through.at(-1);
  const { set } = part.setter.link;
  return bodyReach(part, {
    ...found.place,
    names: utility
      ? [utility]
      : classesIn(set.kind === "rule" ? set.selector : ""),
    utility: utility !== undefined,
  });
};

/** A project utility's setter as the rule the trace edits in place. */
const utilityRule = (setter: ClassSetter, found: Found): RuleSetter => ({
  kind: "rule",
  built: null,
  found,
  link: setter.link,
  owner: setter.owner,
  scoped: false,
});

/**
 * What a change at every use is written over: the setter as the place it is
 * written in holds it. A value set in a project rule's body is that body's,
 * whatever carries the rule: the utility a class names on the element has
 * variants that wrap the body whole, and the classes beside it there compete
 * with the utility's rule, none with what stands in it. So a declaration is
 * the body's rule, and a class its `@apply` lists stands among the classes
 * the body gives with it, under its own widths and its `@apply`'s.
 */
function heldIn(
  { answer, ctx, winner }: Part,
  setter: ClassSetter
): ClassSetter | RuleSetter {
  if (answer?.kind !== "utility") {
    return setter;
  }
  const { setter: found } = answer;
  if (found.kind === "declaration") {
    return utilityRule(setter, found.found);
  }
  return {
    ...classNamed(ctx, winner, setter, found.applied.name),
    owner: { ...setter.owner, classes: found.beside },
    within: found.within,
  };
}

/** A part as a change at every use writes it: over the setter as its place holds it ({@link heldIn}), for the widths that covers. */
const heldPart = (part: Part): Part => {
  if (part.setter.kind !== "class") {
    return part;
  }
  const setter = heldIn(part, part.setter);
  return { ...part, setter, ...bandFor(part.ctx, setter, part.winner) };
};

/** Where the walk stopped, in one line: what the class comes from where the file says (Astro's props), the code it couldn't follow, or, where it stopped at no code of the file's (a Vue root's fallthrough), why. */
function openSaid(open: Open, at: string): string {
  if (open.said) {
    return words.stopped(at, open.said);
  }
  return open.text === ""
    ? words.stopped(at, open.why)
    : words.computed(open.text, at);
}

/**
 * Why an element a library draws has no setter: its library and the file
 * that uses it, where no one tag there could be named (a component used
 * more than once in the file, or nowhere the page reads); null for any
 * other element.
 */
function libraryUnplaced(
  ctx: Ctx,
  owner: Owner,
  reason: string
): string | null {
  if (reason !== "no-place" || !libraryPlace(ctx, owner.stamp)) {
    return null;
  }
  const calls = owner.stamp === ctx.ask.stamp ? ctx.asked.calls : owner.calls;
  const use = calls.find((one) => !libraryPlace(ctx, one));
  // Named by the component the project uses and its package, never by the package's file on disk.
  const library = words.library(
    use?.component ?? basename(owner.stamp.file).replace(EXTENSION, ""),
    packageOf(owner.stamp.file) ?? basename(owner.stamp.file)
  );
  if (!use) {
    return words.drawnBy(library, null);
  }
  const file = fromRoot(ctx.host.root, fileOf(ctx.host.root, use.file));
  return words.drawnBy(library, use.line > 0 ? `${file}:${use.line}` : file);
}

/** Why nothing says what the component in `component` was given where a Vue file uses it: no one of that file's tags is told from the others ({@link vueUnplaced}). Null for one whose use is told. */
function useUntold(ctx: Ctx, component: string): string | null {
  const { root } = ctx.host;
  const use = ctx.asked.calls.find(
    (one) => vueUnplaced(one) && fileOf(root, one.component) === component
  );
  return (
    (use &&
      words.useUntold(
        basename(component).replace(EXTENSION, ""),
        fromRoot(root, fileOf(root, use.file))
      )) ??
    null
  );
}

/** Where the walk stopped, as a refusal names it: the first place's code and line. */
const stoppedAt = (root: string, open: Open): string =>
  openSaid(
    open,
    open.line > 0
      ? `${fromRoot(root, open.file)}:${open.line}`
      : fromRoot(root, open.file)
  );

/** Each place the walk stopped at, as the agent's brief lists it. */
const openCandidates = (root: string, opens: readonly Open[]): string[] =>
  opens.map(
    (one) =>
      `\`${one.text}\` at ${fromRoot(root, one.file)}:${one.line} (${one.why})`
  );

/** Why no setter is proven, as a refusal carrying every candidate for the agent's brief. */
function notProven(part: Part): Refused {
  const { answer, ctx, setter } = part;
  const { root } = ctx.host;
  if (answer?.kind !== "not-proven") {
    return new Refused({
      code: "not-found",
      words: words.notFound(
        part.from,
        stampPlace(setter.owner.stamp, setter.owner.calls)
      ),
      offers: ["pin"],
      pin: "",
    });
  }
  const [open] = answer.opens;
  const use = open?.prop ? useUntold(ctx, open.file) : null;
  const candidates = [
    ...answer.holders.map(
      (one) =>
        `\`${one.token.name}\` at ${fromRoot(root, one.file)}:${one.line}`
    ),
    ...openCandidates(root, answer.opens),
  ];
  const said = open
    ? (use ?? stoppedAt(root, open))
    : (libraryUnplaced(ctx, setter.owner, answer.reason) ??
      `${answer.said.charAt(0).toUpperCase()}${answer.said.slice(1)}.`);
  return new Refused({
    code: answer.reason,
    words: said,
    offers: ["pin"],
    pin: "",
    candidates,
  });
}

/**
 * Every use of a class: its literal, alone or by elimination; a project
 * utility's own declaration; where several literals hold it and none is
 * proven the setter, each holder proven to apply on the element (a class
 * added beside it moves the element: plan section 2's places, each a write
 * that wins there); else refused with every candidate. A holder under a
 * condition the page's classes don't prove (a variant group's option, a
 * conditional's branch) is never offered: its write may move other
 * elements and not this one.
 */
async function classEvery(
  part: Part,
  setter: ClassSetter
): Promise<TuneSource[]> {
  const { answer } = part;
  if (answer?.kind === "literal") {
    const span = answer.setter;
    return [
      await hitSource(
        part,
        classNamed(part.ctx, part.winner, setter, span.token.name),
        hitOf(part, span),
        span.stands === "tag",
        "every"
      ),
    ];
  }
  if (answer?.kind === "utility" && answer.setter.kind === "applied") {
    return [
      await appliedSource(part, setter, {
        setter: answer.setter,
        token: answer.token,
      }),
    ];
  }
  if (
    answer?.kind === "not-proven" &&
    answer.reason === "several" &&
    answer.applying.length > 0
  ) {
    const sources: TuneSource[] = [];
    for (const span of answer.applying) {
      sources.push(
        await hitSource(
          part,
          classNamed(part.ctx, part.winner, setter, span.token.name),
          hitOf(part, span),
          span.stands === "tag",
          "every"
        )
      );
    }
    return sources;
  }
  if (answer?.kind === "not-proven" && answer.reason === "several") {
    throw await unprovenPlaces(part, setter, answer.holders);
  }
  throw notProven(part);
}

/** Why several literals that hold a class, none proven to apply on the element, go to the agent: what each one's place depends on, with every candidate for the brief. */
async function unprovenPlaces(
  part: Part,
  setter: ClassSetter,
  holders: readonly LiteralSpan[]
): Promise<Refused> {
  const notes: string[] = [];
  for (const span of holders) {
    try {
      const { note } = await hitSource(
        part,
        classNamed(part.ctx, part.winner, setter, span.token.name),
        hitOf(part, span),
        span.stands === "tag",
        "every"
      );
      notes.push(...(note ? [note] : []));
    } catch {
      // A holder Tune can't write at says no condition of its own: the others' still say what the choice depends on.
    }
  }
  const { refusal } = notProven(part);
  return new Refused({
    ...refusal,
    words: words.placesWhy(holders.length, conditionsOf(notes)),
  });
}

/** What the notes of several places depend on, each once: a variant group's name, a conditional's test. */
const conditionsOf = (notes: readonly string[]): string[] => [
  ...new Set(
    notes.flatMap((note) =>
      note
        .split(", ")
        .filter((one) => one !== words.passedIn)
        .map(conditionOf)
    )
  ),
];

/** Whether the project's Tailwind sorts a utility of the project's by what it declares: v4's does; v3's stands where its layer writes it. */
const sorted = (ctx: Ctx): boolean =>
  ctx.tw !== null && !isTailwind3(ctx.host.root);

/** Whether a write that leaves a rule's body declaring something else (`changes`) moves the rule in Tailwind's order: it stands in an `@utility`'s. */
const sortsBody = (ctx: Ctx, found: Found, changes = true): boolean =>
  changes && UTILITY_NAME.test(found.conditions[0] ?? "") && sorted(ctx);

/** Whether a source writes a class that declares other names than class `token` it goes in for, or beside it: what an `@utility` it stands in is sorted by. */
function declaresOther(
  { tw }: Ctx,
  token: string,
  source: TuneSource
): boolean {
  const plan = planOf(source.plan);
  if (!(tw && plan)) {
    return false;
  }
  const namesOf = (names: readonly string[]): string =>
    names
      .flatMap((name) => writtenBy(tw, name) ?? [])
      .map(({ property }) => property)
      .sort()
      .join(" ");
  const was = namesOf([token]);
  return Object.keys(plan.keys).some((step) => {
    const made = (plannedText(plan, step) ?? "").split(SPACES).filter(Boolean);
    const stands = plan.start === plan.end ? [token] : [];
    return namesOf([...stands, ...made]) !== was;
  });
}

/** The class an `@apply` lists as a source ({@link heldIn} is what it is written over): every element the rule it stands in wins on moves. */
async function appliedSource(
  part: Part,
  setter: ClassSetter,
  answer: { setter: AppliedSetter; token: string }
): Promise<TuneSource> {
  const { ctx } = part;
  const { setter: found } = answer;
  const source = await hitSource(
    part,
    setter,
    appliedHit(ctx, found),
    false,
    "every"
  );
  return {
    ...source,
    sorts:
      found.through.length > 0 &&
      sorted(ctx) &&
      declaresOther(ctx, setter.token, source),
    beaten: carrierBeats(part, setter, answer, source.covers.from),
    reach: applierReach(part, found),
    files: [fromRoot(ctx.host.root, found.file)],
  };
}

/**
 * The wider class of the element's that stops what is written from `from` px
 * up in the body of a rule it carries: Tailwind orders one after every
 * utility, and after every rule in a layer under them, but one in a state
 * neither beats nor is beaten by it at every width.
 */
function carrierBeats(
  { ctx, winner }: Part,
  setter: ClassSetter,
  { setter: found, token }: { setter: AppliedSetter; token: string },
  from: number | null
): TuneBeaten | null {
  const { bearer, holder, set } = setter.link;
  const under =
    found.through.length > 0 ||
    (set.kind === "rule" && underUtilities(set.conditions));
  const plain = [token, setter.token].every(
    (one) => ctx.tw && variantsOf(ctx.tw, one)?.rest === PLAIN
  );
  return from !== null && under && plain
    ? widerClass(ctx, ownerOf(ctx, bearer ?? holder), winner, from, PLAIN)
    : null;
}

/** Where Remove deletes a class setter, as its place holds it ({@link heldIn}): its literal's token, a utility's declarations, or the class its `@apply` lists. */
async function classPlaces(
  part: Part,
  setter: ClassSetter | RuleSetter,
  answer: Extract<SetterAnswer, { kind: "literal" | "utility" }>
): Promise<[RemovePlace, ...RemovePlace[]]> {
  const { ctx, winner } = part;
  if (answer.kind === "utility") {
    refuseBrought(
      part,
      setter.kind === "rule"
        ? `${setter.found.property}: ${setter.found.value.text}`
        : setter.token,
      answer.setter
    );
  }
  if (setter.kind === "rule") {
    return rulePlaces(part, setter);
  }
  const applied =
    answer.kind === "utility" && answer.setter.kind === "applied"
      ? answer.setter
      : null;
  const hit = applied
    ? appliedHit(ctx, applied)
    : hitOf(part, answer.setter as LiteralSpan);
  const named = applied
    ? setter
    : classNamed(
        ctx,
        winner,
        setter,
        (answer.setter as LiteralSpan).token.name
      );
  if (hit.spares?.empty && hit.classes.length === 1) {
    // Neither the attribute gone nor an empty one keeps the component's own off.
    const why = words.sparesOwn(hit.spares.component);
    throw new Refused(removeRefusal(part, "spared", why, ["pin"]));
  }
  const { text } = ctx.reader.read(hit.file);
  const reached = applied
    ? {
        reach: applierReach(part, applied),
        files: [fromRoot(ctx.host.root, hit.file)],
      }
    : await hitReach(
        ctx,
        named,
        hit,
        (answer.setter as LiteralSpan).stands === "tag",
        false
      );
  const place: RemovePlace = {
    at: placeOf(ctx.host.root, hit.file, text, hit.start),
    reach: reached.reach,
    files: reached.files,
    sorts: applied !== null && applied.through.length > 0 && sorted(ctx),
    span: classSpan(ctx, named, hit, winner.property),
  };
  return [place];
}

/** Whether a class is one of the project's own `@utility`s. */
const ownUtility = (ctx: Ctx, name: string): boolean =>
  ctx.tw !== null && isProjectUtility(ctx.css, ctx.tw.entry, name);

/**
 * The class that applies again once a literal's class is deleted, where a
 * merge had dropped it for that one (`py-space-2` of a recipe's base, under
 * the `py-0` of the option picked), and what it gives each of the part's
 * longhands; `unsure` where the page's classes can't say whether it does, or
 * which of several; null where none can.
 */
function backOf(
  part: Part,
  answer: Extract<SetterAnswer, { kind: "literal" | "utility" }>
):
  | { gives: Record<string, [string, string]>; kind: "back"; name: string }
  | { at: string; kind: "unsure"; name: string }
  | null {
  const { ctx, setter, winner } = part;
  const { tw } = ctx;
  if (answer.kind !== "literal" || !tw) {
    return null;
  }
  const { variants } = baseOf(answer.token);
  const gives: Record<string, [string, string]> = {};
  const names = new Set<string>();
  for (const side of winner.sides) {
    const longhand = longhandOf(winner.property, side);
    const givers = (name: string) =>
      setBy(tw, name).filter((each) =>
        givesLonghand(each.property, longhand, ctx.ask.flow)
      );
    // What the class that goes sets it on: its element, or a child of it.
    const on = givers(answer.token).at(-1)?.on;
    const sets = (name: string) => givers(name).some((each) => each.on === on);
    const hidden = answer.hides.filter(
      (each) => each.applies !== "no" && sets(each.name)
    );
    const [one] = hidden;
    if (!one) {
      continue;
    }
    // Another of Tailwind's classes there that sets it in the same states may be what dropped it too; one of the project's own a merge doesn't know, and it has to lose to the one that comes back where it is what sets it next.
    const beside = setter.owner.classes.some(
      (each) =>
        each !== answer.token &&
        baseOf(each).variants === variants &&
        sets(each) &&
        (ownUtility(ctx, each)
          ? (winner.runnerUp?.classes ?? []).includes(each) &&
            !writtenAfter(tw, one.name, each)
          : true)
    );
    const served = servedOf(
      tw,
      one.name,
      { flow: ctx.ask.flow, longhand },
      null
    );
    if (
      beside ||
      !served ||
      served === UNSERVED ||
      hidden.some((each) => each.applies !== "yes" || each.name !== one.name)
    ) {
      return { at: one.at, kind: "unsure", name: one.name };
    }
    gives[longhand] = [
      served.written.property,
      withThemeValues(tw, served.written.value, one.name),
    ];
    names.add(one.name);
  }
  return names.size > 0
    ? { gives, kind: "back", name: [...names].join(" ") }
    : null;
}

/** The class a class's Remove deletes: the literal's, or the one an `@apply` lists; null where it deletes a declaration of a utility's body. */
const classDeleted = (
  answer: Extract<SetterAnswer, { kind: "literal" | "utility" }>
): string | null => {
  if (answer.kind === "literal") {
    return answer.token;
  }
  return answer.setter.kind === "applied" ? answer.setter.applied.name : null;
};

/** What class `name` takes with it once deleted: the custom properties it declares, where it declares any. */
function takenBy(ctx: Ctx, name: string | null): Pick<TuneRemoval, "takes"> {
  const written = ctx.tw && name ? (writtenBy(ctx.tw, name) ?? []) : [];
  const takes = new Set(
    written.flatMap((one) =>
      one.property.startsWith("--") ? [one.property] : []
    )
  );
  return takes.size > 0 ? { takes: [...takes] } : {};
}

/**
 * Remove for a class (plan 3.6): Every use deletes the setter where it sets
 * nothing but the removed property, else hands off; This line deletes it
 * where it stands on the tag, and where it is shared (nothing shared is
 * deleted) adds the class that gives the runner-up's value on the line,
 * handing off only where no class on the scale gives it.
 */
async function classRemovals(
  part: Part,
  setter: ClassSetter
): Promise<Removals> {
  const { answer } = part;
  if (answer?.kind !== "literal" && answer?.kind !== "utility") {
    const { refusal } = notProven(part);
    return {
      every: { removable: false, refusal },
      line: { removable: false, refusal },
    };
  }
  const held = heldIn(part, setter);
  const places = await classPlaces(part, held, answer);
  const [place] = places;
  const candidates = [
    candidateOf({ at: place.at, note: null, set: answer.token }),
  ];
  const back = backOf(part, answer);
  const refusal = (code: string, said: string): RemoveScoped => ({
    removable: false,
    refusal: { ...removeRefusal(part, code, said, ["pin"]), candidates },
  });
  const deleted = (scope: TuneScope): RemoveScoped => {
    if (answer.remove.every !== "delete") {
      return refusal(
        "sets-more",
        words.setsMore(answer.token, answer.remove.others)
      );
    }
    if (back?.kind === "unsure") {
      return refusal(
        "brings-back",
        words.bringsBack(answer.token, back.name, back.at)
      );
    }
    const covers = bandWritten(part.ctx, held, part.winner) ?? EVERY_WIDTH;
    const deletes = removeTraced({ ...part, covers }, scope, places);
    if (!deletes.removable) {
      return deletes;
    }
    return {
      ...deletes,
      ...(answer.kind === "literal"
        ? {
            gone: answer.token,
            hides: answer.hides.map(({ beside }) => beside),
          }
        : {}),
      ...(back ? { back: { class: back.name, gives: back.gives } } : {}),
      ...takenBy(part.ctx, classDeleted(answer)),
    };
  };
  const every = deleted("every");
  if (answer.remove.line === "as-every" && !part.line) {
    return { every, line: deleted("line") };
  }
  const shared: RemoveScoped = {
    removable: false,
    refusal: {
      ...removeRefusal(
        part,
        "shared",
        words.removeShared(answer.token, place.at),
        ["every", "pin"]
      ),
      candidates,
    },
  };
  return { every, line: runnerUpRemoval(onLine(part)) ?? shared };
}

/** The classes of a property's utility that give a value by its name (`p-0`, `rounded-none`, `bg-transparent`, `outline-current`), and `inherit`. */
const NAMED_SUFFIXES = [
  "0",
  "none",
  "transparent",
  "current",
  "inherit",
] as const;
type NamedSuffix = (typeof NAMED_SUFFIXES)[number];

/** The one that gives a property's initial value, where a class gives it; a type size's and a text colour's is the browser's own. */
const INITIAL_SUFFIX: Partial<Record<TuneProperty, NamedSuffix>> = {
  padding: "0",
  margin: "0",
  gap: "0",
  radius: "none",
  "background-color": "transparent",
  "border-width": "0",
  "border-color": "current",
  "outline-width": "0",
  "outline-color": "current",
  "box-shadow": "none",
};

/** The value a named class gives, as one typed by hand is (`none` a shadow's, no radius), by which a keep names the step it writes. */
const namedValue = (property: TuneProperty, suffix: NamedSuffix): string => {
  switch (suffix) {
    case "current":
      return "currentcolor";
    case "0":
      return "0px";
    case "none":
      return property === "box-shadow" ? "none" : "0px";
    case "inherit":
    case "transparent":
      return suffix;
  }
};

/** A length of zero as a class or a reset writes it: `0`, `0px`, Tailwind's `calc(var(--spacing) * 0)`. */
const ZERO = /^(?:0(?:\.0+)?(?:px|r?em|%)?|calc\(var\(--spacing\)\*0\))$/u;

/**
 * This line's Remove of a shared setter (plan 3.6): the runner-up's value,
 * as the page read it with the setter's class off, written on the line by
 * 3.5's rules as a class of the project's scale. A runner-up rule on the
 * element gives its token's step, or its own class for the part's sides;
 * a value of its own (a reset's `0px`), the class of the part's utility
 * that writes it; nothing below it, the class that writes the initial
 * value; an inherited value, `inherit`. Null where no class gives it.
 */
function runnerUpRemoval(part: Part): RemoveScoped | null {
  const made = runnerUpKeys(part);
  if (!made) {
    return null;
  }
  let source: TuneSource;
  try {
    source = lineSource(part, made.keys);
  } catch (error) {
    if (error instanceof Refused) {
      return { removable: false, refusal: error.refusal };
    }
    throw error;
  }
  const plan = planOf(source.plan);
  const place = plan && writePlace(part.ctx, plan.file);
  if (place && place.abs === undefined) {
    return {
      removable: false,
      refusal: removeRefusal(part, place.code, place.said, ["pin"]),
    };
  }
  const check = plan
    ? stepCheck(
        { css: part.ctx.css, root: part.ctx.host.root },
        plan,
        made.step,
        part.ctx.tw
      )
    : null;
  if (!check || "code" in check) {
    return null;
  }
  return {
    removable: true,
    adds: source.preview,
    at: source.at,
    set: part.from || part.winner.value,
    note: null,
    alone: [],
    covers: source.covers,
    reach: [source.reach],
    files: source.files,
    plan: source.plan,
    step: made.step,
  };
}

/** A runner-up rule's class: the step of the scale it reads, as a change to it would write; else the class that gives it on the element for the part's sides alone (`p-2` → `px-2`), its value as it is. */
function ruleRunnerUp(
  part: Part,
  tw: Tailwind,
  root: string | null,
  value: string,
  classes: string[]
): { keys: Record<string, string>; step: string } | null {
  const { winner } = part;
  const { flow } = part.ctx.ask;
  const longhands = winner.sides.map((side) =>
    longhandOf(winner.property, side)
  );
  const served = classes.map((one) => {
    const read = servedOf(
      tw,
      one,
      { flow, longhand: longhands[0] ?? "" },
      { text: value }
    );
    return read === UNSERVED ? null : read;
  });
  // The token its value is, or the one its class serves it from (a v3 theme value is no variable).
  const token = varOf(value) ?? served.find((one) => one?.reads)?.reads ?? null;
  const step = part.steps.find((one) => one.token === token);
  if (step) {
    const keys = lineKeys({ ...part, steps: [step] }, part.band);
    return keys[step.token] ? { keys, step: step.token } : null;
  }
  for (const [index, one] of classes.entries()) {
    const read = served[index];
    const swapped =
      root && read
        ? rootSwapped(tw, one, root, { flow, longhands }, read.at)
        : null;
    const made = swapped && inStates(tw, part.setter, swapped);
    if (made) {
      const keyed = runnerUpStep(part, tw, made, value);
      return { keys: { [keyed]: made }, step: keyed };
    }
  }
  return null;
}

/** The states a class setter applies in (`aria-checked:`), which a class written on the line in its place applies in too; none for any other setter. */
const setterStates = (tw: Tailwind, setter: Setter): string =>
  setter.kind === "class" ? stateVariantsOf(tw, setter.token) : "";

/** A runner-up's class `made` in the states of the class setter it stands in for (`text-tx-2` for `aria-checked:text-tx` is `aria-checked:text-tx-2`), where it has no variants of its own. */
const inStates = (tw: Tailwind, setter: Setter, made: string): string =>
  variantsBefore(tw, made) === ""
    ? underVariants(tw, setterStates(tw, setter), made)
    : made;

/**
 * The step a keep writes the runner-up's class `made` as, named as every
 * other step is: the scale step its value is or its class reads
 * (`text-tx-2` reads `--color-tx-2`), which the host checks on the scale;
 * else its value typed by hand (a reset's `0px`).
 */
function runnerUpStep(
  part: Part,
  tw: Tailwind,
  made: string,
  value: string
): string {
  const token = varOf(value);
  const step =
    part.steps.find((one) => one.token === token) ??
    part.steps.find((one) => readsStep(tw, made, one.token));
  return step ? step.token : manualStep(value);
}

/** The runner-up's class for the part's band, by the step a keep writes it as; null where no class on the scale gives its value. */
function runnerUpKeys(
  part: Part
): { keys: Record<string, string>; step: string } | null {
  const { ctx, winner } = part;
  const runner =
    part.answer?.kind === "literal"
      ? (winner.classGone ?? winner.runnerUp)
      : winner.runnerUp;
  if (!(runner && ctx.tw)) {
    return null;
  }
  const root = utilityRoot(winner.property, winner.sides);
  const ruled =
    runner.kind === "rule"
      ? ruleRunnerUp(part, ctx.tw, root, runner.value, runner.classes ?? [])
      : null;
  if (ruled || !root) {
    return ruled;
  }
  const longhand = longhandOf(winner.property, winner.sides[0] ?? "all");
  const wanted = valueKey(
    runner.kind === "inherited" ? "inherit" : runner.value
  );
  /** Whether a class's value is the runner-up's: the same, or both zero. */
  const gives = (value: string): boolean => {
    const key = valueKey(value);
    return key === wanted || (ZERO.test(key) && ZERO.test(wanted));
  };
  for (const suffix of NAMED_SUFFIXES) {
    const initial = INITIAL_SUFFIX[winner.property] === suffix;
    const made = classOf(
      ctx.tw,
      setterStates(ctx.tw, part.setter),
      `${root}-${suffix}`
    );
    const written = writtenBy(ctx.tw, made)?.find((one) =>
      givesLonghand(one.property, longhand, ctx.ask.flow)
    );
    if (
      written &&
      (runner.kind === "default" ? initial : gives(written.value))
    ) {
      const step = runnerUpStep(
        part,
        ctx.tw,
        made,
        namedValue(winner.property, suffix)
      );
      return { keys: banded(ctx.tw, { [step]: made }, part.band), step };
    }
  }
  return null;
}

/** One part as its scopes are traced. */
interface Part {
  /** The setter answer for the link the part is set at (a class's literal, a project utility's declaration, or why none is proven); null off the class path. */
  answer: SetterAnswer | null;
  band: Band;
  /** The widths a class written for it covers ({@link TuneSource}'s `covers`); a rule it writes says its own. */
  covers: TuneCovers;
  ctx: Ctx;
  /** The class the merge at the write's place drops for the one written: it stands beside it no more. */
  dropped?: string;
  from: string;
  /** Where a slot's tag gives the class that sets it (setter/setters.ts `slotOf`): the trace as of the element's own line, whose classes the slot joins to that one. */
  line?: Ctx;
  setter: Setter;
  steps: Step[];
  /** A border's or an outline's width written on the line takes the class that draws its line beside it ({@link solidOf}), over these classes, whose line style hides it. */
  styled?: string[];
  token: string | null;
  winner: TuneWinner;
}

/** The pin a part's refusal carries. */
const pinOf = (part: Part, why: string): string =>
  words.pin(
    stampPlace(part.setter.owner.stamp, part.setter.owner.calls),
    part.winner.property,
    part.from || part.winner.value,
    "{to}",
    why
  );

/** A refusal of a part's scope, with the other scope offered where it is writable. */
const refused = (
  part: Part,
  code: string,
  said: string,
  other: TuneScope | null
): Refused =>
  new Refused(
    refusalOf(code, said, other ? [other, "pin"] : ["pin"], pinOf(part, said))
  );

/** The element's code and its tag, read at its stamp. */
function elementOf(
  ctx: Ctx,
  owner: Owner
): { code: Code; element: Node; offset: number } {
  const file = fileOf(ctx.host.root, owner.stamp.file);
  let code: Code;
  try {
    code = ctx.reader.read(file);
  } catch (error) {
    throw new Refused(
      refusalOf(
        "unreadable",
        words.unreadable(
          owner.stamp.file,
          error instanceof Error ? error.message : String(error)
        ),
        ["pin"],
        ""
      ),
      { cause: error }
    );
  }
  const offset = offsetAt(code.text, owner.stamp.line, owner.stamp.column);
  const element = elementAt(code, offset);
  if (!element) {
    throw new Refused(
      refusalOf(
        "no-element",
        words.noElement(stampPlace(owner.stamp, owner.calls)),
        ["pin"],
        ""
      )
    );
  }
  return { code, element, offset };
}

/* --- Every use -------------------------------------------------------- */

/** A pseudo-element: `::before`, or one of the four CSS 2 wrote with one colon. */
const PSEUDO_ELEMENT = String.raw`(?:::[\w-]+(?:\([^)]*\))?|:(?:before|after|first-line|first-letter))`;
/** A selector of every element: the universal selector, or a pseudo-element of every element (`*`, `*::before`, `::after`). */
const EVERY_ELEMENT = new RegExp(
  String.raw`^\s*(?:\*${PSEUDO_ELEMENT}?|${PSEUDO_ELEMENT})\s*$`,
  "u"
);
/** A selector of elements by their tag alone (`html`, `h1`, `ul > li`, `button::after`): no class, id, attribute or state. */
const BY_TAG = new RegExp(
  String.raw`^\s*(?:(?:\*|[a-z][\w-]*)${PSEUDO_ELEMENT}?(?:\s*[>+~]\s*|\s+|$))+$`,
  "iu"
);
/** A reset, normalize or preflight sheet, by its file's name (`reset.css`, `modern-normalize.css`, `preflight.css`). */
const RESET_FILE =
  /(?:^|[-_.])(?:reset|normali[sz]e|preflight|sanitize)(?:[-_.]|$)/iu;
const BASE_LAYER = /^@layer\s+base$/u;

/**
 * The page's reset: its element-level base layer, by its source. A rule
 * of a reset, normalize or preflight sheet; a rule of every element
 * (`*, ::before, ::after`); or a rule of elements by tag in Tailwind's
 * `@layer base`. A selector of pseudo-classes alone (`:root`,
 * `:focus-visible`) is the project's own rule, written like any other.
 */
const isReset = ({ conditions, file, selector }: RuleAt): boolean => {
  const parts = selector.split(",");
  return (
    RESET_FILE.test(basename(file)) ||
    parts.every((one) => EVERY_ELEMENT.test(one)) ||
    (conditions.some((one) => BASE_LAYER.test(one.trim())) &&
      parts.every((one) => BY_TAG.test(one) || EVERY_ELEMENT.test(one)))
  );
};

/** Where a rule stands, as {@link isReset} tells a reset by it: its file (the page's sheet, where no rule of the project's is found), its selector, and the group rules round it. */
interface RuleAt {
  conditions: readonly string[];
  file: string;
  selector: string;
}
const foundAt = (found: Found): RuleAt => ({
  conditions: found.conditions,
  file: found.file,
  selector: found.rule.selector,
});
const declaredAt = (
  set: Extract<TuneLink["set"], { kind: "rule" }>
): RuleAt => ({
  conditions: set.conditions,
  file: set.sheet ?? "",
  selector: set.selector,
});

/** Whether a rule the page names, found in no file of the project's, is the reset a package's sheet brings in: by what it is ({@link isReset}), or, for Tailwind v3's, which stands in no layer, by standing in the package's own. */
function isPackagesReset(
  { css, host, tw }: Ctx,
  set: Extract<TuneLink["set"], { kind: "rule" }>,
  asked: Asked
): boolean {
  if (isReset(declaredAt(set))) {
    return true;
  }
  if (!(tw && isTailwind3(host.root))) {
    return false;
  }
  const file = preflightOf(host.root);
  const text = sourceText(file);
  return declarationIn(css, file, text, text, 0, asked) !== null;
}

/** Whether a border's or an outline's line style hides its width on every side of the part: its write goes with the style that shows it. */
const lineHidden = ({ winner }: Part): boolean =>
  winner.property in SOLID_CLASSES && Boolean(winner.hidden);

/** A part as the line writes it: a width its line style hides with the style that shows it; refused where none can go with it. */
function shownPart(part: Part): Part {
  if (!lineHidden(part)) {
    return part;
  }
  const shown = hiddenPart(part);
  if (!shown) {
    throw refused(
      part,
      "no-line-style",
      words.noLineStyle(lineStyleName(part.winner.property)),
      null
    );
  }
  return shown;
}

async function everyScope(part: Part): Promise<TuneSource[]> {
  const { setter } = part;
  if (lineHidden(part)) {
    throw refused(
      part,
      "no-line-style",
      words.noLineStyle(lineStyleName(part.winner.property)),
      "line"
    );
  }
  if (setter.kind === "default") {
    throw refused(
      part,
      "no-setter",
      words.noSetter(part.winner.property),
      "line"
    );
  }
  if (setter.kind === "rule") {
    if (isReset(foundAt(setter.found))) {
      throw refused(
        part,
        "reset",
        words.reset(part.winner.property, setter.found.rule.selector),
        "line"
      );
    }
    // The same rule in several of the project's sheets (rule-search.ts): each a place he picks among.
    return [setter.found, ...(setter.also ?? [])].map((found) =>
      ruleSource(part, { ...setter, found }, "every")
    );
  }
  if (setter.kind === "inline") {
    return [inlineSource(part, setter, "every")];
  }
  return await classEvery(part, setter);
}

/** The variant a band writes a class under: its breakpoint's (`desk:`), or under the narrowest the next one's `max-`; none where the class covers every width. */
const bandVariant = (band: Band): string => {
  if (band.kind === "up") {
    return `${band.name}:`;
  }
  return band.kind === "narrow" ? `max-${band.name}:` : "";
};

/** Each step's class for a literal's class: the class itself with the step, or (it sets more sides than the part) a class for the part's sides alone. */
function hitKeys(
  part: Part,
  setter: Extract<Setter, { kind: "class" }>
): { keys: Record<string, string>; whole: boolean } {
  const { ctx, winner, steps } = part;
  const tw = ctx.tw as Tailwind;
  const covered = sidesSet(
    winner.property,
    setter.written.property,
    ctx.ask.flow
  );
  const whole =
    winner.sides.length >= covered.length || setter.link.variable !== null;
  const variants = variantsBefore(tw, setter.token);
  const presets = presetKeys(
    winner.property,
    winner.sides,
    typedAs(tw, setter, variants, whole ? ownRootOf(part, setter) : null)
  );
  if (whole) {
    const stepped = classKeys(steps, (step) =>
      stepClass(
        tw,
        setter.token,
        step.token,
        setter.written.property,
        ctx.ask.flow
      )
    );
    if (Object.keys(stepped).length > 0) {
      return { whole, keys: stepped };
    }
    if (allowsEmptyScale(winner.property, steps)) {
      return { whole, keys: presets };
    }
  }
  if (allowsEmptyScale(winner.property, steps)) {
    return { whole: false, keys: presets };
  }
  const root = utilityRoot(winner.property, winner.sides);
  return {
    whole: false,
    keys: root
      ? classKeys(steps, (step) =>
          rootClass(
            tw,
            { over: baseOfSetter(setter), root, variants },
            step.token,
            { ...winner, flow: ctx.ask.flow }
          )
        )
      : {},
  };
}

/** A way to write a literal's change: what goes where, and the band the step's own class is written under. */
interface HitForm {
  beside: Band;
  span: { end: number; start: number };
  write: string;
}

/**
 * The ways to write a literal's change, the one to prefer first: the old
 * class kept and the step's after it, for the band's widths alone (story 8:
 * from the breakpoint on screen up, or under the narrowest) or for the
 * part's sides alone; the class replaced where it is written over at every
 * width it covers. Under the narrowest band the step may also stand in the
 * old one's place, that kept from the next breakpoint up, for a Tailwind
 * that makes no class under a width; not where a merge may stand after the
 * literal (`merged`): on an element another class took the old one's place
 * on (`<Button className="px-2">`), the old one kept from a breakpoint up is
 * no longer the class it dropped, and would show there. Which of them holds
 * is asked of what each computes ({@link movedBy}).
 */
function hitForms(
  tw: Tailwind,
  hit: Hit,
  old: string,
  whole: boolean,
  band: Band,
  merged: boolean
): [HitForm, ...HitForm[]] {
  const after: HitForm = {
    beside: band,
    span: { start: hit.end, end: hit.end },
    write: " {step}",
  };
  const over = (write: string): HitForm => ({
    beside: NO_BAND,
    span: { start: hit.start, end: hit.end },
    write,
  });
  if (whole && band.kind === "none") {
    return [over("{step}")];
  }
  return whole && band.kind === "narrow" && !merged
    ? [after, over(`{step} ${underVariants(tw, `${band.name}:`, old)}`)]
    : [after];
}

/** Whether Tailwind makes a class for one of `plan`'s steps. */
const isMade = (tw: Tailwind, { keys }: TunePlan): boolean =>
  Object.values(keys).some((key) =>
    key.split(SPACES).every((one) => writtenBy(tw, one) !== null)
  );

/**
 * Whether a class write moves what its list gives at a width it isn't for,
 * at any of its steps and for a value typed by hand (widths.ts
 * `movedElsewhere`): the class of the list that has it do so. `list` is the
 * classes the write goes among.
 */
function movedBy(
  part: Part,
  plan: TunePlan,
  list: readonly string[]
): { by: string | null } | null {
  const tw = part.ctx.tw as Tailwind;
  const { covers } = part;
  if (covers.from === null && covers.to === null) {
    return null;
  }
  const gone = new Set(plan.text.split(SPACES));
  const stays = list.filter((one) => !gone.has(one) && one !== part.dropped);
  const typed = planKeyOf(plan, manualStep(sampleOf(plan.property)));
  const writes = [
    ...new Set([...Object.values(plan.keys), ...(typed ? [typed] : [])]),
  ]
    // Written again as it stands, it moves nothing, and says nothing of the others.
    .filter((key) => key !== plan.from)
    .map((key) => [
      ...stays,
      ...plan.write
        .replaceAll("{step}", key)
        .split(CLASS_BOUNDS)
        .filter(Boolean),
    ]);
  const given = givenByEach(tw, [...list, ...writes.flat()]);
  for (const after of writes) {
    const moved = movedElsewhere(given, {
      after,
      before: list,
      covers: [covers],
      flow: plan.flow,
    });
    if (moved) {
      return moved;
    }
  }
  return null;
}

/**
 * Who a literal's change moves, and the files that use it: every tag
 * reading the binding it stands in, the use site it stands at, or the
 * element's own line. `adds` whether the write puts a class of its own
 * beside the literal's under a width, which a merge it goes through keeps
 * where it drops the literal's (core `TuneReachRule`).
 */
async function hitReach(
  ctx: Ctx,
  setter: Extract<Setter, { kind: "class" }>,
  hit: Hit,
  own: boolean,
  adds: boolean
): Promise<{ files: string[]; reach: TuneReachRule }> {
  const { owner } = setter;
  const { shared } = hit;
  /** What tells the literal on an element: the class written over, and those no merge drops, which another element may lack of the rest. */
  const literal = hit.classes.filter(
    (one) => one === setter.token || hit.lasting.includes(one)
  );
  // A literal that applies under a condition (a branch, a variant, one item of a list) moves the elements of its line that carry its classes.
  const signature = hit.conditional
    ? literal.filter((one) => owner.classes.includes(one))
    : [];
  const added = {
    ...(adds
      ? {
          added: {
            always: !hit.conditional,
            beside: setter.token,
            literal: hit.classes,
          },
        }
      : {}),
    ...(hit.unpassed ? { unpassed: true } : {}),
  };
  if (shared) {
    return await sharedReach(ctx, setter, shared, signature, added);
  }
  // An element a library draws: its literal stands at its nearest project use site, where the walk started, which is its line.
  const calls = owner.stamp === ctx.ask.stamp ? ctx.ask.calls : owner.calls;
  const use = libraryPlace(ctx, owner.stamp)
    ? calls.find((one) => !libraryPlace(ctx, one))
    : undefined;
  if (use && (own || !hit.prop)) {
    const call = { file: use.file, line: use.line, column: use.column };
    return {
      reach: {
        kind: "call",
        call,
        stamp: owner.stamp,
        signature,
        literal,
        ...added,
      },
      files: [use.file],
    };
  }
  if (own || !hit.prop) {
    return {
      reach: { kind: "stamp", stamp: owner.stamp, signature, ...added },
      files: [own ? owner.stamp.file : fromRoot(ctx.host.root, hit.file)],
    };
  }
  const { prop } = hit;
  const { text } = ctx.reader.read(prop.file);
  const before = text.slice(0, prop.offset).split("\n");
  const file = fromRoot(ctx.host.root, prop.file);
  return {
    reach: {
      kind: "call",
      stamp: owner.stamp,
      call: {
        file,
        line: before.length,
        column: (before.at(-1)?.length ?? 0) + 1,
      },
      signature,
      literal,
      ...added,
    },
    files: [file],
  };
}

/** Whether a place is a library's: a package's file, or none in the project (every element the package draws stands there). */
const libraryPlace = (ctx: Ctx, stamp: TuneStamp): boolean => {
  const file = fileOf(ctx.host.root, stamp.file);
  return (
    file.includes(NODE_MODULES) ||
    fromRoot(ctx.host.root, file).startsWith("..")
  );
};

/**
 * Who a change written in a shared binding's initialiser moves: every tag
 * that reads the binding (`callersOf`: in its own file, directly or
 * through a binding made from it, and in every file that imports it),
 * each element of theirs carrying `token`. A binding read by the owner's
 * tag alone moves the owner's line, as a literal written there does: those
 * of its elements that carry `signature`, the literal's classes where it
 * applies under a condition.
 */
async function sharedReach(
  ctx: Ctx,
  { owner, token }: Extract<Setter, { kind: "class" }>,
  shared: Shared,
  signature: string[],
  added: Pick<TuneReachRule & { kind: "stamps" }, "added" | "unpassed">
): Promise<{ files: string[]; reach: TuneReachRule }> {
  const callers = await callersOf(
    ctx.host.root,
    ctx.reader,
    shared.file,
    shared.name
  );
  const own = stampKey(owner.stamp);
  const library = libraryPlace(ctx, owner.stamp);
  // The owner's own tag reads it, whether or not the file walk placed it; an element a library draws has no line of its own (a package's place is every element it draws), and its use sites are among the callers.
  const stamps =
    callers.stamps.some((one) => stampKey(one) === own) || library
      ? callers.stamps
      : [owner.stamp, ...callers.stamps];
  // One line of the project's own reads it: the elements that line draws. A library's element is drawn from its one use site, whatever else the package draws at its own file.
  if (stamps.length === 1 && !library) {
    return {
      reach: { kind: "stamp", stamp: owner.stamp, signature, ...added },
      files: [owner.stamp.file],
    };
  }
  return {
    reach: { kind: "stamps", stamps, token, signature, except: [], ...added },
    files: callers.files.includes(owner.stamp.file)
      ? callers.files
      : [owner.stamp.file, ...callers.files],
  };
}

/** A source for one literal holding the class: its plan (the class replaced, or a narrower one added beside it), its reach and its preview. */
async function hitSource(
  part: Part,
  setter: Extract<Setter, { kind: "class" }>,
  hit: Hit,
  own: boolean,
  scope: TuneScope
): Promise<TuneSource> {
  const { ctx, winner, band } = part;
  const { text } = ctx.reader.read(hit.file);
  const at = placeOf(ctx.host.root, hit.file, text, hit.start);
  const tw = ctx.tw as Tailwind;
  const old = setter.token;
  const { keys: made, whole } = hitKeys(part, setter);
  if (Object.keys(made).length === 0) {
    throw refused(part, "no-utility", noUtilityWords(part), null);
  }
  /** Whether no merge stands between the literal and an element that has it: none on this element's way, nor on another's that a binding or a use site gives it to. */
  const joined =
    own &&
    hit.shared === null &&
    part.answer?.kind === "literal" &&
    part.answer.merges === false;
  const merged = !joined;
  const planWith = ({ beside: under, span, write }: HitForm): TunePlan => ({
    flow: ctx.ask.flow,
    covers: part.covers,
    css: false,
    tailwind: twEntry(ctx),
    ...writesIn(ctx, hit.file, text),
    start: span.start,
    end: span.end,
    text: text.slice(span.start, span.end),
    anchor: {
      start: hit.literal.start,
      end: hit.literal.end,
      text: text.slice(hit.literal.start, hit.literal.end),
    },
    write,
    typed: underVariants(
      tw,
      bandVariant(under),
      typedAs(
        tw,
        setter,
        variantsBefore(tw, old),
        whole ? ownRootOf(part, setter) : null
      )
    ),
    keys: banded(tw, made, under),
    from: old,
    merges: joined ? false : null,
    mergers: mergersOf(ctx.line),
    property: winner.property,
    sides: winner.sides,
    scope,
  });
  const { beside, plan } = formHeld(
    part,
    hitForms(tw, hit, old, whole, band, merged).map((form) => ({
      beside: form.beside,
      plan: planWith(form),
    })),
    listAt(setter, hit)
  );
  const { keys } = plan;
  if (
    hit.directive &&
    Object.values(keys).some((one) => !DIRECTIVE_CLASS.test(one))
  ) {
    throw refused(part, "computed", words.computed(`class:${old}`, at), null);
  }
  const { reach, files } = await hitReach(
    ctx,
    setter,
    hit,
    own,
    // Joined on its every way to the elements it reaches, it is on none that lacks its class.
    beside.kind !== "none" && merged
  );
  const preview: TunePreviewRule = whole
    ? {
        kind: "after",
        replaces: old,
        steps: previewSteps(part, plan),
        css: {},
        band: band.kind === "none" ? null : band.covers,
        typed: typedBeside(part, plan),
      }
    : {
        kind: "utilities",
        replaces: null,
        steps: previewSteps(part, plan),
        css: previewCss(part, plan, keys),
        band: null,
        typed: typedBeside(part, plan),
      };
  const said = hit.when;
  return {
    at,
    set: old,
    reach,
    files,
    note: said.length > 0 ? said.join(", ") : null,
    covers: part.covers,
    beaten: null,
    preview,
    plan: planText(plan),
  };
}

/** The first of a change's `forms` that Tailwind makes the classes of and that leaves every width it isn't for as it was ({@link movedBy}); refused where none does. */
function formHeld(
  part: Part,
  forms: { beside: Band; plan: TunePlan }[],
  list: readonly string[]
): { beside: Band; plan: TunePlan } {
  const tw = part.ctx.tw as Tailwind;
  const made = forms.filter(({ plan }) => isMade(tw, plan));
  const [first] = forms;
  if (made.length === 0 && first?.beside.kind === "narrow") {
    const variant = bandVariant(first.beside);
    throw refused(part, "no-class", words.noWidthClass(variant), null);
  }
  const asked = (made.length > 0 ? made : forms).map((form) => ({
    form,
    moved: movedBy(part, form.plan, list),
  }));
  const held = asked.find(({ moved }) => moved === null);
  if (!held) {
    throw refused(
      part,
      "moves-widths",
      words.movesWidths(asked[0]?.moved?.by ?? null),
      null
    );
  }
  return held.form;
}

/** Each step's class under the band's variant, as the written class reads. */
const banded = (
  tw: Tailwind,
  keys: Record<string, string>,
  band: Band
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(keys).map(([token, made]) => [
      token,
      underVariants(tw, bandVariant(band), made),
    ])
  );

/**
 * A declaration of `names` under width `condition`, as a rule of its own in
 * the winner's place: beside the style rule that declares it (its selector
 * again inside the group rule), or, where the declaration stands in no
 * style rule's own block (an `@utility`'s body, a group rule nested in a
 * rule), nested in that block after it, whose selector it has already.
 * Written as the file writes its rules: its indent, its own step in, set
 * apart by a blank line where its rules are; `bang` the declaration's
 * `!important`, without which it loses to the one it stands after.
 */
function bandedRule(
  found: Found,
  condition: string,
  names: string[],
  bang: string
): { at: number; write: string } {
  const { apart, indent, inner, nests } = found;
  const declared = (at: string) =>
    names.map((one) => `${at}${one}: {step}${bang};`).join("\n");
  if (nests) {
    const here = `${indent}${inner}`;
    return {
      at: nests.at,
      write: `${nests.closed ? "" : ";"}\n\n${here}@media ${condition} {\n${declared(`${here}${inner}`)}\n${here}}`,
    };
  }
  const rule = `${indent}${inner}`;
  return {
    at: found.rule.end,
    write: `${apart ? "\n\n" : "\n"}${indent}@media ${condition} {\n${rule}${found.rule.selector} {\n${declared(`${rule}${inner}`)}\n${rule}}\n${indent}}`,
  };
}

/**
 * Where the page reads a rule setter's value from: the rule itself, under
 * the part's band; or a file the project generates from it (`built`), which
 * takes a write once its generator prints it again: the source holds its
 * one value at every width the generator prints, and a rule of its own
 * under a width it never reads.
 */
const readFrom = (
  part: Part,
  setter: RuleSetter
): { band: Band; covers: TuneCovers; rebuild: TuneRebuild | null } =>
  setter.built
    ? {
        band: NO_BAND,
        covers: NO_BAND.covers,
        rebuild: { by: setter.built.by, built: setter.built.file },
      }
    : { band: part.band, covers: part.covers, rebuild: null };

/**
 * The reach of a write in the token source a generated file copies: every
 * rule the file prints the declaration into ({@link Rebuilt}), and the
 * source's own where it is a style rule (`:root`, not `@theme`), as the page
 * has each; the page draws the step in each in place, as the generator will
 * print it.
 */
function rebuiltReach(ctx: Ctx, found: Found, rebuilt: Rebuilt): TuneReachRule {
  const entry = ctx.tw?.entry ?? null;
  const sheets = (file: string) =>
    entry && sheetOrder(entry).includes(file) ? [entry, file] : [file];
  const own = found.rule.selector.startsWith("@")
    ? []
    : [
        {
          chain: [sameSelector(found.rule.selector)],
          conditions: found.conditions.map(sameCondition),
          file: found.file,
        },
      ];
  return {
    kind: "rule",
    taken: {
      rules: [...own, ...rebuilt.copies].map(({ chain, conditions, file }) => ({
        chain,
        conditions,
        plain: true,
        sheets: sheets(file),
        within: [],
      })),
      unread: false,
      utilities: [],
    },
  };
}

/** The reach of a write in rule `found`'s body, or, where it stands in the source a generated file copies, in every copy too ({@link rebuiltReach}). */
const sourceReach = (part: Part, setter: RuleSetter): TuneReachRule =>
  setter.built
    ? rebuiltReach(part.ctx, setter.found, setter.built)
    : ruleReach(part, setter.found);

/** A rule written in a file: its declaration's value, or the part of it the sides take, replaced by the step's CSS ({@link stepCss}); under a band, a rule of its own after it. */
function ruleSource(
  part: Part,
  setter: RuleSetter,
  scope: TuneScope
): TuneSource {
  const { ctx, winner, steps } = part;
  const { found } = setter;
  const { band, covers: written, rebuild } = readFrom(part, setter);
  const at = placeOf(
    ctx.host.root,
    found.file,
    found.text,
    found.declaration.start
  );
  const important =
    found.text.slice(found.value.end).match(IMPORTANT_HEAD)?.[0] ?? "";
  const spot = valueSpot(found, winner, ctx.ask.flow, important);
  const keys: Record<string, string> = {};
  for (const step of steps) {
    keys[step.token] = stepCss(step);
  }
  /** What the write declares at the spot, each name with `value`. */
  const declared = (value: string): [string, string][] =>
    spot.names.map((name) => [name, value]);
  const stepsDeclared = Object.fromEntries(
    Object.entries(keys).map(([token, css]) => [token, declared(css)])
  );
  // A value typed at a variable is the variable's, as a step is: drawn on the sides' longhands, it would stand on the variable's holder, which doesn't show them.
  const { variable } = setter.link;
  const inside = {
    name: found.property,
    start: found.value.start,
    text: found.value.text,
  };
  if (band.kind !== "none") {
    // A rule of its own under the band, after this one: the rule as written keeps every other width.
    const condition =
      band.kind === "up" ? `(width >= ${band.px}px)` : `(width < ${band.px}px)`;
    const bang = bangOf(found, important);
    // What it covers is its condition as written; a wider class of the element's stops it only from a layer Tailwind orders under its utilities, or from a utility's own body, which its wider variants stand after; never an important one.
    const covers: TuneCovers =
      band.kind === "up"
        ? { from: band.px, to: null }
        : { from: null, to: band.px };
    const beaten =
      band.kind === "up" &&
      !bang &&
      (underUtilities(found.conditions) ||
        (found.conditions[0]?.startsWith("@utility") ?? false))
        ? widerClass(ctx, setter.owner, winner, band.px, PLAIN)
        : null;
    // A variable's declaration is the variable's under the band too.
    const { drawn, names } = variable
      ? { drawn: [variable], names: [variable] }
      : bandedNames(found.property, winner, ctx.ask.flow);
    const place = bandedRule(found, condition, names, bang);
    const plan: TunePlan = {
      flow: ctx.ask.flow,
      css: true,
      typed: "",
      tailwind: twEntry(ctx),
      ...writesIn(ctx, found.file, found.text),
      start: place.at,
      end: place.at,
      text: "",
      anchor: {
        start: found.rule.start,
        end: found.rule.end,
        text: found.text.slice(found.rule.start, found.rule.end),
      },
      write: place.write,
      keys,
      from: spot.text,
      property: winner.property,
      sides: winner.sides,
      scope,
      declared: inside,
    };
    return {
      at,
      set: found.rule.selector,
      reach: sourceReach(part, setter),
      files: [fromRoot(ctx.host.root, found.file)],
      note: null,
      sorts: sortsBody(ctx, found),
      covers,
      beaten,
      preview: {
        kind: "after",
        replaces: null,
        steps: Object.fromEntries(
          Object.keys(keys).map((token) => [
            token,
            drawn.map((one) =>
              pipelineValue(ctx, found.file, [one, keys[token] ?? ""])
            ),
          ])
        ),
        css: {},
        band: covers,
        typed: variable ? [[variable, TYPED_VALUE]] : [],
      },
      plan: planText(plan),
    };
  }
  const anchorEnd = found.value.end + important.length;
  const plan: TunePlan = {
    flow: ctx.ask.flow,
    css: true,
    typed: "",
    tailwind: twEntry(ctx),
    ...writesIn(ctx, found.file, found.text),
    ...spotWrite(found.text, found.declaration.start, spot),
    anchor: {
      start: found.declaration.start,
      end: anchorEnd,
      text: found.text.slice(found.declaration.start, anchorEnd),
    },
    keys,
    from: spot.text,
    property: winner.property,
    sides: winner.sides,
    scope,
    declared: inside,
  };
  return {
    at,
    set: found.rule.selector,
    reach: sourceReach(part, setter),
    files: [fromRoot(ctx.host.root, found.file)],
    note: null,
    rebuild,
    // A declaration beside it is one more: its value's own place declares what stood there.
    sorts: sortsBody(ctx, found, spot.kind === "beside"),
    covers: written,
    beaten: null,
    preview: {
      kind: "in-place",
      replaces: null,
      steps: Object.fromEntries(
        Object.entries(stepsDeclared).map(([token, declarations]) => [
          token,
          declarations.map((one) => pipelineValue(ctx, found.file, one)),
        ])
      ),
      css: {},
      band: null,
      typed: variable ? declared(TYPED_VALUE) : [],
    },
    plan: planText(plan),
  };
}

/** Why a tag's inline style can't be written, naming the code that builds it (`:style="{ padding }"`, `style={{ … }}`). */
function styleComputed(code: Code, element: Node, at: string): string {
  const style = attributesOf(element).find(
    (one) =>
      (one.type === "Attribute" ||
        one.type === "JSXAttribute" ||
        one.type === "StyleDirective") &&
      attributeName(one).startsWith("style")
  );
  return words.styleComputed(
    style ? textOf(code, style).replace(SPACE_RUNS, " ").slice(0, 80) : "style",
    at
  );
}

/** An inline style on the stamped tag: its value for the property replaced by the step's CSS ({@link stepCss}). */
function inlineSource(
  part: Part,
  setter: Extract<Setter, { kind: "inline" }>,
  scope: TuneScope
): TuneSource {
  const { ctx, winner, steps } = part;
  const { code, element } = elementOf(ctx, setter.owner);
  const at = placeOf(ctx.host.root, code.file, code.text, element.start);
  const [declared] = inlineGiving(
    code,
    element,
    [longhandAt(setter.link, winner)],
    ctx.ask.flow
  );
  if (!declared?.value) {
    throw refused(part, "computed", styleComputed(code, element, at), null);
  }
  const found = { property: declared.name, value: declared.value };
  const spot = valueSpot(found, winner, ctx.ask.flow, "");
  const { directive } = declared;
  const twice =
    directive && spot.kind === "beside"
      ? inlineDeclared(code, element).find(
          (one) => one.directive && spot.names.includes(one.name)
        )
      : undefined;
  if (twice) {
    throw refused(
      part,
      "shorthand-value",
      words.directiveTwice(twice.name, at),
      null
    );
  }
  const keys: Record<string, string> = {};
  for (const step of steps) {
    keys[step.token] = stepCss(step);
  }
  const plan: TunePlan = {
    flow: ctx.ask.flow,
    css: true,
    typed: "",
    tailwind: twEntry(ctx),
    ...writesIn(ctx, code.file, code.text),
    ...(spot.kind === "beside" && directive
      ? directiveBeside(code, directive, spot.names)
      : {
          ...spotWrite(code.text, found.value.start, spot),
          anchor: {
            start: found.value.start,
            end: found.value.end,
            text: code.text.slice(found.value.start, found.value.end),
          },
          declared: {
            name: found.property,
            start: found.value.start,
            text: found.value.text,
          },
        }),
    keys,
    from: spot.text,
    property: winner.property,
    sides: winner.sides,
    scope,
  };
  return {
    at,
    set: "style",
    reach: { kind: "stamp", stamp: setter.owner.stamp, signature: [] },
    files: [setter.owner.stamp.file],
    note: null,
    covers: part.covers,
    beaten: null,
    preview: {
      kind: "inline",
      replaces: null,
      steps: Object.fromEntries(
        Object.entries(keys).map(([token, css]) => [
          token,
          spot.names.map((name): [string, string] => [name, css]),
        ])
      ),
      css: {},
      band: null,
      typed: [],
    },
    plan: planText(plan),
  };
}

/** A `style:` directive of `name`, set to `value` as `like` sets its own: important where that is. */
const directiveOf = (name: string, value: string, like: Node): string =>
  `style:${name}${isImportantDirective(like) ? "|important" : ""}="${value}"`;

/** Where a plan writes sides of a shorthand's `directive` apart from it: a directive of each of `names` right after, which Svelte sets after it. */
const directiveBeside = (
  code: Code,
  directive: Node,
  names: readonly string[]
): Pick<TunePlan, "anchor" | "end" | "start" | "text" | "write"> => ({
  start: directive.end,
  end: directive.end,
  text: "",
  anchor: {
    start: directive.start,
    end: directive.end,
    text: textOf(code, directive),
  },
  write: names
    .map((name) => ` ${directiveOf(name, "{step}", directive)}`)
    .join(""),
});

const DECLARATION_IN_STYLE = /([\w-]+)\s*:\s*([^;]+)/gu;

/** A value's span in its file, and its text. */
interface Span {
  end: number;
  start: number;
  text: string;
}

/** A `style:` directive's literal value: its one text part, or a string literal in its expression tag; null for anything computed. */
function directiveValue(code: Code, attribute: Node): Span | null {
  const parts = Array.isArray(attribute.value)
    ? attribute.value.filter(
        (one): one is Node => typeof one === "object" && one !== null
      )
    : [];
  const [text] = parts;
  if (parts.length === 1 && text?.type === "Text") {
    return { start: text.start, end: text.end, text: textOf(code, text) };
  }
  const expression = attributeExpression(attribute);
  if (expression?.type === "Literal" && typeof expression.value === "string") {
    const start = expression.start + 1;
    const end = expression.end - 1;
    return { start, end, text: code.text.slice(start, end) };
  }
  return null;
}

/** A declaration of a tag's inline style: one of its `style` attribute's text (`round`, the text it stands in), or a `style:` directive, whose value is null where code computes it. */
type InlineDeclared = { important: boolean; name: string; start: number } & (
  | { directive: Node; value: Span | null }
  | { directive: null; round: { end: number; start: number }; value: Span }
);

/** Every declaration of a `style` attribute's text, in order, each from its name to its value's end. */
const styleTextDeclarations = (code: Code, attribute: Node): InlineDeclared[] =>
  (Array.isArray(attribute.value) ? (attribute.value as Node[]) : [])
    .filter((one) => one?.type === "Text")
    .flatMap((text) =>
      [...textOf(code, text).matchAll(DECLARATION_IN_STYLE)].map(
        (match): InlineDeclared => {
          const [whole, name = "", value = ""] = match;
          const start = text.start + match.index;
          const at = start + whole.indexOf(value, name.length);
          const said = value.trimEnd();
          return {
            directive: null,
            important: IMPORTANT_TAIL.test(said),
            name: propertyName(name),
            round: { start: text.start, end: text.end },
            start,
            value: { start: at, end: at + said.length, text: said },
          };
        }
      )
    );

/** Every declaration of a tag's inline style, in the order they apply: the `style` attribute's, then each `style:` directive, which wins over it. */
const inlineDeclared = (code: Code, element: Node): InlineDeclared[] => [
  ...attributesOf(element)
    .filter((one) => one.type === "Attribute" && attributeName(one) === "style")
    .flatMap((one) => styleTextDeclarations(code, one)),
  ...attributesOf(element)
    .filter((one) => one.type === "StyleDirective")
    .map((one) => ({
      directive: one,
      important: isImportantDirective(one),
      name: propertyName(attributeName(one)),
      start: one.start,
      value: directiveValue(code, one),
    })),
];

/** Of an inline style's declarations, those that give one of `longhands`, the one that wins the first of them first: the last, an important one over any other. */
function inlineGiving(
  code: Code,
  element: Node,
  longhands: readonly string[],
  flow: Flow
): InlineDeclared[] {
  const all = inlineDeclared(code, element).filter(({ name }) =>
    longhands.some((longhand) => givesLonghand(name, longhand, flow))
  );
  const first = all.filter(({ name }) =>
    givesLonghand(name, longhands[0] ?? "", flow)
  );
  const wins = first.findLast(({ important }) => important) ?? first.at(-1);
  return wins ? [wins, ...all.filter((one) => one !== wins)] : [];
}

/* --- This line -------------------------------------------------------- */

function lineScope(part: Part, every: Scoped): TuneSource[] {
  const { ctx, setter } = part;
  if (setter.link.bearer) {
    return bearerLine(part, every);
  }
  // Inherited, or a variable on an ancestor: the element's own line takes the value itself.
  const inherited = setter.owner.stamp !== ctx.ask.stamp;
  if (!inherited && setter.kind === "inline") {
    return every.writable
      ? every.sources.map((one) => asScope(one, "line"))
      : [inlineSource(part, setter, "line")];
  }
  if (!(inherited || part.line) && setter.kind === "class" && every.writable) {
    // The value set on the element's own line: the two scopes are one.
    const own = every.sources.filter(
      (one) =>
        one.reach.kind === "stamp" && one.files[0] === setter.owner.stamp.file
    );
    if (own.length > 0) {
      return own.map((one) => asScope(one, "line"));
    }
  }
  if (ctx.tw && !(setter.kind === "rule" && setter.scoped && !inherited)) {
    // A class on the line, placed by the setter core's line facts (an element a library draws, at its nearest project use site).
    return [lineSource(part, lineKeys(part, part.band))];
  }
  const owner: Owner = ownerOf(ctx, null);
  const { code, element } = elementOf(ctx, owner);
  if (setter.kind === "rule" && setter.scoped && !inherited) {
    return [styleSource(part, code, element)];
  }
  if (code.file.endsWith(".svelte")) {
    return [styleSource(part, code, element)];
  }
  throw refused(
    part,
    "style-by-agent",
    words.styleByAgent,
    every.writable ? "every" : null
  );
}

/**
 * This line where an ancestor's class sets the value for its children
 * (`space-y-4`): that ancestor's line, so the edit of its class where it
 * stands on that tag; one shared beyond it (a binding, a recipe) is the
 * agent's.
 */
function bearerLine(part: Part, every: Scoped): TuneSource[] {
  const { setter } = part;
  const own = every.writable
    ? every.sources.filter(
        (one) =>
          one.reach.kind === "stamp" &&
          stampKey(one.reach.stamp) === stampKey(setter.owner.stamp)
      )
    : [];
  if (own.length > 0) {
    return own.map((one) => asScope(one, "line"));
  }
  throw refused(
    part,
    "bearer-shared",
    words.bearerShared(
      setter.owner.name,
      stampPlace(setter.owner.stamp, setter.owner.calls)
    ),
    every.writable ? "every" : null
  );
}

/** A source of "Every use" as "This line" answers it: the same place, its plan's scope said. */
const asScope = (source: TuneSource, scope: TuneScope): TuneSource => {
  const plan = planOf(source.plan);
  return plan ? { ...source, plan: planText({ ...plan, scope }) } : source;
};

/**
 * The variable a value written on the element's own line may be given
 * through: the one the setter is of, where the declaration that reads it
 * stands on the element itself. A value the element inherits was computed
 * where that declaration stands, so the variable set on the element
 * changes nothing of it: the line takes the property itself.
 */
const lineVariable = ({ setter, winner }: Part): string | null =>
  winner.chain[0]?.holder ? null : setter.link.variable;

/** The step's class for "This line": the part's class with the step, else a class of the part's utility. */
function lineKeys(part: Part, band: Band): Record<string, string> {
  const { ctx, setter, winner, steps } = part;
  const tw = ctx.tw as Tailwind;
  const root = utilityRoot(winner.property, winner.sides);
  const variable = lineVariable(part);
  const keys = classKeys(steps, (step) => {
    if (variable) {
      // An arbitrary value's spaces are written as Tailwind reads them: underscores.
      return classOf(
        tw,
        "",
        `[${variable}:${stepCss(step).replaceAll(" ", "_")}]`
      );
    }
    if (setter.kind === "class" && !setter.link.variable) {
      const covered = sidesSet(
        winner.property,
        setter.written.property,
        ctx.ask.flow
      );
      if (covered.length <= winner.sides.length) {
        // In the states the class it takes the place of applies in (`aria-checked:`): a class of no state never beats one of a state while it holds, merged or not; the band gives its widths.
        const stepped = stepClass(
          tw,
          `${tw.system.prefix.whole}${setterStates(tw, setter)}${baseOf(setter.token).base}`,
          step.token,
          setter.written.property,
          ctx.ask.flow
        );
        if (stepped) {
          return stepped;
        }
      }
    }
    return root
      ? rootClass(
          tw,
          {
            over: baseOfSetter(setter),
            root,
            variants: setterStates(tw, setter),
          },
          step.token,
          { ...winner, flow: ctx.ask.flow }
        )
      : null;
  });
  return styledKeys(
    tw,
    part,
    banded(
      tw,
      Object.keys(keys).length === 0 && allowsEmptyScale(winner.property, steps)
        ? presetKeys(winner.property, winner.sides, lineMade(part))
        : keys,
      band
    )
  );
}

/** Each width's class with the line style it needs beside it, where the element's own style hides a width ({@link hiddenPart}). */
const styledKeys = (
  tw: Tailwind,
  part: Part,
  keys: Record<string, string>
): Record<string, string> =>
  part.styled
    ? Object.fromEntries(
        Object.entries(keys).map(([token, made]) => [
          token,
          `${made} ${solidUnder(tw, part, variantsBefore(tw, made))}`,
        ])
      )
    : keys;

/** The classes that may draw a border's and an outline's line, by their width's property: Tailwind v3 draws an outline's by `outline`. */
const SOLID_CLASSES: Partial<Record<TuneProperty, readonly string[]>> = {
  "border-width": ["border-solid"],
  "outline-width": ["outline-solid", "outline"],
};

/** The line style's name beside a width's property. */
const lineStyleName = (property: TuneProperty): string =>
  property === "outline-width" ? "outline-style" : "border-style";

/** The class that draws the line of `property`'s width and sets no width of its own; null where the project's Tailwind has none. */
const solidOf = (tw: Tailwind, property: TuneProperty): string | null =>
  SOLID_CLASSES[property]?.find((name) => {
    const written = writtenBy(tw, classOf(tw, "", name)) ?? [];
    return (
      written.some(
        (one) =>
          one.property === lineStyleName(property) &&
          one.value.trim() === "solid"
      ) && !written.some((one) => one.property === property)
    );
  }) ?? null;

/** That class under `variants`; empty where there is none. */
const solidUnder = (
  tw: Tailwind,
  { winner }: Part,
  variants: string
): string => {
  const solid = solidOf(tw, winner.property);
  return solid === null ? "" : classOf(tw, variants, solid);
};

/**
 * A border's or an outline's width on the line where the element's line
 * style hides every width. A width's class draws a line of its own, unless
 * a class of the element's takes it away (`border-none`, `outline-none`) or
 * the project's Tailwind has it set the width alone (v3's `outline-2`): then
 * the class that draws the line goes with it ({@link solidOf}), over the one
 * that hides it. Null where the change is of some sides alone (the line
 * style would draw the others' too), or Tailwind has no such class.
 */
function hiddenPart(part: Part): Part | null {
  const { ctx, setter, winner } = part;
  const { tw } = ctx;
  if (!tw) {
    return null;
  }
  const styles = (name: string, test: (value: string) => boolean) =>
    (writtenBy(tw, name) ?? []).some(
      (one) =>
        one.property === lineStyleName(winner.property) &&
        test(one.value.trim())
    );
  const over = setter.owner.classes.filter((one) =>
    styles(one, (value) => HIDES_LINE.test(value))
  );
  const sample = arbitraryClassOf(
    winner.property,
    winner.sides,
    sampleOf(winner.property)
  );
  if (
    over.length === 0 &&
    sample &&
    styles(classOf(tw, "", sample), () => true)
  ) {
    return part;
  }
  const whole = TUNE_SIDES[winner.property].length === winner.sides.length;
  return whole && solidOf(tw, winner.property) !== null
    ? { ...part, styled: over }
    : null;
}

/** Where a class goes in a class list, how it is written there (`{step}` for the class), and whether the list merges it with the setter (null: not known). */
interface Spot {
  at: number;
  merges: boolean | null;
  /** What opens round an expression the class is added after, and where. */
  opens?: { at: number; write: string };
  write: string;
}

/** A class added beside an expression read whole (`class={OPTION}`, `class={size}`): joined with the step where it is read, the expression left as it is written, for what else is written in it. Svelte joins a class array; JSX a template. */
const joinSpot = (code: Code, { end, start }: Node): Spot => {
  const [opens, write] = code.file.endsWith(".svelte")
    ? ["[", ', "{step}"]']
    : ["`${", "} {step}`"];
  return { at: end, merges: false, opens: { at: start, write: opens }, write };
};

/** Where a class goes as a recipe's own class: a `class` key on its props, which the recipe merges over its own. */
function classKeySpot(part: Part, code: Code, call: Node): Spot {
  const [first] = nodesAt(call, "arguments");
  if (!first) {
    return { at: call.end - 1, merges: true, write: '{ class: "{step}" }' };
  }
  if (first.type !== "ObjectExpression") {
    const at = placeOf(part.ctx.host.root, code.file, code.text, first.start);
    throw refused(
      part,
      "computed",
      words.computed(textOf(code, first), at),
      null
    );
  }
  const fields = propertiesOf(first);
  const own = fields.get("class") ?? fields.get("className");
  if (own) {
    return { ...expressionSpot(part, code, own, null), merges: true };
  }
  const last = nodesAt(first, "properties").at(-1);
  return last
    ? { at: last.end, merges: true, write: ', class: "{step}"' }
    : { at: first.start + 1, merges: true, write: ' class: "{step}" ' };
}

/** Where a class goes as a call's last argument (`cn(…)`): after its last argument that is no prop passed in, so a caller's own class still wins over it. */
function argumentSpot(code: Code, call: Node, merges: boolean | null): Spot {
  const props = new Set(propsOf(code).values());
  const after = nodesAt(call, "arguments")
    .filter(
      (one) => !(one.type === "Identifier" && props.has(nameOf(one) ?? ""))
    )
    .at(-1);
  if (
    (after?.type === "Literal" || after?.type === "StringLiteral") &&
    typeof after.value === "string"
  ) {
    return { at: after.end - 1, merges, write: " {step}" };
  }
  const callee = nodeAt(call, "callee") as Node;
  return after
    ? { at: after.end, merges, write: ', "{step}"' }
    : { at: callee.end + 1, merges, write: '"{step}", ' };
}

/** How the walk found a call takes one more class, as the setter core's line facts say. */
type CallFacts = Extract<
  LineFacts["attribute"],
  { kind: "expression" }
>["call"];

/** Where a class goes in a class expression; `call` what the setter core knows of it when it is the tag's own call. */
function expressionSpot(
  part: Part,
  code: Code,
  expression: Node,
  call: CallFacts
): Spot {
  const { type } = expression;
  if (
    type === "Literal" ||
    type === "StringLiteral" ||
    type === "TemplateLiteral"
  ) {
    return { at: expression.end - 1, merges: false, write: " {step}" };
  }
  if (type === "CallExpression") {
    if (call?.takes === "class-key") {
      return classKeySpot(part, code, expression);
    }
    if (call?.takes === "argument" || call === null) {
      return argumentSpot(code, expression, call?.merges ?? null);
    }
  }
  if (type === "ArrayExpression") {
    const last = nodesAt(expression, "elements").at(-1);
    return last
      ? { at: last.end, merges: false, write: ', "{step}"' }
      : { at: expression.start + 1, merges: false, write: '"{step}"' };
  }
  if (
    type === "Identifier" ||
    type === "MemberExpression" ||
    type === "ConditionalExpression"
  ) {
    return joinSpot(code, expression);
  }
  const at = placeOf(
    part.ctx.host.root,
    code.file,
    code.text,
    expression.start
  );
  throw refused(
    part,
    "computed",
    words.computed(textOf(code, expression), at),
    null
  );
}

/** The expression a class attribute holds: a Svelte attribute's one expression tag, a JSX attribute's container; null for text. */
const attributeExpression = (attribute: Node): Node | null => {
  const value = attribute.value as unknown;
  const one = (
    Array.isArray(value) && value.length === 1 ? value[0] : value
  ) as Node | null;
  return one?.type === "ExpressionTag" || one?.type === "JSXExpressionContainer"
    ? nodeAt(one, "expression")
    : null;
};

/** Where a class goes in a tag's class attribute named `key`: a new attribute where it has none, inside its text, or in its expression, by what the walk knows of the call it is among `calls`. */
function attributeSpot(
  part: Part,
  code: Code,
  tag: Node,
  key: string,
  calls: readonly NonNullable<CallFacts>[]
): Spot {
  const named = attributesOf(tag).filter(
    (one) =>
      (one.type === "Attribute" || one.type === "JSXAttribute") &&
      attributeName(one) === key
  );
  const joined = attributesOf(tag).filter((one) => one.mergesInto === key);
  // Where the framework joins every class attribute (Vue, Astro), the class goes into the one written as text, or a new one: never into an expression a template quotes.
  const attribute =
    joined.length > 0
      ? joined.find(
          (one) => attributeExpression(one) === null && one.value !== true
        )
      : // Of a JSX tag's own written twice, the last is the prop.
        named.at(-1);
  if (!attribute) {
    return {
      at: tag.start + 1 + tagNameOf(tag).length,
      merges: false,
      write: ` ${key}="{step}"`,
    };
  }
  const expression = attributeExpression(attribute);
  if (expression) {
    const call = calls.find((one) => one.at === expression.start) ?? null;
    return expressionSpot(part, code, expression, call);
  }
  const { value } = attribute;
  if (Array.isArray(value)) {
    const last = value.at(-1) as Node | undefined;
    return {
      at: last ? last.end : attribute.end - 1,
      merges: false,
      write: " {step}",
    };
  }
  const node = value as Node | null;
  return {
    at: node && node.end > node.start ? node.end - 1 : attribute.end - 1,
    merges: false,
    write: " {step}",
  };
}

/** Whether a class added on the line merges with the one that sets the value: as the setter core says of that one's literal (`said`), `unsaid` where it is none's; never with one a slot gives, which it joins to what the line does ({@link Part.line}). */
function lineMerged<T extends boolean | "later" | null>(
  { answer, line }: Part,
  said: (merges: LineMerges) => T | undefined,
  unsaid: T
): T | false {
  if (line) {
    return false;
  }
  return answer?.kind === "literal"
    ? (said(answer.lineMerges) ?? unsaid)
    : unsaid;
}

/** Where This line adds a class (plan 3.5): at the innermost use site whose `class` prop the element's class reads, else on the tag's own class attribute or its own merging or recipe call. */
function lineSpot(
  part: Part,
  line: LineFacts
): {
  /** The classes the attribute it goes in writes there now. */
  classes: string[];
  code: Code;
  /** `later` where the setter stands after it in what merges both. */
  merges: boolean | "later" | null;
  /** Whether the tag is the element's own, rather than a use site's. */
  own: boolean;
  /** Whether what the class goes in through merges it with the element's others, whatever sets the part's value; null where the walk can't tell. */
  passes: boolean | "later" | null;
  /** The use site's prop it goes in; null on the tag the walk started at. */
  prop: string | null;
  spot: Spot;
  tag: Node;
} {
  const { ctx, answer } = part;
  const [use] = line.props;
  const [stray] = line.strays;
  if (stray && !use) {
    throw refused(
      part,
      "class-strays",
      words.classStrays(stray.component, ctx.ask.tag, stray.lands === "no"),
      "every"
    );
  }
  const replaced = use ? use.replaced : line.replaced;
  if (replaced) {
    const at = `${fromRoot(ctx.host.root, use ? use.file : line.file)}:${replaced.line}`;
    throw refused(part, "replaced", words.replaced(replaced.text, at), "every");
  }
  if (use) {
    const code = ctx.reader.read(use.file);
    const tag = elementAtOffset(code, use.tag);
    if (!tag) {
      throw refused(
        part,
        "no-call-site",
        words.noCallSite(ctx.ask.tag),
        "every"
      );
    }
    const merges = lineMerged(part, ({ props }) => props[0], null);
    return {
      classes: use.classes,
      code,
      prop: use.key,
      tag,
      spot: attributeSpot(part, code, tag, use.key, use.calls),
      merges,
      own: false,
      passes: part.line ? null : merges,
    };
  }
  const code = ctx.reader.read(line.file);
  const tag = elementAtOffset(code, line.tag.start);
  if (!tag) {
    throw refused(
      part,
      "no-element",
      words.noElement(stampPlace(ctx.ask.stamp, ctx.ask.calls)),
      "every"
    );
  }
  const call =
    line.attribute.kind === "expression" ? line.attribute.call : null;
  const spot = attributeSpot(part, code, tag, line.key, call ? [call] : []);
  // A merge knows Tailwind's own classes: whether it drops one of the project's utilities for another class isn't known.
  const known = answer?.kind === "utility" ? null : spot.merges;
  return {
    classes: line.classes,
    code,
    prop: null,
    tag,
    spot,
    merges:
      spot.merges === false
        ? false
        : lineMerged(part, ({ call: at }) => at, known),
    own: line.own,
    passes: spot.merges,
  };
}

/**
 * A class the element carries that the text of its line's class doesn't
 * give, so a script put it there; undefined for none. One a template fills
 * in (`class="{{ tone }} rounded"`) is the line's too: the server writes
 * what stands beside it as it stands.
 */
function codedClass({ ctx }: Part, line: LineFacts): string | undefined {
  const code = ctx.reader.read(line.file);
  const tag = elementAtOffset(code, line.tag.start);
  const attribute = tag
    ? attributesOf(tag).find(
        (one) => one.type === "Attribute" && attributeName(one) === line.key
      )
    : undefined;
  const value = Array.isArray(attribute?.value)
    ? (attribute.value as Node[])
    : [];
  if (value.some((one) => one.type !== "Text")) {
    return undefined;
  }
  const written = new Set(
    value.flatMap((one) => textOf(code, one).split(SPACES))
  );
  return ctx.ask.classes.find((one) => !written.has(one));
}

/**
 * Refuses a class added on the element's line where code, not the line,
 * gives the element its classes, so it may set them again over what the
 * line says (a script that sets `className`, an action that adds one):
 * - a line the browser parses as written (an HTML file, a server's
 *   template) whose class doesn't give a class the element carries
 *   ({@link codedClass});
 * - the class that sets the value, which the setter core read the line's
 *   class whole for and found in no literal of it.
 */
function lineHolds(part: Part): void {
  const { answer, setter, ctx } = part;
  const at = stampPlace(ctx.ask.stamp, ctx.ask.calls);
  const { line } = ctx;
  if (line && HTML_FILE.test(line.file)) {
    const coded = codedClass(part, line);
    if (coded !== undefined) {
      throw refused(
        part,
        "classed-by-code",
        words.classedByCode(coded, at),
        "every"
      );
    }
  }
  if (
    setter.owner.stamp === ctx.ask.stamp &&
    setter.kind === "class" &&
    answer?.kind === "not-proven" &&
    answer.reason === "none"
  ) {
    throw refused(
      part,
      "classed-by-code",
      words.classedByCode(setter.token, at),
      "every"
    );
  }
}

/** The setter's class where the merge a line's class goes through drops it (`isAlone`), so what is written stands alone; none where the list keeps it. */
const droppedBy = (part: Part, isAlone: boolean): Pick<Part, "dropped"> =>
  isAlone && part.setter.kind === "class" ? { dropped: part.setter.token } : {};

/**
 * Refuses a class added on the line where the walk stopped on its way to the
 * element: what it gives there is the walk's to tell, so This line says what
 * Every use says. For a value whose class the walk looked for, that is
 * wherever it stopped; for any other, a function that puts the element's
 * classes together and whose merging isn't in its code, which each class
 * added passes through too.
 */
function linePasses(part: Part, line: LineFacts): void {
  const { answer, ctx } = part;
  if (answer?.kind === "not-proven" && answer.opens.length > 0) {
    throw notProven(part);
  }
  const [merger] = answer?.kind === "literal" && !part.line ? [] : line.mergers;
  if (merger) {
    const { root } = ctx.host;
    throw new Refused({
      code: "open",
      words: stoppedAt(root, merger),
      offers: ["pin"],
      pin: "",
      candidates: openCandidates(root, line.mergers),
    });
  }
}

/** A class added on the element's own line (plan 3.5), its steps `keys`: placed by the setter core's line facts, proven to win over the setter where the list joins rather than merges. */
function lineSource(part: Part, keys: Record<string, string>): TuneSource {
  lineHolds(part);
  const { ctx, winner } = part;
  const tw = ctx.tw as Tailwind;
  const { line } = ctx;
  if (!line) {
    throw refused(
      part,
      "no-element",
      words.noElement(stampPlace(ctx.ask.stamp, ctx.ask.calls)),
      "every"
    );
  }
  if (Object.keys(keys).length === 0) {
    throw refused(part, "no-utility", noUtilityWords(part), "every");
  }
  const { classes, code, merges, own, passes, prop, spot, tag } = lineSpot(
    part,
    line
  );
  if (passes === null) {
    linePasses(part, line);
  }
  const anchor = startTagOf(code, tag);
  const { setter } = part;
  const [added = ""] = (Object.values(keys)[0] ?? "").split(SPACES);
  if (
    merges === "later" &&
    setter.kind === "class" &&
    droppedFor(line.merges, tw, added, new Set([setter.token]))
  ) {
    throw refused(part, "kept-over", words.keptOver(setter.token), "every");
  }
  const { opens } = spot;
  const plan: TunePlan = {
    flow: ctx.ask.flow,
    ...(opens
      ? {
          also: [
            { start: opens.at, end: opens.at, text: "", write: opens.write },
          ],
        }
      : {}),
    covers: part.covers,
    css: false,
    typed: lineTyped(part),
    tailwind: twEntry(ctx),
    ...writesIn(ctx, code.file, code.text),
    start: spot.at,
    end: spot.at,
    text: "",
    anchor: { ...anchor, text: code.text.slice(anchor.start, anchor.end) },
    write: spot.write,
    keys,
    from: part.from || winner.value,
    merges: merges === "later" ? null : merges,
    mergers: mergersOf(line),
    property: winner.property,
    sides: winner.sides,
    scope: "line",
    ...(prop === null ? {} : { prop }),
  };
  // The class that sets it now stands beside the new one where the list joins them, or where its merger keeps both (a breakpoint's beside a plain one, a size it takes for a colour): the new one must be written later by Tailwind's order, at every step and for a value typed by hand.
  const isAlone =
    merges === true &&
    (setter.kind !== "class" ||
      Object.values(keys).every((key) =>
        droppedFor(line.merges, tw, setter.token, new Set(key.split(SPACES)))
      ));
  const stays = isAlone ? null : losesTo(tw, part, plan, Object.values(keys));
  if (stays) {
    throw refused(part, "joined", words.joined(stays), "every");
  }
  const written: Part = { ...part, ...droppedBy(part, isAlone) };
  formHeld(written, [{ beside: part.band, plan }], ctx.ask.classes);
  const file = fromRoot(ctx.host.root, code.file);
  return {
    at: placeOf(ctx.host.root, code.file, code.text, tag.start),
    set: "",
    reach: own
      ? { kind: "stamp", stamp: ctx.ask.stamp, signature: [] }
      : {
          kind: "call",
          call: {
            file,
            line: lineAt(code.text, tag.start),
            column: columnAt(code.text, tag.start),
          },
          stamp: ctx.ask.stamp,
          signature: [],
          literal: classes,
          adds: true,
        },
    files: [file],
    note: null,
    covers: part.covers,
    beaten: null,
    preview: {
      kind: "utilities",
      replaces: null,
      steps: previewSteps(written, plan),
      css: previewCss(written, plan, keys),
      band: null,
      typed: typedBeside(written, plan),
    },
    plan: planText(plan),
  };
}

/** The class a value typed by hand is written as on the line ({@link typedAs}): in the states of the class it takes the place of, under the band, with the line style its width needs. */
function lineTyped(part: Part): string {
  const tw = part.ctx.tw as Tailwind;
  const { band, setter, styled } = part;
  const made = underVariants(tw, bandVariant(band), lineMade(part));
  return styled
    ? `${made} ${solidUnder(tw, part, `${bandVariant(band)}${setterStates(tw, setter)}`)}`
    : made;
}

/** The class a typed value is written as on the line, under no band and with no line style beside it. */
function lineMade(part: Part): string {
  const { setter } = part;
  const tw = part.ctx.tw as Tailwind;
  const variable = lineVariable(part);
  return classOf(
    tw,
    setterStates(tw, setter),
    variable && setter.link.set.kind === "rule"
      ? `[${variable}:{value}]`
      : asImportant(baseOfSetter(setter), "{class}")
  );
}

/** The class standing on the element that one of a line's classes is written before, so it loses to it: the setter's own, where it stands there (one on an ancestor only hands its value down), or the one whose line style hides a width; null where every one is written after. */
function losesTo(
  tw: Tailwind,
  part: Part,
  plan: TunePlan,
  keys: string[]
): string | null {
  const { setter, styled, winner } = part;
  const typed = planKeyOf(plan, manualStep(sampleOf(winner.property)));
  for (const key of typed ? [...keys, typed] : keys) {
    const [own, style] = key.split(SPACES);
    if (
      own &&
      setter.kind === "class" &&
      setter.owner.stamp === part.ctx.ask.stamp &&
      !writtenAfter(tw, own, setter.token)
    ) {
      return setter.token;
    }
    const over = styled?.find((one) => style && !writtenAfter(tw, style, one));
    if (over) {
      return over;
    }
  }
  return null;
}

/** A 1-based column of `offset` in `text`. */
const columnAt = (text: string, offset: number): number =>
  offset - text.lastIndexOf("\n", offset - 1);

/** A style directive on the element (Svelte), reading the step's variable: where a scoped rule wins and the value holds at every width. */
function styleSource(part: Part, code: Code, element: Node): TuneSource {
  const { ctx, winner, steps } = part;
  const at = placeOf(ctx.host.root, code.file, code.text, element.start);
  if (!code.file.endsWith(".svelte")) {
    throw refused(part, "style-by-agent", words.styleByAgent, "every");
  }
  if (winner.widths) {
    throw refused(part, "widths", words.widths, "every");
  }
  if (part.styled) {
    throw refused(
      part,
      "no-line-style",
      words.noLineStyle(lineStyleName(winner.property)),
      null
    );
  }
  const variable = lineVariable(part);
  const properties = variable
    ? [variable]
    : declaredNames(winner.property, winner.sides, ctx.ask.flow);
  const keys: Record<string, string> = {};
  for (const step of steps) {
    keys[step.token] = stepCss(step);
  }
  const name = tagNameOf(element);
  const anchor = startTagOf(code, element);
  const write = properties.map((one) => ` style:${one}="{step}"`).join("");
  const plan: TunePlan = {
    flow: ctx.ask.flow,
    css: true,
    typed: "",
    tailwind: twEntry(ctx),
    ...writesIn(ctx, code.file, code.text),
    start: element.start + 1 + name.length,
    end: element.start + 1 + name.length,
    text: "",
    anchor: { ...anchor, text: code.text.slice(anchor.start, anchor.end) },
    write,
    keys,
    from: part.from || winner.value,
    property: winner.property,
    sides: winner.sides,
    scope: "line",
  };
  return {
    at,
    set: "style",
    reach: { kind: "stamp", stamp: ctx.ask.stamp, signature: [] },
    files: [ctx.ask.stamp.file],
    note: null,
    covers: part.covers,
    beaten: null,
    preview: {
      kind: "inline",
      replaces: null,
      steps: Object.fromEntries(
        Object.keys(keys).map((token) => [
          token,
          properties.map((one): [string, string] => [one, keys[token] ?? ""]),
        ])
      ),
      css: {},
      band: null,
      typed: [],
    },
    plan: planText(plan),
  };
}

/** What a rule of its own under a band declares for a part's sides, and what the page draws of it: one shorthand where the change holds every side, as a rule is written, or the sides it changes, named as declaration `name` names its own. */
function bandedNames(
  name: string,
  { property, sides }: TuneWinner,
  flow: Flow
): { drawn: string[]; names: string[] } {
  const longhands = sides.map((side) => longhandOf(property, side));
  if (isLogicalName(name)) {
    const names = declarationsAs(name, longhands, flow);
    return { drawn: names, names };
  }
  return { drawn: longhands, names: declaredNames(property, sides, flow) };
}

/** The properties a written declaration sets a part's sides by (a style directive, a rule of its own under a band): the shorthand where it holds every side, the logical one where it holds just those on an element of `flow`, else each longhand. */
function declaredNames(
  property: TuneProperty,
  sides: TuneSide[],
  flow: Flow
): string[] {
  const longhands = sides.map((side) => longhandOf(property, side));
  const pair =
    property === "padding" || property === "margin"
      ? [`${property}-inline`, `${property}-block`].find((name) => {
          const both = longhandsOf(name, flow);
          return (
            both.length === longhands.length &&
            both.every((one) => longhands.includes(one))
          );
        })
      : undefined;
  return pair ? [pair] : declarationsFor(longhands);
}

/* --- Remove ----------------------------------------------------------- */

/** Remove at each scope. */
interface Removals {
  every: RemoveScoped;
  line: RemoveScoped;
}

/** One place a removal deletes, and who deleting it moves. */
interface RemovePlace {
  at: string;
  files: string[];
  reach: TuneReachRule;
  /** It stands in an `@utility`'s body (core `TuneRemoval.sorts`). */
  sorts?: boolean;
  span: TuneRemoveSpan;
}

/** A line style that draws no line. */
const HIDES_LINE = /^(?:none|hidden)$/u;
const WHITESPACE = /\s/u;
const SPACE_OR_TAB = /[ \t]/u;
const BLANK_REST = /^[ \t]*(?:\r?\n|$)/u;
const ROW_SPACE = /^[ \t]*/u;

/** The same refusal at both scopes. */
const refusedBoth = (refusal: TuneRefusal): Removals => ({
  line: { removable: false, refusal },
  every: { removable: false, refusal },
});

/** The pin a removal's refusal carries: what to take away, where, and why Tune couldn't. */
const removePin = (part: Part, said: string): string =>
  words.removePin(
    stampPlace(part.setter.owner.stamp, part.setter.owner.calls),
    part.winner.property,
    part.from || part.winner.value,
    said
  );

/** A refusal of a removal, with what the person can do instead. */
const removeRefusal = (
  part: Part,
  code: string,
  said: string,
  offers: TuneRefusal["offers"]
): TuneRefusal => refusalOf(code, said, offers, removePin(part, said));

/** `start`..`end` with the whitespace that parts it from its neighbours inside `bounds`: the run before it, else the run after it. */
function wipeOf(
  text: string,
  start: number,
  end: number,
  bounds: { end: number; start: number }
): TuneRemoveSpan["wipe"] {
  let from = start;
  while (from > bounds.start && WHITESPACE.test(text[from - 1] ?? "")) {
    from -= 1;
  }
  let to = end;
  if (from === start) {
    while (to < bounds.end && WHITESPACE.test(text[to] ?? "")) {
      to += 1;
    }
  }
  return { start: from, end: to, text: text.slice(from, to) };
}

/** Every set of `sides` that can go apart from the rest: each but none and all. */
function partialSets(sides: TuneSide[]): TuneSide[][] {
  const out: TuneSide[][] = [];
  for (let mask = 1; mask < 2 ** sides.length - 1; mask += 1) {
    out.push(sides.filter((_, at) => Math.floor(mask / 2 ** at) % 2 === 1));
  }
  return out;
}

/** The utility roots that write `sides` of `property` together, fewest classes: each the widest group of the sides still left (`px` before `pl`, `pr`). */
function rootsFor(
  property: TuneProperty,
  sides: TuneSide[]
): { root: string; sides: TuneSide[] }[] | null {
  const roots = TUNE_ROOTS[property];
  if (!roots) {
    return null;
  }
  const groups = Object.entries(roots)
    .map(([key, root]) => ({ root, sides: key.split(",") as TuneSide[] }))
    .sort((a, b) => b.sides.length - a.sides.length);
  let left = [...sides];
  const out: { root: string; sides: TuneSide[] }[] = [];
  while (left.length > 0) {
    const group = groups.find((one) =>
      one.sides.every((side) => left.includes(side))
    );
    if (!group) {
      return null;
    }
    out.push(group);
    left = left.filter((side) => !group.sides.includes(side));
  }
  return out;
}

/** The classes that keep `sides` of `property` as class `token` writes them (`px-space-2 pt-space-2` of `p-space-2`); null where Tailwind makes none. */
function keptClasses(
  tw: Tailwind,
  setter: ClassSetter,
  {
    flow,
    property,
    sides,
  }: { flow: Flow } & Pick<TuneWinner, "property" | "sides">
): string[] | null {
  const groups = rootsFor(property, sides);
  if (!groups) {
    return null;
  }
  const made = groups.map((group) =>
    rootSwapped(
      tw,
      setter.token,
      group.root,
      {
        flow,
        longhands: group.sides.map((side) => longhandOf(property, side)),
      },
      setter.at
    )
  );
  return made.every((one): one is string => one !== null) ? made : null;
}

/** The classes a write at `hit` goes among: the element's own where they hold the class it is of, else its literal's (an `@apply`'s). */
const listAt = (
  { owner, token }: Extract<Setter, { kind: "class" }>,
  { classes }: Hit
): readonly string[] =>
  owner.classes.includes(token) ? owner.classes : classes;

/**
 * What a removal leaves in the place of the class it deletes, so the sides
 * it keeps show what they do now at every width: their classes (`stay`), or
 * nothing, where the element's others give them already. Null where neither
 * does: `p-4 py-2` with its `p-4` written `py-4` shows 4 down, since
 * Tailwind prints that after `py-2`; without it, 2, as it did.
 */
function sidesLeft(
  ctx: Ctx,
  { token }: Extract<Setter, { kind: "class" }>,
  list: readonly string[],
  stay: string[]
): string[] | null {
  const given = givenByEach(ctx.tw as Tailwind, [...list, ...stay]);
  const others = list.filter((one) => one !== token);
  return (
    [stay, []].find(
      (left) =>
        movedElsewhere(given, {
          after: [...others, ...left],
          before: list,
          covers: [EVERY_WIDTH],
          flow: ctx.ask.flow,
          keeps: stay,
        }) === null
    ) ?? null
  );
}

/** A class a removal deletes where a literal writes it: the class, or a `class:` directive whole; split into the classes of the sides that stay. */
function classSpan(
  ctx: Ctx,
  setter: Extract<Setter, { kind: "class" }>,
  hit: Hit,
  property: TuneProperty
): TuneRemoveSpan {
  const { text } = ctx.reader.read(hit.file);
  const covered = sidesInOrder(
    property,
    sidesSet(property, setter.written.property, ctx.ask.flow)
  );
  const keeps: Record<string, string> = {};
  const literal = text.slice(hit.literal.start, hit.literal.end);
  const start = hit.directive ? hit.literal.start : hit.start;
  const end = hit.directive ? hit.literal.end : hit.end;
  // An `@apply`'s whole block, as a declaration's: whether what goes leaves an `@utility` empty is read from it (core `emptiedUtility`).
  const anchor = hit.applied ?? hit.literal;
  for (const goes of ctx.tw ? partialSets(covered) : []) {
    const stay = keptClasses(ctx.tw as Tailwind, setter, {
      flow: ctx.ask.flow,
      property,
      sides: covered.filter((side) => !goes.includes(side)),
    });
    const left = stay && sidesLeft(ctx, setter, listAt(setter, hit), stay);
    if (!left) {
      continue;
    }
    if (!hit.directive) {
      keeps[sidesKey(property, goes)] = left.join(" ");
    } else if (left.every((one) => DIRECTIVE_CLASS.test(one))) {
      keeps[sidesKey(property, goes)] = left
        .map((one) => literal.replace(`class:${setter.token}`, `class:${one}`))
        .join(" ");
    }
  }
  return {
    ...writesIn(ctx, hit.file, text),
    start,
    end,
    text: text.slice(start, end),
    anchor: { ...anchor, text: text.slice(anchor.start, anchor.end) },
    sides: covered,
    keeps,
    ...(hit.directive
      ? { wipe: wipeOf(text, start, end, { start: 0, end: text.length }) }
      : {
          list: {
            ...listOf(text, hit),
            wipe: wipeOfList(text, hit, ctx.reader.read(hit.file)),
          },
          wipe: { start, end, text: text.slice(start, end) },
        }),
  };
}

const QUOTED = /^(["'`])[\s\S]*\1$/u;

/** Where the classes of a literal stand: what an `@apply` lists, a string inside its quotes, a template's or an attribute's text whole. */
function listOf(text: string, hit: Hit): { end: number; start: number } {
  const { end, start } = hit.literal;
  if (hit.applied) {
    return { start: start + APPLY.length, end };
  }
  return QUOTED.test(text.slice(start, end))
    ? { start: start + 1, end: end - 1 }
    : { start, end };
}

/**
 * What goes with a literal's last class: an `@apply` whole; a class
 * object's property whole (`{ "p-4": on }` left as `{ "": on }` is a key
 * Solid 1's `classList` throws on, and an identifier key left empty no
 * parser reads); a class attribute whole, where the literal is all it
 * holds. Null where the literal stands empty: also where the tag writes the
 * attribute again, which counts for nothing while this one stands and gives
 * the element its classes once it goes, and where the component gives
 * classes of its own to a use that passes none (`class=""` keeps them off).
 */
function wipeOfList(
  text: string,
  hit: Hit,
  code: Code
): TuneRemoveSpan["wipe"] | null {
  if (hit.applied) {
    // An `@apply` of nothing stops the stylesheet's build, so it goes whole, with its line.
    const lineStart = text.lastIndexOf("\n", hit.literal.start - 1) + 1;
    return declarationWipe(
      text,
      hit.literal.start,
      hit.literal.end,
      text.slice(lineStart, hit.literal.start).trim() === "" ? lineStart : null
    );
  }
  if (hit.entry) {
    return entryWipe(text, hit.entry);
  }
  // A class attribute written as classes alone (`class="px-4 py-2"`): the attribute goes, with the space that parts it from the tag's others.
  const attribute = attributeAt(code, hit.literal);
  return attribute && !hit.spares && !isWrittenAgain(code, attribute)
    ? attributeWipe(text, attribute)
    : null;
}

/** Whether the tag that writes `attribute` writes one of its name again: a browser reads an HTML tag's first and names no other, so that one is looked for in what the tag's text holds besides. */
function isWrittenAgain(code: Code, attribute: Node): boolean {
  const roots = code.fragment ? [code.fragment] : code.programs;
  const tag = roots
    .map((root) =>
      findNode(root, (node) => attributesOf(node).includes(attribute))
    )
    .find((node) => node !== null);
  if (!tag) {
    return false;
  }
  const name = attributeName(attribute);
  const attributes = attributesOf(tag);
  if (!HTML_FILE.test(code.file)) {
    return attributes.some(
      (one) =>
        one !== attribute && !one.mergesInto && attributeName(one) === name
    );
  }
  const { end } = startTagOf(code, tag);
  const besides = attributes.reduceRight(
    (rest, one) =>
      rest.slice(0, one.start - tag.start) + rest.slice(one.end - tag.start),
    code.text.slice(tag.start, end)
  );
  return new RegExp(`\\s${RegExp.escape(name)}(?=[\\s=/>])`, "iu").test(
    besides
  );
}

/** The attribute whose whole value is the literal at `literal`: a template's text (`class="…"` in Svelte and Vue), a JSX or Astro string; null where it is none. */
function attributeAt(
  code: Code,
  literal: { end: number; start: number }
): Node | null {
  const holds = (node: Node | null | undefined) =>
    node?.start === literal.start && node.end === literal.end;
  const visit = (node: Node): Node | null => {
    if (node.type === "Attribute" || node.type === "JSXAttribute") {
      const { value } = node;
      const [only, more] = Array.isArray(value) ? value : [value];
      return holds(only as Node | null) && more === undefined ? node : null;
    }
    for (const child of childrenOf(node)) {
      if (child.start <= literal.start && literal.end <= child.end) {
        const hit = visit(child);
        if (hit) {
          return hit;
        }
      }
    }
    return null;
  };
  for (const root of [code.fragment, ...code.programs]) {
    const hit = root ? visit(root) : null;
    if (hit) {
      return hit;
    }
  }
  return null;
}

/** An attribute with the space before it: on a line of its own, the line break and indent before it, so the tag's other lines stand as they were. */
function attributeWipe(text: string, attribute: Node): TuneRemoveSpan["wipe"] {
  let { start } = attribute;
  while (start > 0 && SPACE_OR_TAB.test(text[start - 1] ?? "")) {
    start -= 1;
  }
  if (text[start - 1] === "\n") {
    start -= text[start - 2] === "\r" ? 2 : 1;
  }
  return {
    start,
    end: attribute.end,
    text: text.slice(start, attribute.end),
  };
}

/** An object's property `entry` with the comma that parts it from the next property, else from the one before. */
function entryWipe(
  text: string,
  entry: { end: number; start: number }
): TuneRemoveSpan["wipe"] {
  let to = entry.end;
  while (WHITESPACE.test(text[to] ?? "")) {
    to += 1;
  }
  if (text[to] === ",") {
    to += 1;
    while (WHITESPACE.test(text[to] ?? "")) {
      to += 1;
    }
    return { start: entry.start, end: to, text: text.slice(entry.start, to) };
  }
  let from = entry.start;
  while (WHITESPACE.test(text[from - 1] ?? "")) {
    from -= 1;
  }
  const at = text[from - 1] === "," ? from - 1 : entry.start;
  return { start: at, end: entry.end, text: text.slice(at, entry.end) };
}

/** Whether a declaration's name sets only `property` (`padding-block` padding's, `font` more than a size): what a removal may delete whole. */
const pureName = (property: TuneProperty, name: string): boolean => {
  if (property === "padding" || property === "margin") {
    return name.startsWith(property);
  }
  if (property === "gap") {
    return name === "gap" || name.endsWith("-gap");
  }
  if (property === "radius") {
    return name.endsWith("radius");
  }
  if (property === "border-width" || property === "border-color") {
    return (
      name.startsWith("border") &&
      name.endsWith(property === "border-width" ? "-width" : "-color")
    );
  }
  return name === property;
};

/** Each of `sides`' value in the value of a declaration of a box named `name` on an element of `flow`; null where a value's sides can't be told apart. */
function sideValues(
  name: string,
  value: string,
  {
    flow,
    property,
    sides,
  }: { flow: Flow } & Pick<TuneWinner, "property" | "sides">
): Partial<Record<TuneSide, string>> | null {
  if (value.includes("/")) {
    return null;
  }
  const parts = valueParts(value);
  const out: Partial<Record<TuneSide, string>> = {};
  for (const side of sides) {
    const place = placeInBox(
      name,
      longhandOf(property, side),
      parts.length,
      flow
    );
    const part = place === null ? undefined : parts[place];
    if (!part) {
      return null;
    }
    out[side] = part.text;
  }
  return out;
}

/** Longhand `longhand` as a declaration named `name` says it (`padding-inline-start` of a `padding-inline`), so one split keeps every element it reaches as it was, whichever way its text runs. */
const sideNamed = (name: string, longhand: string, flow: Flow): string =>
  declaredIn(name, [longhand], flow)[0] ?? longhand;

/** What closes a run of declarations: an attribute's quote, a rule's brace. */
const CLOSES = /["'}]/u;

/** What goes with a declaration from `start` to `end`: its `;`, and its whole line where it stands alone on one (`lineStart`); the last one, with the space before it, or (no `;` of its own) with the `;` before it; one alone, with the space before it. */
function declarationWipe(
  text: string,
  start: number,
  end: number,
  lineStart: number | null
): TuneRemoveSpan["wipe"] {
  const spaceAt = (at: number) =>
    at + (text.slice(at).match(ROW_SPACE)?.[0].length ?? 0);
  const semi = spaceAt(end);
  if (text[semi] !== ";") {
    // The last declaration, written with no `;` of its own: it goes with the `;` that parts it from the one before.
    let before = start;
    while (before > 0 && WHITESPACE.test(text[before - 1] ?? "")) {
      before -= 1;
    }
    return text[before - 1] === ";"
      ? { start: before - 1, end, text: text.slice(before - 1, end) }
      : wipeOf(text, start, end, { start: 0, end: text.length });
  }
  const after = semi + 1;
  const rest = text.slice(after).match(BLANK_REST)?.[0] ?? null;
  if (lineStart !== null && rest !== null) {
    const to = after + rest.length;
    return { start: lineStart, end: to, text: text.slice(lineStart, to) };
  }
  const next = spaceAt(after);
  if (CLOSES.test(text[next] ?? "")) {
    // The last one, its `;` its own: the space before it goes with it, so the declarations before keep their own ending.
    let from = start;
    while (from > 0 && WHITESPACE.test(text[from - 1] ?? "")) {
      from -= 1;
    }
    return { start: from, end: after, text: text.slice(from, after) };
  }
  return { start, end: next, text: text.slice(start, next) };
}

/** A declaration written as text (a rule's, a style attribute's) a removal deletes: from its name to its value's end, its `;` and its line with it where it stands alone; split into the longhands of the sides that stay. */
function declarationSpan(
  part: Part,
  at: string,
  file: string,
  text: string,
  decl: {
    name: string;
    start: number;
    value: { end: number; start: number; text: string };
  },
  anchor: { end: number; start: number },
  /** What it stands in, past which nothing goes with it: a `style` attribute's text, where no quote may stand after it (`style=padding:8px id=x`). */
  round = { start: 0, end: text.length }
): TuneRemoveSpan {
  const { ctx, winner } = part;
  const { property } = winner;
  const written = `${decl.name}: ${decl.value.text}`;
  if (!pureName(property, decl.name)) {
    throw new Refused(
      removeRefusal(part, "shorthand", words.removeShorthand(written, at), [
        "pin",
      ])
    );
  }
  const tail = text.slice(decl.value.end).match(IMPORTANT_HEAD)?.[0] ?? "";
  const end = decl.value.end + tail.length;
  const bang =
    tail || IMPORTANT_TAIL.test(decl.value.text) ? " !important" : "";
  const value = decl.value.text.replace(IMPORTANT_TAIL, "");
  const covered = sidesInOrder(
    property,
    sidesSet(property, decl.name, ctx.ask.flow)
  );
  const lineStart = text.lastIndexOf("\n", decl.start - 1) + 1;
  const indent = text.slice(lineStart, decl.start);
  const own = indent.trim() === "";
  const keeps: Record<string, string> = {};
  const values = sideValues(decl.name, value, {
    flow: ctx.ask.flow,
    property,
    sides: covered,
  });
  for (const goes of values ? partialSets(covered) : []) {
    keeps[sidesKey(property, goes)] = covered
      .filter((side) => !goes.includes(side))
      .map(
        (side) =>
          `${sideNamed(decl.name, longhandOf(property, side), ctx.ask.flow)}: ${values?.[side]}${bang}`
      )
      .join(own ? `;\n${indent}` : "; ");
  }
  const wiped = declarationWipe(text, decl.start, end, own ? lineStart : null);
  const [from, to] = [
    Math.max(wiped.start, round.start),
    Math.min(wiped.end, round.end),
  ];
  const wipe = { start: from, end: to, text: text.slice(from, to) };
  return {
    ...writesIn(ctx, file, text),
    start: decl.start,
    end,
    text: text.slice(decl.start, end),
    anchor: { ...anchor, text: text.slice(anchor.start, anchor.end) },
    sides: covered,
    keeps,
    wipe,
  };
}

/** Each longhand of a part's sides, or the variable its link is of: what a removal takes from the block that gives it. */
const longhandsOfPart = (link: TuneLink, winner: TuneWinner): string[] =>
  link.variable
    ? [link.variable]
    : winner.sides.map((side) => longhandOf(winner.property, side));

/** What a removal deletes of a tag's inline style: every declaration that gives one of the part's sides, the one that wins first, a `style:` directive split into one per side that stays. */
function inlinePlaces(
  part: Part,
  setter: Extract<Setter, { kind: "inline" }>
): RemovePlace[] {
  const { ctx, winner } = part;
  const { code, element } = elementOf(ctx, setter.owner);
  const at = placeOf(ctx.host.root, code.file, code.text, element.start);
  const giving = inlineGiving(
    code,
    element,
    longhandsOfPart(setter.link, winner),
    ctx.ask.flow
  );
  if (giving.length === 0) {
    throw new Refused(
      removeRefusal(part, "computed", styleComputed(code, element, at), ["pin"])
    );
  }
  const anchor = startTagOf(code, element);
  const reach: TuneReachRule = {
    kind: "stamp",
    stamp: setter.owner.stamp,
    signature: [],
  };
  const files = [setter.owner.stamp.file];
  return giving.map((one) => ({
    at,
    reach,
    files,
    span: one.directive
      ? directiveSpan(part, at, code, one.directive, one.value, anchor)
      : declarationSpan(part, at, code.file, code.text, one, anchor, one.round),
  }));
}

/** A `style:` directive a removal deletes, `value` its literal value: split into one per side that stays. */
function directiveSpan(
  part: Part,
  at: string,
  code: Code,
  attribute: Node,
  value: Span | null,
  anchor: { end: number; start: number }
): TuneRemoveSpan {
  const { ctx, winner } = part;
  const { property } = winner;
  const name = propertyName(attributeName(attribute));
  if (!pureName(property, name)) {
    throw new Refused(
      removeRefusal(
        part,
        "shorthand",
        words.removeShorthand(`style:${name}`, at),
        ["pin"]
      )
    );
  }
  const covered = sidesInOrder(
    property,
    sidesSet(property, name, ctx.ask.flow)
  );
  const values = value
    ? sideValues(name, value.text, {
        flow: ctx.ask.flow,
        property,
        sides: covered,
      })
    : null;
  const keeps: Record<string, string> = {};
  for (const goes of values ? partialSets(covered) : []) {
    keeps[sidesKey(property, goes)] = covered
      .filter((side) => !goes.includes(side))
      .map((side) =>
        directiveOf(
          sideNamed(name, longhandOf(property, side), ctx.ask.flow),
          values?.[side] ?? "",
          attribute
        )
      )
      .join(" ");
  }
  return {
    ...writesIn(ctx, code.file, code.text),
    start: attribute.start,
    end: attribute.end,
    text: code.text.slice(attribute.start, attribute.end),
    anchor: { ...anchor, text: code.text.slice(anchor.start, anchor.end) },
    sides: covered,
    keeps,
    wipe: wipeOf(code.text, attribute.start, attribute.end, {
      start: 0,
      end: code.text.length,
    }),
  };
}

/** Refuses a removal of `written` where a class `@apply`ed beside it (one of `under`) gives one of the part's sides again: the page reads what they fall to with the whole rule gone, and that one stays. */
function refuseBrought(
  part: Part,
  written: string,
  { file, under }: { file: string; under: readonly Beneath[] }
): void {
  const longhands = longhandsOfPart(part.setter.link, part.winner);
  const back = under.find(({ property }) =>
    longhands.some((longhand) =>
      givesLonghand(property, longhand, part.ctx.ask.flow)
    )
  );
  if (back) {
    const { name, start } = back;
    const at = placeOf(
      part.ctx.host.root,
      file,
      part.ctx.reader.read(file).text,
      start
    );
    throw new Refused(
      removeRefusal(part, "brings-back", words.bringsBack(written, name, at), [
        "pin",
      ])
    );
  }
}

/** The classes a rule's own `@apply`s list, by what each gives in the rule itself. */
const appliedBeside = (tw: Tailwind, others: Found["others"]): Beneath[] =>
  others.flatMap(({ name, start, value }) =>
    name === APPLY
      ? value.text.split(SPACES).flatMap((one) =>
          writtenPlainly(tw, one).map(({ property }) => ({
            name: one,
            property,
            start,
          }))
        )
      : []
  );

/** What a removal deletes of a rule: every declaration of its block that gives one of the part's sides, the one that wins first, a box shorthand split into the longhands of the sides that stay. The page reads what they fall to with the whole rule gone. */
function rulePlaces(
  part: Part,
  setter: RuleSetter
): [RemovePlace, ...RemovePlace[]] {
  const { ctx, winner } = part;
  const { found } = setter;
  const { file, others, text } = found;
  const longhands = longhandsOfPart(setter.link, winner);
  refuseBrought({ ...part, setter }, `${found.property}: ${found.value.text}`, {
    file,
    under: ctx.tw ? appliedBeside(ctx.tw, others) : [],
  });
  const place = (one: DeclaredAt): RemovePlace => {
    const at = placeOf(ctx.host.root, file, text, one.start);
    return {
      at,
      reach: ruleReach(part, found),
      files: [fromRoot(ctx.host.root, file)],
      sorts: sortsBody(ctx, found),
      span: declarationSpan(part, at, file, text, one, found.rule),
    };
  };
  const beneath = others.filter(({ name }) =>
    longhands.some((longhand) => givesLonghand(name, longhand, ctx.ask.flow))
  );
  return [
    place({
      name: found.property,
      start: found.declaration.start,
      value: found.value,
    }),
    ...beneath.map(place),
  ];
}

/** Remove at a scope where it deletes `places`: what it moves, which sides can go alone, and its plan; refused where a place is in a file the keep doesn't write ({@link writePlace}). */
function removeTraced(
  part: Part,
  scope: TuneScope,
  places: RemovePlace[]
): RemoveScoped {
  for (const { span } of places) {
    const place = writePlace(part.ctx, span.file);
    if (place.abs === undefined) {
      return {
        removable: false,
        refusal: removeRefusal(part, place.code, place.said, ["pin"]),
      };
    }
  }
  const { winner } = part;
  const { property } = winner;
  const sides = sidesInOrder(property, winner.sides);
  const [first] = places;
  return {
    removable: true,
    at: first?.at ?? "",
    set: first?.span.text ?? part.from,
    note: null,
    // A side goes alone where every place it deletes can take it off by itself: the keep's own rule.
    alone: sides.filter((side) =>
      places.every(
        ({ span }) =>
          !span.sides.includes(side) ||
          spanAfter(span, property, [side]) !== null
      )
    ),
    covers: part.covers,
    reach: places.map((place) => place.reach),
    files: [...new Set(places.flatMap((place) => place.files))],
    sorts: places.some((place) => place.sorts),
    plan: removePlanText({
      kind: "remove",
      property,
      scope,
      sides,
      tailwind: twEntry(part.ctx),
      spans: places.map((place) => place.span),
    }),
  };
}

/** Remove at each scope, by what sets the winning declaration. */
async function removalsOf(part: Part, setter: Setter): Promise<Removals> {
  switch (setter.kind) {
    case "default":
      return refusedBoth(
        removeRefusal(part, "unset", words.removeUnset(part.winner.property), [
          "pin",
        ])
      );
    case "inline": {
      const places = inlinePlaces(part, setter);
      return {
        every: removeTraced(part, "every", places),
        line: removeTraced(part, "line", places),
      };
    }
    case "rule": {
      const { selector } = setter.found.rule;
      if (setter.also) {
        return refusedBoth(
          removeRefusal(
            part,
            "several",
            words.severalRules(selector, setter.also.length + 1),
            ["pin"]
          )
        );
      }
      if (isReset(foundAt(setter.found))) {
        return refusedBoth(
          removeRefusal(
            part,
            "reset",
            words.reset(part.winner.property, selector),
            ["pin"]
          )
        );
      }
      if (setter.built) {
        // The page's declaration stands in a file the project generates: deleting the source's takes it out of what the generator copies it to, which no drawing shows.
        return refusedBoth(
          removeRefusal(
            part,
            "built",
            words.built(setter.built.by, setter.built.file, null),
            ["pin"]
          )
        );
      }
      const places = rulePlaces(part, setter);
      const [{ at }] = places;
      return {
        every: removeTraced(part, "every", places),
        line: {
          removable: false,
          refusal: removeRefusal(part, "rule", words.removeRule(selector, at), [
            "every",
            "pin",
          ]),
        },
      };
    }
    case "class":
      return await classRemovals(part, setter);
  }
}

/**
 * Remove at each scope: the declaration that gives the element the value
 * now (the chain's first link, never a variable it reads) deleted where
 * source writes it, whatever the step's trace followed after it. Nothing
 * to delete where the value is the browser's or comes down from an
 * ancestor.
 */
async function removals(
  ctx: Ctx,
  winner: TuneWinner,
  picked: { link: number; setter: Setter } | null
): Promise<Removals> {
  const { property } = winner;
  const [first] = winner.chain;
  const answer = ctx.answers.get(winner)?.[0] ?? null;
  /** A refusal before what sets it is placed: its pin names the element and the value as the page read it. */
  const early = (code: string, said: string): Removals =>
    refusedBoth(
      refusalOf(
        code,
        said,
        ["pin"],
        words.removePin(
          stampPlace(ctx.ask.stamp, ctx.ask.calls),
          property,
          first?.set.kind === "rule" || first?.set.kind === "inline"
            ? first.set.text
            : winner.value,
          said
        )
      )
    );
  if (!first || first.set.kind === "default") {
    return early("unset", words.removeUnset(property));
  }
  if (first.holder) {
    return early(
      "inherited",
      words.removeInherited(property, first.holder.name)
    );
  }
  let setter: Setter;
  try {
    setter =
      picked?.link === 0 ? picked.setter : placed(ctx, first, winner, answer);
  } catch (error) {
    if (error instanceof Refused) {
      return early(error.refusal.code, error.refusal.words);
    }
    throw error;
  }
  const part: Part = {
    answer,
    ...ctxAt(ctx, first, answer),
    winner,
    setter,
    // The scale's steps, by which a runner-up This line writes is named as every step is (`--color-tx-2`, not its value).
    steps: stepsOf(
      ctx.host.root,
      SCALE_OF[property],
      first.token,
      ctx.tw,
      ctx.ask.declared
    ),
    band: NO_BAND,
    covers: bandWritten(ctx, setter, winner) ?? EVERY_WIDTH,
    token: null,
    from: shownSet(setter),
  };
  try {
    return await removalsOf(part, setter);
  } catch (error) {
    if (error instanceof Refused) {
      return refusedBoth({
        ...error.refusal,
        pin: removePin(part, error.refusal.words),
      });
    }
    throw error;
  }
}

/* --- The whole trace -------------------------------------------------- */

/** A stylesheet that loads Tailwind 4 itself (`@import "tailwindcss"`, a `@theme`). */
const TAILWIND_MARK =
  /@import\s+(?:url\()?\s*["']tailwindcss["']|@theme\b|@plugin\b/u;

/** The project's own stylesheets that load Tailwind: its entry, where the page names no file for its sheets; none where several do (which the page serves isn't known). */
function tailwindEntries(root: string): string[] {
  const listed = manifestTailwind(root);
  if (listed) {
    return [resolve(root, listed)];
  }
  const marked = stylesheetsIn(root).filter((file) => {
    try {
      return TAILWIND_MARK.test(sourceText(file));
    } catch {
      return false;
    }
  });
  return marked.length === 1 ? marked : [];
}

/** Whether Tailwind styles the page asked of, by what the page serves: its utilities in their layer, or the variables its classes are built on (`--tw-*`, which v3's base declares on every element). A stylesheet of the project's or an install above it says nothing of this page: a package in plain CSS beside one that uses Tailwind. */
const isTailwindServed = ({ declared, utilities }: TuneAsk): boolean =>
  utilities !== null || declared.some((name) => name.startsWith("--tw-"));

/** The Tailwind the page is styled by, from the sheet that holds its utilities or a winner's sheet; null where none styles it. */
async function tailwindOf(
  host: TuneHost,
  ask: TuneAsk
): Promise<Tailwind | null> {
  const sheets = [
    ask.utilities,
    ...ask.winners.flatMap((one) =>
      one.chain.map((link) =>
        link.set.kind === "rule" ? link.set.sheet : null
      )
    ),
  ];
  const named = sheets.flatMap((sheet) => {
    const file = sheet ? sheetFile(host.root, sheet) : null;
    return file ? [file] : [];
  });
  const tw = await tailwindIn(host.root, named);
  // Where Tailwind styles it and no file it names loads it (a bundler's chunks: Next; the Tailwind CLI's output a page with no build links), the project's one stylesheet that does.
  return tw || !isTailwindServed(ask)
    ? tw
    : await tailwindIn(host.root, tailwindEntries(host.root));
}

/** The project's Tailwind from the first of `files` that loads it with a theme; null where none does. */
async function tailwindIn(
  root: string,
  files: string[]
): Promise<Tailwind | null> {
  for (const file of files) {
    if (STYLESHEET.test(file)) {
      try {
        const tw = await tailwindAt(root, file);
        if (
          tw &&
          THEME_MARKS.some((one) => tw.system.theme.namespace(one).size > 0)
        ) {
          return tw;
        }
      } catch {
        // Not a Tailwind entry: the next.
      }
    }
  }
  return null;
}

/** The components round an element, as the setter core reads them. */
const wrapsRead = (
  wraps: readonly TuneWrap[] | undefined
): SetterElement["wraps"] =>
  wraps?.map(({ calls, stamp }) => ({ place: stamp, uses: calls }));

/** The element a link stands on, as the setter core reads it: the picked one with the classes its attribute gave, or the ancestor it inherits from. */
const setterElement = (
  ask: TuneAsk,
  holder: TuneHolder | null
): SetterElement =>
  holder
    ? {
        attributeClasses: null,
        classes: holder.classes,
        given: holder.given,
        place: holder.stamp,
        uses: holder.calls,
        wraps: wrapsRead(holder.wraps),
      }
    : {
        attributeClasses: ask.attributeClasses,
        classes: ask.classes,
        given: ask.given,
        place: ask.stamp,
        uses: ask.calls,
        wraps: wrapsRead(ask.wraps),
      };

/** The element a link's rule is set on: the ancestor whose class sets it for the element, else the one it stands on (none: the element), and its stamp's key. */
const linkOwner = (
  ask: TuneAsk,
  link: TuneLink
): { key: string; on: TuneHolder | null } => {
  const on = link.bearer ?? link.holder;
  return { on, key: stampKey(on?.stamp ?? ask.stamp) };
};

/** An element the links of an ask's winners stand on, with what each asks of it. */
interface OwnerAsked {
  at: { link: number; winner: TuneWinner }[];
  element: SetterElement;
  winners: SetterWinner[];
  wraps: readonly TuneWrap[];
}

/** The elements the links an ask's rules set stand on, each once by its place, the clicked one's among them. */
function ownersIn(ask: TuneAsk): OwnerAsked[] {
  const owners = new Map<string, OwnerAsked>();
  for (const winner of ask.winners) {
    for (const [link, one] of winner.chain.entries()) {
      if (one.set.kind !== "rule") {
        continue;
      }
      const { on, key } = linkOwner(ask, one);
      const owner = owners.get(key) ?? {
        element: setterElement(ask, on),
        at: [],
        winners: [],
        wraps: (on ?? ask).wraps ?? [],
      };
      owner.at.push({ winner, link });
      owner.winners.push({
        declared: one.set,
        flow: ask.flow,
        longhand:
          one.variable ?? longhandOf(winner.property, winner.sides[0] ?? "all"),
        property: winner.property,
      });
      owners.set(key, owner);
    }
  }
  // The clicked element is always walked: This line's places are read off its class.
  const own = stampKey(ask.stamp);
  if (!owners.has(own)) {
    owners.set(own, {
      element: setterElement(ask, null),
      at: [],
      winners: [],
      wraps: ask.wraps ?? [],
    });
  }
  return [...owners.values()];
}

/**
 * The setter of every link a rule sets, each winner's by its chain's
 * links (setter/setters.ts `settersOf`, plan 3.4): the elements' class
 * walked once per element the links stand on.
 */
async function answersOf(
  host: TuneHost,
  ask: TuneAsk,
  /** The stylesheet the trace loaded the project's Tailwind from. */
  entry: string | null
): Promise<Pick<Ctx, "answers" | "line" | "slots">> {
  const sheet =
    entry ?? (ask.utilities ? sheetFile(host.root, ask.utilities) : null);
  const answered = await runPromise(
    Effect.forEach(ownersIn(ask), (owner) =>
      settersOf({
        element: owner.element,
        utilities: sheet,
        winners: owner.winners,
        line: true,
        reads: ask.reads ?? {},
      }).pipe(Effect.map((setters) => ({ owner, setters })))
    ).pipe(Effect.provide(projectOf(host, ask)))
  );
  const answers: Ctx["answers"] = new Map();
  const slots = new Map<SetterAnswer, SlotAt>();
  let line: LineFacts | null = null;
  for (const { owner, setters } of answered) {
    if (owner.element.place === ask.stamp) {
      ({ line } = setters);
    }
    const { slot } = setters;
    const tag = owner.wraps.find(({ stamp }) => stamp === slot?.place);
    for (const [index, { winner, link }] of owner.at.entries()) {
      const list = answers.get(winner) ?? winner.chain.map(() => null);
      const answer = setters.winners[index] ?? null;
      list[link] = answer;
      answers.set(winner, list);
      if (answer && slot?.sets[index] && tag) {
        const { calls, stamp } = tag;
        slots.set(answer, { calls, line: slot.line, stamp });
      }
    }
  }
  return { answers, line, slots };
}

/** What sets a winner in source, as a name of its own: two sides one declaration, or one class, sets have the same. */
function setterId(ctx: Ctx, winner: TuneWinner): string {
  const [link] = winner.chain;
  const answer = ctx.answers.get(winner)?.[0] ?? null;
  if (!link) {
    return "";
  }
  if (answer?.kind === "utility") {
    const { file, ...held } = answer.setter;
    return `${file}:${held.kind === "applied" ? held.applied.start : held.found.declaration.start}`;
  }
  try {
    const setter = placed(ctx, link, winner, answer);
    if (setter.kind === "rule") {
      return `${setter.found.file}:${setter.found.declaration.start}`;
    }
    if (setter.kind === "class") {
      return setter.token;
    }
    if (setter.kind === "default") {
      return "";
    }
    const { code, element } = elementOf(ctx, setter.owner);
    const [one] = inlineGiving(
      code,
      element,
      [longhandAt(link, winner)],
      ctx.ask.flow
    );
    return `${code.file}:${one?.start ?? ""}`;
  } catch (error) {
    if (error instanceof Refused) {
      return error.refusal.words;
    }
    throw error;
  }
}

/** Each of the ask's winners a rule or a style gives several sides, by each of those sides alone. */
const bySide = (
  winners: readonly TuneWinner[]
): Map<TuneWinner, TuneWinner[]> =>
  new Map(
    winners.flatMap((winner) =>
      winner.sides.length > 1 && winner.chain[0]?.set.kind !== "default"
        ? [[winner, winner.sides.map((side) => ({ ...winner, sides: [side] }))]]
        : []
    )
  );

/**
 * The winners whose sides stand apart in source, each with its sides by what
 * sets them there: a browser lists four paddings written one by one as one
 * `padding`, so the page asks of them as one declaration's. A class of a
 * literal gives every side of its own.
 */
const sidesApart = (
  ctx: Ctx,
  sides: ReadonlyMap<TuneWinner, readonly TuneWinner[]>
): NonNullable<TuneTraced["apart"]> =>
  ctx.ask.winners.flatMap((winner, at) => {
    if (ctx.answers.get(winner)?.[0]?.kind === "literal") {
      return [];
    }
    const groups = new Map<string, TuneSide[]>();
    for (const one of sides.get(winner) ?? []) {
      const id = setterId(ctx, one);
      groups.set(id, [...(groups.get(id) ?? []), ...one.sides]);
    }
    return groups.size > 1 ? [{ sides: [...groups.values()], winner: at }] : [];
  });

/** An element the page names with each place it couldn't name rightly put right: a Vue use site no one tag is told for left out ({@link vueUnplaced}), and an element Svelte names by another component's file placed in its own (./svelte-place.ts). */
const righted = <T extends Pick<TuneAsk, "calls" | "stamp">>(
  root: string,
  reader: Reader,
  one: T
): T => ({
  ...one,
  calls: one.calls.filter((call) => !vueUnplaced(call)),
  stamp: placedStamp(root, one.stamp, one.calls, reader),
});

/** `ask` with its element, and each that holds or bears a link of its chain, {@link righted}. */
const askPlaced = (root: string, ask: TuneAsk, reader: Reader): TuneAsk => ({
  ...righted(root, reader, ask),
  winners: ask.winners.map((winner) => ({
    ...winner,
    chain: winner.chain.map((link) => ({
      ...link,
      ...(link.holder ? { holder: righted(root, reader, link.holder) } : {}),
      ...(link.bearer ? { bearer: righted(root, reader, link.bearer) } : {}),
    })),
  })),
});

/** Where a plan writes: a change's place, or every class a removal takes out. */
function writtenIn(host: TuneHost, text: string): WritePlace[] {
  const change = planOf(text);
  if (!change) {
    const removal = removePlanOf(text);
    return (removal?.spans ?? []).map((span) => ({
      at: span.start,
      file: fileOf(host.root, span.file),
      gone: removal?.property ?? null,
      use: null,
    }));
  }
  const { anchor, file, keys, prop, start } = change;
  const [adds = ""] = Object.values(keys);
  return [
    {
      at: start,
      file: fileOf(host.root, file),
      gone: null,
      use: prop === undefined ? null : { adds, key: prop, tag: anchor.start },
    },
  ];
}

/** Which of the elements asked of take a write where its plan makes it (setter/setters.ts `takesWrite`). */
async function takersIn(
  host: TuneHost,
  ask: TuneAsk,
  { els, plan }: TuneTakesAsk,
  reader: Reader
): Promise<NonNullable<TuneTraced["takes"]>> {
  const places = writtenIn(host, plan);
  const tw = await tailwindOf(host, ask);
  if (places.length === 0 || !tw) {
    return els.map(() => null);
  }
  const standing = els.map((one) => righted(host.root, reader, one));
  return await runPromise(
    Effect.forEach(
      standing,
      ({ attributeClasses, calls, classes, given, stamp, wraps }) =>
        takesWrite(
          places,
          {
            attributeClasses,
            classes,
            given,
            place: stamp,
            uses: calls,
            wraps: wrapsRead(wraps),
          },
          tw.entry
        )
    ).pipe(Effect.provide(projectOf(host, ask)))
  );
}

/** The elements the tag at `stamp` opens by a name its file binds, drawn from the use sites `calls` (setter/setters.ts `elementsAt`). */
export const elementsOpened = (
  host: TuneHost,
  { calls, stamp }: Pick<TuneAsk, "calls" | "stamp">
): Promise<string[]> =>
  runPromise(
    elementsAt({ place: stamp, uses: calls }).pipe(
      Effect.provide(projectOf(host, {}))
    )
  );

/** The project as the setter core reads it for `ask`: its host's parts, with the modules the page sent the source of, and those the stage's own server makes. */
const projectOf = (host: TuneHost, { sources }: Pick<TuneAsk, "sources">) =>
  TuneProject.layer({
    ...host,
    load: async (name) => {
      const made = await host.pipeline()?.load(name);
      return typeof made === "string" ? made : (made?.code ?? null);
    },
    ...(sources ? { made: sources } : {}),
  });

/** The files that read a shared binding (./callers.ts), each with the offsets of its tags that do. */
const readersIn =
  (host: TuneHost, reader: Reader): Readers =>
  (file, name) =>
    fromPromise(async () => {
      const { files, stamps } = await callersOf(host.root, reader, file, name);
      const by = new Set([...files, ...stamps.map((one) => one.file)]);
      return [...by].map((one) => {
        const abs = fileOf(host.root, one);
        return {
          file: abs,
          offsets: stamps
            .filter((stamp) => stamp.file === one)
            .map(({ column, line }) =>
              offsetAt(reader.read(abs).text, line, column)
            ),
        };
      });
    }).pipe(Effect.orElseSucceed(() => [{ file, offsets: [] }]));

/** Why each of `plans`, a class written beside another, would change a use of its literal this page may not draw (setter/elsewhere.ts); null for one that changes none. */
async function elsewhereIn(
  host: TuneHost,
  asked: TuneAsk,
  plans: readonly string[],
  reader: Reader
): Promise<(string | null)[]> {
  const ask = askPlaced(host.root, asked, reader);
  const tw = await tailwindOf(host, ask);
  const writes = plans.map((text) => {
    const change = planOf(text);
    return (
      change && {
        at: change.start,
        file: fileOf(host.root, change.file),
        flow: change.flow,
        longhands: change.sides.map((side) =>
          longhandOf(change.property, side)
        ),
        token: change.from,
      }
    );
  });
  // Each element a write may stand on: the one picked, and those that hold a rule its value is followed through.
  const holders = new Map(
    [
      { key: stampKey(ask.stamp), on: null },
      ...ask.winners.flatMap(({ chain }) =>
        chain.map((link) => linkOwner(ask, link))
      ),
    ].map(({ key, on }) => [key, setterElement(ask, on)] as const)
  );
  const found = await runPromise(
    overriddenElsewhere(
      [...holders.values()],
      tw?.entry ?? null,
      writes.filter((one) => one !== null),
      readersIn(host, reader)
    ).pipe(Effect.provide(projectOf(host, ask)))
  );
  const answers = found.values();
  return writes.map((write) => {
    const at = write ? answers.next().value : null;
    return at
      ? words.overridesAt(
          at.over,
          `${fromRoot(host.root, at.file)}${at.line === null ? "" : `:${at.line}`}`,
          at.sure
        )
      : null;
  });
}

/** The names each CSS Module of `sheets`, by what the page calls it, serves its classes under now; none for one that can't be read. */
async function modulesOf(
  host: TuneHost,
  reader: Reader,
  sheets: Iterable<string>
): Promise<Map<string, ModuleNames>> {
  const parse = await host.postcss();
  const out = new Map<string, ModuleNames>();
  await Promise.all(
    [...new Set(sheets)].filter(isModuleSheet).map(async (sheet) => {
      const file = sheetFile(host.root, sheet);
      if (!file) {
        return;
      }
      try {
        const { styles, text } = reader.read(file);
        const block = sheet.match(STYLE_SHEET);
        const own = block ? styles[Number(block[1] ?? 0)]?.text : text;
        const code = (await host.pipeline()?.served(sheet)) ?? null;
        if (own !== undefined) {
          out.set(
            sheet,
            moduleNames(host.root, parse, { file: sheet, text: own }, code)
          );
        }
      } catch {
        // One its bundler doesn't build as it stands: its rule is said to be untold.
      }
    })
  );
  return out;
}

/** What each module of `modules` serves its classes as (core `TuneTraced.modules`). */
const servedBy = (
  modules: ReadonlyMap<string, ModuleNames>
): NonNullable<TuneTraced["modules"]> =>
  Object.fromEntries(
    [...modules].map(([sheet, { served }]) => [sheet, served])
  );

/** The version of each of `files`, those a trace read and those its answer names a place in: what its places are followed from (since.ts). A package's own is no one's to edit, and one that can't be read holds no place. */
const textsRead = (reader: Reader, files: readonly string[]): TuneTexts =>
  Object.fromEntries(
    [...new Set(files)].flatMap((file) => {
      if (file.includes("/node_modules/")) {
        return [];
      }
      try {
        return [[file, versionRead(file, reader.read(file).text)]];
      } catch {
        return [];
      }
    })
  );

/** Where each place the page holds stands as the files do now (core `TuneSinceAsk`); null while one of them doesn't parse. */
function placesSince(
  root: string,
  { places, texts }: TuneSinceAsk,
  parsers: Parsers
): NonNullable<TuneTraced["since"]> | null {
  const files = filesSince(texts);
  const out = places.map((stamp) => {
    const file = fileOf(root, stamp.file);
    const version = texts[file];
    // One of a file no trace read, or that stands as it was read, is where it was.
    const now =
      version !== undefined && files.includes(file)
        ? elementSince(file, version, stamp, parsers)
        : { ...stamp, touched: false };
    return now && now !== "unread"
      ? {
          stamp: { ...stamp, column: now.column, line: now.line },
          touched: now.touched,
        }
      : now;
  });
  return out.includes("unread")
    ? null
    : {
        files: files.flatMap((file) => {
          const text = readOnDisk(file);
          return text === null
            ? []
            : [
                {
                  at: lastWritten([file])?.at ?? 0,
                  edited: isEditedSince(file, texts[file] ?? ""),
                  file,
                  version: versionRead(file, text),
                },
              ];
        }),
        places: out.map((one) => (one === "unread" ? null : one)),
      };
}

/** When the last written of `files` was, by the clock it is `now` by (core stage-tune `written`); one that is gone counts for nothing. */
const lastWritten = (files: readonly string[]): TuneTraced["written"] => ({
  at: Math.floor(
    Math.max(
      0,
      ...files.map(
        (file) => statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0
      )
    )
  ),
  now: Date.now(),
});

/** Where each of `unlined` is written: a Vue component's use by what its tag gives (./vue-uses.ts), any other by what ran (setter/unlined.ts); with when the files that say so were written, which the page may not draw yet. */
async function unlinedIn(
  host: TuneHost,
  asked: TuneAsk,
  unlined: readonly TuneUnlined[],
  reader: Reader
): Promise<Pick<TuneTraced, "unlined" | "written">> {
  const read = await runPromise(
    placesUnlined(unlined.filter(({ use }) => !use)).pipe(
      Effect.provide(projectOf(host, asked))
    )
  );
  const places = read.values();
  const out: NonNullable<TuneTraced["unlined"]> = [];
  for (const { use } of unlined) {
    out.push(
      use
        ? await vueUsePlaced(host.root, use, reader)
        : (places.next().value ?? null)
    );
  }
  const files = [
    ...unlined.flatMap(({ at, calls, use, within }) => [
      at?.file,
      calls[0]?.file,
      use?.file,
      within?.place.file,
    ]),
    ...read.map((one) => one?.file),
  ].filter((file) => file !== undefined);
  return {
    unlined: out,
    written: lastWritten(
      [...new Set(files)].map((file) => fileOf(host.root, file))
    ),
  };
}

/** What is asked in place of a trace: what a keep would refuse, an order a write leaves, where places stand now, who takes a write, how a class it adds stands to others, what its merge drops, where elements of no line are written, what CSS Modules serve their classes as; null for a trace. */
async function askedAside(
  host: TuneHost,
  asked: TuneAsk,
  reader: Reader,
  parsers: Parsers
): Promise<Partial<TuneTraced> | null> {
  if (asked.writes) {
    return { writes: await writesSaid(host.root, asked.writes) };
  }
  if (asked.orders) {
    const tw = await tailwindOf(host, asked);
    const { lists } = asked.orders;
    return {
      orders: tw
        ? await ordersTurned(host.root, tw, await host.postcss(), asked.orders)
        : lists.map(() => null),
    };
  }
  if (asked.since) {
    return {
      since: placesSince(host.root, asked.since, parsers),
    };
  }
  if (asked.placed) {
    const tw = await tailwindOf(host, asked);
    return {
      placed: tw
        ? placesOf(tw, asked.placed, asked.flow)
        : asked.placed.classes.map(() => null),
    };
  }
  if (asked.merged) {
    const tw = await tailwindOf(host, asked);
    return {
      merged: tw
        ? listsMerged(tw, asked.merged)
        : {
            lost: asked.merged.lists.map(() => ({})),
            over: asked.merged.lists.map(() => ({})),
            sets: {},
          },
    };
  }
  if (asked.takes) {
    return {
      takes: await takersIn(host, asked, asked.takes, reader),
    };
  }
  if (asked.elsewhere) {
    return {
      elsewhere: await elsewhereIn(host, asked, asked.elsewhere, reader),
    };
  }
  if (asked.unlined) {
    return await unlinedIn(host, asked, asked.unlined, reader);
  }
  if (asked.modules) {
    const modules = await modulesOf(host, reader, asked.modules);
    return {
      modules: servedBy(modules),
    };
  }
  return null;
}

/** The host's answer for one clicked element (core stage-tune `TuneAsk`). */
export async function traced(
  host: TuneHost,
  asked: TuneAsk
): Promise<TuneTraced> {
  const parsers = await host.parsers();
  const codes = new Map<string, Code>();
  const reader: Reader = {
    read: (file) => {
      let code = codes.get(file);
      if (!code) {
        code = readCodeCached(file, parsers);
        codes.set(file, code);
      }
      return code;
    },
    resolve: host.resolve,
  };
  const aside = await askedAside(host, asked, reader, parsers);
  if (aside) {
    return { root: host.root, scales: {}, winners: [], ...aside };
  }
  const ask = askPlaced(host.root, asked, reader);
  const tw = await tailwindOf(host, ask);
  // Tailwind v3 meets a class by its config's `content`, which no compile is handed.
  const pipeline = tw && !isTailwind3(host.root) ? host.pipeline() : null;
  const ctx: Ctx = {
    answers: new Map(),
    applied: appliedUnder(host.root),
    line: null,
    ask,
    asked,
    css: tw ? variantsPlaced(await host.postcss(), tw) : await host.postcss(),
    host,
    modules: await modulesOf(
      host,
      reader,
      ask.winners.flatMap(({ chain }) =>
        chain.flatMap(({ set }) =>
          set.kind === "rule" && set.sheet ? [set.sheet] : []
        )
      )
    ),
    reader,
    slots: new Map(),
    served: pipeline ? { missed: new Set() } : null,
    tw,
  };
  const sides = bySide(ask.winners);
  ({
    answers: ctx.answers,
    line: ctx.line,
    slots: ctx.slots,
  } = await answersOf(
    host,
    { ...ask, winners: [...ask.winners, ...[...sides.values()].flat()] },
    tw?.entry ?? null
  ));
  const apart = sidesApart(ctx, sides);
  if (apart.length > 0) {
    // Asked again of each by itself: a part is what one declaration sets.
    return { root: host.root, scales: {}, winners: [], apart };
  }
  // A class it draws that the pipeline hasn't compiled is compiled, and the trace runs again with it as served: a compiled class is kept for the stylesheet's life, so the second run draws every one as served.
  for (;;) {
    const answer = await partsTraced(ctx);
    const missed = [...(ctx.served?.missed ?? [])];
    if (!(pipeline && tw) || missed.length === 0) {
      const places = [ask.stamp, ...ask.calls].map((one) =>
        fileOf(host.root, one.file)
      );
      return {
        ...answer,
        ...(ctx.modules.size > 0 ? { modules: servedBy(ctx.modules) } : {}),
        read: {
          stamp: ask.stamp,
          texts: textsRead(reader, [
            ...codes.keys(),
            ...placesIn([ask, answer]).map((one) =>
              fileOf(host.root, one.file)
            ),
          ]),
        },
        written: lastWritten([
          ...places,
          ...codes.keys(),
          ...(tw ? sheetOrder(tw.entry) : []),
        ]),
      };
    }
    ctx.served?.missed.clear();
    await compileServed(pipeline, tw, ctx.css, missed);
  }
}

/** Each of the ask's winners traced, with its property's scale. */
async function partsTraced(ctx: Ctx): Promise<TuneTraced> {
  const { ask, host } = ctx;
  const parts = await Promise.all(
    ask.winners.map((winner) => tracePart(ctx, winner))
  );
  const byProperty = new Map<string, PartTraced[]>();
  for (const [index, one] of parts.entries()) {
    const winner = ask.winners[index];
    if (winner) {
      byProperty.set(winner.property, [
        ...(byProperty.get(winner.property) ?? []),
        one,
      ]);
    }
  }
  const scales: Record<string, TuneStepName[]> = Object.fromEntries(
    [...byProperty].map(([property, read]) => [property, scaleOf(read)])
  );
  return { root: host.root, scales, winners: parts.map((one) => one.traced) };
}

/**
 * A property's scale from its parts: each step with the value its class
 * stands at where every part reads it alike, else as the step is named
 * (`space-y-4` stands at 0 on a margin's start and 1rem on its end: four
 * steps is 1rem); each part's check reads its own side's.
 */
function scaleOf(parts: PartTraced[]): TuneStepName[] {
  const [first] = parts;
  if (!first) {
    return [];
  }
  return first.steps.map((step, at) => {
    const alike = parts.every(
      (one) =>
        one.steps.find((each) => each.token === step.token)?.value ===
        step.value
    );
    return alike ? step : (first.named[at] ?? step);
  });
}
