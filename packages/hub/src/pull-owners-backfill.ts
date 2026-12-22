/**
 * The pull and merge requests sessions opened before the hub recorded who
 * opens one (0518 `session_pulls`), found in each machine's transcripts
 * once and recorded on the session that opened each, by the call that
 * opened it: a forge CLI's create in its shell, `git_post`, or a
 * connection's create tool. CawCo's write ledger is not read for them: until
 * writes.ts `recordAnswer` asked the tool's name, it marked every request a
 * connection's write named as opened, a comment's and a review's too.
 *
 * - **Where to look.** The machine's transcript index (the one `find`
 *   reads, views/find-engine.ts `logQuery`) keeps no call's input, so it
 *   names only the candidates: each tool result, in a session the hub
 *   started, whose words hold a request's URL ({@link CANDIDATE_WORDS}).
 * - **What it reads.** The stored transcript back from each candidate
 *   (history.ts `storedWindow`), a window at a time, until the window holds
 *   the call of every result the candidate carries; then the same reader
 *   the live stream uses reads it (session-items.ts `itemReader`), every
 *   way: an opening call, then its result naming the requests. A candidate
 *   that reads a background run's output (`cat …/tasks/<id>.output`) is
 *   read back further, to the call whose result started that run.
 * - **Once a machine.** A machine's pass runs as it registers, and is
 *   recorded (`data_migrations`, {@link PULL_OWNERS_TRANSCRIPTS}`:<machine id>`)
 *   once its index answered whole and every window it asked for was
 *   answered. A machine offline, or one whose index is still catching up,
 *   is passed over and asked again the next time it registers.
 *
 * Each request is recorded as opened now (session-items.ts `own`), so its
 * session is told what happens on it from here on, and nothing of before.
 */
import {
  backgroundRunOf,
  OPENED_VIA,
  type OpenedVia,
} from "@cawco/core/session-items";
import {
  isNeutralMessage,
  type NeutralMessage,
  type SessionMessage,
} from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import type {
  TranscriptWhere,
  TranscriptWindow,
  WindowAsk,
} from "@cawco/core/transcript-types";
import { Effect, Schema } from "effect";
import type { DbShape } from "./db";
import { PULL_OWNERS_TRANSCRIPTS } from "./db/migration-names";
import type { Find } from "./find";
import type { HubLifetimeShape } from "./lifetime";
import {
  itemReader,
  resultText,
  type SessionItems,
  toolResultOf,
} from "./session-items";

/** Every way a call opens a request. */
const EVERY_WAY: ReadonlySet<OpenedVia> = new Set(OPENED_VIA);

/**
 * The words a result naming a request holds, one find each (a find's words
 * all match): GitHub's `/pull/`, Gitea's `/pulls/`, GitLab's
 * `/-/merge_requests/`, each in a URL.
 */
const CANDIDATE_WORDS = ["https pull", "https pulls", "https merge requests"];

/** Each tool result in a session the hub started (its conversation is no `<machine>:<session>`): where it is kept, and its record. */
const CANDIDATES =
  "SELECT e.conversation, e.session, e.cwd, e.record FROM matched m JOIN events e ON e.id = m.id WHERE e.role = 'user' AND e.output_chars > 0 AND instr(e.conversation, ':') = 0 ORDER BY e.id";

/** Candidate rows a page: every page is read, to the last. */
const PAGE_ROWS = 500;

/** Records a window: older ones are read until the calls are found. */
const WINDOW_ENTRIES = 8;

/** Records a window while reading back to the call that started a background run, which may stand many calls before the one reading its output. */
const RUN_ENTRIES = 64;

interface Candidate {
  conversation: string;
  cwd: string;
  record: string;
  session: string;
}

/** Why a machine's pass stopped short: it is asked again at its next register. */
class PassedOver extends Schema.TaggedError<PassedOver>()("PassedOver", {
  why: Schema.String,
}) {}

/** The ids of the calls an assistant frame made; empty for any other frame. */
const callIds = (message: NeutralMessage): string[] =>
  message.type === "assistant"
    ? message.message.content.flatMap((block) =>
        block.type === "tool_use" ? [block.id] : []
      )
    : [];

/** Each result a user frame carries, by its call's id, with its words; empty for any other frame. */
const resultsOf = (message: NeutralMessage): { id: string; words: string }[] =>
  message.type === "user" && Array.isArray(message.message.content)
    ? message.message.content.flatMap((block: unknown) => {
        const result = toolResultOf(block);
        return result
          ? [{ id: result.id, words: resultText(result.content) }]
          : [];
      })
    : [];

/**
 * A background run's id as a call that reads its output names it: Claude
 * Code's output file (`…/tasks/<id>.output`), or the id its output tools
 * take (`bash_id`, `task_id`).
 */
const RUN_NAMED =
  /tasks\/([\w-]+)\.output|"(?:bash_id|task_id|shell_id)":"([\w-]+)"/gu;

/** The background runs the calls `ids` read the output of, by the ids their inputs name. */
const runsRead = (
  entries: readonly NeutralMessage[],
  ids: ReadonlySet<string>
): Set<string> => {
  const runs = new Set<string>();
  for (const entry of entries) {
    if (entry.type !== "assistant") {
      continue;
    }
    for (const block of entry.message.content) {
      if (block.type === "tool_use" && ids.has(block.id)) {
        for (const named of String(JSON.stringify(block.input)).matchAll(
          RUN_NAMED
        )) {
          const run = named[1] ?? named[2];
          if (run) {
            runs.add(run);
          }
        }
      }
    }
  }
  return runs;
};

/** Whether a call among `calls` has its result in `entries`, naming one of `runs` as the background run it started. */
const startsRun = (
  entries: readonly NeutralMessage[],
  calls: ReadonlySet<string>,
  runs: ReadonlySet<string>
): boolean =>
  entries.some((entry) =>
    resultsOf(entry).some(
      ({ id, words }) => calls.has(id) && runs.has(backgroundRunOf(words) ?? "")
    )
  );

const neutral = (entries: readonly SessionMessage[]): NeutralMessage[] =>
  entries.flatMap((entry: unknown) => (isNeutralMessage(entry) ? [entry] : []));

export interface PullOwnersBackfillDeps {
  readonly db: Pick<
    DbShape,
    "dataMigrated" | "getInstancesByIds" | "markDataMigrated"
  >;
  readonly find: Pick<Find, "logQuery">;
  readonly lifetime: Pick<HubLifetimeShape, "fork" | "signal">;
  readonly machineName: (machineId: string) => string;
  readonly sessionItems: Pick<SessionItems, "own">;
  /** A window of a stored conversation, or why it could not be read (history.ts `storedWindow`). */
  readonly storedWindow: (
    where: TranscriptWhere,
    window: WindowAsk,
    signal: AbortSignal
  ) => Promise<TranscriptWindow | { fault: string; message: string }>;
}

export const createPullOwnersBackfill = (ctx: PullOwnersBackfillDeps) => {
  /** The machines whose pass runs now: a register while it runs starts none. */
  const running = new Set<string>();

  /** One page of the candidates `query` finds on the machine, from `offset`. */
  const pageOn = (
    machineId: string,
    query: string,
    offset: number,
    signal: AbortSignal
  ) =>
    Effect.gen(function* () {
      const page = yield* Effect.tryPromise({
        try: () =>
          ctx.find.logQuery({
            asks: { sql: CANDIDATES },
            caller: "the pull owners backfill",
            limit: PAGE_ROWS,
            query,
            signal,
            where: { machineId },
            ...(offset > 0 ? { offsets: { [machineId]: offset } } : {}),
          }),
        catch: (cause) =>
          new PassedOver({
            why: `its transcript index was not read: ${cause instanceof Error ? cause.message : String(cause)}`,
          }),
      });
      const asked = page.machines.find(
        (one) => one.coverage.machineId === machineId
      );
      const answer = asked?.answer;
      if (!answer) {
        return yield* new PassedOver({
          why: asked?.coverage.reason ?? "its transcript index did not answer",
        });
      }
      if (answer.catchingUp) {
        return yield* new PassedOver({
          why: "its transcript index is still catching up",
        });
      }
      const { result } = answer;
      if (result.kind !== "rows") {
        return yield* new PassedOver({
          why:
            result.kind === "failed"
              ? `its transcript index refused the read: ${result.message}`
              : "its transcript index answered no rows",
        });
      }
      return result;
    });

  /** A page's rows as candidates: a row whose cells are not where and which record is passed over. */
  const candidatesIn = (rows: readonly (readonly unknown[])[]): Candidate[] =>
    rows.flatMap(([conversation, session, cwd, record]) =>
      typeof conversation === "string" &&
      typeof session === "string" &&
      typeof record === "string"
        ? [
            {
              conversation,
              session,
              cwd: typeof cwd === "string" ? cwd : "",
              record,
            },
          ]
        : []
    );

  /** Every candidate the machine's index names, every page of each find. */
  const candidatesOn = (machineId: string, signal: AbortSignal) =>
    Effect.gen(function* () {
      const found = new Map<string, Candidate>();
      for (const query of CANDIDATE_WORDS) {
        let offset = 0;
        let more = true;
        while (more) {
          const page = yield* pageOn(machineId, query, offset, signal);
          for (const one of candidatesIn(page.rows)) {
            found.set(`${one.conversation}#${one.record}`, one);
          }
          offset += page.rows.length;
          more = page.hasMore && page.rows.length > 0;
        }
      }
      return [...found.values()];
    });

  /**
   * The stored transcript back from a candidate, a window at a time, until
   * it holds the call of each result the candidate carries or reaches the
   * start; undefined for a transcript gone or unreadable. A machine that
   * did not answer passes the pass over.
   */
  const backFrom = (
    machineId: string,
    candidate: Candidate,
    harness: TranscriptWhere["harness"],
    signal: AbortSignal
  ) =>
    Effect.gen(function* () {
      const where = {
        machineId,
        cwd: candidate.cwd,
        harness,
        sessionKey: candidate.session,
      };
      const read = (window: WindowAsk) =>
        Effect.gen(function* () {
          const answer = yield* Effect.tryPromise({
            try: () => ctx.storedWindow(where, window, signal),
            catch: (cause) =>
              new PassedOver({
                why: `a transcript was not read: ${cause instanceof Error ? cause.message : String(cause)}`,
              }),
          });
          if (!("fault" in answer)) {
            return answer;
          }
          return answer.fault === "failed"
            ? undefined
            : yield* new PassedOver({ why: answer.message });
        });
      const first = yield* read({
        through: candidate.record,
        limit: WINDOW_ENTRIES,
      });
      if (!first) {
        return;
      }
      let entries = neutral(first.entries);
      const last = entries.at(-1);
      const wanted = new Set(
        last ? resultsOf(last).map((result) => result.id) : []
      );
      const called = () => new Set(entries.flatMap(callIds));
      let { older } = first;
      /** Older windows, `limit` entries each, while `more` says so and the transcript goes back. */
      const back = (more: () => boolean, limit: number) =>
        Effect.gen(function* () {
          while (older !== null && more()) {
            const before = yield* read({ before: older, limit });
            if (!before) {
              return;
            }
            entries = [...neutral(before.entries), ...entries];
            ({ older } = before);
          }
        });
      yield* back(
        () => [...wanted].some((id) => !called().has(id)),
        WINDOW_ENTRIES
      );
      // A call that reads a background run's output: back on to the call
      // that started the run, whose result names the run, so the reader
      // knows which call opened what the output names.
      const runs = runsRead(entries, wanted);
      yield* back(
        () => runs.size > 0 && !startsRun(entries, called(), runs),
        RUN_ENTRIES
      );
      return entries;
    });

  /** One candidate read by its own reader: the requests its session opened there, recorded; how many were new, or null for a transcript its machine could not read. */
  const readOne = (
    machineId: string,
    candidate: Candidate,
    signal: AbortSignal
  ) =>
    Effect.gen(function* () {
      const [row] = ctx.db.getInstancesByIds([candidate.conversation]);
      if (!row) {
        return 0;
      }
      const entries = yield* backFrom(
        machineId,
        candidate,
        row.harness,
        signal
      );
      if (!entries) {
        return null;
      }
      const reader = itemReader(EVERY_WAY);
      let made = 0;
      for (const entry of entries) {
        for (const { act, url, via } of reader.read(entry)) {
          made +=
            act === "opened" && ctx.sessionItems.own(row.id, url, via) ? 1 : 0;
        }
      }
      return made;
    });

  /** The machine's pass, whole, then recorded; or passed over with why. */
  const pass = (machineId: string) =>
    Effect.gen(function* () {
      const name = `${PULL_OWNERS_TRANSCRIPTS}:${machineId}`;
      const { signal } = ctx.lifetime;
      const candidates = yield* candidatesOn(machineId, signal);
      let made = 0;
      let unread = 0;
      for (const candidate of candidates) {
        const one = yield* readOne(machineId, candidate, signal);
        made += one ?? 0;
        unread += one === null ? 1 : 0;
      }
      ctx.db.markDataMigrated(name);
      console.info(
        `[session-items] ${ctx.machineName(machineId)}'s transcripts read for the requests its sessions opened: ${candidates.length} result(s) read, ${made} request(s) recorded on the sessions that opened them, ${unread} result(s) whose transcript the machine could not read`
      );
    }).pipe(
      Effect.catchTag("PassedOver", (over) =>
        Effect.sync(() =>
          console.info(
            `[session-items] ${ctx.machineName(machineId)}'s transcripts not read for the requests its sessions opened: ${over.why}; asked again when it next registers`
          )
        )
      ),
      Effect.ensuring(Effect.sync(() => running.delete(machineId)))
    );

  return {
    /** `machineId` registered: its pass runs, unless it ran or runs now. */
    machineRegistered: (machineId: string): void => {
      if (
        running.has(machineId) ||
        ctx.db.dataMigrated(`${PULL_OWNERS_TRANSCRIPTS}:${machineId}`)
      ) {
        return;
      }
      running.add(machineId);
      ctx.lifetime.fork(
        `pull owners backfill ${shortId(machineId)}`,
        pass(machineId)
      );
    },
  };
};

export type PullOwnersBackfill = ReturnType<typeof createPullOwnersBackfill>;
