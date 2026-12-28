/**
 * CawCo's own story files put in a tree the release made from a commit, as
 * they stood for that commit. They are kept outside git, in the folder its
 * project has on the hub (core ui-mocks.ts), so a plain checkout has none,
 * and what the check reads of them reads the product wrong: a component only
 * a story draws is then unused, and a sheet made for both is unlike what the
 * build makes. The hub hands them to a workspace itself; the release's trees
 * are no workspace, and it runs on the hub's own machine (hub-host.ts), so
 * they are read off its disk, from the folder's git history, the files
 * there left as they are.
 *
 * Which version: each commit of the folder that changed them names the code
 * they went with (core `UI_MOCKS_CODE_TRAILER`), and the hub writes them in
 * the order their code landed (hub landing.ts takes them right after the
 * push, in the landing's turn). So the version for a commit is the folder's
 * newest commit whose code that commit holds; every one after it went with
 * code it doesn't have. A commit of the folder made before the hub wrote
 * the trailer names the work item that landed it instead (hub ui-mocks.ts
 * `whose`), and the hub's database keeps the commit that item landed.
 *
 *   bun scripts/release/story-files.ts <checkout>
 */
import { Database } from "bun:sqlite";
import { writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { RELEASE_REPOSITORY } from "../../packages/core/src/binary-distribution";
import { makeFolder } from "../../packages/core/src/folders";
import { hubDbPath, hubProjectsDir } from "../../packages/core/src/paths/hub";
import {
  inTree,
  UI_MOCKS,
  UI_MOCKS_CODE_TRAILER,
} from "../../packages/core/src/ui-mocks";

const listed = (
  pattern: string,
  cwd: string,
  onlyFiles = true
): Promise<string[]> =>
  Array.fromAsync(new Bun.Glob(pattern).scan({ cwd, dot: true, onlyFiles }));

/** git in `cwd`: its exit code and what it printed; `input` on its stdin. */
const git = async (
  cwd: string,
  args: string[],
  input?: string
): Promise<{ code: number; out: Uint8Array; err: string }> => {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    env: process.env,
    stdin: input === undefined ? "ignore" : new Blob([input]),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).bytes(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out, err };
};

/** git's answer as text; thrown where it failed. */
const said = async (cwd: string, args: string[]): Promise<string> => {
  const { code, out, err } = await git(cwd, args);
  if (code !== 0) {
    throw new Error(`git ${args.join(" ")} in ${cwd} failed: ${err.trim()}`);
  }
  return new TextDecoder().decode(out);
};

/** The work item a folder commit from before the trailer says it holds the story files of (hub ui-mocks.ts `whose`): `work item <id>` or `<task>, attempt <id>`. */
const ITEM_OF = /(?:work item|attempt) ([0-9a-f]{8})$/u;

/** A commit of the folder that changed the story files. */
interface Version {
  sha: string;
  subject: string;
  /** Its trailer's commit; empty for none. */
  trailer: string;
}

/** The folder's commits that changed `dir`, newest first. */
const versionsOf = async (root: string, dir: string): Promise<Version[]> =>
  (
    await said(root, [
      "log",
      `--format=%H%x1f%s%x1f%(trailers:key=${UI_MOCKS_CODE_TRAILER},valueonly,separator=)%x1e`,
      "--",
      dir,
    ])
  )
    .split("\x1e")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [sha = "", subject = "", trailer = ""] = entry.split("\x1f");
      return { sha, subject, trailer: trailer.trim() };
    });

/** The code `version` went with, or why that can't be said; `db` the hub's database, for one from before the trailer. */
const codeOf = (
  { subject, trailer }: Version,
  db: () => Database
): { code: string } | { why: string } => {
  if (trailer) {
    return { code: trailer };
  }
  const item = ITEM_OF.exec(subject)?.[1];
  if (!item) {
    return {
      why: `it has no ${UI_MOCKS_CODE_TRAILER} trailer and names no work item`,
    };
  }
  const rows = db()
    .query<{ landed_sha: string | null }, [string]>(
      "SELECT landed_sha FROM work_items WHERE id LIKE ?1 || '%'"
    )
    .all(item);
  const [row] = rows;
  if (rows.length === 1 && row?.landed_sha) {
    return { code: row.landed_sha };
  }
  if (rows.length === 0) {
    return {
      why: `the hub's database (${hubDbPath()}) has no work item ${item}`,
    };
  }
  if (rows.length > 1) {
    return {
      why: `${rows.length} work items in the hub's database start with ${item}`,
    };
  }
  return { why: `work item ${item} landed no commit` };
};

/**
 * Whether `release`'s history holds `code`, asked of the repository `tree`
 * is a checkout of. A commit that repository doesn't know is none of its
 * history: it holds every commit a commit of it stands on.
 */
const holds = async (
  tree: string,
  release: string,
  code: string
): Promise<boolean> =>
  (await git(tree, ["merge-base", "--is-ancestor", code, release])).code === 0;

/** The files of `dir` at folder commit `sha`, by their path in `dir`. */
const filesAt = async (
  root: string,
  dir: string,
  sha: string
): Promise<Map<string, Uint8Array>> => {
  const blobs = (await said(root, ["ls-tree", "-r", "-z", sha, "--", dir]))
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [meta = "", path = ""] = entry.split("\t");
      return {
        blob: meta.split(" ")[2] ?? "",
        path: path.slice(dir.length + 1),
      };
    });
  const { code, out, err } = await git(
    root,
    ["cat-file", "--batch"],
    blobs.map(({ blob }) => `${blob}\n`).join("")
  );
  if (code !== 0) {
    throw new Error(`git cat-file in ${root} failed: ${err.trim()}`);
  }
  // Each answer is `<sha> blob <size>\n<content>\n`, in the order asked.
  const files = new Map<string, Uint8Array>();
  let at = 0;
  for (const { path } of blobs) {
    const end = out.indexOf(0x0a, at);
    const size = Number(
      new TextDecoder().decode(out.subarray(at, end)).split(" ")[2]
    );
    files.set(path, out.subarray(end + 1, end + 1 + size));
    at = end + 1 + size + 1;
  }
  return files;
};

/** The story files a project on this hub keeps for the release's repository, as they stood for the commit `tree` is checked out at, put in `tree`; answers how many. Throws where none can be said to. */
export const putStoryFiles = async (tree: string): Promise<number> => {
  const dir = `${UI_MOCKS}/github.com/${RELEASE_REPOSITORY}`;
  const projects = await listed(`*/${dir}`, hubProjectsDir(), false);
  if (projects.length === 0) {
    throw new Error(
      `No project on this hub keeps ${RELEASE_REPOSITORY}'s story files (${join(hubProjectsDir(), "*", dir)}), and the check can't tell what is used without them`
    );
  }
  if (projects.length > 1) {
    throw new Error(
      `${projects.length} projects on this hub keep ${RELEASE_REPOSITORY}'s story files (${projects.map((one) => one.split("/")[0]).join(", ")}), and which the check reads isn't said`
    );
  }
  const root = join(hubProjectsDir(), (projects[0] ?? "").split("/")[0] ?? "");
  const release = (await said(tree, ["rev-parse", "HEAD"])).trim();
  let opened: Database | undefined;
  const db = () => {
    opened ??= new Database(hubDbPath(), { readonly: true });
    return opened;
  };
  let found: { code: string; version: Version } | undefined;
  try {
    for (const version of await versionsOf(root, dir)) {
      const went = codeOf(version, db);
      if ("why" in went) {
        throw new Error(
          `Which story files go with ${release} can't be said: commit ${version.sha} of ${root} (“${version.subject}”) changed them, and which code they went with is unknown, as ${went.why}`
        );
      }
      if (await holds(tree, release, went.code)) {
        found = { code: went.code, version };
        break;
      }
    }
  } finally {
    opened?.close();
  }
  if (!found) {
    throw new Error(
      `No version of the story files in ${join(root, dir)} went with code that ${release} holds: each went with a commit landed after it, or on another branch`
    );
  }
  const { code, version } = found;
  const files = await filesAt(root, dir, version.sha);
  const roots = (await listed("{apps,packages}/*/vite.config.*", tree)).map(
    dirname
  );
  await Promise.all(
    [...files].map(async ([file, bytes]) => {
      const to = join(tree, inTree(file, roots));
      await makeFolder(dirname(to));
      await writeFile(to, bytes);
    })
  );
  console.log(
    `[release] story files of ${root} at ${version.sha} (“${version.subject}”), which went with ${code}`
  );
  return files.size;
};

if (import.meta.main) {
  const [, , tree] = Bun.argv;
  if (!tree) {
    console.error("Usage: bun scripts/release/story-files.ts <checkout>");
    process.exit(2);
  }
  console.log(`${await putStoryFiles(resolve(tree))} story files in ${tree}`);
}
