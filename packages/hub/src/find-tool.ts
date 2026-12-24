/**
 * `find`: the dashboard's Finder (find.ts) as every session's tool, so an
 * agent looking for anything a person or agent said or made searches it the
 * way the person does, through the same engine, in one call; it never greps
 * transcript files or queries the database for text. The words, kinds and
 * `by` are the engine's own; `project`, `machine`, `since` and `before`
 * narrow the same ranking (find.ts `FindWhere`) before it pages; `before` is
 * past.dev's `queryTimestamp`, evidence at or before that day. With no words,
 * a filter lists: `by` lists that author's words, one hit per thing said,
 * newest first (find.ts `listing`), paged by a cursor that names the last one
 * read, so the next page is asked from before it; any other filter lists what
 * matches it, newest moved first. A query is needed only when nothing narrows
 * the set. `around` reads a hit's neighbouring turns
 * from its machine's transcript index (agent search/index.ts `turns`), so
 * reading a hit needs no second tool. The index, never the
 * session's stored transcript: compaction and account moves drop turns from
 * there, and a hit find found must show its words.
 *
 * What it answers follows the tool-design rules the owner pointed at
 * (designing-skills-and-tools, tool-design-patterns.md): a default page
 * ("Set sensible defaults"), `has_more`/`next_cursor` and a steering line
 * when cut ("Showing 20 of 347 results. Narrow with …"), `response_format`
 * ("Expose a `response_format` enum for agent-controlled verbosity"), names
 * beside ids ("return both the human-readable name and the technical ID"),
 * every answer bounded under Claude Code's 25,000-token cap, and refusals
 * that name what was wrong and give one correct call.
 *
 * It searches everything (the owner's pick, 2026-10-22): what was said,
 * thought and called, and what tools returned, in every session
 * (`toolOutput`, the index's `output` column, jsonl-parser fts5.ts); a hit in
 * a tool's output is the agent's words, its excerpt cut from that output.
 *
 * Every text it answers an agent with (a hit's title, excerpts, purpose and
 * report; every turn, detailed or `around`) passes the secret filter
 * (secret-filter.ts) before it is cut to length, so a password a person
 * typed into a chat comes back `[redacted]`. The filter reads the words find
 * answers from, as indexed: a moment's excerpt is cut from the words around
 * its snippet (its `context`, a thousand characters either side) once the
 * filter has read them, since the word that tells a password ("my sudo
 * password is …") may stand outside the snippet's few; a moment that comes
 * without them is masked harder, every password-shaped word cut
 * (`outOfSentenceRanges`), never withheld. A session the person purged
 * (its transcript deleted) is no hit: the engine leaves it out of every
 * find (find.ts `purgedOut`), though a machine's index still holds its
 * words.
 *
 * `sql` asks the same indexes by their structure (tsk-644, approved
 * 2026-12-03, ask_c50daec3): one SELECT run on every machine the call
 * reaches, over views that hold each record's structure and none of its
 * words (jsonl-parser log-query.ts), each machine's rows under its name,
 * unmerged; `describe` lists the views and what each machine holds. The
 * statement is checked here first on the shape database, so one every
 * machine would refuse is refused once. Each machine's views hold only the
 * sessions of a scope the engine sends with it (views/find-engine.ts
 * `scopeOn`): none find leaves out, a delegate's own project unless it
 * names one, so a purged session is in no row, count or match. Every text
 * cell, and every row's words (a row that selects `ref`), passes the secret
 * filter before it is cut.
 */

import { createHash } from "node:crypto";
import {
  centreOf,
  FIND_KINDS,
  type FindMoment,
  type FindResult,
  LOG_QUERY_LIMIT_MS,
  type MomentAuthor,
  refMarkOf,
  refOf,
  sessionKey,
  type TranscriptTurn,
  type TranscriptTurns,
  type TranscriptTurnsQuery,
} from "@cawco/core/find";
import {
  excerptWindow,
  type MarkedText,
  marksOf,
  withWords,
  wordsOf,
} from "@cawco/core/find-match";
import {
  answerShare,
  shareOut,
  TOOL_ANSWER_CHARS,
} from "@cawco/core/prompt-budget";
import type { InstanceRow } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import { DAY_MS } from "@cawco/core/time";
import { searchWords } from "@cawco/core/words/search";
import {
  checkShape,
  LOG_TABLES,
  type LogCell,
  type LogHeld,
  LogRefused,
  type LogWords,
} from "@cawco/jsonl-parser/log-query";
import { ElysiaStatus, problem } from "elysia";
import { z } from "zod";
import { decodeCursor, type Find } from "./find";
import { byId, handleId, isHandle, mentioned } from "./handles";
import { boardTitle } from "./labels";
import { defineTool } from "./mcp-tool";
import { findWords } from "./presenters/find";
import type { AnyProblem } from "./refusal";
import { roleOf } from "./roles";
import {
  outOfSentenceRanges,
  REDACTED_SECRET,
  redactRanges,
  redactSecrets,
  secretRanges,
} from "./secret-filter";
import type {
  FindPage,
  HeldMoment,
  LogMachine,
  LogPage,
} from "./views/find-engine";
import { cursorAt } from "./views/pages";

export const FIND_TOOL = "find";

// @limit measured: a page; the next page's cursor rides the answer. ANSWER_MAX_CHARS (61,250) over MAX_LIMIT (50) is 1,225 characters a hit; 10 hits of that size are 12,250 characters, about 3,000 tokens at 4 a character, under the 10,000 tokens past which Claude Code warns of a tool's answer (https://code.claude.com/docs/en/mcp)
const DEFAULT_LIMIT = 10;
// @limit measured: a page; the next page's cursor rides the answer. 50 hits of 1,225 characters fill ANSWER_MAX_CHARS (61,250), and a concise hit is a title of at most 120 characters, an excerpt of at most 200 and its id, place and ref; a longer hit moves to the next page
const MAX_LIMIT = 50;
/**
 * What a concise hit holds, dealt out of its share of an answer: a title, an
 * excerpt (the matched words with their sentence), and its id, place and ref.
 */
const HIT_SHARES = shareOut(Math.floor(TOOL_ANSWER_CHARS / MAX_LIMIT), {
  title: 120,
  excerpt: 200,
  rest: 880,
});
/** An excerpt's most characters. */
const EXCERPT_MAX = HIT_SHARES.excerpt;
/** A hit's title, cut. */
const TITLE_MAX = HIT_SHARES.title;
/** Turns each side of `around`, and each turn's characters, by format. */
const AROUND = {
  concise: { side: 2, chars: 500 },
  detailed: { side: 5, chars: 2000 },
} as const;
/** A detailed hit's turn either side of its best moment, cut to this. */
const NEIGHBOUR_CHARS = 300;
/**
 * The most characters (code points, as its machine's index counts them) of
 * the turn `around` centres on that one answer holds: the centre comes
 * whole, a page at a time, its line breaks kept, so a delegate's long report
 * reads back as it was written. A longer turn goes on at `next_cursor`.
 */
// @limit measured: a page; next_cursor rides the answer. Half of TOOL_ANSWER_CHARS (61,250) is 30,625; the detailed form's ten neighbours of 2,000 characters and their refs take about 22,000, and the rest is room for JSON's escapes of the centre's line breaks and quotes
const CENTRE_PAGE = answerShare(30_000);
/**
 * How far back from a page's end its cut looks for a space outside any
 * secret, and how far past the page its machine reads, so the secret filter
 * sees a secret that runs across the cut whole.
 */
const PAGE_MARGIN = 2000;
/**
 * How far behind a whole index may be before find says how far it has come:
 * a search brings it up to date first, so past this its sync ran long, or
 * its machine has not finished one since it started.
 */
const STALE_MS = 5 * 60_000;
/** The most characters one answer holds: what Claude Code passes on of a tool's answer. */
const ANSWER_MAX_CHARS = TOOL_ANSWER_CHARS;

const BY = ["person", "agent", "report"] as const;
type By = (typeof BY)[number];
/** The engine's word for each `by` (find.ts `AUTHOR_OF`): `person` is its `me`. */
const AUTHOR: Record<By, MomentAuthor> = {
  person: "owner",
  agent: "agent",
  report: "report",
};
/** Who said a moment, in the agent's words. */
const WHO: Record<MomentAuthor, string> = {
  owner: "person",
  agent: "agent",
  report: "report",
  injected: "handed in",
};

const DAY = /^\d{4}-\d{2}-\d{2}$/u;
/** A space a page of a turn may be cut after. */
const SPACE = /^\s$/u;
const SPACES = /\s+/gu;

/** Rows a statement's page holds of each machine by default, and at most. */
// @limit measured: a page; next_cursor rides the answer, and a row past ANSWER_MAX_CHARS (61,250) moves to the next page. An aggregate's row is a few short cells; a row that selects ref carries its words cut to 200 characters concise, so 50 of them are about 17,000 characters a machine
const LOG_LIMIT = 50;
/** A statement's text cell (a name, a path, an id), cut to this, by format. */
const CELL_CHARS = { concise: 500, detailed: 2000 } as const;
/** A row's record's words, cut to this, by format: a hit's excerpt, `around`'s detailed turn. */
const ROW_WORDS = {
  concise: EXCERPT_MAX,
  detailed: AROUND.detailed.chars,
} as const;
/** The column a row's record's words arrive in, after the statement's own. */
const WORDS_COLUMN = "words";
/** A statement that works, as a refusal gives it. */
const SQL_EXAMPLE =
  '{"sql": "SELECT c.tool, count(*) AS calls FROM calls c JOIN events e ON e.id = c.id GROUP BY c.tool ORDER BY calls DESC", "since": "2026-12-01"}';
/** Words and structure together, as a refusal of a words column gives it. */
const WORDS_EXAMPLE =
  '{"query": "prc_v2", "sql": "SELECT e.ref, e.ts, e.tools FROM matched m JOIN events e ON e.id = m.id ORDER BY m.score DESC"}';
const DESCRIBE_EXAMPLE = '{"describe": true}';
/** SQLite's refusal of a column of words: none of the views holds one. */
const WORDS_COLUMN_REFUSED =
  /no such column: (?:\w+\.)?(?:text|thinking|output|words|content|snippet)\b/iu;

const EXAMPLE = '{"query": "caching the bun install"}';
/** A listing that works, as a refusal gives it. */
const LISTING_EXAMPLE = '{"by": "person", "since": "2026-10-20"}';

/** Where a listing's next page starts: the last thing said that it showed. */
interface ListedAt {
  at: number;
  doc: string;
}

const listedCursor = (last: ListedAt): string =>
  Buffer.from(JSON.stringify(last), "utf8").toString("base64url");

/** A listing's cursor read back, or the refusal; none for its first page. */
const listedFrom = (cursor: string | undefined) => {
  if (!cursor) {
    return;
  }
  try {
    const read = z
      .object({ at: z.number(), doc: z.string() })
      .safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (read.success) {
      const at: ListedAt = read.data;
      return at;
    }
  } catch {
    // Not a listing's cursor: refused below.
  }
  return problem(400, {
    code: "find-listing-cursor-unknown",
    detail: `"${cursor}" is not a cursor a listing gave: pass the next_cursor of the same listing (same by and filters), or none for its newest page. Example: ${LISTING_EXAMPLE}`,
  });
};

/** Newest first; the same instant by record id, highest first: a listing's one order, which its cursor pages through. */
const newerFirst = (a: ListedAt, b: ListedAt): number =>
  b.at - a.at || b.doc.localeCompare(a.doc);

const INPUT = {
  query: z.string().optional().describe("Plain words."),
  kinds: z
    .array(z.enum(FIND_KINDS))
    .optional()
    .describe("Only hits of these kinds; default every kind."),
  project: z
    .string()
    .optional()
    .describe(
      'A name or id; "all" for every project. A delegate searches its own project when left out.'
    ),
  machine: z.string().optional().describe("A name or id: only sessions on it."),
  since: z.string().optional().describe("YYYY-MM-DD."),
  before: z.string().optional().describe("YYYY-MM-DD: nothing later."),
  by: z.enum(BY).optional().describe("Who said them."),
  limit: z
    .number()
    .optional()
    .describe(
      `Default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}; with sql, rows a machine, default ${LOG_LIMIT}.`
    ),
  cursor: z.string().optional().describe("next_cursor."),
  around: z
    .string()
    .optional()
    .describe(
      "A hit's ref or id: that turn whole (a long one in pages, by cursor) and its neighbouring turns; not a search."
    ),
  sql: z
    .string()
    .optional()
    .describe(
      "One SQLite SELECT, run on each machine's transcript records: events(id, ref, conversation, record, project, session, harness, model, role, author, cwd, ts, sidechain, tools, text_chars, thinking_chars, output_chars), calls(id, tool), matched(id, score) for query's words. Rows, ORDER BY and aggregates are per machine. A row that selects ref brings that record's words. Narrowed by project, machine, since, before and by."
    ),
  describe: z
    .literal(true)
    .optional()
    .describe(
      "The sql tables' columns, the values each machine holds, and statements that work."
    ),
};
const SCHEMA = z.object(INPUT);
export type FindInput = z.infer<typeof SCHEMA> & {
  response_format?: "concise" | "detailed";
};

const DESCRIPTION =
  "Everything said or made across the fleet, unlanded work included, and what tools returned in any session, best first, each hit dated with an excerpt; with sql, transcripts by their structure: which tools ran, by which model, in what order, how often. Use it before reading transcripts, files or the database for what was said, made or done.";

export interface FindToolDeps {
  find: Find;
  /** A conversation's turns from its machine's transcript index (`transcriptTurns`), or why its machine gave none; let go on the machine once `signal`, its asker's, aborts. */
  indexedTurns: (
    machineId: string,
    query: TranscriptTurnsQuery,
    signal: AbortSignal
  ) => Promise<TranscriptTurns | { error: string }>;
  /** A session the hub holds, by id. */
  instance: (id: string) => InstanceRow | undefined;
  /** The sessions whose id begins with `prefix`: a handle `around` was given. */
  instancesByPrefix: (prefix: string) => InstanceRow[];
  /** The machines, by id and name. */
  machines: () => { id: string; name: string }[];
  /** The projects, by id and name. */
  projects: () => { id: string; name: string }[];
  /** Every session the person purged, by find-index.ts `sessionKey`: what `around` never reads. */
  purged: () => ReadonlySet<string>;
  /** Every harness session id a held session went by, its current one first. */
  sessionIds: (instanceId: string) => string[];
}

/** One turn of a conversation, as an answer shows it. */
interface Turn {
  here?: true;
  ref: string;
  text: string;
  when: string | null;
  who: string;
}

/** `text` on one line, cut to `max` characters, marked when cut. */
const clip = (text: string, max: number): string => {
  const line = text.replace(SPACES, " ").trim();
  return line.length > max ? `${whole(line, 0, max - 1)}…` : line;
};

/**
 * `line` from `from` to `to`, a {@link REDACTED_SECRET} either cut crosses
 * kept whole: cut, "[redact…" reads as words of the turn, not as a secret
 * taken out.
 */
const whole = (line: string, from: number, to: number): string => {
  const grow = (at: number, start: boolean) => {
    const mark = line.lastIndexOf(REDACTED_SECRET, at - 1);
    return mark >= 0 && mark + REDACTED_SECRET.length > at
      ? mark + (start ? 0 : REDACTED_SECRET.length)
      : at;
  };
  return line.slice(grow(from, true), grow(to, false));
};

/** An excerpt cut to {@link EXCERPT_MAX}, around its first marked match. */
const excerptOf = (text: string): string => {
  const line = text.replace(SPACES, " ").trim();
  if (line.length <= EXCERPT_MAX) {
    return line;
  }
  const at = Math.max(0, line.indexOf("「"));
  const from = Math.max(0, Math.min(at - 60, line.length - EXCERPT_MAX));
  const to = from + EXCERPT_MAX - 2;
  return `${from > 0 ? "…" : ""}${whole(line, from, to)}${to < line.length ? "…" : ""}`;
};

/** A time as the answer says it: the minute, in UTC. */
const whenOf = (ms: number | null | undefined): string | null =>
  ms ? `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")}Z` : null;

const named = (thing: { id: string; name?: string; title?: string }) =>
  `${thing.name ?? thing.title} (${thing.id})`;

/** Where a hit is, in words with ids: its project, the session that made it, its machine. */
const whereOf = (result: FindResult): string => {
  const parts: string[] = [];
  if (result.project && result.kind !== "project") {
    parts.push(`project ${named(result.project)}`);
  }
  switch (result.kind) {
    case "conversation":
      parts.push(`on ${result.machine.name}`);
      if (result.harness) {
        parts.push(result.harness);
      }
      break;
    case "artifact":
    case "decision":
      parts.push(`made in session ${named(result.conversation)}`);
      break;
    case "commit":
    case "file":
      parts.push(
        `made in session ${named(result.conversation)}`,
        `branch ${result.branch}${result.landed ? ", landed" : ""}`
      );
      break;
    case "task":
      parts.push(`stage ${result.stage}`);
      break;
    case "machine":
      parts.push(result.online ? "online" : "offline");
      break;
    case "project":
    case "routine":
      break;
  }
  return parts.join(" · ");
};

/** What a hit with no matched moment shows as its excerpt: what it was for, or its last word. */
const summaryOf = (result: FindResult): string | null => {
  switch (result.kind) {
    case "conversation":
      return result.lastReport?.headline ?? result.purpose;
    case "commit":
    case "file":
      return result.what;
    case "routine":
      return result.lastOutcome;
    case "artifact":
    case "decision":
    case "machine":
    case "project":
    case "task":
      return null;
  }
};

const momentsOf = (result: FindResult): FindMoment[] =>
  result.kind === "conversation" ? result.moments : [];

/** A moment as a detailed hit lists it. */
const momentLine = (result: FindResult, moment: FindMoment) => ({
  ref: refOf(result.id, moment.docId, moment.at),
  when: whenOf(moment.at),
  who: WHO[moment.author],
  excerpt: moment.excerpt,
});

/** What a detailed hit adds: its live state and what it is for. */
const detailOf = (result: FindResult) => {
  switch (result.kind) {
    case "conversation":
      return {
        state: result.state,
        role: result.role,
        ...(result.handle ? { handle: result.handle } : {}),
        ...(result.purpose ? { purpose: clip(result.purpose, 300) } : {}),
        ...(result.lastReport
          ? {
              report: `${result.lastReport.outcome ?? "reported"}: ${clip(result.lastReport.headline, 300)}`,
            }
          : {}),
        ...(result.parent ? { parent: named(result.parent) } : {}),
        ...(result.task ? { task: named(result.task) } : {}),
      };
    case "task":
      return {
        stage: result.stage,
        todos: `${result.todos.done}/${result.todos.total}`,
      };
    case "artifact":
    case "decision":
      return {
        artifact: result.artifactKind,
        revision: result.revision,
        seen: result.seen,
        ...(result.picksToMake ? { picks_to_make: true } : {}),
      };
    case "routine":
      return {
        enabled: result.enabled,
        next_run: whenOf(result.nextRun),
      };
    case "commit":
    case "file":
    case "machine":
    case "project":
      return {};
  }
};

/** Turns read around a centre, and whether the conversation goes on either side. */
interface TurnsRead {
  /** The centre's place among `turns` and its record as its machine gave it, for its page to be cut from. */
  centre?: { index: number; record: TranscriptTurn };
  earlier: boolean;
  later: boolean;
  /** Where the centre's words go on past the page `turns` holds. */
  next?: CentreFrom;
  turns: Turn[];
}

/** Why there are no turns to read, as the refusal says it. */
interface NoTurns {
  why: string;
}

/** Who an indexed record's words are, in the agent's words: a record of what tools answered alone is the tool's. */
const indexedWho = (turn: TranscriptTurn): string => {
  if (
    !(turn.text.trim() || turn.tools) &&
    turn.output &&
    turn.role === "user"
  ) {
    return "tool";
  }
  return WHO[turn.author];
};

/** A record's column of words that a turn shows. */
type WordsColumn = "output" | "text" | "thinking";
const WORDS_COLUMNS = ["output", "text", "thinking"] as const;
/** The words a turn's column is shown after: what was said, after none. */
const COLUMN_LABEL: Record<WordsColumn, string> = {
  text: "",
  output: "[tool output] ",
  thinking: "[thought] ",
};

/** What a turn shows of a record: one of its columns of words, after a word naming it, or the line of the tools it called. */
type Shown = { column: WordsColumn; label: string } | { line: string };

/**
 * What an indexed record shows as a turn: what was said, else the tools it
 * called; at the centre (`here`), what a tool answered or what was thought
 * too, the words a moment may have matched in. Null for no words.
 */
const shownOf = (
  turn: Pick<TranscriptTurn, "output" | "text" | "thinking" | "tools">,
  here: boolean
): Shown | null => {
  if (turn.text.trim()) {
    return { column: "text", label: COLUMN_LABEL.text };
  }
  if (turn.tools) {
    return { line: `[called ${turn.tools.split(" ").join(", ")}]` };
  }
  if (!here) {
    return null;
  }
  if (turn.output) {
    return { column: "output", label: COLUMN_LABEL.output };
  }
  return turn.thinking
    ? { column: "thinking", label: COLUMN_LABEL.thinking }
    : null;
};

/** An indexed record's words as a turn shows them ({@link shownOf}); null for no words. */
const indexedText = (
  turn: Pick<TranscriptTurn, "output" | "text" | "thinking" | "tools">,
  here: boolean
): string | null => {
  const shown = shownOf(turn, here);
  if (!shown) {
    return null;
  }
  return "line" in shown
    ? shown.line
    : `${shown.label}${turn[shown.column] ?? ""}`;
};

/** Where the words of the turn `around` centres on go on: its column, from this code point. */
interface CentreFrom {
  column: WordsColumn;
  from: number;
}

/** What `around` tells of what it left out: the ▶ turn's words past its page, and turns either side. */
const aroundNote = (read: TurnsRead): string =>
  [
    read.next &&
      `The ▶ turn goes on past character ${read.next.from}: pass its ref as around with next_cursor as cursor.`,
    (read.earlier || read.later) &&
      `More ${[read.earlier && "before", read.later && "after"].filter(Boolean).join(" and ")}: pass the first or last turn's ref as around.`,
  ]
    .filter(Boolean)
    .join(" ");

/**
 * The page of its centre `around` reads, from its cursor (none: the turn's
 * start), and its turns either side and their characters: a page past the
 * first is the centre's words alone. Or the refusal of a cursor that is no
 * centre's.
 */
const aroundPage = (
  ref: string,
  cursor: string | undefined,
  format: "concise" | "detailed"
) => {
  const page = cursor === undefined ? { from: 0 } : centreFromCursor(cursor);
  if (!page) {
    return problem(400, {
      code: "find-around-cursor-unknown",
      detail: `"${cursor}" is not a next_cursor of around: pass the one its answer gave, with the ▶ turn's ref as around, or none for the turn's start. Example: {"around": "${ref}"}`,
    });
  }
  const { side, chars } = AROUND[format];
  return { page, side: page.from > 0 ? 0 : side, chars };
};

/** A centre's next page as `around`'s next_cursor carries it. */
const centreCursor = (next: CentreFrom): string =>
  Buffer.from(JSON.stringify(next)).toString("base64url");

/** `around`'s cursor read back as where its centre goes on; null for what is none. */
const centreFromCursor = (cursor: string): CentreFrom | null => {
  try {
    const read: unknown = JSON.parse(
      Buffer.from(cursor, "base64url").toString()
    );
    if (
      typeof read === "object" &&
      read !== null &&
      "column" in read &&
      "from" in read &&
      WORDS_COLUMNS.some((column) => column === read.column) &&
      Number.isSafeInteger(read.from) &&
      Number(read.from) > 0
    ) {
      return { column: read.column as WordsColumn, from: Number(read.from) };
    }
  } catch {
    // Not a centre's cursor: null below.
  }
  return null;
};

/**
 * One page of a centre's words, `raw` (its column from code point `from`,
 * read {@link PAGE_MARGIN} past the page), of `length` code points in all
 * (none from a machine that reads no pages: what came is all of it): at most
 * {@link CENTRE_PAGE} of them, cut at a space outside any secret, each
 * secret in it redacted; and where the words go on past it.
 */
const centrePage = async (
  raw: string,
  from: number,
  length: number | undefined
): Promise<{ next?: number; text: string }> => {
  const ranges = await secretRanges(raw);
  const points = Array.from(raw);
  if (
    points.length <= CENTRE_PAGE &&
    (length === undefined || from + points.length >= length)
  ) {
    return { text: redactRanges(raw, ranges) };
  }
  const inside = (unit: number) =>
    ranges.find(([start, end]) => start < unit && unit < end);
  // The page's end in code points and in the string's own units.
  let cut = Math.min(CENTRE_PAGE, points.length);
  let at = points.slice(0, cut).join("").length;
  for (let back = cut, units = at; back > cut - PAGE_MARGIN && back > 0;) {
    const point = points[back - 1] ?? "";
    if (SPACE.test(point) && !inside(units)) {
      cut = back;
      at = units;
      break;
    }
    back -= 1;
    units -= point.length;
  }
  // No space near the end: the cut is moved out of the secret it falls in.
  const secret = inside(at);
  if (secret) {
    at = secret[0] > 0 ? secret[0] : secret[1];
    cut = Array.from(raw.slice(0, at)).length;
  }
  return {
    text: redactRanges(
      raw.slice(0, at),
      ranges.filter(([, end]) => end <= at)
    ),
    next: from + cut,
  };
};

/** A machine's answer to a turns read as the turns of conversation `id`, or why there are none. */
const fromIndex = (
  read: TranscriptTurns | { error: string },
  id: string
): TurnsRead | NoTurns => {
  if ("error" in read) {
    return { why: `its machine could not read its turns: ${read.error}` };
  }
  if ("missing" in read) {
    return { why: read.missing };
  }
  let centre: TurnsRead["centre"];
  const turns: Turn[] = [];
  for (const [index, turn] of read.turns.entries()) {
    const here = index === read.centre;
    const text = indexedText(turn, here);
    if (!text?.trim()) {
      continue;
    }
    if (here) {
      centre = { index: turns.length, record: turn };
    }
    const at = turn.timestamp ? Date.parse(turn.timestamp) || null : null;
    turns.push({
      who: indexedWho(turn),
      when: whenOf(at),
      text,
      ref: refOf(id, turn.docId, at),
      ...(here ? { here: true as const } : {}),
    });
  }
  return {
    turns,
    ...(centre ? { centre } : {}),
    earlier: read.earlier,
    later: read.later,
  };
};

/** Where `around` reads from: a record (and when it was said), or none for the latest; with `page`, that page of its words ({@link pageOf}). */
interface Centre {
  at?: number;
  docId?: string;
  page?: { column?: WordsColumn; from: number };
}

/** A conversation as its machine's index is asked for its turns: its hit id, its machine, every harness session id it went by. */
interface Conversation {
  id: string;
  machineId: string;
  sessions: string[];
}

/** A turn's time (`when`, the minute in UTC) as ms epoch; null for none. */
const turnAt = (turn: Turn): number | null =>
  turn.when ? Date.parse(turn.when.replace(" ", "T")) : null;

/**
 * The page of the centre `record`'s words that `page` asks: the column a
 * cursor names from its code point, or the one {@link shownOf} shows from
 * its start; and where they go on past it. Null when nothing of it stands
 * there; `unserved`, where its machine's words started, when its machine
 * served another page.
 */
const pageOf = async (
  record: TranscriptTurn,
  page: { column?: WordsColumn; from: number }
): Promise<
  { next?: CentreFrom; text: string } | { unserved: number } | null
> => {
  const shown = page.column
    ? { column: page.column, label: COLUMN_LABEL[page.column] }
    : shownOf(record, true);
  if (!shown) {
    return null;
  }
  if ("line" in shown) {
    return { text: shown.line };
  }
  // A page its machine did not serve as asked (one that reads no pages
  // serves the first, with no page) is shown as it came, its length
  // unknown, so no cursor repeats it.
  const served = record.page?.from === page.from ? record.page : undefined;
  if (page.from > 0 && !served) {
    return { unserved: record.page?.from ?? 0 };
  }
  const raw = record[shown.column] ?? "";
  if (page.from > 0 && !raw) {
    return null;
  }
  const { text, next } = await centrePage(
    raw,
    page.from,
    served?.lengths[shown.column]
  );
  return {
    text: `${shown.label}${text}`,
    ...(next === undefined
      ? {}
      : { next: { column: shown.column, from: next } }),
  };
};

/**
 * Turns as an agent reads them: each turn's words through the secret
 * filter, then cut to `chars`; with `page`, the centre's the page it asks
 * ({@link pageOf}), its line breaks kept; with `before` (ms epoch), only the
 * turns said by then.
 */
const told = async (
  read: TurnsRead | NoTurns,
  chars: number,
  before?: number,
  page?: { column?: WordsColumn; from: number }
): Promise<TurnsRead | NoTurns> => {
  if ("why" in read) {
    return read;
  }
  const centre =
    page && read.centre ? await pageOf(read.centre.record, page) : undefined;
  if (centre && "unserved" in centre) {
    return {
      why: `its machine served the turn from character ${centre.unserved}, not ${page?.from}: it reads no pages; read the turn from its start, without cursor`,
    };
  }
  if (page && page.from > 0 && !centre) {
    return { why: `its turn has no words from character ${page.from} on` };
  }
  const turns = await Promise.all(
    read.turns.map(async (turn, index) =>
      centre && index === read.centre?.index
        ? { ...turn, text: centre.text }
        : { ...turn, text: clip(await redactSecrets(turn.text), chars) }
    )
  );
  return {
    turns: turns.filter((turn) => {
      const at = turnAt(turn);
      return before === undefined || (at !== null && at <= before);
    }),
    earlier: read.earlier,
    later: read.later,
    ...(centre?.next ? { next: centre.next } : {}),
  };
};

/** A string field's words through the secret filter; none stays none. */
async function redacted(value: string): Promise<string>;
async function redacted(value: string | null): Promise<string | null>;
async function redacted(value: string | null): Promise<string | null> {
  return typeof value === "string" ? await redactSecrets(value) : value;
}

/**
 * A moment's words rendered from `from` to `to` of `marked`: each secret
 * (`secrets`, ranges in its unmarked words) as {@link REDACTED_SECRET} and
 * whole, each matched token outside one between 「 and 」, on one line.
 */
const rendered = (
  marked: MarkedText,
  secrets: [number, number][],
  window: { from: number; to: number }
): string => {
  // A secret either edge would cut is taken whole, as REDACTED_SECRET.
  let { from, to } = window;
  for (const [start, end] of secrets) {
    if (start < from && end > from) {
      from = start;
    }
    if (start < to && end > to) {
      to = end;
    }
  }
  const { plain } = marked;
  let out = "";
  let at = from;
  const marks = marked.marks.filter(
    (mark) =>
      mark.from >= from &&
      mark.to <= to &&
      !secrets.some(([start, end]) => mark.from < end && mark.to > start)
  );
  const cuts = [
    ...secrets
      .filter(([start, end]) => start < to && end > from)
      .map(([start, end]) => ({ start, end, text: REDACTED_SECRET })),
    ...marks.map((mark) => ({
      start: mark.from,
      end: mark.to,
      text: `「${plain.slice(mark.from, mark.to)}」`,
    })),
  ].toSorted((a, b) => a.start - b.start);
  for (const cut of cuts) {
    out += plain.slice(at, cut.start) + cut.text;
    at = cut.end;
  }
  out += plain.slice(at, to);
  const line = out.replace(SPACES, " ").trim();
  return `${from > 0 ? "…" : ""}${line}${to < plain.length ? "…" : ""}`;
};

/**
 * A moment as an agent reads it: its excerpt the window of its words around
 * its best match of the query's `words` (core find-match.ts
 * `excerptWindow`: the most of the query's telling words, the phrase above
 * all, never a stop word alone), its matched tokens marked whole. The words
 * are the moment's `context` as its machine's index marked them (by its own
 * tokenizer), every query word it did not mark marked here, whole words
 * only (`withWords`: a kind word, a short last word),
 * read by the secret filter first; a moment that came without
 * them is its snippet, masked harder (`outOfSentenceRanges`: every
 * password-shaped word cut). The words around it go no further.
 */
const shownMoment = async (
  moment: HeldMoment,
  words: readonly string[]
): Promise<FindMoment> => {
  const { context, ...shown } = moment;
  return {
    ...shown,
    excerpt: await excerptAround(
      context ?? moment.excerpt,
      context !== undefined,
      words,
      EXCERPT_MAX
    ),
  };
};

/**
 * Words cut to `max` around their best match of `words`, as a moment's
 * excerpt is ({@link shownMoment}): `text` marked by its machine's index
 * (「 」), every query word it did not mark marked here, read by the secret
 * filter first; words read without their sentences (`inSentences` false) masked
 * harder.
 */
const excerptAround = async (
  text: string,
  inSentences: boolean,
  words: readonly string[],
  max: number
): Promise<string> => {
  const marked = withWords(marksOf(text), words);
  const secrets = inSentences
    ? await secretRanges(marked.plain)
    : await outOfSentenceRanges(marked.plain);
  return rendered(marked, secrets, excerptWindow(marked, words, max));
};

/** A name, id, handle or link among `things`, or the refusal listing them with one call that works. */
const pick = (
  what: "project" | "machine",
  asked: string,
  things: { id: string; name: string }[],
  example: string
) => {
  const ided = byId(asked, things, (thing) => thing.id);
  const wanted = mentioned(asked);
  const found =
    ided.length === 1
      ? ided[0]
      : things.find((thing) => thing.name.toLowerCase() === wanted);
  if (found) {
    return found.id;
  }
  return problem(404, {
    code: `find-${what}-unknown`,
    detail: `${what} "${asked}" is no ${what} of this fleet. ${what === "project" ? "Projects" : "Machines"}: ${things.map((thing) => thing.name).join(", ") || "none"}. Example: ${example}`,
  });
};

/** One call that works, with `field` set to `value`, for a refusal to give. */
const exampleWith = (input: FindInput, field: string, value: string) =>
  `{"query": "${clip(input.query ?? "deploy", 40)}", "${field}": "${value}"}`;

/** A day field (`since`, `before`) read as its day's first ms epoch, or the refusal. */
const dayOf = (input: FindInput, field: "since" | "before") => {
  const day = input[field];
  if (day === undefined) {
    return;
  }
  const at = DAY.test(day) ? Date.parse(`${day}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(at)) {
    return problem(400, {
      code: "find-day-unread",
      detail: `${field} is "${day}": give a day as YYYY-MM-DD. Example: ${exampleWith(input, field, "2026-10-01")}`,
    });
  }
  return at;
};

/**
 * The machines that did not answer, or answered short, in words: one
 * catching up says how far it has come, and one whose index is whole but
 * behind ({@link STALE_MS}) says up to when it is.
 */
const unsearchedOf = (coverage: FindPage["coverage"], now: number): string[] =>
  coverage.asked
    ? coverage.machines.flatMap((machine) => {
        if (!machine.answered) {
          return [
            `${machine.name}: ${machine.reason ?? "did not answer in time"}`,
          ];
        }
        const through = whenOf(machine.indexedThrough);
        const unread =
          machine.unreadTranscripts > 0
            ? [
                searchWords.unreadTranscripts(
                  machine.unreadTranscripts,
                  machine.name
                ),
              ]
            : [];
        if (machine.indexing) {
          return [
            ...unread,
            `${machine.name}: catching up, ${through ? `indexed through ${through}` : "nothing indexed yet"}, so its part may be short`,
          ];
        }
        return through &&
          machine.indexedThrough !== null &&
          now - machine.indexedThrough > STALE_MS
          ? [...unread, `${machine.name}: indexed through ${through}`]
          : unread;
      })
    : [];

/** One hit, concise: what it is, where, when, the words that matched, its id and its moment's ref. */
const hitOf = (result: FindResult) => {
  const [best] = momentsOf(result);
  // A moment's excerpt is cut already, at its best match (shownMoment).
  const summary = best ? null : summaryOf(result);
  return {
    kind: result.kind,
    title: clip(result.title, TITLE_MAX),
    where: whereOf(result),
    when: whenOf(best?.at ?? result.lastActivity),
    ...(best ? { who: WHO[best.author] } : {}),
    ...(best ? { excerpt: best.excerpt } : {}),
    ...(summary ? { excerpt: excerptOf(summary) } : {}),
    id: result.id,
    ...(best ? { ref: refOf(result.id, best.docId, best.at) } : {}),
  };
};

/** One hit, detailed: its state and what it is for, and every moment when it has several. */
const detailedHitOf = (result: FindResult) => {
  const moments = momentsOf(result);
  return {
    ...hitOf(result),
    ...detailOf(result),
    ...(moments.length > 1
      ? { moments: moments.map((moment) => momentLine(result, moment)) }
      : {}),
  };
};

/** The hits that fit {@link ANSWER_MAX_CHARS}: past it, a hit goes to the next page. */
const bounded = <T>(hits: T[]): T[] => {
  const kept = [...hits];
  while (
    kept.length > 1 &&
    JSON.stringify(kept).length > ANSWER_MAX_CHARS - 1000
  ) {
    kept.pop();
  }
  return kept;
};

/** What a search answers past its hits: the steering line when cut, or why nothing came. */
const noteOf = (
  shown: { end: number; offset: number; total: number },
  scoped: { name: string } | undefined
): string | undefined => {
  if (shown.end < shown.total) {
    return `${shown.offset + 1}–${shown.end} of ${shown.total}: narrow with kinds, project or since, or pass next_cursor.`;
  }
  if (shown.total > 0) {
    return;
  }
  return scoped
    ? `Nothing in project ${scoped.name}, this session's own: project "all" searches every project.`
    : "Nothing matched: fewer or other words, or fewer filters.";
};

/** Whether the call names a filter that narrows the set: what lets it list with no words. */
const narrowed = (input: FindInput): boolean =>
  input.by !== undefined ||
  input.since !== undefined ||
  input.before !== undefined ||
  (input.kinds?.length ?? 0) > 0 ||
  input.project !== undefined ||
  input.machine !== undefined;

/**
 * Whether a listing has an older page to ask for: words past this page, or
 * past what the machines read in one listing, with a last hit to ask from.
 */
const pagesOn = (
  pastPage: boolean,
  machinesAtLimit: boolean,
  last: ListedAt | undefined
): last is ListedAt => (pastPage || machinesAtLimit) && last !== undefined;

/** What a listing answers past its hits: how to page on, or why nothing came. */
const listedNote = (
  by: By,
  hasMore: boolean,
  shown: number,
  scoped: { name: string } | undefined
): string | undefined => {
  if (hasMore) {
    return "Newest first: pass next_cursor for what was said before these.";
  }
  if (shown > 0) {
    return;
  }
  return scoped
    ? `Nothing said by the ${by} in project ${scoped.name}, this session's own, in that window: project "all" lists every project.`
    : `Nothing said by the ${by} in that window: widen since or before, or drop a filter.`;
};

/** A search's words and page size, or the refusal with one call that works. */
const checked = (input: FindInput) => {
  const query = input.query?.trim() ?? "";
  if (!(query || narrowed(input))) {
    return problem(400, {
      code: "find-query-empty",
      detail: `query is empty and nothing narrows it: give the words to look for, as typed into the dashboard's Find; or a filter (by, since, before, kinds, project, machine) to list what matches it, newest first; or around with a hit's ref. Example: ${EXAMPLE} or ${LISTING_EXAMPLE}`,
    });
  }
  const limit = Math.trunc(input.limit ?? DEFAULT_LIMIT);
  if (!(limit >= 1 && limit <= MAX_LIMIT)) {
    return problem(400, {
      code: "find-limit-out-of-range",
      detail: `limit is ${input.limit}: give 1 to ${MAX_LIMIT}. Example: {"query": "${clip(query, 40)}", "limit": 20}`,
    });
  }
  return { query, limit };
};

/** The engine's refusal of a cursor it did not give, with one call that works. */
const withExample = (refused: AnyProblem) =>
  problem(400, {
    code: "find-cursor-unknown",
    detail: `${refused.response.detail} Example: ${EXAMPLE}`,
  });

/** How the statement mode reads, as describe says it: one line each. */
const LOG_RULES = [
  "One SELECT a call, in SQLite's dialect with its built-in functions: dates, strings, JSON, window functions, CTEs.",
  "Each machine runs it on its own index: rows, ORDER BY, LIMIT and aggregates are that machine's. Add machines' counts yourself.",
  "The tables hold no words: query's words fill matched, and a row that selects ref brings its record's words, cut; around that ref reads them whole. A word most records hold makes matched slow; add a rarer one.",
  "id, ts and conversation are the fast ways in: ORDER BY id DESC for the newest, a ts range or since for a window, conversation = '<a hit's id>' for one session.",
  `EXPLAIN QUERY PLAN before a statement shows how it runs. A statement runs ${LOG_QUERY_LIMIT_MS / 1000} s at most on a machine.`,
];

/** Statements that work, each a whole call, as describe gives them. */
const LOG_EXAMPLES: { call: Record<string, string>; does: string }[] = [
  {
    does: "Every call of one tool, newest first",
    call: {
      sql: "SELECT e.ts, e.ref FROM calls c JOIN events e ON e.id = c.id WHERE c.tool = 'Bash' ORDER BY e.id DESC",
    },
  },
  {
    does: "What each model called since a day",
    call: {
      sql: "SELECT e.model, c.tool, count(*) AS calls FROM calls c JOIN events e ON e.id = c.id GROUP BY e.model, c.tool ORDER BY calls DESC",
      since: "2026-12-01",
    },
  },
  {
    does: "One session's records from a position on",
    call: {
      sql: "WITH s AS (SELECT ref, role, tools, row_number() OVER (ORDER BY ts, id) AS position FROM events WHERE conversation = '<a hit's id>') SELECT * FROM s WHERE position >= 76 ORDER BY position",
    },
  },
  {
    does: "Tool results that hold some words, with the tool that returned them",
    call: {
      query: "prc_v2",
      sql: "WITH o AS (SELECT id, ref, output_chars, lag(tools) OVER (PARTITION BY session ORDER BY ts, id) AS called FROM events WHERE conversation = '<a hit's id>') SELECT o.ref, o.called FROM o JOIN matched m ON m.id = o.id WHERE o.output_chars > 0 ORDER BY m.score DESC",
    },
  },
  {
    does: "Sessions by last activity",
    call: {
      sql: "SELECT conversation, project, count(*) AS records, max(ts) AS last FROM events GROUP BY conversation ORDER BY last DESC",
    },
  },
];

/** Where a statement's next page starts: each machine with rows left, at its next row, for the statement and filters `of` hashes. */
interface LogCursor {
  at: Record<string, number>;
  of: string;
}

/** What a statement's pages are of: its SQL, words and filters, hashed, so a cursor pages only its own. */
const logOf = (input: FindInput): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        input.sql ?? "",
        input.query ?? "",
        input.project ?? "",
        input.machine ?? "",
        input.since ?? "",
        input.before ?? "",
        input.by ?? "",
        input.limit ?? LOG_LIMIT,
      ])
    )
    .digest("base64url")
    .slice(0, 16);

const logCursor = (cursor: LogCursor): string =>
  Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");

/** A statement's cursor read back, or the refusal; none for its first page. */
const logFrom = (input: FindInput) => {
  const { cursor } = input;
  if (!cursor) {
    return;
  }
  try {
    const read = z
      .object({ at: z.record(z.string(), z.number()), of: z.string() })
      .safeParse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (read.success && read.data.of === logOf(input)) {
      const from: LogCursor = read.data;
      return from;
    }
  } catch {
    // Not a statement's cursor: refused below.
  }
  return problem(400, {
    code: "find-sql-cursor-unknown",
    detail: `"${cursor}" is not a next_cursor of this statement: pass the one its last page gave, with the same sql and filters, or none for its first page. Example: ${SQL_EXAMPLE}`,
  });
};

/** The fields of a search that a statement or describe does not take. */
const SEARCH_ONLY = ["kinds", "around"] as const;
/** The fields describe takes beside project and machine: none of them. */
const NOT_DESCRIBED = [
  "query",
  "since",
  "before",
  "by",
  "limit",
  "cursor",
] as const;

/**
 * A statement's page size, once the call is one of the statement mode
 * alone; or the refusal, with one call that works. The statement is
 * prepared on the shape database first (jsonl-parser log-query.ts
 * `checkShape`), so one any machine would refuse is refused once, here.
 */
const logChecked = (input: FindInput) => {
  if (input.sql !== undefined && input.describe) {
    return problem(400, {
      code: "find-sql-and-describe",
      detail: `Pass sql or describe, one a call. Example: ${DESCRIBE_EXAMPLE}`,
    });
  }
  const searchOnly = SEARCH_ONLY.filter((field) => input[field] !== undefined);
  if (searchOnly.length > 0) {
    return problem(400, {
      code: "find-sql-search-field",
      detail: `${searchOnly.join(" and ")} belong${searchOnly.length === 1 ? "s" : ""} to find's search; sql and describe read transcript records alone. Example: ${SQL_EXAMPLE}`,
    });
  }
  if (input.describe) {
    const extra = NOT_DESCRIBED.filter((field) => input[field] !== undefined);
    return extra.length > 0
      ? problem(400, {
          code: "find-describe-field",
          detail: `describe takes project and machine only, not ${extra.join(", ")}. Example: {"describe": true, "project": "all"}`,
        })
      : { limit: 0 };
  }
  const limit = Math.trunc(input.limit ?? LOG_LIMIT);
  if (!(limit >= 1 && limit <= LOG_LIMIT)) {
    return problem(400, {
      code: "find-limit-out-of-range",
      detail: `limit is ${input.limit}: give 1 to ${LOG_LIMIT} rows a machine. Example: ${SQL_EXAMPLE}`,
    });
  }
  try {
    checkShape(input.sql ?? "");
  } catch (error) {
    if (!(error instanceof LogRefused)) {
      throw error;
    }
    return problem(400, {
      code: "find-sql-refused",
      detail: WORDS_COLUMN_REFUSED.test(error.message)
        ? `sql refused: ${error.message}. The tables hold no words: query's words fill matched, and a row that selects ref brings its record's words. Example: ${WORDS_EXAMPLE}`
        : `sql refused: ${error.message}. sql is one SELECT of events, calls and matched in SQLite's dialect; describe lists their columns. Example: ${SQL_EXAMPLE}`,
    });
  }
  return { limit };
};

/** A row's record's words as an agent reads them ({@link LogWords}): around the query's words when they are there, else what it said, called, got back or thought; through the secret filter before the cut. */
const rowWords = async (
  words: LogWords,
  query: readonly string[],
  max: number
): Promise<string> => {
  if (words.context !== undefined && query.length > 0) {
    return await excerptAround(words.context, true, query, max);
  }
  return clip(await redactSecrets(indexedText(words, true) ?? ""), max);
};

/** A statement's cell as an agent reads it: text through the secret filter, then cut. */
const cellWords = async (cell: LogCell, max: number): Promise<LogCell> =>
  typeof cell === "string" ? clip(await redactSecrets(cell), max) : cell;

/** One machine's rows in a statement's answer. */
interface MachineRows {
  has_more: boolean;
  machine: string;
  /** Its id, for the next page's cursor; the answer names a machine by `machine`. */
  machineId: string;
  /** The row it started at. */
  offset: number;
  rows: LogCell[][];
}

/**
 * The machines' rows that fit {@link ANSWER_MAX_CHARS}: past it, the last
 * row of the machine with the most moves to its next page.
 */
const boundedRows = (machines: MachineRows[]): void => {
  const size = () => JSON.stringify(machines).length;
  while (size() > ANSWER_MAX_CHARS - 2000) {
    const [most] = machines.toSorted((a, b) => b.rows.length - a.rows.length);
    if (!most || most.rows.length <= 1) {
      return;
    }
    most.rows.pop();
    most.has_more = true;
  }
};

export const createFindTool = (deps: FindToolDeps) => {
  /** The project a call narrows to: its own word, else a delegate's own project (`scoped`). */
  const projectScope = (actor: InstanceRow, input: FindInput) => {
    const projects = deps.projects();
    if (input.project === undefined) {
      const { projectId } = actor;
      const own = roleOf(actor) === "delegate" && projectId;
      return own
        ? {
            projectId,
            scoped: projects.find((project) => project.id === projectId),
          }
        : {};
    }
    if (input.project.trim().toLowerCase() === "all") {
      return {};
    }
    const projectId = pick(
      "project",
      input.project,
      projects,
      exampleWith(input, "project", projects[0]?.name ?? "all")
    );
    return projectId instanceof ElysiaStatus ? projectId : { projectId };
  };

  /** The `where` a call narrows to, and the project it was narrowed to unasked. */
  const scopeOf = (actor: InstanceRow, input: FindInput) => {
    const scope = projectScope(actor, input);
    if (scope instanceof ElysiaStatus) {
      return scope;
    }
    const { projectId, scoped } = scope;
    const machines = deps.machines();
    const machineId =
      input.machine === undefined
        ? undefined
        : pick(
            "machine",
            input.machine,
            machines,
            exampleWith(input, "machine", machines[0]?.name ?? "")
          );
    if (machineId instanceof ElysiaStatus) {
      return machineId;
    }
    const since = dayOf(input, "since");
    if (since instanceof ElysiaStatus) {
      return since;
    }
    // Evidence at or before the day: its last millisecond is the last kept.
    const before = dayOf(input, "before");
    if (before instanceof ElysiaStatus) {
      return before;
    }
    return {
      where: {
        ...(projectId ? { projectId } : {}),
        ...(machineId ? { machineId } : {}),
        ...(since === undefined ? {} : { since }),
        ...(before === undefined ? {} : { before: before + DAY_MS - 1 }),
      },
      scoped,
    };
  };

  /**
   * A conversation's turns around its record `centre.docId` (said at
   * `centre.at`), its latest without one, from its machine's index, as an
   * agent reads them ({@link told}).
   */
  const conversationTurns = async (
    signal: AbortSignal,
    conversation: Conversation,
    centre: Centre,
    side: number,
    chars: number,
    before?: number
  ): Promise<TurnsRead | NoTurns> => {
    if (conversation.sessions.length === 0) {
      return { why: `session ${conversation.id} has said nothing yet` };
    }
    const { page } = centre;
    const read = await deps.indexedTurns(
      conversation.machineId,
      {
        sessions: conversation.sessions,
        side,
        ...(centre.docId ? { docId: centre.docId } : {}),
        ...(centre.at ? { at: centre.at } : {}),
        ...(page
          ? { page: { from: page.from, chars: CENTRE_PAGE + PAGE_MARGIN } }
          : {}),
      },
      signal
    );
    return await told(fromIndex(read, conversation.id), chars, before, page);
  };

  /** A conversation hit as its machine's index is asked for its turns: a held session by every harness session id it went by. */
  const conversationOf = (
    result: Extract<FindResult, { kind: "conversation" }>
  ): Conversation => {
    const current = result.sessionId ? [result.sessionId] : [];
    return {
      id: result.id,
      machineId: result.machine.id,
      sessions: result.instanceId
        ? [...new Set([...current, ...deps.sessionIds(result.instanceId)])]
        : current,
    };
  };

  const projectWords = (projectId: string | null | undefined) => {
    const project = deps.projects().find((each) => each.id === projectId);
    return project ? `project ${named(project)}` : null;
  };
  const machineName = (machineId: string) =>
    deps.machines().find((each) => each.id === machineId)?.name;

  /**
   * What `around` reads for an id: a session the hub holds, or a
   * session it never started (`<machine id>:<harness session id>`, as find
   * names one); undefined for anything else. A session the person purged
   * is never read: the hub drops its row with the purge, so its id falls to
   * the second form, while its machine's index holds its words until
   * `forget` runs (PRD §5.4: `purged_sessions` covers that window).
   */
  const targetOf = (id: string, signal: AbortSignal) => {
    const purged = deps.purged();
    const row = deps.instance(id);
    if (row) {
      const held = deps.sessionIds(id);
      const sessions = held.filter(
        (each) => !purged.has(sessionKey(row.machineId, each))
      );
      if (held.length > 0 && sessions.length === 0) {
        return;
      }
      const machine = machineName(row.machineId);
      return {
        header: {
          kind: "conversation",
          id,
          title: boardTitle(row),
          where: [projectWords(row.projectId), machine ? `on ${machine}` : null]
            .filter(Boolean)
            .join(" · "),
        },
        read: (centre: Centre, side: number, chars: number) =>
          conversationTurns(
            signal,
            { id, machineId: row.machineId, sessions },
            centre,
            side,
            chars
          ),
      };
    }
    const [machineId, sessionId, ...rest] = id.split(":");
    if (
      !(machineId && sessionId) ||
      rest.length > 0 ||
      purged.has(sessionKey(machineId, sessionId))
    ) {
      return;
    }
    const machine = machineName(machineId);
    return {
      header: {
        kind: "conversation",
        id,
        title: shortId(sessionId),
        where: machine ? `on ${machine}` : "",
      },
      read: (centre: Centre, side: number, chars: number) =>
        conversationTurns(
          signal,
          { id, machineId, sessions: [sessionId] },
          centre,
          side,
          chars
        ),
    };
  };

  /**
   * The full id a hit's id or handle names, as every tool reads one
   * (handles.ts `byId`: a short id, a `name#` handle, a mention chip): a
   * session's; as given when none or several do.
   */
  const wholeId = (asked: string): string => {
    if (deps.instance(asked) || !isHandle(asked)) {
      return asked;
    }
    const prefix = handleId(asked);
    const [one, ...more] = byId(
      asked,
      deps.instancesByPrefix(prefix).map((row) => row.id),
      (id) => id
    );
    return one && more.length === 0 ? one : asked;
  };

  /**
   * `around`: a hit's ref (its id, a mark, its record) or an id, read as
   * turns. What has the mark and is no ref (its part before the mark names
   * nothing) is a handle, `cockpit#5a167bde` or a mention chip, read whole.
   */
  const around = async (
    ref: string,
    cursor: string | undefined,
    format: "concise" | "detailed",
    signal: AbortSignal
  ) => {
    const asked = aroundPage(ref, cursor, format);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const { page: from, side, chars } = asked;
    const mark = refMarkOf(ref);
    const head = wholeId((mark < 0 ? ref : ref.slice(0, mark)).trim());
    const asRef = mark >= 0 && targetOf(head, signal) !== undefined;
    const id = mark < 0 || asRef ? head : wholeId(ref.trim());
    const centre: Centre = {
      ...(asRef ? centreOf(ref.slice(mark + 1)) : {}),
      page: from,
    };
    const target = targetOf(id, signal);
    if (!target) {
      return problem(404, {
        code: "find-around-no-session",
        detail: `around "${ref}" names no session: pass a conversation hit's id or ref (tasks, artifacts and the rest have no turns; read them with their own tools). Example: {"around": "${id || "3f2c9a1e-…"}"}`,
      });
    }
    const read = await target.read(centre, side, chars);
    if ("why" in read) {
      return problem(404, {
        code: "find-around-unread",
        detail: `around "${ref}": ${read.why}.`,
      });
    }
    const note = aroundNote(read);
    return {
      around: {
        ...target.header,
        title: await redactSecrets(target.header.title),
      },
      turns: read.turns,
      ...(read.next ? { next_cursor: centreCursor(read.next) } : {}),
      ...(note ? { note } : {}),
    };
  };

  /** A hit's moments as an agent reads them ({@link shownMoment}). */
  const shownMoments = (
    moments: FindMoment[],
    words: readonly string[]
  ): Promise<FindMoment[]> =>
    Promise.all(moments.map((moment) => shownMoment(moment, words)));

  /**
   * A hit's words as an agent reads them: its title, every moment's excerpt
   * (from the words around it), what it was for and its last word, through
   * the secret filter before any is cut to length.
   */
  const redactedResult = async (
    result: FindResult,
    words: readonly string[]
  ): Promise<FindResult> => {
    const title = await redactSecrets(result.title);
    switch (result.kind) {
      case "conversation":
        return {
          ...result,
          title,
          purpose: await redacted(result.purpose),
          lastReport: result.lastReport
            ? {
                ...result.lastReport,
                headline: await redactSecrets(result.lastReport.headline),
              }
            : null,
          moments: await shownMoments(result.moments, words),
        };
      case "commit":
      case "file":
        return { ...result, title, what: await redacted(result.what) };
      case "routine":
        return {
          ...result,
          title,
          lastOutcome: await redacted(result.lastOutcome),
        };
      case "artifact":
      case "decision":
      case "machine":
      case "project":
      case "task":
        break;
    }
    return { ...result, title };
  };

  /** A detailed hit's turn either side of its best moment, when its machine's index answers; with `before`, only those said by then. */
  const neighboursOf = async (
    signal: AbortSignal,
    result: FindResult,
    before?: number
  ) => {
    const [best] = momentsOf(result);
    let read: TurnsRead | NoTurns | undefined;
    if (best && result.kind === "conversation") {
      read = await conversationTurns(
        signal,
        conversationOf(result),
        { docId: best.docId, ...(best.at ? { at: best.at } : {}) },
        1,
        NEIGHBOUR_CHARS,
        before
      );
    }
    return read && !("why" in read) ? read.turns : undefined;
  };

  /** A detailed page's hits with their neighbouring turns. */
  const withNeighbours = async (
    signal: AbortSignal,
    results: FindResult[],
    before?: number
  ) => {
    const turns = await Promise.all(
      results.map((result) => neighboursOf(signal, result, before))
    );
    return results.map((result, index) => {
      const beside = turns[index];
      return {
        ...detailedHitOf(result),
        ...(beside ? { turns: beside } : {}),
      };
    });
  };

  /** A search's scope and the offset its cursor starts at, or the refusal of either. */
  const pagedScope = (actor: InstanceRow, input: FindInput) => {
    const scope = scopeOf(actor, input);
    if (scope instanceof ElysiaStatus) {
      return scope;
    }
    const offset = decodeCursor(input.cursor);
    return offset instanceof ElysiaStatus
      ? withExample(offset)
      : { ...scope, offset };
  };

  const search = async (
    actor: InstanceRow,
    input: FindInput,
    signal: AbortSignal
  ) => {
    const asked = checked(input);
    if (asked instanceof ElysiaStatus) {
      return asked;
    }
    const { query, limit } = asked;
    const { by } = input;
    if (!query && by !== undefined) {
      return await listed(actor, { ...input, by }, limit, signal);
    }
    return await searched(actor, input, query, limit, signal);
  };

  /** A search with words: one page of the engine's ranking, read for secrets. */
  const searched = async (
    actor: InstanceRow,
    input: FindInput,
    query: string,
    limit: number,
    signal: AbortSignal
  ) => {
    const paged = pagedScope(actor, input);
    if (paged instanceof ElysiaStatus) {
      return paged;
    }
    const { where, scoped, offset } = paged;
    const page = await deps.find.find({
      q: query,
      caller: `the find tool of session ${actor.id}`,
      signal,
      limit,
      // One call, not a keystroke: each machine waited for as long as it
      // works on the search.
      asker: "call",
      transcripts: true,
      // Everything: what was said, and what tools returned in any session.
      toolOutput: true,
      // A finished query: a short last word is searched, never left out.
      submitted: true,
      // The words around each moment, for the secret filter to read.
      context: true,
      where,
      ...(input.cursor ? { cursor: input.cursor } : {}),
      ...(input.kinds?.length ? { kinds: input.kinds } : {}),
      ...(input.by ? { author: AUTHOR[input.by] } : {}),
    });
    if (page instanceof ElysiaStatus) {
      return withExample(page);
    }
    const words = wordsOf(query);
    const results = await Promise.all(
      page.results.map((result) => redactedResult(result, words))
    );
    const hits = bounded(
      input.response_format === "detailed"
        ? await withNeighbours(signal, results, where.before)
        : results.map(hitOf)
    );
    const end = offset + hits.length;
    const hasMore = end < page.total;
    const note = noteOf({ offset, end, total: page.total }, scoped);
    const unsearched = unsearchedOf(page.coverage, Date.now());
    return {
      hits,
      total: page.total,
      has_more: hasMore,
      next_cursor: hasMore ? cursorAt(end) : null,
      ...(note ? { note } : {}),
      ...(unsearched.length > 0 ? { unsearched } : {}),
    };
  };

  /**
   * A listing: no words, `by` an author. Each thing they said in the window
   * is a hit of its own, newest first, from the engine's whole listing
   * (find.ts `listing`); a page is the next `limit` older than its cursor,
   * and only those are read for their words and filtered for secrets.
   */
  const listed = async (
    actor: InstanceRow,
    input: FindInput & { by: By },
    limit: number,
    signal: AbortSignal
  ) => {
    const scope = scopeOf(actor, input);
    if (scope instanceof ElysiaStatus) {
      return scope;
    }
    const { where, scoped } = scope;
    const from = listedFrom(input.cursor);
    if (from instanceof ElysiaStatus) {
      return from;
    }
    // The next page is asked from before the last one read, so it reaches
    // past what one listing reads from each machine.
    const before =
      from === undefined
        ? where.before
        : Math.min(where.before ?? from.at, from.at);
    const { atLimit, results, coverage } = await deps.find.listing({
      author: AUTHOR[input.by],
      caller: `the find tool of session ${actor.id}`,
      signal,
      asker: "call",
      transcripts: true,
      context: true,
      where: { ...where, ...(before === undefined ? {} : { before }) },
      ...(input.kinds?.length ? { kinds: input.kinds } : {}),
    });
    const said = results
      .flatMap((result) =>
        result.kind === "conversation"
          ? result.moments.flatMap((moment) =>
              moment.at === null
                ? []
                : [{ at: moment.at, doc: moment.docId, result, moment }]
            )
          : []
      )
      .filter((one) => from === undefined || newerFirst(from, one) < 0)
      .toSorted(newerFirst);
    const page = said.slice(0, limit);
    const shown = await Promise.all(
      page.map(({ result, moment }) =>
        redactedResult({ ...result, moments: [moment] }, [])
      )
    );
    const hits = bounded(
      input.response_format === "detailed"
        ? await withNeighbours(signal, shown, where.before)
        : shown.map(hitOf)
    );
    const last = page[hits.length - 1];
    // Past the page, or past what the machines read in one listing: the
    // cursor asks from before the last hit, so it reaches the older words.
    const hasMore = pagesOn(said.length > hits.length, atLimit, last);
    const unsearched = unsearchedOf(coverage, Date.now());
    const note = listedNote(input.by, hasMore, hits.length, scoped);
    return {
      hits,
      newest_first: true as const,
      has_more: hasMore,
      next_cursor: hasMore
        ? listedCursor({ at: last.at, doc: last.doc })
        : null,
      ...(note ? { note } : {}),
      ...(unsearched.length > 0 ? { unsearched } : {}),
    };
  };

  /**
   * The machines that gave a statement no rows, in words: as a search
   * names them ({@link unsearchedOf}), one stopped at its limit with how to
   * narrow, one whose SQLite refused or failed the statement with its words.
   */
  const logUnsearched = (machines: LogMachine[]): string[] => {
    const limit = searchWords.pastLimit(LOG_QUERY_LIMIT_MS / 1000);
    const coverage = machines.map(({ coverage: each }) =>
      each.reason?.includes(limit)
        ? {
            ...each,
            reason: `${each.reason}: narrow it by conversation, a ts range, since or a query`,
          }
        : each
    );
    return [
      ...unsearchedOf({ asked: true, machines: coverage }, Date.now()),
      ...machines.flatMap(({ coverage: each, answer }) =>
        answer?.result.kind === "failed"
          ? [`${each.name}: ${answer.result.message}`]
          : []
      ),
    ];
  };

  /** What an answer says when it was narrowed to the asker's project unasked: a count of it is the project's, not the fleet's. */
  const scopedTo = (scoped: { name: string } | undefined) =>
    scoped
      ? {
          scoped_to: `project ${scoped.name}, this session's own: project "all" queries every project`,
        }
      : {};

  /** Each conversation a page's rows name, by its title and project, through the secret filter. */
  const conversationsOf = async (page: LogPage) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(page.conversations).map(
          async ([id, { title, project }]) =>
            [
              id,
              `${clip(await redactSecrets(title), TITLE_MAX)}${project ? ` · project ${project}` : ""}`,
            ] as const
        )
      )
    );

  /** A statement's page: each machine's rows under its name, every text cell and row's words through the secret filter, then cut. */
  const rowsOf = async (
    page: LogPage,
    input: FindInput,
    from: LogCursor | undefined,
    scoped: { name: string } | undefined,
    format: "concise" | "detailed"
  ) => {
    const words = wordsOf(input.query ?? "");
    let columns: string[] | undefined;
    const machines: MachineRows[] = [];
    for (const { coverage, answer } of page.machines) {
      const result = answer?.result;
      if (result?.kind !== "rows") {
        continue;
      }
      const recordWords = result.words;
      columns ??= [...result.columns, ...(recordWords ? [WORDS_COLUMN] : [])];
      const rows = await Promise.all(
        result.rows.map(async (row, rowAt) => {
          const cells = await Promise.all(
            row.map((cell) => cellWords(cell, CELL_CHARS[format]))
          );
          if (!recordWords) {
            return cells;
          }
          const said = recordWords[rowAt];
          return [
            ...cells,
            said ? await rowWords(said, words, ROW_WORDS[format]) : null,
          ];
        })
      );
      machines.push({
        machine: coverage.name,
        machineId: coverage.machineId,
        offset: from?.at[coverage.machineId] ?? 0,
        rows,
        has_more: result.hasMore,
      });
    }
    boundedRows(machines);
    const at = Object.fromEntries(
      machines.flatMap((each) =>
        each.has_more ? [[each.machineId, each.offset + each.rows.length]] : []
      )
    );
    const conversations = await conversationsOf(page);
    const unsearched = logUnsearched(page.machines);
    return {
      columns: columns ?? [],
      machines: machines.map(({ machine, rows, has_more }) => ({
        machine,
        rows,
        has_more,
      })),
      ...(Object.keys(conversations).length > 0 ? { conversations } : {}),
      ...scopedTo(scoped),
      ...(Object.keys(at).length > 0
        ? { next_cursor: logCursor({ at, of: logOf(input) }) }
        : {}),
      ...(unsearched.length > 0 ? { unsearched } : {}),
    };
  };

  /** One machine's index as describe tells it: its records, their span, and the values its newest hold, through the secret filter. */
  const heldOf = async (name: string, held: LogHeld) => {
    const values = async (seen: [string, number][]) =>
      (
        await Promise.all(
          seen.map(
            async ([value, records]) =>
              `${clip(await redactSecrets(value), CELL_CHARS.concise)} (${records})`
          )
        )
      ).join(", ") || "none";
    return {
      machine: name,
      records: held.records,
      ...(held.first ? { from: held.first } : {}),
      ...(held.last ? { to: held.last } : {}),
      values_of: `its newest ${held.sample} records`,
      harness: await values(held.values.harness),
      model: await values(held.values.model),
      author: await values(held.values.author),
      tool: `${await values(held.values.tool)}${held.toolsMore > 0 ? `, and ${held.toolsMore} more` : ""}`,
    };
  };

  /** describe's answer: the tables, how a statement reads, what each machine holds under the call's scope, statements that work. */
  const describedOf = async (
    page: LogPage,
    scoped: { name: string } | undefined
  ) => {
    const machines = await Promise.all(
      page.machines.flatMap(({ coverage, answer }) =>
        answer?.result.kind === "held"
          ? [heldOf(coverage.name, answer.result)]
          : []
      )
    );
    const unsearched = logUnsearched(page.machines);
    return {
      tables: LOG_TABLES.map((table) => ({
        name: table.name,
        holds: table.holds,
        columns: table.columns.map(
          (column) => `${column.name} ${column.type}: ${column.holds}`
        ),
      })),
      rules: LOG_RULES,
      machines,
      examples: LOG_EXAMPLES,
      ...scopedTo(scoped),
      ...(unsearched.length > 0 ? { unsearched } : {}),
    };
  };

  /**
   * `sql` or `describe`: asked of every machine the call's scope reaches
   * (find.ts `logQuery`), each answering from its own index through views
   * that hold no words (jsonl-parser log-query.ts); a page of each one's
   * rows, or what each holds.
   */
  const logged = async (
    actor: InstanceRow,
    input: FindInput,
    format: "concise" | "detailed",
    signal: AbortSignal
  ) => {
    const checkedLog = logChecked(input);
    if (checkedLog instanceof ElysiaStatus) {
      return checkedLog;
    }
    const scope = scopeOf(actor, input);
    if (scope instanceof ElysiaStatus) {
      return scope;
    }
    const from = logFrom(input);
    if (from instanceof ElysiaStatus) {
      return from;
    }
    const query = input.query?.trim();
    const page = await deps.find.logQuery({
      asks: input.describe ? { describe: true } : { sql: input.sql ?? "" },
      caller: `the find tool of session ${actor.id}`,
      signal,
      limit: checkedLog.limit,
      where: scope.where,
      ...(from ? { offsets: from.at } : {}),
      ...(query ? { query } : {}),
      ...(input.by ? { author: AUTHOR[input.by] } : {}),
    });
    return input.describe
      ? await describedOf(page, scope.scoped)
      : await rowsOf(page, input, from, scope.scoped, format);
  };

  /** One `find` call, its input parsed: a search, or `around` a hit; `format` the form asked; `signal` its asker's, which lets its machine reads go. */
  const call = async (
    actor: InstanceRow,
    asked: z.infer<typeof SCHEMA>,
    format: "concise" | "detailed",
    signal: AbortSignal
  ) => {
    const input: FindInput = { ...asked, response_format: format };
    if (input.sql !== undefined || input.describe) {
      return await logged(actor, input, format, signal);
    }
    if (input.around?.trim()) {
      return await around(
        input.around,
        input.cursor,
        input.response_format ?? "concise",
        signal
      );
    }
    return await search(actor, input, signal);
  };

  return { call };
};

export type FindTool = ReturnType<typeof createFindTool>;

/** What a malformed `find` is told, after what it got wrong. */
const INPUT_HELP = `Kinds: ${FIND_KINDS.join(", ")}. Example: ${EXAMPLE} or ${SQL_EXAMPLE}`;

const FIND_DEFINITION = defineTool(FIND_TOOL, DESCRIPTION, INPUT, findWords, {
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputHelp: INPUT_HELP,
});

/** `find`'s definition, as a session is listed it; `call` runs it for the calling session. */
export const findToolDefinition = (
  call: (
    input: z.infer<typeof SCHEMA>,
    format: "concise" | "detailed"
  ) => Promise<Parameters<typeof findWords>[0] | AnyProblem>
) => FIND_DEFINITION.run(call);

/** `find` as a listing reads it, before any session's call is bound. */
export const findListed = FIND_DEFINITION.listed();
