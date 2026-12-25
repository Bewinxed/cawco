/**
 * The mock files this checkout changed (check.ts's affected set): git says
 * nothing of them, being ignored, so each is read against the commit of
 * theirs it was made from (agent ui-mocks.ts): the newest one the tree
 * stands on that is a line's, not a snapshot of the tree's own.
 */
import { realpathSync } from "node:fs";
import { basename } from "node:path";
import { SNAPSHOT_OF } from "../../packages/core/src/ui-mocks";
import {
  checkoutId,
  UI_MOCKS_AT,
  uiMocksAtRef,
} from "../../packages/core/src/ui-mocks-tree";
import { ROOT } from "./repo-files";
import { isMockFile, mockFiles } from "./ui-mocks";

const git = (args: readonly string[], input = ""): string => {
  const ran = Bun.spawnSync(["git", "-C", ROOT, ...args], {
    env: process.env,
    stdin: Buffer.from(input),
    stdout: "pipe",
    stderr: "pipe",
  });
  if (ran.exitCode !== 0) {
    throw new Error(
      `git ${args[0]} exited ${ran.exitCode}: ${ran.stderr.toString().trim()}`
    );
  }
  return ran.stdout.toString();
};

/** The id this tree keeps its mock files under: its workspace's, or its place's as a checkout. */
export const mocksTreeId = async (): Promise<string> => {
  const workspace = process.env.CAWCO_WORKSPACE;
  return workspace && basename(ROOT).endsWith(`-${workspace.slice(0, 8)}`)
    ? workspace
    : await checkoutId(realpathSync(ROOT));
};

/** The ref of this tree's mock files, or the one its clone holds; none for a tree CawCo put none in. */
const atRef = async (): Promise<string | undefined> => {
  const refs = git(["for-each-ref", "--format=%(refname)", UI_MOCKS_AT])
    .split("\n")
    .filter(Boolean);
  const own = uiMocksAtRef(await mocksTreeId());
  return refs.includes(own) || refs.length !== 1
    ? refs.find((ref) => ref === own)
    : refs[0];
};

/** The mock files that differ from the line's, are new, or are gone; every one where the line is not known. */
export const mocksChanged = async (): Promise<string[]> => {
  const files = mockFiles();
  const at = await atRef();
  const base =
    at &&
    git([
      "log",
      "-1",
      "--format=%H",
      "--invert-grep",
      `--grep=^${SNAPSHOT_OF}: `,
      at,
    ]).trim();
  if (!base) {
    return files;
  }
  const had = new Map(
    git(["ls-tree", "-r", "-z", base])
      .split("\0")
      .filter(Boolean)
      .map((entry) => {
        const [said = "", path = ""] = entry.split("\t");
        return [path, said.split(" ")[2] ?? ""] as const;
      })
      .filter(([path]) => isMockFile(path))
  );
  const hashes = git(
    ["hash-object", "--no-filters", "--stdin-paths"],
    files.map((file) => `${file}\n`).join("")
  ).split("\n");
  const changed = files.filter(
    (file, index) => had.get(file) !== hashes[index]
  );
  const here = new Set(files);
  return [...changed, ...[...had.keys()].filter((file) => !here.has(file))];
};
