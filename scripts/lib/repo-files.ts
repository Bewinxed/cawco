/**
 * The repository's files as the checks read them, and where its sources are:
 * one listing, git's and the mock files its git ignores (ui-mocks.ts), so no
 * check walks a build, an install or anything else the repository ignores,
 * and one list of the source roots.
 */
import { existsSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { besideOf, mockFiles } from "./ui-mocks";

/** The repository's root. */
export const ROOT = join(import.meta.dir, "..", "..");

const REGEX_SPECIAL = /[\\^$.+?()[\]{}|]/gu;

/** Whether `path` is under `asked`, a path or a pattern as git reads one: its `*` any run of characters, folders too. */
const asks = (asked: string, path: string): boolean => {
  const from = asked.replace(TRAILING_SLASH, "");
  if (from === "" || from === ".") {
    return true;
  }
  return from.includes("*")
    ? new RegExp(
        `^${from.replace(REGEX_SPECIAL, "\\$&").replaceAll("*", ".*")}$`,
        "u"
      ).test(path)
    : path === from || path.startsWith(`${from}/`);
};
const TRAILING_SLASH = /\/$/u;

/** The mock files under `paths` from `cwd`, by either place: a check that reads `src` reads the states files that stand for it. */
const mocksUnder = (paths: readonly string[], cwd: string): string[] =>
  mockFiles()
    .map((file) => relative(cwd, join(ROOT, file)))
    .filter(
      (file) =>
        !file.startsWith("..") &&
        (paths.length === 0 ||
          paths.some(
            (asked) => asks(asked, file) || asks(asked, besideOf(file))
          ))
    );

/**
 * The repository's files as its checkout has them, relative to `cwd`
 * (the root by default), under `paths` when any are given: tracked ones and
 * new ones its ignore rules keep (`git ls-files --cached --others
 * --exclude-standard`), a tracked file deleted in the tree left out, and the
 * mock files ({@link mocksUnder}). Throws git's words.
 */
export const repoFiles = (
  paths: readonly string[] = [],
  cwd = ROOT
): string[] => {
  const listed = Bun.spawnSync(
    [
      "git",
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...paths,
    ],
    { env: process.env, cwd, stdout: "pipe", stderr: "pipe" }
  );
  if (listed.exitCode !== 0) {
    throw new Error(
      `git ls-files in ${cwd} exited ${listed.exitCode}: ${listed.stderr.toString().trim()}`
    );
  }
  const seen = listed.stdout
    .toString()
    .split("\0")
    .filter((file) => file && existsSync(join(cwd, file)));
  return [...new Set([...seen, ...mocksUnder(paths, cwd)])];
};

/** Each app's and package's dir named `name` (`apps/dashboard/src`), where it has one. */
const memberDirs = (name: string): string[] =>
  ["apps", "packages"].flatMap((group) =>
    readdirSync(join(ROOT, group))
      .map((member) => `${group}/${member}/${name}`)
      .filter((dir) => existsSync(join(ROOT, dir)))
  );

/** Every app's and package's own source: what the product is built from. */
const PRODUCT_SOURCES: readonly string[] = memberDirs("src");

/** Every source a check of the code reads: the product's, and each member's benches and scripts, and the repository's own scripts. */
export const CODE_ROOTS: readonly string[] = [
  ...PRODUCT_SOURCES,
  ...memberDirs("bench"),
  ...memberDirs("scripts"),
  "scripts",
];
