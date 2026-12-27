/**
 * Whether a file still stands once a keep's edits are in it, asked before
 * anything is written: the edited text parsed by the file's own parser (the
 * project's Svelte, Vue or Astro compiler, Babel for a script, the
 * project's PostCSS for a stylesheet and a component's style block), and a
 * stylesheet's rules read for what its parser lets by and its build does
 * not: a rule with no selector, an `@apply` with no class or with one
 * Tailwind doesn't make, an `@utility` with nothing in it. Only what the edit brings is its own: a problem
 * the file had before is not counted against it.
 */

import { createRequire } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { STYLESHEET } from "@cawco/core/tune-files";
import { type CssParse, projectPostcss } from "./css-source";
import { parsersFrom } from "./parsers";
import { codeOf, type Parsers } from "./source";
import { type Tailwind, writtenBy } from "./tailwind";

const SPACES = /\s+/u;
const IMPORTANT = "!important";

type CssNode = ReturnType<CssParse>;

/** The project's parsers and PostCSS, loaded once a root. */
const kept = new Map<string, Promise<{ css: CssParse; parsers: Parsers }>>();
export const readersOf = (root: string) => {
  let had = kept.get(root);
  if (!had) {
    const { resolve } = createRequire(join(root, "package.json"));
    had = Promise.all([
      projectPostcss(root),
      parsersFrom({
        package: (name, subpath) =>
          pathToFileURL(resolve(subpath ? join(name, subpath) : name)),
      }),
    ]).then(([css, parsers]) => ({ css, parsers }));
    kept.set(root, had);
  }
  return had;
};

/** What a node of a stylesheet breaks its build by; null for one that stands. */
function nodeProblem(node: CssNode, tw: Tailwind | null): string | null {
  if (node.type === "rule" && !node.selector?.trim()) {
    return "a rule with no selector";
  }
  // Tailwind refuses a utility with nothing in it (`@utility row-corners` is empty): a removal of every declaration a utility holds left one, and the page kept its old styles until the keep was put back.
  if (
    node.type === "atrule" &&
    node.name === "utility" &&
    (node.nodes ?? []).every((one) => one.type === "comment")
  ) {
    return `an @utility ${node.params ?? ""} with nothing in it`;
  }
  if (node.type !== "atrule" || node.name !== "apply") {
    return null;
  }
  const classes = (node.params ?? "")
    .split(SPACES)
    .filter((one) => one && one !== IMPORTANT);
  if (classes.length === 0) {
    return "an @apply with no class";
  }
  const unmade = tw && classes.find((one) => writtenBy(tw, one) === null);
  return unmade
    ? `an @apply of ${unmade}, a class Tailwind doesn't make`
    : null;
}

/** Why a parser read no file: PostCSS says it apart from the path its message leads with. */
const unparsed = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  return "reason" in error && typeof error.reason === "string"
    ? error.reason
    : error.message;
};

/** Every problem of a stylesheet's text: why it doesn't parse, or what its rules break. */
function sheetProblems(
  css: CssParse,
  file: string,
  text: string,
  tw: Tailwind | null
): string[] {
  const out: string[] = [];
  const walk = (node: CssNode): void => {
    const problem = nodeProblem(node, tw);
    if (problem) {
      out.push(problem);
    }
    node.nodes?.forEach(walk);
  };
  try {
    walk(css(text, { from: file }));
  } catch (error) {
    out.push(unparsed(error));
  }
  return out;
}

/** Every problem of a file's text. */
function problemsOf(
  { css, parsers }: { css: CssParse; parsers: Parsers },
  file: string,
  text: string,
  tw: Tailwind | null
): string[] {
  if (STYLESHEET.test(file)) {
    return sheetProblems(css, file, text, tw);
  }
  try {
    return codeOf(file, text, parsers).styles.flatMap((block) =>
      sheetProblems(css, file, block.text, tw)
    );
  } catch (error) {
    return [unparsed(error)];
  }
}

/** What file `file` (absolute) breaks by once its text `before` is `after`; null where it stands as it did. */
export async function brokenBy(
  root: string,
  file: string,
  before: string,
  after: string,
  tw: Tailwind | null
): Promise<string | null> {
  const readers = await readersOf(root);
  const brought = problemsOf(readers, file, after, tw);
  if (brought.length === 0) {
    return null;
  }
  const had = problemsOf(readers, file, before, tw);
  for (const one of had) {
    const at = brought.indexOf(one);
    if (at !== -1) {
      brought.splice(at, 1);
    }
  }
  return brought[0] ?? null;
}
