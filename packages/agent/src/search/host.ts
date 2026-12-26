/**
 * The agent's search processes: the transcript search index, its SQLite
 * file and every read of OpenCode's databases it takes documents from, in
 * processes of their own, which the agent (search/process.ts) asks over IPC.
 * Each runs in one of two roles, its last argument:
 *
 * - `write`: the index's one writer. It syncs the index and forgets what a
 *   purge deleted; it is never stopped for a search, so a sync runs to its
 *   end whoever lets a search go. It opens the index first, bringing its
 *   layout up to date.
 * - `read`: answers searches, listings and a conversation's turns from the
 *   index opened read-only, beside the writer: what it holds as of the
 *   writer's last commit. The agent kills it (SIGKILL) when a question
 *   passes its limit, or holds it too long after its asker let it go
 *   (process.ts `LET_GO_MS`), and starts another; one let go otherwise
 *   runs to its end here, its answer dropped.
 * - `query`: runs agents' statements of the index (`find`'s `sql` and
 *   `describe`) on a read-only `node:sqlite` connection of its own
 *   (jsonl-parser log-query.ts), stopped as a reader is, at a limit of its
 *   own (core `LOG_QUERY_LIMIT_MS`).
 *
 * Processes, not threads: a query inside `sqlite3_step()` stops for
 * nothing a JavaScript thread can send it. bun:sqlite has no
 * `Database.interrupt()` (oven-sh/bun#31014, its PR #31078 still open), and
 * a Worker's `terminate()` waits for the thread to come back to JavaScript:
 * a recursive CTE went on burning 2,011 ms of CPU in the 2 s after
 * `terminate()`, and the worker never closed (bun 1.4.4, 2026-10-25). A
 * process's SIGKILL ends it wherever it is. The index is a WAL database
 * (jsonl-parser fts5.ts `#open`): a reader reads the last commit beside the
 * writer and writes nothing, and a write cut short (the writer killed for
 * its silence) never committed, so no reader sees it.
 *
 * Each opens the index as it starts and says `ready`; each beats every
 * {@link BEAT_MS} while its thread is free, which is how the agent bounds a
 * sync's steps; each ends when the agent's channel closes.
 *
 * Each OpenCode database's watermark (its newest `time_updated` indexed) is
 * kept in the index's `meta`, under {@link WATERMARK} and its path, as Codex's
 * threads' one is under {@link CODEX_WATERMARK}, and
 * in the writer, written only by a sync that committed.
 */
import { dirname } from "node:path";
import type { CommitMakersAsk } from "@cawco/core/commit-makers";
import {
  refOf,
  refParts,
  type TranscriptLogAsk,
  type TranscriptLogResult,
} from "@cawco/core/find";
import { makeFolder } from "@cawco/core/folders";
import { transcriptIndexPath } from "@cawco/core/paths/cawco";
import { listClaudeFiles, listPiFiles } from "@cawco/core/paths/claude";
import { opencodeDatabases } from "@cawco/core/paths/harnesses";
import type { TranscriptDoc, TranscriptFile } from "@cawco/jsonl-parser";
import { commitsMade } from "@cawco/jsonl-parser/commit-makers";
import {
  type ListOptions,
  matchQueries,
  type PlacesOptions,
  type SearchOptions,
  TranscriptIndex,
  type TurnsOptions,
} from "@cawco/jsonl-parser/fts5";
import { LogIndex } from "@cawco/jsonl-parser/log-query";
import { listAgyTranscripts } from "../harnesses/agy-store-files";
import { readCodexDocs } from "../harnesses/codex-docs";
import { readOpenCodeDocs } from "../harnesses/opencode-docs";

/** The `meta` key prefix of each OpenCode database's watermark, followed by its path. */
const WATERMARK = "opencode_watermark:";
/** The `meta` key of when the newest Codex thread indexed was written, as {@link WATERMARK} is kept. */
const CODEX_WATERMARK = "codex_watermark";
/**
 * The `meta` key of when the index's last finished sync began, ms epoch:
 * written with that sync's commit, so a restart knows the index is whole up
 * to then, not catching up. A sync that wrote nothing writes none (fts5.ts
 * `SyncOptions.ended`), so it may name an older sync than the last.
 */
const INDEXED_THROUGH = "indexed_through";
/** How often the process says it is there while its thread is free, ms. */
const BEAT_MS = 1000;

/** How an op says how far it has come, before it answers. */
type Tell = (value: unknown) => void;

/** Why an op failed, as its asker hears it: the error's message, and its code when it has one. */
const failure = (error: unknown): { code?: string; message: string } => {
  const code =
    error instanceof Error && "code" in error ? error.code : undefined;
  return {
    message: error instanceof Error ? error.message : String(error),
    ...(typeof code === "string" ? { code } : {}),
  };
};

/** What the writer is asked, by name: each op takes one argument, and answers once. */
const writeOps = (index: TranscriptIndex, watermarks: Map<string, number>) => ({
  /**
   * One sync: every OpenCode database's messages since its watermark, the
   * Codex threads written since theirs, and every Claude, pi and Antigravity transcript's new lines, committed as fts5.ts `sync`
   * commits them, the watermarks written only when they moved. `tell` hears
   * how far a long catch-up has come.
   */
  sync: async (startedAt: number, tell: Tell): Promise<number> => {
    const docs: TranscriptDoc[] = [];
    const meta: Record<string, string> = {};
    const moved = new Map<string, number>();
    for (const dbPath of opencodeDatabases()) {
      const key = `${WATERMARK}${dbPath}`;
      const read = await readOpenCodeDocs(dbPath, {
        since: watermarks.get(key) ?? 0,
      });
      for (const doc of read.docs) {
        docs.push(doc);
      }
      meta[key] = String(read.watermark);
      moved.set(key, read.watermark);
    }
    // Codex's own app-server reads them: one that won't start leaves the
    // rest of the sync as it is, and is asked again at the next.
    let unread = 0;
    try {
      const codex = await readCodexDocs(watermarks.get(CODEX_WATERMARK) ?? 0);
      for (const doc of codex.docs) {
        docs.push(doc);
      }
      meta[CODEX_WATERMARK] = String(codex.watermark);
      moved.set(CODEX_WATERMARK, codex.watermark);
    } catch (error) {
      unread = 1;
      console.warn(
        `[search] Codex's threads could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    const files: TranscriptFile[] = [
      ...(await listClaudeFiles()).map(({ path }) => ({
        harness: "claude-code" as const,
        path,
      })),
      ...(await listPiFiles()).map((path) => ({
        harness: "pi" as const,
        path,
      })),
      ...(await listAgyTranscripts()).map((path) => ({
        harness: "agy" as const,
        path,
      })),
    ];
    const synced = await index.sync(files, {
      docs,
      meta,
      ended: { [INDEXED_THROUGH]: String(startedAt) },
      progress: tell,
    });
    for (const [key, watermark] of moved) {
      watermarks.set(key, watermark);
    }
    for (const { path, error } of synced.errors) {
      console.warn(`[search] transcript ${path} could not be read: ${error}`);
    }
    return synced.errors.length + unread;
  },
  /** A deleted transcript's documents forgotten; how many. */
  forget: (sessionId: string) =>
    Promise.resolve(index.forgetSession(sessionId)),
});

/** What the reader is asked, by name: each op takes one argument, and answers once. */
const readOps = (index: TranscriptIndex) => ({
  turns: (options: TurnsOptions) => Promise.resolve(index.turns(options)),
  places: (options: PlacesOptions) => Promise.resolve(index.places(options)),
  commitMakers: ({ commits, sessions }: CommitMakersAsk) =>
    Promise.resolve(commitsMade(index.db, commits, sessions)),
  listed: (options: ListOptions) =>
    Promise.resolve({ conversations: index.listed(options).hits }),
  search: (args: { query: string; options: SearchOptions }) => {
    const { hits, matched } = index.search(args.query, args.options);
    return Promise.resolve({
      conversations: hits,
      ...(matched === undefined ? {} : { matched }),
      // The word a typed query left out ({@link matchQueries}), for the answer to say.
      dropped: matchQueries(args.query, args.options.submitted).dropped,
    });
  },
});

/**
 * An agent's statement of the index, or what it holds, answered: a
 * statement refused or failing on this machine is its `failed` with
 * SQLite's own words, which the hub says for this machine.
 */
const logResult = (
  index: LogIndex,
  ask: TranscriptLogAsk
): TranscriptLogResult => {
  const filter = {
    ...(ask.author ? { author: ask.author } : {}),
    ...(ask.since ? { since: ask.since } : {}),
    ...(ask.before ? { before: ask.before } : {}),
    ...(ask.query ? { query: ask.query } : {}),
  };
  try {
    if (ask.describe) {
      return { kind: "held", ...index.describe(ask.scope, filter) };
    }
    return {
      kind: "rows",
      ...index.run({
        ...filter,
        sql: ask.sql ?? "",
        scope: ask.scope,
        offset: ask.offset,
        limit: ask.limit,
      }),
    };
  } catch (error) {
    return { kind: "failed", message: failure(error).message };
  }
};

/** What the query reader is asked, by name. */
const queryOps = (index: LogIndex) => ({
  query: (ask: TranscriptLogAsk) => Promise.resolve(logResult(index, ask)),
});

/** A search process's role: the index's one writer, a reader beside it, or the reader of agents' statements. */
export type SearchRole = "read" | "write" | "query";

type WriteOps = ReturnType<typeof writeOps>;
type ReadOps = ReturnType<typeof readOps>;
type QueryOps = ReturnType<typeof queryOps>;
export type SearchOps = WriteOps & ReadOps & QueryOps;
/** What each role is asked. */
export type RoleOp<R extends SearchRole> = R extends "write"
  ? keyof WriteOps
  : R extends "read"
    ? keyof ReadOps
    : keyof QueryOps;
export type SearchOp = keyof SearchOps;
export type SearchArg<K extends SearchOp> = Parameters<SearchOps[K]>[0];
export type SearchAnswer<K extends SearchOp> = Awaited<
  ReturnType<SearchOps[K]>
>;

/** What the agent sends: one op and its argument, under an id its answer carries. */
export interface SearchAsk<K extends SearchOp = SearchOp> {
  arg: SearchArg<K>;
  id: number;
  op: K;
}

/** Each op as a handler of its own argument and answer; a process holds those of its role. */
type Handlers = {
  [K in SearchOp]?: (arg: SearchArg<K>, tell: Tell) => Promise<SearchAnswer<K>>;
};

/** `ops`' handler of `op`, run on `arg`; none when this role has no such op. */
const runOp = <K extends SearchOp>(
  ops: Handlers,
  op: K,
  arg: SearchArg<K>,
  tell: Tell
): Promise<SearchAnswer<K>> | undefined => ops[op]?.(arg, tell);

/** What the process sends: it opened (or why not), it is there, how far an op has come, its answer, or why it failed. */
export type SearchSaid =
  | { kind: "ready"; through: number }
  | { kind: "unopened"; message: string }
  | { kind: "beat" }
  | { id: number; kind: "told"; value: unknown }
  | { id: number; kind: "answer"; value: unknown }
  | { code?: string; id: number; kind: "failed"; message: string };

const say = (said: SearchSaid): void => {
  process.send?.(said);
};

/** This process's role, its last argument (search/process.ts `HOST`). */
const role = process.argv.at(-1);

/** The index opened for `role`, and each ask answered as it comes. */
const serve = async (): Promise<void> => {
  if (role !== "read" && role !== "write" && role !== "query") {
    throw new Error(
      `a search process is started as read, write or query, not ${role}`
    );
  }
  const path = transcriptIndexPath();
  let ops: Handlers;
  let index: Pick<TranscriptIndex, "meta">;
  if (role === "query") {
    const log = new LogIndex(path, { make: refOf, read: refParts });
    index = log;
    ops = queryOps(log);
  } else if (role === "write") {
    await makeFolder(dirname(path));
    const writer = new TranscriptIndex(path);
    index = writer;
    const watermarks = new Map<string, number>();
    const rows = writer.db
      .query<{ key: string; value: string }, [string, string]>(
        "SELECT key, value FROM meta WHERE key LIKE ?1 OR key = ?2"
      )
      .all(`${WATERMARK}%`, CODEX_WATERMARK);
    for (const row of rows) {
      watermarks.set(row.key, Number(row.value));
    }
    ops = writeOps(writer, watermarks);
    // An index made before its prefix index builds it beside the old one,
    // between this writer's syncs (fts5.ts `rebuildFts`); one stopped here
    // goes on the next time a writer opens the index.
    writer.rebuildFts().catch((error: unknown) => {
      console.warn(
        `[search] transcript index: its prefix index build stopped (${failure(error).message}); it goes on when the index next opens`
      );
    });
  } else {
    const reader = new TranscriptIndex(path, { readonly: true });
    index = reader;
    ops = readOps(reader);
  }
  process.on("message", async (ask: SearchAsk) => {
    try {
      const running = runOp(ops, ask.op, ask.arg, (told) =>
        say({ id: ask.id, kind: "told", value: told })
      );
      if (!running) {
        throw new Error(`the ${role} search process is not asked ${ask.op}`);
      }
      const value = await running;
      say({ id: ask.id, kind: "answer", value });
    } catch (error) {
      say({ id: ask.id, kind: "failed", ...failure(error) });
    }
  });
  say({ kind: "ready", through: Number(index.meta(INDEXED_THROUGH) ?? 0) });
};

// The agent's channel closed (it ended, or let this process go): nothing is
// left to answer.
process.on("disconnect", () => process.exit(0));
setInterval(() => say({ kind: "beat" }), BEAT_MS);
serve().catch((error: unknown) => {
  say({ kind: "unopened", ...failure(error) });
  // Ended once the line has gone out; the agent fails what waits with it.
  setTimeout(() => process.exit(1), BEAT_MS);
});
