/**
 * A value set inside a project's own `@utility` (plan 3.4, C1, C6): the
 * declaration in the utility's body that the winning declaration came
 * from, written there directly or brought in by a class its `@apply` lists
 * (59% of the dashboard's picks: `session-row-row`, `lift`,
 * `kit-tree-row`). The class token on the element is never the setter: a
 * step swapped into the token would leave the value where it is.
 *
 * Tailwind compiles a utility's body into the class's rule: a declaration
 * stays where it stands; an `@apply`ed class's own rule is printed with
 * its class selector made `&` and nested where the `@apply` stands (its
 * group rules nested with it). The body is read with the project's
 * PostCSS, each `@apply`ed class's rule with the project's Tailwind, and
 * the declaration the page named is matched among them by its nesting, its
 * group rules and its name, its value telling apart any that match alike.
 * Tailwind's own print of the utility is the check: the body must account
 * for exactly as many declarations of that place as Tailwind prints, so a
 * body this reading gets wrong is refused, never attributed.
 */

import { statSync } from "node:fs";
import {
  COLOR_MIX_POLYFILL,
  sameCondition,
  sameSelector,
  wholeSelector,
} from "@cawco/core/css-compare";
import type { Flow } from "@cawco/core/flow";
import { utilityName } from "@cawco/core/tailwind-class";
import { Effect } from "effect";
import {
  blockRound,
  type CssParse,
  type Found,
  foundAt,
  sheetOrder,
} from "../css-source";
import { givesLonghand } from "../shorthand";
import { classAs, classOf, cssOfMany, type Tailwind } from "../tailwind";
import { sourceText } from "../text";

type CssNode = ReturnType<CssParse>;

/** The winning declaration as the page's cascade named it (core stage-tune `TuneDeclared`, kind `rule`). */
export interface RuleWinner {
  /** The group rules round it, outermost first (`@layer utilities`, `@media (width >= 900px)`). */
  conditions: readonly string[];
  important: boolean;
  /** The style rules it is nested in, outermost first. */
  nested: readonly string[];
  /** The name it is declared under (`padding-inline` for `padding-left`). */
  property: string;
  selector: string;
  /** Its value as declared. */
  text: string;
}

/** A declaration as it stands compiled: its style rules (outermost first), its group rules, its name and value. */
interface Placed {
  chain: string[];
  groups: string[];
  important: boolean;
  property: string;
  value: string;
}

/** One declaration a utility's body gives, and where in the body it is written. */
type Candidate = Placed &
  (
    | {
        kind: "declaration";
        node: CssNode;
      }
    | {
        /** The class the `@apply` lists, and its span in the stylesheet. */
        applied: { end: number; name: string; start: number };
        /** Where the `@apply` stands in the body: its style rules and group rules, the span of the block that holds it, and its start in the stylesheet, by which one `@apply` is told from the next. */
        at: {
          apply: number;
          block: { end: number; start: number };
          chain: string[];
          groups: string[];
        };
        kind: "applied";
        /** Which it is of the declarations Tailwind prints for the class. */
        nth: number;
      }
  );

/** What a block gives beside the winner written in it, at the winner's own place: with the winner gone, what gives its longhand shows again. */
export interface Beneath {
  /** As written: the class the `@apply` lists, or the declaration. */
  name: string;
  property: string;
  start: number;
}

/** A project utility's declaration found: written in its body, or brought in by a class its `@apply` lists. */
export type UtilitySetter =
  | {
      file: string;
      found: Found;
      kind: "declaration";
      /** The utilities the winner was reached through, outermost first: the element's class, then each project utility an `@apply` brought in. */
      through: string[];
      /** The classes `@apply`ed beside it in its block. What the blocks that bring its utility in have besides is their own (applied.ts `bodyTakenBy`). */
      under: Beneath[];
    }
  | {
      /** The class's span in the `@apply` list. */
      applied: { end: number; name: string; start: number };
      /** The classes the body gives at that place that compete with it, itself among them ({@link heldBeside}). */
      beside: string[];
      /** The span of the block its `@apply` stands in, the `@utility`'s own where it stands in no rule of its body. */
      block: { end: number; start: number };
      file: string;
      kind: "applied";
      /** The rules round the declaration in the body it was reached through last; its rule's own, where through none. */
      place: Pick<Placed, "chain" | "groups">;
      through: string[];
      /** What its block gives beside it. */
      under: Beneath[];
      /** The group rules round its `@apply` in the body, outermost first. */
      within: string[];
    };

/** Why a value set in a project utility could not be placed. */
export type UtilityRefusal =
  | { kind: "functional"; utility: string }
  | { kind: "unmatched"; utility: string; why: string }
  | {
      candidates: { file: string; start: number }[];
      kind: "several";
      utility: string;
    };

/** The project's own utilities: each `@utility <name>` in the stylesheets the entry imports, a functional one's (`name-*`) by its prefix. */
interface Utilities {
  exact: Map<string, { file: string; node: CssNode; text: string }>;
  functional: string[];
}

const SPACE = /\s+/gu;
const WHITESPACE = /\s/u;
const IMPORTANT = /\s*!important\s*$/u;
const LAYER = /^@layer\b/u;
/** The at-rules that group style rules: what the page's `conditions` name. */
const GROUPS = new Set([
  "media",
  "supports",
  "container",
  "scope",
  "layer",
  "starting-style",
  "document",
]);
/** How deep a utility `@apply`ing another utility is followed. */
const UTILITY_DEPTH = 8;

/** A value as both sides are compared: white space one space, no `!important`. */
const sameValue = (value: string): string =>
  value.replace(IMPORTANT, "").replace(SPACE, " ").trim();

/** An at-rule's prelude as written (`@media (width >= 900px)`). */
const preludeOf = (node: CssNode): string =>
  `@${node.name ?? ""}${node.params ? ` ${node.params}` : ""}`;

/** Every declaration a stylesheet's nodes hold, with its style rules and group rules; other at-rules (`@property`, `@keyframes`) left out. */
function placedIn(
  nodes: readonly CssNode[],
  chain: string[],
  groups: string[],
  out: (Placed & { node: CssNode })[]
): void {
  for (const node of nodes) {
    if (node.type === "rule" && node.selector !== undefined) {
      placedIn(
        node.nodes ?? [],
        [...chain, sameSelector(node.selector)],
        groups,
        out
      );
    } else if (node.type === "atrule" && GROUPS.has(node.name ?? "")) {
      placedIn(
        node.nodes ?? [],
        chain,
        [...groups, sameCondition(preludeOf(node))],
        out
      );
    } else if (node.type === "decl" && node.prop) {
      out.push({
        chain,
        groups: groups.filter((one) => !LAYER.test(one)),
        property: node.prop,
        value: sameValue(node.value ?? ""),
        important: Boolean(node.important),
        node,
      });
    }
  }
}

/** The declarations Tailwind prints for class `candidate`; null when it makes none. */
function printed(
  tw: Tailwind,
  parse: CssParse,
  candidate: string
): Placed[] | null {
  const css = cssOfMany(tw, [candidate]).get(candidate);
  if (!css) {
    return null;
  }
  const out: (Placed & { node: CssNode })[] = [];
  placedIn(parse(css, { from: `${candidate}.css` }).nodes ?? [], [], [], out);
  return out;
}

const sheetsKept = new WeakMap<
  CssParse,
  Map<string, { mtime: number; root: CssNode; text: string }>
>();

/** A stylesheet parsed with the project's PostCSS, kept while its modified time holds. */
function sheetAt(
  parse: CssParse,
  file: string
): { root: CssNode; text: string } {
  const mtime = statSync(file).mtimeMs;
  const sheets = sheetsKept.get(parse) ?? new Map();
  sheetsKept.set(parse, sheets);
  const kept = sheets.get(file);
  if (kept?.mtime === mtime) {
    return kept;
  }
  const text = sourceText(file);
  const read = { mtime, root: parse(text, { from: file }), text };
  sheets.set(file, read);
  return read;
}

/** The project's own utilities, read from stylesheet `entry` and every file it imports by a relative path. */
export function utilitiesOf(parse: CssParse, entry: string): Utilities {
  const exact = new Map<
    string,
    { file: string; node: CssNode; text: string }
  >();
  const functional: string[] = [];
  for (const file of sheetOrder(entry)) {
    const { root, text } = sheetAt(parse, file);
    for (const node of root.nodes ?? []) {
      const name =
        node.type === "atrule" && node.name === "utility"
          ? (node.params ?? "").trim()
          : "";
      if (name.endsWith("-*")) {
        functional.push(name.slice(0, -1));
      } else if (name) {
        exact.set(name, { file, node, text });
      }
    }
  }
  return { exact, functional };
}

/** Whether class `token` is one of the project's own utilities (a functional one too). */
export function isProjectUtility(
  parse: CssParse,
  entry: string,
  token: string
): boolean {
  const name = utilityName(token);
  const utilities = utilitiesOf(parse, entry);
  return (
    utilities.exact.has(name) ||
    utilities.functional.some((one) => name.startsWith(one))
  );
}

/** Where an `@apply`'s classes stand in its stylesheet, each by its span. */
function appliedClasses(
  node: CssNode,
  text: string
): { end: number; name: string; start: number }[] {
  const start = node.source?.start?.offset ?? 0;
  const end = node.source?.end?.offset ?? start;
  const params = node.params ?? "";
  const written = text.slice(start, end);
  const at = written.indexOf(params, 1 + (node.name ?? "").length);
  if (at === -1) {
    return [];
  }
  const out: { end: number; name: string; start: number }[] = [];
  let from = -1;
  for (let index = 0; index <= params.length; index += 1) {
    const space =
      index === params.length || WHITESPACE.test(params[index] ?? "");
    if (space && from !== -1) {
      const name = params.slice(from, index);
      if (name !== "!important") {
        out.push({ name, start: start + at + from, end: start + at + index });
      }
      from = -1;
    } else if (!space && from === -1) {
      from = index;
    }
  }
  return out;
}

/** An `@apply`ed class's declarations as Tailwind nests them where the `@apply` stands: its class selector made `&`. */
function appliedPlaced(
  tw: Tailwind,
  parse: CssParse,
  name: string,
  chain: string[],
  groups: string[]
): Placed[] {
  return (printed(tw, parse, name) ?? []).map((one) => {
    const [head, ...rest] = one.chain;
    const nested = head === undefined ? [] : [classAs(head, name, "&") ?? head];
    return {
      ...one,
      chain: [...chain, ...nested.filter((part) => part !== "&"), ...rest],
      groups: [...groups, ...one.groups],
    };
  });
}

/** Where a body's node stands: its style rules and group rules. */
interface BodyAt {
  chain: string[];
  groups: string[];
}

/** Every declaration a utility's body gives, at its place relative to the utility's own rule. */
function candidatesOf(
  tw: Tailwind,
  parse: CssParse,
  body: readonly CssNode[],
  text: string,
  at: BodyAt,
  out: Candidate[]
): void {
  for (const node of body) {
    const inner = innerAt(node, at);
    if (inner) {
      candidatesOf(tw, parse, node.nodes ?? [], text, inner, out);
    } else if (node.type === "atrule" && node.name === "apply") {
      out.push(...appliedCandidates(tw, parse, node, text, at));
    } else if (node.type === "decl" && node.prop) {
      out.push({
        chain: at.chain,
        groups: at.groups,
        property: node.prop,
        value: sameValue(node.value ?? ""),
        important: Boolean(node.important),
        kind: "declaration",
        node,
      });
    }
  }
}

/** Where a style rule or a group rule of a body puts what it holds; null for any other node. */
function innerAt(node: CssNode, at: BodyAt): BodyAt | null {
  if (node.type === "rule" && node.selector !== undefined) {
    return { ...at, chain: [...at.chain, sameSelector(node.selector)] };
  }
  if (node.type === "atrule" && GROUPS.has(node.name ?? "")) {
    return { ...at, groups: [...at.groups, sameCondition(preludeOf(node))] };
  }
  return null;
}

/** The declarations an `@apply` brings in where it stands, each by the class it lists. */
function appliedCandidates(
  tw: Tailwind,
  parse: CssParse,
  node: CssNode,
  text: string,
  at: BodyAt
): Candidate[] {
  return appliedClasses(node, text).flatMap((applied) =>
    appliedPlaced(tw, parse, applied.name, at.chain, at.groups).map(
      (one, nth): Candidate => ({
        ...one,
        kind: "applied",
        nth,
        applied,
        at: {
          apply: node.source?.start?.offset ?? 0,
          block: blockRound(text, node),
          chain: at.chain,
          groups: at.groups,
        },
      })
    )
  );
}

/** Whether two declarations stand under the same style rules, by the selector they make together, and group rules. */
const sameRules = (a: Placed, b: Placed): boolean =>
  wholeSelector(a.chain) === wholeSelector(b.chain) &&
  a.groups.length === b.groups.length &&
  a.groups.every((one, at) => b.groups[at] === one);

/** Whether two declarations stand at one place under one name. */
const samePlace = (a: Placed, b: Placed): boolean =>
  a.property === b.property && sameRules(a, b);

/** The page's winner as a compiled declaration's place: every style rule round it, and its group rules but its layer and Tailwind's `color-mix()` polyfill. */
const winnerPlaced = (winner: RuleWinner): Placed => ({
  chain: [...winner.nested, winner.selector].map(sameSelector),
  groups: winner.conditions
    .map(sameCondition)
    .filter((one) => !LAYER.test(one) && one !== COLOR_MIX_POLYFILL),
  property: winner.property,
  value: sameValue(winner.text),
  important: winner.important,
});

/**
 * Which of a class's printed declarations is the page's winner: of those
 * under the winner's style rules and group rules that set `longhand`, the
 * last of the highest importance (one selector in one layer: a later
 * declaration wins, `!important` over any). The name the page read it
 * under is its widest serialising shorthand, so it is not compared; its
 * value is, where another there has the page's value and this one hasn't.
 */
function winnerIn(
  list: readonly Placed[],
  winner: RuleWinner,
  { flow, longhand }: Pick<Ask, "flow" | "longhand">
): number | "none" | "otherwise" {
  const place = winnerPlaced(winner);
  const there = list.flatMap((one, at) =>
    sameRules(one, place) && givesLonghand(one.property, longhand, flow)
      ? [at]
      : []
  );
  const important = there.some((at) => list[at]?.important);
  const last = there
    .filter((at) => Boolean(list[at]?.important) === important)
    .at(-1);
  if (last === undefined) {
    return "none";
  }
  const valued = there.filter((at) => list[at]?.value === place.value);
  return valued.length > 0 && !valued.includes(last) ? "otherwise" : last;
}

/**
 * Whether the page's winning rule is class `candidate`'s own: Tailwind
 * prints a declaration of the longhand for it under the winner's style
 * rules and group rules. A rule that names the class among others but that
 * the project writes itself (`.ink-accent:where(.lift-ink)` in a
 * stylesheet) is not.
 */
export const printsWinner = (
  tw: Tailwind,
  parse: CssParse,
  candidate: string,
  winner: RuleWinner,
  asked: Pick<Ask, "flow" | "longhand">
): boolean =>
  winnerIn(printed(tw, parse, candidate) ?? [], winner, asked) !== "none";

/** A chain of style rules past class `name`'s own, as its body writes them: the class made `&`, and a bare `&` left out. */
export function pastClass(chain: readonly string[], name: string): string[] {
  const [head, ...rest] = chain;
  const own = head && (classAs(head, name, "&") ?? head);
  return own === undefined || own === "&" ? rest : [own, ...rest];
}

/** A place made relative to the own rule of `name`, a utility's class ({@link pastClass}). */
const relativeTo =
  (name: string) =>
  (one: Placed): Placed => ({ ...one, chain: pastClass(one.chain, name) });

interface Ask {
  entry: string;
  /** The flow of the element, by which a logical name gives the longhand. */
  flow: Flow;
  longhand: string;
  parse: CssParse;
  token: string;
  tw: Tailwind;
  winner: RuleWinner;
}

/**
 * The declaration in a project utility's body that the page's winner came
 * from, for class `token` on the element; a refusal naming why when it
 * can't be told.
 */
export const utilitySetter = Effect.fnUntraced(function* (
  ask: Ask
): Effect.fn.Return<UtilitySetter | UtilityRefusal> {
  const { parse, tw, token, entry } = ask;
  const utility = utilityName(token);
  const utilities = yield* Effect.sync(() => utilitiesOf(parse, entry));
  if (!utilities.exact.has(utility)) {
    return { kind: "functional", utility };
  }
  // The winner among the declarations Tailwind prints for the class as the element carries it (its variants with it).
  const asCarried = printed(tw, parse, token) ?? [];
  const index = winnerIn(asCarried, ask.winner, ask);
  if (typeof index === "string") {
    const why =
      index === "none"
        ? "Tailwind prints no declaration of it at the winner's place"
        : "the page's value is another declaration's at the winner's place";
    return { kind: "unmatched", utility, why };
  }
  return yield* Effect.sync(() =>
    inUtility(ask, utilities, token, asCarried, index, [utility], 0)
  );
});

/**
 * Declaration `nth` of those Tailwind prints for class `token` (`carried`),
 * a project utility's under any variants, in that utility's own body:
 * variants wrap every declaration of a class alike, and one that makes
 * several rules (`not-hover:`) prints them whole in each, a rule after
 * another.
 */
function inUtility(
  ask: Ask,
  utilities: Utilities,
  token: string,
  carried: readonly Placed[],
  nth: number,
  through: string[],
  depth: number
): UtilitySetter | UtilityRefusal {
  const utility = utilityName(token);
  const alone = classOf(ask.tw, "", utility);
  const plain =
    token === alone ? carried : (printed(ask.tw, ask.parse, alone) ?? []);
  const target =
    carried.length % plain.length === 0 ? plain[nth % plain.length] : undefined;
  return target
    ? inBody(
        ask,
        utilities,
        utility,
        relativeTo(alone)(target),
        plain,
        through,
        depth
      )
    : {
        kind: "unmatched",
        utility,
        why: `\`${token}\` prints otherwise than \`${alone}\``,
      };
}

/** Every declaration a stylesheet's style rules give, by the selector each one's rules make together. */
type SheetBodies = ReadonlyMap<string, readonly Candidate[]>;

/** Each stylesheet's bodies read, by its parse (kept while its modified time holds) and the design system that prints its `@apply`ed classes. */
const sheetBodies = new WeakMap<CssNode, WeakMap<Tailwind, SheetBodies>>();

/** What a stylesheet's style rules give, `@apply`ed classes as Tailwind prints them, each with its rules and group rules but its layer (a condition the page doesn't name); read once per version of the sheet, by selector: a pick asks of every side of every property it reads. */
function sheetCandidates(
  tw: Tailwind,
  parse: CssParse,
  file: string
): SheetBodies {
  const { root, text } = sheetAt(parse, file);
  const byTw = sheetBodies.get(root) ?? new WeakMap<Tailwind, SheetBodies>();
  sheetBodies.set(root, byTw);
  const kept = byTw.get(tw);
  if (kept) {
    return kept;
  }
  const candidates: Candidate[] = [];
  candidatesOf(
    tw,
    parse,
    root.nodes ?? [],
    text,
    { chain: [], groups: [] },
    candidates
  );
  const read = Map.groupBy(
    candidates.map((one) => ({
      ...one,
      groups: one.groups.filter((group) => !LAYER.test(group)),
    })),
    ({ chain }) => wholeSelector(chain)
  );
  byTw.set(tw, read);
  return read;
}

/**
 * The class an `@apply` lists in a style rule the project writes in its
 * stylesheets (`body { @apply text-tx; }`), read as a utility's body is:
 * every rule's own body (its declarations, and each `@apply`ed class as
 * Tailwind prints it where the `@apply` stands), the page's winner matched
 * among them by its style rules, group rules and longhand, the last of the
 * highest importance winning as the cascade has it, and an `@apply`ed
 * project utility followed into its own body. Null where no `@apply` there
 * gives the winner (a declaration written in the rule is css-source's).
 */
export const ruleBodySetter = Effect.fnUntraced(function* (
  ask: Omit<Ask, "token">
): Effect.fn.Return<UtilitySetter | UtilityRefusal | null> {
  const { parse, tw, entry, flow, longhand } = ask;
  const place = winnerPlaced(ask.winner);
  const utilities = yield* Effect.sync(() => utilitiesOf(parse, entry));
  const selector = wholeSelector(place.chain);
  const there: { body: readonly Candidate[]; file: string; one: Candidate }[] =
    [];
  for (const file of sheetOrder(entry)) {
    const bodies = yield* Effect.sync(() => sheetCandidates(tw, parse, file));
    const body = bodies.get(selector) ?? [];
    for (const one of body) {
      if (
        givesLonghand(one.property, longhand, flow) &&
        sameRules(one, place)
      ) {
        there.push({ body, file, one });
      }
    }
  }
  const important = there.some(({ one }) => one.important);
  const last = there.filter(({ one }) => one.important === important).at(-1);
  if (last?.one.kind !== "applied") {
    return null;
  }
  return appliedSetter(
    { ...ask, token: last.one.applied.name },
    utilities,
    last.one,
    // At its place as the file nests it, which the page's build may have taken out.
    { ...place, chain: last.one.chain, groups: last.one.groups },
    last.body,
    last.file,
    [],
    0
  );
});

type Applied = Extract<Candidate, { kind: "applied" }>;

/**
 * The classes a body gives where it applies `one`, itself among them: those
 * its `@apply` lists, which Tailwind orders as it does an element's, and
 * those a later `@apply` at the same place lists, which stand after it. One
 * before it is written over whatever it sets.
 */
const heldBeside = (body: readonly Candidate[], one: Applied): string[] => [
  ...new Set(
    body.flatMap((each) =>
      each.kind === "applied" &&
      each.at.apply >= one.at.apply &&
      wholeSelector(each.at.chain) === wholeSelector(one.at.chain) &&
      each.at.groups.join("\0") === one.at.groups.join("\0")
        ? [each.applied.name]
        : []
    )
  ),
];

/** The start of a candidate's text in its stylesheet: an `@apply`ed class's, or a declaration's. */
const startOf = (one: Candidate): number =>
  one.kind === "applied"
    ? one.applied.start
    : (one.node.source?.start?.offset ?? 0);

/** What `body` gives beside `one` in the block that holds it, at the winner's place `target` ({@link Beneath}); a block of the same selector elsewhere is a rule of its own, which the page reads itself. */
function beneathOf(
  body: readonly Candidate[],
  one: Candidate,
  target: Placed,
  block: { end: number; start: number }
): Beneath[] {
  const own = startOf(one);
  return body.flatMap((each) => {
    const start = startOf(each);
    return start !== own &&
      start >= block.start &&
      start < block.end &&
      sameRules(each, target)
      ? [
          {
            name:
              each.kind === "applied"
                ? each.applied.name
                : `${each.property}: ${each.value}`,
            property: each.property,
            start,
          },
        ]
      : [];
  });
}

/** The declaration at `target` (relative to the utility's own rule) in `utility`'s body; following an `@apply`ed project utility into its own body. */
function inBody(
  ask: Ask,
  utilities: Utilities,
  utility: string,
  target: Placed,
  printedPlain: readonly Placed[],
  through: string[],
  depth: number
): UtilitySetter | UtilityRefusal {
  const { parse, tw } = ask;
  const own = utilities.exact.get(utility);
  if (!own || depth > UTILITY_DEPTH) {
    return {
      kind: "unmatched",
      utility,
      why: `\`@utility ${utility}\` isn't in the project's stylesheets`,
    };
  }
  const candidates: Candidate[] = [];
  candidatesOf(
    tw,
    parse,
    own.node.nodes ?? [],
    own.text,
    { chain: [], groups: [] },
    candidates
  );
  const atTarget = candidates.filter((each) => samePlace(each, target));
  const printedThere = printedPlain
    .map(relativeTo(classOf(tw, "", utility)))
    .filter((each) => samePlace(each, target));
  // Tailwind's own print is the check: the body as read must give as many declarations there as Tailwind prints.
  if (atTarget.length !== printedThere.length) {
    return {
      kind: "unmatched",
      utility,
      why: `its body as read gives ${atTarget.length} declarations at the winner's place where Tailwind prints ${printedThere.length}`,
    };
  }
  // One there: it. Several: the one with the printed value (an applied class prints as it does in the utility).
  const valued = atTarget.filter((each) => each.value === target.value);
  const found = atTarget.length > 1 ? valued : atTarget;
  const [one] = found;
  if (!one || found.length > 1) {
    return {
      kind: "several",
      utility,
      candidates: (found.length > 0 ? found : atTarget).map((each) => ({
        file: own.file,
        start: startOf(each),
      })),
    };
  }
  if (one.kind === "applied") {
    return appliedSetter(
      ask,
      utilities,
      one,
      target,
      candidates,
      own.file,
      through,
      depth
    );
  }
  // Its block's other declarations go with it: a Remove deletes each that gives the side (css-source's `others`).
  const applied = candidates.filter((each) => each.kind === "applied");
  return {
    ...declarationSetter(own.file, own.text, utility, one, through),
    under: beneathOf(applied, one, target, blockRound(own.text, one.node)),
  };
}

/** A class `body` applies: the setter, unless it is itself a project utility, whose own body is read in turn. */
function appliedSetter(
  ask: Ask,
  utilities: Utilities,
  one: Applied,
  target: Placed,
  body: readonly Candidate[],
  file: string,
  through: string[],
  depth: number
): UtilitySetter | UtilityRefusal {
  const name = utilityName(one.applied.name);
  if (!utilities.exact.has(name)) {
    return {
      kind: "applied",
      applied: one.applied,
      beside: heldBeside(body, one),
      block: one.at.block,
      file,
      place: { chain: target.chain, groups: target.groups },
      through,
      under: beneathOf(body, one, target, one.at.block),
      within: one.at.groups,
    };
  }
  // The utility brought in whole: its own body holds the declaration.
  return inUtility(
    ask,
    utilities,
    one.applied.name,
    printed(ask.tw, ask.parse, one.applied.name) ?? [],
    one.nth,
    [...through, name],
    depth + 1
  );
}

/** A declaration written in the body, as css-source finds a rule's declaration (every rule edit goes through it). */
function declarationSetter(
  file: string,
  text: string,
  utility: string,
  one: Extract<Candidate, { kind: "declaration" }>,
  through: string[]
): Omit<Extract<UtilitySetter, { kind: "declaration" }>, "under"> {
  const found = foundAt(file, text, 0, one.node, {
    chain: one.chain,
    conditions: [`@utility ${utility}`, ...one.groups],
  });
  return { kind: "declaration", file, found, through };
}
