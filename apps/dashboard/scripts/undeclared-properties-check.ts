/**
 * Part of `bun run check`: no style reads a custom property that nobody
 * declares. A `var(--x)` with no fallback whose property is declared nowhere
 * makes its whole declaration invalid when the browser computes it: the
 * element takes the inherited or initial value and nothing says so. Commit
 * fea8ce4f52 deleted four properties that were still read, and the
 * compaction line stopped drawing for twelve days.
 *
 * It reads the stylesheets, components and scripts of the dashboard and the
 * packages as written, each once, its comments left out, then compares what
 * they read with what they declare.
 *
 * A read is a `var(--x)` with no fallback, or a utility's shorthand for one
 * (`w-(--x)`, `text-(length:--x)`).
 *
 * A declaration, anywhere in the same files:
 *  - `--x: …` in a sheet, a `style` or a string of CSS, and `@property --x`;
 *  - `style:--x`, and a component's own `--x="…"` attribute;
 *  - a script's write: `setProperty("--x", …)`, a key `"--x"` of an object,
 *    and a constant that names the property to either, or to a template's
 *    declaration (`${OWN_REM}:1em` in a string of CSS);
 *  - either of these with a name a template finishes (`--pin-${name}:`),
 *    which declares every name that starts so;
 *  - a library's own ({@link LIBRARIES}), where its published code names it.
 *
 * It says that a property is declared somewhere, never that the element which
 * reads it stands under the one that declares it.
 *
 * Before it reads the tree it judges planted files, each reading a property
 * declared one of those ways or not at all, and stops unless it refuses
 * exactly the undeclared ones.
 *
 * Prints `file:line: --x`; exits 1 on any.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, repoFiles } from "../../../scripts/lib/repo-files";

// Read at run time beyond its imports; check.ts keys the check on them.
export const checkReads = ["apps/dashboard/", "packages/", "node_modules/"];

const SOURCES = ["apps/dashboard/src", "packages"];
const SOURCE = /\.(?:css|html|svelte|tsx?)$/u;
/** Generated types, which draw nothing, and the skills' templates, whose names an agent fills in. */
const SKIPPED = /\.(?:d|gen)\.ts$|^packages\/hub\/skills\//u;
const MODULES = join(import.meta.dir, "../node_modules");

/** The libraries whose own properties the house reads, by their prefix, and the published file that names them. */
const LIBRARIES = [
  { prefix: "--trees-", file: "@pierre/trees/dist/style.js" },
  { prefix: "--tw-", file: "tailwindcss/dist/lib.js" },
];

/** A comment, which opens after a space or a bracket: a glob's `**\/*` opens none, nor an address's `//`. */
const COMMENT =
  /(?<![^\s{}()[\];,>])(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*)|<!--[\s\S]*?-->/gu;

const READS = [/var\(\s*(--[\w-]+)\s*\)/gu, /-\((?:[\w-]+:)?(--[\w-]+)\)/gu];
const DECLARES = [
  // `--x: …`, but not a query's `style(--x: …)`.
  /(?<![\w-]|style\()(--[\w-]+)\s*:/gu,
  /@property\s+(--[\w-]+)/gu,
  /\bstyle:(--[\w-]+)/gu,
  /\s(--[\w-]+)=["{]/gu,
  /\bsetProperty\(\s*["'`](--[\w-]+)["'`]/gu,
  // A key of an object, but not a choice's first answer (`a ? "--x" : b`).
  /(?<!\?\s*)["'`](--[\w-]+)["'`]\]?\s*:/gu,
];
/** A declaration whose name a template finishes. */
const FAMILY =
  /(?:\bsetProperty\(\s*`(--[\w-]+-)\$\{|(?<![\w-])(--[\w-]+-)\$\{[^}]*\}`?\]?\s*:)/gu;
/** A constant that names a property, and a constant named where a property is written. */
const CONSTANT = /\bconst\s+(\w+)\s*=\s*["'`](--[\w-]+)["'`]/gu;
const WRITTEN = /\bsetProperty\(\s*(\w+)\s*,|\[(\w+)\]\s*:|\$\{(\w+)\}\s*:/gu;

interface Read {
  file: string;
  line: number;
  name: string;
}

/** Whether a library's published code names the property. */
const published = new Map<string, string>();
const libraryNames = (name: string): boolean => {
  const library = LIBRARIES.find(({ prefix }) => name.startsWith(prefix));
  if (!library) {
    return false;
  }
  const code =
    published.get(library.file) ??
    readFileSync(join(MODULES, library.file), "utf8");
  published.set(library.file, code);
  return code.includes(name);
};

/** Every match of the patterns in a text: the name each one takes, by whichever group took it. */
function* named(
  text: string,
  patterns: readonly RegExp[]
): Generator<{ at: number; name: string }> {
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      yield {
        at: match.index,
        name: (match[1] ?? match[2] ?? match[3]) as string,
      };
    }
  }
}

/** The properties some files read and none declares, each where it is read. */
function undeclared(
  sources: Iterable<readonly [file: string, text: string]>
): Read[] {
  const reads: { at: number; file: string; name: string; text: string }[] = [];
  const declared = new Set<string>();
  const families = new Set<string>();
  const constants = new Map<string, string>();
  const written = new Set<string>();
  for (const [file, source] of sources) {
    // A file that names no property may still write one a constant names (top-layer.ts writes `${OWN_REM}:1em`, own-rem.ts names it).
    const names = source.includes("--");
    if (!(names || source.includes("${") || source.includes("setProperty"))) {
      continue;
    }
    // Blanked in place, so a read keeps its line.
    const text = source.replace(COMMENT, (comment) =>
      comment.replace(/[^\n]/gu, " ")
    );
    for (const { name } of named(text, [WRITTEN])) {
      written.add(name);
    }
    if (!names) {
      continue;
    }
    for (const read of named(text, READS)) {
      reads.push({ ...read, file, text });
    }
    for (const { name } of named(text, DECLARES)) {
      declared.add(name);
    }
    for (const { name } of named(text, [FAMILY])) {
      families.add(name);
    }
    for (const [, constant, name] of text.matchAll(CONSTANT)) {
      constants.set(constant as string, name as string);
    }
  }
  const starts = [...families];
  const byConstant = new Set(
    [...constants].filter(([one]) => written.has(one)).map(([, name]) => name)
  );
  const isDeclared = (name: string): boolean =>
    declared.has(name) ||
    byConstant.has(name) ||
    starts.some((start) => name.startsWith(start)) ||
    libraryNames(name);
  return reads
    .filter(({ name }) => !isDeclared(name))
    .map(({ at, file, name, text }) => ({
      file,
      line: text.slice(0, at).split("\n").length,
      name,
    }));
}

/* ------------------------------------------------------------ the planted files */

/** Files that read a property declared each way there is, and one of each read of a property that is not. */
const PLANTED: [file: string, text: string][] = [
  [
    "sheet.css",
    `@property --registered { syntax: "*"; inherits: false; }
.a { --plain: 1px; width: var(--plain); height: var(--registered); }
.b { width: var(--written-by-script); height: var(--missing-with-fallback, 0px); }
.c { color: var(--gone-from-sheet); }
/* .d { --only-in-a-comment: 1px; color: var(--read-in-a-comment); } */
.e { color: var(--only-in-a-comment); }
@container style(--only-queried: 1) { .f { color: var(--only-queried); } }`,
  ],
  [
    "part.svelte",
    `<div style:--directive="1px" class="w-(--directive) text-(length:--gone-from-class)"></div>
<Part --attribute="1px" class="h-[calc(var(--attribute)*2)]" />
<p style="--inline: 1px; width: var(--inline)"></p>`,
  ],
  [
    "by-constant.ts",
    `// A file that names no property, writing the one a constant names.
const host = \`\${TEMPLATED}:1em;display:block\`;`,
  ],
  [
    "write.ts",
    `const NAMED = "--named-by-constant";
const UNUSED = "--named-and-never-written";
node.style.setProperty("--written-by-script", "1px");
node.style.setProperty(NAMED, "1px");
const vars = { "--keyed": "1px" };
const asked = wide ? "--only-chosen" : other;
const family = names.map((name) => \`--family-\${name}:\${of(name)}\`);
const TEMPLATED = "--named-in-a-template";
const css = \`a { width: var(--named-by-constant); height: var(--keyed); top: var(--family-one);
  left: var(--named-and-never-written); right: var(--only-chosen); bottom: var(--named-in-a-template); }\`;`,
  ],
];
const REFUSED = [
  "sheet.css:4: --gone-from-sheet",
  "sheet.css:6: --only-in-a-comment",
  "sheet.css:7: --only-queried",
  "part.svelte:1: --gone-from-class",
  "write.ts:10: --named-and-never-written",
  "write.ts:10: --only-chosen",
];
const said = ({ file, line, name }: Read): string => `${file}:${line}: ${name}`;
const planted = undeclared(PLANTED).map(said);
if (planted.join("\n") !== REFUSED.join("\n")) {
  console.error(
    `undeclared-properties: the planted files read wrong:\n${planted.join("\n")}\nwant:\n${REFUSED.join("\n")}`
  );
  process.exit(1);
}

/* ------------------------------------------------------------ the tree */

const files = repoFiles(SOURCES).filter(
  (file) => SOURCE.test(file) && !SKIPPED.test(file)
);
const missing = undeclared(
  files.map((file) => [file, readFileSync(join(ROOT, file), "utf8")] as const)
);
if (missing.length > 0) {
  console.error(
    "Custom properties read with no fallback and declared nowhere, so what reads them draws nothing. Declare the property where it is read, or read the token that means it:"
  );
  for (const read of missing) {
    console.error(`  ${said(read)}`);
  }
  process.exit(1);
}
console.log(
  `undeclared-properties: ${files.length} file(s), every property read is declared`
);
