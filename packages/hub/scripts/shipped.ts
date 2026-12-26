/**
 * What is in people's hands, as the release records say: git tags on origin.
 * A published nightly is `nightly-<count>-<commit>` (publish-release.ts
 * creates it at the build's commit); a TestFlight build is
 * `testflight-<ios|mac>-<build>` (testflight.sh tags its commit before the
 * upload). They are read from origin itself, never from this clone's tags: a
 * clone cut without `--tags`, or fetched before a build was recorded, would
 * otherwise check against less than what ships, and say nothing. A tagged
 * commit this clone lacks is fetched by its id. A TestFlight build installed
 * on a device but uploaded without its tag reads as not shipped, so
 * openapi:check would let a bridge it still reads be dropped.
 */

import { gitShort } from "@cawco/core/git-short";
import { DAY_MS } from "@cawco/core/time";

/**
 * How long a TestFlight build stays installable: "Your build becomes
 * unavailable for testers after 90 days"
 * (https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).
 * One expired early by hand is still counted, the safe side.
 */
const TESTFLIGHT_DAYS = 90;
/**
 * TestFlight builds the hub no longer serves, `<platform> <build>`, though
 * still inside their 90 days: no hub built from here is held to what they
 * read. Each is expired on TestFlight once the app that reads the new wire
 * ships (`testflight.sh --expire <build>`, the app's owed list).
 *
 * - ios 20261015, 20261015.3, 20261017: they read a session row's run and
 *   step and a transcript block's run event, which the hub stopped sending
 *   when the multi-step run engine went (the owner's "The delegation tree
 *   is the run"); until updated they show no runs.
 *
 * ios 20261018, the newest, expired on 2026-10-26 and its tag is gone from
 * origin, so the hub is held to no app's wire until a build ships again. That
 * one is not listed here: it is the app in use, served until a newer one ships.
 */
const UNSERVED_TESTFLIGHT = new Set([
  "ios 20261015",
  "ios 20261015.3",
  "ios 20261017",
]);
const NIGHTLY = /^nightly-(\d+)-[0-9a-f]+$/u;
/** A stable release's tag. */
const STABLE = /^v\d+\.\d+\.\d+$/u;
/** A build number is its upload day, `yyyymmdd`, then `.2`, `.3` (testflight.py `next_number`). */
const TESTFLIGHT = /^testflight-(ios|mac)-((\d{4})(\d{2})(\d{2})(?:\.\d+)?)$/u;

export interface Baseline {
  /**
   * A TestFlight build: an app, which cannot reload, so no WIRE_PROTOCOL
   * bump takes it to a new wire (the hub sends a client on an older wire the
   * board's snapshot only). The command that ends its record once the hub no
   * longer serves it.
   */
  app?: { expire: string };
  commit: string;
  label: string;
}

/**
 * Git run against the repository itself (`--git-common-dir`), not the
 * checkout `cwd` names: a linked worktree shares its clone's remotes and
 * objects, and a CawCo workspace's git door serves origin to the clone's own
 * git dir alone, so from a worktree's dir origin is refused.
 */
const repoDirs = new Map<string, string>();
const git = (cwd: string, args: string[]) => {
  let repo = repoDirs.get(cwd);
  if (!repo) {
    const found = Bun.spawnSync(
      ["git", "rev-parse", "--path-format=absolute", "--git-common-dir"],
      { env: process.env, cwd, stderr: "pipe" }
    );
    if (found.exitCode !== 0) {
      throw new Error(
        `${cwd} is not in a git repository: ${found.stderr.toString().trim()}`
      );
    }
    repo = found.stdout.toString().trim();
    repoDirs.set(cwd, repo);
  }
  return Bun.spawnSync(["git", `--git-dir=${repo}`, ...args], {
    env: process.env,
    cwd,
    stderr: "pipe",
  });
};

/** The branch the next stable release is cut on: what is on it is about to be in people's hands. */
const RELEASE_BRANCH = "release-next";
const HEADS = "refs/heads/";

/** Origin's release tags and its release branch, by name, each the commit it names; read once a process. */
let read: Map<string, string> | undefined;
const originTags = (cwd: string): Map<string, string> => {
  if (read) {
    return read;
  }
  const listed = git(cwd, [
    "ls-remote",
    "origin",
    "refs/tags/nightly-*",
    "refs/tags/testflight-*",
    "refs/tags/v*",
    `${HEADS}${RELEASE_BRANCH}`,
  ]);
  if (listed.exitCode !== 0) {
    throw new Error(
      `origin can't be reached, so what is shipped is unknown and nothing is checked against it: git ls-remote origin: ${listed.stderr.toString().trim()}`
    );
  }
  const byName = new Map<string, string>();
  for (const line of listed.stdout.toString().split("\n").filter(Boolean)) {
    const [sha, ref] = line.split("\t") as [string, string];
    const name = ref.startsWith(HEADS)
      ? ref.slice(HEADS.length)
      : ref.slice("refs/tags/".length);
    // An annotated tag's `^{}` line is the commit it names; it wins over the tag object.
    if (name.endsWith("^{}")) {
      byName.set(name.slice(0, -3), sha);
    } else if (!byName.has(name)) {
      byName.set(name, sha);
    }
  }
  const missing = [...new Set(byName.values())].filter(
    (sha) => git(cwd, ["cat-file", "-e", `${sha}^{commit}`]).exitCode !== 0
  );
  if (missing.length) {
    const fetched = git(cwd, [
      "fetch",
      "--quiet",
      "--no-tags",
      "origin",
      ...missing,
    ]);
    if (fetched.exitCode !== 0) {
      throw new Error(
        `origin's shipped commits ${missing.join(", ")} could not be fetched: ${fetched.stderr.toString().trim()}`
      );
    }
  }
  read = byName;
  return byName;
};
const tags = (cwd: string, prefix: string): [string, string][] =>
  [...originTags(cwd)].filter(([name]) => name.startsWith(prefix));

/**
 * The newest stable this branch is a repair of: its commit is on the branch's
 * own line of first parents. A stable is cut on a branch of its own and merged
 * into main, so it is never on main's line, nor on that of a branch cut from
 * main, however far behind. A stable tagged on this very commit is not
 * counted: it is the one being released.
 */
const repairedStable = (cwd: string): Baseline | undefined => {
  const head = inCheckout(cwd, ["rev-parse", "HEAD"]).stdout.toString().trim();
  const [newest] = tags(cwd, "v")
    .filter(([tag, tagged]) => STABLE.test(tag) && tagged !== head)
    .sort(([one], [other]) => Bun.semver.order(other.slice(1), one.slice(1)));
  if (!newest) {
    return;
  }
  const [label, commit] = newest;
  const line = inCheckout(cwd, ["rev-list", "--first-parent", "HEAD"])
    .stdout.toString()
    .split("\n");
  return line.includes(commit) ? { label, commit } : undefined;
};

/** A published nightly's sequence, the count its tag carries: its commit's first parents (release/steps/version.ts). */
const sequenceOf = (nightly: Baseline): number =>
  Number(nightly.label.slice("nightly ".length));

/**
 * What lets a repair of `stable` leave out the nightlies `ahead` of it, held
 * here and not only said. An update goes by `sequence`, never by the version's
 * name, so none of them takes a build whose count is not above its own. And a
 * repair brings no migration: one numbered here would meet main's of the same
 * number, and the next stable is compared with nightlies alone.
 */
const holdRepair = (
  cwd: string,
  stable: Baseline,
  ahead: readonly Baseline[]
): void => {
  const counted = inCheckout(cwd, [
    "rev-list",
    "--count",
    "--first-parent",
    "HEAD",
  ]);
  const sequence = Number(counted.stdout.toString().trim());
  const taker = ahead.find((nightly) => sequenceOf(nightly) <= sequence);
  if (counted.exitCode !== 0 || !sequence || taker) {
    throw new Error(
      `This branch repairs ${stable.label}, and ${taker ? `a machine on ${taker.label} would take it, whose sequence is not above this one's ${sequence}` : "its sequence can't be read"}: it can't be released beside the nightlies it does not descend from.`
    );
  }
  const migrations = inCheckout(cwd, [
    "diff",
    "--name-only",
    stable.commit,
    "HEAD",
    "--",
    "packages/hub/drizzle",
  ]);
  if (migrations.exitCode !== 0 || migrations.stdout.toString().trim()) {
    throw new Error(
      `This branch repairs ${stable.label} and its migrations are not that stable's: ${migrations.stdout.toString().trim() || migrations.stderr.toString().trim()}. A repair brings none.`
    );
  }
};

let repairSaid = false;

/**
 * Every published nightly on origin, newest first: the builds machines run.
 * Each one's agent meets a hub built now until it updates, and it updates
 * through routes that hub must still answer.
 *
 * A repair of the newest stable ({@link repairedStable}) is held to that
 * stable and the nightlies it descends from: the builds its people come from. A
 * later one is no build it follows, and none takes it: a machine installs only
 * a build with more commits behind it than its own (release-manifest.ts
 * `sequence`) and with every migration its database holds.
 */
export const publishedNightlies = (cwd: string): Baseline[] => {
  const nightlies = tags(cwd, "nightly-")
    .map(([tag, commit]) => ({ commit, count: Number(NIGHTLY.exec(tag)?.[1]) }))
    .filter(({ count }) => Number.isFinite(count))
    .sort((a, b) => b.count - a.count)
    .map(({ commit, count }) => ({ label: `nightly ${count}`, commit }));
  if (!nightlies.length) {
    throw new Error(
      "origin has no nightly-* tag, so the newest published nightly is unknown"
    );
  }
  const stable = repairedStable(cwd);
  if (!stable) {
    return nightlies;
  }
  const { ahead } = nightliesAhead(cwd, nightlies);
  // The stable itself first: it is what its people run, and the nightly it was
  // cut with goes once five newer ones stand (publish-release.ts).
  const own = [
    stable,
    ...nightlies.filter((nightly) => !ahead.includes(nightly)),
  ];
  holdRepair(cwd, stable, ahead);
  if (ahead.length && !repairSaid) {
    repairSaid = true;
    console.log(
      `This branch repairs ${stable.label} (${gitShort(cwd, stable.commit)}): it is compared with ${own.map(({ label }) => label).join(" and ")}. NOT COMPARED with ${ahead.map(({ label }) => label).join(", ")}, because each was cut from a later main, and its sequence is above this build's, so no machine on one takes it.`
    );
  }
  return own;
};

/** The newest published nightly: the highest build count among origin's tags. */
export const newestNightly = (cwd: string): Baseline =>
  publishedNightlies(cwd)[0] as Baseline;

/** What takes over a rolled-back trial's rows (hub db/undone-trial.ts): a build without it takes none, so it reads nothing this one wrote. */
const TAKES_TRIAL = "packages/hub/src/db/undone-trial.ts";

/**
 * The builds an update to this one can be rolled back to that then read what
 * it wrote: the newest stable release, the release about to go out, and the
 * newest nightly, each once it takes a trial's rows over. One commit once.
 */
export const rollbackReaders = (cwd: string): Baseline[] => {
  const [stable] = tags(cwd, "v")
    .filter(([tag]) => STABLE.test(tag))
    .sort(([a], [b]) => Bun.semver.order(b.slice(1), a.slice(1)));
  const next = originTags(cwd).get(RELEASE_BRANCH);
  const readers: Baseline[] = [
    ...(stable ? [{ label: stable[0], commit: stable[1] }] : []),
    ...(next
      ? [{ label: `the release on ${RELEASE_BRANCH}`, commit: next }]
      : []),
    newestNightly(cwd),
  ];
  const commits = new Set<string>();
  return readers.filter(({ commit }) => {
    if (
      commits.has(commit) ||
      git(cwd, ["cat-file", "-e", `${commit}:${TAKES_TRIAL}`]).exitCode !== 0
    ) {
      return false;
    }
    commits.add(commit);
    return true;
  });
};

/** Every TestFlight build uploaded in the last 90 days, by platform and build number. */
const installableTestFlight = (cwd: string, now = Date.now()): Baseline[] =>
  tags(cwd, "testflight-").flatMap(([tag, commit]) => {
    const match = TESTFLIGHT.exec(tag);
    if (!match) {
      return [];
    }
    const [, platform, build, year, month, day] = match;
    if (UNSERVED_TESTFLIGHT.has(`${platform} ${build}`)) {
      return [];
    }
    const uploaded = Date.UTC(Number(year), Number(month) - 1, Number(day));
    const train = platform === "mac" ? " --mac" : "";
    return now - uploaded <= (TESTFLIGHT_DAYS + 1) * DAY_MS
      ? [
          {
            label: `TestFlight ${platform} ${build}`,
            commit,
            app: {
              expire: `bash apps/apple/scripts/testflight.sh${train} --expire ${build}`,
            },
          },
        ]
      : [];
  });

/** git in the checkout `cwd` names, whose HEAD is the branch being checked. */
const inCheckout = (cwd: string, args: string[]) =>
  Bun.spawnSync(["git", ...args], { env: process.env, cwd, stderr: "pipe" });

/**
 * Which nightlies this branch does not descend from: each was cut from a main
 * newer than the branch, so its wire holds what the branch has not met yet,
 * and a compare against it reports that as fields "the hub no longer sends".
 * Such a branch is behind, not breaking: it is rebased, then checked.
 * `behind` is the one sentence that refuses such a branch, naming the newest
 * nightly it does not descend from; every check that compares against a
 * nightly fails with it and leaves those nightlies out of its compare.
 * `unknown` says why ancestry could not be read (a shallow clone, a nightly's
 * commit missing here); those nightlies are left out of `ahead` and compared
 * as before.
 */
export const nightliesAhead = (
  cwd: string,
  nightlies: Baseline[]
): { ahead: Baseline[]; behind?: string; unknown?: string } => {
  const shallow = inCheckout(cwd, ["rev-parse", "--is-shallow-repository"]);
  if (shallow.exitCode !== 0 || shallow.stdout.toString().trim() === "true") {
    return {
      ahead: [],
      unknown:
        "This clone is shallow, so whether the branch descends from each nightly is unknown: every nightly is compared as before.",
    };
  }
  const ahead: Baseline[] = [];
  const unread: string[] = [];
  for (const nightly of nightlies) {
    const run = inCheckout(cwd, [
      "merge-base",
      "--is-ancestor",
      nightly.commit,
      "HEAD",
    ]);
    if (run.exitCode === 1) {
      ahead.push(nightly);
    } else if (run.exitCode !== 0) {
      unread.push(`${nightly.label} (${gitShort(cwd, nightly.commit)})`);
    }
  }
  const [newest] = ahead;
  return {
    ahead,
    ...(newest && {
      behind: `This branch is older than ${newest.label} (${gitShort(cwd, newest.commit)}): rebase onto origin/main, then run the check again.`,
    }),
    ...(unread.length > 0 && {
      unknown: `Whether the branch descends from ${unread.join(", ")} could not be read here, so ${unread.length === 1 ? "it is" : "they are"} compared as before.`,
    }),
  };
};

/** Everything a hub built now must still be read by. */
export const shippedBaselines = (cwd: string): Baseline[] => [
  newestNightly(cwd),
  ...installableTestFlight(cwd),
];

// `bun shipped.ts`: the baselines, one `<commit-ish>\t<label>` per line (release.ts reads them).
if (import.meta.main) {
  for (const base of shippedBaselines(process.cwd())) {
    console.log(`${base.commit}\t${base.label}`);
  }
}
