/**
 * A project file's older copies and who made each (core file-history.ts),
 * read where the project is checked out, and one brought back as a new
 * commit (tsk-587 D4, D7; stories 42 to 47, 59).
 *
 * Every copy is a commit on the file's path on the project's landed branch,
 * the one its origin names as HEAD, fetched from origin first, so what any
 * machine landed is read alike whichever machine reads it; with origin out
 * of reach, the checkout's last fetch is read and said to be (`fresh`).
 * The read runs on an online machine holding a checkout of the project, its
 * primary first (`runOnMachine`, a shell command in the checkout, git run
 * as CawCo runs it, core safe-git.ts `SAFE_GIT_SHELL`).
 *
 * Who made a copy: the session its `Agent-Logs-Url` trailer links to, which
 * every landing stamps (landing.ts); else the person, when the commit's
 * author is the checkout's own git identity; else the author's name.
 *
 * Bringing one back (`git restore --source=<sha>`, committed) is built off
 * the checkout's working tree and index, which stay the person's: the
 * branch's tree read into an index of its own, the path set to the copy's
 * blob, written and committed on the branch's tip by the checkout's own
 * identity, with a `CawCo-Restored-From` trailer, then pushed to the
 * branch. The copy it replaces stays in history. A push behind a branch
 * that moved meanwhile is tried again from a fresh fetch ({@link RACE_WAIT}).
 */

import type {
  FileCopy,
  FileHistory,
  FileRestored,
  FileToucher,
} from "@cawco/core/file-history";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortSha } from "@cawco/core/short-id";
import { fileHistoryWords } from "@cawco/core/words/file-history";
import { Effect, Schedule, Schema } from "effect";
import type { DbShape } from "./db";
import type { PlaceRow } from "./db/projects";
import type { HubLifetimeShape } from "./lifetime";

/** The trailer a landed commit links its session by (landing.ts `LOGS_TRAILER`). */
const LOGS_TRAILER = "Agent-Logs-Url";
/** The trailer a restore's commit names the copy it brought back by. */
const RESTORED_TRAILER = "CawCo-Restored-From";
/** The session a logs link names: `/session/<id>`. */
const SESSION_IN_URL = /\/session\/([^/?#]+)/u;
/** A full commit name, SHA-1's or SHA-256's, or a short one. */
const COMMIT = /^[0-9a-f]{4,64}$/u;
/** How long one read or restore may run on its machine. */
const RUN_MS = 60_000;
/** How many copies a read answers when it is not told. */
const DEFAULT_LIMIT = 50;
/** The most a read answers. */
const MOST = 500;
/** A restore that lost its push to a newer branch is tried again a second later, up to {@link RACE_TRIES} times, then said to be raced. */
const RACE_WAIT = Schedule.spaced("1 second");
const RACE_TRIES = 3;

/** Between a read's records, a record's fields, and one field's several trailer values. */
const RECORD = "\x1e";
const FIELD = "\x1f";
const VALUES = "\x1d";

/** Why a read or a restore did not answer: the HTTP status and code it goes to its caller as. */
export class FileHistoryRefused extends Schema.TaggedError<FileHistoryRefused>()(
  "FileHistoryRefused",
  {
    status: Schema.Literals([400, 404, 409, 502, 503]),
    code: Schema.String,
    detail: Schema.String,
  }
) {}

/** A restore's push lost to a newer commit on the branch: tried again from a fresh fetch. */
class PushRaced extends Schema.TaggedError<PushRaced>()("PushRaced", {}) {}

export interface FileHistoryDeps {
  readonly db: Pick<DbShape, "getInstancesByIds" | "project">;
  readonly lifetime: HubLifetimeShape;
  readonly machineName: (machineId: string) => string;
  readonly online: (machineId: string) => boolean;
  readonly runOnMachine: (
    machineId: string,
    cwd: string,
    cmd: string,
    timeoutMs?: number
  ) => Promise<{ exitCode: number; stderr: string; stdout: string }>;
}

/** `path` as a path inside a checkout, or undefined for one that is not. */
const insidePath = (path: string): string | undefined => {
  const parts = path.split("/").filter((part) => part !== "" && part !== ".");
  return parts.length === 0 ||
    path.startsWith("/") ||
    parts.some((part) => part === ".." || part === ".git")
    ? undefined
    : parts.join("/");
};

/**
 * The shell that finds the landed branch (origin's HEAD as the checkout
 * last fetched it, else as origin names it) into `$b`. Exit 3 with git's
 * words when there is no branch to read.
 */
const LANDED_NAME = [
  "r=$(git symbolic-ref --quiet refs/remotes/origin/HEAD) || r=",
  // biome-ignore lint/suspicious/noTemplateCurlyInString: shell parameter expansion, for sh to expand, not this string.
  "b=${r#refs/remotes/origin/}",
  `[ -n "$b" ] || b=$(git ls-remote --symref origin HEAD 2>/dev/null | awk '$1 == "ref:" { sub("refs/heads/", "", $2); print $2; exit }')`,
  `[ -n "$b" ] || { echo "origin names no default branch" >&2; exit 3; }`,
].join("\n");

/**
 * {@link LANDED_NAME}, then the branch fetched into
 * `refs/remotes/origin/$b`, `$f` 1 when the fetch went and 0 when not.
 */
export const LANDED_BRANCH = [
  LANDED_NAME,
  `if e=$(git fetch --quiet origin "+refs/heads/$b:refs/remotes/origin/$b" 2>&1); then f=1; else f=0; fi`,
].join("\n");

/**
 * `renamed_to_it`: the name the file `$p` on commit `$t` had before it took
 * this one, into `$o`, and the commit that renamed it into `$a`; `$o` empty
 * where it never had another. A commit that added the path is asked whether
 * it renamed another to it: `git log --follow` would go on to a file that is
 * only alike, still there under its own name (as project-folder.ts `namesOf`).
 */
const RENAMED_TO_IT = [
  "renamed_to_it() {",
  "o=",
  `for a in $(git log --diff-filter=A --format=%H "$t" -- "$p"); do`,
  `o=$(git -c core.quotePath=false diff-tree -r -M --no-commit-id --diff-filter=R --name-status "$a" | P=$p awk -F '\t' '$3 == ENVIRON["P"] { print $2; exit }')`,
  `[ -z "$o" ] || break`,
  "done",
  "}",
].join("\n");

/** Each copy of the file `$p` on commit `$t`, newest first, across its renames ({@link RENAMED_TO_IT}). */
const copiesAcrossRenames = (log: string): string =>
  [
    RENAMED_TO_IT,
    "while :; do",
    "renamed_to_it",
    `if [ -z "$o" ]; then ${log} "$t" -- "$p"; break; fi`,
    `${log} "$t" "^$a^" -- "$p"`,
    "p=$o; t=$a^",
    "done",
  ].join("\n");

/**
 * `name_then <commit>`: the name the file `$p` on the landed branch had in
 * that commit, back through the renames {@link copiesAcrossRenames} lists
 * its copies across. Today's name is no answer by being there: another file
 * may have had it before this one took it.
 */
const NAME_THEN = [
  RENAMED_TO_IT,
  "name_then() (",
  "t=refs/remotes/origin/$b",
  "while renamed_to_it",
  `[ -n "$o" ] && git merge-base --is-ancestor "$1" "$a^"`,
  "do p=$o; t=$a^; done",
  `printf '%s' "$p"`,
  ")",
].join("\n");

/** The read: the branch, whether it was fetched, the checkout's own email, then each copy, one record each. */
const historyCommand = (path: string, count: number): string =>
  [
    `${SAFE_GIT_SHELL}set -u`,
    LANDED_BRANCH,
    `git rev-parse --verify --quiet "refs/remotes/origin/$b" >/dev/null || { echo "refs/remotes/origin/$b is not there: $e" >&2; exit 3; }`,
    `printf '%s\\n%s\\n%s\\n' "$b" "$f" "$(git config user.email)"`,
    `p=${shellQuote(path)}; t=refs/remotes/origin/$b`,
    copiesAcrossRenames(
      `git log --max-count=${count} ${shellQuote(`--format=%H%x1f%aI%x1f%an%x1f%ae%x1f%(trailers:key=${LOGS_TRAILER},valueonly,separator=%x1d)%x1f%s%x1e`)}`
    ),
  ].join("\n");

/**
 * The restore: the copy `sha` left of the file at `path`, under the name it
 * had then ({@link NAME_THEN}), or the file at `from` as it landed, another
 * path whose copy takes this one's place. Its blob is committed at `path` on
 * the fetched branch's tip off the working tree, then pushed. Its first line
 * `restored` or `unchanged`, its second the branch, its third the commit.
 * Exit 3: no branch; 4: the fetch failed; 5: no such copy; 7: the push was
 * refused (`rejected` in its words when the branch moved on).
 */
const restoreCommand = (
  path: string,
  copy: { from: string } | { sha: string },
  subject: string
): string =>
  [
    `${SAFE_GIT_SHELL}set -u`,
    LANDED_BRANCH,
    `[ "$f" = 1 ] || { echo "$e" >&2; exit 4; }`,
    `p=${shellQuote(path)}`,
    `tip=$(git rev-parse --verify "refs/remotes/origin/$b^{commit}") || exit 3`,
    ...("sha" in copy
      ? [
          `src=$(git rev-parse --verify --quiet ${shellQuote(`${copy.sha}^{commit}`)}) || exit 5`,
          NAME_THEN,
          `q=$(name_then "$src")`,
        ]
      : ["src=$tip", `q=${shellQuote(copy.from)}`]),
    `[ "$(git cat-file -t "$src:$q" 2>/dev/null)" = blob ] || exit 5`,
    `mode=$(git ls-tree "$src" -- "$q" | awk '{ print $1; exit }')`,
    `d=$(mktemp -d "\${TMPDIR:-/tmp}/cawco-restore.XXXXXX") || exit 1`,
    `trap 'rm -rf "$d"' EXIT`,
    `GIT_INDEX_FILE=$d/index git read-tree "$tip" && GIT_INDEX_FILE=$d/index git update-index --add --cacheinfo "$mode,$(git rev-parse "$src:$q"),$p" && tree=$(GIT_INDEX_FILE=$d/index git write-tree) || exit 1`,
    `if [ "$tree" = "$(git rev-parse "$tip^{tree}")" ]; then printf 'unchanged\\n%s\\n%s\\n' "$b" "$tip"; exit 0; fi`,
    `c=$(git commit-tree "$tree" -p "$tip" -m ${shellQuote(subject)} -m "${RESTORED_TRAILER}: $src") || exit 1`,
    `git push --quiet origin "$c:refs/heads/$b" 2>&1 || exit 7`,
    `printf 'restored\\n%s\\n%s\\n' "$b" "$c"`,
  ].join("\n");

// @limit external: a machine ends a command that writes past 8 MiB (agent hub-command.ts `OUTPUT_LIMIT`), and base64 is over a third longer than the bytes
const READ_MOST = 5 * 1024 * 1024;

/**
 * The read of one copy's bytes: at `sha`, under the name the file had then
 * ({@link NAME_THEN}), else on the fetched branch's tip.
 * Exit 3: no branch; 5: no such copy; 6: past {@link READ_MOST}.
 */
const bytesCommand = (path: string, sha: string | undefined): string =>
  [
    `${SAFE_GIT_SHELL}set -u`,
    `p=${shellQuote(path)}`,
    ...(sha
      ? [LANDED_NAME, `r=${shellQuote(sha)}`]
      : [LANDED_BRANCH, `r="refs/remotes/origin/$b"`]),
    `src=$(git rev-parse --verify --quiet "$r^{commit}") || exit 5`,
    ...(sha ? [NAME_THEN, `q=$(name_then "$src")`] : ["q=$p"]),
    `[ "$(git cat-file -t "$src:$q" 2>/dev/null)" = blob ] || exit 5`,
    `[ "$(git cat-file -s "$src:$q")" -le ${READ_MOST} ] || exit 6`,
    `git cat-file blob "$src:$q" | base64`,
  ].join("\n");

/** One read record as its copy, before who made it is looked up. */
interface ReadCopy {
  at: string;
  email: string;
  links: string[];
  name: string;
  sha: string;
  subject: string;
}

/** {@link historyCommand}'s copies. */
const readCopies = (records: string): ReadCopy[] =>
  records.split(RECORD).flatMap((record): ReadCopy[] => {
    const [sha = "", at = "", name = "", email = "", links = "", subject = ""] =
      record.trim().split(FIELD);
    return sha
      ? [
          {
            sha,
            at,
            name,
            email,
            links: links.split(VALUES).filter(Boolean),
            subject,
          },
        ]
      : [];
  });

export const createFileHistory = (deps: FileHistoryDeps) => {
  const refused = (
    status: FileHistoryRefused["status"],
    code: string,
    detail: string
  ) => new FileHistoryRefused({ status, code, detail });

  /** The project's checkouts on online machines, its primary first; refused when none is. */
  const checkoutsOf = (projectId: string) =>
    Effect.suspend(() => {
      const project = deps.db.project(projectId);
      if (!project) {
        return Effect.fail(
          refused(404, "no-such-project", `no project ${projectId}`)
        );
      }
      const online = project.places
        .filter(
          (place) => place.kind === "checkout" && deps.online(place.machineId)
        )
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
      const [first] = online;
      return first
        ? Effect.succeed(first)
        : Effect.fail(
            refused(409, "no-checkout-online", fileHistoryWords.noCheckout)
          );
    });

  /** `cmd` run in `place`'s checkout; a machine that does not answer is refused. */
  const runIn = (place: PlaceRow, cmd: string) =>
    Effect.tryPromise({
      try: () => deps.runOnMachine(place.machineId, place.path, cmd, RUN_MS),
      catch: (error) =>
        refused(
          503,
          "machine-unreachable",
          fileHistoryWords.unread(
            deps.machineName(place.machineId),
            error instanceof Error ? error.message : String(error)
          )
        ),
    });

  /** Who made `copy`, `own` the checkout's own email. */
  const touchersOf = (copies: ReadCopy[], own: string): FileCopy[] => {
    const sessionOf = (links: string[]) =>
      links
        .map((url) => ({ url, id: SESSION_IN_URL.exec(url)?.[1] }))
        .findLast((link) => link.id !== undefined);
    const linked = copies.map((copy) => sessionOf(copy.links));
    const ids = [
      ...new Set(linked.flatMap((link) => (link?.id ? [link.id] : []))),
    ];
    const titles = new Map(
      deps.db
        .getInstancesByIds(ids)
        .map((row) => [row.id, row.title ?? null] as const)
    );
    return copies.map((copy, index): FileCopy => {
      const link = linked[index];
      const mine = own !== "" && copy.email.toLowerCase() === own.toLowerCase();
      let by: FileToucher = mine
        ? { kind: "person" }
        : { kind: "other", name: copy.name };
      if (link?.id) {
        by = {
          kind: "session",
          instanceId: link.id,
          url: link.url,
          title: titles.get(link.id) ?? null,
        };
      }
      return { sha: copy.sha, at: copy.at, subject: copy.subject, by };
    });
  };

  /** `rawPath`'s older copies in `projectId`, newest first, at most `limit`. */
  const history = Effect.fn("fileHistory.history")(function* (
    projectId: string,
    rawPath: string,
    limit = DEFAULT_LIMIT
  ) {
    const path = insidePath(rawPath);
    if (!path) {
      return yield* refused(400, "bad-path", fileHistoryWords.badPath(rawPath));
    }
    const count = Math.min(Math.max(1, Math.floor(limit)), MOST);
    const place = yield* checkoutsOf(projectId);
    const machine = deps.machineName(place.machineId);
    const ran = yield* runIn(place, historyCommand(path, count + 1));
    if (ran.exitCode === 3) {
      return yield* refused(
        409,
        "no-branch",
        fileHistoryWords.noBranch(machine, ran.stderr.trim())
      );
    }
    if (ran.exitCode !== 0) {
      return yield* refused(
        502,
        "history-unread",
        fileHistoryWords.unread(machine, ran.stderr.trim())
      );
    }
    const [branch = "", fetched = "", own = "", ...rest] =
      ran.stdout.split("\n");
    const copies = touchersOf(readCopies(rest.join("\n")), own.trim());
    const read: FileHistory = {
      path,
      branch,
      fresh: fetched === "1",
      machineId: place.machineId,
      copies: copies.slice(0, count),
      more: copies.length > count,
    };
    return read;
  });

  /** One try of a restore: refused for good, or {@link PushRaced} to try again. */
  const restoreOnce = Effect.fn("fileHistory.restoreOnce")(function* (
    place: PlaceRow,
    path: string,
    copy: { from: string } | { sha: string }
  ) {
    const machine = deps.machineName(place.machineId);
    const ran = yield* runIn(
      place,
      "sha" in copy
        ? restoreCommand(
            path,
            copy,
            fileHistoryWords.restoreSubject(path, shortSha(copy.sha))
          )
        : restoreCommand(
            path,
            copy,
            fileHistoryWords.replaceSubject(path, copy.from)
          )
    );
    const said = `${ran.stdout}${ran.stderr}`.trim();
    switch (ran.exitCode) {
      case 0: {
        const [kind = "", branch = "", commit = ""] = ran.stdout
          .trim()
          .split("\n");
        const done: FileRestored =
          kind === "unchanged"
            ? { kind: "unchanged", branch, commit }
            : { kind: "restored", branch, commit };
        return done;
      }
      case 3:
        return yield* refused(
          409,
          "no-branch",
          fileHistoryWords.noBranch(machine, said)
        );
      case 4:
        return yield* refused(
          502,
          "branch-unfetched",
          fileHistoryWords.unfetched(machine, said)
        );
      case 5:
        return yield* refused(
          404,
          "no-such-copy",
          "sha" in copy
            ? fileHistoryWords.noCopy(path, shortSha(copy.sha))
            : fileHistoryWords.noCopy(copy.from, "the project's branch")
        );
      case 7:
        if (said.includes("rejected") || said.includes("non-fast-forward")) {
          return yield* new PushRaced();
        }
        return yield* refused(
          502,
          "copy-unpushed",
          fileHistoryWords.unpushed(machine, said)
        );
      default:
        return yield* refused(
          502,
          "restore-failed",
          fileHistoryWords.unread(machine, said)
        );
    }
  });

  /** `rawPath`'s bytes as they landed, or as commit `sha` left them, up to {@link READ_MOST}. */
  const bytes = Effect.fn("fileHistory.bytes")(function* (
    projectId: string,
    rawPath: string,
    sha: string | undefined
  ) {
    const path = insidePath(rawPath);
    if (!path) {
      return yield* refused(400, "bad-path", fileHistoryWords.badPath(rawPath));
    }
    const missing = refused(
      404,
      "no-such-copy",
      fileHistoryWords.noCopy(
        path,
        sha ? shortSha(sha) : "the project's branch"
      )
    );
    if (sha && !COMMIT.test(sha)) {
      return yield* missing;
    }
    const place = yield* checkoutsOf(projectId);
    const machine = deps.machineName(place.machineId);
    const ran = yield* runIn(place, bytesCommand(path, sha));
    switch (ran.exitCode) {
      case 0:
        return { path, bytes: Buffer.from(ran.stdout, "base64") };
      case 3:
        return yield* refused(
          409,
          "no-branch",
          fileHistoryWords.noBranch(machine, ran.stderr.trim())
        );
      case 5:
        return yield* missing;
      case 6:
        return yield* refused(
          409,
          "copy-too-large",
          fileHistoryWords.tooLarge(path)
        );
      default:
        return yield* refused(
          502,
          "copy-unread",
          fileHistoryWords.unread(machine, ran.stderr.trim())
        );
    }
  });

  /**
   * `rawPath` brought back as it was in a commit (`sha`), or as another file
   * on the branch is now (`from`: the other of two kept copies), as a new
   * commit on the landed branch.
   */
  const restore = Effect.fn("fileHistory.restore")(function* (
    projectId: string,
    rawPath: string,
    copy: { from: string } | { sha: string }
  ) {
    const path = insidePath(rawPath);
    if (!path) {
      return yield* refused(400, "bad-path", fileHistoryWords.badPath(rawPath));
    }
    if ("sha" in copy && !COMMIT.test(copy.sha)) {
      return yield* refused(
        404,
        "no-such-copy",
        fileHistoryWords.noCopy(path, copy.sha)
      );
    }
    if ("from" in copy && insidePath(copy.from) !== copy.from) {
      return yield* refused(
        400,
        "bad-path",
        fileHistoryWords.badPath(copy.from)
      );
    }
    const place = yield* checkoutsOf(projectId);
    return yield* restoreOnce(place, path, copy).pipe(
      Effect.retry({
        schedule: RACE_WAIT,
        times: RACE_TRIES,
        while: (error) => error._tag === "PushRaced",
      }),
      Effect.catchTag("PushRaced", () =>
        Effect.fail(refused(409, "branch-raced", fileHistoryWords.raced))
      )
    );
  });

  return {
    /** The promise edge of {@link history}: its answer, or the refusal it ended on. */
    history: (projectId: string, path: string, limit?: number) =>
      deps.lifetime.run(Effect.result(history(projectId, path, limit))),
    /** The promise edge of {@link bytes}: its answer, or the refusal it ended on. */
    bytes: (projectId: string, path: string, sha?: string) =>
      deps.lifetime.run(Effect.result(bytes(projectId, path, sha))),
    /** The promise edge of {@link restore}: its answer, or the refusal it ended on. */
    restore: (
      projectId: string,
      path: string,
      copy: { from: string } | { sha: string }
    ) => deps.lifetime.run(Effect.result(restore(projectId, path, copy))),
  };
};
