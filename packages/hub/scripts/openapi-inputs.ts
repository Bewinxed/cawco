/**
 * What the checks of the hub's wire and its stored data compare the code
 * with: the base this branch left main at, and every build in people's hands
 * (shipped.ts: the tags of every published nightly, whose agents the hub's
 * routes are held to, and of every TestFlight build still installable, so a
 * new tag or an expiry changes what a pass stands for). scripts/check.ts keys
 * a check's pass by these beside the files it reads.
 */
import { resolve } from "node:path";
import {
  publishedNightlies,
  rollbackReaders,
  shippedBaselines,
} from "./shipped";

const HUB = resolve(import.meta.dir, "..");
const REPO = resolve(HUB, "../..");
const git = (...args: string[]): string => {
  const run = Bun.spawnSync(["git", ...args], { env: process.env, cwd: REPO });
  if (run.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")}: ${run.stderr.toString().trim()}`);
  }
  return run.stdout.toString().trim();
};

/** The commit the wire is compared against: `--base <ref>`, or the merge-base with origin/main. */
export const baseRefOf = (argv: string[]): string => {
  const flag = argv.indexOf("--base");
  const ref =
    flag >= 0 ? argv[flag + 1] : git("merge-base", "HEAD", "origin/main");
  if (!ref) {
    throw new Error("--base needs a git ref");
  }
  return ref;
};

/**
 * Every commit the wire and the stored shapes are compared against, one
 * `<label> <commit>` each: the base `argv` names (or the merge-base with
 * origin/main), the shipped builds, every published nightly, and the builds a
 * rollback goes to. A verdict holds only for these, so
 * scripts/check.ts keys the check's pass by them too, beside its files.
 * Throws when origin cannot be reached (shipped.ts).
 */
export const wireBaselines = (argv: string[]): string[] =>
  [
    { label: "base", commit: baseRefOf(argv) },
    ...shippedBaselines(HUB),
    ...publishedNightlies(HUB),
    ...rollbackReaders(HUB),
  ].map(
    ({ label, commit }) => `${label} ${git("rev-parse", `${commit}^{commit}`)}`
  );
