/**
 * THE COMMITS A SESSION MADE, as git itself says them (the owner's brief,
 * cawco#b57134c7, 2026-12-16: reading the shell's text named the call, not
 * the commit, for every quiet `git commit`).
 *
 * Two of git's own records, each read where git keeps it:
 *
 * - **Which git ran, and where.** Every git process a session runs writes
 *   one trace2 file of its own into the session's folder
 *   ({@link sessionTraceDir}, core git-trace.ts `gitTraceEnv`, set in the
 *   environment each harness starts the session's commands with): the
 *   command (`cmd_name`), the worktree, how long it ran and how it exited.
 *   Every git version since 2.22 writes it, a commit in an editor, from a
 *   script, after `cd` or with `-C`, an alias's included; the hub's own git,
 *   and this agent's, run with none of it.
 * - **What moved.** The reflog of the worktree's HEAD (git-log(1) `-g`):
 *   each commit the process made is an entry inside its run, with its full
 *   name and its subject; an amend's (`commit (amend):`) replaces the entry
 *   before it; a rebase's start and finish (`rebase (start)`, `rebase
 *   (finish)`, and `pull --rebase`'s) bracket the commits it replaced. A
 *   push is an `update by push` entry of a remote-tracking ref: what it sent
 *   is what that ref's new commit has that its entry before did not. This is how
 *   Git AI attributes an agent's commits (its daemon reads trace2 events and
 *   then the reflog, git-ai-project/git-ai `daemon.rs`).
 *
 * An entry is the process's when git wrote it while the process ran: the
 * reflog keeps whole seconds, so a commit another hand made in the same
 * worktree in the same second is read as the session's too. A commit is
 * one the process made when its entry says `commit` (any of its forms) or
 * the commit's committer time is inside the run: a checkout, reset or
 * fast-forward moves HEAD to a commit made before. A rebase run with
 * `--committer-date-is-author-date` is read as making nothing.
 *
 * WHICH REPOSITORY COUNTS: a commit is the session's project's when the
 * repository it was made in is the one the session was launched in (the
 * same git directory: that checkout and every worktree of it), or holds one
 * of that repository's root commits (another clone of it, a workspace's
 * clone of it). A repository made with `git init` holds none of them, so a
 * throwaway one is never the session's work. A session launched outside any
 * repository has none of its own, and nothing it commits is recorded.
 *
 * Read after the git process ended, off the commit's path: a commit is
 * never slowed, failed or printed into by any of it. A bounded session's
 * reads run inside its workspace's boundary, as every git call in a
 * workspace's files does (core safe-git.ts). What one read found goes to
 * the hub as one frame (core `COMMITS_READ`), through the outbox, which
 * keeps it while the hub is away; a trace file is let go once its frame is
 * handed over, so what the session ran while this agent was down is read
 * as it comes back.
 */

import { constants, existsSync, type FSWatcher, watch } from "node:fs";
import { type FileHandle, open, readdir, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { errnoCode } from "@cawco/core/absent";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import type {
  CommitsRead,
  MadeCommit,
  PushedBranch,
} from "@cawco/core/session-commits";
import { shellQuote } from "@cawco/core/shell-quote";
import { Effect, Semaphore } from "effect";
import { letGo, runPromise } from "./daemon-runtime";
import { runHubCommand } from "./hub-command";
import { fromPromise } from "./rejected";
import { ownTraceFolder, sessionTraceDir } from "./session-trace";
import { workspacePath } from "./workspace-records";

/** A session whose git is read: where it was launched, its workspace if bounded, and where what is read goes. */
export interface TracedSession {
  readonly cwd: string;
  readonly instanceId: string;
  /** Hands one read to the hub (the session's outbox). */
  readonly say: (read: CommitsRead) => void;
  readonly workspace: string | undefined;
}

/**
 * The commands whose run can move HEAD to a commit they made, or push:
 * `git rebase` before 2.26 ran its interactive half as `rebase--interactive`.
 */
const READ_COMMANDS: ReadonlySet<string> = new Set([
  "am",
  "cherry-pick",
  "commit",
  "merge",
  "pull",
  "push",
  "rebase",
  "rebase--interactive",
  "revert",
]);

/** The file git writes beside its traces when `trace2.maxFiles` says the folder holds too many. */
const DISCARD_SENTINEL = "git-trace2-discard";

/** One git process that ended, as its trace file says it. */
interface Ran {
  readonly command: string;
  /** Its run, in whole seconds since the epoch, as the reflog counts them. */
  readonly from: number;
  readonly to: number;
  readonly worktree: string;
}

/** A path as git's `sq_quote_buf_pretty` writes it: bare, or in single quotes with each `'` and `!` as `'\''` and `'\!'`. */
const unquotePath = (said: string): string => {
  if (!said.startsWith("'")) {
    return said;
  }
  let out = "";
  let at = 1;
  while (at < said.length) {
    const close = said.indexOf("'", at);
    if (close < 0) {
      return out + said.slice(at);
    }
    out += said.slice(at, close);
    // `'\x'` goes on with x; anything else ends the quote.
    if (said[close + 1] === "\\" && said[close + 3] === "'") {
      out += said[close + 2];
      at = close + 4;
    } else {
      return out;
    }
  }
  return out;
};

const ELAPSED = /^(?:exit|atexit|signal) elapsed:([\d.]+)/u;

/**
 * A trace file in git's brief normal format: its process's command, worktree
 * and run, `ended` its last write (its mtime). Undefined while the process
 * runs (no exit line yet); null for one that ended having set up no
 * worktree.
 */
const ranOf = (text: string, ended: number): Ran | null | undefined => {
  let command = "";
  let worktree = "";
  let elapsed: number | undefined;
  for (const line of text.split("\n")) {
    if (!command && line.startsWith("cmd_name ")) {
      command = line.slice("cmd_name ".length).split(" ")[0] ?? "";
    } else if (!worktree && line.startsWith("worktree ")) {
      worktree = unquotePath(line.slice("worktree ".length));
    } else {
      const [, seconds] = ELAPSED.exec(line) ?? [];
      elapsed ??= seconds === undefined ? undefined : Number(seconds);
    }
  }
  if (elapsed === undefined) {
    return;
  }
  if (!(command && worktree)) {
    return null;
  }
  return {
    command,
    worktree,
    from: Math.floor((ended - elapsed * 1000) / 1000),
    to: Math.floor(ended / 1000),
  };
};

/** One entry of a reflog, newest first as git lists it. */
interface Entry {
  /** Its commit's committer time, seconds. */
  readonly committed: number;
  /** The reflog's own words for the move (`%gs`). */
  readonly said: string;
  readonly sha: string;
  /** Its commit's subject. */
  readonly subject: string;
  /** When the ref moved, seconds. */
  readonly when: number;
}

const FIELD = "\u001f";
const WHEN = /@\{(\d+)\}$/u;
const HEX = /^[0-9a-f]{40,64}$/u;

/** A commit's own entry, in each form git writes: `commit:`, `commit (initial):`, `(amend)`, `(merge)`, `(cherry-pick)`. */
const COMMITTED = /^commit(?: \([a-z-]+\))?:/u;
const AMENDED = /^commit \(amend\):/u;
/** A rebase's first and last entry, its own or `pull --rebase`'s; `finished:` before git 2.26. */
const REBASE_START = /^(?:rebase|pull)\b[^:]*\(start\):/u;
const REBASE_FINISH = /^(?:rebase|pull)\b[^:]*(?:\(finish\)|finished):/u;
const BY_PUSH = "update by push";

/** What one read of a worktree says, line by line ({@link readScript}). */
interface Worktree {
  /** Its git common dir, absolute; empty when it is no repository now. */
  dir: string;
  head: Entry[];
  /** Each remote-tracking ref's move, newest first: its full ref and when. */
  pushes: { ref: string; said: string; sha: string; when: number }[];
  remotes: string[];
  /** Which of the session's root commits it holds. */
  roots: string[];
}

/** The lines {@link readScript} prints, read: each starts with its kind and a tab. */
const worktreeOf = (printed: string): Worktree => {
  const read: Worktree = {
    dir: "",
    head: [],
    pushes: [],
    remotes: [],
    roots: [],
  };
  for (const line of printed.split("\n")) {
    const tab = line.indexOf("\t");
    const kind = line.slice(0, tab);
    const rest = line.slice(tab + 1);
    if (kind === "dir") {
      read.dir = rest;
    } else if (kind === "root") {
      read.roots.push(rest);
    } else if (kind === "remote") {
      read.remotes.push(rest);
    } else if (kind === "head") {
      const [sha = "", ref = "", said = "", committed = "", ...subject] =
        rest.split(FIELD);
      const when = Number(WHEN.exec(ref)?.[1]);
      if (HEX.test(sha) && Number.isFinite(when)) {
        read.head.push({
          sha,
          when,
          said,
          committed: Number(committed),
          subject: subject.join(FIELD),
        });
      }
    } else if (kind === "push") {
      const [sha = "", ref = "", said = ""] = rest.split(FIELD);
      const when = Number(WHEN.exec(ref)?.[1]);
      if (HEX.test(sha) && Number.isFinite(when)) {
        read.pushes.push({ sha, ref: ref.replace(WHEN, ""), said, when });
      }
    }
  }
  return read;
};

/**
 * How many reflog entries a read takes, newest first: the runs it reads
 * ended moments ago, so theirs are among the newest; a rebase's start is
 * looked for this far back. Ours.
 */
const HEAD_ENTRIES = 2000;
const PUSH_ENTRIES = 500;

/**
 * The script that reads a worktree ({@link runGit} runs it there) for a
 * session whose launch repository's root commits are `roots`: its git
 * common dir, which of those roots it holds, and its HEAD's reflog; with
 * `pushes`, its remotes and its remote-tracking refs' reflogs too. One
 * line each, kind first.
 */
const readScript = (roots: readonly string[], pushes: boolean): string =>
  [
    `printf 'dir\\t%s\\n' "$(cd "$(git rev-parse --git-common-dir 2>/dev/null)" 2>/dev/null && pwd -P)"`,
    ...roots.map(
      (root) =>
        `git cat-file -e ${shellQuote(`${root}^{commit}`)} 2>/dev/null && printf 'root\\t%s\\n' ${shellQuote(root)}`
    ),
    `git log -g --date=unix ${shellQuote(`--format=head\t%H${FIELD}%gd${FIELD}%gs${FIELD}%ct${FIELD}%s`)} -n ${HEAD_ENTRIES} HEAD -- 2>/dev/null`,
    ...(pushes
      ? [
          `git remote 2>/dev/null | sed 's/^/remote\t/'`,
          `git log -g --date=unix ${shellQuote(`--format=push\t%H${FIELD}%gD${FIELD}%gs`)} -n ${PUSH_ENTRIES} --glob=refs/remotes -- 2>/dev/null`,
        ]
      : []),
    "exit 0",
  ].join("\n");

/** The launch repository of a session, as {@link identityScript} reads it. */
interface Launched {
  readonly dir: string;
  readonly roots: readonly string[];
}

const identityScript = [
  `printf 'dir\\t%s\\n' "$(cd "$(git rev-parse --git-common-dir 2>/dev/null)" 2>/dev/null && pwd -P)"`,
  `git rev-list --max-parents=0 HEAD -- 2>/dev/null | sed 's/^/root\t/'`,
  "exit 0",
].join("\n");

/** A rebase that finished inside a run: where its branch stood before, where it ends, and the commits it went through. */
interface Rewrite {
  readonly final: string;
  readonly orig: string;
  readonly through: readonly string[];
}

const REMOTES = /^refs\/remotes\//u;

/** The branch remote-tracking ref `ref` follows, by its name on the remote: `refs/remotes/origin/main` is `main`. */
const branchOf = (ref: string, remotes: readonly string[]): string => {
  const rest = ref.replace(REMOTES, "");
  const [remote] = remotes
    .filter((name) => rest.startsWith(`${name}/`))
    .sort((a, b) => b.length - a.length);
  return remote ? rest.slice(remote.length + 1) : rest;
};

/** A push of a run: the branch it updated on the remote, its remote-tracking ref, where it sent it, and where that ref stood before (none for a new one). */
interface Push {
  readonly before: string | undefined;
  readonly branch: string;
  readonly ref: string;
  readonly sha: string;
}

/** What run `ran` did in worktree `read`: the commits it made, those an amend of its replaced, the rebases it finished, and its pushes. */
const runOf = (
  ran: Ran,
  read: Worktree
): {
  made: MadeCommit[];
  pushes: Push[];
  replaced: string[];
  rewrites: Rewrite[];
} => {
  const made: MadeCommit[] = [];
  const replaced: string[] = [];
  const rewrites: Rewrite[] = [];
  const inRun = (when: number) => when >= ran.from && when <= ran.to;
  read.head.forEach((entry, at) => {
    if (!inRun(entry.when)) {
      return;
    }
    if (COMMITTED.test(entry.said) || entry.committed >= ran.from) {
      made.push({
        sha: entry.sha,
        subject: entry.subject,
        at: entry.when * 1000,
      });
    }
    const before = read.head[at + 1]?.sha;
    if (AMENDED.test(entry.said) && before && before !== entry.sha) {
      replaced.push(before);
    }
    if (REBASE_FINISH.test(entry.said)) {
      const start = read.head.findIndex(
        (one, index) => index > at && REBASE_START.test(one.said)
      );
      const orig = start < 0 ? undefined : read.head[start + 1]?.sha;
      if (orig) {
        rewrites.push({
          orig,
          final: entry.sha,
          through: read.head.slice(at + 1, start).map((one) => one.sha),
        });
      }
    }
  });
  const pushes =
    ran.command === "push"
      ? read.pushes.flatMap((one, at) =>
          one.said === BY_PUSH && inRun(one.when)
            ? [
                {
                  branch: branchOf(one.ref, read.remotes),
                  ref: one.ref,
                  sha: one.sha,
                  before: read.pushes
                    .slice(at + 1)
                    .find((older) => older.ref === one.ref)?.sha,
                },
              ]
            : []
        )
      : [];
  return { made, replaced, rewrites, pushes };
};

/** One watched session: its trace folder's watch, its reads one at a time, and what it knows of its launch repository. */
interface Watched {
  /** A sweep is asked and has not started yet. */
  due: boolean;
  launched?: Launched;
  readonly lock: Semaphore.Semaphore;
  /** A sweep waits out {@link LOOK_AGAIN_MS} for a git process still running. */
  lookingAgain: boolean;
  /** Every commit a read of its found replaced: never said as made again. */
  readonly replaced: Set<string>;
  readonly session: TracedSession;
  watcher?: FSWatcher;
  /** Watched until its stop: its last sweep makes its folder but watches it no more. */
  watching: boolean;
}

/** Each session whose git is read, by id. */
const watched = new Map<string, Watched>();

/**
 * Runs `script` in folder `dir` as session `one`'s git: inside its
 * workspace's boundary when it has one, on the host with safe git
 * otherwise. Nothing printed when `dir` is gone.
 */
const runGit = (one: Watched, dir: string, script: string) =>
  fromPromise(async () => {
    const { workspace } = one.session;
    const path = workspace ? await workspacePath(workspace) : undefined;
    if (workspace && !path) {
      throw new Error(`workspace ${workspace} has no record of its folder`);
    }
    const ran = await runHubCommand(
      path ?? homedir(),
      `${SAFE_GIT_SHELL}cd ${shellQuote(dir)} 2>/dev/null || exit 0\n${script}`,
      undefined,
      workspace && path ? { id: workspace, path } : null
    );
    if (ran.exitCode !== 0) {
      throw new Error(
        `git's read exited ${ran.exitCode}: ${ran.stderr.trim().slice(-400)}`
      );
    }
    return ran.stdout;
  });

/** Session `one`'s launch repository: read once it has a root commit; none while it is no repository or has none yet. */
const launchedOf = (one: Watched) =>
  Effect.gen(function* () {
    if (one.launched && one.launched.roots.length > 0) {
      return one.launched;
    }
    const read = worktreeOf(
      yield* runGit(one, one.session.cwd, identityScript)
    );
    one.launched = { dir: read.dir, roots: read.roots };
    return one.launched;
  });

/** Whether worktree `read` is of session's launch repository ({@link launched}): the same git directory, or one holding a root commit of it. */
const isLaunchRepository = (read: Worktree, launched: Launched): boolean =>
  (read.dir !== "" && read.dir === launched.dir) || read.roots.length > 0;

/**
 * The commits each of `pushes` sent: those its new tip has that its ref
 * did not before; for a new one, those no other remote-tracking ref holds.
 * The newest {@link HEAD_ENTRIES} of each, for a push that sent a whole
 * history.
 */
const sentBy = (one: Watched, worktree: string, pushes: Push[]) =>
  Effect.forEach(pushes, (push) =>
    runGit(
      one,
      worktree,
      `git rev-list -n ${HEAD_ENTRIES} ${shellQuote(push.sha)} --not ${
        push.before
          ? shellQuote(push.before)
          : `${shellQuote(`--exclude=${push.ref.replace(REMOTES, "")}`)} --remotes`
      } -- 2>/dev/null\nexit 0`
    ).pipe(
      Effect.map((printed): PushedBranch => ({
        branch: push.branch,
        commits: printed.split("\n").filter((sha) => HEX.test(sha)),
      }))
    )
  );

/** The commits that no longer stand after `rewrites`: the old branch's, and those a rebase went through and dropped. */
const rewrittenAway = (one: Watched, worktree: string, rewrites: Rewrite[]) =>
  Effect.forEach(rewrites, (rewrite) =>
    runGit(
      one,
      worktree,
      `git rev-list ${[rewrite.orig, ...rewrite.through].map(shellQuote).join(" ")} --not ${shellQuote(rewrite.final)} -- 2>/dev/null\nexit 0`
    ).pipe(
      Effect.map((printed) =>
        printed.split("\n").filter((sha) => HEX.test(sha))
      )
    )
  ).pipe(Effect.map((each) => each.flat()));

/**
 * The most of a trace file that is read. Ours, from git 2.56's own: a
 * commit's file is 300 bytes, one with a child per alias or hook a few
 * hundred more; anything past this is no trace of git's.
 */
const TRACE_BYTES = 1024 * 1024;

/**
 * Trace file `file` and its last write, opened without following a link and
 * without waiting on a pipe: undefined when it is gone, null when it is no
 * file of git's (a link, a pipe, a folder, past {@link TRACE_BYTES}),
 * which is let go unread.
 */
const traceFile = async (
  file: string
): Promise<{ ended: number; text: string } | null | undefined> => {
  let handle: FileHandle;
  try {
    handle = await open(
      file,
      constants.O_RDONLY + constants.O_NOFOLLOW + constants.O_NONBLOCK
    );
  } catch (error) {
    return errnoCode(error) === "ENOENT" ? undefined : null;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size > TRACE_BYTES) {
      return null;
    }
    return { ended: info.mtimeMs, text: await handle.readFile("utf8") };
  } catch {
    return undefined;
  } finally {
    await handle.close();
  }
};

/** The trace files in session `one`'s folder that ended: each run worth a read, and every file to let go once read. */
const endedRuns = (one: Watched) =>
  fromPromise(async () => {
    const dir = ownTraceFolder(one.session.instanceId, one.session.workspace);
    const names = await readdir(dir).catch(() => [] as string[]);
    const runs: Ran[] = [];
    const done: string[] = [];
    let running = 0;
    for (const name of names) {
      const file = join(dir, name);
      const read = name === DISCARD_SENTINEL ? null : await traceFile(file);
      const ran = read ? ranOf(read.text, read.ended) : read;
      if (ran === undefined) {
        running += read ? 1 : 0;
        continue;
      }
      done.push(file);
      if (ran && READ_COMMANDS.has(ran.command)) {
        runs.push(ran);
      }
    }
    return { runs: runs.sort((a, b) => a.to - b.to), done, running };
  });

/** Every run's worktree read once, and what they did there said to the hub as one read. */
const readRuns = (one: Watched, runs: readonly Ran[]) =>
  Effect.gen(function* () {
    const launched = yield* launchedOf(one);
    const found: CommitsRead = { made: [], replaced: [], pushed: [] };
    for (const [worktree, theirs] of Map.groupBy(runs, (ran) => ran.worktree)) {
      const read = worktreeOf(
        yield* runGit(
          one,
          worktree,
          readScript(
            launched.roots,
            theirs.some((ran) => ran.command === "push")
          )
        )
      );
      if (!isLaunchRepository(read, launched)) {
        continue;
      }
      for (const ran of theirs) {
        const did = runOf(ran, read);
        found.made.push(...did.made);
        found.replaced.push(
          ...did.replaced,
          ...(yield* rewrittenAway(one, worktree, did.rewrites))
        );
        found.pushed.push(...(yield* sentBy(one, worktree, did.pushes)));
      }
    }
    return found;
  });

/** `read` as it is said: each commit and push once, none made that a read replaced, and every replaced one kept so it is never said as made again. */
const toSay = (one: Watched, read: CommitsRead): CommitsRead => {
  for (const sha of read.replaced) {
    one.replaced.add(sha);
  }
  const made = new Map<string, MadeCommit>();
  for (const commit of read.made) {
    if (!(one.replaced.has(commit.sha) || made.has(commit.sha))) {
      made.set(commit.sha, commit);
    }
  }
  const pushed = new Map<string, PushedBranch>();
  for (const push of read.pushed) {
    pushed.set(`${push.branch}\t${push.commits[0] ?? ""}`, push);
  }
  return {
    made: [...made.values()],
    replaced: [...new Set(read.replaced)],
    pushed: [...pushed.values()],
  };
};

/**
 * One sweep of session `one`'s trace folder: the folder made again first
 * when it was gone (and watched again), each ended run read, what it did
 * said, then its files let go. A read that fails keeps them for the next.
 */
const sweep = (one: Watched) =>
  Effect.gen(function* () {
    one.due = false;
    ensureFolder(one);
    const { runs, done, running } = yield* endedRuns(one);
    if (running > 0) {
      lookAgain(one);
    }
    if (runs.length > 0) {
      const read = toSay(one, yield* readRuns(one, runs));
      if (
        read.made.length > 0 ||
        read.replaced.length > 0 ||
        read.pushed.length > 0
      ) {
        console.info(
          `[commits] ${one.session.instanceId}: ${read.made.length} commit(s) made, ${read.replaced.length} replaced, ${read.pushed.map((push) => `${push.commits.length} pushed to ${push.branch}`).join(", ") || "no push"}, read from ${runs.length} git run(s)`
        );
        one.session.say(read);
      }
    }
    yield* fromPromise(() =>
      Promise.all(done.map((file) => unlink(file).catch(() => undefined)))
    );
  }).pipe(
    Effect.catchTag("Rejected", (error) =>
      Effect.sync(() =>
        console.warn(
          `[commits] ${one.session.instanceId}: its git was not read, and is read again at the next sweep: ${error.message}`
        )
      )
    ),
    Semaphore.withPermit(one.lock)
  );

/**
 * How long a sweep that found a git process still running waits to look
 * again. Ours: the folder's watch says a file was written, not that its
 * process ended, and its last write's event can come before the sweep that
 * reads it, or be folded into an earlier one (a push's ended unread on
 * the scratch stack, 2026-12-16).
 */
const LOOK_AGAIN_MS = 1000;

/** One more sweep of session `one`'s folder in {@link LOOK_AGAIN_MS}, unless one is coming already. */
const lookAgain = (one: Watched): void => {
  if (one.lookingAgain || !one.watching) {
    return;
  }
  one.lookingAgain = true;
  letGo(
    `commits of ${one.session.instanceId}, looked at again`,
    Effect.sleep(LOOK_AGAIN_MS).pipe(
      Effect.andThen(
        Effect.sync(() => {
          one.lookingAgain = false;
          sweepSoon(one);
        })
      )
    )
  );
};

/** A sweep of session `one`'s folder, after the one running now; none more while one already waits. */
const sweepSoon = (one: Watched): void => {
  if (one.due) {
    return;
  }
  one.due = true;
  letGo(`commits of ${one.session.instanceId}`, sweep(one));
};

/** Session `one`'s trace folder there and watched: made when it is not (its session's command removed it), and watched again then. */
const ensureFolder = (one: Watched): void => {
  const dir = sessionTraceDir(one.session.instanceId, one.session.workspace);
  if (one.watcher && existsSync(dir)) {
    return;
  }
  one.watcher?.close();
  one.watcher = undefined;
  try {
    ownTraceFolder(one.session.instanceId, one.session.workspace);
    if (!one.watching) {
      return;
    }
    const watcher = watch(dir, () => sweepSoon(one));
    watcher.unref();
    watcher.on("error", () => {
      watcher.close();
      if (one.watcher === watcher) {
        one.watcher = undefined;
      }
    });
    one.watcher = watcher;
  } catch (error) {
    console.warn(
      `[commits] ${one.session.instanceId}: its git's trace folder ${dir} could not be made or watched, so its commits are read at its stop: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * Session `session`'s git read from now on: its folder made and watched,
 * and what it holds already read (what ran while this agent was down). A
 * session watched already is watched as it is now asked, its launch
 * repository read again.
 */
export const watchSessionGit = (session: TracedSession): void => {
  const before = watched.get(session.instanceId);
  before?.watcher?.close();
  const one: Watched = {
    due: false,
    lock: before?.lock ?? Semaphore.makeUnsafe(1),
    lookingAgain: false,
    replaced: before?.replaced ?? new Set(),
    session,
    watching: true,
  };
  watched.set(session.instanceId, one);
  ensureFolder(one);
  sweepSoon(one);
};

/**
 * Session `instanceId`'s git read one last time, as its process stopped,
 * and watched no more: what its last commands did is said before its stop
 * is.
 */
export const endSessionGit = async (instanceId: string): Promise<void> => {
  const one = watched.get(instanceId);
  if (!one) {
    return;
  }
  watched.delete(instanceId);
  one.watching = false;
  one.watcher?.close();
  one.watcher = undefined;
  // The promise edge of the stop's last sweep.
  await runPromise(sweep(one));
};
