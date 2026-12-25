/**
 * Where a Svelte element its page names wrongly is written. Svelte names a
 * `<svelte:element>` in a snippet another component renders by the file of
 * the component that renders it, at its own line and column: its
 * `element()` reads the component running, and a snippet passed on runs in
 * the one it was passed to. The file that holds it is one of those the
 * element is used from, so it is found again there: the one
 * `<svelte:element>` at that line and column among them.
 */

import { isAbsolute, resolve } from "node:path";
import type { TuneCall, TuneStamp } from "@cawco/core/stage-tune";
import { elementPathAt } from "./setter/tags";
import { type Node, offsetAt, type Reader } from "./source";

const SVELTE_FILE = /\.svelte$/u;
const NODE_MODULES = "/node_modules/";

/** `stamp` in the file its element is written in: as the page named it where a tag opens there, or where no one file its use sites are in holds it. */
export function placedStamp(
  root: string,
  stamp: TuneStamp,
  calls: readonly TuneCall[],
  reader: Reader
): TuneStamp {
  /** The tag that opens at the stamp's line and column in file `named`; none where the file can't be read. */
  const tagIn = (named: string): Node | undefined => {
    try {
      const code = reader.read(
        isAbsolute(named) ? named : resolve(root, named)
      );
      return elementPathAt(
        code,
        offsetAt(code.text, stamp.line, stamp.column)
      )?.at(-1);
    } catch {
      return undefined;
    }
  };
  if (!SVELTE_FILE.test(stamp.file) || tagIn(stamp.file)) {
    return stamp;
  }
  const [file, ...others] = new Set(
    calls
      .map((call) => call.file)
      .filter(
        (one) =>
          SVELTE_FILE.test(one) &&
          !one.includes(NODE_MODULES) &&
          tagIn(one)?.type === "SvelteElement"
      )
  );
  return file && others.length === 0 ? { ...stamp, file } : stamp;
}
