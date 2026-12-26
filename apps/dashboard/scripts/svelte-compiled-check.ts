/**
 * Part of `bun run check`: what Svelte's compiler says of every component
 * and nothing else in the check reads.
 *
 * **No scoped style rule is pruned without anyone knowing** (the dashboard's
 * `src/`). Svelte drops a rule whose selector matches no element it can see
 * in the component, and writes it into the compiled stylesheet as
 * `/* (unused) … *\/`. A rule on an attribute only script sets (tab-drag's
 * `data-lifted`), or on a class no markup carries any more, is such a rule,
 * and the product then never draws it. The type check reads no CSS, so it
 * does not prove no declaration was lost; this reads the compiler's own
 * output. Each `(unused)` rule is listed with its file and line.
 *
 * **No syntax Svelte has deprecated** (every component of the repository):
 * `{@const}`, `use:`, `class:`, `{#await}`, a legacy event or slot. The
 * compiler warns of each and builds on, so one written from habit stays
 * until the major that drops it. Any warning whose code says `deprecated`
 * fails, so one a later release adds fails as that release comes in. The
 * compiler's own words name what replaces it. One file is exempt, by name
 * and for its `class:` alone ({@link PLANTED}), and must be caught, so a run
 * that reads no warning fails.
 *
 * **No value the page reads and never hears change** (every component of the
 * repository, `non_reactive_update`): a plain variable the markup reads,
 * written after it is drawn. The page keeps what it drew first, or draws the
 * next thing from the value before.
 *
 * A `svelte-ignore` of either fails too: it would silence what it names.
 *
 * Every component goes through the project's preprocess and compiler options
 * as vite.config.ts gives them to sveltekit() (`vitePreprocess()`,
 * `experimental.async`), then `compile` with `dev: true` and
 * `css: "external"`; one that does not compile fails. Each is judged alone,
 * so files named to it are the ones it reads, and {@link PLANTED}.
 */
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { compile, preprocess } from "svelte/compiler";
import { ROOT, repoFiles } from "../../../scripts/lib/repo-files";
import { besideOf } from "../../../scripts/lib/ui-mocks";

// Read at run time beyond its imports: the components, the sheets a
// `<style>` imports, and the configs Vite and PostCSS find where the check
// runs, the repository's root; check.ts keys the check on them.
export const checkReads = [
  "**/*.svelte",
  "**/*.css",
  "vite.config.*",
  "postcss.config.*",
];

/** The dashboard's own components, whose style rules are the product's. */
const SRC = join(ROOT, "apps/dashboard/src");
/** A `class:` directive written on purpose: the design lint's planted mistakes, which prove its rules read a class set by one. */
const PLANTED = join(ROOT, "scripts/lint/fixtures/design/planted.svelte");
const PLANTED_CODE = "class_directive_deprecated";
const UNUSED = "/* (unused) ";
const STYLE_OPEN = /<style[\s>]/u;
const DEPRECATED = /(?:^|_)deprecated(?:_|$)/u;
const MISSED = "non_reactive_update";
const IGNORED =
  /svelte-ignore\s[^\n]*?\b(\w*_deprecated\w*|non_reactive_update)\b/gu;

const preprocessors = vitePreprocess();
const pruned: string[] = [];
const deprecated: string[] = [];
const missed: string[] = [];
const ignored: string[] = [];
const broken: string[] = [];
let planted = false;

/** The source line of each pruned rule, found in order in the `<style>`. */
function prunedRules(source: string, css: string, file: string): string[] {
  const out: string[] = [];
  const styleAt = source.search(STYLE_OPEN);
  let from = styleAt;
  let at = css.indexOf(UNUSED);
  while (at !== -1) {
    const rule = css.slice(at + UNUSED.length);
    const selector = rule.slice(0, rule.indexOf("{")).trim();
    const found = source.indexOf(selector, from);
    if (found === -1) {
      throw new Error(
        `${file}: pruned rule "${selector}" not found in its <style>`
      );
    }
    from = found + selector.length;
    const line = source.slice(0, found).split("\n").length;
    out.push(`  ${file}:${line}: ${selector.replace(/\s+/gu, " ")}`);
    at = css.indexOf(UNUSED, at + UNUSED.length);
  }
  return out;
}

/** Each `svelte-ignore` in `source` of a warning this check fails on. */
const silenced = (source: string, file: string): string[] =>
  [...source.matchAll(IGNORED)].map((found) => {
    const line = source.slice(0, found.index).split("\n").length;
    return `  ${file}:${line}: ${found[1]}`;
  });

/** Compiles one component and records what Svelte says of it. */
async function check(path: string): Promise<void> {
  const file = relative(process.cwd(), path);
  const source = readFileSync(path, "utf8");
  try {
    const { code } = await preprocess(source, preprocessors, {
      filename: path,
    });
    const { css, warnings } = compile(code, {
      filename: path,
      dev: true,
      css: "external",
      experimental: { async: true },
    });
    for (const { code: warned, message, start } of warnings) {
      const said = `  ${file}:${start?.line ?? 1}: ${message.split("\n")[0]}`;
      if (path === PLANTED && warned === PLANTED_CODE) {
        planted = true;
      } else if (DEPRECATED.test(warned)) {
        deprecated.push(said);
      } else if (warned === MISSED) {
        missed.push(said);
      }
    }
    ignored.push(...silenced(source, file));
    if (besideOf(path).startsWith(`${SRC}/`) && css?.code.includes(UNUSED)) {
      pruned.push(...prunedRules(source, css.code, file));
    }
  } catch (error) {
    broken.push(`  ${file}: ${(error as Error).message.split("\n")[0]}`);
  }
}

const named = process.argv.slice(2);
const paths = [
  ...new Set([
    ...(named.length > 0 ? named : repoFiles(["*.svelte"])).map((name) =>
      join(ROOT, name)
    ),
    PLANTED,
  ]),
];
await Promise.all(paths.map(check));
if (!planted) {
  console.error(
    `svelte-compiled-check: ${relative(process.cwd(), PLANTED)} must be caught (${PLANTED_CODE}): the compiler's warnings are not being read, or the file no longer needs its exemption`
  );
  process.exit(1);
}

const faults = [
  ["Components that did not compile:", broken],
  [
    "Scoped style rules Svelte pruned (no element it can see matches them, so they never apply):",
    pruned,
  ],
  [
    "Syntax Svelte has deprecated (each line says what to write instead):",
    deprecated,
  ],
  [
    "Values the page reads and never hears change (make each `$state`, or derive it):",
    missed,
  ],
  ["Warnings silenced that this check fails on (fix what each says):", ignored],
] as const;
for (const [title, list] of faults) {
  if (list.length > 0) {
    console.error(title);
    for (const one of list.sort()) {
      console.error(one);
    }
  }
}
if (faults.some(([, list]) => list.length > 0)) {
  console.error(
    `svelte-compiled-check: ${paths.length} file(s), ${pruned.length} pruned rule(s), ${deprecated.length} deprecated, ${missed.length} missed update(s), ${ignored.length} silenced, ${broken.length} not compiled`
  );
  process.exit(1);
}
console.log(
  `svelte-compiled-check: ${paths.length} file(s), no style rule pruned, nothing deprecated, no update missed`
);
