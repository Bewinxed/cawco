/**
 * THE TRANSCRIPT BUILDER: one session's frames, folded into blocks once.
 *
 * The hub keeps one of these per session and feeds it every frame as it
 * arrives, whether or not anyone is watching; a client fetches a page of what
 * it holds and follows the events each frame produces. Nothing downstream
 * derives anything: the rules live in `transcript-rules.ts`, moved from the
 * dashboard, and this file is the state they fold into.
 *
 * What it keeps is what a dashboard tab used to: the harness's own rows with a
 * placeholder where each send was read or stored, the hub's record of every
 * send, and each subagent's branch. What it serves is those rows with every
 * send drawn in its place (`placeSends`), the sends still waiting, the live
 * tail, and the facts the session has stated.
 */

import { everyOf } from "@cawco/core/every-of";
import { fnv1a } from "@cawco/core/fnv1a";
import { isRecord } from "@cawco/core/is-record";
import {
  isNeutralMessage,
  type NeutralMessage,
  type NeutralToolUse,
  type SendRecord,
  type SessionMessage,
  STREAM_SO_FAR,
} from "@cawco/core/session-messages";
import { isMoment, isRecordAt } from "@cawco/core/transcript-place";
import {
  applyBranchEvent,
  applyToolResult,
  type BranchEvent,
  type BranchState,
  branchFor,
  callSaidAgain,
  clockOf,
  compactSummaryRow,
  type FrameMapping,
  getToolGlance,
  mapFrame,
  newer,
  placeSends,
  sendRef,
  sentRow,
  spawnsSubagent,
  storedAt,
  suppressesTaskLine,
  type ToolResult,
  turnStart,
  uuidOf,
} from "@cawco/core/transcript-rules";
import type {
  BlockTooling,
  TranscriptBlock,
  TranscriptBranch,
  TranscriptEvent,
  TranscriptFacts,
  TranscriptPage,
  TranscriptPageBranch,
  TranscriptTail,
} from "@cawco/core/transcript-types";
import { cutAt, cutOf, type TurnCut } from "@cawco/core/turn-cuts";
import { turnCutWords } from "@cawco/core/words/cuts";

/** How long after an interrupt the error closing the turn is its receipt, not a failure. */
const INTERRUPT_WINDOW_MS = 15_000;

/** A newest page's size when none is asked for, in main-transcript blocks. */
export const TRANSCRIPT_PAGE = 60;

const blankTail = (): TranscriptTail => ({
  busy: false,
  currentTool: null,
  openBlock: null,
  streams: {},
  streaming: "",
  thinkingClosing: false,
  thinkingSince: null,
  thinkingStream: "",
});

const blankFacts = (): TranscriptFacts => ({
  commands: { names: [], skills: [], detailed: null },
  harness: null,
  inits: 0,
  initialized: false,
  lastCompaction: null,
  lastTurnFailed: false,
  model: null,
  permissionMode: null,
  sdkStatus: null,
  sessionId: null,
  tooling: null,
  totalCost: null,
  turnsEnded: 0,
});

/** FNV-1a over a frame's JSON: the id of a block whose frame carries no uuid. */
const frameHash = (frame: unknown): string =>
  fnv1a(JSON.stringify(frame)).toString(36);

/**
 * A block onto a branch's transcript unless one with its id is already there:
 * an id names one block. Whether it was added.
 */
const holdOnce = (sink: TranscriptBlock[], block: TranscriptBlock): boolean => {
  if (sink.some((held) => held.id === block.id)) {
    return false;
  }
  sink.push(block);
  return true;
};

/** A frame's branch events in order: the subagents its calls start, then the branch it moved. */
const branchEvents = (mapping: FrameMapping): BranchEvent[] =>
  mapping.branch ? [...mapping.spawns, mapping.branch] : mapping.spawns;

/** A branch's state without its blocks: what an event carries. */
const branchState = ({ blocks: _, ...state }: BranchState): TranscriptBranch =>
  state;

/** How many rows before one of the hub's lines its anchor names, the nearest first. */
const ANCHOR_ROWS = 8;

/**
 * One of the hub's own lines in a session's transcript (an account move, a
 * line its machine said, fleet watch's, a fresh start), as a read places it:
 * after the row it followed when it was first placed. Its anchor names the
 * rows before it then, the nearest first, so a row only the live stream
 * drew (a turn's end) is passed over for the next one a read holds.
 */
export interface HubLine {
  /**
   * The rows it followed when first placed, the nearest first: it stands
   * after the first of them the read holds. Null: never placed yet.
   */
  after: readonly string[] | null;
  /** When it was written, ms epoch: where a line never placed is put, once. */
  at: number;
  /** The line, as a stored transcript entry carries it. */
  entry: SessionMessage;
}

/** A line a read placed that its anchor did not: its id, and the anchor it keeps from now on. */
export interface LinePlaced {
  after: string[];
  id: string;
}

/** The ids of the rows before `rows[at]`, the nearest first: a line's anchor ({@link HubLine}). */
const precedingIds = (rows: readonly TranscriptBlock[], at: number): string[] =>
  rows
    .slice(Math.max(0, at - ANCHOR_ROWS), at)
    .map((row) => row.id)
    .reverse();

/**
 * Where a line goes among `rows`: after its anchor, else before the first row
 * dated after it (a send by its record, core `clockOf`), else at the end;
 * past any line this pass put there.
 */
function placeAt(
  rows: readonly TranscriptBlock[],
  records: Record<string, SendRecord>,
  line: HubLine,
  anchor: string | undefined,
  thisPass: ReadonlySet<string>
): number {
  let at =
    anchor === undefined
      ? rows.findIndex((row) => (clockOf(row, records) ?? line.at) > line.at)
      : rows.findIndex((row) => row.id === anchor) + 1;
  if (at < 0) {
    at = rows.length;
  }
  while (at < rows.length && thisPass.has(rows[at].id)) {
    at += 1;
  }
  return at;
}

/**
 * The hub's lines into a read's rows, oldest first, each after the first row
 * its anchor names that the read holds, after any line already placed
 * there; one never placed, or whose anchor names none of them, goes where
 * its clock puts it (before the first row stored after it), once, and is
 * returned with the anchor it keeps from then on. A line already held
 * (`held`, or one standing between two conversations in the read) is left
 * where it is.
 *
 * A read of a window of the conversation (`complete` false: older rows are
 * not read yet) places only the lines that are its own: one its anchor puts
 * among its rows, or one written at or after its first row's time (an
 * anchor older than that was never one: a line is placed after the rows
 * before it as it was written). The rest are `pending`, for the read of the
 * older window that holds them.
 */
function placeLines(
  instanceId: string,
  rows: TranscriptBlock[],
  records: Record<string, SendRecord>,
  lines: readonly HubLine[],
  complete: boolean,
  held: ReadonlySet<string> = new Set()
): { placed: LinePlaced[]; pending: HubLine[] } {
  const placed: LinePlaced[] = [];
  const pending: HubLine[] = [];
  const ids = new Set(rows.map((row) => row.id));
  const thisPass = new Set<string>();
  const firstAt = rows.find((row) => row.timestamp !== undefined)?.timestamp;
  const since = firstAt === undefined ? undefined : Date.parse(firstAt);
  for (const line of [...lines].sort((a, b) => a.at - b.at)) {
    const { entry } = line;
    const said = entry.type === "system" ? entry.message : entry;
    if (!isNeutralMessage(said)) {
      continue;
    }
    const blocks = mapFrame(instanceId, said, () => entry.uuid).blocks.filter(
      (block) => !(ids.has(block.id) || held.has(block.id))
    );
    const [first] = blocks;
    if (!first) {
      continue;
    }
    const anchor = line.after?.find((id) => ids.has(id));
    if (
      anchor === undefined &&
      !complete &&
      (since === undefined || line.at < since)
    ) {
      pending.push(line);
      continue;
    }
    for (const block of blocks) {
      block.timestamp = storedAt(entry);
    }
    const at = placeAt(rows, records, line, anchor, thisPass);
    rows.splice(at, 0, ...blocks);
    for (const block of blocks) {
      ids.add(block.id);
      thisPass.add(block.id);
    }
    if (anchor === undefined) {
      placed.push({ id: first.id, after: precedingIds(rows, at) });
    }
  }
  return { placed, pending };
}

/**
 * A held row as a read gives it: the read's, keeping what only the live
 * stream measured (how long a reasoning block ran); the held one when the
 * read says the same, or does not hold it.
 */
function restated(
  held: TranscriptBlock,
  read: TranscriptBlock | undefined
): TranscriptBlock {
  if (!read || read === held) {
    return held;
  }
  const duration = held.metadata?.thinkingDurationMs;
  const next =
    duration !== undefined && read.metadata?.thinkingDurationMs === undefined
      ? {
          ...read,
          metadata: { ...read.metadata, thinkingDurationMs: duration },
        }
      : read;
  return Bun.deepEquals(next, held) ? held : next;
}

/**
 * THE ORDER OF A TRANSCRIPT READ AGAIN: the stored conversation's. The hub
 * hears a session's frames and sends as they reach it, which is not always
 * the order they happened in, nor all of them: a machine's agent killed with
 * its link down takes what it had not said with it, and the message that
 * turn read is reported only after the note that resumes it. So every row a
 * read names stands where the read has it, whatever order it was heard in,
 * and the rows it brings stand among them.
 *
 * A held row the read lacks (a turn's end, an interrupt's receipt, a hub
 * line) stays after the row it followed, past what the read brings there
 * that is dated before it ({@link clockOf}; a send still waiting for its
 * read, by when the hub took it).
 *
 * A read of a window (`complete` false) says nothing of what stands before
 * the first held row it names: those rows came with older windows, and one
 * the window names again (a send handed over a second time) stays where it
 * was first named, as {@link TranscriptBuilder.prepend} puts it.
 */
function inStoredOrder(
  held: readonly TranscriptBlock[],
  read: readonly TranscriptBlock[],
  records: Record<string, SendRecord>,
  complete: boolean
): TranscriptBlock[] {
  const dateOf = (row: TranscriptBlock): number | undefined => {
    const send = records[row.id];
    return clockOf(row, records) ?? (send && Date.parse(send.acceptedAt));
  };
  const named = new Map(read.map((row) => [row.id, row]));
  const known = new Map(held.map((row) => [row.id, row]));
  const first = complete ? undefined : read.find(({ id }) => known.has(id));
  const opens = first ? held.findIndex(({ id }) => id === first.id) : 0;
  const next = held
    .slice(0, opens)
    .map((row) => restated(row, named.get(row.id)));
  const older = new Set(next.map((row) => row.id));
  // The held rows the read lacks, by the row it names that they followed;
  // `waiting` starts as those that followed none.
  const followers = new Map<string, TranscriptBlock[]>();
  let waiting: TranscriptBlock[] = [];
  let run = waiting;
  for (const row of held.slice(opens)) {
    if (named.has(row.id)) {
      run = [];
      followers.set(row.id, run);
    } else {
      run.push(row);
    }
  }
  for (const row of read) {
    if (older.has(row.id)) {
      continue;
    }
    const was = known.get(row.id);
    if (was) {
      next.push(...waiting, restated(was, row));
      waiting = followers.get(row.id) ?? [];
      continue;
    }
    const at = dateOf(row) ?? Number.POSITIVE_INFINITY;
    const later = waiting.findIndex(
      (one) => (dateOf(one) ?? Number.NEGATIVE_INFINITY) > at
    );
    next.push(...waiting.splice(0, later < 0 ? waiting.length : later), row);
  }
  next.push(...waiting);
  return next;
}

/** The longest run of `seq` that only ever rises, as a set of its values. */
function risingRun(seq: number[]): Set<number> {
  const tails: number[] = [];
  const tailAt: number[] = [];
  const parent = new Array<number>(seq.length).fill(-1);
  seq.forEach((value, i) => {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      // biome-ignore lint/suspicious/noBitwiseOperators: integer midpoint
      const mid = (lo + hi) >> 1;
      if (tails[mid] < value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    tails[lo] = value;
    tailAt[lo] = i;
    parent[i] = lo > 0 ? tailAt[lo - 1] : -1;
  });
  const kept = new Set<number>();
  for (let i = tailAt[tails.length - 1] ?? -1; i >= 0; i = parent[i]) {
    kept.add(seq[i]);
  }
  return kept;
}

/** Every field of a session's tail ({@link TranscriptTail}). */
const TAIL_KEYS = everyOf<keyof TranscriptTail>()([
  "busy",
  "currentTool",
  "openBlock",
  "streaming",
  "streams",
  "thinkingClosing",
  "thinkingSince",
  "thinkingStream",
]);

/** Every fact of a session ({@link TranscriptFacts}). */
const FACT_KEYS = everyOf<keyof TranscriptFacts>()([
  "commands",
  "harness",
  "initialized",
  "inits",
  "lastCompaction",
  "lastTurnFailed",
  "model",
  "permissionMode",
  "sdkStatus",
  "sessionId",
  "tooling",
  "totalCost",
  "turnsEnded",
]);

/**
 * `value`, a patch's word on `key`, written to `target` and kept in
 * `changed` when it moved from what `target` holds (`same` says); a patch
 * that says nothing of `key` moves nothing.
 */
const moveKey = <T, K extends keyof T>(
  target: T,
  changed: Partial<T>,
  key: K,
  value: T[K] | undefined,
  same: (was: T[K], now: T[K]) => boolean
): void => {
  if (value === undefined || same(target[key], value)) {
    return;
  }
  target[key] = value;
  changed[key] = value;
};

export class TranscriptBuilder {
  readonly instanceId: string;
  /** The harness's rows, with a placeholder where each send was read or stored. */
  private rows: TranscriptBlock[] = [];
  private rowIds = new Set<string>();
  /** The hub's record of every send this transcript knows of, by uuid. */
  private records: Record<string, SendRecord> = {};
  private branches = new Map<string, BranchState>();
  /** What is served: the rows with every send in its place. */
  private placed: TranscriptBlock[] = [];
  private queued: TranscriptBlock[] = [];
  /**
   * Blocks an older window moved to where it first names them
   * ({@link prepend}), each to the block that followed it where it was: a
   * page asked before a moved block is a page before that one, so a reader
   * whose cursor was the moved block misses none of what lay between.
   */
  private readonly movedFrom = new Map<string, string | null>();
  /** The uuids a history read carried: a frame replayed behind it is not news. */
  private readonly seeded = new Set<string>();
  /** How many reads this transcript has merged: the first is the transcript, and says nothing. */
  private reads = 0;
  /**
   * The rows held as what is held was first in doubt ({@link openGap}), until
   * a read is merged: rows the stored conversation has may be missing after
   * them, and only after them. Null: none is.
   */
  private beforeGap: ReadonlySet<string> | null = null;
  /**
   * Whether the rows held reach back to the conversation's start. A
   * transcript is read a window at a time from the newest back
   * ({@link prepend}); until the oldest is in, a page that reaches the front
   * of what is held still names a cursor, and the hub reads on.
   */
  #complete = true;
  private get complete(): boolean {
    return this.#complete;
  }
  /** The hub's lines that belong to rows not read yet ({@link placeLines}). */
  private pendingLines: HubLine[] = [];
  /**
   * The main-transcript blocks taken out on purpose and not back since (a
   * rewind's cut, a line taken back, a send replaced), by id: what the
   * newest page lists, for a client that missed their `block.remove`.
   */
  private readonly removed = new Set<string>();
  private tail = blankTail();
  private facts = blankFacts();
  /** When an interrupt was last carried to this session, epoch ms. */
  private interruptedAt = Number.NEGATIVE_INFINITY;
  /** The turns CawCo cut, and why (turn-cuts.ts): what each ended says its cause. */
  private cuts: TurnCut[] = [];
  private readonly now: () => number;

  /* The change being built: emitted together at the end of one apply. */
  private events: TranscriptEvent[] = [];
  private tailPatch: Partial<TranscriptTail> = {};
  private factsPatch: Partial<TranscriptFacts> = {};
  private movedBranches = new Set<string>();

  constructor(instanceId: string, now: () => number = Date.now) {
    this.instanceId = instanceId;
    this.now = now;
  }

  private stamp(): string {
    return new Date(this.now()).toISOString();
  }

  /**
   * The `/` menu the session's newest `init` listed, as the hub keeps it,
   * before anything is read: a stored transcript that holds no `init` (a
   * Claude session's file) still offers it (a read keeps it unless the
   * read lists one), as does every `init` the live frames bring after.
   */
  carryCommands(commands: { names: string[]; skills: string[] }): void {
    this.facts = {
      ...this.facts,
      commands: { ...this.facts.commands, ...commands },
    };
  }

  /**
   * The servers and tools the session's newest `init` announced, as the hub
   * keeps them, before anything is read: a stored transcript that holds no
   * `init` still says them, until an `init` read or live says its own.
   */
  carryTooling(tooling: BlockTooling): void {
    this.facts = { ...this.facts, tooling };
  }

  /** Whether a history read carried this uuid. */
  seen(uuid: string | undefined): boolean {
    return uuid !== undefined && this.seeded.has(uuid);
  }

  /** Whether the main transcript holds row `id`, a send's place among them. */
  has(id: string): boolean {
    return this.rowIds.has(id);
  }

  /**
   * From here on, what the conversation stored may not have reached this
   * builder, until a read is merged ({@link merge}): the rows held now are
   * the ones that read has to go back to ({@link joins}). One already open
   * stays where it is.
   */
  openGap(): void {
    if (this.reads > 0) {
      this.beforeGap ??= new Set(this.rowIds);
    }
  }

  /** Whether rows may be missing from what is held ({@link openGap}). */
  get gapped(): boolean {
    return this.beforeGap !== null;
  }

  /**
   * Whether a window of the stored conversation goes back to what was held
   * before the gap, so that nothing stands between the two: it names a row
   * held then. A row heard since says nothing, as the gap is before it; nor
   * does a send, which a window can name again far from where it was first
   * read (handed over a second time, {@link inStoredOrder}). The first read
   * has nothing to go back to, and neither has a rewind's (`cut`) that
   * names nothing held: all of it goes ({@link merge}).
   */
  joins(entries: SessionMessage[], cut = false): boolean {
    const { beforeGap } = this;
    if (beforeGap === null) {
      return true;
    }
    const { rows } = this.build(entries);
    return (
      rows.some((row) => row.type !== "send.ref" && beforeGap.has(row.id)) ||
      (cut && !rows.some((row) => this.rowIds.has(row.id)))
    );
  }

  /** What is served that came after the gap opened, each taken out: a screen without them reads back to what stood before it. */
  withoutSinceGap(): TranscriptEvent[] {
    return this.placed.flatMap(({ id }) =>
      this.beforeGap?.has(id) ? [] : [{ type: "block.remove" as const, id }]
    );
  }

  /** How many main-transcript blocks are served. */
  get size(): number {
    return this.placed.length;
  }

  /* ---------------------------------------------------------- history — */

  /**
   * A stored transcript read from its machine, with the records of the sends
   * it holds and the hub's own lines, MERGED into what this builder holds,
   * in the order the conversation is stored in ({@link inStoredOrder}).
   *
   * - The first read is the transcript, and it says nothing: no page was
   *   served before it (hub transcripts.ts `page` reads first). What a
   *   follower heard before it (a send's record while the history could
   *   not be read) is in its records, and that follower reads its page.
   * - A later read gives each row it names its word (a tool call that took
   *   its result) and its place, and brings the rows not held yet. A row held
   *   that the read lacks stays: a live-only row (a turn's end, an
   *   interrupt's receipt), or one the read dropped, is never taken out by a
   *   read. `cut` (a rewind) is the one exception: what is held after the
   *   last row the read holds, and the read lacks, goes, each with its
   *   `block.remove`.
   *
   * Each of the hub's lines stands after the row it followed when it was
   * first placed ({@link HubLine}); one never placed is placed by its clock,
   * once, and said back in `placed` for the hub to keep. The live tail is
   * dropped (what the partials painted is in the read now) and the facts a
   * read can state are taken from it. Returns the changes, in order. The
   * read goes back to what was held before the gap ({@link joins}), and
   * closes it.
   */
  merge(
    entries: SessionMessage[],
    records: Record<string, SendRecord>,
    lines: readonly HubLine[] = [],
    cut = false,
    complete = true
  ): { events: TranscriptEvent[]; placed: LinePlaced[]; front: boolean } {
    const { rows: read, branches } = this.build(entries);
    this.hold(entries, records);
    const { placed, pending } = placeLines(
      this.instanceId,
      read,
      this.records,
      lines,
      complete,
      this.reads === 0 ? undefined : this.rowIds
    );
    this.pendingLines = [
      ...this.pendingLines.filter(
        (line) => !pending.some((one) => one.entry.uuid === line.entry.uuid)
      ),
      ...pending,
    ];
    const init = read.findLast((row) => row.type === "system.init");
    const commands = {
      ...this.facts.commands,
      names: init?.metadata?.slashCommands ?? this.facts.commands.names,
      skills: init?.metadata?.skills ?? this.facts.commands.skills,
    };
    const initialized = this.facts.initialized || entries.length > 0;
    this.reads += 1;
    this.beforeGap = null;
    if (this.reads === 1) {
      this.rows = read;
      this.rowIds = new Set(read.map((row) => row.id));
      this.branches = branches;
      this.#complete = complete;
      ({ blocks: this.placed, queued: this.queued } = placeSends(
        this.rows,
        this.records
      ));
      this.facts = { ...this.facts, commands, initialized };
      this.tail = { ...blankTail(), busy: this.tail.busy };
      return { events: [], placed, front: true };
    }
    this.mergeRows(read, cut, complete);
    this.mergeBranches(branches);
    this.setFacts({ commands, initialized });
    this.setTail({ ...blankTail(), busy: this.tail.busy });
    this.replace();
    // A read whose rows now open the transcript (a rewind to before what was
    // held) is where it begins: whether that is the conversation's start is
    // the read's word.
    const front = read.length > 0 && this.rows[0]?.id === read[0].id;
    if (front) {
      this.#complete = complete;
    }
    return { events: this.flush(), placed, front };
  }

  /**
   * An older window of the stored conversation, read after what is held
   * ({@link complete}: whether it reaches the conversation's start), put in
   * front of it. Windows start where nothing before them is still answered
   * (core `WindowAsk`), so its rows are what a whole read gives there, in
   * its order. Nothing served moves: what it puts in front is no change to a
   * client, which reads it with the older page; a served row that moves
   * for it (a failed send placed by its clock) is said. The hub's lines
   * that wait for it are placed in it ({@link placeLines}); `placed` holds
   * those their anchor did not.
   */
  prepend(
    entries: SessionMessage[],
    records: Record<string, SendRecord>,
    complete: boolean
  ): { events: TranscriptEvent[]; placed: LinePlaced[] } {
    const { rows: older, branches } = this.build(entries);
    // A row the older entries name too belongs where they first name it, as
    // a whole read puts it (`build`'s `put`: the first wins): a send the CLI
    // absorbed mid-turn and was handed again after a restart, its absorbed
    // line older than the window that holds its later record. The held row
    // moves (a `block.remove` here, its place in the older page).
    const again = new Set(
      older.filter((row) => this.rowIds.has(row.id)).map((row) => row.id)
    );
    for (const id of again) {
      const at = this.placed.findIndex((block) => block.id === id);
      if (at >= 0) {
        this.movedFrom.set(id, this.placed[at + 1]?.id ?? null);
      }
    }
    this.hold(entries, records);
    const { placed, pending } = placeLines(
      this.instanceId,
      older,
      this.records,
      this.pendingLines,
      complete,
      this.rowIds
    );
    this.pendingLines = pending;
    for (const [toolUseId, branch] of branches) {
      if (!this.branches.has(toolUseId)) {
        this.branches.set(toolUseId, branch);
      }
    }
    const init = older.findLast((row) => row.type === "system.init");
    if (init && !this.rows.some((row) => row.type === "system.init")) {
      this.facts = {
        ...this.facts,
        commands: {
          ...this.facts.commands,
          names: init.metadata?.slashCommands ?? this.facts.commands.names,
          skills: init.metadata?.skills ?? this.facts.commands.skills,
        },
      };
    }
    if (entries.length > 0 && !this.facts.initialized) {
      this.facts = { ...this.facts, initialized: true };
    }
    this.rows = [
      ...older,
      ...(again.size > 0
        ? this.rows.filter((row) => !again.has(row.id))
        : this.rows),
    ];
    for (const row of older) {
      this.rowIds.add(row.id);
    }
    this.#complete = complete;
    this.replace(true);
    return { events: this.flush(), placed };
  }

  /**
   * Whether a page of `limit` blocks ending before `before` (the newest when
   * absent) can be cut from what is held: there are that many before it, or
   * what is held reaches the conversation's start. False too when `before`
   * names a block not read yet.
   */
  /**
   * How many blocks the page ending before `before` (the newest when absent)
   * takes to reach the place `through` and `limit` more before it: undefined
   * while the place is not held. A place on a newer page takes `limit`.
   */
  spanThrough(
    through: string,
    limit: number,
    before?: string
  ): number | undefined {
    const at = this.placeOf(through);
    const end =
      before === undefined ? this.placed.length : this.indexOf(before);
    return at < 0 ? undefined : Math.max(0, end - at) + limit;
  }

  /**
   * Where the place `at` stands (core transcript-place.ts), or -1 while it is
   * not held: a record's block, by any id it goes by, or the call whose
   * branch holds it; for a time, the last block stored before it, or the
   * first of a conversation that starts after it.
   */
  private placeOf(at: string): number {
    if (isMoment(at)) {
      const moment = Date.parse(at);
      const before = this.placed.findLastIndex(
        ({ timestamp }) =>
          timestamp !== undefined && Date.parse(timestamp) < moment
      );
      return before < 0 && this.complete ? 0 : before;
    }
    const held = this.indexOf(at);
    if (held >= 0) {
      return held;
    }
    const block = this.placed.findLastIndex((one) => isRecordAt(one, at));
    if (block >= 0) {
      return block;
    }
    const branch = [...this.branches.values()].find(({ blocks }) =>
      blocks.some((one) => isRecordAt(one, at))
    );
    return branch
      ? this.placed.findLastIndex(
          ({ metadata }) => metadata?.toolId === branch.toolUseId
        )
      : -1;
  }

  holds(limit: number, before?: string): boolean {
    const end =
      before === undefined ? this.placed.length : this.indexOf(before);
    return end >= 0 && (this.complete || end >= limit);
  }

  /** A read's entries, seeded, and its send records where newer than those held. */
  private hold(
    entries: SessionMessage[],
    records: Record<string, SendRecord>
  ): void {
    for (const entry of entries) {
      this.seeded.add(entry.uuid);
    }
    for (const [uuid, record] of Object.entries(records)) {
      if (newer(this.records[uuid], record)) {
        this.records = { ...this.records, [uuid]: record };
      }
    }
  }

  /**
   * The read's rows into the held ones ({@link inStoredOrder}). `cut`: held
   * rows after the last one the read names, and that it lacks, go first.
   */
  private mergeRows(
    read: TranscriptBlock[],
    cut: boolean,
    complete: boolean
  ): void {
    let held = this.rows;
    if (cut) {
      const named = new Set(read.map((row) => row.id));
      const last = held.findLastIndex((row) => named.has(row.id));
      held = held.slice(0, last + 1);
    }
    this.rows = inStoredOrder(held, read, this.records, complete);
    this.rowIds = new Set(this.rows.map((row) => row.id));
  }

  /**
   * The read's branches into the held ones: a branch's state as the read
   * gives it, and each of its blocks not held yet onto it, said.
   */
  private mergeBranches(branches: Map<string, BranchState>): void {
    for (const [toolUseId, read] of branches) {
      const held = this.branches.get(toolUseId);
      const sink = held ?? { ...read, blocks: [] };
      if (!held) {
        this.branches.set(toolUseId, sink);
        this.movedBranches.add(toolUseId);
      } else if (!Bun.deepEquals(branchState(held), branchState(read))) {
        Object.assign(held, branchState(read));
        this.movedBranches.add(toolUseId);
      }
      for (const block of read.blocks) {
        if (holdOnce(sink.blocks, block)) {
          this.events.push({ type: "block.append", block });
        }
      }
    }
  }

  /**
   * A stored transcript's rows and branches, folded as the live path folds
   * frames: what {@link merge} merges.
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one pass folding every stored transcript entry kind, as the live path folds frames
  private build(entries: SessionMessage[]): {
    rows: TranscriptBlock[];
    branches: Map<string, BranchState>;
  } {
    const rows: TranscriptBlock[] = [];
    const rowIds = new Set<string>();
    const branches = new Map<string, BranchState>();
    const now = this.stamp();
    /** When each branch's own frames were stored: its first and its latest. */
    const heard = new Map<string, { first: string; last: string }>();
    const hear = (toolUseId: string, at: string): void => {
      const known = heard.get(toolUseId);
      if (!known) {
        heard.set(toolUseId, { first: at, last: at });
        return;
      }
      if (at < known.first) {
        known.first = at;
      }
      if (at > known.last) {
        known.last = at;
      }
    };
    // An id names one block: an entry the harness stored twice is drawn once.
    const put = (sink: TranscriptBlock[], block: TranscriptBlock): void => {
      if (sink !== rows) {
        holdOnce(sink, block);
        return;
      }
      if (!rowIds.has(block.id)) {
        rowIds.add(block.id);
        rows.push(block);
      }
    };
    for (const entry of entries) {
      // The one honest clock a replayed turn has. A branch is dated by its
      // entries too: started at its first, last heard at its latest, done at
      // the result that ends it. The read's own time stands in only for an
      // entry stored without one.
      const recorded = storedAt(entry);
      const at = recorded ?? now;
      // Sends, stored: each one's place, where its record draws it — the same
      // rows, under the same ids, the live stream drew, several where the
      // harness joined them into one entry.
      if (entry.sends) {
        for (const send of entry.sends) {
          put(rows, sendRef(this.instanceId, send, entry.uuid));
        }
        continue;
      }
      // A compaction's summary is the harness's note, whichever role its
      // harness stored it in: never the reader's turn or the agent's answer.
      if (entry.compactSummary) {
        put(
          rows,
          compactSummaryRow(entry, {
            id: entry.uuid,
            instanceId: this.instanceId,
            ...(recorded ? { timestamp: recorded } : {}),
            sdkUuid: entry.uuid,
          })
        );
        continue;
      }
      // A user turn the hub has no record of — typed into the harness itself,
      // or from before the hub kept records — is the harness's own row.
      const opening = turnStart(entry);
      if (opening) {
        put(
          rows,
          sentRow(opening.text, entry.message, {
            id: entry.sourceUuid ?? entry.uuid,
            instanceId: this.instanceId,
            ...(recorded ? { timestamp: recorded } : {}),
            sdkUuid: entry.uuid,
          })
        );
        continue;
      }
      // A `system` entry holds the frame the live stream carried for the same
      // record, so it is drawn by that frame's own mapping.
      const said = entry.type === "system" ? entry.message : entry;
      if (!isNeutralMessage(said)) {
        continue;
      }
      const mapping = mapFrame(this.instanceId, said, () => entry.uuid);
      for (const event of branchEvents(mapping)) {
        applyBranchEvent(branches, this.instanceId, event, at);
      }
      // A task event the subagent itself reported is one of its own frames.
      if (entry.type === "system" && mapping.branch?.toolUseId) {
        hear(mapping.branch.toolUseId, at);
      }
      // The entry's own recorded time, not the frame's.
      for (const block of mapping.blocks) {
        block.timestamp = recorded;
      }
      const owner = mapping.agentId
        ? branchFor(branches, this.instanceId, mapping.agentId, at)
        : undefined;
      if (owner) {
        hear(owner.toolUseId, at);
      }
      const sink = owner ? owner.blocks : rows;
      const dated = Date.parse(at);
      // A real subagent's "task done" line yields to its branch card.
      for (const block of mapping.blocks) {
        this.causeOf(block, dated);
        if (
          !suppressesTaskLine(branches, sink, block, mapping.branch?.toolUseId)
        ) {
          put(sink, block);
        }
      }
      for (const result of mapping.toolResults) {
        if (result.launch && spawnsSubagent(sink, result.toolId)) {
          applyBranchEvent(
            branches,
            this.instanceId,
            { toolUseId: result.toolId, status: "running" },
            at
          );
          continue;
        }
        applyToolResult(sink, this.throughCut(result));
        // The Task call's own tool_result is the authoritative end of its branch.
        const branch = branches.get(result.toolId);
        if (!branch) {
          continue;
        }
        branch.status = result.isError ? "error" : "complete";
        branch.completedAt ??= at;
        if (result.isError) {
          branch.error ??= result.result;
        } else {
          branch.result ??= result.result;
        }
      }
    }
    // Nothing further will arrive for what was stored; anything still open
    // ended with it rather than being live. A branch whose own frames were
    // stored ran from the first of them to the last: the call that started it
    // and the result that answered it are the parent's, and one result entry
    // can answer several calls at once, long after some of them finished. A
    // branch stored without frames of its own keeps the call and the result.
    for (const branch of branches.values()) {
      if (branch.status !== "error" && branch.status !== "complete") {
        branch.status = "complete";
      }
      const own = heard.get(branch.toolUseId);
      if (own) {
        branch.startedAt = own.first;
        branch.lastEventAt = own.last;
        branch.completedAt = own.last;
      } else {
        branch.completedAt ??= branch.lastEventAt ?? branch.startedAt;
      }
    }
    return { rows, branches };
  }

  /* ------------------------------------------------------------- live — */

  /** An interrupt was carried to this session: the error closing its turn is the stop. */
  noteInterrupt(
    at: number = this.now(),
    cause?: string,
    asked: readonly string[] = []
  ): TurnCut | undefined {
    this.interruptedAt = at;
    if (!cause) {
      return;
    }
    const cut: TurnCut = { at, calls: this.runningCalls(), cause, asked };
    this.cuts.push(cut);
    return cut;
  }

  /** The calls still running, by id: the main loop's and every subagent's, none answered yet. */
  private runningCalls(): string[] {
    const running = (blocks: readonly TranscriptBlock[]): string[] =>
      blocks.flatMap((block) =>
        (block.type === "tool.use" || block.type === "tool.handoff") &&
        block.metadata?.toolStatus === "pending" &&
        block.metadata.toolId
          ? [block.metadata.toolId]
          : []
      );
    return [
      ...running(this.rows),
      ...[...this.branches.values()].flatMap((branch) =>
        running(branch.blocks)
      ),
    ];
  }

  /**
   * The cuts the hub kept for this session (hub db `turn_cuts`), before
   * anything is read: a stored transcript read later says each one's cause
   * on what it ended, as the live frames do.
   */
  carryCuts(cuts: readonly TurnCut[]): void {
    this.cuts = [...cuts, ...this.cuts];
  }

  /**
   * `result` as the cut that ended it says, when one did: a failed answer to
   * a call that was running as the cut came (turn-cuts.ts `cutOf`). The
   * harness's words for it ("rejected", "aborted") were no answer of anyone's.
   */
  private throughCut(result: ToolResult): ToolResult {
    const cut = result.isError ? cutOf(this.cuts, result.toolId) : undefined;
    if (!cut) {
      return result;
    }
    const words = cut.asked?.includes(result.toolId)
      ? turnCutWords.asked
      : turnCutWords.call;
    return { ...result, result: words(cut.cause), cutBy: cut.cause };
  }

  /** An interrupted line, dated `at`, says the cut it is: "Interrupted by your Stop". */
  private causeOf(block: TranscriptBlock, at: number): void {
    if (block.type !== "ui.interrupted") {
      return;
    }
    const cut = cutAt(this.cuts, at);
    if (!cut) {
      return;
    }
    const words = turnCutWords.line(cut.cause);
    block.content = words;
    block.metadata = {
      ...block.metadata,
      noteTitle: words,
      toolCut: cut.cause,
    };
  }

  /**
   * One live frame, folded in. Returns the changes it made, in order.
   * `hubLine`: it is one of the hub's own lines ({@link applyLine}).
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one state machine over everything a frame can move, as the dashboard's frame handler was
  applyFrame(
    frame: NeutralMessage,
    harness?: string,
    hubLine = false
  ): TranscriptEvent[] {
    if (harness && harness !== this.facts.harness) {
      this.setFacts({ harness });
    }
    if (frame.type === "system" && frame.subtype === STREAM_SO_FAR) {
      return this.restream(frame.partials ?? [], frame.message_id);
    }
    const now = this.now();
    const mapping = mapFrame(this.instanceId, frame, () => frameHash(frame));
    for (const event of branchEvents(mapping)) {
      const moved = applyBranchEvent(
        this.branches,
        this.instanceId,
        event,
        this.stamp()
      );
      if (moved) {
        this.movedBranches.add(moved.toolUseId);
      }
    }
    // Cost rides every result frame, cumulative across the run.
    if (mapping.cost !== undefined) {
      this.setFacts({ totalCost: mapping.cost });
    }
    // A subagent's turns belong to its branch, not to the main transcript.
    const branch = mapping.agentId ? this.branchOf(mapping.agentId) : undefined;
    const sink = branch ? branch.blocks : this.rows;

    // The turn's own thinking message is about to land: the measured start of
    // that block becomes its duration. One thinking message consumes it; more
    // than one in a frame shares no honest split.
    if (
      frame.type === "assistant" &&
      !mapping.agentId &&
      this.tail.thinkingSince !== null
    ) {
      const settled = mapping.blocks.filter(
        (block) => block.type === "thinking"
      );
      if (settled.length === 1 && settled[0].metadata) {
        settled[0].metadata.thinkingDurationMs = now - this.tail.thinkingSince;
      }
    }

    for (const block of mapping.blocks) {
      if (block.type === "system.init") {
        this.init(block);
        continue;
      }
      // A compaction just landed: the dock needs the fact and the size.
      if (block.type === "system.compact_boundary") {
        this.setFacts({
          lastCompaction: {
            at: now,
            preTokens: block.metadata?.preTokens ?? 0,
            trigger: block.metadata?.trigger === "manual" ? "manual" : "auto",
            // Read back from a harness that stores it: how it ended.
            ...(block.metadata?.compactResult
              ? {
                  result: block.metadata.compactResult,
                  error: block.metadata.compactError,
                  ...(block.metadata.compactFailure
                    ? { failure: block.metadata.compactFailure }
                    : {}),
                }
              : {}),
          },
        });
      }
      // An id the SDK took but could not honour: what answers instead.
      if (block.type === "system.model_fallback") {
        this.setFacts({ model: block.metadata?.model ?? this.facts.model });
      }
      // A real subagent's `task_notification` names a branch that already
      // exists — its completion is the branch card.
      if (
        suppressesTaskLine(
          this.branches,
          sink,
          block,
          mapping.branch?.toolUseId
        )
      ) {
        continue;
      }
      // The harness said the turn was cut short — its interrupt line, just
      // drawn — and the result closing that turn is the line's receipt.
      if (
        frame.type === "result" &&
        !mapping.agentId &&
        this.rows.at(-1)?.type === "ui.interrupted"
      ) {
        continue;
      }
      // A `result.error` in the shadow of an interrupt is the receipt of a
      // deliberate stop, not a failure: the quiet one-word line.
      if (
        block.type === "result.error" &&
        now - this.interruptedAt <= INTERRUPT_WINDOW_MS
      ) {
        block.type = "ui.interrupted";
        block.metadata = { ...block.metadata, noteTitle: "Interrupted" };
      }
      this.causeOf(block, now);
      this.append(branch, block, hubLine);
    }
    if (mapping.changedCall) {
      this.foldChanged(branch, mapping.changedCall);
    }
    for (const result of mapping.toolResults) {
      this.foldResult(branch, result);
    }

    // The whole `/` menu again, pushed when what is on disk changed.
    if (mapping.commands) {
      const { commands } = mapping;
      this.setFacts({
        commands: {
          names: commands.map((command) => command.name),
          detailed: commands,
          skills: commands.some((command) => command.kind)
            ? commands
                .filter((command) => command.kind === "skill")
                .map((command) => command.name)
            : this.facts.commands.skills,
        },
      });
    }
    // `undefined` is "this frame said nothing about it"; `null` is the session
    // saying it stopped.
    if (mapping.status !== undefined) {
      this.setFacts({ sdkStatus: mapping.status });
    }
    if (mapping.compaction) {
      this.setFacts({
        lastCompaction: {
          at: now,
          preTokens: this.facts.lastCompaction?.preTokens ?? 0,
          trigger: this.facts.lastCompaction?.trigger ?? "auto",
          result: mapping.compaction.result,
          error: mapping.compaction.error,
          ...(mapping.compaction.failure
            ? { failure: mapping.compaction.failure }
            : {}),
        },
      });
    }

    if (mapping.currentTool && !mapping.agentId) {
      this.setTail({ currentTool: mapping.currentTool });
    }
    this.foldStream(mapping, now, true);
    // The turn's own messages are in the transcript, which is where the
    // reasoning is read from now.
    if (frame.type === "assistant" && !mapping.agentId) {
      this.clearTurnPhase();
    }
    const answered = this.tail.currentTool?.toolId;
    if (mapping.toolResults.some((result) => result.toolId === answered)) {
      this.setTail({ currentTool: null });
    }
    if (mapping.failedTurn !== undefined) {
      this.setFacts({ lastTurnFailed: mapping.failedTurn });
    }
    if (mapping.endsTurn) {
      this.setTail({ busy: false, currentTool: null });
      this.setFacts({
        sdkStatus: null,
        turnsEnded: this.facts.turnsEnded + 1,
      });
      this.clearTurnPhase();
    } else if (
      // The main loop's frames only, as the daemon reads a turn (agent
      // claude.ts `runsTurn`): a subagent writing on after its session's
      // turn ended is its branch's news, not a turn.
      !mapping.agentId &&
      (mapping.delta ||
        mapping.currentTool ||
        // A turn that opens on a long reasoning block sends neither text nor a
        // tool call for minutes; the block itself is the evidence.
        mapping.blockStart ||
        mapping.thinkingDelta ||
        mapping.blocks.some(
          (block) => block.type === "assistant" || block.type === "thinking"
        ))
    ) {
      // Frames are the evidence it is working, whoever sent the turn.
      this.setTail({ busy: true });
    }
    return this.flush();
  }

  /**
   * The hub's word on one send. Read, it takes its place where the word
   * arrives — after everything said so far, before whatever the model says
   * about it — unless a history read already found where it was stored, or
   * finds it later ({@link merge}). An older word than the one in hand
   * changes nothing.
   */
  applyRecord(record: SendRecord): TranscriptEvent[] {
    if (!newer(this.records[record.uuid], record)) {
      return [];
    }
    this.records = { ...this.records, [record.uuid]: record };
    this.events.push({ type: "send", record });
    if (record.state === "read" && !this.rowIds.has(record.uuid)) {
      this.rows.push(sendRef(this.instanceId, record.uuid));
      this.rowIds.add(record.uuid);
    }
    this.replace();
    return this.flush();
  }

  /**
   * One of the hub's own lines, folded in as a frame is ({@link applyFrame});
   * one already here takes what it says now, where it stands.
   * `after`: the rows it follows now, the nearest first, when this placed it
   * (what the hub keeps, so a later read puts it here again,
   * {@link HubLine}); null when it was already here (a line said again in
   * its place).
   */
  applyLine(
    frame: NeutralMessage,
    harness?: string
  ): { events: TranscriptEvent[]; after: string[] | null } {
    const id = uuidOf(frame);
    const known = id === undefined || this.rowIds.has(id);
    const events = this.applyFrame(frame, harness, true);
    const at = known ? -1 : this.rows.findIndex((row) => row.id === id);
    return { events, after: at < 0 ? null : precedingIds(this.rows, at) };
  }

  /** One of the hub's own lines taken back: its row is no longer drawn. */
  removeLine(id: string): TranscriptEvent[] {
    this.dropRow(id);
    return this.flush();
  }

  /**
   * The reply being written, whole so far ({@link STREAM_SO_FAR}): what the
   * partials painted is replaced by these, which an agent kept since its
   * message began while no hub may have been listening. A row the harness
   * stored of that same message while writing it (`messageId`) goes: the
   * partials draw it, and its final frame draws it whole. One change: the
   * tail as the partials leave it.
   */
  private restream(
    partials: NeutralMessage[],
    messageId: string | undefined
  ): TranscriptEvent[] {
    if (messageId) {
      for (const row of this.rows.filter(
        (held) =>
          held.sdkUuid === messageId &&
          !held.parentToolUseId &&
          (held.type === "assistant" || held.type === "thinking")
      )) {
        this.dropRow(row.id);
      }
      // Its final frame is news now, also behind the read that carried it.
      this.seeded.delete(messageId);
    }
    const now = this.now();
    Object.assign(this.tail, {
      openBlock: null,
      streams: {},
      streaming: "",
      thinkingClosing: false,
      thinkingSince: null,
      thinkingStream: "",
    });
    for (const partial of partials) {
      this.foldStream(
        mapFrame(this.instanceId, partial, () => ""),
        now,
        false
      );
    }
    const {
      currentTool,
      openBlock,
      streams,
      streaming,
      thinkingClosing,
      thinkingSince,
      thinkingStream,
    } = this.tail;
    Object.assign(this.tailPatch, {
      busy: true,
      currentTool,
      openBlock,
      streams,
      streaming,
      thinkingClosing,
      thinkingSince,
      thinkingStream,
    });
    this.tail.busy = true;
    return this.flush();
  }

  /** The turn runs, by its agent's word and no frame: it is inside a call. */
  runTurn(): TranscriptEvent[] {
    this.setTail({ busy: true });
    return this.flush();
  }

  /** Ends the live tail without a frame: the process behind it is gone. */
  endTurn(): TranscriptEvent[] {
    this.setTail({ busy: false, currentTool: null });
    this.clearTurnPhase();
    return this.flush();
  }

  /* ---------------------------------------------------------- reading — */

  /**
   * A page of the main transcript, newest first: the `limit` blocks before
   * `before` (the newest when absent), widened back — by up to `limit` more —
   * to where a turn opens, so a page reads from the start of a turn and a run
   * of the reader's own turns is never split across two. With no turn opening
   * that near (one long agent turn), the page starts where the limit puts
   * it: tool results are folded into their calls, so no cut splits a pair.
   * The newest page carries the sends waiting, the tail and the facts too.
   * Undefined when `before` names no block this transcript holds.
   */
  page(
    limit: number,
    before?: string
  ): Omit<TranscriptPage, "where" | "seq"> | undefined {
    const end =
      before === undefined ? this.placed.length : this.indexOf(before);
    if (end < 0) {
      return undefined;
    }
    let start = this.pageStart(end, Math.max(1, limit));
    // A moved block never heads a page: its id as a cursor means where it
    // was ({@link movedFrom}), so the page takes it and what is before it.
    while (start > 0 && this.movedFrom.has(this.placed[start]?.id ?? "")) {
      start -= 1;
    }
    const blocks = this.placed.slice(start, end);
    const branches: TranscriptPageBranch[] = [];
    const listed = new Set<string>();
    for (const block of blocks) {
      const toolId = block.metadata?.toolId;
      const branch = toolId ? this.branches.get(toolId) : undefined;
      if (branch && !listed.has(branch.toolUseId)) {
        listed.add(branch.toolUseId);
        branches.push(branch);
      }
    }
    if (before === undefined) {
      // A branch no call on any page names still belongs to the session.
      const called = new Set(
        this.placed.flatMap((block) =>
          block.metadata?.toolId ? [block.metadata.toolId] : []
        )
      );
      for (const branch of this.branches.values()) {
        if (!(called.has(branch.toolUseId) || listed.has(branch.toolUseId))) {
          branches.push(branch);
        }
      }
      return {
        blocks,
        branches,
        cursor: this.cursorAt(start),
        queued: this.queued,
        tail: this.tail,
        facts: this.facts,
        ...(this.removed.size > 0 ? { removed: [...this.removed] } : {}),
      };
    }
    return {
      blocks,
      branches,
      cursor: this.cursorAt(start),
    };
  }

  /** The cursor of a page starting at `start`: its first block, unless it opens the conversation. */
  private cursorAt(start: number): string | null {
    if (start > 0 || !this.complete) {
      return this.placed[start]?.id ?? null;
    }
    return null;
  }

  /** Every main-transcript block and branch: the whole transcript at once. */
  whole(): { blocks: TranscriptBlock[]; branches: TranscriptPageBranch[] } {
    return { blocks: this.placed, branches: [...this.branches.values()] };
  }

  /* --------------------------------------------------------- internals — */

  private indexOf(id: string, hops = 0): number {
    const followed = this.movedFrom.get(id);
    if (followed !== undefined && hops < this.movedFrom.size) {
      return followed === null
        ? this.placed.length
        : this.indexOf(followed, hops + 1);
    }
    for (let i = this.placed.length - 1; i >= 0; i -= 1) {
      if (this.placed[i].id === id) {
        return i;
      }
    }
    return -1;
  }

  /**
   * Where a page of `span` blocks ending before `end` begins: the nearest turn
   * opening at or before `end - span`, looking back at most `span` further,
   * or `end - span` itself when there is none that near.
   */
  private pageStart(end: number, span: number): number {
    const start = Math.max(0, end - span);
    for (let at = start; at >= Math.max(0, start - span); at -= 1) {
      if (at === 0 || this.opensPage(at)) {
        return at;
      }
    }
    return start;
  }

  /**
   * Whether a page may begin at `index`: a block that opens a turn — the
   * reader's words, or another session's, a rule's, a delegate's — and, when
   * it is the reader's, one whose nearest row before it that says anything
   * is not also theirs.
   */
  private opensPage(index: number): boolean {
    const block = this.placed[index];
    if (
      block.parentToolUseId ||
      !(block.type === "user" || block.type.startsWith("user."))
    ) {
      return false;
    }
    if (block.type !== "user") {
      return true;
    }
    for (let i = index - 1; i >= 0; i -= 1) {
      const prior = this.placed[i];
      const silent =
        (prior.type === "assistant" || prior.type === "thinking") &&
        !prior.content.trim();
      if (!(silent || prior.type === "result.success")) {
        return prior.type !== "user";
      }
    }
    return true;
  }

  private branchOf(toolUseId: string): BranchState {
    const known = this.branches.has(toolUseId);
    const branch = branchFor(
      this.branches,
      this.instanceId,
      toolUseId,
      this.stamp()
    );
    if (!known) {
      this.movedBranches.add(toolUseId);
    }
    return branch;
  }

  /** The newest `init`: the session's own word on itself, never a row. */
  private init(block: TranscriptBlock): void {
    const meta = block.metadata;
    this.setFacts({
      sessionId: meta?.sessionId ?? this.facts.sessionId,
      // Re-emitted every turn and the session's own word on both settings.
      model: meta?.model ?? this.facts.model,
      permissionMode: meta?.permissionMode ?? this.facts.permissionMode,
      commands: {
        ...this.facts.commands,
        names: meta?.slashCommands ?? this.facts.commands.names,
        skills: meta?.skills ?? this.facts.commands.skills,
      },
      tooling: meta?.tooling ?? this.facts.tooling,
      initialized: true,
      inits: this.facts.inits + 1,
    });
  }

  /** A main-transcript row taken out, and said so. */
  private dropRow(id: string): void {
    const at = this.rows.findIndex((row) => row.id === id);
    if (at < 0) {
      return;
    }
    const [held] = this.rows.splice(at, 1);
    this.rowIds.delete(id);
    const shown = this.placed.indexOf(held);
    if (shown >= 0) {
      this.placed.splice(shown, 1);
    }
    this.removed.add(id);
    this.events.push({ type: "block.remove", id });
  }

  /**
   * What the partials say the model is writing right now, into the tail.
   * `say`: each delta goes out as it lands (`tail.append`); unsaid, the
   * caller states the tail it leaves ({@link restream}).
   */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one pass over every tail field a partial moves, main loop and branch alike
  private foldStream(mapping: FrameMapping, now: number, say: boolean): void {
    if (mapping.blockStart) {
      this.setTail({ openBlock: mapping.blockStart });
      // A fresh block of reasoning, not a continuation of the last one.
      if (mapping.blockStart === "thinking") {
        this.setTail({
          thinkingStream: "",
          thinkingClosing: false,
          thinkingSince: now,
        });
      }
    }
    if (mapping.thinkingDelta) {
      this.tail.thinkingStream += mapping.thinkingDelta;
      if (say) {
        this.events.push({
          type: "tail.append",
          thinking: mapping.thinkingDelta,
        });
      }
    }
    if (mapping.thinkingClosing) {
      this.setTail({ thinkingClosing: true });
    }
    if (mapping.blockStop) {
      this.setTail({ openBlock: null });
    }
    // The glance is empty until the full frame lands, so it never overwrites
    // one that already has the arguments in it.
    if (mapping.toolStarting && !this.tail.currentTool) {
      this.setTail({ currentTool: mapping.toolStarting });
    }
    // A subagent's deltas feed its branch's buffer, not the main loop's.
    if (mapping.agentId) {
      const held = this.tail.streams[mapping.agentId] ?? "";
      if (mapping.delta) {
        this.tail.streams = {
          ...this.tail.streams,
          [mapping.agentId]: held + mapping.delta,
        };
        if (say) {
          this.events.push({
            type: "tail.append",
            branch: { toolUseId: mapping.agentId, text: mapping.delta },
          });
        }
      }
      if (mapping.clearsStream && this.tail.streams[mapping.agentId]) {
        const { [mapping.agentId]: _, ...rest } = this.tail.streams;
        this.setTail({ streams: rest });
      }
      return;
    }
    if (mapping.delta) {
      this.tail.streaming += mapping.delta;
      if (say) {
        this.events.push({ type: "tail.append", streaming: mapping.delta });
      }
    }
    if (mapping.clearsStream && this.tail.streaming) {
      this.setTail({ streaming: "" });
    }
  }

  /** A block onto the end of its transcript: a branch's, or the main one. */
  private append(
    branch: BranchState | undefined,
    block: TranscriptBlock,
    hubLine: boolean
  ): void {
    if (branch) {
      if (holdOnce(branch.blocks, block)) {
        this.events.push({ type: "block.append", block });
      }
      return;
    }
    // A row already there — a frame replayed behind a history read — is not
    // said twice. One of the hub's own lines said again under its id is what
    // that line says now (a continuation's "Summarising…" turned into what
    // came of it): it is redrawn in its place.
    if (this.rowIds.has(block.id)) {
      if (hubLine) {
        this.restate(block);
      }
      return;
    }
    this.rows.push(block);
    this.rowIds.add(block.id);
    this.removed.delete(block.id);
    if (this.floats()) {
      this.replace();
    } else {
      this.placed.push(block);
      this.events.push({ type: "block.append", block });
    }
  }

  /** A main-transcript row replaced by `block`, its id's newer word, where it stands. */
  private restate(block: TranscriptBlock): void {
    const at = this.rows.findIndex((row) => row.id === block.id);
    if (at < 0) {
      return;
    }
    const held = this.rows[at];
    this.rows[at] = block;
    const shown = this.placed.indexOf(held);
    if (shown >= 0) {
      this.placed[shown] = block;
    }
    this.events.push({ type: "block.update", block });
  }

  /**
   * The row of call `toolId` in `branch`, or in the main transcript, as
   * `draw` makes it from the one held: a new block under the same id, as a
   * block once served is never changed in place.
   */
  private redrawCall(
    branch: BranchState | undefined,
    toolId: string,
    draw: (held: TranscriptBlock) => TranscriptBlock
  ): void {
    const sink = branch ? branch.blocks : this.rows;
    const at = sink.findLastIndex(
      (block) =>
        (block.type === "tool.use" || block.type === "tool.handoff") &&
        block.metadata?.toolId === toolId
    );
    if (at < 0) {
      return;
    }
    const held = sink[at];
    const next = draw(held);
    sink[at] = next;
    if (!branch) {
      const shown = this.placed.lastIndexOf(held);
      if (shown >= 0) {
        this.placed[shown] = next;
      }
    }
    this.events.push({ type: "block.update", block: next });
  }

  /** A call as a hook changed it, into its row, and into the tail while it runs. */
  private foldChanged(
    branch: BranchState | undefined,
    call: NeutralToolUse
  ): void {
    this.redrawCall(branch, call.id, (held) => callSaidAgain(held, call));
    const running = this.tail.currentTool;
    if (running?.toolId === call.id) {
      this.setTail({
        currentTool: {
          ...running,
          glance: getToolGlance(isRecord(call.input) ? call.input : undefined),
        },
      });
    }
  }

  /** A tool result into the call it answers. */
  private foldResult(
    branch: BranchState | undefined,
    result: ToolResult
  ): void {
    const sink = branch ? branch.blocks : this.rows;
    if (result.launch && spawnsSubagent(sink, result.toolId)) {
      const started = applyBranchEvent(
        this.branches,
        this.instanceId,
        { toolUseId: result.toolId, status: "running" },
        this.stamp()
      );
      if (started) {
        this.movedBranches.add(started.toolUseId);
      }
      return;
    }
    this.redrawCall(branch, result.toolId, (held) => {
      const next = { ...held };
      applyToolResult([next], this.throughCut(result));
      return next;
    });
    // The Task call's own result is the authoritative end of its branch, and
    // carries its full report.
    const spawned = this.branches.get(result.toolId);
    if (!spawned) {
      return;
    }
    spawned.status = result.isError ? "error" : "complete";
    spawned.completedAt ??= this.stamp();
    if (result.isError) {
      spawned.error = result.result;
    } else {
      spawned.result = result.result;
    }
    this.movedBranches.add(spawned.toolUseId);
  }

  /** Whether a failed send that was never stored is placed by what is around it. */
  private floats(): boolean {
    for (const record of Object.values(this.records)) {
      if (record.state === "failed" && !this.rowIds.has(record.uuid)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Every send in its place again, and the difference from what was served
   * as events: the rows kept in order stay, the rest leave and come back
   * after the block before them.
   */
  private replace(prepended = false): void {
    const { blocks: next, queued } = placeSends(this.rows, this.records);
    const before = this.placed;
    const position = new Map(next.map((block, i) => [block.id, i]));
    const order = before.flatMap((block) => {
      const at = position.get(block.id);
      return at === undefined ? [] : [at];
    });
    const kept = risingRun(order);
    const keptIds = new Set([...kept].map((i) => next[i].id));
    for (const block of before) {
      if (!keptIds.has(block.id)) {
        this.events.push({ type: "block.remove", id: block.id });
      }
      // Gone, not moved: a send replaced, a row a rewind cut.
      if (!position.has(block.id)) {
        this.removed.add(block.id);
      }
    }
    const held = new Map(before.map((block) => [block.id, block]));
    next.forEach((block, i) => {
      this.removed.delete(block.id);
      // Rows read in front of what was served are no change to it.
      if (prepended && !held.has(block.id)) {
        return;
      }
      if (!keptIds.has(block.id)) {
        this.events.push({
          type: "block.insert",
          block,
          after: i > 0 ? next[i - 1].id : null,
        });
        return;
      }
      const was = held.get(block.id);
      if (was !== block && !Bun.deepEquals(was, block)) {
        this.events.push({ type: "block.update", block });
      }
    });
    this.placed = next;
    if (!Bun.deepEquals(queued, this.queued)) {
      this.events.push({ type: "queue", blocks: queued });
    }
    this.queued = queued;
  }

  private clearTurnPhase(): void {
    this.setTail({
      openBlock: null,
      thinkingStream: "",
      thinkingClosing: false,
      thinkingSince: null,
    });
  }

  private setTail(patch: Partial<TranscriptTail>): void {
    for (const key of TAIL_KEYS) {
      moveKey(
        this.tail,
        this.tailPatch,
        key,
        patch[key],
        (was, now) => was === now
      );
    }
  }

  private setFacts(patch: Partial<TranscriptFacts>): void {
    for (const key of FACT_KEYS) {
      moveKey(this.facts, this.factsPatch, key, patch[key], (was, now) =>
        Bun.deepEquals(was, now)
      );
    }
  }

  /** The change built since the last flush, in order, and a clean slate. */
  private flush(): TranscriptEvent[] {
    const { events } = this;
    for (const toolUseId of this.movedBranches) {
      const branch = this.branches.get(toolUseId);
      if (branch) {
        events.push({ type: "branch", branch: { ...branchState(branch) } });
      }
    }
    if (Object.keys(this.tailPatch).length > 0) {
      events.push({ type: "tail", tail: this.tailPatch });
    }
    if (Object.keys(this.factsPatch).length > 0) {
      events.push({ type: "facts", facts: this.factsPatch });
    }
    this.events = [];
    this.tailPatch = {};
    this.factsPatch = {};
    this.movedBranches = new Set();
    return events;
  }
}
