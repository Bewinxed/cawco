/**
 * git on this host, in a folder of the person's or a workspace's copy, as
 * every git call there runs (`safe-git.ts`), and the remote's default branch
 * fetched into a checkout.
 */

import { join } from "node:path";
import { QUIET_MS } from "@cawco/core/bounded";
import { recordedPool } from "@cawco/core/object-pool";
import { runLive } from "@cawco/core/run-captured";
import {
  repositoryConfigProblem,
  SAFE_GIT_ENV,
  SAFE_GIT_FLAGS,
  safeGitArgv,
} from "@cawco/core/safe-git";
import { hostEnvironment } from "@cawco/core/session-env";
import { secondsOf } from "@cawco/core/time";
import { gitWaitWords } from "@cawco/core/words/git-waits";
import { Schema } from "effect";
import { cloneHolding } from "../workspace-records";
import { withoutCredential } from "./hub-credential";

/**
 * git in `dir`, on this host, as every git call there runs (`safe-git.ts`).
 * In a workspace's clone it refuses to run while the clone's own config
 * holds a key past the allowlist, or its alternates file names a store but
 * its recorded object pool: the workspace writes both. A
 * place is a person's own folder, whose config is theirs, and
 * is never refused. `stdin`, text or a file, is fed to git when given. For
 * git's local commands: one that reaches a remote is waited on by
 * {@link gitLive}, which lets a silent one go.
 */
export const hostGit = async (
  dir: string,
  args: readonly string[],
  stdin?: string | Blob
) => {
  const workspace = await cloneHolding(dir);
  const problem = workspace
    ? await repositoryConfigProblem(
        join(workspace.path, ".git"),
        await recordedPool(workspace.id)
      )
    : undefined;
  if (problem) {
    throw new Error(`git did not run in ${dir}: ${problem}`);
  }
  const command = stdin
    ? Bun.$`git ${SAFE_GIT_FLAGS} -C ${dir} ${args} < ${new Response(stdin)}`
    : Bun.$`git ${SAFE_GIT_FLAGS} -C ${dir} ${args}`;
  return await command
    .env({ ...hostEnvironment(), ...SAFE_GIT_ENV })
    .quiet()
    .nothrow();
};

const SYMREF_HEAD = /^ref: refs\/heads\/(\S+)\tHEAD$/mu;

/**
 * The branch `origin` itself names as its HEAD — the repository's default
 * branch as its host has it (`master` for some, `main` for others), asked of
 * the remote rather than read off a local ref that may never have been set or
 * may have gone stale.
 */
const remoteDefault = async (dir: string, run: Git): Promise<string> => {
  const remote = await run(dir, "ls-remote", "--symref", "origin", "HEAD");
  const branch = SYMREF_HEAD.exec(remote)?.[1];
  if (!branch) {
    throw new Error("origin does not name a default branch for its HEAD");
  }
  return branch;
};

/**
 * The remote's default branch, fetched into `dir` as it stands right now, with
 * `origin/HEAD` naming it. Answers the branch's name: what a checkout is cut
 * from and where its work lands. `known`, when given, is that branch already
 * (the hub's remote of a project whose source just pushed it there).
 */
export const fetchDefaultBranch = async (
  dir: string,
  run: Git,
  known?: string
): Promise<string> => {
  const base = known ?? (await remoteDefault(dir, run));
  await run(
    dir,
    "fetch",
    "--quiet",
    "--no-tags",
    "origin",
    `+refs/heads/${base}:refs/remotes/origin/${base}`
  );
  const head = "refs/remotes/origin/HEAD";
  const at = `refs/remotes/origin/${base}`;
  // Written only where it says otherwise: another may be at it in the same repository.
  if ((await run(dir, "symbolic-ref", "-q", head).catch(() => "")) !== at) {
    await run(dir, "symbolic-ref", head, at);
  }
  return base;
};

export type Git = (root: string, ...args: string[]) => Promise<string>;

/** A git run by {@link gitLive} that exited non-zero: its status, which some commands answer by (`ls-remote --exit-code`'s 2 for no matching ref). */
export class GitExited extends Schema.TaggedError<GitExited>()("GitExited", {
  message: Schema.String,
  exitCode: Schema.Number,
}) {}

/** A git run by {@link gitLive} that did not end in its exit: a signal ended it, it did not start, or it went quiet. */
class GitDidNotRun extends Schema.TaggedError<GitDidNotRun>()("GitDidNotRun", {
  message: Schema.String,
}) {}

/** An argv run in a workspace's copy, in a directory there, with the directory its spawn starts in (workspace.ts `CopyAccess`). */
type CopyRun = (
  cwd: string,
  argv: readonly string[]
) => { argv: string[]; cwd: string };

/** How a git call reaches a workspace's copy (workspace.ts `CopyAccess`). */
export interface CopyRunner {
  run: CopyRun;
}

/** The subcommands that reach a remote, each with the flags it is run with so its transfer is heard as it moves (`ls-remote` has none). */
const REACHES_REMOTE: ReadonlyMap<string, readonly string[]> = new Map([
  ["clone", ["--progress"]],
  ["fetch", ["--progress"]],
  ["ls-remote", []],
  ["pull", ["--progress"]],
  ["push", ["--progress"]],
]);

/** What is said of a `git <command>` let go after `after` ms of quiet: that origin does not answer, when it reaches one. */
export const gitQuietWords = (command: string, after: number): string =>
  REACHES_REMOTE.has(command)
    ? gitWaitWords.originSilent(command, secondsOf(after))
    : gitWaitWords.gitQuiet(command, secondsOf(after));

/** How curl says git's own stall rule ended a transfer (safe-git.ts `GIT_STALL_RULE`; curl lib/speedcheck.c). */
const STALLED = /Operation too slow\. Less than/u;

/**
 * git on this host as `safe-git.ts` says, its stdout trimmed, for as long
 * as it writes or works (core run-captured.ts `runLive`: each chunk it
 * writes, and its CPU time, are its signs of life); a transfer with
 * `--progress`, so it is heard as it moves. `env` in place of the host's (the hub's
 * credential, env-only); in a workspace's copy as `access` reaches it
 * (../workspace.ts `accessOf`) when given; `input` its stdin. git's stderr,
 * credential taken out, is the error.
 */
export const gitLive =
  (
    env: Record<string, string> = hostEnvironment(),
    access?: CopyRunner,
    input?: string
  ): Git =>
  async (root, ...args) => {
    const [command = "", ...rest] = args;
    const heard = [command, ...(REACHES_REMOTE.get(command) ?? []), ...rest];
    const run = access
      ? access.run(root, safeGitArgv(heard))
      : { argv: safeGitArgv(heard), cwd: root };
    const ran = await runLive(run.argv, {
      cwd: run.cwd,
      env: { ...env, ...SAFE_GIT_ENV },
      ...(input === undefined ? {} : { input }),
      keep: "whole",
    }).catch((cause: unknown) => {
      throw new GitDidNotRun({
        message: cause instanceof Error ? cause.message : String(cause),
      });
    });
    if (ran.kind === "unanswered") {
      throw new GitDidNotRun({
        message: gitQuietWords(command, ran.after),
      });
    }
    const { code, signalCode, stdout, stderr } = ran.value;
    if (signalCode) {
      throw new GitDidNotRun({
        message: `git ${command} was ended by ${signalCode}`,
      });
    }
    if (code !== 0 && STALLED.test(stderr)) {
      throw new GitDidNotRun({ message: gitQuietWords(command, QUIET_MS) });
    }
    if (code !== 0) {
      throw new GitExited({
        message: `git ${command} failed: ${withoutCredential(lastProgress(stderr).trim())}`,
        exitCode: code,
      });
    }
    return stdout.trim();
  };

/** What git wrote on stderr with its progress lines (each a `\r`-ended rewrite) left out: what it said of its failure. */
const lastProgress = (stderr: string): string =>
  stderr
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .filter((line) => !PROGRESS_LINE.test(line))
    .join("\n");

/** A progress line git writes with `--progress`: `Receiving objects:  45% (450/1000)`, `remote: Counting objects: …`. */
const PROGRESS_LINE =
  /^(remote: )?(Enumerating|Counting|Compressing|Receiving|Resolving|Writing|Updating|Total|Filtering|Unpacking)\b/u;
