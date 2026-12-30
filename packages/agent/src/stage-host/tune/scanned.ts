/**
 * What a write makes Tailwind read that it read nowhere in the file before.
 * A class has a style only where Tailwind's scan reads it, and the scan
 * passes over places a browser takes a class from: v4 reads none of
 * `class=px-4`, v3 none of `class=px-4/>`. A write that puts quotes round
 * such a value gives the class already standing there its style, on every
 * element that carries it. The project's own scanner is asked
 * ({@link DesignSystem.classesRead}), never its rules worked out here; which
 * of the classes the page serves already, the page says.
 */

import { extname, relative } from "node:path";
import type { TuneWake } from "@cawco/core/stage-tune";
import { STYLESHEET } from "@cawco/core/tune-files";
import { sourceFiles, templateFiles, textOfFile } from "./callers";
import { type Tailwind, writtenBy } from "./tailwind";

/** The words Tailwind reads as classes in `text` of `file`; null where it isn't known, or the file is one it takes no class from. */
const scanned = (
  tw: Tailwind,
  file: string,
  text: string
): Set<string> | null =>
  STYLESHEET.test(file)
    ? null
    : (tw.system.classesRead?.(text, extname(file).slice(1)) ?? null);

/** The classes of `now` Tailwind reads that it didn't in `was`, the text of `file` before. */
export function wokenIn(
  tw: Tailwind,
  file: string,
  { now, was }: { now: string; was: string }
): string[] {
  const before = scanned(tw, file, was);
  return [...(scanned(tw, file, now) ?? [])].filter(
    (name) => !before?.has(name) && writtenBy(tw, name) !== null
  );
}

/** Those of the classes `names` Tailwind reads nowhere in `text` of `file`, though it makes them. */
export function unreadIn(
  tw: Tailwind,
  file: string,
  text: string,
  names: readonly string[]
): string[] {
  const read = scanned(tw, file, text);
  return read
    ? names.filter((name) => !read.has(name) && writtenBy(tw, name) !== null)
    : [];
}

/** Whether Tailwind reads the classes `names` of the attribute value `value` in quotes only, `next` what stands after it: with none round it they'd have no style. */
export function needsQuotesRead(
  tw: Tailwind,
  file: string,
  value: string,
  { names, next }: { names: readonly string[]; next: string }
): boolean {
  const bare = scanned(tw, file, ` class=${value}${next}`);
  const quoted = scanned(tw, file, ` class="${value}"${next}`);
  return names.some((name) => quoted?.has(name) && !bare?.has(name));
}

/** Class `name` as a tag gives it where a scan may pass over it: an attribute's value with no quotes, or a `class:` directive with no value. */
const loose = (name: string): RegExp =>
  new RegExp(
    String.raw`\sclass(?:\s*=\s*|:)${RegExp.escape(name)}(?=\s|/?>)`,
    "u"
  );

/** Each of the classes `names` with the first place in the project's source a tag gives it where Tailwind doesn't read it, `file:line`; null for one with none. */
export function wakesOf(
  root: string,
  tw: Tailwind,
  names: readonly string[]
): TuneWake[] {
  if (names.length === 0) {
    return [];
  }
  const files = [...sourceFiles(root), ...templateFiles(root)];
  return names.map((name) => {
    const tag = loose(name);
    for (const file of files) {
      const text = textOfFile(file);
      const found = text.includes(name) ? tag.exec(text) : null;
      if (found && !scanned(tw, file, text)?.has(name)) {
        const line = text.slice(0, found.index + 1).split("\n").length;
        return { at: `${relative(root, file)}:${line}`, name };
      }
    }
    return { at: null, name };
  });
}
