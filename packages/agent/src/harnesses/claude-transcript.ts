/**
 * Direct transcript reader for Claude Code sessions.
 *
 * Reads a transcript without holding it. Each line is kept as a
 * {@link ChainNode} in a per-file line index ({@link LineIndexes}): what the
 * chain walk reads, and where the record lies in the file. The walk runs
 * over the nodes; only the records a read returns are read back, by their
 * byte ranges. The newest window, the hot path, reads backward from the end
 * ({@link ReverseReader}) and never builds the index.
 *
 * Output shape mirrors the SDK's `SessionMessage` exactly: the six fields the
 * `toEntry` mapper reads (`type`, `uuid`, `session_id`, `message`,
 * `parent_tool_use_id`, `parent_agent_id`) plus `timestamp` (which the SDK
 * passes through but does not declare). Subagent records are never returned
 * (the SDK reads only the main transcript file).
 *
 * Unlike the SDK, this reader preserves `toolUseResult` sidecars on each
 * record — the SDK drops them, forcing `readQuestionSidecars` to re-read the
 * raw file. Here we surface them via `toolUseResult` so the caller can fold
 * `AskUserQuestion` answers without a second pass.
 */

import {
  type ClaudeLine,
  type ClaudeRecord,
  type CompactMetadata,
  claudeLineOf,
  claudeRecordOf,
  compactMetadataOf,
} from "@cawco/core/claude-lines";
import { everyOf } from "@cawco/core/every-of";
import { isRecord } from "@cawco/core/is-record";
import { isOneOf } from "@cawco/core/one-of";
import {
  type HarnessNote,
  type NeutralSystemMessage,
  requestTokens,
} from "@cawco/core/session-messages";
import {
  interruptLine,
  transcriptUserText,
} from "@cawco/core/transcript-rules";
import type { WindowAsk } from "@cawco/core/transcript-types";
import type { LocatedRecord, TranscriptRecord } from "@cawco/jsonl-parser";
import { ReverseReader, readSpans, typeFilter } from "@cawco/jsonl-parser";
import { Effect } from "effect";
import { runPromise } from "../daemon-runtime";
import {
  type CallReader,
  callReader,
  changedCallOf,
} from "./claude-changed-calls.ts";
import { timeOf } from "./last-prompt.ts";
import {
  idSpans,
  type LineIndex,
  LineIndexes,
  transcriptOrGone,
  windowCuts,
  windowRange,
} from "./transcript-index.ts";

/** The shape the SDK's `getSessionMessages` returns — kept structurally identical. */
export interface SDKSessionMessage {
  /** The summary a `/compact` wrote (`isCompactSummary` on the record). */
  compactSummary?: true;
  /**
   * An assistant record the CLI wrote in place of the model's answer: its
   * `error` (`authentication_failed`, …), as the live frame carries it.
   */
  error?: string;
  /**
   * How many queued prompts the CLI joined into this user record
   * ({@link joinedCounts}); absent for a record that is one.
   */
  joined?: number;
  message: unknown;
  parent_agent_id: string | null;
  parent_tool_use_id: string | null;
  session_id: string;
  /**
   * The CLI's command id for a message the reader sent mid-turn — present only
   * on the user record read off its `queued_command` attachment
   * ({@link absorbedMessage}).
   */
  sourceUuid?: string;
  timestamp: string;
  /**
   * Raw structured output sidecar — present on `user` records that carry a
   * `tool_result`. The SDK drops this; we preserve it so `AskUserQuestion`
   * answers survive a transcript reload without re-reading the file.
   */
  toolUseResult?: unknown;
  type: "user" | "assistant" | "system";
  uuid: string;
}

// ---------------------------------------------------------------------------
// Record types for chain walking
// ---------------------------------------------------------------------------

/**
 * One line of a transcript as the line index keeps it: the fields the chain
 * walk reads, where the record lies in its file, and what the message it
 * makes is, for cutting a conversation into windows ({@link saidPlan}).
 * Built from the whole record once, as the line is scanned
 * ({@link nodeOf}); the record itself is read again only when a read
 * returns it.
 */
interface ChainNode {
  /** A line Claude Code writes beside what was said: an attachment, a turn's length, a row of its own ({@link writtenBeside}). */
  beside?: true;
  /** What a forked subagent was told, which no conversation goes on from. */
  briefing?: true;
  byteLength: number;
  /** The call it says something of a hook's change to, by its `tool_use` id (claude-changed-calls.ts `changedCallOf`). */
  changes?: string;
  compactMetadata?: CompactMetadata;
  /**
   * The ids its message names that another message may name too: the tool
   * calls it makes or answers, the task its notification ends (`task:<id>`).
   * A window never starts between two messages that name the same id.
   */
  ids?: string[];
  isSidechain?: boolean;
  logicalParentUuid?: string;
  /** An assistant record's `message.id`: records of one message share it. */
  messageId?: string;
  offset: number;
  /** A tool result that hangs from the record that made its call (`sourceToolAssistantUUID`). */
  onItsCall?: true;
  /** Its message opens a turn: a window may start here. */
  opens?: true;
  operation?: string;
  parentUuid?: string | null;
  /** What its message is, when it makes one ({@link toSDKMessage}): `hook` for a hook's failure. */
  shows?: "user" | "assistant" | "system" | "hook";
  /** The command id its message carries ({@link SDKSessionMessage.sourceUuid}). */
  sourceUuid?: string;
  /** The conversation moved on with it: a prompt, or an answer the model made ({@link movesOn}). */
  speaks?: true;
  subtype?: string;
  teamName?: string;
  timestamp?: string;
  /** A user record carrying a tool result. */
  toolResult?: true;
  type: string;
  /** Absent on a line no record hangs from (a `queue-operation`), which no chain holds. */
  uuid?: string;
}

/** A line a record hangs from, which a chain can hold: one with a uuid. */
type LinkedNode = ChainNode & { uuid: string };

/** Whether `node` is a line a chain can hold ({@link LinkedNode}). */
const isLinked = (node: ChainNode): node is LinkedNode =>
  node.uuid !== undefined;

/**
 * Types the SDK includes in its initial pass (before chain walking).
 * The byte prefilter is looser than the final filter so it doesn't miss
 * records needed for chain linking (system compact_boundary, attachments, etc).
 * `queue-operation` lines are on no chain; they say how many queued prompts a
 * user record joins ({@link joinedCounts}).
 */
const CHAIN_TYPES = typeFilter(
  "user",
  "assistant",
  "system",
  "progress",
  "attachment",
  "queue-operation"
);

// ---------------------------------------------------------------------------
// Chain-walking helpers — each handles one step of the SDK's TEe/kEe logic
// ---------------------------------------------------------------------------

/** Extract the message id from an assistant record (for orphan splicing). */
function assistantMessageId(r: ChainNode): string | undefined {
  return r.type === "assistant" ? r.messageId : undefined;
}

/** Whether a user record is a tool_result follow-up (for orphan splicing). */
function isToolResultUser(r: ChainNode): boolean {
  return r.type === "user" && !!r.parentUuid && r.toolResult === true;
}

/** Build uuid→record map from parsed records, keeping only those with a uuid. */
function buildUuidMap(records: ChainNode[]): Map<string, LinkedNode> {
  const m = new Map<string, LinkedNode>();
  for (const r of records) {
    if (isLinked(r)) {
      m.set(r.uuid, r);
    }
  }
  return m;
}

/**
 * `byUuid`'s records by parent, kept in step as records are moved: who has a
 * parent is one lookup, not a pass over every record (a pass per compaction
 * held the loop 620 ms on a real 413 MB transcript of 50 compactions).
 */
class Relinker {
  readonly byUuid: Map<string, LinkedNode>;
  readonly #children = new Map<string, Set<string>>();

  constructor(byUuid: Map<string, LinkedNode>) {
    this.byUuid = byUuid;
    for (const [uuid, r] of byUuid) {
      this.#link(uuid, r.parentUuid);
    }
  }

  /** The uuids whose parent is `parent` now. */
  childrenOf(parent: string): string[] {
    return [...(this.#children.get(parent) ?? [])];
  }

  /** `uuid`'s record, given `parent` as its parent (a copy: the original is the file's). */
  move(uuid: string, parent: string | null | undefined): void {
    const rec = this.byUuid.get(uuid);
    if (!rec) {
      return;
    }
    if (rec.parentUuid) {
      this.#children.get(rec.parentUuid)?.delete(uuid);
    }
    this.byUuid.set(uuid, { ...rec, parentUuid: parent });
    this.#link(uuid, parent);
  }

  #link(uuid: string, parent: string | null | undefined): void {
    if (!parent) {
      return;
    }
    let children = this.#children.get(parent);
    if (!children) {
      children = new Set();
      this.#children.set(parent, children);
    }
    children.add(uuid);
  }
}

/**
 * Relink parentUuid chains around compact boundaries, exactly as the SDK does.
 * Mutates `byUuid` in place (replaces records with updated copies).
 */
function relinkCompactBoundaries(byUuid: Map<string, LinkedNode>): Set<string> {
  const skippedAnchors = new Set<string>();
  const boundaries = [...byUuid.values()].filter(isCompactBoundary);
  if (boundaries.length === 0) {
    return skippedAnchors;
  }
  const links = new Relinker(byUuid);
  for (const r of boundaries) {
    const preserved = r.compactMetadata?.preservedMessages;
    const segment = r.compactMetadata?.preservedSegment;
    const skipped = preserved
      ? relinkPreserved(links, preserved)
      : segment && relinkSegment(links, segment);
    if (skipped) {
      skippedAnchors.add(skipped);
    }
  }
  return skippedAnchors;
}

/** A boundary's preserved messages put after its anchor; the anchor's, when they are not all here. */
function relinkPreserved(
  links: Relinker,
  preserved: NonNullable<CompactMetadata["preservedMessages"]>
): string | undefined {
  if (preserved.uuids.length === 0) {
    return; // the SDK skips this globally too — parity, not a window artifact
  }
  if (preserved.uuids.some((u) => !links.byUuid.has(u))) {
    return preserved.anchorUuid;
  }
  let anchor = preserved.anchorUuid;
  for (const u of preserved.uuids) {
    links.move(u, anchor);
    anchor = u;
  }
  const [first] = preserved.uuids;
  const last = preserved.uuids.at(-1) ?? first;
  for (const uuid of links.childrenOf(preserved.anchorUuid)) {
    if (uuid !== first) {
      links.move(uuid, last);
    }
  }
}

/** A boundary's preserved segment put after its anchor; the anchor's, when its head is not here. */
function relinkSegment(
  links: Relinker,
  segment: NonNullable<CompactMetadata["preservedSegment"]>
): string | undefined {
  const here = links.byUuid.has(segment.headUuid);
  if (here) {
    links.move(segment.headUuid, segment.anchorUuid);
  }
  for (const uuid of links.childrenOf(segment.anchorUuid)) {
    if (uuid !== segment.headUuid) {
      links.move(uuid, segment.tailUuid);
    }
  }
  return here ? undefined : segment.anchorUuid;
}

/**
 * Each tool result written after a compaction that kept nothing, for a call
 * made before it, hung from the line above it: left on its call it would
 * lead back behind the compaction (the SDK's `Gc`, 0.3.358). Mutates
 * `byUuid` in place.
 */
function rehangLateResults(byUuid: Map<string, LinkedNode>): void {
  let compactedAt = "";
  let above: LinkedNode | undefined;
  for (const r of byUuid.values()) {
    if (isCompactBoundary(r) && !keepsRecords(r)) {
      compactedAt = r.timestamp ?? "";
    } else if (
      above &&
      r.onItsCall &&
      r.timestamp &&
      r.timestamp <= compactedAt
    ) {
      byUuid.set(r.uuid, { ...r, parentUuid: above.uuid });
    }
    above = r;
  }
}

/** Whether a compaction's boundary names records it kept. */
const keepsRecords = ({ compactMetadata }: LinkedNode): boolean =>
  !!compactMetadata?.preservedMessages?.uuids.length ||
  !!compactMetadata?.preservedSegment;

/** Where each record stands, for the leaf the conversation goes on from ({@link activeTip}). */
interface Standing {
  /** Its place in the file, or its parent's for one written late. */
  at: Map<string, number>;
  /** The tool results of a window that only the lines before it can place. */
  unplaced: Set<string>;
}

/**
 * Where each of `records` stands: at its line, except a tool result written
 * after the conversation had moved on from its call, and what hangs beside
 * it, which stand where their parent does. So a background job's report on
 * an old call doesn't take the conversation back to that call ("Fixed
 * headless, SDK and cloud sessions losing their earlier conversation on
 * resume, for example after an empty message or a background job's report",
 * Claude Code 2.1.352; the SDK's `od`, 0.3.358).
 */
function standingOf(
  records: readonly ChainNode[],
  byUuid: Map<string, LinkedNode>
): Standing {
  const at = new Map<string, number>();
  const unplaced = new Set<string>();
  const late = new Set<string>();
  let movedOnAt = "";
  let speaker: string | undefined;
  for (const [i, r] of records.entries()) {
    if (!isLinked(r)) {
      continue;
    }
    const parent = r.parentUuid ?? "";
    const call = byUuid.get(parent);
    const result = isToolResultUser(r) && byUuid.get(r.uuid) === r;
    if (
      (result && (call?.timestamp ?? "") < movedOnAt) ||
      (r.beside && late.has(parent))
    ) {
      late.add(r.uuid);
      at.set(r.uuid, at.get(parent) ?? -1);
      continue;
    }
    if (result && !call) {
      unplaced.add(r.uuid);
    }
    at.set(r.uuid, i);
    if (
      movesOn(r, speaker) &&
      r.timestamp !== undefined &&
      r.timestamp > movedOnAt
    ) {
      movedOnAt = r.timestamp;
      speaker = assistantMessageId(r);
    }
  }
  return { at, unplaced };
}

/** Whether the conversation moved on with `r`: a prompt, or the first record of an answer after `speaker`'s. */
const movesOn = (r: LinkedNode, speaker: string | undefined): boolean =>
  r.speaks === true &&
  !(r.isSidechain || r.teamName) &&
  (r.type === "user" || assistantMessageId(r) !== speaker);

/**
 * The first user or assistant record up from `leaf`, itself included; none
 * where the links end before one, `cut` when they end on a parent `byUuid`
 * does not hold.
 */
function tipOf(
  leaf: LinkedNode,
  byUuid: Map<string, LinkedNode>
): { cut: boolean; tip?: LinkedNode } {
  const visited = new Set<string>();
  let node: LinkedNode = leaf;
  while (!visited.has(node.uuid)) {
    if (node.type === "user" || node.type === "assistant") {
      return { cut: false, tip: node };
    }
    visited.add(node.uuid);
    const parent = node.parentUuid ? byUuid.get(node.parentUuid) : undefined;
    if (!parent) {
      return { cut: !!node.parentUuid };
    }
    node = parent;
  }
  return { cut: false };
}

/** Whether the conversation can go on from `r`: a line of its own, not a subagent's, a teammate's or a progress line. */
const goesOn = (r: LinkedNode): boolean =>
  !(r.isSidechain || r.teamName || r.briefing || r.type === "progress");

/**
 * The record the conversation goes on from, as the SDK picks it (its `od`,
 * 0.3.358): the user or assistant record behind the leaf that stands last
 * ({@link standingOf}). By where the leaf stands, not that record: a rewind
 * nothing was said after yet is a line hung from an earlier answer
 * (claude-rewind.ts), written after the turns it leaves. None in an empty
 * read, and in a `windowed` one that ends before the last leaf's, or whose
 * last is a tool result the window can't place: only a longer read can say.
 */
function activeTip(
  byUuid: Map<string, LinkedNode>,
  standing: Standing,
  windowed: boolean
): LinkedNode | undefined {
  const nodes = [...byUuid.values()];
  const parents = new Set(
    nodes.flatMap((r) => (r.parentUuid && goesOn(r) ? [r.parentUuid] : []))
  );
  const at = (r: LinkedNode) => standing.at.get(r.uuid) ?? -1;
  const leaves = nodes
    .filter((r) => goesOn(r) && !parents.has(r.uuid))
    .sort((a, b) => at(b) - at(a));
  for (const leaf of leaves) {
    const { cut, tip } = tipOf(leaf, byUuid);
    if (windowed && tip && standing.unplaced.has(tip.uuid)) {
      return;
    }
    if (tip || (cut && windowed)) {
      return tip;
    }
  }
  // Nothing but lines aside: the last of those, whichever it is.
  return nodes
    .filter((r) => r.type === "user" || r.type === "assistant")
    .reduce<LinkedNode | undefined>(
      (last, r) => (last && at(last) > at(r) ? last : r),
      undefined
    );
}

/**
 * Find the active conversation chain from its tip ({@link activeTip}) back
 * to root. Returns the chain in chronological order (oldest first), without
 * orphan splicing; an empty one where there is no tip.
 */
function findActiveChain(
  byUuid: Map<string, LinkedNode>,
  records: ChainNode[],
  windowed: boolean
): { chain: LinkedNode[]; chainSet: Set<string> } {
  // Walk the chain back from the tip.
  const chain: LinkedNode[] = [];
  const chainSet = new Set<string>();
  let node = activeTip(byUuid, standingOf(records, byUuid), windowed);
  while (node) {
    if (chainSet.has(node.uuid)) {
      break;
    }
    chainSet.add(node.uuid);
    chain.push(node);
    node = node.parentUuid ? byUuid.get(node.parentUuid) : undefined;
  }
  chain.reverse();
  return { chain, chainSet };
}

/**
 * Each record by uuid as the file first wrote it. Claude Code writes an
 * earlier compaction's block again when a later `/compact` runs in the same
 * process (anthropics/claude-code#92089): the boundary, its summary and the
 * records it kept, under their old uuids, the kept ones now hung from the
 * summary. A later copy is not where a record was said, and its links lead
 * the boundary's logical parent back to the boundary itself (1,274 records
 * written twice in a real 413 MB session, whose walk stopped there 9,666
 * entries back of 47,076).
 */
function firstWrites(records: readonly ChainNode[]): Map<string, LinkedNode> {
  const m = new Map<string, LinkedNode>();
  for (const r of records) {
    if (isLinked(r) && !m.has(r.uuid)) {
      m.set(r.uuid, r);
    }
  }
  return m;
}

/** Whether `r` is the line Claude Code starts a compacted conversation on. */
const isCompactBoundary = (r: { type: string; subtype?: unknown }): boolean =>
  r.type === "system" && r.subtype === "compact_boundary";

/**
 * Whether a boundary is a rewind to before a compaction, which compacted
 * nothing: the records it keeps hang from itself, where a compaction's hang
 * from its summary (the SDK's `G4`, 0.3.358; claude-rewind.ts writes one).
 */
const isRewindBoundary = (
  uuid: string,
  metadata: CompactMetadata | undefined
): boolean => metadata?.preservedMessages?.anchorUuid === uuid;

/**
 * The conversation as it was said, from the active chain: before it, each
 * stretch a compaction set aside. Claude Code starts a compacted
 * conversation on a `compact_boundary` whose `parentUuid` is null, its
 * `logicalParentUuid` the last record before the compaction, so the active
 * chain (what the model reads now) begins at the newest boundary. Walked on
 * from that boundary by the stored links (`original`, as the file wrote
 * them, before {@link relinkCompactBoundaries} moved the preserved records
 * after the summary), across every older boundary the same way, the turns
 * the compactions set aside come before it, in the order they were said.
 * The walk follows one record's parent at a time, so a branch the
 * conversation left (a retry, an edit, a rewind) is never on it. A
 * preserved record stands once, where it was said, and not again after the
 * summary: `original` holds each record as the file first wrote it
 * ({@link firstWrites}). A boundary whose logical parent the file never
 * wrote goes on from the row above it.
 */
function withSetAside(
  chain: LinkedNode[],
  original: Map<string, LinkedNode>,
  records: readonly ChainNode[]
): LinkedNode[] {
  const [head] = chain;
  const before: LinkedNode[] = [];
  const seen = new Set<string>();
  const onFrom = (r: LinkedNode): LinkedNode | undefined => {
    if (r.parentUuid) {
      return original.get(r.parentUuid);
    }
    const logical = r.logicalParentUuid;
    if (!(isCompactBoundary(r) && typeof logical === "string")) {
      return;
    }
    return original.get(logical) ?? rowAbove(r);
  };
  // Claude Code names a logical parent it never wrote now and then
  // (anthropics/claude-code#46603, #49996): the boundary then goes on from
  // the nearest row above it in the file, the first persisted record before
  // it (#55818 reads it so; so it is in all six such boundaries of a real
  // 413 MB session).
  let firstAt: Map<string, number> | undefined;
  const rowAbove = (boundary: LinkedNode): LinkedNode | undefined => {
    if (!firstAt) {
      firstAt = new Map();
      for (const [i, r] of records.entries()) {
        if (isLinked(r) && !firstAt.has(r.uuid)) {
          firstAt.set(r.uuid, i);
        }
      }
    }
    for (let i = (firstAt.get(boundary.uuid) ?? 0) - 1; i >= 0; i -= 1) {
      const above = records[i];
      if (typeof above?.uuid === "string" && above.uuid) {
        return original.get(above.uuid);
      }
    }
  };
  for (
    let node = head && isCompactBoundary(head) ? onFrom(head) : undefined;
    node && !seen.has(node.uuid);
    node = onFrom(node)
  ) {
    seen.add(node.uuid);
    before.push(node);
  }
  if (before.length === 0) {
    return chain;
  }
  before.reverse();
  return [...before, ...chain.filter((r) => !seen.has(r.uuid))];
}

/**
 * Splice orphans into the chain — retried assistant turns and tool_result user
 * records that share the same message.id as a chain assistant but are not
 * themselves on the chain. Mirrors the SDK's `kEe` function.
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: mirrors the SDK's kEe orphan-splice logic which requires cross-referencing message ids, parent uuids, and chain membership
function spliceOrphans(
  chain: LinkedNode[],
  chainSet: Set<string>,
  byUuid: Map<string, LinkedNode>
): LinkedNode[] {
  const chainAssistants = chain.filter((r) => r.type === "assistant");
  if (chainAssistants.length === 0) {
    return chain;
  }

  // Map message id → LAST chain assistant (the SDK's `o.set(m, f)` loop).
  const msgIdToTarget = new Map<string, LinkedNode>();
  for (const a of chainAssistants) {
    const mid = assistantMessageId(a);
    if (mid) {
      msgIdToTarget.set(mid, a);
    }
  }

  // Collect all records by message id, and tool_result users by parentUuid.
  const byMsgId = new Map<string, LinkedNode[]>();
  const toolResultByParent = new Map<string, LinkedNode[]>();
  for (const r of byUuid.values()) {
    const mid = assistantMessageId(r);
    if (mid) {
      let arr = byMsgId.get(mid);
      if (!arr) {
        arr = [];
        byMsgId.set(mid, arr);
      }
      arr.push(r);
    } else if (isToolResultUser(r)) {
      const pu = r.parentUuid ?? "";
      let arr = toolResultByParent.get(pu);
      if (!arr) {
        arr = [];
        toolResultByParent.set(pu, arr);
      }
      arr.push(r);
    }
  }

  // For each unique message id, collect orphans and attach to the LAST chain
  // assistant with that id — matching the SDK's kEe.
  const seenMids = new Set<string>();
  const spliceMap = new Map<string, LinkedNode[]>();
  let spliceTotal = 0;
  for (const a of chainAssistants) {
    const mid = assistantMessageId(a);
    if (!mid || seenMids.has(mid)) {
      continue;
    }
    seenMids.add(mid);

    const target = msgIdToTarget.get(mid) ?? a;
    const siblings = byMsgId.get(mid) ?? [a];
    const sameMsg = siblings.filter((r) => !chainSet.has(r.uuid));

    const toolResults: LinkedNode[] = [];
    for (const r of siblings) {
      const trs = toolResultByParent.get(r.uuid);
      if (trs) {
        for (const tr of trs) {
          if (!chainSet.has(tr.uuid)) {
            toolResults.push(tr);
          }
        }
      }
    }

    if (sameMsg.length === 0 && toolResults.length === 0) {
      continue;
    }

    const byTs = (x: LinkedNode, y: LinkedNode) =>
      (x.timestamp ?? "").localeCompare(y.timestamp ?? "");
    sameMsg.sort(byTs);
    toolResults.sort(byTs);
    const toSplice = [...sameMsg, ...toolResults];
    for (const r of toSplice) {
      chainSet.add(r.uuid);
    }
    spliceTotal += toSplice.length;

    const existing = spliceMap.get(target.uuid);
    if (existing) {
      existing.push(...toSplice);
    } else {
      spliceMap.set(target.uuid, toSplice);
    }
  }

  if (spliceTotal === 0) {
    return chain;
  }

  const result: LinkedNode[] = [];
  for (const r of chain) {
    result.push(r);
    const extra = spliceMap.get(r.uuid);
    if (extra) {
      result.push(...extra);
    }
  }
  return result;
}

/**
 * Walk the parentUuid chain from the most recent leaf back to the root,
 * exactly as the SDK's `TEe` + `kEe` functions do. This selects the "active
 * conversation" and excludes abandoned forks, sidechains, and records
 * outside the chain.
 *
 * When `windowed` is true (the
 * parsed records are a suffix of the file, not the whole of it), the oldest
 * region of the walked chain can be wrong in exactly one known way: a
 * compact-boundary relink that could not be applied because its preserved
 * records lie before the window. In that case the walk reaches the compact
 * anchor (the "session continued" summary record) but not the preserved
 * segment the global walk splices between the anchor and the post-compact
 * records. The suspect records are dropped so the result is always an exact
 * suffix of the global walk; the caller widens the window if it now has too
 * few records.
 *
 * `said`: the conversation as it was said ({@link withSetAside}), what a
 * transcript shows, rather than what the model reads now. Never windowed:
 * a window cannot hold what the compactions set aside.
 */
function walkChainWindowed(
  records: ChainNode[],
  windowed: boolean,
  said = false
): LinkedNode[] {
  const steps = walkSteps(records, windowed, said);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
  }
}

/**
 * {@link walkChainWindowed} over a whole file's index, giving the loop a turn
 * between its steps (`Effect.yieldNow`, a turn of the event loop): each is a
 * pass over every node (tens of milliseconds on a transcript of 100,000
 * lines), the walk whole more than 100.
 */
const walkChainYielding = Effect.fnUntraced(function* (
  records: ChainNode[],
  said: boolean
): Effect.fn.Return<LinkedNode[]> {
  const steps = walkSteps(records, false, said);
  for (;;) {
    const step = steps.next();
    if (step.done) {
      return step.value;
    }
    yield* Effect.yieldNow;
  }
});

/** The walk, a step at a time: it yields between its passes over the records. */
function* walkSteps(
  records: ChainNode[],
  windowed: boolean,
  said: boolean
): Generator<void, LinkedNode[]> {
  const byUuid = buildUuidMap(records);
  const original = said ? firstWrites(records) : byUuid;
  yield;
  rehangLateResults(byUuid);
  const skippedAnchors = relinkCompactBoundaries(byUuid);
  yield;
  const found = findActiveChain(byUuid, records, windowed);
  if (found.chain.length === 0) {
    return [];
  }
  yield;
  const { chainSet } = found;
  let active = said
    ? withSetAside(found.chain, original, records)
    : found.chain;
  for (const r of active) {
    chainSet.add(r.uuid);
  }
  if (windowed) {
    // Drop everything up to and including the last skipped compact anchor.
    const dropped: LinkedNode[] = [];
    let cut = -1;
    for (let i = 0; i < active.length; i += 1) {
      if (skippedAnchors.has(active[i].uuid)) {
        cut = i;
      }
    }
    if (cut >= 0) {
      dropped.push(...active.slice(0, cut + 1));
      active = active.slice(cut + 1);
    } else {
      // The chain root's parent is outside the window: the root COULD be a
      // compact anchor whose boundary record (and metadata) we cannot see.
      // Indistinguishable from an ordinary mid-conversation cut, so the one
      // record is dropped either way — the widening loop refills it.
      const [root] = active;
      if (root?.parentUuid && !byUuid.has(root.parentUuid)) {
        dropped.push(root);
        active = active.slice(1);
      }
    }
    // A dropped record must vanish entirely: leaving it in `byUuid` lets
    // spliceOrphans re-adopt it as a same-message.id orphan of a surviving
    // chain assistant and splice it back — out of order.
    for (const r of dropped) {
      chainSet.delete(r.uuid);
      byUuid.delete(r.uuid);
    }
    if (active.length === 0) {
      return [];
    }
  }
  yield;
  return spliceOrphans(active, chainSet, byUuid);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** How the block the CLI hands the model for a finished background task opens. */
const TASK_NOTIFICATION = "<task-notification>";

const isTaskNotification = (prompt: unknown): prompt is string =>
  typeof prompt === "string" &&
  prompt.trimStart().startsWith(TASK_NOTIFICATION);

/** The text of a notification's `<tag>…</tag>`, trimmed; undefined when absent. */
const notificationField = (text: string, tag: string): string | undefined =>
  // RegExp#exec returns null for a tag the block does not carry.
  new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, "u").exec(text)?.[1]?.trim();

const XML_ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&apos;": "'",
};

/** How Claude Code opens the line it puts before a notice of its own. */
const SYSTEM_NOTIFICATION = "[SYSTEM NOTIFICATION";
const REMINDER_OPEN = "<system-reminder>";
const REMINDER_CLOSE = "</system-reminder>";

/**
 * A notice Claude Code put in the user's role, typed ({@link HarnessNote}):
 * a `<task-notification>` block or a `[SYSTEM NOTIFICATION …]` line (its
 * `<summary>` the title, `<status>`, its `<result>` the body; one that
 * carries neither is its whole text under "Harness notification"), or a
 * message that is one whole `<system-reminder>` block. Read here, where
 * Claude Code's own markup is the harness's to read, for the live stream
 * (claude.ts `toNeutral`) and a stored read alike, so the hub and every
 * client get the note typed and never read its markup. Anchored at the
 * message's start: a person who types the tag mid-sentence keeps their own
 * voice. Undefined for anything else.
 */
const harnessNoteOf = (text: string): HarnessNote | undefined => {
  const whole = text.trim();
  if (whole.startsWith(REMINDER_OPEN) && whole.endsWith(REMINDER_CLOSE)) {
    return {
      kind: "system-reminder",
      title: "System reminder",
      status: "",
      body: (notificationField(whole, "system-reminder") ?? "").trim(),
    };
  }
  if (!(whole.startsWith(SYSTEM_NOTIFICATION) || isTaskNotification(whole))) {
    return;
  }
  const title = notificationField(whole, "summary")?.replace(
    /&(?:amp|lt|gt|quot|apos);/gu,
    (entity) => XML_ENTITIES[entity]
  );
  const body = notificationField(whole, "result") ?? "";
  const toolUseId = notificationField(whole, "tool-use-id");
  return {
    kind: "task-notification",
    title: title || "Harness notification",
    status: title || body ? (notificationField(whole, "status") ?? "") : "",
    body: title || body ? body : whole,
    ...(toolUseId ? { toolUseId } : {}),
  };
};

/**
 * A user message's own content with its notice typed beside it
 * ({@link harnessNoteOf}), or as it is when it is not one.
 */
export const withHarnessNote = <M extends { content?: unknown }>(
  message: M
): M => {
  const text =
    typeof message.content === "string"
      ? message.content
      : transcriptUserText(message);
  const note = text ? harnessNoteOf(text) : undefined;
  return note ? { ...message, harnessNote: note } : message;
};

/**
 * A stored task notification as the frame the live stream carried for it.
 *
 * Claude Code reports a finished background task twice: a `task_notification`
 * system frame on stdout, which is the row a live session draws, and the
 * `<task-notification>` block it hands the model, which is the only one it
 * writes to the transcript — a user record when it opens a turn, a
 * `queued_command` fold when it lands mid-turn. Read back as that frame, a
 * reload draws the row the live stream drew. The block escapes its summary as
 * XML where the frame carries it plain, so it is unescaped to match.
 */
function taskNotification(
  r: ClaudeRecord,
  block: string,
  timestamp: string
): SDKSessionMessage {
  const toolUseId = notificationField(block, "tool-use-id");
  const result = notificationField(block, "result");
  const frame: NeutralSystemMessage = {
    type: "system",
    subtype: "task_notification",
    uuid: r.uuid,
    session_id: r.sessionId ?? "",
    task_id: notificationField(block, "task-id"),
    status: notificationField(block, "status"),
    summary: notificationField(block, "summary")?.replace(
      /&(?:amp|lt|gt|quot|apos);/gu,
      (entity) => XML_ENTITIES[entity]
    ),
    ...(toolUseId ? { tool_use_id: toolUseId } : {}),
    ...(result ? { result } : {}),
  };
  return {
    message: frame,
    parent_agent_id: null,
    parent_tool_use_id: null,
    session_id: r.sessionId ?? "",
    timestamp,
    type: "system",
    uuid: r.uuid,
  };
}

/**
 * A message that arrived while a turn was running, where the model read it.
 *
 * Claude Code does not write a user record for it. It holds the message in its
 * own queue and, at the next tool boundary, folds it into the running turn as a
 * `queued_command` attachment on the conversation chain, right after the tool
 * result it arrived beside — then writes `queue-operation` `remove` with reason
 * `absorbed_mid_turn`. Nothing is printed on stdout for it, so this line is
 * the only record that the message was read at all. Every one becomes a user
 * record, whoever sent it: the reader's own words, a delegate's report, a
 * rule, a hand-off, a background task's notification — the CLI drops the
 * origin of all but the reader's, and a reader of the transcript tells them
 * apart by their marker line, as it does for any user record. Only a meta
 * command (`isMeta`, never shown) is not one. The prompt is a string, or
 * content blocks when images rode with it; any other shape is not one.
 */
function absorbedMessage(r: ClaudeRecord): SDKSessionMessage | null {
  if (r.type !== "attachment" || r.isSidechain) {
    return null;
  }
  const command = r.attachment;
  if (
    !isRecord(command) ||
    command.type !== "queued_command" ||
    command.isMeta === true ||
    typeof command.timestamp !== "string" ||
    !(typeof command.prompt === "string" || Array.isArray(command.prompt))
  ) {
    return null;
  }
  if (isTaskNotification(command.prompt)) {
    return taskNotification(r, command.prompt, command.timestamp);
  }
  return {
    message: withHarnessNote({ role: "user", content: command.prompt }),
    parent_agent_id: null,
    parent_tool_use_id: null,
    session_id: r.sessionId ?? "",
    timestamp: command.timestamp,
    type: "user",
    uuid: r.uuid,
    ...(typeof command.source_uuid === "string"
      ? { sourceUuid: command.source_uuid }
      : {}),
  };
}

/**
 * The id a failed session-start hook goes by, live and read back alike: the
 * prompt its run took up first, and its place among that run's failures. The
 * CLI stores the failures as attachments of their own, right ahead of that
 * prompt's record, and says nothing on its live stream that names them — so
 * the prompt they precede is what both sides can name them by.
 */
export const hookFailureId = (prompt: string, index: number): string =>
  `${prompt}:hook:${index}`;

interface StoredHookError {
  command?: unknown;
  exitCode?: unknown;
  hookEvent?: unknown;
  hookName?: unknown;
  stderr?: unknown;
  stdout?: unknown;
  type?: unknown;
}

/**
 * What the CLI wraps a failed hook's stderr in when it stores it (measured,
 * 2.1.280): exit 2 as `[<command>]: <stderr>`, any other failure as
 * `Failed with non-blocking status code: <stderr>`, and no stderr at all as
 * that line with `No stderr output`. The live frame carries the stderr bare.
 */
const NON_BLOCKING = "Failed with non-blocking status code: ";
const NO_STDERR = "No stderr output";

const bareStderr = (hook: StoredHookError): string => {
  const stored = typeof hook.stderr === "string" ? hook.stderr : "";
  const command = typeof hook.command === "string" ? `[${hook.command}]: ` : "";
  if (command && stored.startsWith(command)) {
    return stored.slice(command.length);
  }
  if (stored.startsWith(NON_BLOCKING)) {
    const said = stored.slice(NON_BLOCKING.length);
    return said === NO_STDERR ? "" : said;
  }
  return stored;
};

/**
 * A session-start hook that failed, read back as the frame the live stream
 * carried for it (`hook_response`, claude.ts), under a place-holding id until
 * {@link keyHookFailures} names it by the prompt it precedes.
 */
function hookFailure(r: ClaudeRecord): SDKSessionMessage | null {
  const hook = r.attachment;
  if (
    !(
      isRecord(hook) &&
      (hook.type === "hook_non_blocking_error" ||
        hook.type === "hook_blocking_error")
    ) ||
    hook.hookEvent !== "SessionStart"
  ) {
    return null;
  }
  return systemMessage(r, {
    type: "system",
    subtype: "hook_response",
    uuid: r.uuid,
    session_id: r.sessionId ?? "",
    hook_name: typeof hook.hookName === "string" ? hook.hookName : undefined,
    exit_code: typeof hook.exitCode === "number" ? hook.exitCode : undefined,
    stdout: typeof hook.stdout === "string" ? hook.stdout : "",
    stderr: bareStderr(hook),
  });
}

/** A system frame read back from record `r`, as the SDK's session message carries it. */
function systemMessage(
  r: ClaudeRecord,
  frame: NeutralSystemMessage
): SDKSessionMessage {
  return {
    message: frame,
    parent_agent_id: null,
    parent_tool_use_id: null,
    session_id: r.sessionId ?? "",
    timestamp: r.timestamp ?? "",
    type: "system",
    uuid: r.uuid,
  };
}

/**
 * Names each read-back hook failure by the prompt record that follows it —
 * the prompt its run took up first — and its place among that run's
 * failures ({@link hookFailureId}).
 */
function keyHookFailures(messages: SDKSessionMessage[]): SDKSessionMessage[] {
  let run: SDKSessionMessage[] = [];
  for (const msg of messages) {
    if (
      msg.type === "system" &&
      isRecord(msg.message) &&
      msg.message.subtype === "hook_response"
    ) {
      run.push(msg);
      continue;
    }
    if (msg.type === "user" && run.length > 0) {
      for (const [index, failure] of run.entries()) {
        failure.uuid = hookFailureId(msg.sourceUuid ?? msg.uuid, index);
        if (isRecord(failure.message)) {
          failure.message.uuid = failure.uuid;
        }
      }
      run = [];
    }
  }
  return messages;
}

/**
 * A stored compaction boundary as the frame the live stream carried for it
 * (`compact_boundary`, with what triggered it and how full the context was).
 * The CLI writes it as the record its summary hangs from — the root of the
 * chain a read walks back to — so a read that starts at a compaction starts
 * here, and its divider says what the live one said.
 */
/** What starts a compaction, as a boundary's frame says it. */
const COMPACT_TRIGGERS = everyOf<
  NonNullable<NonNullable<NeutralSystemMessage["compact_metadata"]>["trigger"]>
>()(["manual", "auto"]);

function compactBoundary(r: ClaudeRecord): SDKSessionMessage | null {
  if (r.subtype !== "compact_boundary" || r.isSidechain) {
    return null;
  }
  const metadata = compactMetadataOf(r.compactMetadata);
  if (isRewindBoundary(r.uuid, metadata)) {
    return null;
  }
  const trigger = metadata?.trigger;
  return systemMessage(r, {
    type: "system",
    subtype: "compact_boundary",
    uuid: r.uuid,
    session_id: r.sessionId ?? "",
    compact_metadata: {
      trigger: isOneOf(COMPACT_TRIGGERS, trigger) ? trigger : undefined,
      pre_tokens: metadata?.preTokens,
    },
  });
}

/**
 * A slash command CawCo sent quietly: a skill a spawn loads before its brief
 * (claude.ts, each `/skill` sent with `shouldQuery: false`). Claude Code
 * stores its echo as a user record opening on `<command-message>` and marks
 * it, as it marks the skill's text after it (`isMeta`), `queueTranscriptOnly`:
 * appended to the transcript, no turn of its own. It is CawCo's mechanics,
 * not the person's words, and leaves no row, as the skill's text leaves none.
 * A command the person typed is sent to be answered: unmarked, it still shows.
 */
const quietCommand = (r: ClaudeRecord): boolean => {
  if (r.type !== "user" || r.queueTranscriptOnly !== true) {
    return false;
  }
  const content = isRecord(r.message) ? r.message.content : undefined;
  return (
    typeof content === "string" &&
    content.trimStart().startsWith("<command-message>")
  );
};

/** Map a chain-walked record to the SDK's output shape. */
function toSDKMessage(r: ClaudeRecord): SDKSessionMessage | null {
  if (r.type === "attachment") {
    return absorbedMessage(r) ?? hookFailure(r);
  }
  if (r.type === "system") {
    return compactBoundary(r);
  }
  if (r.type !== "user" && r.type !== "assistant") {
    return null;
  }
  if (r.isMeta || r.isSidechain || r.teamName || quietCommand(r)) {
    return null;
  }
  const timestamp = r.timestamp ?? "";
  const content = isRecord(r.message) ? r.message.content : undefined;
  if (r.type === "user" && isTaskNotification(content)) {
    return taskNotification(r, content, timestamp);
  }
  const msg: SDKSessionMessage = {
    message:
      r.type === "user" && isRecord(r.message)
        ? withHarnessNote(r.message)
        : (r.message ?? null),
    parent_agent_id: null,
    parent_tool_use_id: null,
    session_id: r.sessionId ?? "",
    timestamp,
    type: r.type,
    uuid: r.uuid,
  };
  if (r.toolUseResult !== undefined) {
    msg.toolUseResult = r.toolUseResult;
  }
  if (r.isCompactSummary === true) {
    msg.compactSummary = true;
  }
  if (r.type === "assistant" && typeof r.error === "string") {
    msg.error = r.error;
  }
  return msg;
}

/**
 * The user records that join several queued prompts, by uuid, and how many.
 *
 * The CLI takes up everything queued behind a turn at once, as the next turn:
 * one `queue-operation` `dequeue` line per prompt, then ONE user record under
 * the last prompt's uuid, their words joined by newlines. Measured on CLI
 * 2.1.280, and held for every one of 43 such records across this machine's
 * transcripts: the record's content is exactly the dequeued prompts joined by
 * `\n`, in queue order. The dequeue lines sit right before the record, so a
 * window that holds the record holds them.
 */
function joinedCounts(raw: readonly ChainNode[]): Map<string, number> {
  const joined = new Map<string, number>();
  let dequeued = 0;
  for (const r of raw) {
    if (r.type === "queue-operation" && r.operation === "dequeue") {
      dequeued += 1;
      continue;
    }
    if (r.type === "user" && dequeued > 1 && r.uuid !== undefined) {
      joined.set(r.uuid, dequeued);
    }
    dequeued = 0;
  }
  return joined;
}

// ---------------------------------------------------------------------------
// Line index
// ---------------------------------------------------------------------------

/**
 * The tool calls a message makes, answers, or the task its notification
 * ends, and the row a reader's message draws ({@link ChainNode.ids}): a send
 * the CLI absorbed mid-turn names its row by the send (`sourceUuid`), and the
 * same send handed again after a restart is a user record of that uuid, the
 * one row both draw (core `TranscriptBuilder`: the first wins).
 */
function namedIds(msg: SDKSessionMessage): string[] {
  const ids: string[] = [];
  const frame = isRecord(msg.message) ? msg.message : undefined;
  if (msg.type === "system") {
    if (frame?.subtype === "task_notification") {
      if (typeof frame.tool_use_id === "string") {
        ids.push(frame.tool_use_id);
      }
      if (frame.status && typeof frame.task_id === "string") {
        ids.push(`task:${frame.task_id}`);
      }
    }
    return ids;
  }
  const content = frame?.content;
  if (!Array.isArray(content)) {
    return ids;
  }
  for (const block of content) {
    const id = blockId(msg.type, block);
    if (id !== undefined) {
      ids.push(id);
    }
  }
  return ids;
}

/** The tool call a content block of a `type` message makes (an assistant's) or answers. */
function blockId(type: SDKSessionMessage["type"], block: unknown) {
  if (!isRecord(block)) {
    return;
  }
  if (
    type === "assistant" &&
    block.type === "tool_use" &&
    typeof block.id === "string"
  ) {
    return block.id;
  }
  if (block.type === "tool_result" && typeof block.tool_use_id === "string") {
    return block.tool_use_id;
  }
}

/**
 * Whether a message opens a turn a window may start at: the reader's words,
 * or anyone's sent in their place — the user record the hub resets a
 * keep-alive's quiet at — never a compaction's summary or the CLI's line
 * for a turn it was stopped in.
 */
function opensTurn(msg: SDKSessionMessage): boolean {
  if (msg.type !== "user" || msg.compactSummary || msg.parent_tool_use_id) {
    return false;
  }
  const text = transcriptUserText(msg.message);
  return !!text?.trim() && !interruptLine(text);
}

/**
 * When `record` was sent, if it is the person's prompt: a `user` record that
 * opens a turn ({@link opensTurn}: words of their own, not a compaction's
 * summary or the CLI's line for a stopped turn), not a tool's result, a
 * subagent's, a command's hidden text or a background task's notice
 * ({@link toSDKMessage}). What a stored transcript is placed by
 * (last-prompt.ts).
 */
export function claudePromptAt(record: TranscriptRecord): number | undefined {
  const r = claudeRecordOf(record);
  if (r?.type !== "user" || chainFields(r).toolResult) {
    return;
  }
  const msg = toSDKMessage(r);
  return msg && opensTurn(msg) ? timeOf(r.timestamp) : undefined;
}

/** The lines a prompt can be on ({@link claudePromptAt}), before any is parsed. */
export const CLAUDE_PROMPT_TYPES = typeFilter("user");

/** Whether Claude Code wrote `r` beside the conversation rather than in it ({@link ChainNode.beside}). */
const writtenBeside = (r: ClaudeLine): boolean =>
  r.type === "attachment" ||
  r.subtype === "turn_duration" ||
  r.subtype === "subagent_file_changes" ||
  (r.rowSource === "harness" && r.promptSource === undefined);

/** Whether `r` is an answer the model made, or a prompt: not a tool's result, a line beside or a command's hidden text. */
const saysSomething = (r: ClaudeLine, toolResult: boolean): boolean => {
  if (r.type === "assistant") {
    return r.madeBy === "model";
  }
  const hidden = !!r.isMeta && r.wakeupText === undefined;
  return r.type === "user" && !(toolResult || hidden || writtenBeside(r));
};

/** The fields that place a record among the others ({@link standingOf}, {@link rehangLateResults}). */
const standingFields = (
  r: ClaudeLine,
  toolResult: boolean
): Partial<ChainNode> => ({
  ...(writtenBeside(r) ? { beside: true } : {}),
  ...(r.parentUuid && r.sourceToolAssistantUUID === r.parentUuid
    ? { onItsCall: true }
    : {}),
  ...(saysSomething(r, toolResult) ? { speaks: true } : {}),
});

/** The fields of a record the chain walk reads ({@link ChainNode}). */
function chainFields(r: ClaudeLine): Partial<ChainNode> {
  const fields: Partial<ChainNode> = {};
  if (r.parentUuid !== undefined) {
    fields.parentUuid = r.parentUuid;
  }
  for (const key of [
    "logicalParentUuid",
    "subtype",
    "timestamp",
    "operation",
    "teamName",
  ] as const) {
    const value = r[key];
    if (typeof value === "string" && value) {
      fields[key] = value;
    }
  }
  const metadata = compactMetadataOf(r.compactMetadata);
  if (metadata) {
    fields.compactMetadata = metadata;
  }
  if (r.isSidechain) {
    fields.isSidechain = true;
  }
  if (isRecord(r.attachment) && r.attachment.type === "fork_briefing") {
    fields.briefing = true;
  }
  const changes = changedCallOf(r);
  if (changes !== undefined) {
    fields.changes = changes;
  }
  const message = isRecord(r.message) ? r.message : undefined;
  if (r.type === "assistant" && typeof message?.id === "string") {
    fields.messageId = message.id;
  }
  if (
    r.type === "user" &&
    Array.isArray(message?.content) &&
    message.content.some(
      (block: unknown) => isRecord(block) && block.type === "tool_result"
    )
  ) {
    fields.toolResult = true;
  }
  return { ...fields, ...standingFields(r, fields.toolResult === true) };
}

/** What the message a record makes is, for cutting windows ({@link ChainNode.shows}). */
function messageFacts(r: ClaudeRecord): Partial<ChainNode> {
  const msg = toSDKMessage(r);
  if (!msg) {
    return {};
  }
  const ids = namedIds(msg);
  const opens = opensTurn(msg);
  if (opens) {
    ids.push(msg.sourceUuid ?? msg.uuid);
  }
  return {
    shows:
      msg.type === "system" &&
      isRecord(msg.message) &&
      msg.message.subtype === "hook_response"
        ? "hook"
        : msg.type,
    ...(opens ? { opens: true as const } : {}),
    ...(msg.sourceUuid ? { sourceUuid: msg.sourceUuid } : {}),
    ...(ids.length > 0 ? { ids } : {}),
  };
}

/** One scanned line as the index keeps it ({@link ChainNode}). */
function nodeOf(located: LocatedRecord): ChainNode {
  const place = { offset: located.offset, byteLength: located.byteLength };
  const r = claudeLineOf(located.record);
  // A line not in the shape Claude Code writes its records in: no chain
  // holds it.
  if (!r) {
    return { type: located.record.type, ...place };
  }
  return {
    type: r.type,
    uuid: r.uuid,
    ...place,
    ...chainFields(r),
    ...(isRecordLine(r) ? messageFacts(r) : {}),
  };
}

/** Whether `line` is one a record hangs from: one with a uuid ({@link ClaudeRecord}). */
const isRecordLine = (line: ClaudeLine): line is ClaudeRecord =>
  line.uuid !== undefined;

/** Every transcript's line index, as reads ask for them. */
const indexes = new LineIndexes<ChainNode>(CHAIN_TYPES, nodeOf);

/** The line indexes' memory: the daemon sizes it from machine config. */
export const transcriptIndexes = indexes;

/**
 * The conversation as it was said, laid out for windows: its messages'
 * nodes in order, each one's place by uuid, and where a window may start.
 *
 * A window may start at a message that opens a turn ({@link ChainNode.opens}),
 * unless a hook's failure stands right before it (that failure is named by
 * the message after it, `keyHookFailures`) or an id named before it is named
 * again at or after it ({@link ChainNode.ids}: a call and its answer, a
 * background task and its notification). So whatever folds one message into
 * another (a result into its call, a notification into its subagent) folds
 * within one window, and windows built one at a time from the newest back
 * give the rows a whole read gives, in its order.
 */
interface SaidPlan {
  at: Map<string, number>;
  /** Every line that says something of a hook's change to a call ({@link ChainNode.changes}), in the file's order: no chain need hold it. */
  changes: ChainNode[];
  /** The positions a window may start at, rising; 0 is always one. */
  cuts: number[];
  joined: Map<string, number>;
  nodes: LinkedNode[];
}

/** The lines among `nodes` that say something of a hook's change to a call. */
const changingLines = (nodes: readonly ChainNode[]): ChainNode[] =>
  nodes.filter(({ changes }) => changes !== undefined);

async function saidPlan(all: readonly ChainNode[]): Promise<SaidPlan> {
  // The promise edge of the walk, the loop given one more turn after it.
  const nodes = await runPromise(
    walkChainYielding([...all], true).pipe(
      Effect.map((walked) => walked.filter((node) => node.shows !== undefined)),
      Effect.tap(() => Effect.yieldNow)
    )
  );
  return {
    at: new Map(nodes.map((node, i) => [node.uuid, i])),
    changes: changingLines(all),
    cuts: windowCuts(
      nodes,
      (i) => !!nodes[i]?.opens && nodes[i - 1]?.shows !== "hook"
    ),
    joined: joinedCounts(all),
    nodes,
  };
}

/** One value derived from an index: built once; one that failed is built again by the next read. */
class Memo<T> {
  #held: Promise<T> | undefined;

  of(build: () => Promise<T>): Promise<T> {
    if (this.#held) {
      return this.#held;
    }
    const built = build();
    this.#held = built;
    built.catch(() => this.#forget(built));
    return built;
  }

  #forget(built: Promise<T>): void {
    if (this.#held === built) {
      this.#held = undefined;
    }
  }
}

/** What a rewind to a message of a conversation is written with ({@link rewindAt}). */
export interface RewindPoint {
  /**
   * The message is from before the conversation's last compaction boundary:
   * the records it held at that message, in order, and the last of them
   * said. Absent for one from after it, or in a conversation never compacted.
   */
  behind?: { kept: string[]; lastSaid: string };
  /** The message's own record. */
  record: ClaudeRecord;
}

/**
 * The transcript at `path` as a rewind to message `at` finds it; undefined
 * when no record of it is that message.
 *
 * What a conversation held at a message from before its last boundary: a
 * message that boundary kept is still on the chain the model reads, after
 * the summary, and the conversation is that chain up to it. Any other was
 * set aside by the compaction, and the conversation is the chain of the file
 * as it stood when that message was its last.
 */
export async function rewindAt(
  path: string,
  at: string
): Promise<RewindPoint | undefined> {
  const { nodes } = await indexes.get(path);
  const place = nodes.findIndex((node) => node.uuid === at);
  if (place < 0) {
    return;
  }
  const [read] = await readSpans(path, [nodes[place]]);
  const record = claudeRecordOf(read);
  if (!record) {
    return;
  }
  if (nodes.findLastIndex(isCompactBoundary) < place) {
    return { record };
  }
  const reads = walkChainWindowed([...nodes], false);
  const on = reads.findIndex((node) => node.uuid === at);
  const held = (
    on < 0
      ? walkChainWindowed(nodes.slice(0, place + 1), false)
      : reads.slice(0, on + 1)
  ).filter((node) => !isCompactBoundary(node));
  const said = held.reduce((last, node) =>
    node.offset > last.offset ? node : last
  );
  return {
    behind: { kept: held.map((node) => node.uuid), lastSaid: said.uuid },
    record,
  };
}

/** What reads derive from one file's index, dropped with its `memo` once the file changes under it. */
class Derived {
  readonly chain = new Memo<LinkedNode[]>();
  readonly joined = new Memo<Map<string, number>>();
  readonly said = new Memo<SaidPlan>();
}

/** The key {@link Derived} is kept under in an index's `memo`. */
const DERIVED = "claude";

/** What reads have derived from `index` so far ({@link Derived}). */
const derivedOf = (index: LineIndex<ChainNode>): Derived => {
  const held = index.memo.get(DERIVED);
  if (held instanceof Derived) {
    return held;
  }
  const made = new Derived();
  index.memo.set(DERIVED, made);
  return made;
};

/** `msg` with each call it makes as `asRun` reads it. */
const callsAsRun = (
  msg: SDKSessionMessage | null,
  asRun: CallReader
): SDKSessionMessage | null => {
  const message = msg?.type === "assistant" ? msg.message : undefined;
  if (!(msg && isRecord(message) && Array.isArray(message.content))) {
    return msg;
  }
  const content = message.content.map((block: unknown) => {
    const { id, name, type } = isRecord(block) ? block : {};
    return isRecord(block) &&
      type === "tool_use" &&
      typeof id === "string" &&
      typeof name === "string"
      ? asRun({ ...block, id, input: block.input, name, type })
      : block;
  });
  return { ...msg, message: { ...message, content } };
};

/** The lines among `nodes` that say something of a hook's change to a call `shown` makes, in the order they were written. */
const changesTo = (
  nodes: readonly ChainNode[],
  shown: readonly ChainNode[]
): ChainNode[] => {
  const calls = new Set(shown.flatMap((node) => node.ids ?? []));
  return nodes.filter(
    ({ changes }) => changes !== undefined && calls.has(changes)
  );
};

/**
 * The messages of `records` in order, each call as `asRun` reads it, joined
 * counts put on and hook failures named, and the first `count` records'
 * alone: a hook failure is named by the user message after it, so a caller
 * reads on past the records it wants until that message.
 */
function messagesOf(
  records: readonly (ClaudeRecord | undefined)[],
  joined: Map<string, number>,
  asRun: CallReader,
  count = records.length
): SDKSessionMessage[] {
  const made: { at: number; msg: SDKSessionMessage }[] = [];
  records.forEach((r, at) => {
    const msg = r ? callsAsRun(toSDKMessage(r), asRun) : null;
    if (r && msg) {
      const times = joined.get(r.uuid);
      made.push({ at, msg: times ? { ...msg, joined: times } : msg });
    }
  });
  keyHookFailures(made.map(({ msg }) => msg));
  return made.flatMap(({ at, msg }) => (at < count ? [msg] : []));
}

/**
 * The messages of `nodes[from..to)` (a said plan's or a chain's), read back
 * by their byte ranges. A range that ends on hook failures nothing has named
 * yet reads on to the user message that names them.
 */
async function messagesAt(
  path: string,
  { changes, joined, nodes }: Pick<SaidPlan, "changes" | "joined" | "nodes">,
  from: number,
  to: number
): Promise<SDKSessionMessage[]> {
  let end = to;
  for (let i = to - 1; i >= from; i -= 1) {
    if (nodes[i].shows === "user") {
      break;
    }
    if (nodes[i].shows === "hook") {
      while (end < nodes.length && nodes[end].shows !== "user") {
        end += 1;
      }
      end = Math.min(end + 1, nodes.length);
      break;
    }
  }
  const shown = nodes.slice(from, end);
  const records = await recordsAt(path, shown);
  const asRun = await callReader(path, [
    ...(await recordsAt(path, changesTo(changes, shown))),
    ...records,
  ]);
  return messagesOf(records, joined, asRun, to - from);
}

/** The records of `nodes` of the transcript at `path`, read back by their byte ranges. */
const recordsAt = async (
  path: string,
  nodes: readonly ChainNode[]
): Promise<(ClaudeRecord | undefined)[]> =>
  (await readSpans(path, nodes)).map((record) => claudeRecordOf(record));

// ---------------------------------------------------------------------------
// Public API
//
// A transcript deleted while it is read (its session deleted, its workspace
// retired) reads as one never found, as the harness reads a session with no
// transcript: no messages ({@link transcriptOrGone}).
// ---------------------------------------------------------------------------

/**
 * The active conversation chain, whole (matching the SDK's chain walk), read
 * through the line index: for readers that need all of it (a summariser's
 * answer, a continuation).
 */
export function readSessionChain(path: string): Promise<SDKSessionMessage[]> {
  return transcriptOrGone(async () => {
    const index = await indexes.get(path);
    const nodes = await derivedOf(index).chain.of(() =>
      // The promise edge of the walk.
      runPromise(
        walkChainYielding([...index.nodes], false).pipe(
          Effect.map((walked) =>
            walked.filter((node) => node.shows !== undefined)
          )
        )
      )
    );
    const joined = await derivedOf(index).joined.of(() =>
      Promise.resolve(joinedCounts(index.nodes))
    );
    const changes = changingLines(index.nodes);
    return messagesAt(path, { changes, joined, nodes }, 0, nodes.length);
  }, []);
}

/**
 * Every user/assistant record of the main transcript, in file order — no
 * chain walk, so the history before each compaction and every abandoned
 * branch is there too. For readers that index what a session ever did.
 */
export function readSessionWhole(path: string): Promise<SDKSessionMessage[]> {
  return transcriptOrGone(async () => {
    const index = await indexes.get(path);
    const records = await recordsAt(
      path,
      index.nodes.filter(
        ({ changes, shows }) => shows !== undefined || changes !== undefined
      )
    );
    const asRun = await callReader(path, records);
    return records.flatMap((r) => {
      const msg = r ? callsAsRun(toSDKMessage(r), asRun) : null;
      return msg ? [msg] : [];
    });
  }, []);
}

/** The records of `located` by uuid, each parsed ({@link claudeRecordOf}); a line no record hangs from is left out. */
const recordsByUuid = (
  located: readonly LocatedRecord[]
): Map<string, ClaudeRecord> =>
  new Map(
    located.flatMap(({ record }) => {
      const r = claudeRecordOf(record);
      return r ? [[r.uuid, r] as const] : [];
    })
  );

/** The messages of `nodes`, out of what `reader` has read of the end of the transcript at `path` (`raw`, its lines in order): a call's own lines come after it, so they are read with it. */
const suffixMessages = async (
  path: string,
  { records }: ReverseReader,
  raw: readonly ChainNode[],
  nodes: readonly LinkedNode[]
): Promise<SDKSessionMessage[]> => {
  const byUuid = recordsByUuid(records);
  const shown = nodes.map((node) => byUuid.get(node.uuid));
  const changing = changesTo(raw, nodes).map((node) =>
    byUuid.get(node.uuid ?? "")
  );
  return messagesOf(
    shown,
    joinedCounts(raw),
    await callReader(path, [...changing, ...shown])
  );
};

/** How far back the newest window reads before it takes the line index instead. Ours: 32 MiB. */
// @limit measured: 95% of the fleet's 11,399 transcripts are under 16.5 MB and 99% under 42.3 MB (build-box, 2026-11-26)
const NEWEST_MAX_BYTES = 32 * 1024 * 1024;

/** A window of the conversation as it was said: its messages, and the cursors either side of it. */
export interface SaidWindow {
  messages: SDKSessionMessage[];
  newer: string | null;
  older: string | null;
}

/**
 * A window of the conversation as it was said ({@link withSetAside}): every
 * turn across its compactions, a compaction's boundary between them.
 *
 * The newest window is read backward from the end ({@link newestWindow}); any
 * other through the line index, which a file's first such read builds. A
 * window starts where {@link SaidPlan} lets one, at or before `limit`
 * messages back; `older` names its first message (null at the start), and
 * `newer` the message after its last (null at the end).
 */
export function readSaidWindow(
  path: string,
  ask: WindowAsk
): Promise<SaidWindow> {
  return transcriptOrGone(
    async () => {
      if ("end" in ask) {
        const fast = await newestWindow(path, ask.limit);
        if (fast) {
          return fast;
        }
      }
      const index = await indexes.get(path);
      const plan = await derivedOf(index).said.of(() => saidPlan(index.nodes));
      const { at, cuts, nodes } = plan;
      const { from, to } = windowRange(
        cuts,
        nodes.length,
        (id) => at.get(id),
        ask
      );
      return {
        messages: await messagesAt(path, plan, from, to),
        older: from > 0 ? nodes[from].uuid : null,
        newer: "start" in ask && to < nodes.length ? nodes[to].uuid : null,
      };
    },
    { messages: [], older: null, newer: null }
  );
}

/**
 * The newest window read backward from the end, without the line index: the
 * chain walked over what was read ({@link walkChainWindowed}, an exact
 * suffix of the whole walk), cut where a window may start
 * ({@link SaidPlan}) by what the read alone can tell. Undefined when the read
 * cannot answer exactly within {@link NEWEST_MAX_BYTES}: a compaction's
 * boundary in what was read (the conversation as it was said differs from
 * the chain there), or no place to cut.
 */
async function newestWindow(
  path: string,
  limit: number
): Promise<SaidWindow | undefined> {
  const reader = new ReverseReader(path, {
    prefilter: CHAIN_TYPES,
    maxBytes: NEWEST_MAX_BYTES,
  });
  let target = limit * 2;
  for (;;) {
    await reader.more(target - reader.records.length);
    const raw = reader.records.map(nodeOf);
    if (raw.some(isCompactBoundary)) {
      return;
    }
    const nodes = walkChainWindowed(raw, !reader.complete).filter(
      (node) => node.shows !== undefined
    );
    const from = localCut(nodes, limit);
    if (from !== undefined || reader.complete) {
      const start = from ?? 0;
      return {
        messages: await suffixMessages(path, reader, raw, nodes.slice(start)),
        older:
          start > 0 || !reader.complete ? (nodes[start]?.uuid ?? null) : null,
        newer: null,
      };
    }
    if (reader.spent) {
      return;
    }
    target = Math.max(target * 2, reader.records.length * 2);
  }
}

/**
 * Where the newest window of `nodes` (a suffix of the conversation, its
 * start unseen) may start, `limit` messages back or more: a place
 * {@link SaidPlan} would cut that the suffix alone can vouch for. An id
 * answered in it whose call is not in it was opened before it, so nothing
 * up to that answer may start a window. Undefined when no place is.
 */
function localCut(
  nodes: readonly ChainNode[],
  limit: number
): number | undefined {
  const blocked = new Int32Array(nodes.length + 1);
  for (const [id, { first, last }] of idSpans(nodes)) {
    const from = opensId(nodes[first], id) ? first + 1 : 0;
    if (from <= last) {
      blocked[from] += 1;
      blocked[last + 1] -= 1;
    }
  }
  let [open = 0] = blocked;
  let found: number | undefined;
  for (let i = 1; i < nodes.length && i <= nodes.length - limit; i += 1) {
    open += blocked[i];
    if (open === 0 && nodes[i].opens && nodes[i - 1].shows !== "hook") {
      found = i;
    }
  }
  return found;
}

/**
 * Whether `node` opens `id` rather than answering it: a tool call it makes, a
 * task it ends, the row its message draws. A row's first mention may stand
 * before what a suffix read holds (a send absorbed long before it was handed
 * again); the older window that holds it moves the row there (core
 * `TranscriptBuilder.prepend`).
 */
const opensId = (node: ChainNode, id: string): boolean =>
  node.shows === "assistant" ||
  id.startsWith("task:") ||
  id === (node.sourceUuid ?? node.uuid);

/**
 * Read the newest records from a session transcript, starting from EOF.
 *
 * GUARANTEE: `readSessionEnd(path, N).messages` is always an **exact suffix**
 * of {@link readSessionChain} — same records, same order, ending at the same
 * final record. Its length is `min(N, full)` except when the byte cap
 * prevents the window from growing far enough; then it is shorter but still
 * exact, and `complete` is false. Exact, not self-correcting: no later read
 * is needed to repair ordering or membership — a longer read only extends the
 * suffix at the old end.
 *
 * The windowed chain walk drops the suspect old end (a compact-boundary
 * anchor whose preserved records lie before the window, or a root whose
 * parent does), then the loop below reads further back until N chain
 * messages survive. Each step reads only the bytes before the last
 * ({@link ReverseReader}); nothing is parsed twice and no index is built.
 *
 * Known theoretical gap, never observed in 166 real transcripts: a retried
 * assistant turn whose orphan records sit further from their on-chain anchor
 * than the whole window would be omitted from (not reordered within) the
 * suffix's old end.
 *
 * Returns records in chronological order (oldest first).
 */
export function readSessionEnd(
  path: string,
  count = 200
): Promise<{ complete: boolean; messages: SDKSessionMessage[] }> {
  return transcriptOrGone(() => sessionEnd(path, count), {
    complete: true,
    messages: [],
  });
}

async function sessionEnd(
  path: string,
  count: number
): Promise<{ complete: boolean; messages: SDKSessionMessage[] }> {
  const reader = new ReverseReader(path, { prefilter: CHAIN_TYPES });
  let target = count;
  for (;;) {
    await reader.more(target - reader.records.length);
    const raw = reader.records.map(nodeOf);
    const nodes = walkChainWindowed(raw, !reader.complete);
    const messages = await suffixMessages(path, reader, raw, nodes);
    if (messages.length >= count || reader.complete || reader.spent) {
      return { complete: reader.complete, messages: messages.slice(-count) };
    }
    // Asking for at least double what the last window held widens it.
    target = Math.max(target * 2, reader.records.length * 2);
  }
}

/** A usage count as Claude Code wrote it, none when it wrote none. */
const tokensOf = (count: unknown): number =>
  typeof count === "number" ? count : 0;

/** The context the request behind stored `entry` held; undefined for one that is no answer, or that made no request. */
const contextOf = (entry: SDKSessionMessage): number | undefined => {
  if (entry.type !== "assistant" || entry.error || entry.compactSummary) {
    return;
  }
  const usage = isRecord(entry.message) ? entry.message.usage : undefined;
  return isRecord(usage)
    ? requestTokens({
        cache_creation_input_tokens: tokensOf(
          usage.cache_creation_input_tokens
        ),
        cache_read_input_tokens: tokensOf(usage.cache_read_input_tokens),
        input_tokens: tokensOf(usage.input_tokens),
      })
    : undefined;
};

export async function readSessionContext(path: string) {
  let count = 8;
  let previous = -1;
  for (;;) {
    const { messages, complete } = await readSessionEnd(path, count);
    for (const entry of messages.reverse()) {
      const tokens = contextOf(entry);
      if (tokens !== undefined) {
        return { tokens, readAt: Date.now() };
      }
    }
    if (complete || messages.length === previous) {
      return {
        reason: complete
          ? "no assistant usage"
          : "transcript tail byte limit reached",
      };
    }
    previous = messages.length;
    count *= 2;
  }
}
