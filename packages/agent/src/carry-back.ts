/**
 * What a carry (carry.ts) holds of a workspace's work put back in the
 * workspace made again, and what cannot be, named for the session that goes
 * on there (core `CarryLeft`). Its commits come before anything is checked
 * out (clone-history.ts); its files here, once its boundary runs, by
 * commands inside it: it refuses each path the workspace may not write, as
 * it refuses the workspace's own.
 */
import { constants } from "node:fs";
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { unlessGone } from "@cawco/core/absent";
import { makeFolder } from "@cawco/core/folders";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { carryWords } from "@cawco/core/words/carry";
import type {
  CarryLeft,
  CarryRestored,
  WorkspaceConflict,
  WorkspaceRef,
} from "@cawco/core/workspace/controls";
import { namedAndMore } from "@cawco/providers/names";
import { quote } from "@cawco/providers/quote";
import { ensureBoundary } from "./boundary/ensure";
import {
  type Bytes,
  bytesOf,
  filesUnder,
  namesIn,
  nulList,
  shown,
  statAt,
} from "./byte-names";
import { APART_DIRS, linksOf, NOT_COPIED } from "./carry";
import { type Carried, flagLists, leftInGitFolder } from "./clone-history";
import { conflictsIn } from "./folder-landing";
import { unrestedWords } from "./git-rest";
import { runHubCommand } from "./hub-command";
import { readSince } from "./layer";

/** What a command said as it failed, in one line that names each file it could not write. */
const failure = (ran: {
  exitCode: number | null;
  stderr: string;
  stdout: string;
}): string =>
  namedAndMore(
    (ran.stderr || ran.stdout)
      .trim()
      .split("\n")
      .filter((line) => line.trim() !== "")
      .map(quote)
  ) || `exit ${ran.exitCode}`;

/**
 * `script` run inside workspace `workspace`'s boundary, in its folder, with
 * `files` (the carry's own, by the name each is given) in the folder `$from`,
 * which goes again after it. Answers why it failed, undefined when it did
 * not.
 */
const inside = async (
  workspace: WorkspaceRef,
  files: Readonly<Record<string, string | Buffer>>,
  script: string
): Promise<string | undefined> => {
  const { scratch } = await ensureBoundary(workspace);
  const name = `.cawco-carry-${crypto.randomUUID()}`;
  const folder = join(scratch, name);
  await makeFolder(folder, { mode: 0o700 });
  try {
    for (const [as, from] of Object.entries(files)) {
      await (typeof from === "string"
        ? cp(from, join(folder, as), {
            mode: constants.COPYFILE_FICLONE,
            recursive: true,
          })
        : writeFile(join(folder, as), from));
    }
    const ran = await runHubCommand(
      workspace.path,
      `${SAFE_GIT_SHELL}umask 0; failed=0; from="$TMPDIR"/${name}; ${script}`,
      undefined,
      workspace
    );
    return ran.exitCode === 0 ? undefined : failure(ran);
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
};

/** The files of `$from/files` put at their paths in the workspace, and the links `$from/links` lists made again: one that cannot be leaves the rest to go, and `$failed` says so. */
const PUT_FILES =
  '[ ! -d "$from"/files ] || cp -R -P "$from"/files/. . || failed=1; [ ! -f "$from"/links ] || xargs -0 -n 2 ln -sfn -- < "$from"/links || failed=1; [ "$failed" = 0 ]';

/** The carry's part at `folder`, its files and its links ({@link linksOf}), as {@link PUT_FILES} takes them; undefined when it has neither. */
const partOf = async (
  folder: string
): Promise<Record<string, string> | undefined> => {
  const [files, links] = await Promise.all(
    [folder, linksOf(folder)].map((path) => statAt(bytesOf(path)))
  );
  return files || links
    ? {
        ...(files ? { files: folder } : {}),
        ...(links ? { links: linksOf(folder) } : {}),
      }
    : undefined;
};

/**
 * A carry's uncommitted diff (`patch`, carry.ts: every changed, deleted and
 * untracked file against its HEAD) laid on the clone cut again at that HEAD
 * by `git apply`. Its changes come back unstaged and its new files
 * untracked, as `git apply` writes them; all of it or none (`git apply` is
 * atomic). One that does not apply says why in git's words, which name each
 * file, and stays in the carry.
 */
const applyPatch = async (
  workspace: WorkspaceRef,
  patch: string
): Promise<CarryRestored> => {
  const why = await inside(
    workspace,
    { patch },
    'git apply --whitespace=nowarn "$from"/patch'
  );
  return why === undefined ? { applied: patch } : { refused: patch, why };
};

/** What the carry's README says was not copied into it (carry.ts `carryReadme`): the session reads which there. */
const notCopied = async (carry: string): Promise<CarryLeft[]> => {
  const readme = join(carry, "README.md");
  const text = await readFile(readme, "utf8").catch(unlessGone(""));
  return text.includes(`\n${NOT_COPIED}\n`)
    ? [{ at: readme, what: carryWords.notCopied, why: carryWords.notSaved }]
    : [];
};

/** Everything of the clone's carry `carried` that is no commit put in the clone cut again of it: its uncommitted diff, and what git's status did not show, as it was. Answers what became of the diff, and what could not be put back. */
export const putWorkBack = async (
  workspace: WorkspaceRef,
  carried: Carried
): Promise<{ left: CarryLeft[]; restored: CarryRestored | undefined }> => {
  const carry = carried.folder;
  const patch = join(carry, "uncommitted.patch");
  const restored = (await statAt(bytesOf(patch)))?.size
    ? await applyPatch(workspace, patch)
    : undefined;
  const left: CarryLeft[] = [];
  for (const [name, what] of [
    ["excluded", carryWords.excludedFiles],
    [APART_DIRS.folder, carryWords.unseenFiles],
  ] as const) {
    const at = join(carry, name);
    const part = await partOf(at);
    const why = part && (await inside(workspace, part, PUT_FILES));
    if (why !== undefined) {
      left.push({ at, what, why });
    }
  }
  for (const { file, option } of await flagLists(carried)) {
    const why = await inside(
      workspace,
      { paths: file },
      `git update-index -z ${option} --stdin < "$from"/paths`
    );
    if (why !== undefined) {
      left.push({ at: file, what: carryWords.passedOver, why });
    }
  }
  const gitFolder = bytesOf(join(carry, APART_DIRS.git));
  const unrested = await namesIn(gitFolder).catch(unlessGone<Bytes[]>([]));
  left.push(
    ...leftInGitFolder(carry, await unrestedWords(gitFolder, unrested)),
    ...(await notCopied(carry))
  );
  const lost = [
    ...left,
    ...(restored && "refused" in restored
      ? [{ at: restored.refused, what: basename(patch), why: restored.why }]
      : []),
  ];
  console.info(
    `[workspace] ${workspace.id}: cut again with its carry ${carry}${lost.length > 0 ? `, but for what stays there: ${lost.map(({ at, what, why }) => `${what} at ${at} (${why})`).join("; ")}` : ""}`
  );
  return { left, restored };
};

/** Where a folder workspace's carry keeps what its conflicts are read against (layer.ts `keepSince`). */
export const sinceFile = (carry: string): string => join(carry, "since.json");

/**
 * The files the folder workspace `workspace` had changed put in its new view
 * or copy of the folder, from its carry `carry` (workspace.ts
 * `carryChanged`): each it wrote as it left it, each it deleted gone. The
 * folder itself is not written. Answers what could not be put back, and each
 * file put back that the folder has otherwise since (folder-landing.ts
 * `conflictsIn`): the folder keeps its version, and the next landing holds
 * off for it as for any.
 */
export const putChangesBack = async (
  workspace: WorkspaceRef,
  carry: string
): Promise<{ conflicts: WorkspaceConflict[]; left: CarryLeft[] }> => {
  const changes = join(carry, "changes");
  const [part = {}, written, links, deleted] = await Promise.all([
    partOf(changes),
    filesUnder(bytesOf(changes)),
    readFile(linksOf(changes), "latin1").catch(unlessGone("")),
    readFile(join(carry, "deleted.txt"), "utf8").catch(unlessGone("")),
  ]);
  const paths = [
    ...written,
    // Each link's target, then its path.
    ...links.split("\0").filter((_, at) => at % 2 === 1),
    ...deleted.split("\n").filter(Boolean).map(bytesOf),
  ];
  const left = await notCopied(carry);
  let conflicts: WorkspaceConflict[] = [];
  if (paths.length > 0) {
    // Each goes first: a file written over one keeps that one's mode, and a
    // folder may stand where a file was.
    const why = await inside(
      workspace,
      { ...part, paths: nulList(paths) },
      `xargs -0 rm -rf -- < "$from"/paths || failed=1; ${PUT_FILES}`
    );
    if (why !== undefined) {
      left.push({ at: changes, what: carryWords.changedFiles, why });
    }
    await readSince(workspace.id, sinceFile(carry), paths.map(shown));
    conflicts = await conflictsIn(workspace.id);
  }
  console.info(
    `[workspace] ${workspace.id}: made again with the ${paths.length} path(s) its carry ${carry} holds${conflicts.length > 0 ? `, ${conflicts.length} of them changed in its folder too` : ""}${left.length > 0 ? `, but for what stays there: ${left.map(({ what, why }) => `${what} (${why})`).join("; ")}` : ""}`
  );
  return { conflicts, left };
};
