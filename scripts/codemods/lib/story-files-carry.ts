/**
 * A workspace that was open when the story files left git, taken past the
 * move (story-files-out.ts `--carry`).
 *
 * Its commits change story files the branch has deleted, so a rebase onto it
 * stops at each. {@link carry} first puts the branch on the commit right
 * before the move, where git merges a story file as any other, and goes on
 * as that commit's own copy of this script. What the workspace changed of
 * its stories is then what differs between two plans, that commit's and its
 * own, both written by the move's hands; and it goes to the folder by the
 * rule a landing goes by (hub ui-mocks-merge.ts), whatever the folder has:
 *
 * - a file the hub never gave the workspace (it was cut before the project's
 *   folder was made, or before the move landed) comes as the branch has it,
 *   on record as the move wrote it, which is what the hub has;
 * - one it was given stays as it was given, with what was edited since, and
 *   takes the branch's own change to it; its record stays as it was. One the
 *   branch deleted beside its component goes, unless the folder had it here
 *   by then: that was the second of its two places taken out, as a design
 *   opened on it asks (agent stage.ts `placedFirst`).
 *
 * So the landing reads the workspace's own changes as any other's. Last its
 * commits go onto the branch without the story files.
 *
 * What the folder held is copied into the git directory before anything is
 * written ({@link HELD}): a run cut short is taken up where it was, and one
 * that is done can be taken back.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  mockChangeLines,
  mockChanges,
  UI_MOCKS_RECORD,
  type UiMocksRecord,
} from "../../../packages/core/src/ui-mocks-record";
import {
  isMarked,
  meeting,
  same,
} from "../../../packages/hub/src/ui-mocks-merge";
import { installedOrExit } from "../../lib/installed";
import { mocksLook } from "../../lib/mocks-changed";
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
import { git, line, placed, ran } from "./story-files-hands";

const UPSTREAM = "origin/main";
const SCRIPT = "scripts/codemods/story-files-out.ts";
const STORIES = `:(glob)${MEMBER}src/**/*.stories.*`;
/** The dashboard's folder of them, from the repository's root, with its `/`. */
const FOLDER = movedTo(MEMBER);

/** Files by their path from the repository's root. */
type Files = Map<string, Buffer>;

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

const isMovable = (file: string): boolean =>
  file.startsWith(`${MEMBER}src/`) && isStatesFile(file);

/** The states files `commit` has beside their components. */
const besideIn = (commit: string): string[] =>
  git(["ls-tree", "-r", "-z", "--name-only", commit, "--", `${MEMBER}src`])
    .split("\0")
    .filter(isMovable);

/** The commit of `UPSTREAM` that took the story files out, ahead of this branch: the first that left none, whatever landed beside a component by mistake since. Undefined for a branch past it. */
const theMove = (): string | undefined => {
  const move = git([
    "log",
    "--reverse",
    "--format=%H",
    "--diff-filter=D",
    `HEAD..${UPSTREAM}`,
    "--",
    STORIES,
  ])
    .split("\n")
    .filter(Boolean)
    .find((commit) => besideIn(commit).length === 0);
  if (move) {
    return move;
  }
  const left = besideIn(line("merge-base", "HEAD", UPSTREAM));
  if (left.length > 0) {
    throw new Error(
      `${UPSTREAM} has no move ahead of this branch, which has ${left.length} states files of its beside their components (${left[0]}): the move has not landed, or \`git fetch origin\` has not run.`
    );
  }
};

/** The branch rebased onto `onto`; the words that stop the carry where git needs someone. */
const rebased = (onto: string): void => {
  const { exitCode, stdout } = ran(["rebase", onto]);
  if (exitCode !== 0) {
    throw new Error(
      `${stdout.toString().trim()}\nThe rebase onto ${onto} stopped. Resolve it as any other (\`git add\`, \`git rebase --continue\`), then run this again.`
    );
  }
};

/** A carry under way, in the git directory: `folder` and `record.json`, the story files as they stood, and `state.json`, once they are written. */
const HELD = join(line("rev-parse", "--absolute-git-dir"), "story-files");
const HELD_FOLDER = join(HELD, "folder");
const HELD_RECORD = join(HELD, "record.json");
const HELD_STATE = join(HELD, "state.json");
/** The same of the last one that was done. */
const BEFORE = `${HELD}-before`;
const RECORD = join(ROOT, UI_MOCKS_RECORD);

/** What is left to do once the story files are written. */
interface State {
  /** The files that go from every commit. */
  drops: string[];
  /** Where the branch was, right before the move. */
  head: string;
  /** Files the move took that this workspace's product code uses since: they go back beside it. */
  product: string[];
}

const copied = (from: string, to: string): void => {
  rmSync(to, { force: true, recursive: true });
  if (existsSync(from)) {
    mkdirSync(dirname(to), { recursive: true });
    // When the folder was given a file is read off it ({@link leftIn}).
    cpSync(from, to, { preserveTimestamps: true, recursive: true });
  }
};

/** The story files as they stand, held. */
const hold = (): void => {
  rmSync(HELD, { force: true, recursive: true });
  mkdirSync(HELD);
  copied(join(ROOT, FOLDER), HELD_FOLDER);
  copied(RECORD, HELD_RECORD);
};

/** Those held put back where they stood. */
const putBack = (): void => {
  copied(HELD_FOLDER, join(ROOT, FOLDER));
  copied(HELD_RECORD, RECORD);
  rmSync(HELD, { force: true, recursive: true });
};

/** `plan`'s files as the move writes them, with git's names for them in its store: the other side of a later diff. The folder is left with none. */
const written = (plan: Plan): { files: Files; names: Map<string, string> } => {
  rmSync(join(ROOT, FOLDER), { force: true, recursive: true });
  const paths = placed(plan);
  const names = git(["hash-object", "-w", "--no-filters", "--stdin-paths"], {
    input: paths.map((path) => `${path}\n`).join(""),
  }).split("\n");
  const files: Files = new Map(
    paths.map((path) => [path, readFileSync(join(ROOT, path))])
  );
  rmSync(join(ROOT, FOLDER), { force: true, recursive: true });
  return {
    files,
    names: new Map(paths.map((path, at) => [path, names[at] ?? ""])),
  };
};

/** The workspace's story files as they stand, and the record of what it was given. A folder gone whole is one a clean took (core `mockChanges`): it was given none. */
const standing = (): { files: Files; record: UiMocksRecord } => {
  const files: Files = new Map(
    mockFiles()
      .filter((path) => path.startsWith(FOLDER))
      .map((path) => [path, readFileSync(join(ROOT, path))])
  );
  const record = mocksLook()?.record ?? { commit: "", files: {} };
  return {
    files,
    record:
      files.size > 0
        ? record
        : {
            commit: record.commit,
            files: Object.fromEntries(
              Object.entries(record.files).filter(
                ([path]) => !path.startsWith(FOLDER)
              )
            ),
          },
  };
};

/** When `commits` last took out each file they deleted, in git's seconds, by the name it has in the folder. */
const takenOut = (commits: string): Map<string, number> => {
  const at = new Map<string, number>();
  let when = 0;
  const said = git([
    "-c",
    "core.quotePath=false",
    "log",
    "--reverse",
    "--no-renames",
    "--diff-filter=D",
    "--name-only",
    "--format=%x00%at",
    commits,
    "--",
    `${MEMBER}src`,
  ]);
  for (const one of said.split("\n").filter(Boolean)) {
    if (one.startsWith("\0")) {
      when = Number(one.slice(1));
    } else {
      at.set(movedTo(one), when);
    }
  }
  return at;
};

/** The files of the folder this branch took out from beside their components (`taken`) once the folder had them here: a file is written there as it is given, and again only for another content. */
const leftIn = (
  { files, record }: ReturnType<typeof standing>,
  taken: ReadonlyMap<string, number>,
  own: Files
): Set<string> =>
  new Set(
    [...taken].flatMap(([path, at]) => {
      const isGiven = files.has(path) && record.files[path] !== undefined;
      return isGiven &&
        !own.has(path) &&
        at >=
          Math.floor(
            statSync(join(HELD_FOLDER, path.slice(FOLDER.length))).mtimeMs /
              SECOND
          )
        ? path
        : [];
    })
  );
const SECOND = 1000;

/** One story file as the carry meets it: as the move wrote it (`was`), as this branch has it (`mine`) and as the folder has it (`is`), null for none each. */
interface Met {
  is: Buffer | null;
  /** Whether the workspace was given it. */
  known: boolean;
  mine: Buffer | null;
  /** Whether it is gone from beside its component because its place is the folder: moved there by hand, or left there alone. */
  moved: boolean;
  was: Buffer | null;
}

/** What the folder is to hold of it. */
const kept = async ({
  is,
  known,
  mine,
  moved,
  was,
}: Met): ReturnType<typeof meeting> => {
  if (!(known || is)) {
    return { to: mine };
  }
  return moved || same(mine, was)
    ? { to: is }
    : await meeting(mine, is, {
        base: () => Promise.resolve(was?.toString("utf8")),
        still: same(is, was),
      });
};

/** What the branch changed of its stories, `given` to `own`, brought onto `there`: the files, their record, those that hold both versions of an overlap, and those that stay though they are gone from beside their components ({@link leftIn}). */
const brought = async (
  there: ReturnType<typeof standing>,
  given: ReturnType<typeof written>,
  own: Files,
  taken: ReadonlyMap<string, number>
): Promise<{
  both: string[];
  files: Files;
  record: UiMocksRecord;
  stay: string[];
}> => {
  const files = new Map(there.files);
  const notes = new Map(Object.entries(there.record.notes ?? {}));
  const both: string[] = [];
  const left = leftIn(there, taken, own);
  for (const path of new Set([...given.files.keys(), ...own.keys()])) {
    const is = there.files.get(path) ?? null;
    const known = there.record.files[path] !== undefined;
    const mine = own.get(path) ?? null;
    const { marked, note, to } = await kept({
      is,
      known,
      mine,
      moved: left.has(path) || !(known || mine),
      was: given.files.get(path) ?? null,
    });
    files.delete(path);
    if (to) {
      files.set(path, Buffer.from(to));
    }
    if (note) {
      notes.set(path, note);
    }
    if (marked) {
      both.push(path);
    }
  }
  // Given by the hub, or else as the move wrote it.
  const on = { ...Object.fromEntries(given.names), ...there.record.files };
  return {
    both,
    files,
    stay: [...left],
    record: {
      ...there.record,
      files: Object.fromEntries(
        Object.entries(on).sort(([one], [other]) => (one < other ? -1 : 1))
      ),
      ...(notes.size > 0 ? { notes: Object.fromEntries(notes) } : {}),
    },
  };
};

/** The two plans, the move's own and this branch's, and what each file of them is. */
const plans = (before: string, head: string) => {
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
  const product = [...given.moves.keys()].filter(
    (file) => present.has(file) && !now.moves.has(file)
  );
  return { given, now, product };
};

const listed = (files: readonly string[]): string =>
  files.map((file) => `  ${file}`).join("\n");

/** The story files written, from the commit right before the move. */
const write = async (before: string): Promise<State> => {
  const head = line("rev-parse", "HEAD");
  const { given, now, product } = plans(before, head);
  const there = standing();
  const unread = [...there.files].flatMap(([path, bytes]) =>
    isMarked(bytes) ? path : []
  );
  if (unread.length > 0) {
    throw new Error(
      `These hold both versions of an overlap already. Leave what is right in each, then run this again:\n${listed(unread)}`
    );
  }
  hold();
  try {
    // By the same hands, so a line both have reads the same.
    const from = written(given);
    const { both, files, record, stay } = await brought(
      there,
      from,
      written(now).files,
      takenOut(`${before}..${head}`)
    );
    for (const [path, bytes] of files) {
      mkdirSync(dirname(join(ROOT, path)), { recursive: true });
      writeFileSync(join(ROOT, path), bytes);
    }
    mkdirSync(dirname(RECORD), { recursive: true });
    writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`);
    if (both.length > 0) {
      console.log(
        `Changed by this branch and in the folder too. Each holds both versions where they overlap, between \`<<<<<<< landed\` and \`>>>>>>> yours\`; leave what is right in each before you finish:\n${listed(both)}`
      );
    }
    if (stay.length > 0) {
      console.log(
        `Your commits took these out from beside their components once the folder had them here, so they stay in the folder. Delete one there if the story is to go:\n${listed(stay)}`
      );
    }
    const news = [...now.moves.keys()].filter((file) => !given.moves.has(file));
    if (news.length > 0) {
      console.log(
        `These are your branch's own, which only stories use:\n${listed(news.map(movedTo))}\nOne that is the product's goes back beside it.`
      );
    }
    const state: State = {
      drops: [...new Set([...given.moves.keys(), ...now.moves.keys()])].filter(
        (file) => !product.includes(file)
      ),
      head,
      product,
    };
    writeFileSync(HELD_STATE, JSON.stringify(state));
    return state;
  } catch (error) {
    putBack();
    throw error;
  }
};

/** Every commit without the files that go, as the move has it: each deletes them. */
const dropped = ({ drops, head }: State): void => {
  const from = line("merge-base", "HEAD", UPSTREAM);
  // Moved on from there, they are dropped already.
  if (line("rev-parse", "HEAD") !== head || head === from) {
    return;
  }
  const list = join(HELD, "drops");
  writeFileSync(list, drops.map((file) => `${file}\0`).join(""));
  git(
    [
      "filter-branch",
      "--force",
      // Not in the tree, where a run cut short would leave it for git to see.
      "-d",
      join(HELD, "rewrite"),
      "--prune-empty",
      "--index-filter",
      `git --literal-pathspecs rm -q --cached --ignore-unmatch --pathspec-from-file='${list}' --pathspec-file-nul`,
      `${from}..HEAD`,
    ],
    { env: { FILTER_BRANCH_SQUELCH_WARNING: "1" } }
  );
};

/** The tree put in step with a branch whose commits have dropped the files, where that run was cut short before it was: nothing but those files differs, and the folder has them. */
const inStep = ({ drops, head }: State): void => {
  if (
    line("rev-parse", "HEAD") === head ||
    existsSync(join(dirname(HELD), "rebase-merge"))
  ) {
    return;
  }
  const dropping = new Set(drops);
  const off = git(["diff", "--name-only", "-z", "--no-renames", "HEAD"])
    .split("\0")
    .filter(Boolean);
  if (off.length > 0 && off.every((file) => dropping.has(file))) {
    git(["reset", "-q", "--hard"]);
  }
};

/** The branch onto the move, its story files written; and what was done. */
const finish = (state: State): void => {
  const { head, product } = state;
  dropped(state);
  rebased(UPSTREAM);
  const back = product.filter((file) => !existsSync(join(ROOT, file)));
  if (back.length > 0) {
    git(["checkout", head, "--", ...back]);
    console.log(
      `The product uses these now, so they are back beside it, staged for you to commit:\n${listed(back)}`
    );
  }
  rmSync(BEFORE, { force: true, recursive: true });
  renameSync(HELD, BEFORE);
  const look = mocksLook();
  const changes = look ? mockChanges(look) : [];
  console.log(
    changes.length > 0
      ? `This workspace's own story changes, which land with its work:\n${listed(mockChangeLines(changes))}`
      : "This workspace changed no story."
  );
  const gone = changes.filter(({ now }) => now === null);
  if (gone.length > 0) {
    console.log(
      `Those marked D are deleted here, and go from the project's folder as this lands. To keep one after all:\n${listed(gone.map(({ path, was }) => `git cat-file blob ${was} > ${path}`))}`
    );
  }
  console.log(
    `On ${UPSTREAM} with ${mockFiles().length} story files and their helpers in the folder. To take this back: \`git reset --hard ${head}\`, and the folder and its record as they were are in ${BEFORE}.`
  );
};

/** The carry a run before this one was cut short in, its story files written. */
const underWay = (): State | undefined => {
  if (!existsSync(HELD)) {
    return;
  }
  if (!existsSync(HELD_STATE)) {
    putBack();
    return;
  }
  // Taken back by hand since, it starts over.
  return existsSync(RECORD)
    ? (JSON.parse(readFileSync(HELD_STATE, "utf8")) as State)
    : undefined;
};

export const carry = async (): Promise<void> => {
  const left = underWay();
  if (left) {
    inStep(left);
  }
  if (line("status", "--porcelain")) {
    throw new Error(
      "Commit what is changed here first, or end the rebase under way (one onto the move itself with `git rebase --abort`): this rewrites commits."
    );
  }
  if (left) {
    finish(left);
    return;
  }
  const move = theMove();
  if (!move) {
    console.log("This branch is past the move: there is nothing to carry.");
    return;
  }
  const before = line("rev-parse", `${move}^`);
  const at = line("rev-parse", "HEAD");
  rebased(before);
  if (line("rev-parse", "HEAD") !== at) {
    // As the move was made: by that commit's own plan and formatter.
    const { exitCode } = Bun.spawnSync(
      [process.execPath, join(ROOT, SCRIPT), "--carry"],
      { cwd: ROOT, env: process.env, stdio: ["ignore", "inherit", "inherit"] }
    );
    process.exitCode = exitCode;
    return;
  }
  installedOrExit(`bun ${SCRIPT} --carry`);
  finish(await write(before));
};
