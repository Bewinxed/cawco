/**
 * The hands of story-files-out.ts: the plan's files written to the folder,
 * and a workspace that was open when they left git taken across.
 *
 * A workspace's commits change story files the branch has deleted, so a
 * rebase stops at each. {@link carry} takes the workspace's files as they
 * stood on its last commit to the folder, records the mock files of the
 * commit it was cut at as what they were made from, and leaves its commits
 * no story file to change:
 *
 * - the record is a mock commit of its own, at the tree's ref (core
 *   ui-mocks-tree.ts), made by the same plan from the older commit. No line
 *   has it, and a landing merges a tree that stands on such a commit from it
 *   (agent ui-mocks-shell.ts `MERGE`), so the workspace's own edits alone
 *   are merged with what the branch's line holds;
 * - its commits are written again without the files that go, before the
 *   rebase, or after one that had stopped.
 *
 * Run again, it goes on from where it is: the record is made once.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  CODE_COMMIT,
  UI_MOCKS_AUTHOR,
} from "../../../packages/core/src/ui-mocks";
import { uiMocksAtRef } from "../../../packages/core/src/ui-mocks-tree";
import { mocksTreeId } from "../../lib/mocks-changed";
import { ROOT } from "../../lib/repo-files";
import { mockFiles } from "../../lib/ui-mocks";
import {
  isRead,
  isStatesFile,
  MEMBER,
  movedTo,
  type Plan,
  planOf,
} from "./story-files";

const UPSTREAM = "origin/main";

interface GitOptions {
  env?: Record<string, string>;
  input?: Buffer | string;
}

const ran = (args: readonly string[], { env, input = "" }: GitOptions = {}) =>
  Bun.spawnSync(["git", "-C", ROOT, ...args], {
    env: { ...process.env, ...env },
    stdin: Buffer.from(input),
    stdout: "pipe",
    stderr: "pipe",
  });

/** git's stdout, whole; an exit but 0 throws its words. */
const git = (args: readonly string[], options?: GitOptions): string => {
  const { exitCode, stderr, stdout } = ran(args, options);
  if (exitCode !== 0) {
    throw new Error(
      `git ${args.join(" ")} exited ${exitCode}: ${stderr.toString().trim()}`
    );
  }
  return stdout.toString();
};
const line = (...args: string[]): string => git(args).trim();
const names = (out: string): string[] => out.split("\0").filter(Boolean);

/** The files at `paths` as the check asks them to be written. */
const formatted = (paths: readonly string[]): void => {
  if (paths.length === 0) {
    return;
  }
  // Its findings are the check's to say: here it only sorts what moved.
  Bun.spawnSync(
    [process.execPath, "scripts/lint/biome-mocks.ts", "--write", ...paths],
    { cwd: ROOT, env: process.env, stdio: ["ignore", "ignore", "ignore"] }
  );
  const { exitCode, stderr } = Bun.spawnSync(
    [process.execPath, "scripts/fmt.ts", ...paths],
    {
      cwd: ROOT,
      env: process.env,
      stdin: "ignore",
      stdout: "ignore",
      stderr: "pipe",
    }
  );
  if (exitCode !== 0) {
    throw new Error(`fmt exited ${exitCode}: ${stderr.toString().trim()}`);
  }
};

/** `plan`'s files written to the folder, linted and formatted. */
const placed = ({ moves }: Plan): string[] => {
  for (const [file, { bytes }] of moves) {
    const to = join(ROOT, movedTo(file));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, bytes);
  }
  const paths = [...moves.keys()].map(movedTo);
  formatted(paths);
  return paths;
};

/** `file` gone from the tree, and each folder it leaves empty. */
const gone = (file: string): void => {
  rmSync(join(ROOT, file), { force: true });
  for (let dir = dirname(file); dir !== "."; dir = dirname(dir)) {
    try {
      rmdirSync(join(ROOT, dir));
    } catch {
      // Not empty, or gone already.
      return;
    }
  }
};

/** `plan` done in the working tree. */
export const take = (plan: Plan): void => {
  placed(plan);
  for (const file of plan.moves.keys()) {
    gone(file);
  }
};

const NEWLINE = 10;

/** Each of `blobs`' bytes, by its id, read by one git (git-cat-file(1) `--batch`: `<id> <type> <size>`, its bytes, a newline). */
const contents = (blobs: readonly string[]): Map<string, Buffer> => {
  const { exitCode, stderr, stdout } = ran(["cat-file", "--batch"], {
    input: blobs.map((blob) => `${blob}\n`).join(""),
  });
  if (exitCode !== 0) {
    throw new Error(`git cat-file: ${stderr.toString().trim()}`);
  }
  const found = new Map<string, Buffer>();
  for (let at = 0; at < stdout.length;) {
    const end = stdout.indexOf(NEWLINE, at);
    const [blob = "", type, size] = stdout.toString("utf8", at, end).split(" ");
    if (type !== "blob") {
      throw new Error(`git cat-file: ${blob} is ${type}`);
    }
    const from = end + 1;
    found.set(blob, stdout.subarray(from, from + Number(size)));
    at = from + Number(size) + 1;
  }
  return found;
};

/** The files of `commit` as {@link planOf} reads a tree. */
const treeOf = (commit: string) => {
  const blobs = new Map(
    names(git(["ls-tree", "-r", "-z", commit])).flatMap((entry) => {
      const [said = "", path = ""] = entry.split("\t");
      const [, type, blob = ""] = said.split(" ");
      return type === "blob" ? [[path, blob] as const] : [];
    })
  );
  const texts = contents(
    [...blobs].flatMap(([file, blob]) => (isRead(file) ? blob : []))
  );
  return {
    files: [...blobs.keys()],
    read: (file: string): Buffer => {
      const blob = blobs.get(file) ?? "";
      const read = texts.get(blob) ?? contents([blob]).get(blob);
      if (!read) {
        throw new Error(`git has no ${file} in ${commit}`);
      }
      return read;
    },
  };
};

/** Run with an index of its own, gone after. */
const withIndex = <T>(use: (env: Record<string, string>) => T): T => {
  const index = line(
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "story-files-index"
  );
  try {
    return use({ GIT_INDEX_FILE: index });
  } finally {
    rmSync(index, { force: true });
  }
};

/** The mock files at `paths` as they stand, a commit made on code commit `code` that no tree's snapshots are: byte for byte, past the project's own filters. */
const recorded = (paths: readonly string[], code: string): string => {
  const blobs = git(["hash-object", "-w", "--no-filters", "--stdin-paths"], {
    input: paths.map((path) => `${path}\n`).join(""),
  }).split("\n");
  const entries = paths.map((path, at) => `100644 ${blobs[at]}\t${path}\0`);
  const tree = withIndex((env) => {
    git(["read-tree", "--empty"], { env });
    git(["update-index", "-z", "--index-info"], {
      env,
      input: entries.join(""),
    });
    return git(["write-tree"], { env }).trim();
  });
  // As old as its code: once merged with the line's, the newer of the two is what the tree was made from (agent ui-mocks.ts `uiMocksHere`).
  const made = line("log", "-1", "--format=%cI", code);
  return git(["commit-tree", tree], {
    env: {
      ...UI_MOCKS_AUTHOR,
      GIT_AUTHOR_DATE: made,
      GIT_COMMITTER_DATE: made,
    },
    input: `The mock files as git had them\n\n${CODE_COMMIT}: ${code}\n`,
  }).trim();
};

/** Each entry of `commit` at one of `paths`, as `update-index --index-info` reads it. */
const entriesAt = (commit: string, paths: ReadonlySet<string>): string[] =>
  names(git(["ls-tree", "-r", "-z", commit])).filter((entry) =>
    paths.has(entry.slice(entry.indexOf("\t") + 1))
  );

const IDENTITY = "--format=%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B";

/** The commits of `base..HEAD` written again with every one of `paths` as `base` has it, and the branch moved to them; one that changed nothing else is left out. The working tree's other files stay as they are. */
const without = (base: string, paths: ReadonlySet<string>): void => {
  const head = line("rev-parse", "HEAD");
  const asBase = entriesAt(base, paths);
  const written = new Map<string, string>();
  const now = (commit: string): string => written.get(commit) ?? commit;
  const commits = line(
    "rev-list",
    "--reverse",
    "--topo-order",
    `${base}..HEAD`
  );
  for (const commit of commits.split("\n").filter(Boolean)) {
    const tree = withIndex((env) => {
      git(["read-tree", commit], { env });
      const removed = entriesAt(commit, paths).map(
        (entry) =>
          `0 ${"0".repeat(40)}\t${entry.slice(entry.indexOf("\t") + 1)}`
      );
      git(["update-index", "-z", "--index-info"], {
        env,
        input: [...removed, ...asBase].map((entry) => `${entry}\0`).join(""),
      });
      return git(["write-tree"], { env }).trim();
    });
    const were = line("log", "-1", "--format=%P", commit)
      .split(" ")
      .filter(Boolean);
    const parents = were.map(now);
    if (
      tree === line("rev-parse", `${commit}^{tree}`) &&
      were.every((one) => now(one) === one)
    ) {
      continue;
    }
    const [parent] = parents;
    if (
      parents.length === 1 &&
      parent &&
      tree === line("rev-parse", `${parent}^{tree}`)
    ) {
      written.set(commit, parent);
      continue;
    }
    const [
      name = "",
      email = "",
      at = "",
      by = "",
      mail = "",
      on = "",
      ...said
    ] = git(["log", "-1", IDENTITY, commit]).split("\0");
    written.set(
      commit,
      git(["commit-tree", tree, ...parents.flatMap((one) => ["-p", one])], {
        env: {
          GIT_AUTHOR_DATE: at,
          GIT_AUTHOR_EMAIL: email,
          GIT_AUTHOR_NAME: name,
          GIT_COMMITTER_DATE: on,
          GIT_COMMITTER_EMAIL: mail,
          GIT_COMMITTER_NAME: by,
        },
        input: said.join("\0"),
      }).trim()
    );
  }
  if (now(head) !== head) {
    git(["reset", "--quiet", "--hard", now(head)]);
  }
};

/** Where the branch of tree `id` was as its story files were carried: what a run after the first reads them from, and the way back. */
const carriedRef = (id: string): string => `refs/cawco/ui-mocks/carried/${id}`;

/** Where a rebase of this checkout stopped: the branch's last commit from before it, and what it goes on. */
const stopped = (): { head: string; onto: string } | undefined => {
  const dir = line(
    "rev-parse",
    "--path-format=absolute",
    "--git-path",
    "rebase-merge"
  );
  const read = (name: string): string =>
    readFileSync(join(dir, name), "utf8").trim();
  return existsSync(dir)
    ? { head: read("orig-head"), onto: read("onto") }
    : undefined;
};

const isMovable = (file: string): boolean =>
  file.startsWith(`${MEMBER}src/`) && isStatesFile(file);

/** The story files a carry is about: what `head` changed of them since it was cut at `base`. */
interface Carried {
  /** Every file that goes, of either commit: what no commit of the workspace's keeps. */
  goes: ReadonlySet<string>;
  /** Files that went, which the workspace's product code uses since: they stay, and come back. */
  product: string[];
}

const plansOf = (base: string, head: string) => {
  const was = treeOf(base);
  const before = planOf(was);
  // What stayed beside its component then stays: the branch has it there.
  const stayed = was.files.filter((file) => !before.moves.has(file));
  const own = treeOf(head);
  const present = new Set(own.files);
  const after = planOf(own, {
    helpers: [...before.moves.keys()],
    product: stayed.filter((file) => present.has(file) && !isStatesFile(file)),
  });
  const carried: Carried = {
    goes: new Set([...before.moves.keys(), ...after.moves.keys()]),
    product: [...before.moves.keys()].filter(
      (file) => present.has(file) && !after.moves.has(file)
    ),
  };
  return { after, before, carried };
};

/** The workspace's story files put in the folder, and what they were made from recorded; once. */
const carried = (base: string, head: string, id: string): Carried => {
  const { after, before, carried: found } = plansOf(base, head);
  const ref = uiMocksAtRef(id);
  if (ran(["show-ref", "--quiet", "--verify", ref]).exitCode === 0) {
    console.log("This workspace's story files are in the folder already.");
    return found;
  }
  // Written first by the same hands, so a line both have reads the same.
  const from = placed(before);
  const commit = recorded(from, line("rev-parse", base));
  for (const path of from) {
    gone(path);
  }
  const own = placed(after);
  git(["update-ref", carriedRef(id), head]);
  git(["update-ref", ref, commit]);
  const news = [...after.moves.keys()].filter(
    (file) => !before.moves.has(file)
  );
  console.log(
    `${own.length} story files in the folder, made from the ${from.length} of ${base.slice(0, 10)}.${
      news.length > 0
        ? ` These are your branch's own, which only stories use:\n${news.map((file) => `  ${movedTo(file)}`).join("\n")}\nOne that is the product's goes back beside it.`
        : ""
    }`
  );
  return found;
};

/** The rebase taken on past every stop that is a story file's alone: true once it ended. */
const onward = (goes: ReadonlySet<string>): boolean => {
  while (stopped()) {
    const met = names(git(["diff", "--name-only", "--diff-filter=U", "-z"]));
    const [stories, others] = [
      met.filter((file) => goes.has(file)),
      met.filter((file) => !goes.has(file)),
    ];
    if (stories.length > 0) {
      git(["rm", "--quiet", "--force", "--", ...stories]);
    }
    if (others.length > 0) {
      console.log(
        `The rebase stopped at files that are no story's:\n${others.map((file) => `  ${file}`).join("\n")}\nResolve each, \`git add\` it, and run this again.`
      );
      return false;
    }
    const next = ran(["-c", "core.editor=true", "rebase", "--continue"]);
    const still = names(git(["diff", "--name-only", "--diff-filter=U", "-z"]));
    if (next.exitCode !== 0 && still.length === 0) {
      throw new Error(
        `git rebase --continue: ${next.stderr.toString().trim()}`
      );
    }
  }
  return true;
};

export const carry = async (): Promise<void> => {
  const rebase = stopped();
  const id = await mocksTreeId();
  const begun =
    ran(["show-ref", "--quiet", "--verify", carriedRef(id)]).exitCode === 0;
  const head = begun
    ? line("rev-parse", carriedRef(id))
    : (rebase?.head ?? line("rev-parse", "HEAD"));
  const onto = rebase?.onto ?? line("rev-parse", UPSTREAM);
  if (treeOf(onto).files.some(isMovable)) {
    throw new Error(
      `${UPSTREAM} still has its story files (${onto.slice(0, 10)}): the move has not landed, or \`git fetch origin\` has not run`
    );
  }
  const base = line("merge-base", head, onto);
  if (!treeOf(base).files.some(isMovable)) {
    throw new Error(
      treeOf(head).files.some(isMovable)
        ? "This branch is on the move already, and its commits still hold story files. `git reset --hard ORIG_HEAD` takes back the rebase that put it there; run this then."
        : "This branch is on the move already, and holds no story file: there is nothing to carry."
    );
  }
  if (!rebase && line("status", "--porcelain", "--untracked-files=normal")) {
    throw new Error(
      "Commit what is changed here first: this rewrites commits."
    );
  }
  const { goes, product } = carried(base, head, id);
  // On it already: one whose rebase was taken to its end by hand.
  const there =
    ran(["merge-base", "--is-ancestor", onto, "HEAD"]).exitCode === 0;
  if (!(rebase || there)) {
    without(line("merge-base", "HEAD", onto), goes);
    if (ran(["rebase", UPSTREAM]).exitCode !== 0 && !stopped()) {
      throw new Error(`git rebase ${UPSTREAM} failed; run it to see why`);
    }
  }
  if (!onward(goes)) {
    return;
  }
  // What came back to the product is the branch's own from then on.
  without(onto, new Set([...goes].filter((file) => !product.includes(file))));
  const back = product.filter((file) => !existsSync(join(ROOT, file)));
  if (back.length > 0) {
    git(["checkout", head, "--", ...back]);
    console.log(
      `The product uses these now, so they are back beside it, staged for you to commit:\n${back.map((file) => `  ${file}`).join("\n")}`
    );
  }
  console.log(
    `On ${UPSTREAM} with ${mockFiles().length} mock files. The branch was at ${head}: \`git reset --hard ${head}\` and \`git for-each-ref --format='delete %(refname)' '${uiMocksAtRef(id)}' '${carriedRef(id)}' | git update-ref --stdin\` take this back.`
  );
};
