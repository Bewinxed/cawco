/**
 * What an object pool's origin is trusted by, in a record beside its objects:
 * the last commit of its default branch that this host trusted, and what its
 * forge knows the repository by. A pool's refs say what the URL held as last
 * fetched, by whoever's fetch; this says what of it is trusted, which
 * default-branch.ts alone moves on.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { ChangedOrigin } from "@cawco/core/origin-trust";
import { objectPoolsDir } from "@cawco/core/paths/workspace";
import { readRecord, writeStateFile } from "@cawco/core/state-file";
import { z } from "zod";
import type { Git } from "./git/run";

/** origin's default branch, as a pool names what it fetched last. */
export const DEFAULT_BRANCH = "refs/remotes/origin/HEAD";

/** The default branch of a repository: its name, the commit it is at, and what the forge knows the repository by, where that is known. */
const BranchShape = z.object({
  branch: z.string(),
  head: z.string(),
  id: z.string().optional(),
});
export type OriginBranch = z.output<typeof BranchShape>;

/**
 * What is trusted. With no `id`, on the word of its history alone: safe to go
 * on from, and asked of the forge again at every look, moved or not.
 */
const TrustShape = BranchShape.extend({
  /** What stands at `origin` now, where that may be another repository: not trusted. */
  changed: BranchShape.extend({ origin: z.string() }).optional(),
  /** The last that was trusted with its id read, while what is trusted since has none: gone back to where the id turns out to be another. */
  known: BranchShape.required().optional(),
});
export type PoolTrust = z.output<typeof TrustShape>;

const trustFile = (pool: string): string => join(pool, "cawco-trust.json");

/** What `pool` is trusted by; undefined for one that has no record of it. */
export const trustOf = (pool: string): Promise<PoolTrust | undefined> =>
  readRecord(trustFile(pool), TrustShape);

/** Each pool whose origin may be another repository; read off the disk once, and kept as records are written. */
let changed: Promise<Map<string, ChangedOrigin>> | undefined;

const changeOf = (
  pool: string,
  trust: PoolTrust | undefined
): ChangedOrigin | undefined =>
  trust?.changed && {
    head: trust.changed.head,
    id: trust.changed.id ?? null,
    origin: trust.changed.origin,
    pool,
  };

const readChanged = async (): Promise<Map<string, ChangedOrigin>> => {
  const found = new Map<string, ChangedOrigin>();
  const names = await readdir(objectPoolsDir()).catch(() => []);
  for (const name of names.filter((one) => one.endsWith(".git"))) {
    const pool = join(objectPoolsDir(), name);
    const change = changeOf(pool, await trustOf(pool).catch(() => undefined));
    if (change) {
      found.set(pool, change);
    }
  }
  return found;
};

const changes = (): Promise<Map<string, ChangedOrigin>> => {
  changed ??= readChanged();
  return changed;
};

/** Every origin here that may be another repository than the one it was, for the beat. */
export const changedOrigins = async (): Promise<ChangedOrigin[]> => [
  ...(await changes()).values(),
];

export const writeTrust = async (
  pool: string,
  trust: PoolTrust
): Promise<void> => {
  await writeStateFile(trustFile(pool), JSON.stringify(trust));
  const change = changeOf(pool, trust);
  const known = await changes();
  if (change) {
    known.set(pool, change);
  } else {
    known.delete(pool);
  }
};

/** What `pool`, one from before it had a record, last fetched of its origin's default branch is what it trusts: written down with `run`, git in the pool, before a fetch moves it. */
export const holdTrusted = async (pool: string, run: Git): Promise<void> => {
  if (await trustOf(pool)) {
    return;
  }
  const at = await run(pool, "symbolic-ref", "--quiet", DEFAULT_BRANCH).catch(
    () => ""
  );
  const head = await run(
    pool,
    "rev-parse",
    "--verify",
    "--quiet",
    `${DEFAULT_BRANCH}^{commit}`
  ).catch(() => "");
  if (at && head) {
    await writeTrust(pool, {
      branch: at.slice("refs/remotes/origin/".length),
      head,
    });
  }
};
