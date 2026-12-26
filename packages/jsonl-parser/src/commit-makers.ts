/**
 * Which conversations made a commit, by a transcript index's records: the
 * ones that had a command running in the second the commit was made, and
 * whose command is known to have made it. Subpath export
 * `@cawco/jsonl-parser/commit-makers`, asked by the hub's one rule for who
 * made a commit (hub commit-makers.ts), which says what each answer is worth.
 *
 * A command runs from the record that called it to the record that answered
 * it. A commit is tied to one in two ways:
 *
 * - `clone`: its clone's reflog says it was made there, and a conversation
 *   that works in that clone had a command running then;
 * - `output`: the command's answer names it: its id and its subject on one
 *   line, as `git log --oneline` and `git commit` print it, or its subject
 *   under the `commit <id>` line of a `git log` entry. The subject may be
 *   cut short, as agents print it to save room, but not under
 *   {@link LEAD_CHARS}.
 *
 * An answer that names the commit by the id it has now says only that the
 * command saw it, unless the commit has had that id since it was made
 * (`madeAt` is `at`): a check that ran for twenty minutes and then listed
 * the branch named four commits other sessions had landed meanwhile (2026-12-26).
 * An id it had before a rebase was seen by nobody but where it was made.
 *
 * What the index can't show is left unsaid: a command whose answer names no
 * commit (`git commit -q`), one whose answer is cut before it does (text.ts
 * `TOOL_OUTPUT_CHARS`), one that went on in the background after it answered.
 */
import type { Database } from "bun:sqlite";

/** One commit asked about. */
export interface CommitAsked {
  /** Its author time, epoch seconds: when it was made, whatever rewrote it since. */
  at: number;
  /** The conversations, by harness session id, that work in the clone whose reflog says it was made there; none when no reflog does. */
  clone: readonly string[];
  /** Its committer time, epoch seconds: when it got the id it has. */
  madeAt: number;
  sha: string;
  subject: string;
}

/** Who made one commit, as far as this index shows. */
export interface CommitMade {
  by: "clone" | "output";
  /** By harness session id: none when nothing here made it, several when the records can't tell which. */
  sessions: string[];
}

/** A conversation the answer names, or that was asked about. */
export interface MakerSession {
  /** When its first record was written; null when no record has a time. */
  first: string | null;
  harness: string;
  /** The models it ran on, oldest first, each with when it began. */
  models: { from: string; model: string }[];
}

export interface CommitsMade {
  /** One for each commit asked about, in order. */
  commits: CommitMade[];
  /** By harness session id; one the index holds nothing of is absent. */
  sessions: Record<string, MakerSession>;
}

/** A record beside a commit's second, by what it holds. */
interface Beside {
  answered: number;
  called: number;
  id: number;
  role: string;
  ts: string;
}

/** Records in the main conversation, then in its subagents. */
const SIDES = [0, 1];

/** What Claude Code writes for a turn no model wrote. */
const NO_MODEL = "<synthetic>";

/** A commit id, whole or short, in a line: a run of hex digits with a letter among them, so no date or count is one. */
const ID = /(?<![0-9a-z])(?=[0-9]*[a-f])([0-9a-f]{7,64})(?![0-9a-z])/gu;
/** The line that opens an entry of `git log`. */
const ENTRY = /^commit ([0-9a-f]{7,64})\b/gmu;

const iso = (seconds: number): string => new Date(seconds * 1000).toISOString();

/**
 * How much of a subject an answer shows at the least for it to be that
 * commit's: long enough that no other commit made in the same second begins
 * so, short enough for the narrowest cut agents print (`cut -c1-40`, the id
 * before it).
 */
const LEAD_CHARS = 24;

/** The start of `subject` an answer must show, its last word whole; all of one that is no longer. */
const leadOf = (subject: string): string => {
  const space = subject.lastIndexOf(" ", LEAD_CHARS);
  return subject.length <= LEAD_CHARS || space <= 0
    ? subject.slice(0, LEAD_CHARS)
    : subject.slice(0, space);
};

/** What stands for the rest of a subject cut short. */
const CUT = /\s*(?:\.{2,3}|…)?\s*$/u;

/** The ids `output` names a commit of this subject by. */
function idsNamed(output: string, subject: string): string[] {
  const ids: string[] = [];
  const lead = leadOf(subject);
  for (let at = output.indexOf(lead); at >= 0; at = output.indexOf(lead, at + 1)) {
    const end = output.indexOf("\n", at);
    const said = output.slice(at, end < 0 ? output.length : end).trimEnd();
    if (
      said !== subject &&
      !(subject.length > LEAD_CHARS && subject.startsWith(said.replace(CUT, "")))
    ) {
      continue;
    }
    const line = output.slice(output.lastIndexOf("\n", at - 1) + 1, at);
    const id =
      [...line.matchAll(ID)].at(-1)?.[1] ??
      (line.trim() === "" ? [...output.slice(0, at).matchAll(ENTRY)].at(-1)?.[1] : undefined);
    if (id) {
      ids.push(id);
    }
  }
  return ids;
}

/** Whether `output` shows its command made `commit`. */
const showsMade = (output: string, { at, madeAt, sha, subject }: CommitAsked): boolean =>
  idsNamed(output, subject).some((id) => madeAt === at || !sha.startsWith(id));

/** Who made each of `asked`, and what the index knows of each conversation it answers with and of each of `also`. */
export function commitsMade(
  db: Database,
  asked: readonly CommitAsked[],
  also: readonly string[],
): CommitsMade {
  const idOf = db.query<{ id: number }, [string]>("SELECT id FROM strings WHERE value = ?");
  const columns = `SELECT d.id, d.ts, r.value AS role, d.tools IS NOT NULL AS called, d.output IS NOT NULL AS answered
     FROM docs d JOIN strings r ON r.id = d.role
     WHERE d.session = ? AND d.sidechain = ?`;
  const before = db.query<Beside, [number, number, string]>(
    `${columns} AND d.ts < ? ORDER BY d.ts DESC, d.id DESC`,
  );
  const after = db.query<Beside, [number, number, string]>(
    `${columns} AND d.ts >= ? ORDER BY d.ts, d.id`,
  );
  const naming = db.query<
    { id: number; output: string; session: number; session_id: string; sidechain: number },
    [string, string]
  >(
    `SELECT d.id, d.session, s.value AS session_id, d.sidechain, d.output
     FROM docs_fts JOIN docs d ON d.id = docs_fts.rowid JOIN strings s ON s.id = d.session
     WHERE docs_fts MATCH ? AND (d.ts >= ? OR d.tools IS NOT NULL)`,
  );

  /**
   * Whether a call of this side was unanswered as the second `at` ended.
   * Read back from there, each answer is a call's; one whose own call is
   * found, with an older answer before it, ends the walk: the model wrote on
   * only once every call before was answered. A record that holds its calls
   * and their answers together (OpenCode's, Codex's) is a step, which runs
   * until the next record.
   */
  const unanswered = (session: number, side: number, at: number): boolean => {
    let answers = 0;
    let latest = true;
    let matched = false;
    for (const row of before.iterate(session, side, iso(at + 1))) {
      if (row.called && row.answered) {
        return latest;
      }
      if (row.answered) {
        if (matched && answers === 0) {
          return false;
        }
        answers += row.ts < iso(at) ? 1 : 0;
      } else if (row.called) {
        if (answers === 0) {
          return true;
        }
        answers -= 1;
        matched = true;
      } else if (row.role === "assistant") {
        return false;
      }
      latest = false;
    }
    return false;
  };

  /** The records that answer what this side was running in the second `at`: the answers from then until the model writes on. */
  const answersOf = (session: number, side: number, at: number): Set<number> => {
    const ids = new Set<number>();
    if (!unanswered(session, side, at)) {
      return ids;
    }
    const step = before.get(session, side, iso(at + 1));
    if (step?.called && step.answered) {
      return ids.add(step.id);
    }
    for (const row of after.iterate(session, side, iso(at))) {
      if (row.answered && !row.called) {
        ids.add(row.id);
      } else if (row.role === "assistant" && ids.size > 0 && row.ts >= iso(at + 1)) {
        break;
      }
    }
    return ids;
  };

  const madeOne = (commit: CommitAsked): CommitMade => {
    const there = commit.clone.filter((session) => {
      const id = idOf.get(session)?.id;
      return id !== undefined && SIDES.some((side) => unanswered(id, side, commit.at));
    });
    if (there.length > 0) {
      return { by: "clone", sessions: there };
    }
    const sessions = new Set<string>();
    for (const row of naming.all(
      `{output} : "${leadOf(commit.subject).replaceAll('"', '""')}"`,
      iso(commit.at),
    )) {
      if (
        !sessions.has(row.session_id) &&
        showsMade(row.output, commit) &&
        answersOf(row.session, row.sidechain, commit.at).has(row.id)
      ) {
        sessions.add(row.session_id);
      }
    }
    return { by: "output", sessions: [...sessions] };
  };

  const known = (session: string): MakerSession | undefined => {
    const id = idOf.get(session)?.id;
    const one =
      id === undefined
        ? null
        : db
            .query<{ first: string | null; harness: string }, [number]>(
              `SELECT h.value AS harness, (SELECT min(ts) FROM docs WHERE session = d.session AND sidechain = 0) AS first
               FROM docs d JOIN strings h ON h.id = d.harness WHERE d.session = ? LIMIT 1`,
            )
            .get(id);
    if (id === undefined || !one) {
      return;
    }
    const models = db
      .query<{ from: string; model: string }, [number, string]>(
        `SELECT m.value AS model, run.ts AS "from" FROM (
           SELECT d.model, d.ts, lag(d.model) OVER (ORDER BY d.ts, d.id) AS last
           FROM docs d
           WHERE d.session = ?1 AND d.sidechain = 0 AND d.ts IS NOT NULL
             AND d.model IN (SELECT id FROM strings WHERE value <> ?2)
         ) run JOIN strings m ON m.id = run.model
         WHERE run.last IS NOT run.model ORDER BY run.ts`,
      )
      .all(id, NO_MODEL);
    return { ...one, models };
  };

  const commits = asked.map(madeOne);
  const sessions: Record<string, MakerSession> = {};
  for (const session of new Set([...commits.flatMap((commit) => commit.sessions), ...also])) {
    const one = known(session);
    if (one) {
      sessions[session] = one;
    }
  }
  return { commits, sessions };
}
