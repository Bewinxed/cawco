/**
 * What one reader makes of each file's text, kept by the text: most of a
 * run's files are those of the run before, and several of its checks read the
 * same ones. A file a reader, named for the code that reads, so a change to
 * the reader starts it afresh; `node_modules` holds it, so an install made
 * anew does too.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { extname, join } from "node:path";
import ts from "typescript";
import { ROOT } from "./repo-files";

const digest = (...texts: string[]): string => {
  const hash = createHash("sha256");
  for (const text of texts) {
    hash.update(text).update("\0");
  }
  return hash.digest("base64url");
};

/**
 * `make`, asked once a text: what it makes of `file`'s follows from the text
 * and the file's extension alone. `readers` are the modules of this folder
 * that decide it.
 */
export const keptByText = <Made>(
  what: string,
  readers: readonly string[],
  make: (file: string, text: string) => Made
): ((file: string, text: string) => Made) => {
  const folder = join(ROOT, "node_modules/.cache/cawco", what);
  const name = `${digest(
    ts.version,
    ...readers.map((reader) =>
      readFileSync(join(import.meta.dir, reader), "utf8")
    )
  )}.json`;
  let kept: Map<string, Made> | undefined;
  const before = (): Map<string, Made> => {
    kept ??= new Map(
      existsSync(join(folder, name))
        ? (JSON.parse(readFileSync(join(folder, name), "utf8")) as [
            string,
            Made,
          ][])
        : []
    );
    return kept;
  };
  let isNew = false;
  /** Of two processes at once the last writer's stands, and what it lacks is made again. */
  const keep = (): void => {
    mkdirSync(folder, { recursive: true });
    for (const other of readdirSync(folder)) {
      if (!other.startsWith(name)) {
        rmSync(join(folder, other), { force: true });
      }
    }
    const part = join(folder, `${name}.${process.pid}`);
    writeFileSync(part, JSON.stringify([...before()]));
    renameSync(part, join(folder, name));
  };
  return (file, text) => {
    const key = digest(extname(file), text);
    const known = before().get(key);
    if (known !== undefined) {
      return known;
    }
    const made = make(file, text);
    before().set(key, made);
    if (!isNew) {
      isNew = true;
      process.once("exit", keep);
    }
    return made;
  };
};
