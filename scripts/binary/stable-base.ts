/**
 * The build the update rigs start from (e2e-test.sh `stablepaired`,
 * `stableopen`): the last published stable's own code. The build being
 * replaced judges the one that replaces it, so an update proven only between
 * two builds of one tree says nothing of the build people run: 0.1.13 rolled
 * back every update of a hub that required paired devices, and no rig saw it
 * before 0.1.14 (2026-12-23).
 *
 * WHICH ONE ({@link stableBase}): the highest `vX.Y.Z` tag on `origin` whose
 * commit does not hold the commit under test. A release's tag is made as its
 * draft is published (publish-release.ts), so a tag there is a published
 * build. The commit a release was cut from, tested again once its tag is up,
 * is held by that tag, so it starts from the stable before it, as it did when
 * it was cut; an old commit starts from the stable people ran then.
 * `CAWCO_TEST_BASE` names a tag in its place (`v0.1.13`).
 *
 * HOW IT IS BUILT ({@link buildStable}): by its own checkout's own
 * `build-binary.ts`, on the Bun that pins, as its release was, with one
 * module of it given: the public key it trusts, which that script takes for
 * tests. Its harnesses and its clock are the ones it shipped with, so its
 * updater gives a trial the minutes it gives people's machines. Its installer
 * is its own too: this tree's refuses a build older than itself.
 */
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface StableBase {
  commit: string;
  tag: string;
}

const STABLE_TAG = /^v\d+\.\d+\.\d+$/u;
/** `git ls-remote`'s line of a tag: its commit, or (`^{}`) the commit an annotated tag names. */
const LISTED = /^([0-9a-f]{40})\trefs\/tags\/([^^\s]+)(\^\{\})?$/u;

const git = async (
  checkout: string,
  args: string[]
): Promise<{ code: number; out: string }> => {
  const child = Bun.spawn(["git", ...args], {
    cwd: checkout,
    env: process.env,
    stdout: "pipe",
    stderr: "inherit",
  });
  const out = await new Response(child.stdout).text();
  return { code: await child.exited, out: out.trim() };
};

/** `git` with these arguments, whose failure is this run's. */
const gitSaid = async (checkout: string, args: string[]): Promise<string> => {
  const { code, out } = await git(checkout, args);
  if (code !== 0) {
    throw new Error(`git ${args.join(" ")} failed (exit ${code})`);
  }
  return out;
};

/** Every stable release published on `origin`, newest first. */
const published = async (checkout: string): Promise<StableBase[]> => {
  const listed = await gitSaid(checkout, [
    "ls-remote",
    "--tags",
    "origin",
    "v*",
  ]);
  const commits = new Map<string, string>();
  for (const line of listed.split("\n")) {
    const [, commit, tag, peeled] = LISTED.exec(line) ?? [];
    if (
      commit &&
      tag &&
      STABLE_TAG.test(tag) &&
      (peeled || !commits.has(tag))
    ) {
      commits.set(tag, commit);
    }
  }
  return [...commits]
    .map(([tag, commit]) => ({ commit, tag }))
    .sort((a, b) => Bun.semver.order(b.tag.slice(1), a.tag.slice(1)));
};

/** The stable release an update to `rev` starts from. */
export const stableBase = async (
  checkout: string,
  rev: string
): Promise<StableBase> => {
  const stables = await published(checkout);
  const asked = process.env.CAWCO_TEST_BASE;
  for (const stable of stables) {
    if (asked && stable.tag !== asked) {
      continue;
    }
    // A clone may not have it: a workspace's takes no tags, and a stable may be cut off main.
    const { code: missing } = await git(checkout, [
      "rev-parse",
      "--quiet",
      "--verify",
      `${stable.commit}^{commit}`,
    ]);
    if (missing) {
      await gitSaid(checkout, [
        "fetch",
        "--quiet",
        "--no-tags",
        "origin",
        `refs/tags/${stable.tag}`,
      ]);
    }
    if (asked) {
      return stable;
    }
    const { code: held } = await git(checkout, [
      "merge-base",
      "--is-ancestor",
      rev,
      stable.commit,
    ]);
    if (held === 1) {
      return stable;
    }
    if (held !== 0) {
      throw new Error(
        `git could not say whether ${stable.tag} holds ${rev} (exit ${held})`
      );
    }
  }
  throw new Error(
    asked
      ? `CAWCO_TEST_BASE is ${asked}, and origin has no such stable release (it has ${stables.map(({ tag }) => tag).join(", ") || "none"})`
      : `origin has no stable release from before ${rev} for the update tests to start from`
  );
};

const run = async (
  argv: string[],
  cwd: string,
  env: Record<string, string | undefined> = process.env
): Promise<void> => {
  const child = Bun.spawn(argv, {
    cwd,
    env,
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await child.exited) !== 0) {
    throw new Error(`${argv.join(" ")} failed in ${cwd}`);
  }
};

const PINNED_BUN = /PINNED_BUN = "([^"]+)"/u;

/** The Bun a checkout's release is built with (its build-binary.ts `PINNED_BUN`, which refuses any other): this one, or its own from the registry, in `into`. */
const pinnedBun = async (tree: string, into: string): Promise<string> => {
  const [, version] =
    PINNED_BUN.exec(
      await Bun.file(join(tree, "scripts/build-binary.ts")).text()
    ) ?? [];
  if (!version) {
    throw new Error(`${tree}'s build-binary.ts names no PINNED_BUN`);
  }
  if (version === Bun.version) {
    return process.execPath;
  }
  await mkdir(into, { recursive: true });
  await writeFile(join(into, "package.json"), "{}\n");
  await run(
    [process.execPath, "add", "--exact", `@oven/bun-linux-x64@${version}`],
    into
  );
  return join(into, "node_modules/@oven/bun-linux-x64/bin/bun");
};

/** Run inside the stable's checkout, by its Bun: that checkout's own build, given the compile's options. */
const BUILD = `const { compileBinary, prepareAssets } = await import(process.argv[1]);
await prepareAssets({ dashboard: true });
await compileBinary(JSON.parse(process.argv[2]));`;

/** What a kept stable build holds: the binary, its own installer, and what its release says of it (`cawco-1.json`). */
export const STABLE_FILES = [
  "cawco-1",
  "installer-1.sh",
  "cawco-1.json",
] as const;

/**
 * `stable` built as `version`, trusting the key at `publicKeyFile`, its files
 * ({@link STABLE_FILES}) put in `kept` whole, by rename: `kept` is there only
 * when all of them are.
 */
export const buildStable = async (
  checkout: string,
  stable: StableBase,
  version: string,
  publicKeyFile: string,
  kept: string
): Promise<void> => {
  const folder = join(kept, "..");
  await mkdir(folder, { recursive: true });
  const work = await mkdtemp(join(folder, "building-"));
  const tree = join(work, "tree");
  const files = join(work, "files");
  await mkdir(files);
  try {
    await gitSaid(checkout, [
      "worktree",
      "add",
      "--quiet",
      "--detach",
      tree,
      stable.commit,
    ]);
    const bun = await pinnedBun(tree, join(work, "bun"));
    // Its scripts call `bun` by name too: the one it pins.
    const env = {
      ...process.env,
      PATH: `${join(bun, "..")}:${process.env.PATH}`,
    };
    await run([bun, "install", "--frozen-lockfile"], tree, env);
    await run(
      [
        bun,
        "-e",
        BUILD,
        join(tree, "scripts/build-binary.ts"),
        JSON.stringify({
          target: "linux-x64",
          outfile: join(files, "cawco-1"),
          version,
          commit: stable.commit,
          testPublicKey: (await Bun.file(publicKeyFile).text()).trim(),
        }),
      ],
      tree,
      env
    );
    await run(
      [
        bun,
        join(tree, "scripts/binary/e2e-fixture.ts"),
        "installer",
        publicKeyFile,
        join(files, "installer-1.sh"),
      ],
      tree,
      env
    );
    const journal: { entries: unknown[] } = await Bun.file(
      join(tree, "packages/hub/drizzle/meta/_journal.json")
    ).json();
    await writeFile(
      join(files, "cawco-1.json"),
      `${JSON.stringify({ ...stable, schemaVersion: journal.entries.length })}\n`
    );
    // Another run may have built it meanwhile: its files are these.
    await rename(files, kept).catch(async (error: unknown) => {
      if (!(await Bun.file(join(kept, "cawco-1.json")).exists())) {
        throw error;
      }
    });
  } finally {
    await git(checkout, ["worktree", "remove", "--force", tree]);
    await rm(work, { recursive: true, force: true });
  }
};
