/**
 * The hands of story-files-out.ts: the plan's files written to the folder,
 * and a workspace that was open when they left git taken across.
 *
 * A workspace's commits change story files the branch has deleted, so a
 * rebase onto it stops at each. {@link carry} first puts the branch on the
 * commit right before the move, where git merges a story file as any other;
 * then writes its story files to the folder, with a record that names what
 * they were made from: the files as the move itself wrote them, by the same
 * plan from that commit, which is what the project's folder on the hub has
 * (core ui-mocks-record.ts). So its own edits alone are its changes, and its
 * landing merges them as any workspace's. Last its commits go onto the
 * branch without them.
 */
import {
  existsSync,
  mkdirSync,
  rmdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { UI_MOCKS_RECORD } from "../../../packages/core/src/ui-mocks-record";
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

const ran = (
  args: readonly string[],
  { env, input = "" }: { env?: Record<string, string>; input?: string } = {}
) =>
  Bun.spawnSync(["git", "-C", ROOT, ...args], {
    env: { ...process.env, ...env },
    stdin: Buffer.from(input),
    stdout: "pipe",
    stderr: "pipe",
  });

/** git's stdout, whole; an exit but 0 throws its words. */
const git = (...asked: Parameters<typeof ran>): string => {
  const { exitCode, stderr, stdout } = ran(...asked);
  if (exitCode !== 0) {
    throw new Error(
      `git ${asked[0].join(" ")} exited ${exitCode}: ${stderr.toString().trim()}`
    );
  }
  return stdout.toString();
};
const line = (...args: string[]): string => git(args).trim();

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
    git(["ls-tree", "-r", "-z", commit])
      .split("\0")
      .filter(Boolean)
      .flatMap((entry) => {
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

/** The commit of `UPSTREAM` that took the story files out: the newest that changed one, none being left. */
const theMove = (): string => {
  const stories = `:(glob)${MEMBER}src/**/*.stories.*`;
  if (
    line("ls-tree", "-r", "--name-only", UPSTREAM).split("\n").some(isMovable)
  ) {
    throw new Error(
      `${UPSTREAM} still has its story files: the move has not landed, or \`git fetch origin\` has not run`
    );
  }
  return line("rev-list", "-1", UPSTREAM, "--", stories);
};

const isMovable = (file: string): boolean =>
  file.startsWith(`${MEMBER}src/`) && isStatesFile(file);

/** The branch rebased onto `onto`; the words that stop the carry where git needs someone. */
const rebased = (onto: string): void => {
  const { exitCode, stdout } = ran(["rebase", onto]);
  if (exitCode !== 0) {
    throw new Error(
      `${stdout.toString().trim()}\nThe rebase onto ${onto} stopped. Resolve it as any other (\`git add\`, \`git rebase --continue\`), then run this again.`
    );
  }
};

export const carry = (): void => {
  if (existsSync(join(ROOT, UI_MOCKS_RECORD))) {
    throw new Error(
      "This workspace has its story files in the folder already."
    );
  }
  if (line("status", "--porcelain")) {
    throw new Error(
      "Commit what is changed here first, or end the rebase under way (one onto the move itself with `git rebase --abort`): this rewrites commits."
    );
  }
  const move = theMove();
  if (ran(["merge-base", "--is-ancestor", move, "HEAD"]).exitCode === 0) {
    throw new Error("This branch is past the move: there is nothing to carry.");
  }
  const before = `${move}^`;
  rebased(line("rev-parse", before));
  const head = line("rev-parse", "HEAD");

  const was = treeOf(before);
  const given = planOf(was);
  const own = treeOf(head);
  const present = new Set(own.files);
  // What stayed beside its component then stays: the branch has it there.
  const now = planOf(own, {
    helpers: [...given.moves.keys()],
    product: was.files.filter(
      (file) =>
        !given.moves.has(file) && present.has(file) && !isStatesFile(file)
    ),
  });
  // Files the move took, which this workspace's product code uses since.
  const product = [...given.moves.keys()].filter(
    (file) => present.has(file) && !now.moves.has(file)
  );

  // Written first by the same hands, so a line both have reads the same.
  const from = placed(given);
  const names = git(["hash-object", "--no-filters", "--stdin-paths"], {
    input: from.map((path) => `${path}\n`).join(""),
  }).split("\n");
  for (const path of from) {
    gone(path);
  }
  const moved = placed(now);
  mkdirSync(dirname(join(ROOT, UI_MOCKS_RECORD)), { recursive: true });
  writeFileSync(
    join(ROOT, UI_MOCKS_RECORD),
    `${JSON.stringify({ commit: "", files: Object.fromEntries(from.map((path, at) => [path, names[at]])) }, null, 2)}\n`
  );

  // Every commit without the files that go: as the move, each deletes them.
  const list = join(line("rev-parse", "--absolute-git-dir"), "story-files");
  writeFileSync(
    list,
    [...new Set([...given.moves.keys(), ...now.moves.keys()])]
      .filter((file) => !product.includes(file))
      .map((file) => `${file}\0`)
      .join("")
  );
  if (head !== line("rev-parse", before)) {
    git(
      [
        "filter-branch",
        "--force",
        "--prune-empty",
        "--index-filter",
        `git --literal-pathspecs rm -q --cached --ignore-unmatch --pathspec-from-file='${list}' --pathspec-file-nul`,
        `${line("rev-parse", before)}..HEAD`,
      ],
      { env: { FILTER_BRANCH_SQUELCH_WARNING: "1" } }
    );
  }
  rmSync(list);
  rebased(UPSTREAM);
  const back = product.filter((file) => !existsSync(join(ROOT, file)));
  if (back.length > 0) {
    git(["checkout", head, "--", ...back]);
    console.log(
      `The product uses these now, so they are back beside it, staged for you to commit:\n${back.map((file) => `  ${file}`).join("\n")}`
    );
  }
  const news = [...now.moves.keys()].filter((file) => !given.moves.has(file));
  if (news.length > 0) {
    console.log(
      `These are your branch's own, which only stories use:\n${news.map((file) => `  ${movedTo(file)}`).join("\n")}\nOne that is the product's goes back beside it.`
    );
  }
  console.log(
    `On ${UPSTREAM} with ${mockFiles().length} mock files, ${moved.length} of them written here. The branch was at ${head}, right before the move: \`git reset --hard ${head}\` and \`rm -r ${MEMBER}.cawco/ui-mocks ${UI_MOCKS_RECORD}\` take this back.`
  );
};
