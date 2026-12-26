/**
 * The files of the project's public folder that a design's code names, held
 * in its build. An app's server answers `/mug.svg` from that folder; a build
 * has no server, and its page asked its origin for the file, which only the
 * live stage could answer, so viewing the design started one.
 *
 * Each address the code or a stylesheet writes whole (`"/mug.svg"`,
 * `${import.meta.env.BASE_URL}mug.svg`) is written as the build's own copy's,
 * under its content's hash. One it makes a name onto (`/flags/${code}.svg`)
 * brings each file it may come to. The build's address is served wherever
 * its stories are drawn, on a decision page's origin too.
 */
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, sep } from "node:path";

/** Where in a build its public files stand: `_public/<hash>/<path in the public folder>`. */
const COPIES = "_public";

/** What an address in code is written after: a quote, or what parts it from another in one string (`srcset`, `url(…)`, an expression's end). Never a module's own import. */
const AHEAD = String.raw`(?<!\b(?:from|import)\s*\(?\s*["'])(?<=["'\x60(,}\s=])`;
const ADDRESS = new RegExp(
  `${AHEAD}/(?!/)([^"'\`()<>{}\\s,?#\\\\$]+)(?<onto>\\$\\{|["']\\s*\\+)?`,
  "gu"
);
/** The app's base ahead of a public file's path, as Vite's own docs write it (vite.dev/guide/build#public-base-path): in a template, or added to it. */
const ON_BASE =
  /\$\{\s*import\.meta\.env\.BASE_URL\s*\}\/?([^"'`()<>{}\s,?#\\$]+)(?<onto>\$\{)?|import\.meta\.env\.BASE_URL\s*\+\s*(["'])\/?([^"'`<>{}\s,?#\\$]+)\3/gu;

const hashOf = (folder: string, files: readonly string[]): string => {
  const hash = createHash("sha256");
  for (const file of files) {
    hash
      .update(relative(folder, file))
      .update("\0")
      .update(readFileSync(file))
      .update("\0");
  }
  // @limit measured: 16 hex characters are 64 bits of SHA-256; the public files one design names, so two collide after about 2^32 of them
  return hash.digest("hex").slice(0, 16);
};

const isFile = (path: string): boolean =>
  statSync(path, { throwIfNoEntry: false })?.isFile() === true;

/** The files of public folder `folder` that address `path` comes to: the one it names, or, where a name is made `onto` it, each that begins so. */
function filesAt(folder: string, path: string, onto: boolean): string[] {
  const at = join(folder, path);
  if (relative(folder, at).startsWith("..")) {
    return [];
  }
  if (!onto) {
    return isFile(at) ? [at] : [];
  }
  const inside = path.endsWith("/") ? at : dirname(at);
  if (!existsSync(inside)) {
    return [];
  }
  return readdirSync(inside, { recursive: true, encoding: "utf8" })
    .map((one) => join(inside, one))
    .filter((one) => one.startsWith(at) && isFile(one))
    .sort();
}

/**
 * Code that may name a file of `folders`, for the bundler to read it by
 * before a plugin is handed it: the app's base, or a slash and what stands
 * at a folder's top, or a slash and the start of a name something is put
 * `onto`. A module of a project's own seldom does; every one of them was
 * searched, and each address in it looked for on disk.
 */
const mayName = (folders: readonly string[]): RegExp => {
  const tops = folders
    .flatMap((folder) => readdirSync(folder))
    .flatMap((name) => [name, encodeURI(name)])
    .map((name) => RegExp.escape(name));
  const named = tops.length > 0 ? `/(?:${tops.join("|")})|` : "";
  return new RegExp(
    `${named}/[^/\\s"'\x60]+(?:\\$\\{|["']\\s*\\+)|import\\.meta\\.env\\.BASE_URL`,
    "u"
  );
};

/** `path` as a file's, its escapes read; null where they don't read. */
const plainOf = (path: string): string | null => {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
};

/** The public files one build names, over the project's public folders (a Nuxt layer each, the first that has a file its one), its files served under `base`. */
export function publicFiles(base: string) {
  let folders: readonly string[] = [];
  /** Each file held, by its place in the build. */
  const held = new Map<string, string>();

  /** The build's address of what `path` (in a public folder, as an address writes it) names, held from now on; null for no public file. */
  const heldAt = (path: string, onto: boolean): string | null => {
    const plain = plainOf(path);
    for (const folder of plain === null ? [] : folders) {
      const files = filesAt(folder, plain ?? "", onto);
      if (files.length > 0) {
        const place = `${COPIES}/${hashOf(folder, files)}`;
        for (const file of files) {
          const inFolder = relative(folder, file).split(sep).join("/");
          held.set(`${place}/${inFolder}`, file);
        }
        return `${base}${place}/${path}`;
      }
    }
    return null;
  };

  return {
    /** The build's address of the public file import `source` names (`/pic.svg`, as Vue's compiler imports a template's picture), held from now on; null for none. */
    imported: (source: string): string | null =>
      source.startsWith("/") ? heldAt(source.slice(1), false) : null,
    /** Every file held, by its place in the build. */
    held: held as ReadonlyMap<string, string>,
    /** Where the project's public files are, once its config says; what code that may name one looks like ({@link mayName}). */
    from(named: readonly string[]): RegExp {
      folders = named.filter(existsSync);
      return mayName(folders);
    },
    /** Puts each file held into the build's output folder. */
    write(outDir: string): void {
      for (const [place, file] of held) {
        const to = join(outDir, place);
        mkdirSync(dirname(to), { recursive: true });
        writeFileSync(to, readFileSync(file));
      }
    },
    /** `code` with each public file's address the build's own. */
    named(code: string): string {
      return code
        .replace(ON_BASE, (whole, template, onto, quote, added) => {
          const at = heldAt(template ?? added, onto !== undefined);
          if (at === null) {
            return whole;
          }
          return quote === undefined
            ? `${at}${onto ?? ""}`
            : `${quote}${at}${quote}`;
        })
        .replace(ADDRESS, (whole, path: string, onto?: string) => {
          const at = heldAt(path, onto !== undefined);
          return at === null ? whole : `${at}${onto ?? ""}`;
        });
    },
  };
}
