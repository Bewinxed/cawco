// biome-ignore-all lint/performance/useTopLevelRegex: a one-shot codemod, run by hand, never on a hot path.
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: a one-shot codemod that walks a file's markup in one pass; run by hand.
// biome-ignore-all lint/style/noNestedTernary: a one-shot codemod, run by hand; its branches read as the cases they are.
// biome-ignore-all lint/style/useDestructuring: a one-shot codemod, run by hand.
/**
 * `bun scripts/codemods/lengths-to-tokens.ts [--dry]`: every length a
 * component worked out for itself takes a token (house/no-arbitrary-length,
 * house/no-style-sums; the owner, 2026-12-09: "you're still handrolling
 * tokens, unacceptable"; on the method, "codemod"). A sum is where a
 * variable is set (`style:--w="calc(var(--spacing) * 24)"`) and a utility
 * reads it (`w-(--w)`): the codemod rewrites the reader from what the
 * definition says, and drops the definition once nothing reads it.
 *
 * A reader's variable, by what sets it:
 *
 * 1. One the component writes from script at run time, measured (a
 *    ResizeObserver, a computed position, a value the script works out):
 *    named, variable by variable, in scripts/lint/design/measured.mjs, which
 *    the rules read; the codemod leaves it and its sums standing.
 * 2. A value the component sets as text, one number of pixels at every
 *    width and pointer (scripts/codemods/lib/css-length.ts):
 *    - on a rhythm utility (padding, margin, gap, space) the rhythm step,
 *      snapped to the nearest, a tie to the larger (the owner's "8px
 *      everywhere" on the field glyph), every snap printed;
 *    - on any other the number scale (DESIGN.md: "A size only one component
 *      needs is written in that component on Tailwind's number scale").
 * 3. One theme token alone (`var(--spacing-control-md)`): its utility.
 * 4. A value that varies (a share of the box or the screen, a font's unit,
 *    a token declared again under a query, a safe area): named once in
 *    theme.css's `@theme inline` (each utility inlines it, so it resolves
 *    where it is read, as the variable did), under the name the code gave it.
 * 5. A variable another component, a stylesheet or the theme sets (a part's
 *    slot: `--mark-size`, `--x-room`, `--sheet-room`): named once in
 *    theme.css's `@theme inline` as itself, so its utility reads it where it
 *    stands.
 * 6. A value a script picks between tokens, or a sum over a value it
 *    measures but does not list: left, with its reason, for a person.
 *
 * Variants stay on the class they came with. Safe to run twice.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MEASURED } from "../lint/design/measured.mjs";
import {
  aliases,
  holdsAtRoot,
  isThemeVariable,
  lengthOf,
} from "./lib/css-length";
import {
  classes,
  DASHBOARD,
  dashboardFiles,
  dry,
  Edits,
  handRolled,
  lineAt,
  model as lint,
  modelOf,
  rawValues,
  read,
  shadcn,
  sitesOf,
  split,
  Tally,
  tailwind,
} from "./lib/lint-sites";

const KIT = "src/lib/components/ui/";
const COMPONENTS = "src/lib/cawco/";

/** The rhythm steps, px to name. */
const STEPS: [number, string][] = [
  [4, "space-1"],
  [8, "space-2"],
  [12, "space-3"],
  [16, "space-4"],
  [24, "space-6"],
  [32, "space-8"],
];

/** A utility that sets rhythm (DESIGN.md: "rhythm `p/m/gap/space` stays on `space-*`"). */
const RHYTHM =
  /^-?(?:p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy]|scroll-[mp][xytrblse]?)$/u;
/** A utility that takes a negative (`-mt-2`, `-top-1`, `-translate-x-3`). */
const NEGATES =
  /^(?:m[xytrblse]?|ms|me|mbs|mbe|inset(?:-[xy])?|inset-bs|inset-be|top|right|bottom|left|start|end|translate(?:-[xyz])?|space-[xy]|scroll-m[xytrblse]?|indent)$/u;
/** A utility whose length is a radius. */
const RADIUS = /^rounded(?:-[a-z]+)?$/u;
/** A utility that reads the spacing namespace (`w-24`, `ps-row-text`). */
const SPACING_UTILITY =
  /^(?:w|h|size|min-w|max-w|min-h|max-h|inline|block|min-inline|max-inline|min-block|max-block|p[xytrblse]?|ps|pe|pbs|pbe|m[xytrblse]?|ms|me|mbs|mbe|gap(?:-[xy])?|space-[xy]|inset(?:-[xy])?|inset-bs|inset-be|top|right|bottom|left|start|end|translate(?:-[xyz])?|basis|indent|scroll-[mp][xytrblse]?)$/u;

/** A var read: `w-(--x)`, `-mt-(--x)`. */
const READ = /^(-?)([\w-]+?)-\((--[\w-]+)(?:,.*)?\)$/u;

/** Names too plain to stand in the theme alone: they take their component's name before them. */
const PLAIN = new Set([
  "w",
  "h",
  "top",
  "pad",
  "gap",
  "size",
  "max-w",
  "min-w",
  "item",
  "shape",
  "end",
  "side",
  "ps",
  "f",
  "row",
  "hang",
  "indent",
  "basis",
  "radius",
  "reach",
  "keep",
  "at",
  "from",
  "fill-w",
]);

/** A component's name in kebab case, from its file. */
const componentName = (file: string) =>
  (file.split("/").pop() ?? "")
    .replace(/\.(?:svelte|ts)$/u, "")
    .replace(/[-.]frame$|-frame$/u, "")
    .replace(/([a-z0-9])([A-Z])/gu, "$1-$2")
    .toLowerCase()
    .replace(/[^a-z0-9-]/gu, "-");

/** A definition of a variable in a component: where it is written and what it says. */
interface Definition {
  /** The attribute (or class) it is written in. */
  attribute: { start: number; end: number };
  /** The const it reads its text through, to drop once nothing reads it. */
  constName?: string;
  /** The attribute's tag (its element node), when on one. */
  element: unknown;
  /** The range to drop when nothing reads it. */
  end: number;
  kind: "directive" | "style" | "class";
  /** A prop the component hands on to what stands in it (a slot). */
  prop?: boolean;
  start: number;
  /** Its value as text, or null where script writes it. */
  value: string | null;
  variable: string;
  /** Why the value cannot be read as text. */
  why?: string;
}

/** Whether a name is a prop the component destructures from `$props()`. */
function isProp(m: unknown, node: Record<string, unknown> | null): boolean {
  const n = classes.unwrap(node) as Record<string, unknown> | null;
  if (!n) {
    return false;
  }
  if (n.type === "LogicalExpression") {
    return isProp(m, n.left as Record<string, unknown>);
  }
  if (n.type !== "Identifier") {
    return false;
  }
  const d = lint.bindingAt(m, n.name, n.start)?.declarator;
  return Boolean(
    d &&
    d.id?.type === "ObjectPattern" &&
    classes.calleeName(classes.unwrap(d.init) ?? {}) === "$props"
  );
}

/** Each variable a file sets, as Svelte reads its markup. */
function definitionsOf(file: string): Definition[] {
  const m = modelOf(file);
  const out: Definition[] = [];
  lint.eachNode(m, (node: Record<string, unknown>) => {
    const attributes = (node.attributes ?? []) as Record<string, unknown>[];
    for (const a of attributes) {
      if (a.type === "StyleDirective" && String(a.name).startsWith("--")) {
        const value = a.value;
        let text: string | null = null;
        let why: string | undefined;
        let prop = false;
        let constName: string | undefined;
        if (Array.isArray(value)) {
          if (value.every((p) => p.type === "Text")) {
            text = value.map((p) => p.raw).join("");
          } else {
            why = "written with an expression in its text";
          }
        } else if (value === true) {
          why = "a shorthand of a script value";
        } else {
          const expr = (value as { expression: unknown }).expression;
          text = constantText(m, expr);
          if (text === null) {
            why = "written from script";
          }
          prop = text === null && isProp(m, expr as Record<string, unknown>);
          const id = classes.unwrap(expr) as Record<string, unknown> | null;
          constName =
            text !== null && id?.type === "Identifier"
              ? String(id.name)
              : undefined;
        }
        out.push({
          attribute: { start: a.start as number, end: a.end as number },
          element: node,
          start: a.start as number,
          end: a.end as number,
          kind: "directive",
          variable: String(a.name),
          value: text,
          why,
          prop,
          constName,
        });
      } else if (a.type === "Attribute" && a.name === "style") {
        const parts = Array.isArray(a.value)
          ? (a.value as Record<string, unknown>[])
          : a.value && a.value !== true
            ? [a.value as Record<string, unknown>]
            : [];
        for (const part of parts) {
          if (part.type !== "Text") {
            // A style built in script: each variable it names is set there.
            const src = m.text.slice(part.start as number, part.end as number);
            for (const d of src.matchAll(/(--[\w-]+)\s*:/gu)) {
              out.push({
                attribute: { start: a.start as number, end: a.end as number },
                element: node,
                start: part.start as number,
                end: part.end as number,
                kind: "style",
                variable: d[1] as string,
                value: null,
                why: "written with an expression in its text",
              });
            }
            continue;
          }
          const raw = String(part.raw);
          const from = part.start as number;
          for (const d of raw.matchAll(/(--[\w-]+)\s*:\s*([^;]*)(;|$)/gu)) {
            const tail = raw.slice((d.index ?? 0) + d[0].length);
            const open = d[3] === "" && parts.at(-1) !== part;
            out.push({
              attribute: { start: a.start as number, end: a.end as number },
              element: node,
              start: from + (d.index ?? 0),
              end: from + (d.index ?? 0) + d[0].length,
              kind: "style",
              variable: d[1] as string,
              value: open ? null : (d[2] as string).trim(),
              why: open ? "written with an expression in its text" : undefined,
            });
            if (tail.length === 0) {
              break;
            }
          }
        }
      }
    }
  });
  for (const site of sitesOf(file)) {
    for (const entry of site.entries) {
      const { base, variants } = split(entry.name);
      const d = /^\[(--[\w-]+):(.+)\]$/u.exec(base);
      if (d) {
        // Its value as Tailwind writes it: spaces round its operators.
        const written = tailwind
          .declarationsOf(base)
          .find((x: { property: string }) => x.property === d[1]);
        out.push({
          attribute: { start: entry.start, end: entry.end },
          element: site.tag,
          start: entry.start,
          end: entry.end,
          kind: "class",
          variable: d[1] as string,
          value:
            variants.length > 0
              ? null
              : String(written?.value ?? (d[2] as string).replace(/_/gu, " ")),
          why: variants.length > 0 ? "set under a variant" : undefined,
        });
      }
    }
  }
  return out;
}

/** A module's `export const name = …` initialiser. */
function exportedConst(file: string, name: string): unknown {
  for (const statement of lint.parseScript(readFileSync(file, "utf8")).body) {
    const declaration =
      statement.type === "ExportNamedDeclaration"
        ? statement.declaration
        : null;
    if (
      declaration?.type === "VariableDeclaration" &&
      declaration.kind === "const"
    ) {
      for (const d of declaration.declarations) {
        if (d.id.type === "Identifier" && d.id.name === name && d.init) {
          return d.init;
        }
      }
    }
  }
  return null;
}

/** A value's text when script writes it as a constant: a string, a const that holds one, here or exported by a module it imports. */
function constantText(m: unknown, node: unknown, depth = 0): string | null {
  const n = classes.unwrap(node) as Record<string, unknown> | null;
  if (!n || depth > 6) {
    return null;
  }
  if (n.type === "Literal" && typeof n.value === "string") {
    return n.value;
  }
  if (
    n.type === "TemplateLiteral" &&
    (n.expressions as unknown[]).length === 0
  ) {
    return (n.quasis as { value: { cooked: string } }[])
      .map((q) => q.value.cooked)
      .join("");
  }
  if (n.type === "Identifier") {
    const b = lint.bindingAt(m, n.name, n.start);
    if (b?.kind === "const" && b.init) {
      return constantText(m, b.init, depth + 1);
    }
    if (b?.kind === "import") {
      let file: string | null = null;
      try {
        file = classes.moduleFile(b.source, (m as { file: string }).file);
      } catch {
        file = null;
      }
      const init = file ? exportedConst(file, b.imported) : null;
      return init && file
        ? constantText(lint.modelOf(file), init, depth + 1)
        : null;
    }
  }
  return null;
}

/** The theme's `@theme inline` additions, by token name. */
const additions = new Map<
  string,
  { value: string; readers: Set<string>; block: "inline" | "static" }
>();

/** Declares a token in theme.css's component block, or answers the one already named so. */
function hoist(
  token: string,
  value: string,
  reader: string,
  block: "inline" | "static" = "inline"
): { token: string } | null {
  const known = additions.get(token);
  if (known && known.value !== value) {
    return null;
  }
  // A length written out stays with a person: the theme names steps, it
  // does not launder a literal.
  if (rawValues.rawLengths(value).length > 0 || rawValues.hasRawColor(value)) {
    return null;
  }
  if (!known && isThemeVariable(token)) {
    return null;
  }
  const entry = known ?? { value, readers: new Set<string>(), block };
  if (block === "static") {
    entry.block = "static";
  }
  entry.readers.add(reader);
  additions.set(token, entry);
  return { token };
}

/** The pixels a step name stands for. */
const snapStep = (px: number): { step: string; snapped: boolean } => {
  const abs = Math.abs(px);
  let best = STEPS[0] as [number, string];
  for (const s of STEPS) {
    const d = Math.abs(s[0] - abs);
    const bd = Math.abs(best[0] - abs);
    if (d < bd || (d === bd && s[0] > best[0])) {
      best = s;
    }
  }
  return { step: best[1], snapped: best[0] !== abs };
};

/** A number-scale value: pixels over --spacing, as Tailwind writes it. */
const scale = (px: number) => {
  const n = Math.abs(px) / 4;
  return Number.isInteger(n * 4) ? String(n) : null;
};

const tally = new Tally();
const snaps: string[] = [];
const edits = new Edits();
/** Definitions read by a rewritten reader, to drop once nothing reads them. */
const spent = new Map<string, Set<string>>();

/** Each dashboard source and stylesheet but the theme's, to ask who else sets a variable. */
const setters = [
  ...dashboardFiles(),
  "src/design.css",
  "src/app.css",
  "src/edge-fade.css",
].map((f) => [f, read(f)] as const);

/** A kit part's folder as an import names it (`ui/drawer/`). */
const kitFolder = (file: string) =>
  file.startsWith(KIT) ? `ui/${file.slice(KIT.length).split("/")[0]}/` : null;

/**
 * Whether a file that reaches a kit part sets a variable it reads: a caller
 * that mounts the part (its style, a class it hands in) or a recipe the part
 * imports (a tab track's `--shape`). Such a variable is a slot, the setter's
 * value winning where it stands (a drawer's `--drawer-max-height`), so its
 * reader keeps reading it.
 */
const setsElsewhere = (variable: string, file: string) => {
  const set = new RegExp(
    `(?:style:${variable}=|\\[${variable}:|[\\s;"'{]${variable}\\s*:)`,
    "u"
  );
  const folder = kitFolder(file);
  const own = read(file);
  return setters.some(([f, text]) => {
    if (f === file || !set.test(text)) {
      return false;
    }
    const theirs = kitFolder(f);
    return (
      (folder !== null && text.includes(folder)) ||
      (theirs !== null && theirs !== folder && own.includes(theirs))
    );
  });
};

const scoped = (file: string) =>
  file.startsWith(KIT) || file.startsWith(COMPONENTS);

for (const file of dashboardFiles().filter(scoped)) {
  const m = modelOf(file);
  const text = read(file);
  const measured = new Set<string>(MEASURED[file] ?? []);
  const found: { start: number; end: number }[] = handRolled.arbitraryLengths(
    m,
    { kit: file.startsWith(KIT) }
  );
  if (found.length === 0) {
    continue;
  }
  const defs = definitionsOf(file);
  const at = new Map(found.map((f) => [f.start, f]));
  for (const site of sitesOf(file)) {
    for (const entry of site.entries) {
      if (!at.has(entry.start)) {
        continue;
      }
      const place = `${file}:${lineAt(text, entry.start)} ${entry.name}`;
      const { base, variants } = split(entry.name);
      const r = READ.exec(base);
      if (!r) {
        tally.leave(place, "an arbitrary value written in the kit");
        continue;
      }
      const [, minus, utility = "", variable = ""] = r;
      if (measured.has(variable)) {
        continue;
      }
      if (!(SPACING_UTILITY.test(utility) || RADIUS.test(utility))) {
        tally.leave(place, `${utility} reads no spacing or radius token`);
        continue;
      }
      const isRadius = RADIUS.test(utility);
      const write = (to: string, pattern: string) => {
        tally.count(pattern, to);
        edits.add(file, {
          start: entry.start,
          end: entry.end,
          text: [...variants, to].join(":"),
        });
      };
      const own = defs.filter((d) => d.variable === variable);
      const here = own.filter((d) => d.element && d.element === site.tag);
      const mine = here.length > 0 ? here : own;
      if (mine.length === 0) {
        // Set elsewhere: the theme, a stylesheet, a parent, a library.
        if (/^--(?:kit-anchor|bits|radix|vaul)/u.test(variable)) {
          tally.leave(place, "a library's measured variable: list it");
          continue;
        }
        const slot =
          PLAIN.has(variable.slice(2)) ||
          /^(?:end|toggle-start|kept-w|band-start|hang-width|min-w)$/u.test(
            variable.slice(2)
          )
            ? `${componentName(file)}-${variable.slice(2)}`
            : variable.slice(2);
        const token = variable.startsWith("--spacing-")
          ? variable
          : `--${RADIUS.test(utility) ? "radius" : "spacing"}-${slot}`;
        if (token === variable || isThemeVariable(token)) {
          if (
            token !== variable &&
            !additions.has(token) &&
            !aliases(token, variable)
          ) {
            tally.leave(place, `the theme already names ${token}`);
            continue;
          }
          write(
            `${minus}${utility}-${token.replace(/^--(?:spacing|radius)-/u, "")}`,
            "theme token by its utility"
          );
          continue;
        }
        const h = hoist(token, `var(${variable})`, file);
        if (!h) {
          tally.leave(place, `cannot name ${token}`);
          continue;
        }
        write(
          `${minus}${utility}-${token.replace(/^--(?:spacing|radius)-/u, "")}`,
          "slot named in the theme"
        );
        continue;
      }
      if (
        (file.startsWith(KIT) && setsElsewhere(variable, file)) ||
        mine.every((d) => d.prop)
      ) {
        // A prop the component hands on, or a variable its callers set: a
        // slot, named as itself.
        const token = `--${isRadius ? "radius" : "spacing"}-${variable.slice(2)}`;
        if (!(
          additions.has(token) ||
          aliases(token, variable) ||
          !isThemeVariable(token)
        )) {
          tally.leave(place, `the theme already names ${token}`);
          continue;
        }
        if (!(
          aliases(token, variable) || hoist(token, `var(${variable})`, file)
        )) {
          tally.leave(place, `cannot name ${token}`);
          continue;
        }
        write(
          `${minus}${utility}-${token.replace(/^--(?:spacing|radius)-/u, "")}`,
          `${utility}-(${variable}) = a prop it hands on`
        );
        continue;
      }
      const dynamic = mine.find((d) => d.value === null);
      if (dynamic) {
        tally.leave(place, dynamic.why ?? "written from script");
        continue;
      }
      const values = new Set(mine.map((d) => (d.value ?? "").trim()));
      if (values.size !== 1) {
        tally.leave(place, `set to ${values.size} values in the file`);
        continue;
      }
      const value = [...values][0] as string;
      const localOf = (name: string) => {
        const ds = defs.filter((d) => d.variable === name);
        const vs = new Set(ds.map((d) => d.value));
        return ds.length > 0 && vs.size === 1 && !vs.has(null)
          ? ([...vs][0] as string)
          : null;
      };
      const single = (
        isRadius
          ? /^var\((--radius-[\w-]+)\)$/u
          : /^var\((--spacing-[\w-]+)\)$/u
      ).exec(value);
      const px = lengthOf(value, localOf);
      const pure =
        px !== null && spacingAlone(resolveLocals(value, localOf) ?? value);
      const sign = (n: number) => n < 0 !== (minus === "-");
      const named = () => {
        const name = PLAIN.has(variable.slice(2))
          ? `${componentName(file)}-${variable.slice(2)}`
          : variable.slice(2);
        const token = `--${RADIUS.test(utility) ? "radius" : "spacing"}-${name}`;
        const resolved = resolveLocals(value, localOf);
        if (resolved === null) {
          tally.leave(
            place,
            `reads a value the component writes from script (${value})`
          );
          return false;
        }
        const h = hoist(token, resolved, file);
        if (!h) {
          tally.leave(place, `cannot name ${token} (${resolved})`);
          return false;
        }
        write(
          `${minus}${utility}-${name}`,
          `${utility}-(${variable}) = ${resolved} (varies or relates tokens)`
        );
        return true;
      };
      const keyword = /^(?:none|auto|0%|0)$/u.exec(value);
      if (keyword) {
        const word = value === "0%" ? "0" : value;
        write(`${utility}-${word}`, `${utility}-(${variable}) = ${value}`);
      } else if (
        /(?<![\w.])[+-]\s*[12]px|[12]px\s*[+-]|\(\s*[12]px\s*[+*/]/u.test(value)
      ) {
        tally.leave(
          place,
          `a pixel nudge (DESIGN.md: never ±1px / ±2px): ${value}`
        );
        continue;
      } else if (single) {
        const name = (single[1] as string).replace(
          /^--(?:spacing|radius)-/u,
          ""
        );
        write(
          `${minus}${utility}-${name}`,
          `${utility}-(${variable}) = ${value}`
        );
      } else if (isRadius) {
        if (!named()) {
          continue;
        }
      } else if (px && px.px === 0) {
        write(`${utility}-0`, `${utility}-(${variable}) = 0`);
      } else if (px && RHYTHM.test(utility)) {
        const negative = sign(px.px);
        if (negative && !NEGATES.test(utility)) {
          tally.leave(place, `a negative ${utility} (${px.px}px)`);
          continue;
        }
        const exact = STEPS.find(([p]) => p === Math.abs(px.px));
        if (exact) {
          write(
            `${negative ? "-" : ""}${utility}-${exact[1]}`,
            `${utility}-(${variable}) = ${px.px}px, a step`
          );
        } else if (pure && Math.abs(px.px) <= 32) {
          const { step } = snapStep(px.px);
          snaps.push(`${place}: ${value} = ${px.px}px -> ${step}`);
          write(
            `${negative ? "-" : ""}${utility}-${step}`,
            `${utility}-(${variable}) = ${px.px}px, snapped to a step`
          );
        } else if (!named()) {
          continue;
        }
      } else if (px) {
        const negative = sign(px.px);
        const n = scale(px.px);
        if (negative && !NEGATES.test(utility)) {
          tally.leave(place, `a negative ${utility} (${px.px}px)`);
          continue;
        }
        if (n === null) {
          if (!named()) {
            continue;
          }
        } else {
          write(
            `${negative ? "-" : ""}${utility}-${n}`,
            `${utility}-(${variable}) = ${px.px}px, the number scale`
          );
        }
      } else if (!named()) {
        continue;
      }
      spent.set(file, (spent.get(file) ?? new Set<string>()).add(variable));
    }
  }
}

/** Whether a value is spacing arithmetic alone: `--spacing` and its rhythm steps, and numbers. */
function spacingAlone(value: string) {
  return [...value.matchAll(/var\((--[\w-]+)/gu)].every(
    (m) => m[1] === "--spacing" || /^--spacing-space-\d$/u.test(m[1] as string)
  );
}

/** A value with every variable the component sets as text written in, or null where one is written from script. */
function resolveLocals(
  value: string,
  localOf: (name: string) => string | null,
  depth = 0
): string | null {
  let failed = false;
  const out = value.replace(
    /var\((--[\w-]+)(\s*,[^()]*(?:\([^()]*\)[^()]*)*)?\)/gu,
    (whole, name: string) => {
      if (isThemeVariable(name)) {
        return whole;
      }
      const local = localOf(name);
      if (local === null) {
        if (
          /^--(?:stage-room|side-room|safe-bottom|rail-w|brand-rail)$/u.test(
            name
          )
        ) {
          return whole;
        }
        failed = true;
        return whole;
      }
      const inner = depth < 8 ? resolveLocals(local, localOf, depth + 1) : null;
      if (inner === null) {
        failed = true;
        return whole;
      }
      return /^(?:var\([^()]*\)|-?[\d.]+[a-z%]*)$/u.test(inner.trim())
        ? inner.trim()
        : `calc(${inner})`;
    }
  );
  return failed ? null : out.replace(/_/gu, " ");
}

/* ---- the definitions: drop what nothing reads, name what a slot still reads */

/** Every dashboard source's text, to ask who else reads a variable. */
const everyText = new Map(dashboardFiles().map((f) => [f, read(f)] as const));
for (const sheet of ["src/design.css", "src/app.css"]) {
  everyText.set(sheet, read(sheet));
}

/**
 * The slots: variables a file reads that it never sets (a part reads what
 * the component it stands in sets for it), and those the stylesheets read.
 */
const slots = new Set<string>();
for (const [file, text] of everyText) {
  if (file.endsWith(".css")) {
    continue;
  }
  const sets = new Set(
    file.endsWith(".css") ? [] : definitionsOf(file).map((d) => d.variable)
  );
  for (const m of text.matchAll(/(?:\(|var\()(--[\w-]+)[),]/gu)) {
    const v = m[1] as string;
    if (!(sets.has(v) || isThemeVariable(v) || v.startsWith("--tw-"))) {
      if (process.env.WHY === v) {
        console.error(`slot ${v} read in ${file}`);
      }
      slots.add(v);
    }
  }
}
// A stylesheet's utility reads a slot by a name of its own; a plain name
// (`--w`, `--pad`) there is that utility's, not a component's.
for (const sheet of [
  "src/design.css",
  "src/app.css",
  "src/lib/tokens/theme.css",
]) {
  for (const m of read(sheet).matchAll(/var\((--[\w-]+)/gu)) {
    if (!PLAIN.has((m[1] as string).slice(2))) {
      slots.add(m[1] as string);
    }
  }
}

/** Whether a file still reads a definition's variable where it reaches. */
function readsWhereSet(file: string, d: Definition, defs: Definition[]) {
  const text = read(file);
  const m = modelOf(file);
  const el = d.element as { start?: number; end?: number } | null;
  const scopes: [number, number][] = [];
  if (el && typeof el.start === "number" && typeof el.end === "number") {
    scopes.push([el.start, el.end]);
  } else {
    scopes.push([0, text.length]);
  }
  for (const script of [m.ast?.instance, m.ast?.module, m.ast?.css]) {
    if (script) {
      scopes.push([script.start, script.end]);
    }
  }
  const skip: [number, number][] = [
    ...defs
      .filter((x) => x.variable === d.variable)
      .map((x) => [x.start, x.end] as [number, number]),
    ...edits.ranges(file),
  ];
  const v = d.variable;
  for (const pattern of [`(${v})`, `var(${v})`, `var(${v},`]) {
    let at = text.indexOf(pattern);
    while (at >= 0) {
      const inScope = scopes.some(([a, b]) => a <= at && at < b);
      const skipped = skip.some(([a, b]) => a <= at && at < b);
      if (inScope && !skipped) {
        return true;
      }
      at = text.indexOf(pattern, at + 1);
    }
  }
  return false;
}

/** Whether an element can hand a variable to another file: it holds a component, a snippet or a slot. */
function leaks(element: unknown): boolean {
  let found = false;
  const visit = (n: unknown) => {
    if (found || !n || typeof n !== "object") {
      return;
    }
    const node = n as Record<string, unknown>;
    if (
      node.type === "Component" ||
      node.type === "SvelteComponent" ||
      node.type === "SvelteElement" ||
      node.type === "RenderTag" ||
      node.type === "SlotElement"
    ) {
      found = true;
      return;
    }
    for (const [k, v] of Object.entries(node)) {
      if (k === "parent" || k === "metadata") {
        continue;
      }
      if (Array.isArray(v)) {
        v.forEach(visit);
      } else if (v && typeof v === "object" && "type" in (v as object)) {
        visit(v);
      }
    }
  };
  const root = element as Record<string, unknown> | null;
  if (!root) {
    return true;
  }
  if (root.type === "Component" || root.type === "SvelteComponent") {
    return true;
  }
  visit(root.fragment);
  return found;
}

/** Whether a style value works a length out at its top level (house/no-style-sums). */
function isSum(value: string) {
  const items: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of value) {
    if (char === "(") {
      depth += 1;
    } else if (char === ")") {
      depth -= 1;
    }
    if (depth === 0 && /[\s,]/u.test(char)) {
      items.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  items.push(current);
  const kept = items.map((item) => item.trim()).filter(Boolean);
  return (
    kept.length === 1 &&
    /^(?:calc|min|max|clamp|color-mix)\(/u.test(kept[0] as string)
  );
}

/** Definitions nothing reads, dropped once every file is read. */
const drops: { file: string; d: Definition }[] = [];
/** Definitions dropped or named, by file and attribute, for the leftover sums below. */
const settled = new Map<string, Set<number>>();
const settle = (file: string, d: Definition) =>
  settled.set(file, (settled.get(file) ?? new Set<number>()).add(d.start));

for (const file of dashboardFiles().filter(scoped)) {
  const defs = definitionsOf(file).filter((d) => d.value !== null);
  if (defs.length === 0) {
    continue;
  }
  const measured = new Set<string>(MEASURED[file] ?? []);
  for (const d of defs) {
    if (measured.has(d.variable)) {
      continue;
    }
    // This file still reads it where the definition reaches: in its
    // element's markup, or in the script that builds class lists, outside
    // the definitions and the readers this run rewrote.
    const hereReads = readsWhereSet(file, d, defs);
    const elsewhere = leaks(d.element) && slots.has(d.variable);
    if (!(hereReads || elsewhere)) {
      if (spent.get(file)?.has(d.variable) || isSum(d.value ?? "")) {
        drops.push({ file, d });
        tally.count("a definition nothing reads", "dropped");
        settle(file, d);
      }
      continue;
    }
    if (!isSum(d.value ?? "")) {
      continue;
    }
    if (
      /var\(--(?:layer|duration|ease)/u.test(d.value ?? "") ||
      !/var\(--spacing|var\(--radius|\d(?:px|rem|ch|lh|em|vw|vh|dvh|%)/u.test(
        d.value ?? ""
      )
    ) {
      tally.leave(
        `${file}:${lineAt(read(file), d.start)} ${d.variable}`,
        "a sum over a layer or a time: no length"
      );
      continue;
    }
    // Read by a part it hands the value to: named once in the theme.
    const name = `${componentName(file)}-${d.variable.slice(2)}`;
    const token = `--spacing-${name}`;
    const localOf = (v: string) => {
      const ds = defs.filter((x) => x.variable === v);
      const vs = new Set(ds.map((x) => x.value));
      return ds.length > 0 && vs.size === 1 ? ([...vs][0] as string) : null;
    };
    const resolved = resolveLocals(d.value ?? "", localOf);
    if (resolved === null) {
      tally.leave(
        `${file}:${lineAt(read(file), d.start)} ${d.variable}`,
        "a slot's sum over a value the component writes from script"
      );
      continue;
    }
    if (
      /(?<![\w.])[+-]\s*[12]px|[12]px\s*[+-]|\(\s*[12]px\s*[+*/]/u.test(
        resolved
      )
    ) {
      tally.leave(
        `${file}:${lineAt(read(file), d.start)} ${d.variable}`,
        `a pixel nudge (DESIGN.md: never ±1px / ±2px): ${resolved}`
      );
      continue;
    }
    // A variable set to a token reads the root's value of it: only a sum
    // that holds at the root can be named so (a static theme token); one
    // over the element's own variables is a utility that sets it there.
    if (!holdsAtRoot(resolved)) {
      tally.leave(
        `${file}:${lineAt(read(file), d.start)} ${d.variable}`,
        `a slot set from the element's own variables (${resolved}): a utility that sets it, named for what it is`
      );
      continue;
    }
    if (!hoist(token, resolved, file, "static")) {
      tally.leave(
        `${file}:${lineAt(read(file), d.start)} ${d.variable}`,
        `cannot name ${token}`
      );
      continue;
    }
    const text = read(file);
    if (d.kind === "class") {
      edits.add(file, {
        start: d.start,
        end: d.end,
        text: `[${d.variable}:var(${token})]`,
      });
      tally.count(
        `${d.variable}: <a sum> (a slot a part reads)`,
        `var(${token})`
      );
      settle(file, d);
      continue;
    }
    const at = text.indexOf(d.value as string, d.start);
    if (at < 0 || at > d.end) {
      tally.leave(
        `${file}:${lineAt(text, d.start)} ${d.variable}`,
        "its value is not where it is written"
      );
      continue;
    }
    edits.add(file, {
      start: at,
      end: at + (d.value as string).length,
      text: `var(${token})`,
    });
    tally.count(
      `${d.variable}: <a sum> (a slot a part reads)`,
      `var(${token})`
    );
    settle(file, d);
  }
}

/** A style attribute every declaration of which is gone goes whole; else each declaration goes. */
for (const file of new Set(drops.map((x) => x.file))) {
  const mine = drops.filter((x) => x.file === file).map((x) => x.d);
  const all = definitionsOf(file);
  const text = read(file);
  const attributes = new Map<number, Definition[]>();
  for (const d of mine) {
    attributes.set(d.attribute.start, [
      ...(attributes.get(d.attribute.start) ?? []),
      d,
    ]);
  }
  for (const [start, gone] of attributes) {
    const first = gone[0] as Definition;
    const whole =
      first.kind === "style" &&
      all.filter((x) => x.attribute.start === start).length === gone.length &&
      /^style="[^"{]*"$/u.test(text.slice(start, first.attribute.end));
    if (whole || first.kind !== "style") {
      for (const d of whole ? [first] : gone) {
        const from = whole ? d.attribute.start : d.start;
        const to = whole ? d.attribute.end : d.end;
        // The space before it goes with it.
        const lead = /\s+$/u.exec(text.slice(Math.max(0, from - 40), from));
        edits.add(file, {
          start: from - (lead?.[0].length ?? 0),
          end: to,
          text: "",
        });
      }
    } else {
      for (const d of gone) {
        edits.add(file, { start: d.start, end: d.end, text: "" });
      }
    }
  }
}

/* ---- consts nothing reads any more -------------------------------------- */

for (const file of new Set(drops.map((x) => x.file))) {
  const names = new Set(
    drops
      .filter((x) => x.file === file && x.d.constName)
      .map((x) => x.d.constName as string)
  );
  if (names.size === 0) {
    continue;
  }
  const m = modelOf(file);
  const text = read(file);
  const after = edits.preview(file, text);
  for (const name of names) {
    if ((after.match(new RegExp(`\\b${name}\\b`, "gu")) ?? []).length > 1) {
      continue;
    }
    // An import of it: the specifier goes, and the import with it when alone.
    let imported: Record<string, unknown> | null = null;
    lint.eachNode(m, (node: Record<string, unknown>) => {
      if (
        node.type === "ImportDeclaration" &&
        (node.specifiers as { local: { name: string } }[]).some(
          (x) => x.local.name === name
        )
      ) {
        imported = node;
      }
    });
    if (imported) {
      const node = imported as {
        start: number;
        end: number;
        specifiers: { start: number; end: number; local: { name: string } }[];
      };
      if (node.specifiers.length === 1) {
        const lead = /\n[ \t]*$/u.exec(text.slice(0, node.start));
        edits.add(file, {
          start: node.start - (lead?.[0].length ?? 0),
          end: node.end,
          text: "",
        });
      } else {
        const spec = node.specifiers.find((x) => x.local.name === name);
        if (spec) {
          const tail = /^\s*,/u.exec(text.slice(spec.end));
          edits.add(file, {
            start: spec.start,
            end: spec.end + (tail?.[0].length ?? 0),
            text: "",
          });
        }
      }
      tally.count("an import nothing reads", "dropped");
      continue;
    }
    const b = (
      m.bindings as { name: string; kind: string; declarator?: unknown }[]
    ).find((x) => x.name === name && x.kind === "const" && x.declarator);
    const declaration = b ? lint.parentOf(m, b.declarator) : null;
    if (declaration?.declarations?.length !== 1) {
      continue;
    }
    // The declaration, its doc comment and the line it stood on.
    const before = text.slice(0, declaration.start);
    const comment = /(?:\n[ \t]*\/\*\*(?:[^*]|\*(?!\/))*\*\/)?\n[ \t]*$/u.exec(
      before
    );
    edits.add(file, {
      start: declaration.start - (comment?.[0].length ?? 0),
      end: declaration.end,
      text: "",
    });
    tally.count("a const nothing reads", "dropped");
  }
}

/* ---- named by a person ---------------------------------------------------- */

/**
 * Values the steps above leave for a person (an arbitrary value written in
 * the kit, a length set under a variant, a sum with a pixel in it), each
 * named here, once, by what it is: the class it becomes, the token or the
 * utility that names it. The class reader came to see them where they were
 * handed on (a part's slot list, a map of looks, a node made in script:
 * scripts/lint/design/classes.mjs), the second drain of 2026-12-10.
 */
const NAMED: {
  file: string;
  from: string;
  to: string;
  token?: [name: string, value: string, block: "inline" | "static"];
  utility?: string;
  why: string;
}[] = [
  // The kit's tab strips (fluid-tabs strips.ts): the strip's lengths.
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "max-desk:[--strip-ps:calc(var(--spacing-space-3)_+_calc(var(--spacing)_*_4.5))]",
    to: "max-desk:[--strip-ps:var(--spacing-strip-ps-bar)]",
    token: [
      "--spacing-strip-ps-bar",
      "calc(var(--spacing-space-3) + var(--spacing) * 4.5)",
      "static",
    ],
    why: "a phone bar's strip, padded in past the sidebar toggle",
  },
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "max-desk:pe-[calc(calc(var(--spacing)_*_2)_+_var(--spacing-control-sm)_+_var(--spacing-space-3)_+_env(safe-area-inset-right,0px))]",
    to: "max-desk:pe-strip-pe-bar",
    token: [
      "--spacing-strip-pe-bar",
      "calc(var(--spacing) * 2 + var(--spacing-control-sm) + var(--spacing-space-3) + env(safe-area-inset-right, 0px))",
      "inline",
    ],
    why: "a phone bar's strip, its end left to Caw's glass and the safe area",
  },
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "ps-(--strip-ps)",
    to: "ps-strip-ps",
    token: ["--spacing-strip-ps", "var(--strip-ps)", "inline"],
    why: "the strip's start pad, a slot its root sets by where it stands",
  },
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "scroll-ps-[calc(var(--strip-ps)_+_var(--fade-len))]",
    to: "scroll-ps-strip-scroll-ps",
    token: [
      "--spacing-strip-scroll-ps",
      "calc(var(--strip-ps) + var(--fade-len))",
      "inline",
    ],
    why: "a chosen tab brought clear of the strip's pad and its fade",
  },
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "max-desk:pt-[calc(var(--spacing-control-lg)_-_var(--strip-item))]",
    to: "max-desk:pt-strip-pt-bar",
    token: [
      "--spacing-strip-pt-bar",
      "calc(var(--spacing-control-lg) - var(--strip-item))",
      "inline",
    ],
    why: "a phone bar's tabs standing on its floor",
  },
  {
    file: "src/lib/components/ui/fluid-tabs/strips.ts",
    from: "max-desk:scroll-ps-[calc(var(--strip-ps)_+_var(--fade-len)_*_1.5)]",
    to: "max-desk:scroll-ps-strip-scroll-ps-bar",
    token: [
      "--spacing-strip-scroll-ps-bar",
      "calc(var(--strip-ps) + var(--fade-len) * 1.5)",
      "inline",
    ],
    why: "on a phone bar, clear of the longer fade under the toggle",
  },
  // The hang card's frames (ui/hang-card).
  {
    file: "src/lib/components/ui/hang-card/hang-card.svelte",
    from: "@max-desk/shell:w-(--frame-w-narrow)",
    to: "@max-desk/shell:w-frame-w-narrow",
    token: ["--spacing-frame-w-narrow", "var(--frame-w-narrow)", "inline"],
    why: "a face's narrow width, a slot the card sets for its frame",
  },
  {
    file: "src/lib/components/ui/hang-card/hang-card.svelte",
    from: "max-h-[min(calc(var(--spacing)_*_190),85vh)]",
    to: "max-h-hang-details-h",
    token: [
      "--spacing-hang-details-h",
      "min(calc(var(--spacing) * 190), 85vh)",
      "inline",
    ],
    why: "the details face's most height",
  },
  {
    file: "src/lib/components/ui/hang-card/hang-card.svelte",
    from: "@max-phone/shell:max-h-[min(calc(var(--shell-h)-var(--spacing-control-lg)-2*var(--spacing-space-3)-var(--safe-bottom)),85vh)]",
    to: "@max-phone/shell:max-h-hang-details-h-phone",
    token: [
      "--spacing-hang-details-h-phone",
      "min(calc(var(--shell-h) - var(--spacing-control-lg) - 2 * var(--spacing-space-3) - var(--safe-bottom)), 85vh)",
      "inline",
    ],
    why: "on a phone, the shell's height less its bar and the safe area",
  },
  // Feature code's values the class reader newly reads.
  {
    file: "src/lib/cawco/spawn/PromptEditor.svelte",
    from: "h-[calc(var(--prompt-lh)-2px)]",
    to: "h-prompt-chip",
    token: [
      "--spacing-prompt-chip",
      "calc(var(--prompt-lh) - 2 * var(--border-w))",
      "inline",
    ],
    why: "a reference on the prompt's line: its line box less its hairline margin each side",
  },
  {
    file: "src/lib/cawco/files/ArtifactCards.svelte",
    from: "grid-cols-[repeat(auto-fill,minmax(var(--card-min),1fr))]",
    to: "grid-cols-fill-card-min",
    utility:
      "/* As many columns as the region holds at its least card width (`--card-min`, set\n   where the cards stand, which the script reads too), each card going to a track. */\n@utility grid-cols-fill-card-min {\n  grid-template-columns: repeat(auto-fill, minmax(var(--card-min), 1fr));\n}",
    why: "the artifact cards' tracks",
  },
  {
    file: "src/lib/cawco/transcript/reply-frame.ts",
    from: "has-[[data-block-wide]]:[--words-measure:var(--spacing-measure)]",
    to: "has-[[data-block-wide]]:words-at-measure",
    utility:
      "/* A reply's words held at the measure (app.css `--words-measure`) while\n   the frame stands wider for a block that needs the room. */\n@utility words-at-measure {\n  --words-measure: var(--spacing-measure);\n}",
    why: "a wide reply's words at the measure",
  },
  {
    file: "src/lib/cawco/updates/update-toast.svelte.ts",
    from: "[--toast-button-margin-start:0]",
    to: "toast-act-flush",
    utility:
      "/* A toast's second act standing flush beside its first: sonner gives\n   each button a leading margin of its own (`--toast-button-margin-start`). */\n@utility toast-act-flush {\n  --toast-button-margin-start: 0;\n}",
    why: "the update toast's acts side by side",
  },
];

const UTILITIES = "src/design.css";
const utilities: string[] = [];
for (const one of NAMED) {
  const text = read(one.file);
  const place = `${one.file} ${one.from}`;
  const entries = sitesOf(one.file).flatMap((site) =>
    site.entries.filter((e) => e.name === one.from)
  );
  if (entries.length === 0) {
    if (!text.includes(one.to)) {
      tally.leave(place, `named, not found: ${one.why}`);
    }
    continue;
  }
  for (const entry of new Map(entries.map((e) => [e.start, e])).values()) {
    edits.add(one.file, { start: entry.start, end: entry.end, text: one.to });
  }
  if (one.token) {
    const [name, value, block] = one.token;
    const known = additions.get(name);
    additions.set(name, {
      value,
      readers: new Set([
        ...(known?.readers ?? []),
        one.file.replace(/^src\//u, ""),
      ]),
      block,
    });
  }
  if (
    one.utility &&
    !read(UTILITIES).includes(
      one.utility.split("\n").find((l) => l.startsWith("@utility")) ?? ""
    )
  ) {
    utilities.push(one.utility);
  }
  tally.count(`named: ${one.from}`, one.to);
}
if (utilities.length > 0) {
  console.log(`\n## ${UTILITIES}: ${utilities.length} utilit(ies)\n`);
  for (const u of utilities) {
    console.log(u);
  }
  if (!dry) {
    const path = join(DASHBOARD, UTILITIES);
    writeFileSync(
      path,
      `${readFileSync(path, "utf8").trimEnd()}\n\n${utilities.join("\n\n")}\n`
    );
  }
}

/* ---- theme.css ------------------------------------------------------------ */

const THEME = "src/lib/tokens/theme.css";
const BLOCKS = {
  inline: {
    start: "/* Component lengths (scripts/codemods/lengths-to-tokens.ts)",
    head: "/* Component lengths (scripts/codemods/lengths-to-tokens.ts): each a length a component reads that varies where it stands (a share of its box or the screen, a font's unit, a token declared again under a query, a safe area) or a slot a part sets for what stands in it, named once so a utility reads it. Inline, so each resolves where it is read, as the variable did. */\n@theme inline {",
  },
  static: {
    start: "/* Component lengths a component hands on as a variable",
    head: "/* Component lengths a component hands on as a variable (a slot its part\n   reads, `style:--pop-w=\"var(--spacing-…)\"`), each worked out from the\n   system's tokens alone, so the root's one value holds wherever it is read\n   (scripts/codemods/lengths-to-tokens.ts). */\n@theme static {",
  },
} as const;

/** Writes each new token into its block of theme.css, keeping what the block holds. */
function writeBlock(theme: string, kind: "inline" | "static", lines: string[]) {
  if (lines.length === 0) {
    return theme;
  }
  const { start, head } = BLOCKS[kind];
  const at = theme.indexOf(start);
  if (at < 0) {
    return `${theme.trimEnd()}\n\n${head}\n${lines.join("\n")}\n}\n`;
  }
  const open = theme.indexOf(
    kind === "inline" ? "@theme inline {" : "@theme static {",
    at
  );
  const close = theme.indexOf("\n}\n", open);
  const fresh = lines.filter(
    (l) => !theme.includes(`\n  ${l.split("\n").at(-1)?.trim().split(":")[0]}:`)
  );
  return `${theme.slice(0, close)}\n${fresh.join("\n")}${theme.slice(close)}`;
}

if (additions.size > 0) {
  const linesOf = (kind: "inline" | "static") =>
    [...additions]
      .filter(([, a]) => a.block === kind)
      .sort(([x], [y]) => x.localeCompare(y))
      .map(
        ([token, { value, readers }]) =>
          `  /* ${[...readers].map((r) => r.replace(/^src\/lib\//u, "")).join(", ")} */\n  ${token}: ${value};`
      );
  for (const kind of ["inline", "static"] as const) {
    const lines = linesOf(kind);
    console.log(`\n## theme.css @theme ${kind}: ${lines.length} token(s)\n`);
    for (const l of lines) {
      console.log(l);
    }
  }
  if (!dry) {
    const path = join(DASHBOARD, THEME);
    let theme = readFileSync(path, "utf8");
    theme = writeBlock(theme, "inline", linesOf("inline"));
    theme = writeBlock(theme, "static", linesOf("static"));
    writeFileSync(path, theme);
  }
}

/* ---- style sums left -------------------------------------------------------- */

for (const file of dashboardFiles().filter(scoped)) {
  const sums: { start: number }[] = shadcn.styleSums(modelOf(file));
  const measured = new Set<string>(MEASURED[file] ?? []);
  const defs = definitionsOf(file);
  const text = read(file);
  for (const s of sums) {
    const inAttr = defs.filter(
      (x) => x.attribute.start <= s.start && s.start < x.attribute.end
    );
    if (
      inAttr.length > 0 &&
      inAttr.every(
        (x) =>
          measured.has(x.variable) ||
          settled.get(file)?.has(x.start) ||
          !isSum(x.value ?? "calc(")
      )
    ) {
      continue;
    }
    const d = inAttr.find((x) => isSum(x.value ?? "calc("));
    tally.leave(
      `${file}:${lineAt(text, s.start)}`,
      `a sum ${d ? `setting ${d.variable}` : "on a standard property"}`
    );
  }
}

if (process.argv.includes("--candidates")) {
  // The variables a finding reads that the component writes from script:
  // the measured list's candidates, each with what writes it.
  for (const file of dashboardFiles().filter(scoped)) {
    const text = read(file);
    const m = modelOf(file);
    const reads = new Set<string>();
    for (const f of handRolled.arbitraryLengths(m, {
      kit: file.startsWith(KIT),
    })) {
      const r = /\((--[\w-]+)\)$/u.exec(text.slice(f.start, f.end));
      if (r) {
        reads.add(r[1] as string);
      }
    }
    const sums: { start: number }[] = shadcn.styleSums(m);
    for (const d of definitionsOf(file)) {
      if (d.value !== null) {
        continue;
      }
      const summed = sums.some(
        (x) => d.attribute.start <= x.start && x.start < d.attribute.end
      );
      if (!(reads.has(d.variable) || summed)) {
        continue;
      }
      console.log(
        `CANDIDATE\t${file}\t${d.variable}\t${text.slice(d.attribute.start, d.attribute.end).replace(/\s+/gu, " ").slice(0, 200)}`
      );
    }
    for (const x of sums) {
      if (
        !definitionsOf(file).some(
          (d) => d.attribute.start <= x.start && x.start < d.attribute.end
        )
      ) {
        console.log(
          `CANDIDATE\t${file}\t(standard)\t${text.slice(x.start, x.start + 160).replace(/\s+/gu, " ")}`
        );
      }
    }
  }
}

tally.print("lengths-to-tokens");
console.log(`\n## Snaps (${snaps.length})\n`);
for (const s of snaps) {
  console.log(s);
}
if (!dry) {
  const wrote = edits.write();
  console.log(`\nwrote ${wrote} file(s)`);
  // A definition named in the theme this run lets its readers take its
  // utility on the next: run again until a run writes nothing.
  if (wrote > 0 && !process.argv.includes("--again")) {
    for (let run = 0; run < 3; run += 1) {
      const next = Bun.spawnSync(
        [process.execPath, import.meta.path, "--again"],
        { env: process.env, stdout: "pipe", stderr: "inherit" }
      );
      const said = next.stdout.toString();
      console.log(`\nagain: ${said.trim().split("\n").at(-1)}`);
      if (/wrote 0 file/u.test(said)) {
        break;
      }
    }
  }
}
