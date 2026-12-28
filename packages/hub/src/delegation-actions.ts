/**
 * The hand-off tools' shared logic, apart from any harness.
 *
 * A session hands work to another session through six tools — list the fleet,
 * hand a note to a peer, start a new session, delegate to a sub-session, and
 * stop or interrupt one of its own delegates — and their bodies are the same
 * whichever harness exposes them: the roster is read off the hub over HTTP, the
 * note is an envelope the daemon already knows how to send. Each harness wraps
 * these in its own tool mechanism (claude's in-process MCP server, pi's
 * `customTools`), and this file is the body they share.
 */

import type { AddressedControl } from "@cawco/core/control-table";
import { controllerOf } from "@cawco/core/controller";
import {
  type DelegateType,
  type MayStart,
  typeDenials,
} from "@cawco/core/delegate-types";
import { boundedRead, Unanswered } from "@cawco/core/effect/bounded";
import type { MachineWriteOp } from "@cawco/core/git-post";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import {
  type PermissionMode,
  type SessionChosenMode,
  WIRE_PERMISSION_MODES,
} from "@cawco/core/harness/modes";
import type {
  GeneratedImage,
  ImageGenerationRequest,
} from "@cawco/core/image-generation";
import { IMAGE_GENERATION_TIMEOUT_MS } from "@cawco/core/image-generation";
import type { LandsMode } from "@cawco/core/injected";
import { handoffMarker, withInputsLine } from "@cawco/core/injected";
import {
  machineCalled,
  machineLabel,
  machinesCalled,
} from "@cawco/core/machine-names";
import type { MachinePath } from "@cawco/core/machine-path";
import type { ReplyOwed } from "@cawco/core/no-reply";
import { promptCacheLife } from "@cawco/core/prompt-cache-life";
import type { InstanceRow, SpawnPayload } from "@cawco/core/protocol";
import { sessionLink } from "@cawco/core/references";
import { relaunchOf } from "@cawco/core/relaunch";
import type { PermissionResult } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { MINUTE_MS, secondsOf } from "@cawco/core/time";
import { withoutUndefined } from "@cawco/core/without-undefined";
import { contextWords } from "@cawco/core/words/context";
import { controlWords } from "@cawco/core/words/control";
import { pauseClock } from "@cawco/core/words/machine-pause";
import { workWords } from "@cawco/core/words/work";
import { Effect } from "effect";
import { ElysiaStatus, problem } from "elysia";
import type { Started } from "./call-cuts";
import type { WorkBudget, WorkItemSubmission } from "./db/stored-types";
import type { DelegateResult } from "./delegate-result";
import type { DelegationSends, SessionEmitted } from "./delegation-sends";
import type {
  DelegateList,
  DelegateListQuery,
  DelegatePeek,
} from "./delegation-tree";
import { byId, handleId, isHandle, mentioned } from "./handles";
import { type KeepAliveRow, provenCold, type TurnReading } from "./keep-alive";
import { boardTitle, leafOf, sessionLabel } from "./labels";
import type { HubLifetimeShape } from "./lifetime";
import type { ReachFor } from "./reach-calls";
import type { ProblemsOf } from "./refusal";
import type {
  SendDelivery,
  SendWait,
  SessionSendEnvelope,
  SessionSendPayload,
} from "./sends";
import type { SessionCalls } from "./session-calls";
import {
  activeAt,
  pageOf,
  resumesOf,
  type SessionFacts,
  type SessionList,
  type SessionListQuery,
  type SessionListRow,
  sessionRole,
  stopOf,
} from "./session-list";
import { cursorAt } from "./views/pages";
import type { WorkItemCalls } from "./work-item-calls";
import { type HandoffInputs, resolveSpawnType } from "./work-items";
import type { Unlanded } from "./workspaces";

/**
 * What a type the caller named adds to a started session. Denied tools come
 * only with a named type: the default type picks what runs, but its deny
 * list is a delegate's (browser checks in chrome-devtools, through the
 * DevTools gate to the project's browser, never the owner's Chrome); a
 * started session is not a delegate and keeps Claude in Chrome. And its toolset (§5.3): the type's `role:`, kept on the row.
 */
const namedTypeSettings = (
  type: DelegateType | undefined,
  projectId: string | undefined
): Pick<
  SpawnPayload,
  "delegateType" | "denyTools" | "useInstead" | "role"
> => ({
  ...typeDenials(type),
  // Kept on the row, so the type's word reads the same for every session.
  ...(type
    ? { delegateType: { name: type.name, ...(projectId ? { projectId } : {}) } }
    : {}),
  ...(type?.role ? { role: type.role } : {}),
});

interface Peer {
  /** Its launch directory, as a listing shows it (`sessionLabel`). */
  dir: string;
  host: string;
  label: string;
  name: string;
  row: InstanceRow;
  /** What the board calls it (`boardTitle`): its given title, else its first words, else its name. */
  title: string;
}

/** How long ago the row moved, for a reader choosing between identical names. */
const ageOf = (at: InstanceRow["updatedAt"]): string => {
  if (!at) {
    return "age unknown";
  }
  const ms = Date.now() - new Date(at).getTime();
  if (!Number.isFinite(ms) || ms < 0) {
    return "age unknown";
  }
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) {
    return "active now";
  }
  if (minutes < 60) {
    return `active ${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 24
    ? `active ${hours}h ago`
    : `active ${Math.round(hours / 24)}d ago`;
};

/** A machine of the fleet as the hub's registry has it (`GET /api/agents`). */
interface Machine {
  hostname: string;
  machineId: string;
  /** Paused by the owner until this time, epoch ms (machine-pause.ts); null or absent when not. */
  pausedUntil?: number | null;
  /** What its pause stopped as it began: "stopped 1 running command"; null or absent when nothing. */
  pauseStopped?: string | null;
  /** `online` while its daemon holds a socket to the hub. */
  status: string;
}

/**
 * The fleet as the hub reads it, in its own process: the board's rows (what
 * `GET /api/instances` answers) and its machines (`GET /api/agents`). These
 * were HTTP calls from the hub to itself, each under a 5 s deadline that ran
 * on the same thread the answer needed: a hub busy for five seconds failed
 * its own sessions' reads (2026-10-09).
 */
export interface Fleet {
  /** What the hub stores of these sessions past their rows (session-list.ts `sessionFacts`). */
  facts: (rows: readonly InstanceRow[]) => Promise<Map<string, SessionFacts>>;
  instances: () => InstanceRow[];
  /** Every session whose latest turn a usage limit ended and nothing carried on since, in any state, as the board lays its rows. */
  limitStopped: () => InstanceRow[];
  machines: () => Machine[];
}

/** The machines work can start on now, by the names delegate and start_session take. */
const onlineNames = (machines: Machine[]): string =>
  machinesCalled(
    machines.filter((machine) => machine.status === "online"),
    machines
  );

/**
 * The one machine `target` names: its machineId, its link, its hostname, or
 * that hostname as the fleet shows it (without `.local`), case aside. An unknown,
 * ambiguous or (unless `offline`) offline name is refused with the machines
 * online now.
 */
export function resolveMachine(
  machines: Machine[],
  target: string,
  offline = false
): Machine {
  const needle = mentioned(target);
  const matches = machines.filter(
    (machine) =>
      machine.machineId.toLowerCase() === needle ||
      machine.hostname.toLowerCase() === needle ||
      machineLabel(machine.hostname).toLowerCase() === needle
  );
  if (matches.length === 0) {
    throw new Error(
      `No machine in the fleet is named "${target}". Online now: ${onlineNames(machines)}.`
    );
  }
  if (matches.length > 1) {
    throw new Error(
      `"${target}" names ${matches.length} machines: ${matches.map((machine) => `${machineLabel(machine.hostname)} (${machine.machineId})`).join(", ")}. Name one by its machineId.`
    );
  }
  const [found] = matches;
  if (!offline && found.status !== "online") {
    throw new Error(
      `${machineCalled(found.machineId, machines)} is offline. Online now: ${onlineNames(machines)}.`
    );
  }
  return found;
}

/** The raw rows behind the roster, before the running/starting narrowing. */
function fleetInstances(fleet: Fleet): {
  rows: InstanceRow[];
  hosts: Map<string, string>;
} {
  const hosts = new Map(
    fleet
      .machines()
      .map((machine) => [machine.machineId, machineLabel(machine.hostname)])
  );
  return { rows: fleet.instances(), hosts };
}

/**
 * The permission mode the calling session runs in, if it has one: the
 * fallback a session it starts takes when nothing else is named. The hub
 * settles it (`settleMode`): a harness with modes needs one, one without
 * takes none.
 */
const callerMode = (
  rows: InstanceRow[],
  instanceId: string
): PermissionMode | undefined => {
  const stored = rows.find((row) => row.id === instanceId)?.permissionMode;
  return WIRE_PERMISSION_MODES.find((mode) => mode === stored);
};

/** The calling session as its handoff marker names it: its row's label, or its folder before it has one. */
const senderName = (own: InstanceRow | undefined, cwd: string): string =>
  own ? sessionLabel(own).name : leafOf(cwd);

const toPeer = (row: InstanceRow, hosts: Map<string, string>): Peer => {
  const { dir, name, tag } = sessionLabel(row);
  return {
    row,
    dir,
    name,
    title: boardTitle(row),
    label: tag,
    host: hosts.get(row.machineId) ?? row.machineId,
  };
};

/**
 * The fleet, read from the hub rather than from this daemon's own sessions:
 * the whole point is reaching a session that is usually somewhere else.
 */
function roster(
  fleet: Fleet,
  exceptInstanceId: string
): {
  peers: Peer[];
  asleep: Peer[];
  own: InstanceRow | undefined;
  hosts: Map<string, string>;
  rows: InstanceRow[];
} {
  const { rows, hosts } = fleetInstances(fleet);
  const own = rows.find((row) => row.id === exceptInstanceId);
  const others = rows.filter((row) => row.id !== exceptInstanceId);
  // `unknown` is a live session whose machine is not connected right now —
  // an agent restart, the two seconds between its socket closing and its
  // register — and a send to it waits for that register at the hub.
  const peers = others
    .filter(
      (row) =>
        row.status === "running" ||
        row.status === "starting" ||
        row.status === "unknown"
    )
    .map((row) => toPeer(row, hosts));
  // What a send wakes (the hub's `wakesForSend`, by core `relaunchOf`): no
  // process, and a conversation to resume or none begun yet, so it starts
  // fresh under its id.
  const asleep = others
    .filter(
      (row) =>
        relaunchOf(row).kind !== "refused" &&
        (row.status === "sleeping" ||
          row.status === "error" ||
          row.status === "stopping" ||
          row.status === "stopped")
    )
    .map((row) => toPeer(row, hosts));
  return { peers, asleep, own, hosts, rows };
}

/** How a session stands to the caller, when it does. */
const relationOf = (
  row: InstanceRow,
  instanceId: string,
  own: InstanceRow | undefined
): SessionListRow["relation"] => {
  if (controllerOf(row) === instanceId) {
    return row.workItemId ? "your delegate" : "you direct it";
  }
  if (own && controllerOf(own) === row.id) {
    return own.workItemId ? "your parent session" : "directs you";
  }
  return row.parentInstanceId === instanceId ? "you started it" : undefined;
};

/** What a handoff's answer adds when it went to the session that directs the caller. */
const aboveWords = (
  row: InstanceRow,
  instanceId: string,
  own: InstanceRow | undefined
): string =>
  own && controllerOf(own) === row.id
    ? `, ${relationOf(row, instanceId, own)}`
    : "";

/** One session as `list_sessions` lists it: its row, what the hub stores of it past that, and how it stands to the caller. */
const listedRow = (
  peer: Peer,
  one: SessionFacts | undefined,
  caller: {
    instanceId: string;
    own: InstanceRow | undefined;
    pausedUntil: number | undefined;
  }
): SessionListRow => {
  const { row } = peer;
  const relation = relationOf(row, caller.instanceId, caller.own);
  const created = row.createdAt ? new Date(row.createdAt).getTime() : null;
  return {
    id: row.id,
    title: peer.title,
    label: peer.label,
    dir: peer.dir,
    machine: peer.host,
    harness: row.harness,
    model: row.model ?? null,
    role: sessionRole(row),
    state: row.status,
    stop: stopOf(row, one),
    account: one?.account ?? null,
    resumes: resumesOf(row, one),
    lastRead: one?.lastRead ?? null,
    personSaid: one?.personSaid ?? null,
    interactedAt: one?.interactedAt ?? null,
    activeAt: activeAt(row, one),
    createdAt: Number.isFinite(created) ? created : null,
    ...(row.kind === "scratch" ? { spinOff: true as const } : {}),
    ...(caller.pausedUntil === undefined
      ? {}
      : { machinePausedUntil: caller.pausedUntil }),
    ...(relation ? { relation } : {}),
  };
};

/**
 * The session a target names by one of its former ids (a session the hub
 * folded into its continuation, the hub's `instanceIdOf`): its id now, and
 * the id it was named by. By id as every tool reads one (handles.ts
 * `byId`), naming only it. Undefined when the target names no former id.
 */
function formerOf(
  formerIds: Record<string, string>,
  target: string
): { now: string; former: string } | undefined {
  const matches = byId(target, Object.keys(formerIds), (id) => id);
  const [former] = matches;
  return matches.length === 1 && former
    ? { now: formerIds[former], former }
    : undefined;
}

/**
 * The session a target names when a continuation took its work item on
 * (its row's `continuedInto`, the hub's `retireContinued`), followed to the
 * last: the id its work goes on in now, and the id it was named by. By id
 * as every tool reads one (handles.ts `byId`) among `rows`, else by its
 * whole id off the board. Undefined when the target names no continued
 * session: the old one never runs again, so nothing is handed to it.
 */
function continuedOf(
  rows: InstanceRow[],
  target: string,
  rowById: (id: string) => InstanceRow | undefined
): { now: string; former: string; continued: true } | undefined {
  const rowOf = (id: string) =>
    rows.find((row) => row.id === id) ?? rowById(id);
  const listed = byId(target, rows, (row) => row.id);
  const called = listed.length === 1 ? listed[0] : rowById(handleId(target));
  if (!called?.continuedInto) {
    return undefined;
  }
  const seen = new Set([called.id]);
  let now = called.continuedInto;
  for (;;) {
    seen.add(now);
    const next = rowOf(now)?.continuedInto;
    if (!next || seen.has(next)) {
      return { now, former: called.id, continued: true };
    }
    now = next;
  }
}

/**
 * The session a target's work goes on in now, by any id it ever had: a
 * former id is the session it was folded into ({@link formerOf}), and one
 * continued since is the one that took its work on ({@link continuedOf}),
 * whichever came first. Undefined when the target names none of either.
 */
function followedOf(
  formerIds: Record<string, string>,
  rows: InstanceRow[],
  target: string,
  rowById: (id: string) => InstanceRow | undefined
): { now: string; former: string; continued?: true } | undefined {
  const folded = formerOf(formerIds, target);
  const continued = continuedOf(rows, folded?.now ?? target, rowById);
  return folded && continued
    ? { ...continued, former: folded.former }
    : (continued ?? folded);
}

/** How a tool's answer names the former id a target was named by. */
const continuesWords = (
  followed: { former: string; continued?: true } | undefined
): string => {
  if (!followed) {
    return "";
  }
  const former = shortId(followed.former);
  return followed.continued
    ? ` (the continuation of ${former}, which never runs again)`
    : ` (once ${former})`;
};

/**
 * A continue_session answered while its job waits on its source's work in
 * flight: what it waits for, for how long that has run, and that it goes on
 * by itself once that ends. Nothing to call again.
 */
const waitingAnswer = (
  source: string,
  target: string,
  waiting: { since: number | null; why: string }
): string => {
  const ran =
    waiting.since === null
      ? ""
      : `, running for ${Math.max(1, Math.round((Date.now() - waiting.since) / 60_000))} min`;
  return `Session ${source} holds work in flight that ending its process would lose (${waiting.why}${ran}), so its continuation waits for it, however long it runs. It goes on by itself in new session ${target} once that work ends: end it to go on sooner. Nothing to call again.`;
};

/**
 * The one session of `peers` the target names by id, as every tool reads
 * one (handles.ts `byId`: its full id, a short id of six or more
 * characters, a `name#` handle, a mention chip); undefined when it names
 * none by id (it may be a name). Several are refused, each listed.
 */
function resolveById(peers: Peer[], target: string): Peer | undefined {
  const found = byId(target, peers, (peer) => peer.row.id);
  if (found.length > 1) {
    throw ambiguous(target, found);
  }
  return found[0];
}

/**
 * The sessions a bare name picks out, by their folder's name or their title:
 * those it names exactly, else those whose name or title holds it.
 */
function named(peers: Peer[], target: string): Peer[] {
  const needle = mentioned(target);
  const exact = peers.filter(
    (peer) =>
      peer.name.toLowerCase() === needle || peer.title.toLowerCase() === needle
  );
  return exact.length
    ? exact
    : peers.filter(
        (peer) =>
          peer.name.toLowerCase().includes(needle) ||
          peer.title.toLowerCase().includes(needle)
      );
}

/**
 * How many sessions a refused name lists by id. A directory's name can match
 * hundreds of sessions that ever ran there; the rest are counted.
 */
// @limit measured: a page; the next page's cursor rides the answer. 12 is the rows one page returns
const LISTED_AT_MOST = 12;

/** How a session with no process is listed: asleep on its conversation, or never started. */
const restingWords = (peer: Peer, asleep: ReadonlySet<Peer>): string => {
  if (!asleep.has(peer)) {
    return "";
  }
  return peer.row.sessionId ? "asleep, " : "never started, ";
};

/**
 * The refusal of a name more than one session answers to: the sessions by
 * id, in the order given, and how many more there are.
 */
function ambiguous(
  target: string,
  candidates: Peer[],
  asleep: ReadonlySet<Peer> = new Set()
): Error {
  const listed = candidates
    .slice(0, LISTED_AT_MOST)
    .map(
      (peer) =>
        `“${peer.title}” ${peer.label} on ${peer.host} (${restingWords(peer, asleep)}${ageOf(peer.row.updatedAt)})`
    )
    .join(", ");
  const more = candidates.length - LISTED_AT_MOST;
  return new Error(
    `"${target}" matches ${candidates.length} sessions: ${listed}${more > 0 ? `, and ${more} more, less recent` : ""}. ` +
      "Name one by its short id — and if you cannot tell them apart, ask rather than guess."
  );
}

/** No `what` answers to `target`: the refusal names every running session. */
const noneMatch = (peers: Peer[], target: string, what: string): Error =>
  new Error(
    `No ${what} matches "${target}". Running now: ${peers.map((peer) => peer.label).join(", ") || "none are running"}.`
  );

/** What `start_session` answers of the session it started, in `folder`: where, on what, in which mode, and how to hand it more. */
const startedText = ({
  id,
  title,
  folder,
  held,
  name,
  spinOff,
  on,
  harness,
  model,
  type,
  permissionMode,
}: {
  folder: MachinePath;
  harness: string;
  /** Why its start waits; it goes by itself. */
  held: string | undefined;
  id: string;
  model: string;
  /** What its handle is named by: the folder it was started in, as {@link sessionLabel} names it. */
  name: string;
  on: string;
  permissionMode: string | undefined;
  spinOff: boolean;
  title: string;
  type: { effort?: string; name: string } | undefined;
}): string =>
  (held
    ? `${workWords.heldStart(sessionLink(id, title), name, held)}${spinOff ? "a spin-off" : "a session"}`
    : `Started ${sessionLink(id, title)} (${name})${spinOff ? " as a spin-off" : ""}`) +
  `${on} in ${folder}, ` +
  `on ${harness} ${model}${type?.effort ? ` at ${type.effort} effort` : ""}${type ? ` (type '${type.name}')` : ""}, ` +
  `in ${permissionMode ?? "this session's own"} permission mode where its harness has modes. ` +
  "It is in the sidebar now, under this session, and the user can open its transcript. " +
  `Hand it more work later with handoff("${name}#${shortId(id)}", ...).`;

/** `body` from session `from` (called `name`) into session `to`. */
const peerSend = (
  to: string,
  from: string,
  name: string,
  body: string,
  extra: { shouldQuery?: false } = {}
): SessionSendPayload => ({
  instanceId: to,
  message: {
    type: "user",
    uuid: crypto.randomUUID(),
    message: { role: "user", content: body },
    parent_tool_use_id: null,
    origin: { kind: "peer", from, name, fromSession: from },
    ...extra,
  },
});

/** When a row last moved, for ordering: the most recent first. */
const movedAt = (peer: Peer) =>
  peer.row.updatedAt ? new Date(peer.row.updatedAt).getTime() || 0 : 0;

/**
 * A hand-off's target, running or asleep (a never-started session counts as
 * asleep). An id — full, or a short id of six or more characters — names one
 * session. A bare name is looked up among both: the session that directs the caller when
 * it answers to the name, else the one session that does. A name more than
 * one session answers to is refused with every one of them by id; it is never
 * guessed. The hub wakes a sleeping target to read it, and starts a
 * never-started one fresh under its id.
 */
function resolveHandoff(
  peers: Peer[],
  asleep: Peer[],
  target: string,
  own: InstanceRow | undefined
): Peer {
  const all = [...peers, ...asleep];
  const identified = resolveById(all, target);
  if (identified) {
    return identified;
  }
  const candidates = named(all, target);
  const controller = own ? controllerOf(own) : null;
  const parent = candidates.find((peer) => peer.row.id === controller);
  if (parent) {
    return parent;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }
  if (candidates.length === 0) {
    throw noneMatch(peers, target, "session, running or asleep,");
  }
  const sleeping = new Set(asleep);
  throw ambiguous(
    target,
    candidates.toSorted(
      (a, b) =>
        Number(sleeping.has(a)) - Number(sleeping.has(b)) ||
        movedAt(b) - movedAt(a)
    ),
    sleeping
  );
}

/**
 * The sessions a short id names that the roster does not hold (the board
 * lists a stopped session for a day): read by the id's prefix, those that a
 * message can still wake, the caller itself never among them.
 */
function beyondBoard(
  lookup: ((prefix: string) => InstanceRow[]) | undefined,
  target: string,
  listed: Peer[],
  self: string
): InstanceRow[] {
  if (
    !(lookup && isHandle(target)) ||
    byId(target, listed, (peer) => peer.row.id).length > 0
  ) {
    return [];
  }
  return lookup(handleId(target)).filter(
    (row) => row.id !== self && relaunchOf(row).kind !== "refused"
  );
}

/** Resolves what the model typed to one session; ambiguity is reported, not guessed. */
function resolve(peers: Peer[], target: string): Peer {
  const identified = resolveById(peers, target);
  if (identified) {
    return identified;
  }
  const candidates = named(peers, target);
  if (candidates.length === 1) {
    return candidates[0];
  }
  if (candidates.length === 0) {
    throw noneMatch(peers, target, "running session");
  }
  throw ambiguous(target, candidates);
}

/** Each hold, in the words `handoff` answers with: queued at the hub, and until when. */
/** A send kept for a session held on its refused sign-in, `until` what would get it going. */
const refusedSignIn = (until: string): string =>
  `Its account's sign-in was refused, so the message is kept at the hub and goes to the session once ${until}.`;

const HOLD_WORDS: Record<Exclude<SendWait, "paused" | "recut">, string> = {
  blocked:
    "Its work item is blocked: its delegate type, its machine or its account is missing, and its session isn't started again without it. The message is kept at the hub and goes to it once that is back; Needs you says what is missing.",
  finishing:
    "It called finish_item, and its turn ends with that call, so the message is kept at the hub until the call answers: if the landing sends the work back, the message joins the turn that goes on; if the work lands, it goes as the session's next turn once that turn is over, and reopens the item.",
  folder:
    "The folder it works in is missing on its machine, so it can't start. The message is kept at the hub and goes to it by itself once the folder is back.",
  store:
    "Its harness's stored conversations can't be read on its machine now, so it can't start. The message is kept at the hub and goes to it by itself once they can be.",
  held: "An interrupt stopped it, and only its parent, its project's conversation or the person wakes it, so the message is kept at the hub and goes to it when one of them next writes to it.",
  starting:
    "Its machine is starting the hub's own launches one at a time, a second or more apart, so the session's start waits its turn at the hub and the message goes right behind it.",
  stopping:
    "It is being stopped, and this message was sent after that stop, so the message is kept at the hub until its process has ended and goes to the session's next one.",
  update:
    "Its machine is installing an update and restarting, so the message is queued at the hub and goes to the session as soon as the update is done.",
  build:
    "Its machine runs a CawCo build older than its hub's, which cannot start sessions for this hub, so the session's start and the message are kept at the hub and go as soon as that machine installs the hub's build.",
  agent:
    "Its machine's agent is restarting, so the message is queued at the hub and goes to the session when the agent is back; it fails if the agent is not back within a minute.",
  hub: "The hub has just started and the session's machine has not reconnected yet, so the message is queued at the hub and goes to the session when it does; it fails if the machine is not back within a minute.",
  offline:
    "Its machine is offline, so the message is kept at the hub and goes to the session once that machine is back.",
  behind:
    "Messages sent to it earlier are still queued at the hub, so this one is queued behind them and goes right after them.",
  resting:
    "It is stopped, and only a person or its parent starts it again, so the message is kept at the hub and goes to it when one of them next writes to it.",
  limit:
    "Its account is at its usage limit, so the message is kept at the hub and goes to the session as soon as it can run again: at the reset, on another account, or once it goes on from a summary.",
  continuing:
    "It is going on from a summary in a fresh conversation, so the message is kept at the hub and goes to it there as soon as that has opened.",
  moving:
    "Its project's folder is moving and it is paused for that, so the message is kept at the hub and goes to it once the move has started it again, or has been called off.",
  signin: refusedSignIn(
    "its account is signed in again or another account takes it"
  ),
  compacting:
    "It moved to another account at its limit and is filing its open items, then compacting, as its first turns there, so the message is kept at the hub and goes to the session as soon as that ends; stopping its turn ends the compaction and sends it now.",
  filing: contextWords.held,
};

/** What the hub did with a hand-off, as its sender is told. */
const deliveryWords = (delivery: SendDelivery): string => {
  if (delivery.cut) {
    return `${workWords.reopenedForInputs(delivery.cut)} ${deliveryWords({ ...delivery, cut: undefined })}`;
  }
  if (delivery.hold === "recut") {
    return workWords.keptForReopen(delivery.reopens ?? { kind: "stands" });
  }
  if (delivery.hold === "paused") {
    return `${delivery.pause ?? "Its machine is paused"}, so the message is queued at the hub and goes to the session when the pause ends.`;
  }
  if (delivery.signInUntil) {
    return refusedSignIn(delivery.signInUntil);
  }
  if (delivery.hold) {
    return HOLD_WORDS[delivery.hold];
  }
  if (delivery.woke === "resume") {
    return "It was asleep; it is being woken to read it.";
  }
  if (delivery.woke === "fresh") {
    return "It never started; it is being started fresh under its id to read it.";
  }
  if (!delivery.busy) {
    return "It was idle, so it reads it now.";
  }
  switch (delivery.aside) {
    case "moves":
      return "It is working, and reads it at its next step: a command it is running moves to the background and keeps going.";
    case "waits":
      return `It is working, and reads it at its next step. A command it is running holds the message up until it ends${delivery.above ? "; interrupt_delegate reaches it now" : ""}.`;
    case undefined:
      return "It is working, and reads it at its next step.";
  }
};

/** What runs the hand-off tools' reads with a deadline: the hub's lifetime. */
type Reads = Pick<HubLifetimeShape, "run">;

export interface HandoffDeps {
  /** Answers its delegate's ask, the delegate running, asleep or done; what became of the answer, or the hub's problem (delegation-sends.ts `answerAsk`). */
  readonly answerAsk: (
    delegate: string,
    requestId: string,
    result: PermissionResult
  ) => ReturnType<DelegationSends["answerAsk"]>;
  /** Whether this session may answer what a session asks, though it directs it not: a check's reviewer on work it directs, or a delegate further down (delegation-sends.ts `answersFor`). */
  readonly answersFor?: (instanceId: string) => boolean;
  /** `set_away_note`: writes the note the person reads over this session's composer on their return (away-notes.ts `write`), its result's words; throws while they are not away. */
  readonly awayNote: (note: string) => string;
  /**
   * The harness's id for this call (Claude Code's tool_use id, pi's
   * toolCallId, OpenCode's call id), when it names one: a machine_pause of
   * the caller's own machine cuts its turn once this call is answered.
   */
  readonly callId?: string;
  /**
   * The calls its other tools make, the same functions their routes call
   * (session-calls.ts): called directly, never over the hub's own HTTP.
   */
  readonly calls: SessionCalls;
  /** What it is working on, so the receiver knows who is calling. */
  readonly cwd: string;
  /** This session's own delegation tree, read by the hub (delegation-tree.ts). */
  readonly delegateList?: (
    query: DelegateListQuery
  ) => Promise<DelegateList | DelegatePeek>;
  /**
   * Hands a send to the hub's one send path now, and answers what became of
   * it: a send that does not go answers the hub's problem, in its reason.
   */
  readonly deliver: (
    envelope: SessionSendEnvelope
  ) => ReturnType<DelegationSends["deliver"]>;
  /** Puts an envelope on the daemon's hub socket: a send only as this session's. */
  readonly emit: (envelope: SessionEmitted) => void;
  /** The board and the machines, read in the hub's own process. */
  readonly fleet: Fleet;
  /**
   * The sessions this one was forked from, nearest first (server.ts
   * `forkLineage`); empty for a session that is no fork. Their delegates are
   * theirs: this session cannot hand off to, stop, interrupt or answer one.
   */
  readonly forkOrigins?: () => ForkOrigin[];
  /**
   * Every former id, by the id its session has now: sessions whose
   * continuations at their account's limit the hub folded into one (db
   * `formerIds`). A target named by one reaches its session.
   */
  readonly formerIds: () => Record<string, string>;
  /**
   * A send with inputs (hub handed-input.ts) to session `target`, through
   * the hub's one step that writes them and sends (work-items.ts
   * `handOff`): `compose` makes the send once the hub knows where they
   * landed. The hub's problem, nothing sent, when an input cannot go or be
   * written.
   */
  readonly handOff: (
    target: string,
    inputs: unknown[],
    compose: (landed: HandoffInputs) => SessionSendEnvelope
  ) => ReturnType<DelegationSends["handOff"]>;
  /** Exact-id lookup includes ended/archived rows outside the live roster. */
  readonly instanceById: (id: string) => InstanceRow | undefined;
  /** The session doing the handing over. */
  readonly instanceId: string;
  /**
   * Sessions whose id starts with `prefix` (six or more characters), in any
   * state find holds: a mention of one the board no longer lists (stopped a
   * day ago) still reaches it.
   */
  readonly instancesByShortId?: (prefix: string) => InstanceRow[];
  /** Whether this session is the conversation of the project of the work item a session runs: it may steer, answer and stop it. */
  readonly ledBy?: (instanceId: string) => boolean;
  /** The hub's lifetime: its reads with a deadline run on it. */
  readonly lifetime: Reads;
  /** The session that works where `target` names a workspace, work item or artifact (places.ts `sessionNamed`); none for a session's own name. */
  readonly placeSession?: (target: string) => InstanceRow | undefined;
  /**
   * The project holding folder `cwd` on machine `machineId` ("" for this
   * session's own), a project's folder on the hub included (server.ts
   * `projectAtFolder`): the project `start_session` names.
   */
  readonly projectAt: (machineId: string, cwd: string) => string | undefined;
  /** The session's project: its delegate types shadow the fleet's. */
  readonly projectId?: string;
  /** What this session's grants, asks and messages reach (reach-calls.ts), bound to it. */
  readonly reach: ReachFor;
  /** Whom this session owes a reply to a message it has read; null for none. While one is owed, `no_reply_needed` refuses. */
  readonly replyOwed: () => ReplyOwed | null;
  /**
   * Why this session may not show the person one of `paths`: one in another
   * workspace's scratch dir or clone that is not its delegates'
   * (shown-files.ts); none when it may show them all.
   */
  readonly shownRefusal?: (
    tool: string,
    paths: readonly string[]
  ) => string | undefined;
  /** Aborts once its asker lets the call go (its harness cut it): what the call reads of a machine is let go with it. */
  readonly signal: AbortSignal;
  /**
   * Starts a session now and holds until its machine says it is in place
   * (spawns.ts `spawnSession`); answers the folder it runs in as the hub
   * settled it. A start that does not go answers the hub's problem.
   */
  readonly spawn: (
    envelope: Parameters<DelegationSends["spawn"]>[0]
  ) => ReturnType<DelegationSends["spawn"]>;
  /**
   * Told what this call started (a delegate, a queued delegate, a session),
   * so the hub stops it if the call's harness cuts the call (call-cuts.ts).
   */
  readonly started?: (thing: Started) => void;
  /** Why the start of a session stands and does not go on now (start-holds.ts `startHeldWords`). */
  readonly startHeld: (instanceId: string) => string | undefined;
  /**
   * The work-item calls its tools make, the same functions their routes
   * call (work-item-calls.ts): called directly, as the session the MCP
   * gateway authenticated, never over the hub's own HTTP.
   */
  readonly work: WorkItemCalls;
}

/** The three hand-off actions, each answering with the text the tool returns. */
export interface HandoffActions {
  /**
   * Answers a delegate's parked ask. `answers` is keyed by the exact question
   * text, each value the chosen option label; `deny` refuses it. Neither means
   * "allow with no changes" — the tool ask's own input stands.
   */
  answerDelegate: (
    target: string,
    requestId: string,
    answers?: Record<string, string>,
    deny?: boolean
  ) => Promise<
    | string
    | Exclude<ReturnType<ReachFor["answer"]>, string | undefined>
    | ProblemsOf<ReturnType<DelegationSends["answerAsk"]>>
  >;
  /** The session's artifact tools' calls (artifacts/calls.ts). */
  readonly artifacts: ReturnType<SessionCalls["artifacts"]>;
  /** `question_close` naming a question to the person (ask-closes.ts `close`). */
  readonly closeAsked: (
    ask: string,
    closing: Parameters<SessionCalls["closeAsked"]>[2]
  ) => Promise<string>;
  /** `question_close` with `until`, whichever kind of question it names. */
  readonly closeUntil: (
    question: string,
    until: string
  ) => ReturnType<SessionCalls["closeUntil"]>;
  readonly continueSession: (input: {
    session: string;
    from?: "summary" | "asks";
    summarizer_harness?: HarnessKind;
    summarizer_model?: string;
    target_harness: HarnessKind;
    target_model: string;
    target_permission_mode?: SessionChosenMode;
    note?: string;
  }) => Promise<
    | {
        summariserInstanceId: string | null;
        targetInstanceId: string;
        text: string;
      }
    | ProblemsOf<ReturnType<SessionCalls["continueFrom"]>>
    | ProblemsOf<ReturnType<SessionCalls["continuationOutcome"]>>
  >;
  /**
   * Starts a work item: a fresh session or a fork of this one in a new workspace, or the follow-up
   * in an existing one, on the session that workspace's last item ran. The
   * hub decides and files everything; this is its request.
   */
  delegate: (
    prompt: string,
    opts: {
      /** What the caller named the work: the item's and its session's title. */
      title: string;
      /** The repository a new workspace is cut from; this session's directory by default. */
      cwd?: string;
      /** The machine it runs on, by hostname or machineId; the caller's by default. */
      machine?: string;
      harness?: HarnessKind;
      model?: string;
      /** The account it runs on, by label or id; placed by the hub when omitted. */
      account?: string;
      skills?: string[];
      /**
       * A named preset from the fleet's delegate types. Its harness/model/
       * effort/skills/denyTools apply first; an explicit `harness`/`model`/
       * `skills` above still overrides what the type says.
       */
      type?: string;
      /**
       * The delegate types the new delegate may start (core `MayStart`);
       * default its type's list, else none: a delegate is a leaf unless
       * granted.
       */
      mayStart?: MayStart;
      /** An existing workspace's id: the new item is its follow-up. */
      workspace?: string;
      /** A workspace of this session's delegates: the new workspace is cut at its branch's head. */
      from?: string;
      /** The item's session forks this conversation, in a new workspace. */
      fork?: boolean;
      /** Its session starts clean, with no instruction context (core `SpawnPayload.clean`). */
      clean?: boolean;
      /** What it is handed (hub handed-input.ts), written into its `$TMPDIR/inputs/` before its brief. */
      inputs?: unknown[];
      /** Where its commits go once it finishes; `main` by default. */
      lands?: LandsMode;
      /** Runs on the machine itself with no clone or boundary, landing nothing (work-items.ts `startHost`). */
      host?: boolean;
      /** Files in its workspace the hub copies into the project's folder. */
      outputs?: string[];
      /** Its group under this session: one combined report once all have ended. */
      group?: string;
      /** Globs of the repository's files it owns. */
      owns?: string[];
      /** What it may spend before the hub stops it. */
      budget?: WorkBudget;
      /**
       * The task of this session's project it is for (`tsk-12`): it is an
       * attempt at that task, briefed with `prompt` above the task file,
       * and its landing moves the task (hub dispatch.ts `AttemptAsk`).
       */
      task?: string;
    }
  ) => Promise<
    | Awaited<ReturnType<WorkItemCalls["delegate"]>>
    | ProblemsOf<ReturnType<typeof checkCold>>
  >;
  /**
   * This session's delegation tree: its delegates, theirs nested; the
   * delegates still queued; and the tree's held workspaces, whose items
   * ended with work that is nowhere else (workspaces.ts `settle`).
   */
  readonly delegateList: (
    query: DelegateListQuery
  ) => Promise<DelegateList | DelegatePeek>;
  /**
   * Lets go of a workspace this session decides (hub workspaces.ts
   * `decides`): what it holds that is nowhere else goes to a carry on its
   * machine, then its private copy goes (work-items.ts `discardFor`). Answers what the hub did.
   */
  readonly discardWorkspace: (
    workspace: string,
    /** `ask`: the person decides, while what it serves waits on him; `reason`, which he reads first. */
    asked?: { ask?: boolean; reason?: string }
  ) => ReturnType<WorkItemCalls["discard"]>;
  /**
   * Finishes this session's work item: the hub lands it, or fails it as
   * blocked. Answers what the hub says of it.
   */
  readonly finishItem: (
    request: WorkItemSubmission
  ) => ReturnType<WorkItemCalls["finishItem"]>;
  /** `answer_delegate` with `forward`: its delegate's question goes to the person (asks.ts `forward`). */
  readonly forwardAsked: (requestId: string) => string;
  readonly generateImage: (
    request: ImageGenerationRequest
  ) => Promise<
    | GeneratedImage
    | ProblemsOf<ReturnType<SessionCalls["generateImage"]>>
    | ReturnType<
        typeof problem<504, { code: "image-hub-unanswered"; detail: string }>
      >
  >;
  /**
   * One write on a repository's forge, made on this session's machine with
   * its own sign-in there, through the write door (writes.ts). Answers what
   * came of it, in words.
   */
  readonly gitPost: (ask: {
    op: MachineWriteOp;
    repo?: string;
  }) => ReturnType<SessionCalls["gitPost"]>;
  /** Makes each pull request or issue `urls` name this session's own, where no open session answers for it (take-over.ts). */
  readonly gitTakeOver: (
    urls: readonly string[]
  ) => Promise<Awaited<ReturnType<SessionCalls["takeOver"]>>>;
  /**
   * Sends `message` to another session; `inputs` (hub handed-input.ts)
   * are written first into the target's inputs folder (its work item's
   * `$TMPDIR/inputs/`, or a session with no work item's own), where
   * handoff's relations reach: its parent, a session it delegated or
   * started, its project's conversation (work-items.ts `inputsGo`).
   */
  handoff: (
    target: string,
    message: string,
    inputs?: unknown[]
  ) => Promise<
    | string
    | ProblemsOf<ReturnType<typeof checkCold>>
    | ProblemsOf<ReturnType<HandoffDeps["deliver"]>>
    | ProblemsOf<ReturnType<HandoffDeps["handOff"]>>
  >;
  interruptDelegate: (target: string) => string;
  readonly listDelegateTypes: () => Promise<
    ReturnType<SessionCalls["delegateTypes"]>
  >;
  /** The fleet's sessions as `list_sessions` asks for them (session-list.ts). */
  listSessions: (query: SessionListQuery) => Promise<SessionList>;
  /**
   * Pauses the machine `machine` names for `minutes` (machine-pause.ts), or
   * ends its pause (`resume`). Answers what the hub did, in a sentence.
   */
  readonly machinePause: (
    machine: string,
    minutes?: number,
    resume?: boolean
  ) => Promise<
    | string
    | ProblemsOf<ReturnType<SessionCalls["pauseMachine"]>>
    | ProblemsOf<ReturnType<SessionCalls["resumeMachine"]>>
  >;
  /**
   * Summarises another session with the chosen summariser through the hub's
   * own continuation: a new session starts seeded with the summary and that
   * session's open items, and takes over its delegates; that one is only
   * read. Never the calling session itself. `from: "asks"`: nothing is
   * summarised, and the new session opens on the messages it was asked
   * alone (the person's; a delegate's brief and hand-offs from its parent),
   * verbatim and in order, and the open items.
   */
  /** This session's Open items section, built by the hub from its records (open-items.ts): its questions from `cursor`, each said whole when `detailed`. */
  readonly openItems: (
    cursor?: string,
    format?: "concise" | "detailed"
  ) => Promise<string | ProblemsOf<ReturnType<SessionCalls["openItems"]>>>;
  /** `reach_ask`: asks this session's parent for a right on another agent or its work (reach-calls.ts `ask`). */
  readonly reachAsk: (
    input: Parameters<ReachFor["ask"]>[0]
  ) => ReturnType<ReachFor["ask"]>;
  /** `reach_grant`: grants or revokes a delegate's right on another agent or its work (reach-calls.ts `grant`). */
  readonly reachGrant: (
    input: Parameters<ReachFor["grant"]>[0]
  ) => ReturnType<ReachFor["grant"]>;
  /** `record_pick` naming a question to the person (ask-closes.ts `record`). */
  readonly recordAsked: (
    ask: string,
    asked: Parameters<SessionCalls["recordAsked"]>[2]
  ) => string;
  /** `set_away_note`: the note the person reads on their return, replaced whole. */
  readonly setAwayNote: (note: string) => Promise<string>;
  /** Names this session; refused, in the hub's words, once the owner has named it. */
  readonly setTitle: (
    title: string
  ) => Promise<ReturnType<SessionCalls["setTitle"]>>;
  /** `show_image`: what the transcript says it shows; throws when the session may not show it (shown-files.ts). */
  readonly showImage: (path: string) => string;
  startSession: (
    cwd: string,
    prompt: string,
    title: string,
    options: {
      spinOff?: boolean;
      /** A delegate type; core `DEFAULT_DELEGATE_TYPE` when omitted. */
      type?: string;
      /** Overrides the type's harness, resolved as delegate's (work-items' `resolveSpawnType`). */
      harness?: HarnessKind;
      /** Overrides the type's model. */
      model?: string;
      /** The account it runs on, by label or id; placed by the hub when omitted. */
      account?: string;
      /** This session's own mode when omitted; never Full Send, which only the owner chooses. */
      permissionMode?: SessionChosenMode;
      /** The machine it runs on, by hostname or machineId; the caller's by default. */
      machine?: string;
    }
  ) => Promise<
    | HandoffResult
    | ProblemsOf<ReturnType<SessionCalls["delegateTypes"]>>
    | ProblemsOf<ReturnType<typeof resolveSpawnType>>
    | ProblemsOf<ReturnType<HandoffDeps["spawn"]>>
  >;
  stopDelegate: (
    target: string
  ) => Promise<
    | string
    | ProblemsOf<ReturnType<WorkItemCalls["withdrawQueued"]>>
    | ProblemsOf<ReturnType<WorkItemCalls["stop"]>>
  >;
}

/**
 * How a work item's session ends its work, as its finish_item says: the
 * clone's landing (`LandsMode`); `folder`, a folder workspace's, whose
 * changes are written into the folder it was made from; or `host`, a
 * host-scope item with no clone, whose report is all it hands in.
 */
export type ItemEnd = LandsMode | "folder" | "host";

/** The structured result of startSession / delegate — the id, title, and the model-facing prose. */
export interface HandoffResult {
  id: string;
  text: string;
  title: string;
}

/** What a `delegate` call started, as a cut of the call stops it (call-cuts.ts). */
const startedOf = (started: DelegateResult): Started => {
  switch (started.state) {
    case "started":
      return { kind: "session", instanceId: started.instanceId };
    case "queued":
      return { kind: "queued-delegate", queued: started.queued };
    case "queued-task":
      return {
        kind: "queued-task",
        projectId: started.projectId,
        taskId: started.task,
      };
  }
};

/** A session a fork branched from, as its refusals name it. */
export interface ForkOrigin {
  id: string;
  title: string;
}

/**
 * The session a fork's target belongs to: one of the sessions it was forked
 * from, when the target is that one's delegate. Never the fork's own parent,
 * nor one of its origins itself, which it may write to as to anyone.
 */
const forkOwner = (
  origins: ForkOrigin[],
  row: InstanceRow,
  own: InstanceRow | undefined
): ForkOrigin | undefined =>
  (own && row.id === controllerOf(own)) ||
  origins.some((origin) => origin.id === row.id)
    ? undefined
    : origins.find((origin) => origin.id === controllerOf(row));

/** Why a fork may not act on its origin's delegate. */
const forkOwnedWords = (peer: Peer, owner: ForkOrigin): string =>
  `${peer.label} (“${peer.title}”) is a delegate of “${owner.title}” (${shortId(owner.id)}), the session this one was forked from. It stays that session's: its reports and asks go there, and only that session hands it work, stops, interrupts or answers it. Nothing was done. Delegate the work yourself if this session needs it.`;

/**
 * Resolves a target among the sessions the caller directs (core
 * `controllerOf`: its delegates, those it took charge of), and the work items of
 * a project it leads (`ledBy`); anything else is refused, a delegate of a
 * session the caller was forked from saying whose it is.
 */
function resolveDelegate(
  peers: Peer[],
  target: string,
  instanceId: string,
  ledBy?: (instanceId: string) => boolean,
  origins: ForkOrigin[] = []
): Peer {
  const mine = peers.filter(
    (peer) =>
      controllerOf(peer.row) === instanceId || ledBy?.(peer.row.id) === true
  );
  try {
    return resolve(mine, target);
  } catch (error) {
    let outside: Peer | undefined;
    try {
      outside = resolve(peers, target);
    } catch {
      outside = undefined;
    }
    const owner = outside && forkOwner(origins, outside.row, undefined);
    if (outside && owner) {
      throw new Error(forkOwnedWords(outside, owner), { cause: error });
    }
    if (outside) {
      throw new Error(controlWords.notYours(target), { cause: error });
    }
    throw error;
  }
}

const coldRefusals = new Map<string, string>();

/**
 * How long a cold check waits for what the session's workspace holds on no
 * remote: long enough for its git to fetch from a remote that answers. The
 * read waits behind whatever else runs in that workspace, and only adds to
 * what the hub knows already. Our own call.
 */
const COLD_WORK_MS = 10_000;
/** A cold refusal's context-size read: short, as it cannot hold the refusal on an offline machine. */
const CONTEXT_SIZE_MS = 3000;

/**
 * Whether a session's prompt cache is warm now (mid-turn, unmeasured, or
 * unexpired); a warm one forgets the cold refusals given about it.
 */
function warmNow(row: KeepAliveRow, how: TurnReading): boolean {
  if (provenCold(row, how)) {
    return false;
  }
  const prefix = `${row.id}:`;
  for (const key of coldRefusals.keys()) {
    if (key.startsWith(prefix)) {
      coldRefusals.delete(key);
    }
  }
  return true;
}

/** One caller's refusal about cold `row`, and the last turn it was given after. */
const refusalOf = (
  row: KeepAliveRow,
  caller: string,
  lastTurnAt: string | null
) => ({
  key: `${row.id}:${caller}`,
  turn: `${row.lastRequestAt?.getTime() ?? ""}:${lastTurnAt ?? ""}`,
});

/**
 * Whether `caller`'s call about cold `row` is the repeat of one refused
 * since that session's last turn: true once, and the refusal is spent.
 */
function repeatOfRefused(
  row: KeepAliveRow,
  caller: string,
  lastTurnAt: string | null
): boolean {
  const { key, turn } = refusalOf(row, caller, lastTurnAt);
  return coldRefusals.get(key) === turn && coldRefusals.delete(key);
}

/** Keeps that `caller` was refused about cold `row`, for the same call again to find ({@link repeatOfRefused}). */
function keepRefusal(
  row: KeepAliveRow,
  caller: string,
  lastTurnAt: string | null
): void {
  const { key, turn } = refusalOf(row, caller, lastTurnAt);
  // Bound warnings in memory; a newer turn also invalidates an unused repeat.
  if (coldRefusals.size >= 256) {
    const oldest = coldRefusals.keys().next().value;
    if (oldest !== undefined) {
      coldRefusals.delete(oldest);
    }
  }
  coldRefusals.set(key, turn);
}

/**
 * What `stop_delegate` answers about the stopped item's workspace, from what
 * it holds on no remote as the stop is made (workspaces.ts `unlandedOf`):
 * held, with what it holds and its two ways out (continue it, or discard it
 * to a carry), the hold being its stopper's to decide (workspaces.ts
 * `carriesOff`); or retiring, holding nothing that is nowhere else, with a
 * handoff cutting it again (what it serves comes back as it is opened,
 * workspaces.ts `revive`). A read that failed says so, and that a hold is
 * told as it comes (workspaces.ts `heldNotice`).
 */
function stoppedHoldWords(
  workspaceId: string,
  unlanded: Unlanded | { error: string } | null
): string {
  const ws = shortId(workspaceId);
  if (!unlanded) {
    return workWords.stopGone(ws);
  }
  if ("error" in unlanded) {
    return `${workWords.stopUnread(ws, unlanded.error)} ${workWords.holdWays(ws)}`;
  }
  const held = [
    unlanded.ahead > 0 &&
      `${unlanded.ahead} commit${unlanded.ahead === 1 ? "" : "s"} on no remote`,
    unlanded.changed > 0 &&
      `${unlanded.changed} changed file${unlanded.changed === 1 ? "" : "s"} or stash${unlanded.changed === 1 ? "" : "es"}`,
  ].filter(Boolean);
  if (held.length > 0) {
    return `${workWords.stopHolds(ws, held.join(" and "))} ${workWords.holdWays(ws, unlanded.copy)}`;
  }
  return workWords.stopRetires(ws);
}

/** The refusal for a cold session whose clean workspace holds commits on no remote: `from` reaches them for a brief's price. */
function fromRefusalText(row: KeepAliveRow, unlanded: Unlanded): string {
  const title = row.title ?? row.derivedTitle ?? sessionLabel(row).dir;
  const commits = `${unlanded.ahead} commit${unlanded.ahead === 1 ? "" : "s"}`;
  const stop = unlanded.live ? "stop its item with stop_delegate, then " : "";
  return `Refused: "${title}" (${shortId(row.id)}) is cold, and its workspace ${shortId(unlanded.workspaceId)} holds ${commits} on no remote with a clean tree. Waking it re-reads its whole transcript at full price; a fresh delegate cut from that workspace's branch starts with those commits for the price of a brief. Nothing was sent.\n\nTo finish that work, ${stop}delegate with from: "${shortId(unlanded.workspaceId)}" and a brief that says what is left to do. If the work needs this session's own history, make the same call again and it will be delivered.`;
}

/**
 * Attach or fresh (§5.9) with a caller: a message to a session whose
 * prompt cache has expired. The hub's records alone say whether it has, and
 * the same call again after a refusal is delivered on them. One that costs no
 * more to wake than a fresh one's first turn (session-calls.ts `coldCosts`)
 * is not refused, a fresh one being what a refusal advises. Before a first
 * refusal, what its workspace holds on no remote is read
 * ({@link unlandedIn}): uncommitted changes, which only its clone reaches,
 * attach; commits with a clean tree are refused naming `delegate` with
 * `from`; anything else is refused with the cost of waking it, saying so
 * when the workspace could not be read. No model weighs it, and no machine
 * that is slow or away holds the answer back.
 * Answers nothing when the message may go, else why it did not.
 */
async function checkCold(
  lifetime: Reads,
  calls: SessionCalls,
  instanceId: string | undefined,
  workspace: string | undefined,
  caller: string
) {
  const state = calls.followupState({ instanceId, workspace });
  if (state instanceof ElysiaStatus) {
    return state;
  }
  if (!state.row) {
    return;
  }
  const { row, midTurn, requestAt, hasTurns, lastTurnAt, activityBound } =
    state;
  if (
    warmNow(row, { midTurn, requestAt, lastTurnAt }) ||
    repeatOfRefused(row, caller, lastTurnAt)
  ) {
    return;
  }
  // Its size before anything is weighed: read off its conversation where no
  // result of its has said it, and kept on its row.
  const contextTokens =
    row.contextTokens ?? (await lifetime.run(measuredContext(calls, row.id)));
  const { fresh, wake } = calls.coldCosts(row.id);
  if (fresh !== null && wake !== null && wake <= fresh) {
    return;
  }
  const unlanded = await lifetime.run(unlandedIn(calls, row.id));
  const read = unlanded && !("error" in unlanded) ? unlanded : undefined;
  if (read && read.changed > 0) {
    return;
  }
  keepRefusal(row, caller, lastTurnAt);
  if (read && read.ahead > 0) {
    return problem(409, {
      code: "cold-commits-unlanded",
      detail: fromRefusalText(row, read),
    });
  }
  return problem(409, {
    code: "session-cold",
    detail: coldRefusalText(
      { ...row, contextTokens },
      lastTurnAt,
      activityBound,
      hasTurns,
      unlanded && "error" in unlanded ? unlanded.error : undefined
    ),
  });
}

/**
 * What a cold session's workspace holds on no remote, or why it could not
 * be read, a read that took too long included; null when it has none.
 */
const unlandedIn = (
  calls: SessionCalls,
  id: string
): Effect.Effect<Unlanded | { error: string } | null> =>
  boundedRead(
    COLD_WORK_MS,
    Effect.promise(() => calls.coldWork(id))
  ).pipe(
    Effect.catch((unanswered) =>
      Effect.succeed({
        error: `it did not answer within ${secondsOf(unanswered.after)} s`,
      })
    )
  );

/**
 * A session's context size, read once for a cold refusal; null when its
 * machine does not say in time, or the read fails: a context read cannot
 * keep a cold-session refusal waiting on an offline machine, and the
 * refusal says the size is unknown as it always has.
 */
const measuredContext = (
  calls: SessionCalls,
  id: string
): Effect.Effect<number | null> =>
  boundedRead(
    CONTEXT_SIZE_MS,
    Effect.tryPromise((signal) => calls.contextSize(id, signal))
  ).pipe(
    Effect.map((reported) =>
      reported instanceof ElysiaStatus || !(reported && "tokens" in reported)
        ? null
        : reported.tokens
    ),
    Effect.orElseSucceed(() => null)
  );

function coldRefusalText(
  row: KeepAliveRow,
  lastTurnAt: string | null,
  activityBound: boolean,
  hasTurns: boolean,
  unread: string | undefined,
  now = Date.now()
): string {
  const title = row.title ?? row.derivedTitle ?? sessionLabel(row).dir;
  const measured = !!(row.cacheTtl && row.lastRequestAt);
  // A turn's end not on record reads as the epoch's start, as it always did.
  const since = row.lastRequestAt ?? new Date(lastTurnAt ?? 0);
  const idle = Math.floor((now - since.getTime()) / 60_000);
  let age = `Its last recorded turn ended ${idle} minutes ago`;
  if (activityBound) {
    age = `Its last model activity was at least ${idle} minutes ago`;
  }
  if (!hasTurns) {
    age = `Its last recorded activity was ${Math.floor((now - new Date(row.updatedAt).getTime()) / 60_000)} minutes ago`;
  }
  if (row.lastRequestAt) {
    age = `Its last request was ${idle} minutes ago`;
  }
  const documented = promptCacheLife(row.harness, row.model);
  let cache = "not measured";
  if (measured) {
    cache = row.cacheTtl === "1h" ? "1 hour" : "5 minutes";
  } else if (documented !== null) {
    cache = `not measured, ${documented / MINUTE_MS} minutes at most by its provider's word`;
  }
  const size =
    row.contextTokens === null
      ? "how large it is isn't known: its size was never recorded and couldn't be read"
      : `about ${(row.contextTokens < 1000 ? row.contextTokens : Math.round(row.contextTokens / 1000) * 1000).toLocaleString("en-US")} tokens as of its last request`;
  const unreadLine = unread
    ? ` Its workspace could not be read (${unread}), so it may hold work that is on no remote.`
    : "";
  return `Refused: "${title}" (${shortId(row.id)}) is cold. ${age} and its prompt cache (${cache}) has expired, so the next message makes it re-read its whole transcript (${size}) at full price.${unreadLine} Nothing was sent.\n\nCheck first:\n1. Does this task need context that session already holds, which a brief could not carry?\n2. Would a fresh delegate with a tight brief cost less than that transcript?\n3. Is the message still needed at all, or was it meant for a session that has moved on?\n\nThen: if a fresh delegate fits, start one with delegate and no workspace. If no message is needed, stop. If this session is the right one, make the same call again and it will be delivered.`;
}

type ContinueSessionInput = Parameters<HandoffActions["continueSession"]>[0];

/** The summariser as `continue_session` names it: `harness/model`, or its account's policy's when it names none. */
const summariserOf = (input: ContinueSessionInput): string =>
  input.summarizer_harness
    ? `${input.summarizer_harness}/${input.summarizer_model ?? "its default model"}`
    : "The summariser its account's routing names";

/**
 * What a continuation goes on from, as the hub's continue route takes it:
 * its asks alone, or a summary by the summariser named, else by the one its
 * account's routing names (core `Compaction.summarizer`).
 */
const continuedFrom = (
  input: ContinueSessionInput
):
  | { asksOnly: true }
  | { summarizer?: { harness: HarnessKind; model?: string } } => {
  if (input.from === "asks") {
    return { asksOnly: true };
  }
  if (!input.summarizer_harness) {
    return {};
  }
  return {
    summarizer: {
      harness: input.summarizer_harness,
      ...(input.summarizer_model ? { model: input.summarizer_model } : {}),
    },
  };
};

/** What a continuation in a new session opened on, as its report says. */
const openedOnWords = (
  input: ContinueSessionInput,
  summariserInstanceId: string | null
): string => {
  if (input.from === "asks") {
    return "It opened on the messages it was asked alone (a delegate's: its brief and its parent's hand-offs); nothing was summarised. ";
  }
  return summariserInstanceId
    ? `${summariserOf(input)} summarised it. `
    : "It was short enough that no summary was needed. ";
};

export const handoffActions = ({
  instanceId,
  instanceById,
  formerIds,
  cwd,
  deliver,
  handOff,
  answerAsk,
  emit,
  spawn,
  startHeld,
  callId,
  started: startedBy,
  projectId,
  projectAt,
  answersFor,
  ledBy,
  forkOrigins = () => [],
  delegateList,
  awayNote,
  shownRefusal,
  fleet,
  instancesByShortId,
  placeSession,
  reach,
  work,
  calls,
  lifetime,
  signal,
}: HandoffDeps): HandoffActions => {
  /** A running delegate of the caller's that `target` names, through any continuation it was followed by. */
  const runningDelegate = (target: string) => {
    const { peers, rows } = roster(fleet, instanceId);
    const followed = followedOf(formerIds(), rows, target, instanceById);
    const peer = resolveDelegate(
      peers,
      followed?.now ?? target,
      instanceId,
      ledBy,
      forkOrigins()
    );
    return { peer, followed };
  };
  /**
   * A delegate of the caller's that `target` names, in whatever state: by
   * id, else by name among the running, else by name among the rest, so a
   * name an older session shares still means the one at work. `also`: the
   * sessions it may act on past those it directs.
   */
  const delegateAnyState = (
    target: string,
    also: (instanceId: string) => boolean = () => false
  ) => {
    const { peers, hosts, rows } = roster(fleet, instanceId);
    const followed = followedOf(formerIds(), rows, target, instanceById);
    const name = followed?.now ?? target;
    const others = rows
      .filter((each) => each.id !== instanceId)
      .map((each) => toPeer(each, hosts));
    // One off the board is still named by its id.
    const byItsId =
      instanceById(handleId(name)) ?? resolveById(others, name)?.row;
    let among = named(peers, name).length > 0 ? peers : others;
    if (byItsId) {
      among = [toPeer(byItsId, hosts)];
    }
    const peer = resolveDelegate(
      among,
      name,
      instanceId,
      (id) => ledBy?.(id) === true || also(id),
      forkOrigins()
    );
    return { peer, followed };
  };
  /**
   * What a `start_session` in `workdir` on `machineId` runs under: the
   * project holding its folder, else the caller's, which its payload names
   * so its row opens there (server.ts `projectOfStart`), and that project's
   * catalog, whose own types shadow the fleet's.
   */
  const startProject = (machineId: string, workdir: string) => {
    const project = projectAt(machineId, workdir) ?? projectId;
    const catalog = calls.delegateTypes(project);
    if (catalog instanceof ElysiaStatus) {
      return catalog;
    }
    return {
      project,
      inProject: project ? { projectId: project } : {},
      types: catalog.types,
    };
  };
  return {
    async delegateList(query) {
      if (!delegateList) {
        throw new Error(
          "delegate_list is read by the hub, which is not wired here."
        );
      }
      return await delegateList(query);
    },
    async openItems(cursor, format) {
      const items = await calls.openItems(instanceId, { cursor, format });
      return items instanceof ElysiaStatus ? items : items.text;
    },
    async continueSession(input) {
      const { rows, hosts } = fleetInstances(fleet);
      const target =
        followedOf(formerIds(), rows, input.session, instanceById)?.now ??
        input.session;
      const source = resolve(
        rows.map((row) => toPeer(row, hosts)),
        target
      ).row.id;
      if (source === instanceId) {
        throw new Error(
          "continue_session continues another session, never this one. If your context is too big, say so in one line: the person compacts it with Claude Code's own /compact."
        );
      }
      // The new session answers permissions as the caller does as it starts
      // (`askedBy`), where its harness has modes; the hub settles it, never
      // the machine's default.
      const started = await calls.continueFrom(source, {
        ...continuedFrom(input),
        target: {
          harness: input.target_harness,
          model: input.target_model,
          ...(input.target_permission_mode
            ? { permissionMode: input.target_permission_mode }
            : {}),
        },
        askedBy: instanceId,
        ...(input.note ? { note: input.note } : {}),
      });
      if (started instanceof ElysiaStatus) {
        return started;
      }
      const { continuationId, targetInstanceId, waiting } = started;
      // Its source holds work in flight that ending it would lose: the job
      // waits for that and goes on by itself, which the caller hears now.
      if (waiting) {
        return {
          summariserInstanceId: null,
          targetInstanceId,
          text: waitingAnswer(source, targetInstanceId, waiting),
        };
      }
      // The hub runs the continuation as its own job; this waits for its report.
      const done = await calls.continuationOutcome(continuationId);
      if (done instanceof ElysiaStatus) {
        return done;
      }
      return {
        summariserInstanceId: done.summariserInstanceId,
        targetInstanceId: done.targetInstanceId,
        text:
          `Continued session ${source} in a new ${input.target_harness} session ` +
          `${done.targetInstanceId} on ${input.target_model}. ` +
          openedOnWords(input, done.summariserInstanceId) +
          `It is the same session from here, under ${done.targetInstanceId}: the source's process is ended, its work item and delegates go on in the new one, and what is sent to the source's id reaches it. ` +
          `The new session opened with:\n\n${done.opening}`,
      };
    },
    async generateImage(request) {
      return await lifetime.run(
        boundedRead(
          IMAGE_GENERATION_TIMEOUT_MS + 60_000,
          Effect.tryPromise({
            try: () => calls.generateImage(instanceId, request),
            catch: (error) => error,
          })
        ).pipe(
          Effect.catchIf(
            (error) => error instanceof Unanswered,
            (unanswered) =>
              Effect.succeed(
                problem(504, {
                  code: "image-hub-unanswered",
                  detail: `The hub did not answer within ${secondsOf(unanswered.after)} s with the image.`,
                })
              )
          )
        )
      );
    },
    gitPost: (ask) => calls.gitPost(instanceId, ask),
    gitTakeOver: async (urls) => await calls.takeOver(instanceId, urls),
    artifacts: calls.artifacts(instanceId, signal),
    closeAsked: (ask, closing) => calls.closeAsked(instanceId, ask, closing),
    closeUntil: (question, until) =>
      calls.closeUntil(instanceId, question, until),
    forwardAsked: (requestId) => {
      // Only its parent grants a delegate's reach: the person isn't asked.
      const kept = reach.kept(requestId);
      if (kept) {
        throw new Error(kept);
      }
      return calls.forwardAsked(instanceId, requestId);
    },
    recordAsked: (ask, asked) => calls.recordAsked(instanceId, ask, asked),
    listDelegateTypes: () => Promise.resolve(calls.delegateTypes(projectId)),
    async listSessions(query: SessionListQuery): Promise<SessionList> {
      const { peers, own, hosts } = roster(fleet, instanceId);
      const machines = fleet.machines();
      const pausedUntil = new Map(
        machines.flatMap((machine) =>
          machine.pausedUntil
            ? [[machine.machineId, machine.pausedUntil] as const]
            : []
        )
      );
      // Stopped at a limit: any state, a sleeping session's too; else the
      // live sessions, as the tool has always listed them.
      const candidates =
        query.stopped === "limit"
          ? fleet
              .limitStopped()
              .filter((row) => row.id !== instanceId)
              .map((row) => toPeer(row, hosts))
          : peers;
      const facts = await fleet.facts(candidates.map((peer) => peer.row));
      const { page, total } = pageOf(
        candidates.map((peer) => peer.row),
        facts,
        query
      );
      const peerOf = new Map(candidates.map((peer) => [peer.row.id, peer]));
      const sessions = page.flatMap((row) => {
        const peer = peerOf.get(row.id);
        return peer
          ? [
              listedRow(peer, facts.get(row.id), {
                instanceId,
                own,
                pausedUntil: pausedUntil.get(row.machineId),
              }),
            ]
          : [];
      });
      const end = query.offset + sessions.length;
      return {
        query: {
          role: query.role,
          sort: query.sort,
          ...(query.stopped ? { stopped: query.stopped } : {}),
          ...(query.since === undefined
            ? {}
            : { since: new Date(query.since).toISOString().slice(0, 10) }),
        },
        sessions,
        total,
        has_more: end < total,
        next_cursor: end < total ? cursorAt(end) : null,
        machines: {
          online: machines
            .filter((machine) => machine.status === "online")
            .map((machine) => ({
              id: machine.machineId,
              name: machineCalled(machine.machineId, machines),
            })),
          paused: machines.flatMap((machine) =>
            machine.pausedUntil
              ? [
                  {
                    id: machine.machineId,
                    name: machineCalled(machine.machineId, machines),
                    until: machine.pausedUntil,
                  },
                ]
              : []
          ),
        },
      };
    },

    async handoff(target: string, message: string, inputs?: unknown[]) {
      const { peers, asleep, own, hosts, rows } = roster(fleet, instanceId);
      /**
       * The session `name` names: one named by a former id by its id now,
       * one a continuation took the work item of by its continuation's.
       */
      const peerOf = (name: string) => {
        const followed = followedOf(formerIds(), rows, name, instanceById);
        const addressed = followed?.now ?? name;
        const unlisted =
          followed && ![...peers, ...asleep].some((p) => p.row.id === addressed)
            ? instanceById(addressed)
            : undefined;
        // A short id the board no longer lists (a session stopped a day ago):
        // still the session it names, woken to read it like any asleep one.
        const beyond = beyondBoard(
          instancesByShortId,
          addressed,
          [...peers, ...asleep],
          instanceId
        );
        const sleeping = [
          ...asleep,
          ...(unlisted ? [toPeer(unlisted, hosts)] : []),
          ...beyond.map((row) => toPeer(row, hosts)),
        ];
        return {
          followed,
          peer: resolveHandoff(peers, sleeping, addressed, own),
        };
      };
      // A session's own name first; else a workspace, work item or
      // artifact, reached through the session that works there.
      let found: ReturnType<typeof peerOf>;
      try {
        found = peerOf(target);
      } catch (error) {
        const there = placeSession?.(target);
        if (!there) {
          throw error;
        }
        found = peerOf(there.id);
      }
      const { followed, peer } = found;
      // A fork's copied history names its origin's delegates; they are not its.
      const owner = forkOwner(forkOrigins(), peer.row, own);
      if (owner) {
        throw new Error(forkOwnedWords(peer, owner));
      }
      // A delegate messages its own line, its project's lead, and others
      // only by its parent's grant (reach.ts `message`).
      const unreached = reach.messages(peer.row, target);
      if (unreached) {
        throw new Error(unreached);
      }
      const above = own && controllerOf(own) === peer.row.id;
      if (!above) {
        const cold = await checkCold(
          lifetime,
          calls,
          peer.row.id,
          undefined,
          instanceId
        );
        if (cold) {
          return cold;
        }
      }
      const whose = aboveWords(peer.row, instanceId, own);
      const from = senderName(own, cwd);
      const said = `${handoffMarker(from, instanceId)}${message}`;
      const envelopeOf = (body: string): SessionSendEnvelope => ({
        verb: "send",
        machineId: peer.row.machineId,
        instanceId: peer.row.id,
        payload: peerSend(peer.row.id, instanceId, from, body, {
          shouldQuery: false,
        }),
      });
      // Delivered now, so the answer says what the hub did with it, not what
      // the roster suggested before it went. Inputs are in its $TMPDIR, in
      // the same step, before the message that names them goes.
      const delivery = inputs?.length
        ? await handOff(peer.row.id, inputs, (landed) =>
            envelopeOf(withInputsLine(said, landed.inputs, landed.folder))
          )
        : await deliver(envelopeOf(said));
      // A delivery says whether its session is busy; anything else is the hub's problem.
      if (!("busy" in delivery)) {
        return delivery;
      }
      const continues = continuesWords(followed);
      const handed = `Handed to ${sessionLink(peer.row.id, peer.title)}, ${peer.label}${continues} (${peer.dir} on ${peer.host}${whose}).`;
      return `${handed} ${deliveryWords(delivery)}`;
    },

    async startSession(
      workdir: string,
      prompt: string,
      title: string,
      {
        spinOff = false,
        type: typeName,
        harness: harnessName,
        model: modelName,
        machine,
        ...opts
      }
    ) {
      // Named: that machine, which must be online. Unnamed: "" is the caller's
      // own, which the hub's forwarder fills in.
      const target = machine
        ? resolveMachine(fleet.machines(), machine)
        : undefined;
      const machineId = target?.machineId ?? "";
      // Nothing is left to the machine's defaults: the type (or `medium`) says
      // what runs, and the caller's own mode is how it answers permissions.
      const started = startProject(machineId, workdir);
      if (started instanceof ElysiaStatus) {
        return started;
      }
      const { project, inProject, types } = started;
      const { rows } = fleetInstances(fleet);
      const resolved = resolveSpawnType(types, {
        type: typeName,
        harness: harnessName,
        model: modelName,
      });
      if (resolved instanceof ElysiaStatus) {
        return resolved;
      }
      const { type, harness, model } = resolved;
      const id = crypto.randomUUID();
      const from = senderName(
        rows.find((row) => row.id === instanceId),
        cwd
      );
      // The mode asked for, if any, and the caller's own to fall back on; the
      // hub settles them by the harness's modes (none at all for pi).
      const payload: SpawnPayload & {
        fallbackPermissionMode?: PermissionMode;
      } = {
        instanceId: id,
        cwd: workdir,
        title,
        harness,
        model,
        account: opts.account,
        permissionMode: opts.permissionMode,
        fallbackPermissionMode: callerMode(rows, instanceId),
        ...(type?.effort ? { effort: type.effort } : {}),
        ...(type?.skills?.length ? { skills: type.skills } : {}),
        ...(typeName ? namedTypeSettings(type, project) : {}),
        ...(spinOff ? { scratch: {} } : {}),
        ...inProject,
        // Its starter: it nests under this session in every rail, as all
        // work another session started does; it is no work item, so it
        // reports nothing back unless this session takes charge of it.
        parent: { instanceId },
        // The machine answers it once the session is in place, or with why it
        // is not; the hub holds the relay until then, so a failed spawn is this
        // tool's error rather than a "Started" for a session that never was.
        requestId: crypto.randomUUID(),
      };
      // Held until the session is in place; answers the folder it runs in, as
      // the hub settled it (`~` resolved, normalised), not the words typed.
      const settled = await spawn({
        verb: "spawn",
        machineId,
        instanceId: id,
        payload,
      });
      // The folder is the settled path; anything else is the hub's problem.
      if (typeof settled !== "string") {
        return settled;
      }
      startedBy?.({ kind: "session", instanceId: id });
      // The marker prefix survives SDK storage (which strips `origin`) so that
      // the transcript builder (`sentRow`, @cawco/core) can still detect the
      // opening prompt as a peer message and render it as `user.peer` instead of
      // the reader's own words — the same marker `handoff()` already uses.
      const body = `${handoffMarker(from, instanceId)}${prompt}`;
      const opening = peerSend(id, instanceId, from, body);
      emit({ verb: "send", machineId, instanceId: id, payload: opening });
      return {
        id,
        title,
        text: startedText({
          id,
          title,
          folder: settled,
          held: startHeld(id),
          name: leafOf(workdir),
          spinOff,
          on: target
            ? ` on ${machineCalled(target.machineId, fleet.machines())}`
            : "",
          harness,
          model,
          type,
          permissionMode: opts.permissionMode,
        }),
      };
    },

    async delegate(prompt, opts) {
      const { machine, ...request } = opts;
      const target = machine
        ? resolveMachine(fleet.machines(), machine)
        : undefined;
      if (opts.workspace) {
        // Any handle of it: its session's, its item's, an artifact's.
        const workspace = await work.followedWorkspace(
          instanceId,
          opts.workspace
        );
        if (workspace instanceof ElysiaStatus) {
          return workspace;
        }
        const cold = await checkCold(
          lifetime,
          calls,
          undefined,
          workspace,
          instanceId
        );
        if (cold) {
          return cold;
        }
      }
      // A fresh remote fetch and, on failure, its acknowledged discard take
      // minutes: nothing here times it out.
      const started = await work.delegate({
        // As `POST /api/work-items` has always read it: a key left
        // undefined is absent, as once the request went as JSON.
        ...withoutUndefined({ ...request, machineId: target?.machineId }),
        title: request.title,
        parentInstanceId: instanceId,
        prompt,
      });
      if (started instanceof ElysiaStatus) {
        return started;
      }
      startedBy?.(startedOf(started));
      return target && started.state === "started"
        ? {
            ...started,
            text: `${started.text} It runs on ${machineCalled(target.machineId, fleet.machines())}.`,
          }
        : started;
    },

    // A landing may wait its turn behind others: nothing here times it out.
    finishItem: (request) => work.finishItem(instanceId, request),

    async discardWorkspace(
      workspace: string,
      asked: { ask?: boolean; reason?: string } = {}
    ) {
      return await work.discard(instanceId, workspace.trim(), asked);
    },

    async stopDelegate(asked: string) {
      // A queued delegate has no session yet: it is withdrawn from the queue.
      const withdrawn = work.withdrawQueued(instanceId, asked);
      if (withdrawn !== undefined) {
        return withdrawn;
      }
      const { peer, followed } = delegateAnyState(asked);
      // The hub walks its tree (tree-stops.ts): what is under it ends first.
      const stopped = work.stop(instanceId, peer.row.id);
      if (stopped instanceof ElysiaStatus) {
        return stopped;
      }
      const stopping = workWords.stopAsked(
        `${peer.label}${continuesWords(followed)}`,
        stopped.under
      );
      if (!peer.row.workItemId) {
        return stopping;
      }
      const itemId = peer.row.workItemId;
      const { unlanded } = (await work.unlandedOf(itemId)) ?? {
        unlanded: { error: `no work item ${itemId}` },
      };
      const item = work.item(itemId);
      if (!item) {
        throw new Error(`no work item ${itemId}`);
      }
      const { workspaceId } = item;
      return `${stopping} ${stoppedHoldWords(workspaceId, unlanded)}`;
    },

    interruptDelegate(target: string): string {
      const { peer, followed } = runningDelegate(target);
      emit({
        verb: "control",
        machineId: peer.row.machineId,
        instanceId: peer.row.id,
        payload: {
          instanceId: peer.row.id,
          requestId: crypto.randomUUID(),
          method: "interrupt",
          args: [],
          from: instanceId,
        } satisfies AddressedControl,
      });
      return (
        `Interrupted your delegate ${peer.label}${continuesWords(followed)}. Its current turn stopped; it keeps all state, ` +
        `and stays idle: no reminder, wait or landing outcome wakes it. Resume or redirect it with handoff("${peer.row.id}", ...).`
      );
    },

    async machinePause(machine, minutes, resume = false) {
      const machines = fleet.machines();
      const found = resolveMachine(machines, machine, true);
      const name = machineCalled(found.machineId, machines);
      if (resume === (minutes !== undefined)) {
        throw new Error(
          "Pass minutes to pause the machine, or resume: true to end its pause."
        );
      }
      const row = resume
        ? calls.resumeMachine(found.machineId)
        : await calls.pauseMachine(
            found.machineId,
            {
              until: new Date(
                Date.now() + (minutes ?? 0) * 60_000
              ).toISOString(),
            },
            // Its own turn, when the machine is its own, is cut once this
            // call is answered, never under it (hub machine-pause.ts
            // `PauseCaller`).
            { instanceId, ...(callId ? { call: callId } : {}) }
          );
      if (row instanceof ElysiaStatus) {
        return row;
      }
      return row.pausedUntil === null
        ? `${name} is not paused: what was kept for it goes now.`
        : `Paused ${name} until ${pauseClock(row.pausedUntil)}: its running turns were stopped${row.pauseStopped ? `, it ${row.pauseStopped}` : ""}, and nothing starts there until then. Work for it waits and runs when the pause ends.`;
    },

    async answerDelegate(
      target: string,
      requestId: string,
      answers?: Record<string, string>,
      deny = false
    ) {
      // A delegate's reach ask is the hub's to answer: no process waits on it.
      const reached = reach.answer(requestId, !deny);
      if (reached !== undefined) {
        return reached;
      }
      const { peer, followed } = delegateAnyState(target, answersFor);
      // The answers alone are all this side has: the delegate's tool call never
      // came here, only the question text and its options did. A question's
      // `updatedInput` has to carry the whole call back or the harness refuses it
      // for the `questions` it is missing, so the harness that parked the ask
      // folds these into the input it kept (settledQuestionResult in
      // @cawco/core, mirroring the dashboard's questionAnswer). A denial gets its
      // words where what was asked is known (delegation-sends.ts `answerForDelegate`).
      let result: PermissionResult;
      if (deny) {
        result = { behavior: "deny", message: "" };
      } else if (answers) {
        result = { behavior: "allow", updatedInput: { answers } };
      } else {
        result = { behavior: "allow" };
      }
      const became = await answerAsk(peer.row.id, requestId, result);
      if (became instanceof ElysiaStatus) {
        return became;
      }
      const head = `${deny ? "Denied" : "Answered"} your delegate ${peer.label}${continuesWords(followed)}'s ask (${requestId}).`;
      return [head, became].filter(Boolean).join(" ");
    },

    reachAsk: (input) => reach.ask(input),
    reachGrant: (input) => reach.grant(input),

    showImage(path) {
      const refusal = shownRefusal?.("show_image", [path]);
      if (refusal) {
        throw new Error(refusal);
      }
      return `Shown in the transcript: ${path}. If the file is missing or later moves, the user sees that instead.`;
    },

    setTitle: (title) => Promise.resolve(calls.setTitle(instanceId, title)),

    // biome-ignore lint/suspicious/useAwait: the declared Promise return type is what the tool awaits; a refusal throws, which the async body turns into a rejection
    async setAwayNote(note) {
      return awayNote(note);
    },
  };
};
