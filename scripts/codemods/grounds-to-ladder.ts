// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/grounds-to-ladder.ts [--dry]`: every ground feature
 * code paints by hand goes onto the surface ladder (house/no-hand-ground;
 * the decisions ledger, L3), as design/ledger/person-reads.md sorts it,
 * site by site, under "Grounds painted by hand, sorted onto the ladder".
 * Each line there names a file:line, the class, its kind and why:
 *
 *   well        the class site becomes the kit's Well recipe
 *               (`wellVariants({ …, class: <its classes> })`), the
 *               element kept as its own
 *   card        the same with Elevated's (`elevatedVariants({ look:
 *               "panel", … })`); an edge drawn beside it (`edgeVariants`,
 *               `edge-*`) goes, the recipe draws its own
 *   restated    the class goes: its parent paints that ground
 *   here        the class becomes `ground-here` (theme.css), under the
 *               same variants; a fixture's datum naming the ground names
 *               the ladder's (`--ground`)
 *   control     the class becomes the control surface (`control
 *               control-field`)
 *   table-cell  the plain cell becomes the kit's `Table.Cell` in its
 *               `detail` variant
 *   qr          the hand-drawn QR becomes the kit's `QrCode`
 *   state       nothing: a control's layer, house/no-hand-control-layer's
 *
 * A site whose line no longer holds its class has been applied already and
 * is passed over; one whose file the list names but the rule cannot find
 * fails the run. Safe to run twice.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";
import {
  DASHBOARD,
  dropOf,
  dry,
  type Edit,
  Edits,
  house,
  lineAt,
  model as lintModel,
  modelOf,
  read,
  split,
  Tally,
} from "./lib/lint-sites";

interface Node {
  end: number;
  name?: string;
  start: number;
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: Svelte's and acorn's ASTs, read by shape.
  [key: string]: any;
}
interface Ground {
  end: number;
  name: string;
  start: number;
}
interface Finding {
  end: number;
  start: number;
}
/** The grounds house/no-hand-ground and its state-scoped half read. */
const GROUND_WORD =
  /^(?:bg-bg(?:-2)?(?:\/\S+)?|bg-\((?:--ground|--surface-ground)\))$/u;
type Kind =
  | "well"
  | "card"
  | "restated"
  | "here"
  | "control"
  | "table-cell"
  | "qr"
  | "state";
interface Sorted {
  args: string;
  cls: string;
  file: string;
  kind: Kind;
  line: number;
}

const LIST = join(ROOT, "design/ledger/person-reads.md");
const SECTION = "## Grounds painted by hand, sorted onto the ladder";
const LINE =
  /^- `src\/(.+?):(\d+)` `([^`]+)` \*\*(well|card|restated|here|control|table-cell|qr|state)\*\*(?: \(([^)]*)\))?: /u;

/** The sorted sites, from the list's own section. */
function sortedSites(): Sorted[] {
  const text = readFileSync(LIST, "utf8");
  const from = text.indexOf(SECTION);
  if (from < 0) {
    throw new Error(`${LIST}: no "${SECTION}" section`);
  }
  const next = text.indexOf("\n## ", from + SECTION.length);
  const body = text.slice(from, next < 0 ? undefined : next);
  return body.split("\n").flatMap((line) => {
    const m = LINE.exec(line);
    return m
      ? [
          {
            file: `src/${m[1]}`,
            line: Number(m[2]),
            cls: m[3] as string,
            kind: m[4] as Kind,
            args: m[5] ?? "",
          },
        ]
      : [];
  });
}

const { parentOf, eachNode } = lintModel as {
  parentOf: (m: unknown, n: Node) => Node | null;
  eachNode: (m: unknown, visit: (n: Node) => void) => void;
};

/** The kit's recipe each kind writes, and where it is imported from. */
const RECIPE = {
  well: { name: "wellVariants", from: "#lib/components/ui/well/index.js" },
  card: {
    name: "elevatedVariants",
    from: "#lib/components/ui/elevated/index.js",
  },
} as const;

/** The edge a card's recipe draws itself, so one written beside it goes. */
const EDGE_WORD = /^edge-(?:flat|flow|float|sunk)$/u;

/** The class attribute a ground's word stands in, and its tag. */
function classAttributeOf(m: unknown, at: Node): { attr: Node; tag: Node } {
  for (let n = parentOf(m, at); n; n = parentOf(m, n)) {
    if (n.type === "Attribute" && n.name === "class") {
      const tag = parentOf(m, n);
      if (tag) {
        return { attr: n, tag };
      }
    }
  }
  throw new Error("no class attribute holds it");
}

/** The string node holding a word at `start`. */
function stringAt(m: unknown, start: number): Node {
  let best: Node | null = null;
  eachNode(m, (n) => {
    if (
      (n.type === "Literal" ||
        n.type === "TemplateElement" ||
        n.type === "Text") &&
      n.start <= start &&
      start < n.end &&
      (!best || n.end - n.start < best.end - best.start)
    ) {
      best = n;
    }
  });
  if (!best) {
    throw new Error(`no string at ${start}`);
  }
  return best;
}

/** A class string's words, less the ones `drop` names, as written. */
function wordsLess(text: string, drop: (word: string) => boolean): string {
  return text
    .split(/\s+/u)
    .filter((w) => w && !drop(w))
    .join(" ");
}

/** The edits inside a class expression that take the dropped words out. */
function wordEdits(
  text: string,
  m: unknown,
  expression: Node,
  drop: (word: string) => boolean
): Edit[] {
  const edits: Edit[] = [];
  eachNode(m, (n) => {
    if (
      n.start < expression.start ||
      n.end > expression.end ||
      !(n.type === "Literal" || n.type === "TemplateElement")
    ) {
      return;
    }
    const raw = text.slice(n.start, n.end);
    if (!raw.split(/[\s"'`]+/u).some(drop)) {
      return;
    }
    const quote = n.type === "Literal" ? raw[0] : "";
    const body = n.type === "Literal" ? raw.slice(1, -1) : raw;
    edits.push({
      start: n.start,
      end: n.end,
      text: `${quote}${wordsLess(body, drop)}${quote}`,
    });
  });
  return edits;
}

/**
 * A card's edge is its recipe's: each `edgeVariants(…)` in the list goes,
 * with the comma that parted it from its neighbour.
 */
function edgeCalls(expression: Node): { edits: Edit[]; gone: Set<Node> } {
  const edits: Edit[] = [];
  const gone = new Set<Node>();
  if (expression.type !== "ArrayExpression") {
    return { edits, gone };
  }
  const elements = expression.elements as Node[];
  elements.forEach((element, index) => {
    if (
      element?.type !== "CallExpression" ||
      element.callee?.name !== "edgeVariants"
    ) {
      return;
    }
    gone.add(element);
    const before = elements[index - 1];
    const after = elements[index + 1];
    edits.push({
      start: after || !before ? element.start : before.end,
      end: after ? after.start : element.end,
      text: "",
    });
  });
  return { edits, gone };
}

/** A class expression's source with the dropped words (and a card's edge) out. */
function expressionLess(
  text: string,
  m: unknown,
  expression: Node,
  drop: (word: string) => boolean,
  card: boolean
): string {
  const words = wordEdits(text, m, expression, drop);
  const edges = card ? edgeCalls(expression) : { edits: [], gone: new Set() };
  // One class string left in the list: the string alone.
  const { elements = [] } = expression as { elements?: Node[] };
  const left = elements.filter((e) => !edges.gone.has(e));
  const lone = left.length === 1 ? left[0] : undefined;
  if (expression.type === "ArrayExpression" && lone?.type === "Literal") {
    const raw = text.slice(lone.start, lone.end);
    return `${raw[0]}${wordsLess(raw.slice(1, -1), drop)}${raw[0]}`;
  }
  let source = text.slice(expression.start, expression.end);
  for (const e of [...words, ...edges.edits].sort(
    (x, y) => y.start - x.start
  )) {
    source =
      source.slice(0, e.start - expression.start) +
      e.text +
      source.slice(e.end - expression.start);
  }
  return source.replace(/,(\s*)\]$/u, "$1]");
}

/**
 * A piece with no padding of its own keeps none: the recipes pad a panel's
 * or a well's content, which a knob, a track or a window does not hold
 * (`flush` clips as well, which would cut a control's tap area).
 */
function keepUnpadded(classes: string): string {
  if (
    /(?:^|[\s"'`:])-?p[xytrblse]?-|(?:^|[\s"'`:])p[sb]?[se]-/u.test(classes)
  ) {
    return classes;
  }
  const quoted = /^(["'`])([\s\S]*)\1$/u.exec(classes);
  return quoted
    ? `${quoted[1]}${quoted[2]} p-0${quoted[1]}`
    : classes.replace(/(\s*)\]$/u, ', "p-0"$1]');
}

/**
 * A class site's value rewritten as the kit recipe's call: the ground word
 * gone, and for a card the edge written beside it.
 */
function recipeCall(
  text: string,
  m: unknown,
  ground: Ground,
  kind: "well" | "card",
  args: string
): Edit {
  const { attr } = classAttributeOf(m, stringAt(m, ground.start));
  const { value } = attr;
  const options: string[] = kind === "card" ? ['look: "panel"'] : [];
  for (const arg of args.split(/\s+/u).filter(Boolean)) {
    const [key, val] = arg.split("=");
    options.push(val ? `${key}: "${val}"` : `${key}: true`);
  }
  const drop = (w: string) =>
    w === ground.name || (kind === "card" && EDGE_WORD.test(split(w).base));
  const classes = Array.isArray(value)
    ? // A static class attribute: its text, quoted.
      JSON.stringify(
        wordsLess(text.slice(value[0].start, value.at(-1).end), drop)
      )
    : expressionLess(text, m, value.expression, drop, kind === "card");
  options.push(
    `class: ${args.includes("flush") ? classes : keepUnpadded(classes)}`
  );
  return {
    start: attr.start,
    end: attr.end,
    text: `class={${RECIPE[kind].name}({ ${options.join(", ")} })}`,
  };
}

/** What stands under the kit (the kit imports it), so it imports none of it. */
const UNDER_KIT = "src/lib/platform/";

/**
 * Under the kit, the recipe the kit's part draws, by name (Elevated's
 * `panel` is `surface-flow`, Well's `recess`), in place of the ground; for
 * a card, an edge written beside it goes.
 */
function underKit(
  text: string,
  m: unknown,
  ground: Ground,
  kind: "well" | "card"
): Edit[] {
  const { variants } = split(ground.name);
  const prefix = variants.length ? `${variants.join(":")}:` : "";
  const edits: Edit[] = [
    {
      start: ground.start,
      end: ground.end,
      text: `${prefix}${kind === "card" ? "surface-flow" : "recess"}`,
    },
  ];
  if (kind === "card") {
    const word = stringAt(m, ground.start);
    const raw = text.slice(word.start, word.end);
    for (const w of raw.matchAll(/\S+/gu)) {
      if (EDGE_WORD.test(split(w[0]).base)) {
        edits.push(
          dropOf(text, {
            start: word.start + (w.index ?? 0),
            end: word.start + (w.index ?? 0) + w[0].length,
          })
        );
      }
    }
  }
  return edits;
}

/** The instance script's last import's end, where a new import goes. */
function importAt(text: string): number {
  const script =
    /<script(?![^>]*context="module")(?![^>]*\bmodule\b)[^>]*>/u.exec(text);
  if (!script) {
    throw new Error("no instance script to import into");
  }
  const from = script.index + script[0].length;
  const close = text.indexOf("</script>", from);
  const imports = [
    ...text.slice(from, close).matchAll(/^\s*import[\s\S]*?;$/gmu),
  ];
  const last = imports.at(-1);
  return last ? from + (last.index ?? 0) + last[0].length : from;
}

/** The edit that imports `name` from `from`, or none when it is in already. */
function importOf(text: string, name: string, from: string): Edit | null {
  const existing = new RegExp(
    `import\\s*\\{([^}]*)\\}\\s*from\\s*"${from.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&")}";`,
    "u"
  ).exec(text);
  if (existing) {
    const names = (existing[1] ?? "").split(",").map((s) => s.trim());
    if (names.includes(name)) {
      return null;
    }
    const sorted = [...names.filter(Boolean), name].sort((a, b) =>
      a.localeCompare(b)
    );
    return {
      start: existing.index,
      end: existing.index + existing[0].length,
      text: `import { ${sorted.join(", ")} } from "${from}";`,
    };
  }
  const at = importAt(text);
  return {
    start: at,
    end: at,
    text: `\n  import { ${name} } from "${from}";`,
  };
}

/** The edit that takes `name` out of its import once nothing reads it. */
function unusedImport(text: string, name: string): Edit | null {
  const uses = text.match(new RegExp(`\\b${name}\\b`, "gu"))?.length ?? 0;
  if (uses !== 1) {
    return null;
  }
  const m = /^[ \t]*import\s*\{([^}]*)\}\s*from\s*("[^"]+");\n?/gmu;
  for (const found of text.matchAll(m)) {
    const names = (found[1] ?? "").split(",").map((s) => s.trim());
    if (!names.includes(name)) {
      continue;
    }
    const rest = names.filter((n) => n && n !== name);
    return {
      start: found.index ?? 0,
      end: (found.index ?? 0) + found[0].length,
      text: rest.length
        ? `  import { ${rest.join(", ")} } from ${found[2]};\n`
        : "",
    };
  }
  return null;
}

/** A tag's attribute by name, as its source. */
const attributeSource = (text: string, tag: Node, name: string) => {
  const a = (tag.attributes as Node[]).find((x) => x.name === name);
  return a ? text.slice(a.start, a.end) : null;
};

/** The plain cell as the kit's Table.Cell in its `detail` variant. */
function tableCell(text: string, m: unknown, ground: Ground): Edit[] {
  const word = stringAt(m, ground.start);
  const { attr, tag } = classAttributeOf(m, word);
  if (tag.name !== "td") {
    throw new Error(`table-cell on <${tag.name}>`);
  }
  const close = text.lastIndexOf("</td>", tag.end);
  if (close < 0 || close + "</td>".length !== tag.end) {
    throw new Error("its closing </td> is not where its tag ends");
  }
  const rest = wordsLess(
    text.slice(attr.value[0].start, attr.value.at(-1).end),
    (w) => w === ground.name || w === "p-0"
  );
  if (rest) {
    throw new Error(`its classes beside the well's: ${rest}`);
  }
  return [
    { start: tag.start + 1, end: tag.start + 3, text: "Table.Cell" },
    { start: attr.start, end: attr.end, text: 'variant="detail"' },
    { start: close, end: tag.end, text: "</Table.Cell>" },
  ];
}

/** The hand-drawn QR as the kit's QrCode. */
function qrCode(text: string, m: unknown, ground: Ground): Edit[] {
  const word = stringAt(m, ground.start);
  const { tag } = classAttributeOf(m, word);
  if (tag.name !== "svg") {
    throw new Error(`qr on <${tag.name}>`);
  }
  const label = attributeSource(text, tag, "aria-label");
  const call =
    /^[ \t]*const\s+code\s*=\s*\$derived\(qrPath\(([^)]*)\)\);\n(?:[ \t]*\n)?/mu.exec(
      text
    );
  const box = /\bsize-(28|48)\b/u.exec(text.slice(tag.start, tag.end));
  if (!(label && call && box)) {
    throw new Error("a QR whose label, value or size cannot be read");
  }
  const size = box[1] === "48" ? "lg" : "md";
  const indent = text.slice(text.lastIndexOf("\n", tag.start) + 1, tag.start);
  return [
    {
      start: tag.start,
      end: tag.end,
      text: `<QrCode\n${indent}  ${label.replace(/^aria-label=/u, "label=")}\n${indent}  size="${size}"\n${indent}  value={${call[1]}}\n${indent}/>`,
    },
    { start: call.index, end: call.index + call[0].length, text: "" },
  ];
}

/** A fixture's datum naming the page's ground: its token and value the ladder's. */
function datum(text: string, m: unknown, ground: Ground): Edit[] {
  const word = stringAt(m, ground.start);
  const object = parentOf(m, parentOf(m, word) as Node);
  if (object?.type !== "ObjectExpression") {
    return [];
  }
  const edits: Edit[] = [];
  for (const property of object.properties as Node[]) {
    const raw = text.slice(property.value.start, property.value.end);
    const to = raw
      .replace(/var\(--color-bg(?:-2)?\)/u, "var(--ground)")
      .replace(/"--color-bg(?:-2)?"/u, '"--ground"');
    if (to !== raw) {
      edits.push({
        start: property.value.start,
        end: property.value.end,
        text: to,
      });
    }
  }
  return edits;
}

const tally = new Tally();
const edits = new Edits();
const imports = new Map<string, Set<keyof typeof RECIPE | "qr">>();

const byFile = new Map<string, Sorted[]>();
for (const site of sortedSites()) {
  byFile.set(site.file, [...(byFile.get(site.file) ?? []), site]);
}

for (const [file, sites] of byFile) {
  const m = modelOf(file);
  const text = read(file);
  // Every ground the file paints by hand, resting (house/no-hand-ground)
  // or scoped by a state (house/no-hand-control-layer's grounds).
  const painted = [
    ...(house.handGrounds(m, { file }) as Finding[]),
    ...(house.controlLayers(m, { file }) as Finding[]),
  ];
  const grounds = painted
    .map((f) => ({ ...f, name: text.slice(f.start, f.end) }))
    .filter((g) => GROUND_WORD.test(split(g.name).base))
    .map((g) => ({ ...g, line: lineAt(text, g.start) }));
  for (const site of sites) {
    const place = `${file}:${site.line} ${site.cls}`;
    const found = grounds.filter(
      (g) => g.line === site.line && g.name === site.cls
    );
    if (found.length === 0) {
      tally.leave(place, "not on its line: applied already, or moved");
      continue;
    }
    for (const ground of found) {
      const { variants } = split(ground.name);
      const prefix = variants.length ? `${variants.join(":")}:` : "";
      switch (site.kind) {
        case "state":
          tally.leave(place, "a control's layer: house/no-hand-control-layer");
          continue;
        case "restated": {
          // A class attribute that held the ground alone goes with it.
          const word = stringAt(m, ground.start);
          const holder = parentOf(m, word);
          const alone =
            word.type === "Text" &&
            holder?.type === "Attribute" &&
            holder.name === "class" &&
            text.slice(word.start, word.end).trim() === ground.name;
          edits.add(
            file,
            alone && holder
              ? { start: holder.start - 1, end: holder.end, text: "" }
              : dropOf(text, ground)
          );
          break;
        }
        case "here":
          edits.add(file, {
            start: ground.start,
            end: ground.end,
            text: `${prefix}ground-here`,
          });
          if (site.args === "datum") {
            for (const e of datum(text, m, ground)) {
              edits.add(file, e);
            }
          }
          break;
        case "control":
          edits.add(file, {
            start: ground.start,
            end: ground.end,
            text: `${prefix}control ${prefix}control-field`,
          });
          break;
        case "well":
        case "card":
          if (file.startsWith(UNDER_KIT)) {
            // lib/platform stands under the kit and imports none of it: the
            // piece takes the recipe the kit's part draws, by name.
            for (const e of underKit(text, m, ground, site.kind)) {
              edits.add(file, e);
            }
            break;
          }
          edits.add(file, recipeCall(text, m, ground, site.kind, site.args));
          imports.set(file, (imports.get(file) ?? new Set()).add(site.kind));
          break;
        case "table-cell":
          for (const e of tableCell(text, m, ground)) {
            edits.add(file, e);
          }
          break;
        case "qr":
          for (const e of qrCode(text, m, ground)) {
            edits.add(file, e);
          }
          imports.set(file, (imports.get(file) ?? new Set()).add("qr"));
          break;
        default:
          throw new Error(`${place}: no kind "${site.kind}"`);
      }
      tally.count(site.cls.replace(/^.*:/u, ""), site.kind);
    }
  }
}

// Each file's text with its edits made, then its imports read off that
// text: the recipe or part each kind wrote in, and an edge or a QR path
// nothing reads any more out.
const written = new Map<string, string>();
for (const file of edits.files) {
  const text = read(file);
  let out = edits.preview(file, text);
  // One at a time, each read off the text the last left: an import added
  // and one taken out may stand on the same line.
  const apply = (e: Edit | null) => {
    if (e) {
      out = out.slice(0, e.start) + e.text + out.slice(e.end);
    }
  };
  for (const kind of imports.get(file) ?? []) {
    const [name, from] =
      kind === "qr"
        ? ["QrCode", "#lib/components/ui/qr-code/index.js"]
        : [RECIPE[kind].name, RECIPE[kind].from];
    apply(importOf(out, name, from));
  }
  for (const name of ["edgeVariants", "qrPath"]) {
    apply(unusedImport(out, name));
  }
  if (out !== text) {
    written.set(file, out);
  }
}

tally.print("grounds-to-ladder");
if (dry) {
  // The changes as a unified diff, the dry run's evidence.
  const scratch = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "grounds-"));
  for (const [file, out] of written) {
    const after = join(scratch, "after");
    writeFileSync(after, out);
    const diff = Bun.spawnSync({
      env: process.env,
      cmd: [
        "diff",
        "-u",
        "--label",
        `a/${file}`,
        "--label",
        `b/${file}`,
        join(DASHBOARD, file),
        after,
      ],
    });
    console.log(`\n${diff.stdout.toString()}`);
  }
} else {
  for (const [file, out] of written) {
    writeFileSync(join(DASHBOARD, file), out);
  }
  console.log(`\nwrote ${written.size} file(s)`);
}
