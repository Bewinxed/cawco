/**
 * WHO MADE A COMMIT: the one rule, asked by whatever names a commit's
 * session: the link a landing writes on each commit (landing.ts), a file's
 * older copies (file-history.ts), and the copies a clash keeps, named in the
 * landing's rebase (core kept-both.ts) and in their task (kept-both-tasks.ts).
 * In order:
 *
 * 1. The hub's record of it (db/commit-makers.ts), when there is one.
 * 2. The session whose command made it: one was running in the second the
 *    commit was made, and either the reflog of the clone that session works
 *    in says it was made there, or the command's answer names it. Machines'
 *    transcript indexes say so (jsonl-parser commit-makers.ts). Two sessions
 *    that both may have made it are none.
 * 3. The session its `Agent-Logs-Url` trailer links to, if that session had
 *    begun by then.
 * 4. None: the agent its co-author line names, else its author.
 *
 * So a commit the person made by hand is theirs, and one whose session the
 * hub doesn't hold (deleted, another CawCo's, run outside CawCo) names its
 * agent. No link is better than a wrong one.
 *
 * What a commit is found to be is kept, by the project and the second it was
 * made; that nobody is known to have made it is kept once every machine that
 * may know has said so, so it is asked of them once.
 */

import {
  type CommitFound,
  type CommitMakersAnswer,
  type CommitMakersAsk,
  commitMakersValue,
  NO_MAKER,
} from "@cawco/core/commit-makers";
import type { FileToucher } from "@cawco/core/file-history";
import { harnessName, harnessNamed } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { clashingCopies } from "@cawco/core/kept-both";
import { referenceHref, sessionLinkIn } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import {
  CONTROL_COMMIT_MAKERS,
  knowsNotControl,
} from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import type { MakerSession } from "@cawco/jsonl-parser";
import { Cause, Effect, Option, Schedule, Schema } from "effect";
import { COMMIT_FORMAT, type CommitRead, readCommits } from "./commit-read";
import type { DbShape } from "./db";
import type { CommitMakerRow } from "./db/commit-makers";
import { LANDED_BRANCH, onlineCheckouts } from "./landed-branch";
import type { HubLifetimeShape } from "./lifetime";

/** Before the last part of what {@link heldCommand} prints. */
const PUSHED = "\x1c";

/** What `git log` prints of commits and the paths they touched, each path as it is. */
const LOG = `git -c core.quotePath=false log ${COMMIT_FORMAT} --name-only`;

/** How many commits one ask of a machine names: each is a search of its index, and an ask has seconds there (core `TRANSCRIPT_READ_LIMIT_MS`). */
const ASK_COMMITS = 16;
/**
 * A machine whose index has not come as far as the commits asked about, or
 * whose reader was busy with another's question until this one's time ran out,
 * is asked again: a sync of what was just written takes a moment.
 */
const ASK_AGAIN = { schedule: Schedule.spaced("1 second"), times: 2 };
/**
 * A commit its own clone's machine left open is asked about again after the
 * landing, for as long as a busy machine may take: only that clone's reflogs,
 * which go with it, tie it to its session.
 */
const ASK_LATER = { schedule: Schedule.exponential("1 minute"), times: 5 };
/** How many commits one `git log --no-walk` names, inside the OS's limit on one argument. */
const READ_COMMITS = 500;

/** A machine's index stands behind the commits it was asked about. */
class IndexBehind extends Schema.TaggedError<IndexBehind>()(
  "IndexBehind",
  {}
) {}
/** Commits made in a clone are not settled yet. */
class StillOpen extends Schema.TaggedError<StillOpen>()("StillOpen", {}) {}
/** A machine's agent is from before it could be asked: it says so once, and nothing is asked of it again until it connects anew (machine-calls.ts `unknownTo`). */
class OlderAgent extends Schema.TaggedError<OlderAgent>()("OlderAgent", {}) {}
/** A machine gave no answer. */
class Unanswered extends Schema.TaggedError<Unanswered>()("Unanswered", {
  why: Schema.String,
}) {}

/** Runs a command in a checkout. */
type Run = (
  cmd: string
) => Promise<{ exitCode: number; stderr: string; stdout: string }>;

/** What a commit's own link is worth: none of CawCo's; a session of this hub that had begun by then, or had not; or one this hub can't say that of. */
type Linked =
  | { kind: "none" | "unknown" | "disproved" }
  | { instanceId: string; kind: "begun" };

/** Who made a commit: a session; someone else, known not to be a session the hub holds; or nobody known, whatever its link is worth. */
type Maker =
  | { instanceId: string; kind: "session" }
  | { kind: "other" }
  | { kind: "nobody"; linked: Linked["kind"] };

/** What the machines said of some commits. */
interface Evidence {
  /** The machines that answered of each commit, by its sha. */
  heard: Map<string, Set<string>>;
  /** What each conversation named or asked about is, by harness session id. */
  known: Map<string, MakerSession>;
  /** The conversations that made each, by its sha, and how that is known. */
  made: Map<string, { by: CommitFound; sessions: Set<string> }>;
}

/** The clone some of the commits asked about were made in. */
interface Clone {
  machineId: string;
  /** Whether its reflogs say `commit` was made there. */
  made: (commit: CommitRead) => boolean;
  /** The harness conversations that work in it. */
  sessions: string[];
}

export interface CommitMakersDeps {
  /** Asks a machine's transcript index; rejects with why it gave no answer. */
  readonly ask: (
    machineId: string,
    ask: CommitMakersAsk
  ) => Promise<CommitMakersAnswer>;
  readonly db: Pick<
    DbShape,
    | "commitMakers"
    | "getInstancesByIds"
    | "instanceIdOf"
    | "project"
    | "workItemsIn"
  >;
  readonly lifetime: HubLifetimeShape;
  /** The machines that are online. */
  readonly online: () => string[];
  readonly runOnMachine: (
    machineId: string,
    cwd: string,
    cmd: string
  ) => ReturnType<Run>;
}

/** The start of the second after `at`, ms epoch: git keeps a commit's second, and its command may have begun within it. */
const after = (at: number): number => (at + 1) * 1000;

/** `links`' last, the one that counts, as the session it names; undefined for none of CawCo's. */
const linkedId = (links: readonly string[]): string | undefined => {
  const last = links.at(-1);
  return last === undefined ? undefined : sessionLinkIn(last)?.id;
};

/** Whether a record may be of `commit`, made in its second: a merge, and a commit read without its paths, name none. */
const mayBe = (row: CommitMakerRow, commit: CommitRead): boolean =>
  row.paths.length === 0 ||
  commit.paths.length === 0 ||
  row.paths.some((path) => commit.paths.includes(path));

/** The record among `rows` that is of `commit`; undefined with none, and where records of several sessions may be. */
const recordOf = (
  rows: readonly CommitMakerRow[],
  commit: CommitRead
): CommitMakerRow | undefined => {
  const its = rows.filter((row) => row.at === commit.at && mayBe(row, commit));
  const found = its.filter((row) => row.found !== null);
  return new Set(found.map((row) => row.instanceId)).size > 1
    ? undefined
    : (found[0] ?? its[0]);
};

/** A model by its full name, as models.dev writes it: under the one provider its harness has, when it names none itself. */
const fullName = (harness: string, model: string): string => {
  const provider = traitsOf(harness).soleProvider;
  return model.includes("/") || !provider ? model : `${provider}/${model}`;
};

/** The models a session ran on after `since` (epoch seconds; null: from its start) and until `at`, oldest first. */
const modelsBetween = (
  { harness, models }: MakerSession,
  since: number | null,
  at: number
): string[] => [
  ...new Set(
    models
      .filter(({ from }, index) => {
        const next = models[index + 1];
        return (
          Date.parse(from) < after(at) &&
          (since === null || !next || Date.parse(next.from) >= after(since))
        );
      })
      .map(({ model }) => fullName(harness, model))
  ),
];

/** A reflog's entry of a commit made, as {@link heldCommand} prints it: when, and the subject of one `git commit` made. */
const MADE = /^(\d+) (?:commit(?: \([^)]*\))?: (.*)|.*: Merge made by .*)$/u;

/**
 * Whether the entries of a clone's reflogs say a commit was made in it: one
 * of its second, and one of its subject, which an amend may have given it
 * later. A commit another clone made in the same second has no entry of its
 * subject here. A merge's entry holds none.
 */
const madeBy = (lines: string): Clone["made"] => {
  const entries = lines.split("\n").flatMap((line) => {
    const entry = MADE.exec(line);
    return entry ? [{ at: Number(entry[1]), subject: entry[2] }] : [];
  });
  const at = new Set(entries.map((one) => one.at));
  const subjects = new Set(entries.map((one) => one.subject));
  const merges = new Set(
    entries.flatMap((one) => (one.subject === undefined ? [one.at] : []))
  );
  return (commit) =>
    (at.has(commit.at) && subjects.has(commit.subject)) ||
    (merges.has(commit.at) && commit.paths.length === 0);
};

/**
 * What a workspace holds, for {@link CommitMakers.handedIn}: its reflogs'
 * entries of commits made in it, a line each ({@link MADE}: a rebase, a
 * cherry-pick and a fetch write others), then the commits `upstream` does
 * not hold and the upstream's whose copy of a file the rebase may keep
 * beside its own; and after {@link PUSHED}, the upstream's since the first of those entries, what the workspace's session
 * pushed itself among them.
 */
const heldCommand = (upstream: string): string =>
  [
    `u=${shellQuote(upstream)}`,
    `made=$(git log -g --all --date=unix --format='%gd %gs' | sed -n -e 's/^[^ ]*@{\\([0-9][0-9]*\\)} \\(commit[ :].*\\)$/\\1 \\2/p' -e 's/^[^ ]*@{\\([0-9][0-9]*\\)} \\(.*: Merge made by .*\\)$/\\1 \\2/p' | LC_ALL=C sort -u | sort -n)`,
    `printf '%s\\n' "$made"`,
    `${LOG} "$u..HEAD" || exit 1`,
    clashingCopies("$u", LOG),
    "printf '\\034'",
    `if [ -n "$made" ]; then ${LOG} --since="@\${made%% *}" "$u" || exit 1; fi`,
  ].join("\n");

/** What `machineId` answered of `commits`, added to `evidence`. */
const addAnswer = (
  evidence: Evidence,
  machineId: string,
  commits: readonly CommitRead[],
  answer: CommitMakersAnswer
): void => {
  for (const [session, one] of Object.entries(answer.sessions)) {
    const before = evidence.known.get(session);
    // A conversation moved with its session is on both machines: the one that holds more of it says.
    if (!before || one.models.length > before.models.length) {
      evidence.known.set(session, one);
    }
  }
  for (const [index, { sha }] of commits.entries()) {
    const heard = evidence.heard.get(sha) ?? new Set();
    evidence.heard.set(sha, heard.add(machineId));
    const said = answer.commits[index];
    if (said && said.sessions.length > 0) {
      const made = evidence.made.get(sha);
      evidence.made.set(sha, {
        by: made?.by ?? said.by,
        sessions: new Set([...(made?.sessions ?? []), ...said.sessions]),
      });
    }
  }
};

export const createCommitMakers = (deps: CommitMakersDeps) => {
  const { db, lifetime } = deps;
  /** The projects whose landed branch is being looked over. */
  const looking = new Set<string>();

  /** What `commit`'s link is worth, `known` what its machine's index says of its conversations. */
  const linkedOf = (
    commit: CommitRead,
    known?: ReadonlyMap<string, MakerSession>
  ): Linked => {
    const id = linkedId(commit.links);
    if (id === undefined) {
      return { kind: "none" };
    }
    const now = db.instanceIdOf(id);
    const [row] = db.getInstancesByIds([now]);
    if (!row) {
      return { kind: "unknown" };
    }
    // One the hub took on after it had begun is older than its row.
    const first = (known ? (conversationsOf([now]).get(now) ?? []) : [])
      .map((session) => known?.get(session)?.first)
      .map((at) => (at ? Date.parse(at) : Number.POSITIVE_INFINITY));
    if (Math.min(row.createdAt.getTime(), ...first) < after(commit.at)) {
      return { kind: "begun", instanceId: now };
    }
    // A former id is of a session begun before the one it is part of now.
    return { kind: now === id ? "disproved" : "unknown" };
  };

  const conversationsOf = (instanceIds: readonly string[]) =>
    db.commitMakers.conversations(instanceIds);

  /** One ask of one machine, waited on until its index has come as far as the commits. */
  const askOnce = (machineId: string, ask: CommitMakersAsk) => {
    const newest = Math.max(...ask.commits.map((commit) => after(commit.at)));
    return Effect.tryPromise({
      try: () => deps.ask(machineId, ask),
      catch: (error) =>
        knowsNotControl(error, CONTROL_COMMIT_MAKERS)
          ? new OlderAgent()
          : new Unanswered({
              why: error instanceof Error ? error.message : String(error),
            }),
    }).pipe(
      Effect.filterOrFail(
        (answer) => answer.indexedThrough >= newest,
        () => new IndexBehind()
      ),
      Effect.retry({
        ...ASK_AGAIN,
        while: ({ _tag }) => _tag !== "OlderAgent",
      })
    );
  };

  /** What `machineId` says of `commits`, into `evidence`; what it leaves unanswered is told and left. */
  const askMachine = Effect.fnUntraced(function* (
    machineId: string,
    commits: readonly CommitRead[],
    linked: readonly string[],
    evidence: Evidence,
    clone: Clone | undefined
  ) {
    for (let from = 0; from < commits.length; from += ASK_COMMITS) {
      const some = commits.slice(from, from + ASK_COMMITS);
      const answer = yield* askOnce(machineId, {
        commits: some.map((commit) => ({
          at: commit.at,
          madeAt: commit.madeAt,
          sha: commit.sha,
          subject: commit.subject,
          clone: clone?.made(commit) ? clone.sessions : [],
        })),
        sessions: [...linked],
      }).pipe(
        Effect.tapError((error) =>
          Effect.sync(() => {
            if (error._tag !== "OlderAgent") {
              console.warn(
                `[commit-makers] ${machineId} did not say who made ${some.length} commits: ${error._tag === "Unanswered" ? error.why : "its index is behind them"}`
              );
            }
          })
        ),
        Effect.option
      );
      if (Option.isNone(answer)) {
        return;
      }
      addAnswer(evidence, machineId, some, answer.value);
    }
  });

  /** What the machines' indexes say of `commits`: the clone's machine first, the others of what it leaves open. */
  const evidenceOf = Effect.fnUntraced(function* (
    commits: readonly CommitRead[],
    clone: Clone | undefined
  ) {
    const evidence: Evidence = {
      heard: new Map(),
      known: new Map(),
      made: new Map(),
    };
    const linked = [
      ...conversationsOf([
        ...new Set(
          commits.flatMap(({ links }) => {
            const id = linkedId(links);
            return id === undefined ? [] : [db.instanceIdOf(id)];
          })
        ),
      ]).values(),
    ].flat();
    if (clone && commits.length > 0) {
      yield* askMachine(clone.machineId, commits, linked, evidence, clone);
    }
    const open = commits.filter(({ sha }) => !evidence.made.has(sha));
    if (open.length > 0) {
      yield* Effect.forEach(
        deps.online().filter((machineId) => machineId !== clone?.machineId),
        (machineId) => askMachine(machineId, open, linked, evidence, undefined),
        { concurrency: "unbounded", discard: true }
      );
    }
    return evidence;
  });

  /** Whether every machine that may know who made `commit` has said: each online one, and none away that was still here then. */
  const allHeard = (commit: CommitRead, evidence: Evidence): boolean => {
    const heard = evidence.heard.get(commit.sha);
    const online = new Set(deps.online());
    return db.commitMakers
      .machines()
      .every(({ lastSeenAt, machineId }) =>
        online.has(machineId)
          ? heard?.has(machineId)
          : (lastSeenAt?.getTime() ?? 0) < commit.at * 1000
      );
  };

  /** The models `instanceId`'s conversations, `sessions`, ran on for a commit made at `at`: since its last one. */
  const modelsFor = (
    sessions: readonly string[],
    instanceId: string | null,
    at: number,
    evidence: Evidence
  ): string[] => {
    const since =
      instanceId === null ? null : db.commitMakers.previous(instanceId, at);
    return sessions.flatMap((session) => {
      const one = evidence.known.get(session);
      return one ? modelsBetween(one, since, at) : [];
    });
  };

  /** The record of a commit whose command is known to be one conversation's; undefined when none is, or several may have made it. */
  const madeRecord = (
    { at, paths, sha }: CommitRead,
    evidence: Evidence,
    holders: ReadonlyMap<string, string>
  ): CommitMakerRow | undefined => {
    const made = evidence.made.get(sha);
    const sessions = [...(made?.sessions ?? [])];
    const makers = new Set(sessions.map((one) => holders.get(one) ?? one));
    const [session] = sessions;
    if (!made || session === undefined || makers.size !== 1) {
      return;
    }
    const instanceId = holders.get(session) ?? null;
    return {
      at,
      paths,
      found: made.by,
      instanceId,
      harness: harnessNamed(evidence.known.get(session)?.harness) ?? null,
      models: modelsFor(sessions, instanceId, at, evidence),
    };
  };

  /** The record of a commit no command is known to have made: by the session its link is believed to name, or nobody. */
  const linkRecord = (
    { at, paths }: CommitRead,
    linked: Linked,
    evidence: Evidence
  ): CommitMakerRow => {
    if (linked.kind !== "begun") {
      return {
        at,
        paths,
        found: null,
        instanceId: null,
        harness: null,
        models: [],
      };
    }
    const { instanceId } = linked;
    return {
      at,
      paths,
      found: "trailer",
      instanceId,
      harness: db.getInstancesByIds([instanceId])[0]?.harness ?? null,
      models: modelsFor(
        conversationsOf([instanceId]).get(instanceId) ?? [],
        instanceId,
        at,
        evidence
      ),
    };
  };

  /** Who made `commit` by what the machines said, its record kept once no other machine may say otherwise. */
  const settledBy = (
    projectId: string | null,
    commit: CommitRead,
    evidence: Evidence,
    holders: ReadonlyMap<string, string>
  ): Maker => {
    const made = madeRecord(commit, evidence, holders);
    const linked = linkedOf(commit, evidence.known);
    if (projectId !== null && (made || allHeard(commit, evidence))) {
      db.commitMakers.put(
        projectId,
        made ?? linkRecord(commit, linked, evidence)
      );
    }
    if (made) {
      return made.instanceId === null
        ? { kind: "other" }
        : { kind: "session", instanceId: made.instanceId };
    }
    return linked.kind === "begun"
      ? { kind: "session", instanceId: linked.instanceId }
      : { kind: "nobody", linked: linked.kind };
  };

  /** What the hub's record says of `commit`; undefined when it has none. */
  const recorded = (
    rows: readonly CommitMakerRow[],
    commit: CommitRead
  ): Maker | undefined => {
    const row = recordOf(rows, commit);
    if (!row) {
      return;
    }
    if (row.instanceId !== null) {
      return { kind: "session", instanceId: row.instanceId };
    }
    return row.found === null
      ? { kind: "nobody", linked: linkedOf(commit).kind }
      : { kind: "other" };
  };

  const rowsOf = (projectId: string | null, commits: readonly CommitRead[]) =>
    projectId === null
      ? []
      : db.commitMakers.at(projectId, [
          ...new Set(commits.map(({ at }) => at)),
        ]);

  /** Who made each of `commits`, by its sha: the hub's records, and the machines asked for the rest. */
  const settle = Effect.fn("commitMakers.settle")(function* (
    projectId: string | null,
    commits: readonly CommitRead[],
    clone?: Clone
  ) {
    const rows = rowsOf(projectId, commits);
    const makers = new Map<string, Maker>();
    // Oldest first: the models of a commit are those since the session's last one.
    const open = [...commits]
      .sort((a, b) => a.at - b.at)
      .filter((commit) => {
        const maker = recorded(rows, commit);
        // The clone it was made in may know what no machine could say before.
        if (!maker || (maker.kind === "nobody" && clone?.made(commit))) {
          return true;
        }
        makers.set(commit.sha, maker);
        return false;
      });
    const evidence = yield* evidenceOf(open, clone);
    const holders = db.commitMakers.holders([
      ...new Set(
        [...evidence.made.values()].flatMap((one) => [...one.sessions])
      ),
    ]);
    for (const commit of open) {
      makers.set(commit.sha, settledBy(projectId, commit, evidence, holders));
    }
    return makers;
  });

  /**
   * Who the rebase is to name on `commit`: its session; {@link NO_MAKER}
   * where its link names a session of this hub that didn't make it;
   * undefined where the message stays as it is, a link to a session the hub
   * doesn't hold among them, which may well be true.
   */
  const namedOn = (
    commit: CommitRead,
    maker: Maker | undefined
  ): string | undefined => {
    switch (maker?.kind) {
      case "session":
        return maker.instanceId;
      case "nobody":
        return maker.linked === "disproved" ? NO_MAKER : undefined;
      case "other": {
        const { kind } = linkedOf(commit);
        return kind === "begun" || kind === "disproved" ? NO_MAKER : undefined;
      }
      case undefined:
        return;
    }
  };

  /** {@link COMMIT_MAKERS_ENV}'s value for `commits`: a second two makers share is on no line. */
  const makersValue = (
    commits: readonly CommitRead[],
    makers: ReadonlyMap<string, Maker>
  ): string => {
    const whoAt = new Map<number, Set<string | undefined>>();
    for (const commit of commits) {
      const who = namedOn(commit, makers.get(commit.sha));
      whoAt.set(commit.at, (whoAt.get(commit.at) ?? new Set()).add(who));
    }
    const times = new Map<string, Set<number>>();
    for (const [at, whos] of whoAt) {
      const [who] = whos;
      if (whos.size === 1 && who !== undefined) {
        times.set(who, (times.get(who) ?? new Set()).add(at));
      }
    }
    return commitMakersValue(times);
  };

  /** Those of `commits`, made in `clone`, that have no record yet, asked about again until they do ({@link ASK_LATER}). */
  const settleLater = (
    projectId: string | null,
    commits: readonly CommitRead[],
    clone: Clone
  ): void => {
    const open = () => {
      const rows = rowsOf(projectId, commits);
      return commits.filter((commit) => !recordOf(rows, commit));
    };
    if (projectId === null || open().length === 0) {
      return;
    }
    lifetime.fork(
      "commit makers, asked again",
      Effect.suspend(() => settle(projectId, open(), clone)).pipe(
        Effect.filterOrFail(
          () => open().length === 0,
          () => new StillOpen()
        ),
        Effect.retry(ASK_LATER),
        Effect.delay("1 minute"),
        Effect.ignore
      )
    );
  };

  /** `cmd`'s output in a checkout; a command that failed is an error of its own words. */
  const printed = (run: Run, cmd: string) =>
    Effect.tryPromise(async () => {
      const ran = await run(cmd);
      if (ran.exitCode !== 0) {
        throw new Error(ran.stderr.trim() || `exit ${ran.exitCode}`);
      }
      return ran.stdout;
    });

  /** The commits that reached the landed branch since the hub keeps who made the project's, and that it has no record of, settled. */
  const lookOverNow = Effect.fn("commitMakers.lookOver")(function* (
    projectId: string
  ) {
    const since = db.commitMakers.keptSince(projectId);
    const project = db.project(projectId);
    const online = new Set(deps.online());
    const [place] = project
      ? onlineCheckouts(project, (machineId) => online.has(machineId))
      : [];
    if (since === null || !place) {
      return;
    }
    const run: Run = (cmd) =>
      deps.runOnMachine(place.machineId, place.path, `${SAFE_GIT_SHELL}${cmd}`);
    const landed = (yield* printed(
      run,
      `${LANDED_BRANCH}\ngit log --format='%H %at' --since=@${Math.floor(since.getTime() / 1000)} "refs/remotes/origin/$b"`
    ))
      .trim()
      .split("\n")
      .map((line) => {
        const [sha = "", at = ""] = line.split(" ");
        return { sha, at: Number(at) };
      })
      .filter(({ sha }) => sha !== "");
    const has = new Set(db.commitMakers.seconds(projectId));
    const open = landed.filter(({ at }) => !has.has(at)).map(({ sha }) => sha);
    for (let from = 0; from < open.length; from += READ_COMMITS) {
      const shas = open.slice(from, from + READ_COMMITS);
      yield* settle(
        projectId,
        readCommits(yield* printed(run, `${LOG} --no-walk ${shas.join(" ")}`))
      );
    }
  });

  return {
    /**
     * Who made the commits a workspace holds, worked out in it as its work is
     * handed in, whether or not it lands, and as another is cut from it
     * (workspaces.ts `carryInto`), and kept, so whoever picks it up later
     * finds them named. Answers {@link COMMIT_MAKERS_ENV}'s value for
     * the rebase that lands them. It never fails a landing: what can't be
     * read or asked leaves each commit's message as it is.
     */
    handedIn: (
      workspace: { id: string; machineId: string },
      projectId: string | null,
      upstream: string,
      run: Run
    ): Promise<string> =>
      lifetime.run(
        Effect.gen(function* () {
          const stdout = yield* printed(run, heldCommand(upstream));
          const [held = "", pushed = ""] = stdout.split(PUSHED);
          const made = madeBy(held);
          const read = new Map(
            [...readCommits(held), ...readCommits(pushed).filter(made)].map(
              (commit) => [commit.sha, commit]
            )
          );
          const commits = [...read.values()];
          const clone: Clone = {
            machineId: workspace.machineId,
            sessions: [
              ...conversationsOf([
                ...new Set(
                  db.workItemsIn(workspace.id).map((item) => item.instanceId)
                ),
              ]).values(),
            ].flat(),
            made,
          };
          const makers = yield* settle(projectId, commits, clone);
          settleLater(projectId, commits.filter(made), clone);
          return makersValue(commits, makers);
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              console.warn(
                `[commit-makers] ${workspace.id}: who made its commits could not be read: ${Cause.pretty(cause)}`
              );
              return "";
            })
          )
        )
      ),
    /**
     * Looks over a project's landed branch, in the background, for commits
     * it has no record of: what sessions pushed themselves. One look at a
     * time: what lands during one is the next landing's look to find.
     */
    lookOver: (projectId: string): void => {
      if (looking.has(projectId)) {
        return;
      }
      looking.add(projectId);
      lifetime.fork(
        "commit makers",
        lookOverNow(projectId).pipe(
          Effect.catchCause((cause) =>
            Effect.sync(() =>
              console.warn(
                `[commit-makers] ${projectId}: its landed branch was not looked over: ${Cause.pretty(cause)}`
              )
            )
          ),
          Effect.ensuring(Effect.sync(() => looking.delete(projectId)))
        )
      );
    },
    /** Who made each of `commits`, as a person reads it, by the hub's records and the commits themselves: `own`, the git address of the checkout they were read in. */
    touchers: (
      projectId: string | null,
      commits: readonly CommitRead[],
      own: string
    ): FileToucher[] => {
      const rows = rowsOf(projectId, commits);
      const sessions = commits.map((commit) => {
        const maker = recorded(rows, commit) ?? linkedOf(commit);
        return "instanceId" in maker ? maker.instanceId : undefined;
      });
      const titles = new Map(
        db
          .getInstancesByIds([
            ...new Set(sessions.flatMap((id) => (id ? [id] : []))),
          ])
          .map((row) => [row.id, row.title ?? null] as const)
      );
      return commits.map((commit, index): FileToucher => {
        const instanceId = sessions[index];
        if (instanceId !== undefined) {
          return {
            kind: "session",
            instanceId,
            title: titles.get(instanceId) ?? null,
            url: `${referenceHref("session", instanceId)}?at=${commit.authored.replace("+", "%2B")}`,
          };
        }
        const harness = recordOf(rows, commit)?.harness;
        const agent = commit.agent ?? (harness ? harnessName(harness) : "");
        if (agent) {
          return { kind: "other", name: agent };
        }
        return own !== "" && commit.email.toLowerCase() === own.toLowerCase()
          ? { kind: "person" }
          : { kind: "other", name: commit.name };
      });
    },
  };
};

export type CommitMakers = ReturnType<typeof createCommitMakers>;
