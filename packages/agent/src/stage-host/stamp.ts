/**
 * Each element a React, Preact, Solid, Vue or Astro file writes, stamped
 * with its own place (`data-insp-path="<file>:<line>:<column>:<tag>"`, the
 * file from the project's root) by code-inspector's own transform (MIT),
 * for the stage's Vite plugin (host.ts `stamp`) and for `next dev`
 * (next-stamp/).
 *
 * - A component's tag is escaped: it carries no stamp, so a component's
 *   root falls back to its own place instead of its call site (Tune plan v3
 *   §3.3, Phase 0 check C3). In JSX and Astro that is a capitalised or a
 *   member tag (`<Button>`, `<UI.Box>`), as each language tells a component
 *   from an element. In Vue it is each tag the project's own SFC compiler
 *   resolves to a component (./vue-sfc.ts): `<my-button>` and
 *   `<router-link>` are, and a native custom element is not.
 * - Every stamp's file is from the root, the root's own stamps and the
 *   fallback form a component's root carries alike
 *   (`{__codeInspectorPath || "<file>…"}`).
 * - The stamped module comes with a source map back to the file as written:
 *   the transform only inserts text, and without a map every later column
 *   on a stamped line moved (React's `_debugStack` places among them).
 *
 * A file the transform can't stamp is served as written, and its toolchain
 * is told why once for each version of it (`warn`): code-inspector's parser
 * takes no Babel plugins of the caller's and refuses syntax the project's
 * own compiler takes (import attributes, `using`, a decorator's
 * `accessor`), and a stamper never turns a module that compiles into one
 * that doesn't. Its elements are placed as an unstamped file's are (a
 * React element from its fiber, preview overlay react-place.ts).
 * code-inspector's `transformCode` catches the error itself and hands the
 * source back as it was, as it does a file with no element; the build of
 * every bundle carrying this module turns that catch into a throw
 * (build.ts `codeInspectorAsUsed`), so the two read apart here.
 */
import { existsSync } from "node:fs";
import { sep } from "node:path";
import { transformCode } from "@code-inspector/core";
import MagicString, { type SourceMap } from "magic-string";
import { unmarked } from "./tune/text";
import { exactTags, type VueRead, vueComponentTags } from "./vue-sfc";

/** The tags a JSX or Astro file's stamp leaves alone: a component's (capitalised) and a member's (`UI.Box`). */
const COMPONENT_TAGS = [/^[A-Z]/u, /\./u];

/** What a file is to the stamp: JSX, Astro, or Vue with the project's own compiler to tell its components. */
export type StampKind =
  | { fileType: "jsx" }
  | { fileType: "astro" }
  | { fileType: "vue"; read: VueRead };

/** The tags `code`'s stamp leaves alone: a Vue file's are those its compiler resolves to components. */
const escapedIn = (code: string, file: string, kind: StampKind): RegExp[] =>
  kind.fileType === "vue"
    ? exactTags(vueComponentTags(kind.read(code, file)))
    : COMPONENT_TAGS;

/** A stamped module: its code and its map back to the file as written. */
export interface Stamped {
  code: string;
  map: SourceMap;
}

/** Each file whose stamp failed, with the version of it its toolchain was told of. */
const refused = new Map<string, string>();

/**
 * `source`, module `file`'s (absolute, under `root`), stamped; null where the
 * transform stamped nothing (a file with no element), and where it failed,
 * after `warn` was told why (once for each version of the file). Each place
 * is counted with no byte order mark, as Tune reads the file (tune/text.ts).
 */
export async function stampedModule(
  source: string,
  file: string,
  root: string,
  kind: StampKind,
  warn: (message: string) => void
): Promise<Stamped | null> {
  const code = unmarked(source);
  try {
    return await stamped(code, file, root, kind);
  } catch (error) {
    if (refused.get(file) !== code) {
      refused.set(file, code);
      warn(
        `CawCo serves ${file} unstamped, so Tune places its elements without a stamp: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    return null;
  }
}

/** `code` of `file` stamped; null where it has no element; a throw where the transform failed. */
async function stamped(
  code: string,
  file: string,
  root: string,
  kind: StampKind
): Promise<Stamped | null> {
  if (!existsSync(file)) {
    // The transform stamps only a file on disk, and hands any other back as it is.
    throw new Error(
      "it isn't on disk, and code-inspector stamps only a file that is."
    );
  }
  const out = await transformCode({
    content: code,
    filePath: file,
    fileType: kind.fileType,
    escapeTags: escapedIn(code, file, kind),
    pathType: "absolute",
  });
  if (out === code) {
    return null;
  }
  const fromRoot = rootCut(root);
  const written = new MagicString(code);
  for (const [at, text] of insertionsOf(code, out)) {
    written.appendLeft(at, fromRoot(text));
  }
  return {
    code: written.toString(),
    map: written.generateMap({
      hires: "boundary",
      source: file,
      includeContent: true,
    }),
  };
}

/**
 * The cut of `root` off a stamp's file, in each form an insertion carries it:
 * the attribute's text and the fallback's JavaScript string (escaped as
 * JSON, which differs on Windows).
 */
const rootCut = (root: string): ((text: string) => string) => {
  const prefixes = [
    `"${root}${sep}`,
    JSON.stringify(`${root}${sep}`).slice(0, -1),
  ];
  return (text) =>
    prefixes.reduce((cut, prefix) => cut.split(prefix).join('"'), text);
};

/**
 * Where the transform inserted text into `code` to make `out`: each
 * insertion's offset in `code` and its text. It only inserts, and never a
 * line break (a stamp is a one-line attribute, prop or argument), so lines
 * pair one to one.
 */
function insertionsOf(code: string, out: string): [number, string][] {
  const from = code.split("\n");
  const to = out.split("\n");
  if (from.length !== to.length) {
    throw new Error(
      `code-inspector's stamp changed ${from.length} lines into ${to.length}; it only inserts within a line.`
    );
  }
  const insertions: [number, string][] = [];
  let offset = 0;
  for (const [n, line] of from.entries()) {
    const into = to[n] ?? "";
    if (line !== into) {
      for (const [at, text] of lineInsertions(line, into)) {
        insertions.push([offset + at, text]);
      }
    }
    offset += line.length + 1;
  }
  return insertions;
}

/**
 * Past this many cells (characters of the line × characters inserted into
 * it) a line is aligned at each character's first match instead of
 * {@link fewestRuns}: a whole file's markup on one line. Ours: a line of a
 * few hundred characters takes a few thousand.
 */
// @limit work: the cells one line's alignment walks, ours
const ALIGN_CELLS = 2_000_000;

/**
 * How `into` is `line` with text inserted: each insertion's offset in
 * `line` and its text, as few insertions as align the two.
 */
function lineInsertions(line: string, into: string): [number, string][] {
  let head = 0;
  while (head < line.length && line[head] === into[head]) {
    head += 1;
  }
  let tail = 0;
  while (
    tail < line.length - head &&
    line.at(-1 - tail) === into.at(-1 - tail)
  ) {
    tail += 1;
  }
  const kept = line.slice(head, line.length - tail);
  const made = into.slice(head, into.length - tail);
  const added = made.length - kept.length;
  if (added < 0) {
    throw new Error(
      "code-inspector's stamp removed text from a line; it only inserts."
    );
  }
  const matched =
    kept.length * (added + 1) > ALIGN_CELLS
      ? firstMatches(kept, made)
      : fewestRuns(kept, made);
  const insertions: [number, string][] = [];
  let next = 0;
  for (const [i, at] of matched.entries()) {
    if (at > next) {
      insertions.push([head + i, made.slice(next, at)]);
    }
    next = at + 1;
  }
  if (next < made.length) {
    insertions.push([head + kept.length, made.slice(next)]);
  }
  return insertions;
}

/** Where each character of `kept` stands in `made`, at its first match after the last. */
function firstMatches(kept: string, made: string): number[] {
  const at: number[] = [];
  let j = 0;
  for (const char of kept) {
    while (j < made.length && made[j] !== char) {
      j += 1;
    }
    if (j === made.length) {
      throw new Error("code-inspector's stamp changed a line's own text.");
    }
    at.push(j);
    j += 1;
  }
  return at;
}

/**
 * Where each character of `kept` stands in `made`, so that the text left
 * between them falls in the fewest runs: each insertion is one run, and an
 * alignment that splits one is wrong. By each character's shift (how many
 * inserted characters stand before it), a run starting where the shift
 * grows: a row of runs so far per shift, for one character after another.
 */
function fewestRuns(kept: string, made: string): number[] {
  const width = made.length - kept.length + 1;
  // The shift of the character before, for each character at each shift.
  const from = new Int32Array(kept.length * width).fill(-1);
  let runs = firstRow(kept, made, width);
  for (let i = 1; i < kept.length; i += 1) {
    runs = nextRow(kept, made, i, runs, from.subarray(i * width));
  }
  let shift = lastShift(runs);
  const at = new Array<number>(kept.length);
  for (let i = kept.length - 1; i >= 0; i -= 1) {
    at[i] = i + shift;
    shift = from[i * width + shift] ?? -1;
  }
  return at;
}

/** No alignment through this character at this shift. */
const NONE = Number.MAX_SAFE_INTEGER;

/** The runs before the first character, at each shift it may stand at: one where text stands before it. */
function firstRow(kept: string, made: string, width: number): Float64Array {
  const runs = new Float64Array(width).fill(NONE);
  for (let d = 0; d < width; d += 1) {
    if (kept[0] === made[d]) {
      runs[d] = d > 0 ? 1 : 0;
    }
  }
  return runs;
}

/**
 * The runs through character `i` at each shift: the character before at
 * the same shift (no run between), or the fewest at a smaller one and one
 * run more; `from` takes the shift each came from.
 */
function nextRow(
  kept: string,
  made: string,
  i: number,
  last: Float64Array,
  from: Int32Array
): Float64Array {
  const runs = new Float64Array(last.length).fill(NONE);
  let least = NONE;
  let leastAt = -1;
  for (let d = 0; d < last.length; d += 1) {
    const stay = last[d] ?? NONE;
    if (kept[i] === made[i + d]) {
      const stays = stay <= least + 1;
      runs[d] = stays ? stay : least + 1;
      from[d] = stays ? d : leastAt;
    }
    if (stay < least) {
      least = stay;
      leastAt = d;
    }
  }
  return runs;
}

/** The shift the last character stands at with the fewest runs, one more where text follows it. */
function lastShift(runs: Float64Array): number {
  let best = NONE;
  let shift = -1;
  for (let d = 0; d < runs.length; d += 1) {
    const cost = (runs[d] ?? NONE) + (d < runs.length - 1 ? 1 : 0);
    if (cost < best) {
      best = cost;
      shift = d;
    }
  }
  if (shift === -1) {
    throw new Error("code-inspector's stamp changed a line's own text.");
  }
  return shift;
}
