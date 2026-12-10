// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/layers-to-kit.ts [--dry]`: a hover, a press, an
 * open or a chosen fill is the control surface's layer, never drawn by hand
 * (house/no-hand-control-layer; the decisions ledger, M4). It applies
 * design/ledger/person-reads.md's "Control layers, sorted onto the kit"
 * site by site: each line names a file:line, the class the rule found, its
 * kind and why.
 *
 *   row       the hand layer goes, the row takes `press-tint`, and its list
 *             (`host=<line>`, a box a shadow root can stand in) takes the
 *             kit's highlight (`highlight({ rows, selected })`), its hover
 *             gliding from row to row
 *   drop      the hand layer goes: the kit part the element already is
 *             draws it (Elevated's `press`, a control's open layer, the
 *             kit chip's press)
 *   press     the hand layer goes and the element's Elevated recipe takes
 *             its `press` look, which draws it
 *   pressable a press scale by hand becomes the house's `pressable`
 *   here      a hollow mark's fill becomes `ground-here`, the ground it
 *             stands on
 *   glass     a see-through backing becomes `glass-here`
 *   below     a fade over a well beside it becomes `ground-below`
 *   when      a state's ground by hand goes and the kit recipe draws that
 *             state, scoped by the condition the component already holds
 *             (`when=<expression>`, `recipe=<call>`)
 *   mount     a control drawn by hand becomes the kit part that draws it
 *             (`as=Button`, `as=Input`): the tag is renamed, its own class
 *             list goes but for what only places it (`keep=`), its look
 *             is the part's props (`props=`), `bind:this` becomes the
 *             part's `bind:ref`, and the part is imported
 *   hand      nothing: a markup change this list names and makes by hand
 *             (a pick become the kit ToggleGroup, the channel cards the
 *             kit OptionGroup, a clone made in script, Rail into the kit)
 *   left      nothing: named, with why (what no decided recipe fits)
 *
 * A `row` may say what else of its hand layer goes (`drop=`, the `::before`
 * a layer was drawn on) and what it takes (`add=`). Its list is `host=` (a
 * box in the row's file, or `<file>:<line>` in its caller's (several,
 * parted by commas, for a row its callers list in several places), whose
 * highlight's rows it sets once more if it has one), or `wrap=<file>:<line>`
 * (`<from>-<to>`), the tags there wrapped in a box of the caller's own that
 * hosts it, for a list a `ul` alone holds; `axis=xy` for a grid.
 *
 * A line whose class is no longer where it names was applied already and
 * is passed over. Safe to run twice.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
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
interface Sorted {
  args: Record<string, string>;
  cls: string;
  file: string;
  kind: string;
  line: number;
}

const LIST = join(ROOT, "design/ledger/person-reads.md");
const SECTION = "## Control layers, sorted onto the kit";
const LINE =
  /^- `src\/(.+?):(\d+)` `([^`]+)` \*\*([a-z-]+)\*\*(?: \(((?:[^()]|\([^()]*\))*)\))?: /u;
const ARG = /(\w+)=(?:"([^"]*)"|'([^']*)'|(\S+))/gu;

function sortedSites(): Sorted[] {
  const text = readFileSync(LIST, "utf8");
  const from = text.indexOf(SECTION);
  if (from < 0) {
    throw new Error(`${LIST}: no "${SECTION}" section`);
  }
  const next = text.indexOf("\n## ", from + SECTION.length);
  return text
    .slice(from, next < 0 ? undefined : next)
    .split("\n")
    .flatMap((line) => {
      const m = LINE.exec(line);
      if (!m) {
        return [];
      }
      const args: Record<string, string> = {};
      for (const a of (m[5] ?? "").matchAll(ARG)) {
        args[a[1] as string] = a[2] ?? a[3] ?? a[4] ?? "";
      }
      return [
        {
          file: `src/${m[1]}`,
          line: Number(m[2]),
          cls: m[3] as string,
          kind: m[4] as string,
          args,
        },
      ];
    });
}

const { eachNode } = lintModel as {
  eachNode: (m: unknown, visit: (n: Node) => void) => void;
};
const TAGS = new Set([
  "RegularElement",
  "SvelteElement",
  "Component",
  "SvelteComponent",
]);

/** The innermost tag whose own attributes hold `at`. */
function tagAt(m: unknown, at: number): Node {
  let best: Node | null = null;
  eachNode(m, (n) => {
    if (!TAGS.has(n.type) || n.start > at || at >= n.end) {
      return;
    }
    const open = (n.attributes as Node[]).at(-1)?.end ?? n.start;
    if (at <= open && (!best || n.start > best.start)) {
      best = n;
    }
  });
  if (!best) {
    throw new Error(`no tag holds ${at}`);
  }
  return best;
}

/** The first tag that opens on `line`. */
function tagOnLine(m: unknown, text: string, line: number): Node {
  let found: Node | null = null;
  eachNode(m, (n) => {
    if (TAGS.has(n.type) && lineAt(text, n.start) === line && !found) {
      found = n;
    }
  });
  if (!found) {
    throw new Error(`no tag opens on line ${line}`);
  }
  return found;
}

/** Where a tag's opening `>` (or `/>`) stands. */
function openEnd(text: string, tag: Node): number {
  const last = (tag.attributes as Node[]).at(-1)?.end ?? tag.start + 1;
  const close = text.indexOf(">", last);
  return text[close - 1] === "/" ? close - 1 : close;
}

/** The class attribute of a tag. */
const classOf = (tag: Node): Node | undefined =>
  (tag.attributes as Node[]).find(
    (a) => a.type === "Attribute" && a.name === "class"
  );

/** The edit that adds a word at the start of a tag's first class string, unless it is there. */
function addWord(
  text: string,
  m: unknown,
  tag: Node,
  word: string
): Edit | null {
  const attr = classOf(tag);
  if (!attr) {
    throw new Error(`<${tag.name}> has no class to take ${word}`);
  }
  if (
    new RegExp(`(?:^|[\\s"'\`])${word}(?=$|[\\s"'\`])`, "u").test(
      text.slice(attr.start, attr.end)
    )
  ) {
    return null;
  }
  let first: Node | null = null;
  eachNode(m, (n) => {
    if (
      !first &&
      (n.type === "Text" ||
        n.type === "Literal" ||
        n.type === "TemplateElement") &&
      n.start >= attr.start &&
      n.end <= attr.end
    ) {
      first = n;
    }
  });
  if (!first) {
    throw new Error(`<${tag.name}>'s class holds no string`);
  }
  const at =
    (first as Node).start + ((first as Node).type === "Literal" ? 1 : 0);
  return { start: at, end: at, text: `${word} ` };
}

/** A recipe call's options object on a tag's class (`elevatedVariants({ … })`). */
function recipeOptions(m: unknown, tag: Node, callee: string): Node {
  const attr = classOf(tag);
  let found: Node | null = null;
  eachNode(m, (n) => {
    if (
      !found &&
      n.type === "CallExpression" &&
      n.callee?.name === callee &&
      attr &&
      n.start >= attr.start &&
      n.end <= attr.end
    ) {
      [found] = n.arguments;
    }
  });
  if (!found) {
    throw new Error(`<${tag.name}> has no ${callee}(…)`);
  }
  return found;
}

const HIGHLIGHT = "#lib/components/ui/highlight/highlight.svelte.js";

/** The import of `name` from `from` added to the instance script, unless it is there. */
function importEdit(text: string, name: string, from: string): Edit | null {
  if (
    new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`, "u").test(
      text
    )
  ) {
    return null;
  }
  const script = /<script(?![^>]*\bmodule\b)[^>]*>/u.exec(text);
  if (!script) {
    throw new Error("no instance script to import into");
  }
  const from0 = script.index + script[0].length;
  const close = text.indexOf("</script>", from0);
  const imports = [
    ...text.slice(from0, close).matchAll(/^\s*import[\s\S]*?;$/gmu),
  ];
  const at =
    from0 + ((imports.at(-1)?.index ?? 0) + (imports.at(-1)?.[0].length ?? 0));
  return { start: at, end: at, text: `\n  import { ${name} } from "${from}";` };
}

const tally = new Tally();
const edits = new Edits();
const imports = new Map<string, Set<string>>();
interface Host {
  axis?: string;
  rows: string;
  selected?: string;
  /** The last line of what a wrapped host holds (`wrap=`), else none. */
  to?: number;
  wrap: boolean;
}
const hosts = new Map<string, Map<number, Host>>();
/** Each tag mounted as a kit part already, by file and offset. */
const mounted = new Map<string, Set<number>>();

/** A selector as a string literal, in single quotes where it holds a double one. */
const quoted = (value: string) =>
  value.includes('"') && !value.includes("'")
    ? `'${value}'`
    : JSON.stringify(value);

/** Where a host stands: `<line>` in the row's file, or `<file>:<line>`. */
function placeOf(
  value: string,
  file: string
): { file: string; line: number; to?: number } {
  const [where, lines] = value.includes(":")
    ? [`src/${value.split(":")[0]}`, value.split(":")[1] as string]
    : [file, value];
  const [from, to] = lines.split("-").map(Number);
  return { file: where, line: from as number, to };
}

/** The edits that take each class of `words` out of a tag's class attribute. */
function dropWords(text: string, tag: Node, words: string[]): Edit[] {
  const attr = classOf(tag);
  if (!attr) {
    return [];
  }
  const out: Edit[] = [];
  for (const word of words) {
    const re = new RegExp(
      `(?<=^|[\\s"'\`])${word.replace(/[.*+?^${}()|[\]\\/]/gu, "\\$&")}(?=$|[\\s"'\`])`,
      "gu"
    );
    const raw = text.slice(attr.start, attr.end);
    for (const m of raw.matchAll(re)) {
      const start = attr.start + (m.index ?? 0);
      out.push(dropOf(text, { start, end: start + word.length }));
    }
  }
  return out;
}

const KIT: Record<string, string> = {
  Button: "#lib/components/ui/button/index.js",
  Input: "#lib/components/ui/input/index.js",
};

/**
 * The edits that mount a tag as a kit part: renamed (its closing tag too),
 * its class list kept only for what places it, its look the part's props,
 * `bind:this` the part's `bind:ref`, a button's own `type="button"` gone
 * (the part's default).
 */
function mountEdits(
  text: string,
  tag: Node,
  as: string,
  props: string,
  keep: string[]
): Edit[] {
  const out: Edit[] = [];
  const name = tag.name as string;
  out.push({
    start: tag.start + 1,
    end: tag.start + 1 + name.length,
    text: props ? `${as} ${props}` : as,
  });
  for (const a of tag.attributes as Node[]) {
    if (a.type === "Attribute" && a.name === "class") {
      out.push(
        keep.length
          ? { start: a.start, end: a.end, text: `class="${keep.join(" ")}"` }
          : dropOf(text, a)
      );
    } else if (a.type === "BindDirective" && a.name === "this") {
      out.push({
        start: a.start,
        end: a.start + "bind:this".length,
        text: "bind:ref",
      });
    } else if (
      a.type === "Attribute" &&
      a.name === "type" &&
      text.slice(a.start, a.end) === 'type="button"'
    ) {
      out.push(dropOf(text, a));
    }
  }
  const close = `</${name}>`;
  if (text.slice(tag.end - close.length, tag.end) === close) {
    out.push({ start: tag.end - close.length + 2, end: tag.end - 1, text: as });
  }
  return out;
}

const byFile = new Map<string, Sorted[]>();
for (const site of sortedSites()) {
  byFile.set(site.file, [...(byFile.get(site.file) ?? []), site]);
}

for (const [file, sites] of byFile) {
  if (!existsSync(join(DASHBOARD, file))) {
    for (const site of sites) {
      tally.leave(`${file}:${site.line} ${site.cls}`, "its file is gone");
    }
    continue;
  }
  const m = modelOf(file);
  const text = read(file);
  const found = (
    house.controlLayers(m, { file }) as { start: number; end: number }[]
  ).map((f) => ({
    ...f,
    name: text.slice(f.start, f.end),
    line: lineAt(text, f.start),
  }));
  for (const site of sites) {
    const place = `${file}:${site.line} ${site.cls}`;
    if (site.kind === "left") {
      tally.leave(place, "left, as the list says");
      continue;
    }
    if (site.kind === "hand") {
      tally.leave(place, "by hand, as the list says");
      continue;
    }
    const at = found.filter((f) => f.line === site.line && f.name === site.cls);
    if (at.length === 0) {
      tally.leave(place, "not on its line: applied already, or moved");
      continue;
    }
    for (const f of at) {
      const { variants } = split(f.name);
      const prefix = variants.length ? `${variants.join(":")}:` : "";
      const swap = (word: string) =>
        edits.add(file, {
          start: f.start,
          end: f.end,
          text: `${prefix}${word}`,
        });
      switch (site.kind) {
        case "here":
          swap("ground-here");
          break;
        case "glass":
          edits.add(file, { start: f.start, end: f.end, text: "glass-here" });
          break;
        case "below":
          edits.add(file, { start: f.start, end: f.end, text: "ground-below" });
          break;
        case "pressable":
          edits.add(file, { start: f.start, end: f.end, text: "pressable" });
          break;
        case "drop":
          edits.add(file, dropOf(text, f));
          break;
        case "press": {
          edits.add(file, dropOf(text, f));
          const options = recipeOptions(
            m,
            tagAt(m, f.start),
            "elevatedVariants"
          );
          if (!/\bpress:/u.test(text.slice(options.start, options.end))) {
            edits.add(file, {
              start: options.start + 1,
              end: options.start + 1,
              text: " press: true,",
            });
          }
          break;
        }
        case "row": {
          edits.add(file, dropOf(text, f));
          const tag = tagAt(m, f.start);
          for (const e of dropWords(
            text,
            tag,
            (site.args.drop ?? "").split(/\s+/u).filter(Boolean)
          )) {
            edits.add(file, e);
          }
          for (const word of [
            "press-tint",
            ...(site.args.add ?? "").split(/\s+/u),
          ]
            .filter(Boolean)
            .reverse()) {
            const e = addWord(text, m, tag, word);
            if (e) {
              edits.add(file, { ...e, text: e.text });
            }
          }
          const where = site.args.host ?? site.args.wrap;
          for (const one of where ? where.split(",") : []) {
            const spot = placeOf(one, file);
            const map = hosts.get(spot.file) ?? new Map();
            map.set(spot.line, {
              rows: site.args.rows ?? "",
              selected: site.args.selected,
              axis: site.args.axis,
              wrap: site.args.wrap !== undefined,
              to: spot.to,
            });
            hosts.set(spot.file, map);
          }
          break;
        }
        case "mount": {
          const tag = tagAt(m, f.start);
          const done = mounted.get(file) ?? new Set();
          if (done.has(tag.start)) {
            break;
          }
          done.add(tag.start);
          mounted.set(file, done);
          const as = site.args.as ?? "Button";
          for (const e of mountEdits(
            text,
            tag,
            as,
            site.args.props ?? "",
            (site.args.keep ?? "").split(/\s+/u).filter(Boolean)
          )) {
            edits.add(file, e);
          }
          imports.set(file, (imports.get(file) ?? new Set()).add(as));
          break;
        }
        case "when": {
          // The hand ground goes; the recipe joins the class list under the
          // condition the component already holds.
          const tag = tagAt(m, f.start);
          const attr = classOf(tag);
          if (!attr) {
            throw new Error(`${place}: no class`);
          }
          const { value } = attr;
          const piece = `${site.args.when} && ${site.args.recipe}`;
          if (Array.isArray(value)) {
            const raw = text.slice(value[0].start, value.at(-1).end);
            edits.add(file, {
              start: attr.start,
              end: attr.end,
              text: `class={[${JSON.stringify(
                raw
                  .split(/\s+/u)
                  .filter((w) => w && w !== f.name)
                  .join(" ")
              )}, ${piece}]}`,
            });
          } else {
            const expr: Node = value.expression;
            if (expr.type !== "ArrayExpression") {
              throw new Error(`${place}: a class that is no list`);
            }
            edits.add(file, dropOf(text, f));
            edits.add(file, {
              start: expr.end - 1,
              end: expr.end - 1,
              text: `, ${piece}`,
            });
          }
          const name = /^(\w+)\(/u.exec(site.args.recipe ?? "")?.[1];
          if (name) {
            imports.set(file, (imports.get(file) ?? new Set()).add(name));
          }
          break;
        }
        default:
          throw new Error(`${place}: no kind "${site.kind}"`);
      }
      tally.count(site.cls.replace(/^.*:/u, ""), site.kind);
    }
  }
}

// Each list takes the kit's highlight, once.
for (const [file, map] of hosts) {
  const m = modelOf(file);
  const text = read(file);
  for (const [line, { rows, selected, axis, wrap, to }] of map) {
    const tag = tagOnLine(m, text, line);
    const options = `{ ${[
      axis && `axis: ${quoted(axis)}`,
      `rows: ${quoted(rows)}`,
      selected && `selected: ${quoted(selected)}`,
    ]
      .filter(Boolean)
      .join(", ")} }`;
    if (wrap) {
      // A list a `ul` alone holds: a box of the caller's own round it hosts.
      const last = to ? tagOnLine(m, text, to) : tag;
      const indent = /[ \t]*$/u.exec(text.slice(0, tag.start))?.[0] ?? "";
      edits.add(file, {
        start: tag.start,
        end: tag.start,
        text: `<div {@attach highlight(${options})}>\n${indent}`,
      });
      edits.add(file, {
        start: last.end,
        end: last.end,
        text: `\n${indent}</div>`,
      });
      imports.set(file, (imports.get(file) ?? new Set()).add("highlight"));
      continue;
    }
    const head = text.slice(tag.start, openEnd(text, tag));
    const had = /highlight\(\{[^}]*\}\)/u.exec(head);
    if (had) {
      // Its list hosts one already: its rows are these rows.
      if (!had[0].includes(rows)) {
        edits.add(file, {
          start: tag.start + had.index,
          end: tag.start + had.index + had[0].length,
          text: `highlight(${options})`,
        });
      }
      continue;
    }
    if (/^(?:ul|ol|li|button|a)$/u.test(tag.name ?? "")) {
      throw new Error(
        `${file}:${line} <${tag.name}> cannot host a shadow root: wrap it (\`wrap=\`)`
      );
    }
    const at = openEnd(text, tag);
    edits.add(file, {
      start: at,
      end: at,
      text: ` {@attach highlight(${options})}`,
    });
    imports.set(file, (imports.get(file) ?? new Set()).add("highlight"));
  }
}

const FROM: Record<string, string> = {
  ...KIT,
  highlight: HIGHLIGHT,
  wellVariants: "#lib/components/ui/well/index.js",
  elevatedVariants: "#lib/components/ui/elevated/index.js",
};

const written = new Map<string, string>();
for (const file of edits.files) {
  // A branch whose one class went (`selected && ""`) goes with it.
  let out = edits
    .preview(file, read(file))
    .replace(/\n[ \t]*[^\n,[\]]+ && "",?(?=\n)/gu, "");
  for (const name of imports.get(file) ?? []) {
    const e = importEdit(out, name, FROM[name] ?? "");
    if (e) {
      out = out.slice(0, e.start) + e.text + out.slice(e.end);
    }
  }
  written.set(file, out);
}

tally.print("layers-to-kit");
for (const [file, out] of written) {
  if (dry) {
    const after = join(process.env.TMPDIR ?? tmpdir(), "layers-after");
    writeFileSync(after, out);
    const diff = Bun.spawnSync({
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
      env: process.env,
    });
    console.log(`\n${diff.stdout.toString()}`);
  } else {
    writeFileSync(join(DASHBOARD, file), out);
  }
}
if (!dry) {
  console.log(`\nwrote ${written.size} file(s)`);
}
