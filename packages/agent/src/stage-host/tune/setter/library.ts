/**
 * What a library's component may add to a class it is given, read off its
 * own source in the packages (Tune's write under a width, elsewhere.ts).
 *
 * Most libraries hand a class on to the element as they got it, through
 * code no walk follows (a state class's props, `mergeProps`). A utility
 * class one adds has to stand written somewhere in what it runs: so every
 * string of the component's file, and of each file it imports, is read
 * first. Where none holds a class that sets what the step does, the library
 * adds none, whatever its code does with the one it is given.
 */

import { statSync } from "node:fs";
import { Effect } from "effect";
import type { Code, Node } from "../source";
import { nodeAt } from "../source";
import { placeIn, type Untold } from "./component-uses";
import { importsOfModule } from "./modules";
import { TuneProject } from "./project";
import { everyNode, listAt } from "./tags";

/** Every class-like word a component's source holds, each with a place it stands at; and a file of it that can't be read. */
interface Held {
  unread: Untold | null;
  words: Map<string, Untold>;
}

const NODE_MODULES = "/node_modules/";
const SOURCE = /\.(?:svelte|vue|astro|[cm]?[jt]sx?)$/u;
/** The frameworks' own runtimes: they draw what a component gives them, and name no class. */
const RUNTIME =
  /\/node_modules\/(?:svelte|vue|@vue\/[^/]+|react|react-dom|scheduler|preact|solid-js)\//u;
const SPACES = /\s+/u;

/** Each component file's words, by its path, until the file itself changes: a package's files change together, as it is installed. */
const kept = new Map<string, { held: Held; mtime: number }>();

/** The text of a string, a template's run or an attribute's; null for any other node. */
function textIn(node: Node): string | null {
  switch (node.type) {
    case "Literal":
    case "StringLiteral":
      return typeof node.value === "string" ? node.value : null;
    case "TemplateElement": {
      const cooked = (node.value as { cooked?: unknown } | undefined)?.cooked;
      return typeof cooked === "string" ? cooked : null;
    }
    case "Text":
      return typeof node.data === "string" ? node.data : null;
    default:
      return null;
  }
}

/** The words of `code`'s strings, added to `words`: what its imports name aside. */
function readWords(code: Code, words: Held["words"]): void {
  const sources = new Set(
    code.programs
      .flatMap((program) => listAt(program, "body"))
      .map((statement) => nodeAt(statement, "source"))
  );
  for (const root of [
    ...code.programs,
    ...(code.fragment ? [code.fragment] : []),
  ]) {
    for (const node of everyNode(root)) {
      const text = sources.has(node) ? null : textIn(node);
      for (const word of text?.split(SPACES) ?? []) {
        if (word && !words.has(word)) {
          words.set(word, placeIn(code, node.start));
        }
      }
    }
  }
}

/** What the library component written in `file` holds, with everything it runs. */
export const heldBy = Effect.fnUntraced(function* (
  file: string
): Effect.fn.Return<Held, never, TuneProject> {
  const mtime = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  const had = kept.get(file);
  if (had?.mtime === mtime) {
    return had.held;
  }
  const project = yield* TuneProject;
  const held: Held = { unread: null, words: new Map() };
  const files = [file];
  const seen = new Set(files);
  for (const one of files) {
    const code = yield* project
      .read(one)
      .pipe(Effect.orElseSucceed((): Code | null => null));
    if (!code) {
      held.unread ??= { file: one, line: null };
      continue;
    }
    readWords(code, held.words);
    for (const next of yield* importsOfModule(code)) {
      if (
        !seen.has(next) &&
        next.includes(NODE_MODULES) &&
        SOURCE.test(next) &&
        !RUNTIME.test(next)
      ) {
        seen.add(next);
        // Read after those before it, in this same loop.
        files.push(next);
      }
    }
  }
  kept.set(file, { held, mtime });
  return held;
});
