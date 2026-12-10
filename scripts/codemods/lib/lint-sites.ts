// biome-ignore-all lint/performance/useTopLevelRegex: codemod helpers, run by hand, never on a hot path.
/**
 * What the design codemods read and write through: the dashboard's files as
 * the design lint reads them (scripts/lint/design: `modelOf`, `sitesOf`,
 * `splitVariants`), each rule's findings as the rule finds them, and edits
 * made at a file's own offsets, so a codemod sees exactly what its rule
 * sees and rewrites exactly that.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT, repoFiles } from "../../lib/repo-files";

const LINT = join(ROOT, "scripts/lint/design");
const load = (file: string) => import(pathToFileURL(join(LINT, file)).href);

export const model = await load("model.mjs");
export const classes = await load("classes.mjs");
export const tailwind = await load("tailwind.mjs");
export const handRolled = await load("hand-rolled.mjs");
export const shadcn = await load("shadcn.mjs");
export const rawValues = await load("raw-values.mjs");
/** The house class rules' finders (house-classes.mjs). */
export const house = await load("house-classes.mjs");
export const { focusByHand, hitAreas, iconScales, rhythmOffSteps } = house;
/** The house element rules' finders (house-elements.mjs). */
export const elements = await load("house-elements.mjs");
/** house/icon-cut's reader (icon-cut.mjs). */
export const iconCut = await load("icon-cut.mjs");

export const DASHBOARD = join(ROOT, "apps/dashboard");

/** A class in a class list, at its place in its file. */
interface Entry {
  end: number;
  name: string;
  start: number;
}
/** A class site: a tag's class list or a class helper's call. */
export interface Site {
  entries: Entry[];
  tag: { name?: string; start: number; end: number } | null;
}
/** The dashboard's `.svelte` and `.ts` sources under `src/`, from apps/dashboard. */
export const dashboardFiles = (): string[] =>
  repoFiles(["apps/dashboard/src"])
    .filter((f) => /\.(?:svelte|ts)$/u.test(f))
    .map((f) => relative("apps/dashboard", f));

/** A file's model, read fresh (a codemod run writes between reads). */
export const modelOf = (file: string) => model.modelOf(join(DASHBOARD, file));

/** Every class site of a file, its classes at their places. */
export const sitesOf = (file: string): Site[] =>
  classes.sitesOf(modelOf(file), { follow: false });

/** A class's variants and its base. */
export const split = (name: string): { base: string; variants: string[] } =>
  tailwind.splitVariants(name);

/** The line an offset stands on, from 1. */
export const lineAt = (text: string, at: number) =>
  text.slice(0, at).split("\n").length;

/** One replacement at a file's own offsets. */
export interface Edit {
  end: number;
  start: number;
  text: string;
}

/**
 * The edits of one file, applied from its end so offsets hold. Two edits
 * over one range fail the run: a codemod never guesses which wins.
 */
export class Edits {
  readonly #byFile = new Map<string, Edit[]>();

  add(file: string, edit: Edit) {
    const list = this.#byFile.get(file) ?? [];
    const clash = list.find(
      (e) =>
        e.start < edit.end &&
        edit.start < e.end &&
        !(e.start === edit.start && e.end === edit.end && e.text === edit.text)
    );
    if (clash) {
      throw new Error(
        `${file}: two edits over ${edit.start}-${edit.end} and ${clash.start}-${clash.end}`
      );
    }
    if (
      !list.some(
        (e) =>
          e.start === edit.start && e.end === edit.end && e.text === edit.text
      )
    ) {
      list.push(edit);
    }
    this.#byFile.set(file, list);
  }

  /** The ranges a file's edits replace. */
  ranges(file: string): [number, number][] {
    return (this.#byFile.get(file) ?? []).map((e) => [e.start, e.end]);
  }

  /** A file's text with its edits made, in memory. */
  preview(file: string, text: string): string {
    let out = text;
    for (const e of [...(this.#byFile.get(file) ?? [])].sort(
      (a, b) => b.start - a.start
    )) {
      out = out.slice(0, e.start) + e.text + out.slice(e.end);
    }
    return out;
  }

  get files(): string[] {
    return [...this.#byFile.keys()];
  }

  /** Writes each file with its edits; returns how many files changed. */
  write(): number {
    let changed = 0;
    for (const [file, list] of this.#byFile) {
      const path = join(DASHBOARD, file);
      let text = readFileSync(path, "utf8");
      const before = text;
      for (const e of [...list].sort((a, b) => b.start - a.start)) {
        text = text.slice(0, e.start) + e.text + text.slice(e.end);
      }
      if (text !== before) {
        writeFileSync(path, text);
        changed += 1;
      }
    }
    return changed;
  }
}

/** Counts `from -> to` pairs and prints them sorted by count. */
export class Tally {
  readonly #counts = new Map<string, number>();
  readonly #left: string[] = [];

  count(from: string, to: string) {
    const key = `${from} -> ${to}`;
    this.#counts.set(key, (this.#counts.get(key) ?? 0) + 1);
  }

  leave(place: string, why: string) {
    this.#left.push(`${place}  ${why}`);
  }

  get mapped() {
    return [...this.#counts.values()].reduce((a, b) => a + b, 0);
  }

  get left() {
    return this.#left.length;
  }

  print(title: string) {
    console.log(`# ${title}\n`);
    console.log("## Mapped\n");
    for (const [key, n] of [...this.#counts].sort((a, b) => b[1] - a[1])) {
      console.log(`${String(n).padStart(4)}  ${key}`);
    }
    console.log(`\n${this.mapped} mapped.\n`);
    console.log("## Unmapped\n");
    for (const line of this.#left) {
      console.log(line);
    }
    console.log(`\n${this.left} unmapped.`);
  }
}

/**
 * The edit that takes one class out of its list, with the space that parted
 * it from its neighbour: the one before it, else the one after it.
 */
export const dropOf = (
  text: string,
  e: { start: number; end: number }
): Edit => {
  if (/\s/u.test(text[e.start - 1] ?? "")) {
    return { start: e.start - 1, end: e.end, text: "" };
  }
  if (/\s/u.test(text[e.end] ?? "")) {
    return { start: e.start, end: e.end + 1, text: "" };
  }
  return { start: e.start, end: e.end, text: "" };
};

/** Whether `--dry` was passed. */
export const dry = process.argv.includes("--dry");

/** A file's text from apps/dashboard. */
export const read = (file: string) =>
  readFileSync(join(DASHBOARD, file), "utf8");
