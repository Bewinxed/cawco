/**
 * The surface ladder's rules written in for the pieces that step, where a
 * stylesheet built on the house's design layer enters its build: the
 * dashboard's app.css (its vite/app-css.ts, `appCssRewritten`) and the
 * decision host's host.css (hub decision-host.ts). A module of its own with
 * no relative imports, so the dashboard's Vite config loads it under Node as
 * written; PostCSS is loaded on the first sheet, so the standalone binary
 * never loads it.
 *
 * A piece that steps (theme.css `lift`, `recess`, `surface`, …, each by
 * `steps-up`, `steps-down` or `steps-float`, which mark its rule with
 * `--ladder-next`) takes its rung itself, by a style query on its parent's
 * `--level`, and everything inside it inherits that rung
 * (apps/dashboard/scripts/tokens.ts writes the rules, tokens.css). Each
 * rule names the pieces that step with a stand-in selector, and this
 * writes in for it every selector whose rule steps, read from the sheet
 * itself, so a new recipe or a variant of one (`aria-expanded:lift`) is
 * keyed with no list to keep:
 * - `.ladder-steppers`: each piece that steps, its selector keyed to its
 *   own subject (a class, an attribute, a tag), so a rung's rule is tried on
 *   the elements that carry it and never on every element. A rule whose
 *   subject is every element cost each style pass of the session screen
 *   twice what the ladder's values do (WebKit tries a rule's container
 *   query before its selector, `ElementRuleCollector`).
 * - `.ladder-stepper-parts`: a stepping piece's `::before` and `::after`,
 *   and a recipe drawn on a `::before` (`before:lift`), which take the
 *   values their element draws with.
 *
 * A piece that steps stands on its parent's rung, and every read of a
 * rung's value by a rule (`var(--ground-up)`, `var(--color-ui)`) means the
 * rung where the element it styles stands; on the piece that steps it
 * declares the next rung for what stands inside it. So each read is written
 * `var(--from-<name>, var(--<name>))`: the piece, and the parts drawn on
 * it, declare `--from-<name>` (the rung it stands on, never inherited) and
 * read it, and every other element has none and reads its own. What a rule
 * draws on a piece that steps is what it drew before the piece took its own
 * rung, the utilities written beside its recipe included
 * (`lift in-variant-flat:bg-ui`).
 *
 * Each rule that steps takes its step's values (tokens.css
 * `.ladder-step-up`, `-down`, `-float`: the rung it takes under the rung's
 * own names) where it stands, so where two steps meet on one element the
 * one the cascade picks is the one that steps it. A stepping rule on a part
 * (`.before\:lift::before`) takes none: a part holds nothing, and what its
 * element steps to is the element's.
 *
 * Throws where it cannot do this: no rung names registered (`--from-*`), no
 * stand-in or step's values, no rule that steps, a rule that steps whose subject it cannot
 * key, a rule that steps both an element and a part, or a read of a rung's
 * name it has no `--from-` for.
 */
import type { AtRule, ChildNode, Rule } from "postcss";

/** Where a ladder rung's values are declared again, by what holds them. */
const FROM = "--from-";
const NEXT = /^--next-(?:up|down|float)-/u;
const MARK = "--ladder-next";
const STEPS = new Set(["up", "down", "float"]);
/** The stand-in selectors tokens.css writes its rules on. */
const STEPPERS = ".ladder-steppers";
const PARTS = ".ladder-stepper-parts";
/** A step's values, by its name. */
const STEP_VALUES = /^\.ladder-step-(up|down|float)$/u;
/** The rung's names a style query matches, read by no `var()`. */
const QUERIED = new Set(["--level", "--sink"]);
const PSEUDO_ELEMENT =
  /^(?:::[\w-]+|:(?:before|after|first-line|first-letter))$/u;
const VAR = /var\(\s*(--[\w-]+)/gu;

type Parser = typeof import("postcss-selector-parser");
type Selector = import("postcss-selector-parser").Selector;
type SelectorNode = Selector["nodes"][number];

/** The rule a rule stands nested in, past any at-rule between them; none at the sheet's top. */
function ruleAround(rule: Rule): Rule | undefined {
  for (let up = rule.parent; up; up = up.parent) {
    if (up.type === "rule") {
      return up as Rule;
    }
    if (up.type !== "atrule") {
      return undefined;
    }
  }
  return undefined;
}

/** Each selector a rule's own selectors stand for, its nesting (`&`) resolved up through the rules that hold it. */
function resolved(rule: Rule, parser: Parser): string[] {
  const holder = ruleAround(rule);
  if (!holder) {
    return rule.selectors;
  }
  const outer = resolved(holder, parser);
  return rule.selectors.flatMap((own) =>
    outer.map((around) => {
      const single = parser().astSync(around).nodes.length === 1;
      const stand = single ? around : `:is(${around})`;
      return own.includes("&") ? own.replaceAll("&", stand) : `${stand} ${own}`;
    })
  );
}

/** A selector's last compound: what it styles. */
function subjectOf(selector: Selector): SelectorNode[] {
  const { nodes } = selector;
  let at = nodes.length;
  while (at > 0 && nodes[at - 1]?.type !== "combinator") {
    at -= 1;
  }
  return nodes.slice(at);
}

const keys = (compound: SelectorNode[]) =>
  compound.some(
    (node) =>
      node.type === "class" ||
      node.type === "id" ||
      node.type === "tag" ||
      node.type === "attribute"
  );

/** The first `:where()` or `:is()` of one compound in `selector`'s subject written out in its place; whether there was one. */
function unwrapOne(selector: Selector): boolean {
  for (const node of subjectOf(selector)) {
    const inner = node.type === "pseudo" ? node.nodes[0] : undefined;
    if (
      node.type === "pseudo" &&
      (node.value === ":where" || node.value === ":is") &&
      node.nodes.length === 1 &&
      inner?.nodes.every((part) => part.type !== "combinator")
    ) {
      node.replaceWith(...inner.nodes.map((part) => part.clone()));
      return true;
    }
  }
  return false;
}

/**
 * `selector` keyed to its subject: a subject that names its element only
 * inside a `:where()` or `:is()` of one compound has that compound written
 * out, one at a time, as Tailwind nests them (`:is(:where(pre):not(…))`,
 * its variant around the typography plugin's own). The rules here declare
 * only the ladder's names, which nothing else declares, so a selector's
 * weight changes nothing. Throws for a subject with nothing to key it to.
 */
function keyed(selector: string, parser: Parser): string {
  return parser((root) => {
    for (const one of root.nodes) {
      while (!keys(subjectOf(one)) && unwrapOne(one)) {
        // Unwrapped one more.
      }
      if (!keys(subjectOf(one))) {
        throw new Error(
          `the surface ladder cannot key a rule that steps to the element it styles: ${selector}`
        );
      }
    }
  }).processSync(selector);
}

/** Whether `selector` styles a pseudo-element (its subject names one). */
function onPart(selector: string, parser: Parser): boolean {
  const [one] = parser().astSync(selector).nodes;
  return one
    ? subjectOf(one).some(
        (node) => node.type === "pseudo" && PSEUDO_ELEMENT.test(node.value)
      )
    : false;
}

/** The index of the `)` that closes the `(` at `open`. */
function closing(value: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let at = open; at < value.length; at += 1) {
    const char = value[at];
    if (quote) {
      if (char === "\\") {
        at += 1;
      } else if (char === quote) {
        quote = "";
      }
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  return -1;
}

/** `value` with each read of a name in `from` written to read its `--from-` first; how many. */
function readFrom(
  value: string,
  from: ReadonlySet<string>
): { reads: number; value: string } {
  const starts = [...value.matchAll(VAR)]
    .filter((match) => from.has(match[1] ?? ""))
    .map((match) => ({ at: match.index, name: match[1] ?? "" }))
    .reverse();
  let out = value;
  for (const { at, name } of starts) {
    const end = closing(out, at + 3);
    if (end === -1) {
      throw new Error(`an unclosed var() in a declaration: ${value}`);
    }
    out = `${out.slice(0, at)}var(${FROM}${name.slice(2)}, ${out.slice(at, end + 1)})${out.slice(end + 1)}`;
  }
  return { reads: starts.length, value: out };
}

/** `css` with the ladder's rules keyed to the rules that step, and every read of a rung's name read where its element stands. */
export async function ladderStepsKeyed(
  css: string,
  from: string
): Promise<{ css: string; reads: number; steppers: number }> {
  const [{ default: postcss }, { default: parser }] = await Promise.all([
    import("postcss"),
    import("postcss-selector-parser"),
  ]);
  const root = postcss.parse(css, { from });

  const named = new Set<string>();
  root.walkAtRules("property", (rule: AtRule) => {
    if (rule.params.startsWith(FROM)) {
      named.add(`--${rule.params.trim().slice(FROM.length)}`);
    }
  });
  if (named.size === 0) {
    throw new Error(
      `no @property ${FROM}* was found in ${from}: the surface ladder's names are registered in tokens.css (apps/dashboard/scripts/tokens.ts)`
    );
  }
  const ladderProp = (prop: string) =>
    named.has(prop) ||
    QUERIED.has(prop) ||
    prop === MARK ||
    prop.startsWith(FROM) ||
    NEXT.test(prop);

  const standIns = { [PARTS]: [] as Rule[], [STEPPERS]: [] as Rule[] };
  const values = new Map<string, ChildNode[]>();
  root.walkRules((rule) => {
    const step = STEP_VALUES.exec(rule.selector)?.[1];
    if (step) {
      values.set(
        step,
        rule.nodes.map((node) => node.clone())
      );
      rule.remove();
    } else if (rule.selector === STEPPERS || rule.selector === PARTS) {
      standIns[rule.selector].push(rule);
    }
  });
  if (
    standIns[STEPPERS].length === 0 ||
    standIns[PARTS].length === 0 ||
    values.size !== STEPS.size
  ) {
    throw new Error(
      `no ${STEPPERS}, ${PARTS} or .ladder-step-<up|down|float> rule was found in ${from}: tokens.css writes the ladder's rules on them`
    );
  }

  const elements = new Set<string>();
  const parts = new Set<string>();
  root.walkDecls(MARK, (decl) => {
    const rule = decl.parent;
    const step = decl.value.trim();
    if (rule?.type !== "rule" || !STEPS.has(step)) {
      return;
    }
    const selectors = resolved(rule as Rule, parser);
    const onParts = selectors.map((one) => onPart(one, parser));
    if (onParts.some(Boolean) !== onParts.every(Boolean)) {
      throw new Error(
        `a rule that steps both an element and a part of one: ${selectors.join(", ")}`
      );
    }
    if (onParts.every(Boolean)) {
      // A part holds nothing: it keeps its paint and takes no rung.
      for (const one of selectors) {
        parts.add(keyed(one, parser));
      }
    } else {
      decl.after((values.get(step) ?? []).map((node) => node.clone()));
      for (const one of selectors) {
        elements.add(keyed(one, parser));
      }
    }
  });
  if (elements.size === 0) {
    throw new Error(
      `no rule that steps (${MARK}: up, down or float) was found in ${from}: theme.css's recipes step by steps-up, steps-down and steps-float`
    );
  }
  for (const rule of standIns[STEPPERS]) {
    rule.selectors = [...elements];
  }
  for (const rule of standIns[PARTS]) {
    rule.selectors = [
      ...parts,
      ...[...elements].flatMap((one) => [`${one}::before`, `${one}::after`]),
    ];
  }

  let reads = 0;
  root.walkDecls((decl) => {
    if (ladderProp(decl.prop)) {
      return;
    }
    for (const match of decl.value.matchAll(VAR)) {
      if (QUERIED.has(match[1] ?? "")) {
        throw new Error(
          `${match[1]} is the surface ladder's to match by a style query, never to read: ${decl.toString()}`
        );
      }
    }
    const written = readFrom(decl.value, named);
    if (written.reads > 0) {
      decl.value = written.value;
      reads += written.reads;
    }
  });
  return { css: root.toString(), reads, steppers: elements.size + parts.size };
}
