/**
 * Finding things across the fleet (docs/tom/find-and-mention.md): one engine
 * at the hub answers "find anything" and "name something while writing" from
 * the same ranking. A result is always one of the task model's objects, never
 * a transcript line: a conversation (with the moments in it that matched), a
 * task, a routine, a project, a machine, an artifact, a decision, a commit or
 * a file.
 */

import type {
  DocAuthor,
  LogHeld,
  LogRows,
  LogScope,
  PlaceKind,
} from "@cawco/jsonl-parser";
import { everyOf } from "./every-of";
import type { CawStatus } from "./project-conversation";
import type { StageKind } from "./views";

// The index's own words (jsonl-parser text.ts `DocAuthor`); an `Extract` of its
// own, so the wire schema keeps naming it `TranscriptAuthor`.
/** Who a transcript's words are (the index's `author`): only `owner` is "said by me". */
type TranscriptAuthor = Extract<DocAuthor, string>;

/** Every {@link TranscriptAuthor}, as a search's `author` may name it (control-args.ts). */
export const TRANSCRIPT_AUTHORS = everyOf<TranscriptAuthor>()([
  "owner",
  "agent",
  "report",
  "injected",
]);

/** What the hub asks each machine's transcript index (`searchTranscripts`). */
export interface TranscriptQuery {
  /** Only words by this author: `owner` is "said by me". */
  author?: TranscriptAuthor;
  /**
   * Only words said at or before this ISO time (past.dev's `queryTimestamp`):
   * an agent's `find` with `before` asks for them alone, so earlier evidence
   * is not cut by later matches ranked above it. Words with no time are left
   * out.
   */
  before?: string;
  /**
   * The asker is one call (an agent's `find`), not a keystroke: the machine
   * answers it from a reader of its own (agent search/index.ts), so a search
   * that runs for seconds, which the hub waits out while the machine's
   * beats name it, never holds the reader a person's typing waits on.
   */
  call?: true;
  /**
   * Each moment carries the words around its snippet (`TranscriptMoment.context`;
   * a listing's, the start of its words): the person's Find asks while it
   * hides secrets, and an agent's find always, for the hub's filter to read.
   */
  context?: boolean;
  /** How many conversations to answer with; for a listing (no words), how many documents. */
  limit: number;
  /**
   * Only these conversations, by their harness session ids: a find narrowed
   * to a project asks for its sessions alone, so their matches are not cut
   * by other projects' ranking above them.
   */
  sessions?: string[];
  /** Only words said at or after this ISO time: a listing's window start. */
  since?: string;
  /**
   * The words are a finished query, not one being typed (an agent's `find`):
   * a short last word is searched whole instead of left out (jsonl-parser
   * fts5.ts `matchQueries`).
   */
  submitted?: true;
  /**
   * Match what tools returned too (the index's `output`): an agent's `find`
   * asks for it, so it finds a command's output or an error another session
   * saw; the person's Find matches what was said, thought and called.
   */
  toolOutput?: boolean;
}

/** One place in a machine's transcript that matched. */
interface TranscriptMoment {
  author: TranscriptAuthor;
  /**
   * The words its snippet was cut from, a thousand characters either side,
   * when the query asked (`context`): the hub's secret filter reads them, and
   * they go no further than the hub.
   */
  context?: string;
  docId: string;
  role: string;
  /** The machine's BM25, weighed by author; higher is better. Comparable within one machine's answer only. */
  score: number;
  /** The matching words, terms between 「 and 」. */
  snippet: string;
  timestamp: string | null;
}

/** A conversation a machine's transcript index matched, with its best moments. */
interface TranscriptConversation {
  cwd: string | null;
  harness: string;
  model: string | null;
  moments: TranscriptMoment[];
  score: number;
  sessionId: string;
  sidechain: boolean;
}

/** Who waits on a find (hub views/find-engine.ts `FindRequest.asker`): a person typing, a query a keystroke, or an agent's one call. */
export type FindAsker = "typing" | "call";

/**
 * The window a machine's transcript search answers a person's typing in
 * (Find, Jump, a mention; hub find.ts), ms: one query per keystroke. Chosen
 * from what a current index answers within ({@link TRANSCRIPT_QUERY_MS}),
 * with room for the sync a search may wait on first
 * ({@link TRANSCRIPT_SYNC_WAIT_MS}), which is what is left of it.
 */
// @limit measured: what build-box's index took to answer the person's Find as the hub saw it (GET /api/find, each machine's tookMs, 2026-11-26, a load average of 90 to 200 on 48 cores): "the" 571 to 1,117 ms, two or three words 104 to 315 ms, a rare word 9 ms
const TRANSCRIPT_ANSWER_MS = 1500;

/**
 * The longest a query of a current index takes on the machine, ms: what
 * {@link TRANSCRIPT_ANSWER_MS} is chosen from. Measured on a copy of
 * build-box's index (1.47M documents, 2026-10-25): the 34-word query an
 * agent's `find` asked answered in 552 ms, the 16- to 20-word ones in
 * 111–318 ms, a word or two in tens of ms. Our call: the worst of those, with room.
 */
const TRANSCRIPT_QUERY_MS = 800;

/**
 * What the wire and the hub take of a machine's window, ms, besides its
 * sync and its query. Our call.
 */
const TRANSCRIPT_WIRE_MS = 200;

/**
 * How long a search waits for the sync it starts on the machine, ms (agent
 * search/index.ts `#fresh`): what is left of the person's window
 * ({@link TRANSCRIPT_ANSWER_MS}) once the query ({@link TRANSCRIPT_QUERY_MS})
 * and the wire ({@link TRANSCRIPT_WIRE_MS}) have theirs.
 */
export const TRANSCRIPT_SYNC_WAIT_MS =
  TRANSCRIPT_ANSWER_MS - TRANSCRIPT_QUERY_MS - TRANSCRIPT_WIRE_MS;

/**
 * How long a question of a machine's transcript index is given there, ms,
 * from its ask (agent search/process.ts): past it, it is refused, and
 * stopped where it runs. It bounds every asker: the hub tells the machine
 * when it stops waiting sooner. A search of build-box's 1.47M-document index
 * answers in under 0.8 s (jsonl-parser fts5.ts `MARKED_CHARS`). Our call.
 */
export const TRANSCRIPT_READ_LIMIT_MS = 5000;

/** A machine's answer to a {@link TranscriptQuery}. */
export interface TranscriptAnswer {
  /**
   * Its index has never yet taken in every transcript (built anew, or
   * stopped part way and not finished since) and is doing so now: the answer
   * holds what was indexed so far, {@link indexedThrough} saying how far.
   */
  catchingUp: boolean;
  conversations: TranscriptConversation[];
  /**
   * The short last word a query being typed left out (jsonl-parser fts5.ts
   * `matchQueries`); absent when none was, or from an agent that does not
   * say.
   */
  dropped?: string;
  /**
   * How far its index has come, ms epoch: every transcript as it stood then
   * is in it (the start of its last finished sync; in a catch-up, every
   * transcript last written before then). 0 when it can say no time yet.
   */
  indexedThrough: number;
  /** How many conversations the words match on this machine in all, of which `conversations` holds the page asked for: said when the page filled, absent otherwise, from a listing and from an agent that does not say. */
  matched?: number;
  /** What the query itself took on the machine, ms. */
  queryMs: number;
  /** What bringing the index up to date took before the query (0 when it was fresh, or a sync was already running), ms. */
  syncMs: number;
  /** How many transcripts its last sync could not read: missing from every search until it can; absent from an agent that does not say. */
  unreadTranscripts?: number;
}

/**
 * What the hub asks a machine's transcript index for a conversation's turns
 * (`transcriptTurns`): the records around one of them as the index holds
 * them, whatever its stored transcript keeps now. An agent's `find` reads a
 * hit's turns this way (hub find-tool.ts).
 */
export interface TranscriptTurnsQuery {
  /** When the centre was said, ms epoch, to the second: of the records `docId` starts, the one said nearest it. */
  at?: number;
  /** The centre, by its record's id or the start of it; none: its latest turn. */
  docId?: string;
  /** The centre's words from character `from` (a code point) on, `chars` of each column; none: the first few thousand. */
  page?: { chars: number; from: number };
  /** The conversation, by every harness session id it went by. */
  sessions: string[];
  /** How many turns either side. */
  side: number;
}

/** One record of a conversation as its machine's index holds it, each column cut to a few thousand characters; the centre's the page its query asked. */
export interface TranscriptTurn {
  author: TranscriptAuthor;
  docId: string;
  output: string | null;
  /**
   * The centre alone: the page its words are, the code point they start at
   * as the machine served them and each column's whole length in code
   * points. A machine that reads no pages gives none, and its words start
   * at the first.
   */
  page?: {
    from: number;
    lengths: { output: number; text: number; thinking: number };
  };
  role: string;
  sidechain: boolean;
  text: string;
  thinking: string | null;
  timestamp: string | null;
  /** The tools it called, space-joined. */
  tools: string | null;
}

/** A machine's answer to a {@link TranscriptTurnsQuery}: the turns oldest first, the centre's place among them; or why there are none. */
export type TranscriptTurns =
  | {
      centre: number;
      earlier: boolean;
      later: boolean;
      turns: TranscriptTurn[];
    }
  | { missing: string };

/**
 * Whose words a place is, as a machine's index tells them (jsonl-parser
 * fts5.ts `PlaceKind`): the person's, the agent's (said or thought), a
 * delegate's report, or what a tool answered.
 */
export const TRANSCRIPT_PLACE_KINDS = everyOf<TranscriptPlaceKind>()([
  "owner",
  "agent",
  "report",
  "output",
]);
type TranscriptPlaceKind = Extract<PlaceKind, string>;

/**
 * What the hub asks a machine's transcript index for one conversation's
 * places (`transcriptPlaceWindow`): one window of the records whose words
 * hold the words together, what tools answered included, oldest first.
 */
export interface TranscriptPlacesQuery {
  /** Only the places of this kind; every place when absent. */
  kind?: TranscriptPlaceKind;
  /** The most places the window holds. */
  limit: number;
  /**
   * The window round the place at this position among every place (the
   * first kept at or after it, else the last kept before it), in place of
   * `offset`.
   */
  near?: number;
  /** The window's first place, by its position among those kept, from 0; absent: the newest, where find starts. */
  offset?: number;
  /** The conversation, by every harness session id it went by. */
  sessions: string[];
  /** The words, as one phrase. */
  words: string;
}

/** One place a machine's index answers a {@link TranscriptPlacesQuery} with. */
export interface TranscriptPlace {
  /** Which of the record's columns holds the words. */
  column: "output" | "text" | "thinking";
  docId: string;
  /** The words round the match, the match between 「 and 」. */
  excerpt: string;
  kind: TranscriptPlaceKind;
  /** Its position among every place of the find, from 0. */
  n: number;
  timestamp: string | null;
}

/** What a machine's index answers a {@link TranscriptPlacesQuery} with: how many places, and one window of them. */
export interface TranscriptPlaces {
  /** How many places of each kind the conversation holds. */
  counts: Record<TranscriptPlaceKind, number>;
  /** The position of the window's first place among those kept. */
  offset: number;
  places: TranscriptPlace[];
  /** When the newest record of the conversation the index holds was said; null when it holds none with a time. */
  through: string | null;
}

/**
 * How long an agent's statement of a machine's transcript index
 * (`queryTranscripts`) is given there, ms, from its ask: past it, the
 * query reader running it is killed (agent search/process.ts) and the hub
 * names that machine as stopped at its limit. A limit of its own, not
 * {@link TRANSCRIPT_READ_LIMIT_MS}: a whole-history aggregate is what the
 * mode is for, and the query reader is a process of its own, so a longer
 * limit holds up only other agents' statements, never a search.
 */
// @limit measured: obelisk-of-light's index (4.0 GB, 2,351,613 records, 10,202 sessions), node:sqlite readOnly, a load average of about 7 on 48 cores (2026-12-03): `SELECT s.value, count(*) FROM docs d LEFT JOIN strings s ON s.id = d.model GROUP BY d.model` 13.1 s on the live file; through the views on a copy, `SELECT model, count(*) FROM events GROUP BY model` 1.7 to 2.2 s and per-conversation counts 1.7 s. 60 s leaves the slowest of those room for the load averages of 90 to 200 build-box was measured at (TRANSCRIPT_ANSWER_MS)
export const LOG_QUERY_LIMIT_MS = 60_000;

/** What the hub asks a machine's transcript index with an agent's `find` `sql` or `describe` (`queryTranscripts`). */
export interface TranscriptLogAsk {
  /** `events` holds only this author's records. */
  author?: TranscriptAuthor;
  /** `events` holds only records written at or before this ISO time. */
  before?: string;
  /** What the index holds under the scope, in place of a statement's rows. */
  describe?: true;
  /** How many rows. */
  limit: number;
  /** Rows stepped past before the page. */
  offset: number;
  /** The words `matched` holds the records of. */
  query?: string;
  /** Which sessions `events` holds, and each one's CawCo identity (hub views/find-engine.ts `scopeOn`). */
  scope: LogScope;
  /** `events` holds only records written at or after this ISO time. */
  since?: string;
  /** One SELECT of `events`, `calls` and `matched`; absent with {@link describe}. */
  sql?: string;
}

/** What a statement gave on one machine: its page of rows, what its index holds, or SQLite's words for why it failed there. */
export type TranscriptLogResult =
  | ({ kind: "rows" } & LogRows)
  | ({ kind: "held" } & LogHeld)
  | { kind: "failed"; message: string };

/** A machine's answer to a {@link TranscriptLogAsk}. */
export interface TranscriptLogAnswer {
  /** As {@link TranscriptAnswer.catchingUp}. */
  catchingUp: boolean;
  /** As {@link TranscriptAnswer.indexedThrough}. */
  indexedThrough: number;
  /** What the statement itself took on the machine, ms. */
  queryMs: number;
  result: TranscriptLogResult;
  /** What bringing the index up to date took first, ms. */
  syncMs: number;
  /** As {@link TranscriptAnswer.unreadTranscripts}. */
  unreadTranscripts: number;
}

/** A ref's mark between its conversation and its record. */
const REF_MARK = "#";
/** A ref's mark before when its record was said: seconds since the epoch, base 36, where its machine's index seeks it. */
const AT_MARK = "@";

/**
 * A record's ref, which find's `around` takes: `<conversation>#<record>@<when>`
 * ({@link AT_MARK}); without a time, `<conversation>#<record>`. A search
 * moment's (hub find-tool.ts) and an `events` row's (jsonl-parser
 * log-query.ts, on its machine) are made here alike.
 */
export const refOf = (
  conversation: string,
  record: string,
  at: number | null
): string =>
  `${conversation}${REF_MARK}${record}${at ? `${AT_MARK}${Math.floor(at / 1000).toString(36)}` : ""}`;

/** Where a ref's record part starts; -1 for no ref. */
export const refMarkOf = (ref: string): number => ref.indexOf(REF_MARK);

/** A ref's record part read back: the record, and when it was said when the ref says. */
export const centreOf = (part: string): { at?: number; docId: string } => {
  const mark = part.lastIndexOf(AT_MARK);
  const seconds =
    mark < 0 ? Number.NaN : Number.parseInt(part.slice(mark + 1), 36);
  return Number.isFinite(seconds)
    ? { docId: part.slice(0, mark), at: seconds * 1000 }
    : { docId: part };
};

/** A whole ref read back: its conversation, record and time; null for what is no ref. */
export const refParts = (
  ref: string
): { at?: number; conversation: string; record: string } | null => {
  const mark = refMarkOf(ref);
  if (mark <= 0) {
    return null;
  }
  const { docId, at } = centreOf(ref.slice(mark + 1));
  return {
    conversation: ref.slice(0, mark),
    record: docId,
    ...(at === undefined ? {} : { at }),
  };
};

/**
 * A purged or hub-made session's key, as the hub's `purged_sessions` and
 * hub-made sets hold it: its machine and harness session id.
 */
export const sessionKey = (machineId: string, sessionId: string): string =>
  `${machineId}:${sessionId}`;

/** Every kind of thing a find answers with. */
export const FIND_KINDS = [
  "conversation",
  "task",
  "routine",
  "project",
  "machine",
  "artifact",
  "decision",
  "commit",
  "file",
] as const;
export type FindKind = (typeof FIND_KINDS)[number];

/**
 * A conversation's live state, as the board says it: working on a turn,
 * waiting on the person, idle (its process up, no turn), asleep (no process,
 * wakes on a message), ended, or unknown: nobody can say (its machine is not
 * connected, or the hub never ran it: a session started from a terminal).
 */
export type FindLiveState =
  | Extract<CawStatus, "working" | "needs-you" | "idle" | "sleeping">
  | "ended"
  | "unknown";

/** Which of a result's recognisers its words matched. */
export type FindField =
  | "title"
  | "purpose"
  | "project"
  | "dir"
  | "machine"
  | "report"
  | "id"
  | "kind"
  | "path"
  | "transcript";

/** Who said a moment: a transcript's author. */
export type MomentAuthor = TranscriptAuthor;

/** Who said it, as `GET /api/find`'s `by` names it: `me` is the owner's own words. */
export type FindBy = "me" | "agent" | "report";

/** A moment inside a conversation: a jump target, and why it matched. */
export interface FindMoment {
  /** When it was said, ms epoch; null when the transcript kept no time. */
  at: number | null;
  author: MomentAuthor;
  /** The record to open at: a transcript's record (uuid, opencode message id). */
  docId: string;
  /** The matching words, terms between 「 and 」. */
  excerpt: string;
  /**
   * The secrets its excerpt holds, in the excerpt's words with its 「 」
   * marks left out: present only while "Hide secrets in Find" is on, so the
   * person's Find draws each as dots until they show it.
   */
  secrets?: SecretSpan[];
}

/**
 * One place in a conversation where the words are (`GET /api/find/places`):
 * every place, never a conversation's best few, for the person's find in
 * that conversation to step through.
 */
export interface FindPlace {
  /** When it was said, ms epoch; null when the transcript kept no time. */
  at: number | null;
  /**
   * The record to open at, the one holding the words: for a tool's output,
   * the record its result came in, which a transcript keeps on the call it
   * answered (`BlockMetadata.resultRecord`).
   */
  docId: string;
  /** The words round the match, terms between 「 and 」. */
  excerpt: string;
  /** Its position among every place of the find, from 0: where it stands whoever's words are kept. */
  n: number;
  /**
   * The secrets its excerpt holds, in the excerpt's words with its 「 」
   * marks left out: present only while "Hide secrets in Find" is on.
   */
  secrets?: SecretSpan[];
  /** In the agent's reasoning, not what it said. */
  thinking: boolean;
  /** Whose words: the person's, the agent's (said or thought), what its tools returned, a delegate's report. */
  whose: "me" | "agent" | "tools" | "delegates";
}

/**
 * How the machine holding a conversation's transcript took the places read:
 * it answered; it did not answer in time, or is not connected; or it
 * answered that it has no such read, its agent older than the hub's places
 * control (`transcriptPlaces`), which an update brings.
 */
export type PlacesHeard = "answered" | "silent" | "outdated";

/**
 * `POST /api/find/sessions`' answer: each name asked (a session's full id,
 * handle, or a short id of six or more characters), the session it names as
 * find answers it, or null when it names none or more than one.
 */
export type FindSessionsAnswer = Record<string, FindConversation | null>;

/**
 * How many places one window of `GET /api/find/places` holds: a few screens
 * of the places list, so a scroll or a step reads the next one before it
 * reaches its end. The machine finds every place once a find and holds
 * them (jsonl-parser fts5.ts `PLACE_LISTS`); a window is only its records
 * read and cut.
 */
// @limit measured: a page; the next window's offset rides the find. 50 is the places one window returns
export const PLACES_WINDOW = 50;

/** Whose words a place is (`FindPlace.whose`): the person's, the agent's, what its tools returned, a delegate's report. */
export type PlaceWhose = FindPlace["whose"];

/** Every {@link PlaceWhose}, as `GET /api/find/places`' `whose` may name one. */
export const PLACE_WHOSE = everyOf<PlaceWhose>()([
  "me",
  "agent",
  "tools",
  "delegates",
]);

/**
 * `GET /api/find/places`' answer: how many places the conversation holds of
 * each whose, and one window of them, oldest first; and how the machine
 * holding them took the read.
 */
export interface FindPlacesAnswer {
  /** How many places there are, by whose words they are: unless the machine answered, none. */
  counts: Record<PlaceWhose, number>;
  /** The machine holding the conversation's transcript: unless it answered, `places` is empty. */
  machine: { heard: PlacesHeard; id: string; name: string };
  /** The position of `places[0]` among the places asked for (every one, or one whose's). */
  offset: number;
  places: FindPlace[];
  /**
   * When the newest record of the conversation the machine's index holds
   * was said, ms epoch: what was said after it is in no window yet. Null
   * when it holds none with a time.
   */
  through: number | null;
}

/**
 * Where a secret stands in a text: its first character's index and the one
 * after its last, as the hub's secret filter recognises one (hub
 * secret-filter.ts).
 */
export type SecretSpan = [start: number, end: number];

/**
 * The secrets a result's own words hold, by the field they are in: present
 * only while "Hide secrets in Find" is on (`GET /api/find/settings`).
 */
export interface FindSecrets {
  /** A conversation's purpose. */
  purpose?: SecretSpan[];
  /** A conversation's last report's headline. */
  report?: SecretSpan[];
  title?: SecretSpan[];
}

/** `GET /api/find/settings`: the person's Find settings, the same on every screen. */
export interface FindSettings {
  /** A secret in Find's results is drawn as dots until the person shows it; on unless they turn it off. */
  hideSecrets: boolean;
}

/** What every result carries: its kind, what to call it, where it stands. */
interface FindBase {
  /**
   * What a mention of it carries, which the hub resolves to exactly it:
   * `<dir>#<id8>` for a conversation, the hostname for a machine, `tsk-142` for a task, the id for anything else.
   * Null for what nothing can name (a conversation the hub never started).
   */
  handle: string | null;
  /** The object's own id: an instance id, `project:tsk-142`, a sha, a path. */
  id: string;
  /** When it last moved, ms epoch; null when nothing says. */
  lastActivity: number | null;
  /** Which recognisers matched; empty for a kind word alone. */
  matched: FindField[];
  /** Its project, when it has one. */
  project: { id: string; name: string } | null;
  /** Its rank among this answer's results; higher first. */
  score: number;
  /** The secrets its own words hold; absent when none, or while secrets are not hidden. */
  secrets?: FindSecrets;
  /** What it is called, in its own words (a title, a name, a hostname). */
  title: string;
}

export interface FindConversation extends FindBase {
  /** How many delegates and attempts it started: what they wait on the person for is its own (core activity.ts `shownNeedingYou`). */
  children: { count: number };
  /**
   * Where it works, whole, as its board row has it (`instances.cwd`): what
   * its mark's hue is seeded from (with its machine's id when empty), so it
   * wears one colour on the board and off it. "" when unknown.
   */
  cwd: string;
  /** The folder it was launched in, its leaf. */
  dir: string | null;
  harness: string | null;
  /** The hub's instance id; null for one the hub never started (a stored CLI session). */
  instanceId: string | null;
  kind: "conversation";
  /**
   * The newest report about it: a delegate's own (its work item's
   * `finish_item` headline), else, for a session that delegates, the newest
   * report one of its delegates sent it. `blocked`: the delegate said it was
   * stopped by something outside its control.
   */
  lastReport: {
    at: number;
    headline: string;
    outcome: "done" | "failed" | "blocked" | null;
  } | null;
  machine: { id: string; name: string };
  /** Its best moments, best first: present when its transcript matched. */
  moments: FindMoment[];
  /** The conversation that started it. */
  parent: { id: string; title: string } | null;
  /** What it was for: its work item's title, else its plan step under way, else its first words when it was renamed. */
  purpose: string | null;
  /** How it came to be: the person's own, a delegate, a task's attempt, a spin-off. */
  role: "session" | "delegate" | "attempt" | "spin-off";
  /** The harness's session id, which its transcript is kept under. */
  sessionId: string | null;
  state: FindLiveState;
  /** The task it is an attempt at (role `attempt`); null otherwise. `id` is `<projectId>:tsk-142`. */
  task: { id: string; taskId: string; title: string } | null;
}

export interface FindTask extends FindBase {
  kind: "task";
  /** Its newest attempt failed or was sent back unmet, and the task is still open (task-views.ts `TaskSummary.lastAttemptFailed`, the same rule): a new attempt clears it. Absent from a hub that doesn't say. */
  lastAttemptFailed?: boolean;
  stage: string;
  /** Its stage's kind (`you`: it waits on you); null while the project's stages are unread or it names no stage of them. */
  stageKind: StageKind | null;
  /** `tsk-142`. */
  taskId: string;
  todos: { done: number; total: number };
}

export interface FindRoutine extends FindBase {
  enabled: boolean;
  kind: "routine";
  /** Its last run's outcome; null before its first ended. */
  lastOutcome: string | null;
  /** Its next run, ms epoch. */
  nextRun: number;
}

export interface FindProject extends FindBase {
  kind: "project";
}

export interface FindMachine extends FindBase {
  kind: "machine";
  online: boolean;
}

export interface FindArtifact extends FindBase {
  /** Which kind of artifact: a preview, an HTML page, a canvas, a sheet. */
  artifactKind: import("./artifact-kinds").ArtifactKind;
  /** The session that made it. */
  conversation: { id: string; title: string };
  kind: "artifact" | "decision";
  /** A decision with no pick of yours yet. */
  picksToMake: boolean;
  revision: number;
  /** Whether you have opened it at its current revision. */
  seen: boolean;
}

/** A commit a delegate's work item made, or a file it changed. */
export interface FindChange extends FindBase {
  branch: string;
  /** The conversation that made it. */
  conversation: { id: string; title: string };
  kind: "commit" | "file";
  /** Its work item has landed on the branch it lands on. */
  landed: boolean;
  /** A commit's subject; a file's path. */
  what: string;
  workItemId: string;
}

export type FindResult =
  | FindConversation
  | FindTask
  | FindRoutine
  | FindProject
  | FindMachine
  | FindArtifact
  | FindChange;

/** One machine's part in an answer that asked the machines. */
export interface FindMachineCoverage {
  /** Whether it answered in time. */
  answered: boolean;
  /** How old its index was when it answered (now less {@link indexedThrough}), ms; null when it did not answer, or could say no time yet. */
  indexAgeMs: number | null;
  /** How far its index had come when it answered ({@link TranscriptAnswer.indexedThrough}), ms epoch; null when it did not answer, or could say no time yet. */
  indexedThrough: number | null;
  /** Its index was catching up ({@link TranscriptAnswer.catchingUp}): what it answered may be short. */
  indexing: boolean;
  machineId: string;
  name: string;
  /** Why it did not answer, as the clause after "couldn't search:"; null when it did. */
  reason: string | null;
  /** What it took to answer, ms (its sync, its query and the wire). */
  tookMs: number | null;
  /** How many transcripts it could not read ({@link TranscriptAnswer.unreadTranscripts}): its part is short by them. */
  unreadTranscripts: number;
}

/**
 * Which machines an answer's transcript part heard from. `asked` false: the
 * answer did not ask (the names-only part, or no words to look for), so it
 * says nothing about what transcripts hold; `machines` are then the ones a
 * full find would ask, none answered, an offline one with its reason.
 */
export interface FindCoverage {
  asked: boolean;
  /** The short last word the machines left out of the words being typed ({@link TranscriptAnswer.dropped}); absent when none was. */
  droppedWord?: string;
  machines: FindMachineCoverage[];
}

/**
 * A machine whose last listing of its stored sessions, the one find answers
 * stored conversations from, left a harness out (not in time, or its
 * listing threw): that harness's sessions are the ones it listed before.
 */
export interface FindLeftOut {
  machineId: string;
  /** A sentence for each harness left out (core words/catalog.ts). */
  words: string[];
}

/** `GET /api/find`'s answer. */
export interface FindAnswer {
  coverage: FindCoverage;
  /** Each online machine whose last listing of its stored sessions left a harness out. */
  leftOut: FindLeftOut[];
  /** The cursor for the next page; null on the last. */
  next: string | null;
  /** The words as the hub read them, after any kind words. */
  query: string;
  results: FindResult[];
  /** What the hub took to answer, ms: names and transcripts apart. */
  timing: { namesMs: number; transcriptsMs: number | null };
}

/** What waits on the person's eyes (`GET /api/find/waiting`). */
type WaitingKind = "artifact" | "decision" | "report" | "task";

export interface WaitingItem {
  /** For an artifact or decision: which kind of artifact. */
  artifactKind?: import("./artifact-kinds").ArtifactKind;
  /** The conversation it came from, when one made it. */
  conversation: { id: string; title: string } | null;
  /** The object's id: an artifact's, a work item's, `project:tsk-142`. */
  id: string;
  kind: WaitingKind;
  project: { id: string; name: string } | null;
  /** For an artifact or decision: the revision it waits at. */
  revision?: number;
  /** When it began waiting, ms epoch: made, revised, reported, moved to its stage. */
  since: number;
  title: string;
  /** Why it waits, in a few words: an artifact's Needs-you line ("3 of 9 answered") or its notice's ("2 changed since you looked, 1 new answer"), "unread", the stage. */
  why: string;
}

export interface WaitingAnswer {
  /**
   * How far back it looks, days: nothing recorded which revision of an
   * artifact you had on screen before the hub kept it, so older things can't
   * be told apart from ones you looked at.
   */
  days: number;
  /** Oldest first. */
  items: WaitingItem[];
  /** What could not be read, one sentence each (a project whose tasks did not read): the list may be short by it. */
  missing: string[];
}
