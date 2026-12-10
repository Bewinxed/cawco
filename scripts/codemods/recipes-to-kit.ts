// biome-ignore-all lint/performance/useTopLevelRegex: a codemod run by hand, never on a hot path.
/**
 * `bun scripts/codemods/recipes-to-kit.ts [--dry]`: feature code names no
 * surface utility (e3f4a9f604; house/no-recipe-outside-kit; the decisions
 * ledger, L4): a ladder or control recipe a feature names becomes the kit
 * part that draws it. It applies design/ledger/person-reads.md's "Ladder or
 * control recipes named in feature code" site by site: each line names a
 * file:line, the first recipe the rule found there, its kind and why.
 *
 *   call   the recipe words (`words=`) go from the string that holds them,
 *          and that string becomes the kit recipe written on the caller's
 *          own element (`call=`, its options `opts=`), the rest of the
 *          string its `class`: `class="a recess b"` becomes
 *          `class={wellVariants({ flush: true, class: "a b" })}`. With
 *          `when=`, the string keeps the rest and the recipe joins the
 *          class list under that condition.
 *   hand   nothing: a markup change the list names and makes by hand (a
 *          frame become the kit InputGroup, a trigger the kit Button).
 *
 * A line whose recipe is no longer where it names was applied already and
 * is passed over. Safe to run twice.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../lib/repo-files";
import {
  DASHBOARD,
  dry,
  Edits,
  house,
  lineAt,
  model as lintModel,
  modelOf,
  read,
  Tally,
} from "./lib/lint-sites";

interface Node {
  end: number;
  start: number;
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: Svelte's and acorn's ASTs, read by shape.
  [key: string]: any;
}
interface Listed {
  args: Record<string, string>;
  cls: string;
  file: string;
  kind: string;
  line: number;
}

const LIST = join(ROOT, "design/ledger/person-reads.md");
const SECTION = "## Ladder or control recipes named in feature code";
const LINE =
  /^- `src\/(.+?):(\d+)` `([^`]+)` \*\*([a-z-]+)\*\*(?: \(((?:[^()]|\([^()]*\))*)\))?: /u;
const ARG = /(\w+)=(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+))/gu;

function listed(): Listed[] {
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
        args[a[1] as string] = (a[2] ?? a[3] ?? a[4] ?? "").replace(
          /\\"/gu,
          '"'
        );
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
const STRINGS = new Set(["Text", "Literal", "TemplateElement"]);

/** The innermost string node that holds `at`, with the attribute it stands in. */
function stringAt(m: unknown, at: number): { node: Node; attr: Node | null } {
  let node: Node | null = null;
  let attr: Node | null = null;
  eachNode(m, (n) => {
    if (n.start > at || at >= n.end) {
      return;
    }
    if (n.type === "Attribute" && n.name === "class") {
      attr = n;
    }
    if (STRINGS.has(n.type) && (!node || n.start >= node.start)) {
      node = n;
    }
  });
  if (!node) {
    throw new Error(`no string holds ${at}`);
  }
  return { node, attr };
}

const FROM: Record<string, string> = {
  edgeVariants: "#lib/components/ui/elevated/index.js",
  elevatedVariants: "#lib/components/ui/elevated/index.js",
  stepVariants: "#lib/components/ui/elevated/index.js",
  wellVariants: "#lib/components/ui/well/index.js",
};

/** The import of `name` added to the instance script, unless it is there. */
function withImport(text: string, name: string): string {
  if (
    new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from`, "u").test(
      text
    )
  ) {
    return text;
  }
  const from = FROM[name];
  if (!from) {
    throw new Error(`no module for ${name}`);
  }
  const script = /<script(?![^>]*\bmodule\b)[^>]*>/u.exec(text);
  if (!script) {
    throw new Error("no instance script to import into");
  }
  const at = script.index + script[0].length;
  return `${text.slice(0, at)}\n  import { ${name} } from "${from}";${text.slice(at)}`;
}

/** The call that draws `words`, its class the rest of the string. */
function callOf(name: string, opts: string, rest: string): string {
  const parts = [opts, rest && `class: ${JSON.stringify(rest)}`].filter(
    Boolean
  );
  return `${name}({ ${parts.join(", ")} })`;
}

const tally = new Tally();
const edits = new Edits();
const imports = new Map<string, Set<string>>();

const byFile = new Map<string, Listed[]>();
for (const site of listed()) {
  byFile.set(site.file, [...(byFile.get(site.file) ?? []), site]);
}

for (const [file, sites] of byFile) {
  for (const site of sites.filter((s) => s.kind === "hand")) {
    tally.leave(
      `${file}:${site.line} ${site.cls}`,
      "by hand, as the list says"
    );
  }
  const calls = sites.filter((s) => s.kind === "call");
  if (calls.length === 0) {
    continue;
  }
  if (!existsSync(join(DASHBOARD, file))) {
    for (const site of calls) {
      tally.leave(`${file}:${site.line} ${site.cls}`, "its file is gone");
    }
    continue;
  }
  const m = modelOf(file);
  const text = read(file);
  const found = (
    house.recipesOutsideKit(m, { file }) as { start: number; end: number }[]
  ).map((f) => ({
    ...f,
    name: text.slice(f.start, f.end),
    line: lineAt(text, f.start),
  }));
  for (const site of calls) {
    const place = `${file}:${site.line} ${site.cls}`;
    const hit = found.find((f) => f.line === site.line && f.name === site.cls);
    if (!hit) {
      tally.leave(place, "not on its line: applied already, or moved");
      continue;
    }
    const { node, attr } = stringAt(m, hit.start);
    const quoted = node.type === "Literal";
    const inner = text.slice(
      node.start + (quoted ? 1 : 0),
      node.end - (quoted ? 1 : 0)
    );
    const words = new Set((site.args.words ?? site.cls).split(/\s+/u));
    const rest = inner
      .split(/\s+/u)
      .filter((w) => w && !words.has(w))
      .join(" ");
    const name = site.args.call as string;
    const opts = site.args.opts ?? "";
    const plain = node.type === "Text" && attr !== null;
    let replacement: string;
    if (site.args.when) {
      const piece = `${site.args.when} && ${callOf(name, opts, "")}`;
      replacement = plain
        ? `{[${JSON.stringify(rest)}, ${piece}]}`
        : `${JSON.stringify(rest)}, ${piece}`;
    } else {
      const call = callOf(name, opts, rest);
      replacement = plain ? `{${call}}` : call;
    }
    if (plain && attr) {
      // `class="…"`: the attribute's value, quotes and all, becomes an expression.
      edits.add(file, {
        start: attr.start,
        end: attr.end,
        text: `class=${replacement}`,
      });
    } else {
      edits.add(file, { start: node.start, end: node.end, text: replacement });
    }
    imports.set(file, (imports.get(file) ?? new Set()).add(name));
    tally.count([...words].join(" "), name);
  }
}

tally.print("recipes-to-kit");
let wrote = 0;
for (const file of edits.files) {
  let out = edits.preview(file, read(file));
  for (const name of imports.get(file) ?? []) {
    out = withImport(out, name);
  }
  if (dry) {
    const after = join(process.env.TMPDIR ?? tmpdir(), "recipes-after");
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
    wrote += 1;
  }
}
if (!dry) {
  console.log(`\nwrote ${wrote} file(s)`);
}
