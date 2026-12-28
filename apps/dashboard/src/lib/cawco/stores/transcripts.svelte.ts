/**
 * THE ONE WRITER of what a session's transcript shows: the hub's blocks as
 * its stream and its pages move them, merged into the rows held by id, each
 * where the conversation has it (core transcript-order.ts), with this tab's
 * own sends and the failure lines it saw placed among them.
 */

import { detach } from "@cawco/core/detach";
import { harnessNamed } from "@cawco/core/harness/kinds";
import type { SendRecord } from "@cawco/core/session-messages";
import { inStoredOrder } from "@cawco/core/transcript-order";
import type {
  TranscriptBlock,
  TranscriptBranch,
  TranscriptEvent,
  TranscriptFacts,
  TranscriptPage,
  TranscriptPageBranch,
  TranscriptTail,
} from "@cawco/core/transcript-types";
import type { SubagentState } from "#lib/utils/flow-types.js";
import { browser } from "$app/env";
import { noteChange } from "../repeated-keys";
import { type CommandState, detailsOf } from "../slash-commands";
import { warmCompactionMark } from "../transcript/compaction-mark";
import { holdsCompaction } from "../transcript/rows";
import type { Message, Rows } from "../types";
import { pulseOf } from "./board.svelte";
import { commandRecord, sendFailureNotices } from "./ledger.svelte";
import { equal } from "./same";
import { contextShown, refreshContext } from "./session-detail.svelte";
import { applyPulse, nextHistory, SessionState } from "./sessions.svelte";

/**
 * Each conversation's id as one string: every block names its conversation,
 * and a page parsed from JSON holds a copy of the id for each block (8,473
 * copies on a long one).
 */
const conversationIds = new Map<string, string>();

const oneId = (id: string): string => {
  const known = conversationIds.get(id);
  if (known !== undefined) {
    return known;
  }
  conversationIds.set(id, id);
  return id;
};

/** `block` as the store holds it: its conversation's id shared. */
const holdBlock = (block: Message): Message => ({
  ...block,
  instanceId: oneId(block.instanceId),
});

/**
 * THE ONE WRITER of what a session shows: the hub's blocks with this tab's
 * failure lines among them, then the sends waiting, then this tab's own sends
 * the hub has not taken.
 *
 * It also says whether the change was the conversation going on or its
 * history coming in, which only the writer knows: `history` moves with the
 * latter, and the transcript plays an arrival for a new row only where it
 * has not moved (transcript/arrivals.svelte.ts). History is what the caller
 * says it is (`read`: a page of the hub's, the newest or an older one, or its
 * backlog replayed), and a change at the very first row held, which is a
 * different transcript: a rewind to nothing, say.
 */
export function place(target: SessionState, read = false): void {
  const current = target.messages;
  const next = [
    ...withNotes(target.blocks, target.notes),
    ...target.queued,
    ...target.local,
  ];
  let same = 0;
  while (
    same < current.length &&
    same < next.length &&
    current[same] === next[same]
  ) {
    same += 1;
  }
  if (same === current.length && same === next.length) {
    return;
  }
  target.rev += 1;
  if (read || (same === 0 && current.length > 0)) {
    target.history = nextHistory();
  }
  target.messages = next;
}

/**
 * A row on screen, moved to what the hub says it is now: a new block in the
 * old one's place, under the same id, so the rows built on it stay where
 * they are and only what changed is drawn again — a tool call taking its
 * result, a send moving from waiting to read. A row this tab drew from its
 * own send keeps the pictures it sent: the hub names the same ones by its
 * media references, and trading one for the other would load them all
 * again. Null when nothing on the row moved.
 */
function adopted(was: Message, fresh: Message): Message | null {
  const drawn = was.metadata?.images;
  const pictures =
    drawn?.length === fresh.metadata?.images?.length &&
    drawn?.every((image) => image.src?.startsWith("data:"))
      ? { images: drawn }
      : {};
  const metadata = fresh.metadata && { ...fresh.metadata, ...pictures };
  const moved =
    was.type !== fresh.type ||
    was.content !== fresh.content ||
    was.state !== fresh.state ||
    was.queued !== fresh.queued ||
    was.sdkUuid !== fresh.sdkUuid ||
    was.timestamp !== fresh.timestamp ||
    was.toolCallId !== fresh.toolCallId ||
    !equal(was.metadata, metadata);
  return moved
    ? holdBlock({
        ...was,
        type: fresh.type,
        content: fresh.content,
        state: fresh.state,
        queued: fresh.queued,
        sdkUuid: fresh.sdkUuid,
        timestamp: fresh.timestamp,
        toolCallId: fresh.toolCallId,
        metadata,
      })
    : null;
}

/** The blocks with this tab's failure lines after the block each followed. */
function withNotes(blocks: Rows, notes: SessionState["notes"]): Rows {
  if (notes.length === 0) {
    return blocks;
  }
  const after = new Map<string | null, Message[]>();
  for (const { after: anchor, message } of notes) {
    after.set(anchor, [...(after.get(anchor) ?? []), message]);
  }
  const placed = [...(after.get(null) ?? [])];
  for (const block of blocks) {
    placed.push(block, ...(after.get(block.id) ?? []));
  }
  return placed;
}

/** A failure this tab saw, said after whatever is last on screen now. */
export function addNote(target: SessionState, message: Message): void {
  target.notes = [
    ...target.notes,
    { after: target.blocks.at(-1)?.id ?? null, message },
  ];
  place(target);
}

/** Takes the row `id` names out of the session's `list`, and hands it over. */
function pull(
  target: SessionState,
  list: "blocks" | "local" | "queued",
  id: string
): Message | undefined {
  const rows = target[list];
  const at = rows.findIndex((message) => message.id === id);
  if (at < 0) {
    return;
  }
  target[list] = rows.toSpliced(at, 1);
  return rows[at];
}

/**
 * A block the hub sent, entering `into` as the object this view holds it
 * under. An id names one row, held by one list: a send goes from this tab's
 * own (`local`) to waiting (`queued`) to placed (`blocks`), and the list it
 * was in gives it up in the same step it enters the next, a placed row the
 * hub lists waiting again included. The object on screen takes the hub's
 * word in place, so the row stays where it is drawn.
 * This holds whatever the block is — the hub's row for the send, or the row
 * the harness stored under the send's own id.
 */
export function take(
  target: SessionState,
  block: Message,
  into: "blocks" | "queued" | "removed"
): Message {
  const fresh = holdBlock(block);
  const mine = pull(target, "local", block.id);
  if (into === "removed") {
    return (
      pull(target, "queued", block.id) ??
      pull(target, "blocks", block.id) ??
      mine ??
      fresh
    );
  }
  // Placed, it leaves the sends waiting; waiting again, it leaves the rows
  // placed (the caller puts the whole queue in at once).
  const waiting =
    into === "blocks"
      ? pull(target, "queued", block.id)
      : (target.queued.find((message) => message.id === block.id) ??
        pull(target, "blocks", block.id));
  // A placed send the hub moves leaves `blocks` and comes back in one batch:
  // the row still on screen is the one it comes back as.
  const held =
    waiting ??
    mine ??
    (block.state
      ? target.messages.find(
          (message) => message.id === block.id && message.state
        )
      : undefined);
  if (!held) {
    return fresh;
  }
  const next = adopted(held, fresh);
  if (!next) {
    return held;
  }
  target.rev += 1;
  return next;
}

/**
 * A hub branch as this view holds it: its blocks, raw as the session's own
 * rows are ({@link Rows}), and the text it streams.
 */
function branchState(
  branch: TranscriptBranch,
  blocks: Rows,
  streaming: string
): SubagentState {
  let messages = $state.raw(blocks);
  return {
    ...branch,
    get messages() {
      return messages;
    },
    set messages(next) {
      messages = next;
    },
    streaming,
  };
}

/**
 * A read's rows and the held ones, in the order the conversation is stored in
 * (core `inStoredOrder`), as the hub places its own reads.
 */
const ordered = (
  held: Rows,
  read: Rows,
  complete: boolean,
  restated: (held: Message, read: Message) => Message
): Message[] =>
  inStoredOrder<Message>(held, read, {
    complete,
    dateOf: ({ timestamp }) => (timestamp ? Date.parse(timestamp) : undefined),
    restated,
  });

/** The branch a block names, created on first sight as the hub created it. */
function branchOf(target: SessionState, toolUseId: string): SubagentState {
  if (!target.subagents[toolUseId]) {
    target.rev += 1;
  }
  target.subagents[toolUseId] ??= branchState(
    {
      toolUseId,
      instanceId: target.instanceId,
      subagentType: "subagent",
      status: "starting",
      startedAt: new Date().toISOString(),
    },
    [],
    ""
  );
  return target.subagents[toolUseId];
}

/**
 * The tail's fields the hub moved. Whether a turn is under way is the
 * daemon's now-state (`applyPulse`) once a pulse has come, the socket's or
 * the server load's: the tail's `busy` stands only where none has. The tail
 * and the pulse reach this tab by two roads, the session's stream and the
 * broadcast, and either can be first: a tail saying busy that landed after
 * the turn's end pulse held Stop up over a session at rest, with no pulse
 * left to come and put it down.
 */
function applyTail(target: SessionState, tail: Partial<TranscriptTail>): void {
  if (tail.busy !== undefined && !pulseOf(target.instanceId)) {
    target.busy = tail.busy;
  }
  if (tail.currentTool !== undefined) {
    target.currentTool = tail.currentTool;
  }
  if (tail.openBlock !== undefined) {
    target.openBlock = tail.openBlock;
  }
  if (tail.streaming !== undefined) {
    target.streaming = tail.streaming;
  }
  if (tail.thinkingClosing !== undefined) {
    target.thinkingClosing = tail.thinkingClosing;
  }
  if (tail.thinkingSince !== undefined) {
    target.thinkingSince = tail.thinkingSince;
  }
  if (tail.thinkingStream !== undefined) {
    target.thinkingStream = tail.thinkingStream;
  }
  if (tail.streams) {
    for (const branch of Object.values(target.subagents)) {
      branch.streaming = tail.streams[branch.toolUseId] ?? "";
    }
  }
}

/** Whether two `/` menus say the same: the same names, skills and details, answered at the same time. */
function sameCommands(a: CommandState, b: CommandState): boolean {
  return (
    a.at === b.at &&
    equal(a.names, b.names) &&
    equal(a.skills, b.skills) &&
    sameDetails(a.detailed, b.detailed)
  );
}

function sameDetails(
  a: CommandState["detailed"],
  b: CommandState["detailed"]
): boolean {
  if (a === b) {
    return true;
  }
  if (!(a && b) || a.size !== b.size) {
    return false;
  }
  for (const [name, command] of a) {
    if (!equal(command, b.get(name))) {
      return false;
    }
  }
  return true;
}

/**
 * What the session has said about itself. `live` is a change as it happened:
 * an `init` then also clears what belonged to the process before it, and a
 * turn ending or a compaction landing asks for a fresh context reading. A
 * page's facts state where things stand and set only what they name.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one assignment per fact the hub can move, each guarded by whether this change named it
function applyFacts(
  target: SessionState,
  facts: Partial<TranscriptFacts>,
  live: boolean
): void {
  const harness = harnessNamed(facts.harness);
  if (harness) {
    target.harness = harness;
  }
  if (facts.sessionId) {
    target.sessionId = facts.sessionId;
  }
  if (facts.model) {
    target.model = facts.model;
  }
  if (facts.permissionMode) {
    target.permissionMode = facts.permissionMode;
  }
  if (facts.commands) {
    const { names, skills, detailed } = facts.commands;
    const next = {
      ...target.commands,
      ...(names.length > 0 ? { names } : {}),
      ...(skills.length > 0 ? { skills } : {}),
      ...(detailed ? { detailed: detailsOf(detailed) } : {}),
    };
    // The same menu again (every turn's `init` carries it) keeps the one
    // held: written anew, the conversation's `/` menu was made again from
    // it, a few hundred names sorted, on every message the hub sent.
    if (!sameCommands(target.commands, next)) {
      target.commands = next;
    }
  }
  if (facts.tooling) {
    target.tooling = facts.tooling;
  }
  if (facts.initialized) {
    target.initialized = true;
  }
  if (facts.lastTurnFailed !== undefined) {
    target.lastTurnFailed = facts.lastTurnFailed;
  }
  if (facts.sdkStatus !== undefined) {
    target.sdkStatus = facts.sdkStatus;
  }
  if (facts.lastCompaction !== undefined) {
    target.lastCompaction = facts.lastCompaction;
  }
  if (!live) {
    return;
  }
  if (facts.inits !== undefined) {
    // A relaunch can change the MCP set; null makes the header ask again.
    target.mcp = null;
    // The process behind a relaunch is up: this is the frame it opens with.
    target.relaunching = false;
    // What is parked stays: an `init` opens every turn, and an ask the hub
    // owns (a question `ask` put) outlives the turn and the process. An ask
    // leaves on the hub's word alone (`permission_settled`, `/api/pending`):
    // the hub settles a dead process's asks itself (hub pending.ts `forget`).
  }
  // The turn or the compaction just changed how full the window is; ask
  // rather than guess, when something in this tab draws it
  // ({@link showContext}). A tab streams every open tab, the peek and every
  // delegate card, and a read for each of their turns' ends was a read
  // nobody saw.
  if (
    (facts.turnsEnded !== undefined || facts.lastCompaction) &&
    target.machineId &&
    contextShown.has(target.instanceId)
  ) {
    detach(
      refreshContext(target.instanceId, target.machineId),
      "refreshContext"
    );
  }
}

/**
 * The hub's record of one send, as it moved. Its row is the hub's to place;
 * this is what the tab's own bookkeeping reads: a send this tab made that
 * failed before the session read it is said where every failure of a send
 * this tab made is said, and the turn it took that send to start never
 * started.
 */
function noteRecord(target: SessionState, record: SendRecord): void {
  const held = target.records[record.uuid];
  target.records[record.uuid] = record;
  if (
    record.state === "failed" &&
    held?.state !== "read" &&
    commandRecord(record.uuid)
  ) {
    // A refusal the hub made is said once, on the send's row, with its way
    // back (transcript/send-recovery.svelte.ts): not over the composer too.
    // A mode ask is one (`modeAsk`, which carries no `refusal`): its row asks
    // for the mode in the dashboard's words, never the hub's.
    // Nor is a start's failure, said a moment before as the session's own: its
    // row says it now, where Retry is, and the lines over it go.
    const notes = target.notes.filter(
      ({ message }) =>
        !(message.type === "ui.error" && message.content === record.reason)
    );
    const said =
      notes.length < target.notes.length ||
      Object.values(target.records).some(
        (other) =>
          other.uuid !== record.uuid &&
          other.state === "failed" &&
          other.reason === record.reason
      );
    if (notes.length < target.notes.length) {
      target.notes = notes;
      place(target);
    }
    if (!(said || record.refusal || record.modeAsk)) {
      sendFailureNotices[target.instanceId] = record.reason
        ? `Message not sent: ${record.reason}`
        : "Message not sent.";
    }
    target.busy = pulseOf(target.instanceId)?.busy ?? false;
  }
}

/** `rows` with `block` as the hub says it now in its row's place; null when none holds it or nothing on it moved. */
function updatedIn(rows: Rows, block: TranscriptBlock): Rows | null {
  const at = rows.findLastIndex((message) => message.id === block.id);
  const next = at < 0 ? null : adopted(rows[at], block);
  return next && rows.with(at, next);
}

/** The hub's word that a block came in. */
type BlockPut = Extract<
  TranscriptEvent,
  { type: "block.append" | "block.insert" }
>;

/** A block the hub moved, in the place of the one this view holds. */
function updateBlock(target: SessionState, block: TranscriptBlock): void {
  if (!block.parentToolUseId) {
    target.blocks = updatedIn(target.blocks, block) ?? target.blocks;
    return;
  }
  const branch = target.subagents[block.parentToolUseId];
  if (branch) {
    branch.messages = updatedIn(branch.messages, block) ?? branch.messages;
  }
}

/**
 * Where a block the hub put in goes among `rows`, the main transcript's or
 * its branch's: at the end (`block.append`), or right after the row it names;
 * at the front when it is the first there is and the view holds the
 * conversation's start (a branch's first is first of all). -1: the row before
 * it is one this view has not read yet, and the block comes with that page. A
 * view no page has reached holds none of the rows the hub's go after (its
 * read refused or failed, hub transcripts.ts `load`): what the hub says
 * meanwhile, a send it refused, is its rows in the order said, and the page
 * that lands later takes them in by id.
 */
function placeFor(target: SessionState, rows: Rows, event: BlockPut): number {
  if (event.type === "block.append") {
    return rows.length;
  }
  if (event.after === null) {
    return event.block.parentToolUseId || target.cursor === null ? 0 : -1;
  }
  const at = rows.findLastIndex((message) => message.id === event.after);
  if (at >= 0) {
    return at + 1;
  }
  return target.reads === 0 ? rows.length : -1;
}

/**
 * A block the hub put in ({@link placeFor}), unless this view holds it
 * already: then it takes the hub's word where it stands.
 */
function putBlock(target: SessionState, event: BlockPut): void {
  const { block } = event;
  const branch = block.parentToolUseId
    ? branchOf(target, block.parentToolUseId)
    : undefined;
  const rows = branch?.messages ?? target.blocks;
  if (rows.some((message) => message.id === block.id)) {
    updateBlock(target, block);
    return;
  }
  const at = placeFor(target, rows, event);
  if (at < 0) {
    return;
  }
  if (branch) {
    branch.messages = rows.toSpliced(at, 0, holdBlock(block));
  } else {
    const row = take(target, block, "blocks");
    target.blocks = rows.toSpliced(at, 0, row);
  }
}

/** A block the hub took out, the main transcript's or a branch's: an id names one block. */
function removeBlock(target: SessionState, id: string): void {
  if (pull(target, "blocks", id)) {
    return;
  }
  const branch = Object.values(target.subagents).find(({ messages }) =>
    messages.some((message) => message.id === id)
  );
  if (branch) {
    branch.messages = branch.messages.filter((message) => message.id !== id);
  }
}

/**
 * One batch of the hub's changes to a session's transcript, applied in the
 * order it made them. Each is idempotent by id: a block this view already
 * holds takes the hub's word in place, wherever it stands, and is never held
 * twice. A row moves or goes only by its own `block.remove`.
 *
 * Most batches are the live tail alone (a few words streamed, the tool in
 * flight): those leave the lists as they are, and nothing is placed. One that
 * moves rows places them once, all its changes in: a row placed partway
 * through a replayed batch was placed as live. `replayed`: the batch came in
 * the hub's backlog, what this page missed, and is placed as a read's is
 * ({@link place}).
 */
export function applyTranscript(
  target: SessionState,
  events: TranscriptEvent[],
  replayed: boolean
): void {
  noteChange("transcript stream");
  const { blocks, queued } = target;
  for (const event of events) {
    switch (event.type) {
      case "block.append":
      case "block.insert":
        putBlock(target, event);
        break;
      case "block.update":
        updateBlock(target, event.block);
        break;
      case "block.remove":
        removeBlock(target, event.id);
        break;
      case "queue":
        target.queued = event.blocks.map((block) =>
          take(target, block, "queued")
        );
        break;
      case "branch": {
        const known = target.subagents[event.branch.toolUseId];
        target.subagents[event.branch.toolUseId] = branchState(
          event.branch,
          known?.messages ?? [],
          known?.streaming ?? ""
        );
        target.rev += 1;
        break;
      }
      case "tail":
        applyTail(target, event.tail);
        break;
      case "tail.append":
        if (event.streaming) {
          target.streaming += event.streaming;
        }
        if (event.thinking) {
          target.thinkingStream += event.thinking;
        }
        if (event.branch) {
          branchOf(target, event.branch.toolUseId).streaming +=
            event.branch.text;
        }
        break;
      case "facts":
        applyFacts(target, event.facts, true);
        break;
      case "send":
        noteRecord(target, event.record);
        break;
      default:
        break;
    }
  }
  if (target.blocks !== blocks || target.queued !== queued) {
    place(target, replayed);
  }
}

/**
 * A page of a transcript has been read, the first or an older one. One that
 * holds a compaction will draw Caw beside its divider, and his picture takes
 * longer to load than the rows take to be folded and revealed: it starts
 * here, with the data, so it is ready in the frame the list appears. A page
 * with none asks for nothing. The server builds sessions from pages too
 * (`seededSession`) and draws no pictures.
 */
function seesCompaction(page: TranscriptPage): void {
  if (browser && holdsCompaction(page.blocks)) {
    warmCompactionMark();
  }
}

/**
 * A read's rows (`read`, oldest first: the newest page and any pages read
 * before it) MERGED into the rows this view holds, by id, in the order the
 * conversation is stored in ({@link ordered}): a held row the read names takes
 * the hub's word, as the same object where nothing on it moved; a held row
 * the read lacks stays, unless the hub lists it as taken out (`removed`, the
 * newest page's); a row not held yet comes in at its place among them. The
 * cursor is the read's when the read now opens the list, the held one
 * otherwise.
 */
function mergeRows(
  target: SessionState,
  read: TranscriptBlock[],
  readCursor: string | null,
  removed: readonly string[]
): void {
  const gone = new Set(removed);
  const held = target.blocks.filter((message) => !gone.has(message.id));
  const heldIds = new Set(held.map((message) => message.id));
  const next = ordered(held, read, readCursor === null, (was, word) => {
    const now = adopted(was, word);
    if (now) {
      target.rev += 1;
    }
    return now ?? was;
  });
  if (next[0]?.id === read[0]?.id) {
    target.cursor = readCursor;
  }
  target.blocks = next.map((row) =>
    heldIds.has(row.id) ? row : take(target, row, "blocks")
  );
}

/**
 * The newest page of a session's transcript, as what this view shows: the
 * hub's blocks merged into the rows held ({@link mergeRows}), its branches
 * beside those held, and its waiting sends, live tail and facts. What only
 * this tab holds survives it: its own sends the hub has not taken, and the
 * failure lines it saw, each after the row it followed. `whole`: nothing is
 * missing between the page and what was held; a page of a machine away
 * (`away`) holds only what waits for it, and what it lacks is still to be read.
 */
export function adoptTranscriptPage(
  target: SessionState,
  page: TranscriptPage,
  whole = !page.away
): void {
  const { where } = page;
  target.beforeGap = whole ? null : (target.beforeGap ?? new Set());
  // The hub's word on machine and folder fills blanks only: a live row's own
  // values are already in place and are not walked back. The key is the one
  // thing a later resume is sent under, and the hub resolved it.
  target.machineId ||= where.machineId;
  target.cwd ||= where.cwd;
  target.harness = where.harness;
  if (where.sessionKey) {
    target.sessionId = where.sessionKey;
  }
  noteChange("transcript read");
  // The hub's own lines come with the page: this page's stand-in for one
  // (local.ts `stoppedNote`) goes.
  target.notes = target.notes.filter(
    ({ message }) => message.type !== "system.account_move"
  );
  seesCompaction(page);
  target.continuedTo = page.continuedTo ?? null;
  target.conversationGone = page.conversationGone ?? false;
  mergeRows(target, page.blocks, page.cursor, page.removed ?? []);
  target.queued = (page.queued ?? []).map((block) =>
    take(target, block, "queued")
  );
  // A new newest page is a new read: an older page still on its way was
  // asked for under the one before, and so was what was said of one.
  target.reads += 1;
  target.olderFault = null;
  const { tail } = page;
  target.subagents = {
    ...target.subagents,
    ...Object.fromEntries(
      page.branches.map((branch) => [
        branch.toolUseId,
        pageBranch(branch, tail?.streams[branch.toolUseId] ?? ""),
      ])
    ),
  };
  if (tail) {
    applyTail(target, { ...tail, streams: undefined });
  }
  // Whether a turn is under way, and its tool, are the daemon's now-state
  // (`applyPulse`), once the hub has sent one. The page is a read made out
  // of band, and its tail says `busy` and the tool as the frames show them,
  // which trail the pulse at a turn's start: written over it, a working
  // session read quiet until its next pulse (`wqw` on a reload). The tail
  // stands only where no pulse has come, neither the socket's nor the server
  // load's (`applyTail` keeps its `busy` off already; the tool is put back
  // here, and a session built from this page alone takes the pulse's `busy`).
  const pulse = pulseOf(target.instanceId);
  if (pulse) {
    applyPulse(target, pulse);
  }
  if (page.facts) {
    applyFacts(target, page.facts, false);
  }
  place(target, true);
}

/**
 * A session built from a transcript page alone, outside the store: what the
 * server renders for the pane its navigation loaded, and what that pane shows
 * until the store holds the conversation.
 */
export function seededSession(
  viewId: string,
  page: TranscriptPage
): SessionState {
  const seeded = new SessionState(viewId);
  adoptTranscriptPage(seeded, page);
  return seeded;
}

/** A page's branch as this view holds it. */
function pageBranch(
  { blocks, ...branch }: TranscriptPageBranch,
  streaming: string
): SubagentState {
  return branchState(branch, blocks.map(holdBlock), streaming);
}

/**
 * An older page's branch into the one this view holds, which the stream made
 * of what it said since: its blocks in their place before those. The held
 * branch's state stands where it is the newer, as the page can have been made
 * before the stream's last word on it; finished is final.
 */
function foldBranch(target: SessionState, page: TranscriptPageBranch): void {
  const held = target.subagents[page.toolUseId];
  if (!held) {
    target.subagents[page.toolUseId] = pageBranch(page, "");
    return;
  }
  const newer =
    held.status === "complete" ||
    held.status === "error" ||
    (held.lastEventAt ?? "") > (page.lastEventAt ?? "");
  const { blocks, ...branch } = page;
  target.subagents[page.toolUseId] = branchState(
    newer ? held : branch,
    ordered(held.messages, blocks.map(holdBlock), true, (was) => was),
    held.streaming
  );
  target.rev += 1;
}

/** An older page, in front of what is on screen, with its branches. */
export function prependTranscriptPage(
  target: SessionState,
  page: TranscriptPage
): void {
  noteChange("older page read");
  seesCompaction(page);
  const known = new Set(target.blocks.map((block) => block.id));
  target.blocks = [
    ...page.blocks
      .filter((block) => !known.has(block.id))
      .map((block) => take(target, block, "blocks")),
    ...target.blocks,
  ];
  target.cursor = page.cursor;
  for (const branch of page.branches) {
    foldBranch(target, branch);
  }
  place(target, true);
}
