/**
 * The classes the project's styles list in an `@apply`, in any stylesheet
 * or component style under the root. Tailwind copies such a class's body
 * into the rule that lists it, so a write to the class moves what that rule
 * styles too, which the page reads as another rule's.
 */

import { readFileSync } from "node:fs";
import { sep } from "node:path";
import { SKIPPED, walkFiles } from "./callers";
import { baseOf } from "./tailwind";

const STYLED = /\.(?:svelte|vue|astro|css|pcss|postcss|scss|less)$/u;
const APPLY = /@apply\s+([^;{}]+)/gu;
const SPACES = /\s+/u;
const BANG = /^!|!$/gu;

/** The classes each file under a root applies, by the root: read whole once, then a file at a time as each changes. */
const kept = new Map<string, Map<string, string[]>>();

/** The classes file `file` lists in an `@apply`, without variants or `!`; none where it is gone. */
function appliedIn(file: string): string[] {
  let text: string;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return [...text.matchAll(APPLY)].flatMap((one) =>
    (one[1] ?? "")
      .split(SPACES)
      .filter((name) => name && name !== "!important")
      .map((name) => baseOf(name).base.replace(BANG, ""))
  );
}

/** Whether a style under `root` applies one of the classes `names`. */
export function isApplied(root: string, names: readonly string[]): boolean {
  let files = kept.get(root);
  if (!files) {
    files = new Map(
      walkFiles(root, STYLED).map((file) => [file, appliedIn(file)])
    );
    kept.set(root, files);
  }
  return [...files.values()].some((list) =>
    names.some((name) => list.includes(name))
  );
}

/** A style the dev server saw change, come or go: read again under each root it stands in. */
export function appliedMoved(file: string): void {
  if (!STYLED.test(file)) {
    return;
  }
  for (const [root, files] of kept) {
    const under = file.startsWith(`${root}${sep}`)
      ? file.slice(root.length + 1).split(sep)
      : null;
    if (under && !under.some((name) => SKIPPED.has(name))) {
      files.set(file, appliedIn(file));
    }
  }
}
