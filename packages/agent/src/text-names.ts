/**
 * Paths as text that gives back their bytes. A file's name on Linux is any
 * bytes but `/` and NUL; read as UTF-8, one that is not is another name, which
 * another file may truly have. A name is read here as itself, or, when it is
 * no UTF-8, with each byte past ASCII as a lone surrogate (as Python's
 * `surrogateescape` has them, PEP 383): JSON carries it, a record keeps it,
 * and {@link diskName} is its bytes again. A person or a delegate reads it as
 * core path-words.ts `pathWords` says it.
 *
 * Bun's `node:path` answers U+FFFD for a lone surrogate (1.4.5), so a path of
 * such names is joined and taken apart by the functions here alone. Free of
 * every other module, since a boundary's host reads mounts by it
 * (mount-table.ts).
 */

/** Where a byte that is no UTF-8 stands in a {@link textName}: U+DC80 to U+DCFF, halves of a pair no text holds alone. */
const LONE_BYTES = 0xdc_00;
const LONE = /[\u{dc80}-\u{dcff}]/u;

/** A name's bytes as text that {@link diskName} gives back byte for byte. */
export const textName = (name: Buffer): string => {
  const text = name.toString("utf8");
  return Buffer.from(text, "utf8").equals(name)
    ? text
    : Array.from(name, (byte) =>
        String.fromCharCode(byte < 0x80 ? byte : LONE_BYTES + byte)
      ).join("");
};

/** Whether `path` has a name that is no UTF-8. */
export const isUnspoken = (path: string): boolean => LONE.test(path);

/** The bytes of `path`. */
export const nameBytes = (path: string): Buffer =>
  LONE.test(path)
    ? Buffer.concat(
        Array.from(path, (char) =>
          LONE.test(char)
            ? Buffer.from([char.charCodeAt(0) - LONE_BYTES])
            : Buffer.from(char, "utf8")
        )
      )
    : Buffer.from(path, "utf8");

/** `path` as a file call takes it. */
export const diskName = (path: string): Buffer | string =>
  LONE.test(path) ? nameBytes(path) : path;

/** The byte that ends a path where paths are listed, which none holds. */
export const NUL = Buffer.from([0]);

/** `name` in the folder `dir`; `dir` itself for no name, and `name` alone for no folder. */
export const nameIn = (dir: string, name: string): string => {
  if (!(dir && name)) {
    return dir || name;
  }
  return dir.endsWith("/") ? `${dir}${name}` : `${dir}/${name}`;
};

/** The folder `path` is in, from where `path` is: the empty path for one of a single name, and `/` for one at the root. */
export const folderOf = (path: string): string => {
  const at = path.lastIndexOf("/");
  return at === 0 ? "/" : path.slice(0, Math.max(at, 0));
};

/** The last name of `path`. */
export const leafOf = (path: string): string =>
  path.slice(path.lastIndexOf("/") + 1);

/** The way from the folder `root` down to `path`, which is it or lies in it: the empty path for `root` itself. */
export const wayFrom = (root: string, path: string): string =>
  path === root ? "" : path.slice(root === "/" ? 1 : root.length + 1);
