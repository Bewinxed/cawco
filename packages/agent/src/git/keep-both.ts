/**
 * Both copies kept (core kept-both.ts) set up in a repository on this
 * machine: the binary formats handed to the driver in its `info/attributes`
 * (the common git directory's, read by every worktree of it), and, in a
 * person's own checkout, the driver defined in its config, so their own
 * `git pull` and a session's merge there keep both too.
 *
 * A workspace's clone gets the attributes alone: its config is held to the
 * keys a checkout needs (core safe-git.ts `repositoryConfigProblem`), and a
 * driver there would stop CawCo's own git in it. Its commands get the
 * driver from their environment instead (hub-git.ts `gitDoorEnv`), and a
 * landing names it on its rebase (hub landing.ts).
 *
 * Each write happens only when the file or key does not hold it already: a
 * workspace's cut reaches its source repository every time, and a rewrite
 * each time meets the person's own git at the config's lock.
 */

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { COMMON_ASKED, gitPathOf } from "@cawco/core/git-paths";
import { keepBothConfig, withKeepBothAttributes } from "@cawco/core/kept-both";
import { SAFE_GIT_ENV, safeGitArgv } from "@cawco/core/safe-git";
import { writeStateFile } from "@cawco/core/state-file";
import { Effect, Schema } from "effect";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";

/** git turned a step of the setup down, in its words. */
class KeepBothRefused extends Schema.TaggedError<KeepBothRefused>()(
  "KeepBothRefused",
  { detail: Schema.String }
) {
  override get message(): string {
    return this.detail;
  }
}

/** An `info/attributes` file is a repository's own, read by the person's tools too. */
const ATTRIBUTES_MODE = 0o644;

/** git in `repo`, as CawCo runs it on the host: its exit status and its stdout. */
const gitIn = (repo: string, args: readonly string[]) =>
  fromPromise(async () => {
    const run = Bun.spawn(safeGitArgv(["-C", repo, ...args]), {
      env: { ...process.env, ...SAFE_GIT_ENV },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
      run.exited,
    ]);
    return { code, out, err };
  });

/** `repo`'s `info/attributes` holding the driver's block, written when it does not. */
const attributesIn = Effect.fnUntraced(function* (repo: string) {
  const common = yield* gitIn(repo, COMMON_ASKED);
  if (common.code !== 0) {
    return yield* new KeepBothRefused({
      detail: `git could not find ${repo}'s git directory: ${common.err.trim()}`,
    });
  }
  const file = join(gitPathOf(common.out), "info", "attributes");
  const text = yield* fromPromise(() => readFile(file, "utf8")).pipe(
    Effect.catchIf(
      (error) => (error.cause as NodeJS.ErrnoException).code === "ENOENT",
      () => Effect.succeed("")
    )
  );
  const next = withKeepBothAttributes(text);
  if (next !== undefined) {
    yield* fromPromise(() =>
      writeStateFile(file, next, { mode: ATTRIBUTES_MODE })
    );
  }
});

/** `repo`'s own config defining the driver, each key written when it says otherwise. */
const configIn = Effect.fnUntraced(function* (repo: string) {
  for (const [key, value] of keepBothConfig()) {
    const now = yield* gitIn(repo, ["config", "--local", "--get", key]);
    if (now.code === 0 && now.out === `${value}\n`) {
      continue;
    }
    const set = yield* gitIn(repo, ["config", "--local", key, value]);
    if (set.code !== 0) {
      return yield* new KeepBothRefused({
        detail: `git config in ${repo} failed: ${set.err.trim()}`,
      });
    }
  }
});

/**
 * Both copies kept set up in `repo` ({@link attributesIn}; with `config`,
 * a person's own checkout, {@link configIn} too). What fails is logged and
 * let go: a merge there then conflicts as git's own would, and nothing
 * that asked for the repository waits on it.
 */
export const keepBothIn = (
  repo: string,
  { config }: { config: boolean }
): Promise<void> =>
  runPromise(
    Effect.gen(function* () {
      yield* attributesIn(repo);
      if (config) {
        yield* configIn(repo);
      }
    }).pipe(
      Effect.catch((error) =>
        Effect.sync(() => {
          console.warn(
            `[keep-both] ${repo}: both copies are not kept on a clash there: ${error.message}`
          );
        })
      )
    )
  );
