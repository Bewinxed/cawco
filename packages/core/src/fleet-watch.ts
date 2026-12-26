/**
 * Fleet watch (Projects spec §5.3, D5; tsk-642): the hub reads every
 * session's stream for a loop or a stall in code, Jev judging only a
 * semantic loop, and a signal climbs a ladder, each rung once: the session
 * itself, its steward (Caw's hearing being one overseer run that decides
 * once), then the person. The hub's side is packages/hub `fleet-watch.ts`;
 * these are the words and shapes every screen shares.
 */

import { cawcoToolOf } from "./cawco-tools";
import type { GoneStore } from "./gone-store";
import { NO_REPLY_TOOL } from "./no-reply";
import type { ChangedOrigin } from "./origin-trust";
import type { SessionPulse } from "./protocol";

/**
 * What fleet watch notices, by kind, in code (hub fleet-watch.ts):
 * - `repeat`: the same call answered by the same result, in a row.
 * - `error`: the same error, by its identity, again in recent turns, a file
 *   change between them or not.
 * - `flip`: the same change landing on a file again, other changes between.
 * - `failure`: the agent's word that a turn failed the same way, again
 *   (core session-messages.ts `REPEATED_FAILURE`).
 * - `stall`: from its process and turn state rather than its transcript, a
 *   turn running with nothing streamed while its process lives.
 * - `semantic`: Jev's yes that a session working with no progress signal
 *   moving is looping, asked only after {@link FLEET_WATCH_LIMITS}
 *   `quietTurns` such turns.
 */
export const FLEET_WATCH_SIGNALS = [
  "repeat",
  "error",
  "flip",
  "failure",
  "stall",
  "semantic",
] as const;
export type FleetWatchSignal = (typeof FLEET_WATCH_SIGNALS)[number];

/**
 * THE DESIGNED WAITS: the CawCo tools whose call goes on until something
 * happens, so the same call made again is the wait going on, never a loop:
 * `finish_item` (waits its landing's turn) and `no_reply_needed` (stands
 * where a turn's closing words would). None waits on the person: a call that
 * asks them answers at once (core asks.ts). By the tool's own name, its
 * harness's prefix off. Fleet watch never counts one toward `repeat`; a
 * work item's turn of them alone keeps its wait on (hub work-items.ts
 * `restsInWait`).
 */
export const DESIGNED_WAITS: ReadonlySet<string> = new Set([
  "finish_item",
  NO_REPLY_TOOL,
]);

/**
 * Whether a session's pulse says work is under way: a turn, or subagents of
 * it. One stopped on a prompt (`blocked`), or inside a call that waits by
 * design ({@link DESIGNED_WAITS}), is not at work.
 */
export const pulseAtWork = (pulse: SessionPulse): boolean =>
  pulse.runningSubagents > 0 ||
  (pulse.activity === "working" &&
    !DESIGNED_WAITS.has(cawcoToolOf(pulse.currentTool?.name ?? "") ?? ""));

/** Whether a session's turn is inside a call, by its pulse: the one stretch of a turn that may say nothing for an hour. */
export const pulseInCall = ({ busy, currentTool }: SessionPulse): boolean =>
  busy && currentTool !== null;

/** The longest result that may be an acknowledgement ({@link acknowledgesOnly}), in characters. */
const ACK_LENGTH = 120;
/** The most words an acknowledgement says beside its call's own input. */
const ACK_WORDS = 8;
/** What no acknowledgement says: a number, a path, a quote, markup, or an absence ("no matches", "not found"). */
const ACK_STATE = /[\d/\\"'`<>{}[\]=|]|\b(?:no|not|none|empty|nothing)\b/iu;
const ACK_SPACE = /\s+/u;

/** Every string and number an input holds, its own key names left out. */
const inputValues = (input: unknown): string[] => {
  if (typeof input === "string") {
    // One character is taken out of no word: it is left as said.
    return input.trim().length > 1 ? [input] : [];
  }
  if (typeof input === "number") {
    return [String(input)];
  }
  if (Array.isArray(input)) {
    return input.flatMap(inputValues);
  }
  return input && typeof input === "object"
    ? Object.values(input).flatMap(inputValues)
    : [];
};

/** The quotes an echoed value may stand in. */
const ACK_QUOTES = ['"', "'", "`", "“"] as const;
const ACK_CLOSES: Readonly<Record<string, string>> = { "“": "”" };

/** `text` with `value` taken out, and the quotes it stood in with it. */
const withoutValue = (text: string, value: string): string =>
  ACK_QUOTES.reduce(
    (left, quote) =>
      left.split(`${quote}${value}${ACK_CLOSES[quote] ?? quote}`).join(" "),
    text
  )
    .split(value)
    .join(" ");

/**
 * THE ACKNOWLEDGEMENT RULE (tsk-670): a successful result that says only
 * that its call ran, and nothing of the state the call left: one line,
 * which, once every value of the call's own input is taken out of it, is a
 * few plain words with no number, path, quote, markup or absence in them.
 * A browser's input tools answer so ("Successfully pressed key:
 * ArrowDown", "Successfully hovered over the element"), the same words
 * however far the page moved, so the same call answered the same way
 * again is the session walking a list, never a sign it sees nothing
 * change: fleet watch counts no such result toward `repeat`. A result that
 * reads state counts as before: an output, a file, a listing, and an
 * absence ("No matches found"), the same answer to a read is the loop's
 * own evidence.
 */
export const acknowledgesOnly = (text: string, input: unknown): boolean => {
  const said = text.trim();
  if (!said || said.includes("\n") || said.length > ACK_LENGTH) {
    return false;
  }
  const rest = inputValues(input)
    .toSorted((a, b) => b.length - a.length)
    .reduce((left, value) => withoutValue(left, value.trim()), said)
    .trim();
  return (
    !ACK_STATE.test(rest) &&
    (rest ? rest.split(ACK_SPACE).length : 0) <= ACK_WORDS
  );
};

/** When each signal opens. Fixed in code, shown as facts in Settings. */
export const FLEET_WATCH_LIMITS = {
  /** The same tool error, normalised, this many times in the session's recent turns. */
  // @limit external: three repeats mark a stuck agent, as OpenCode's doom_loop counts them (https://opencode.ai/docs/permissions); the Projects PRD asks for "same error three times"
  sameError: 3,
  /** The turns `sameError` counts over. */
  errorTurns: 10,
  /** The same tool call (name and normalised input) this many times in a row. */
  // @limit external: three identical tool calls mark a stuck agent: OpenCode's doom_loop is "triggered when the same tool call repeats 3 times with identical input" (https://opencode.ai/docs/permissions)
  sameCall: 3,
  /** Finished turns in a row that made calls of their own and moved no progress signal: Jev is asked whether it loops. */
  // @limit measured: the longest run of finished turns that changed no file is 7 at the 95th percentile of 1,603 landed sessions (fleet transcripts on build-box, 2026-07-25 to 2026-11-26)
  quietTurns: 8,
  /** Minutes a running turn streams nothing while its process lives. */
  // @limit external: Claude Code ends a foreground command at 10 minutes unless it is given longer (BASH_MAX_TIMEOUT_MS, default 600000, https://code.claude.com/docs/en/env-vars), so a turn silent that long hangs, or runs a call that was meant to be long
  stallMinutes: 10,
} as const;

/**
 * What an overseer run finds a cause to be (hub fleet-watch.ts
 * `triage_decide`): a bug in CawCo, a bug in the project, a skill, MCP
 * server or permission missing, a brief that is unclear or cannot be met,
 * or the model's own slip, which leaves nothing lasting.
 */
/** The task field a fleet-watch cause's task keeps its fingerprint in (hub fleet-watch.ts): what makes a second filing of the cause a repeat. */
export const CAUSE_FINGERPRINT_FIELD = "fingerprint";

export const CAUSE_KINDS = [
  "cawco-bug",
  "project-bug",
  "missing-capability",
  "brief",
  "slip",
] as const;
export type CauseKind = (typeof CAUSE_KINDS)[number];

/** Why a hit closed: progress, its steward's word, its overseer's leave, its session's end. */
export const HIT_CLOSES = ["progress", "steered", "left", "ended"] as const;
export type HitClose = (typeof HIT_CLOSES)[number];

/** What one triage decides for the sessions stuck on it, exactly one of these. */
export const TRIAGE_DECISIONS = [
  "steer",
  "interrupt",
  "stop",
  "tell",
  "leave",
] as const;
export type TriageDecision = (typeof TRIAGE_DECISIONS)[number];

/**
 * What a needs-you notice tells of, which alone ends it (hub fleet-watch.ts
 * `isOver`), beside your dismissing it:
 * - `conversation`: what the session does or waits for. It goes once you act
 *   on the session or it moves on, and with the session.
 * - `stuck`: a workspace that can't be retired, while it can't.
 * - `landing-cut`: a landing of a workspace that was cut off, until its work
 *   goes on or it is cleared.
 * - `files`: files set aside from a workspace's path, until you read the
 *   session or they are gone.
 * - `origin`: an origin that may be another repository than it was, until its
 *   machine asks about it no more. About no session.
 * - `store`: a store of conversations that isn't there and that deletions wait
 *   for, until it is back or you say it is gone for good.
 */
export const NOTICE_CAUSES = [
  "conversation",
  "stuck",
  "landing-cut",
  "files",
  "origin",
  "store",
] as const;
export type NoticeCause = (typeof NOTICE_CAUSES)[number];

/** What the hub's word about a workspace's housekeeping tells of (hub workspaces.ts `tellOfHousekeeping`). */
export type HousekeepingCause = Extract<NoticeCause, "landing-cut" | "stuck">;

/** Whether a notice is about a workspace or its files: it stands whatever becomes of its session, deleted or not, a press on it has an agent take it on, and you may dismiss it. */
export const isAboutWorkspace = (
  cause: NoticeCause
): cause is HousekeepingCause | "files" =>
  cause === "files" || cause === "landing-cut" || cause === "stuck";

/**
 * A needs-you notice from fleet watch: a triage told you, or a session in a
 * project whose Caw is off showed two signals (no model is woken there); or
 * from the hub, about a session's work or its workspace. Kept by the hub
 * until its {@link NoticeCause} is over or you dismiss it. A session has one
 * of each cause at a time, for each workspace.
 */
export interface FleetWatchNotice {
  /** ms epoch the hub raised it. */
  at: number;
  /** Why, in a sentence or two: the triage's words, or the signals. */
  body: string;
  /** What it tells of, and what ends it. */
  cause: NoticeCause;
  /** Of `files`, the folders it says where to find (agent found-folder.ts); empty where what was kept of them doesn't read. Null for any other. */
  folders: SetAside[] | null;
  id: string;
  instanceId: string;
  machineId: string;
  /** Of `origin`, the one the person is asked about (hub changed-origins.ts); null for any other. */
  origin: ChangedOrigin | null;
  projectId: string | null;
  /** Of `store`, the one deletions wait for (hub gone-stores.ts), one notice for all of them; null for any other. */
  store: GoneStore | null;
  /** The line: its signals, joined with " · ". */
  title: string;
  /** The workspace it tells of, or at whose path the files were; null for any other. */
  workspaceId: string | null;
}

/** A {@link FleetWatchNotice}'s own words. */
export type NoticeWords = Pick<FleetWatchNotice, "body" | "title">;

/** A folder set aside, and the machine it was set aside on, as it was then: its workspace's row and its session may name another since. */
export interface SetAside {
  machineId: string;
  path: string;
}

/** Hub-originated: every open fleet-watch notice, whole, on each change. */
export interface FleetWatchNoticesFrame {
  instanceId?: undefined;
  kind: "fleet_watch.notices";
  notices: FleetWatchNotice[];
}

/** Fleet watch's settings and facts, as Settings reads them. */
export interface FleetWatchSettings {
  /** Jev answers fleet watch's question: it has a route (a TypeSafe key, or OpenRouter). */
  jev: boolean;
  limits: typeof FLEET_WATCH_LIMITS;
  on: boolean;
}
