/**
 * The sidebar's one Recent list (tsk-323), as a model the rail and the
 * phone's home both draw: every session the person started or wrote in,
 * newest first by their own last word, each with its status in the three
 * words the list knows, grouped by up to three levels (grouping.svelte.ts).
 * Its days are Today, Yesterday, Past 3 days (the two before yesterday) and
 * Older. Grouped by day first, Older has levels of its own (`recentGroups`): it
 * lists the sessions last active in the week before today, and the rest
 * under one last group, "148 over a week old", in the same levels.
 *
 * - Working: the agent writes a reply, or work it started still runs (its
 *   delegates, its project moving it), or its turn ended with work of its
 *   own that will start it again (the hub's `wakesItself`, core
 *   `waitsOnItself`) or a send waiting for it (the hub's `queuedSends`).
 * - Needs you: an ask waits on the person, or it failed, or it stopped at
 *   its account's limit.
 * - Your turn: its turn ended and nothing will start it again.
 *
 * Who is listed: a session the person started (`origin: "person"`) or wrote
 * in (`wroteAt`), never a delegate (it folds under its session) nor one
 * another session took charge of (it folds under that one, which is
 * listed while the one it holds belongs here, until it is pressed Done), a session
 * continued into another only as that other one (`continuedInto`: the
 * continuation takes its row), and one pressed Done (`doneAt` past the
 * person's last word) only while something of it waits on them (an ask, a
 * stop at its limit). A session that failed leaves with Done as a quiet one
 * does, and never without that press. An automatic session (one the hub
 * started on its own for a task, a routine or an event, core `isHubParent`,
 * hanging under no session the list reads) stands as the person's own do,
 * while the Filter menu's Automatic sessions is on (session-filter.svelte.ts):
 * every session that ran is somewhere in Recent.
 *
 * A transcript stored on a machine that was run inside a project's folder
 * there (core `projectAt`) is the hub's to reconcile, off the machine's
 * catalog (hub stored-recent.ts, core `StoredRecent`): one a session of the
 * hub wraps is that session, a row the board lists, or one the hub holds
 * behind it (`boardStore.olderInstances`: the person's own sessions the board no
 * longer lists, and what nests under them), listed by the one rule above, a
 * delegate under its session. Only a transcript no session wraps, that its
 * harness records a person started (core
 * `NeutralSessionInfo.startedBy`: Claude Code's from a terminal, the desktop
 * app or the IDE; none of OpenCode's or pi's, which record nothing that
 * tells a typed session from a program's run), stands as a stored row,
 * under its project: Your turn, never unread, and no Done (the hub keeps
 * nothing for a transcript it never ran to archive it by). Every other one
 * (a program's run, one outside every project's folder) is found in Jump's
 * search.
 *
 * Order: the person's last message to it (`wroteAt`, a stored transcript's
 * read from it by its harness), else its start (`createdAt`): an agent's
 * reply never moves a row. When a session was last active (`lastAt`, the age
 * its row shows) says only which part of Older it stands in (`Span`).
 */

import { isDone, railParentOf } from "@cawco/core/project-membership";
import { personsOwn } from "@cawco/core/protocol";
import type { NeutralSessionInfo } from "@cawco/core/session-messages";
import { isHubParent } from "@cawco/core/triggers";
import { sidebarWords } from "@cawco/core/words/sidebar";
import { dueValue } from "#lib/platform/due-text.svelte.js";
import { epochOf } from "../board.svelte";
import type { BoardRow } from "../links";
import { waitsOnReader } from "../older";
import type { ProjectRow } from "../projects";
import { asksStore } from "../stores/asks.svelte";
import { boardStore, isFailed, isStale } from "../stores/board.svelte";
import { projectsStore } from "../stores/projects.svelte";
import { storedStore } from "../stores/stored.svelte";
import type { MarkStatus } from "../TreeMark.svelte";
import { areaIdOf, areas } from "./areas.svelte";
import { foldUnder, type GroupBy, type OlderGroupBy } from "./grouping.svelte";
import {
  endedUnseen,
  isNested,
  isTaken,
  lastAt,
  machineName,
} from "./home-state.svelte";
import { delegatesByTop, takenWaiting, waitingMark } from "./session-branches";
import { filterShown } from "./session-filter.svelte";

export type RecentStatus = "working" | "needs" | "yours";
type Day = "today" | "yesterday" | "threeDays" | "older";
/**
 * When a session of Older was last active: in the week before today (or
 * since), in the week before that, or in a calendar month (`2026-11`).
 */
type Span = "week" | "before" | `${number}-${string}`;

/** What every row of the list says. */
interface EntryBase {
  /** When the person last wrote to it, else when it started: its place. */
  at: number;
  day: Day;
  /** The mark: its own status, or a failed delegate's dot under it. */
  mark: MarkStatus;
  /** When it was last active, by Older's parts; a session of a day before Older is in the week. */
  span: Span;
  status: RecentStatus;
  /** It ended a turn the person has not opened since (home-state `endedUnseen`). */
  unread: boolean;
  /** Something of it waits on the person: an ask, or its stop at its account's limit. */
  waits: boolean;
}

/** One session the hub holds, with what its row says. */
export interface SessionEntry extends EntryBase {
  kind: "session";
  /** Its own turn is over, or it failed, whatever it directs is doing: Done may be offered. */
  rests: boolean;
  row: BoardRow;
  /** Every listed row under it, at any depth, that the filter shows (session-filter.svelte.ts): its delegates. */
  under: BoardRow[];
}

/** One transcript stored on a machine, in a project's folder there. */
export interface StoredEntry extends EntryBase {
  info: NeutralSessionInfo;
  /** `machineId:sessionId`: unique across the fleet. */
  key: string;
  kind: "stored";
  machineId: string;
  /** The project whose folder holds it. */
  project: ProjectRow;
}

export type RecentEntry = SessionEntry | StoredEntry;

/** What a group holds that calls for the person: its sessions that wait on them, and the others that failed. */
export interface Tally {
  failed: number;
  needs: number;
}

/** A group parent and what hangs under it: groups, sessions, or in Older its sessions of the week and then the rest's group. */
export interface RecentGroup {
  /** What it groups by; `beyond`, Older's sessions last active over a week ago. */
  by: GroupBy | OlderGroupBy | "beyond";
  /** Every session it holds, at every level. */
  entries: RecentEntry[];
  /** Its fold's name (grouping.svelte.ts `foldUnder`): its path, but for the days that share theirs. */
  fold: string;
  /** The groups under it, below its own sessions. */
  groups: RecentGroup[];
  /** Its key at its level: a day, a project's id, an area's, a machine's ("" for none). */
  key: string;
  label: string;
  /** Its key and every key above it: unique in the list. */
  path: string;
  /** The sessions directly under it; none where every one is in a group of its own. */
  sessions: RecentEntry[];
  /** No project stands above its sessions: each row names its own. */
  tall: boolean;
  /** It lists every one of its sessions, folding none (older.ts): a day before Older, where days are the only level. */
  whole: boolean;
}

/** A stamp the hub sent: neither absent nor null. */
const stamped = (value: unknown): boolean =>
  value !== null && value !== undefined;

/** The person's own work: they started it, or wrote in it (the hub's rule too). */
const theirs = personsOwn;

/** It waits on the person, or it failed. */
const needsThem = (row: BoardRow): boolean =>
  waitsOnReader(row) || isFailed(row);

/** When the person last wrote to it, else when it started. */
const placeOf = (row: BoardRow): number =>
  stamped(row.wroteAt) ? epochOf(row, "wroteAt") : epochOf(row, "createdAt");

/** It works, or goes on by itself, whatever of it waits on the person. */
export const atWork = (row: BoardRow): boolean => {
  const live = row.status === "running" || row.status === "moving";
  return (
    row.status === "starting" ||
    row.status === "moving" ||
    asksStore.activityOf(row.id) === "working" ||
    asksStore.busyOf(row.id) ||
    (row.runningDelegates ?? 0) > 0 ||
    (live && (row.wakesItself === true || (row.queuedSends ?? 0) > 0))
  );
};

/** Its own status in the list's three words. */
function statusOf(row: BoardRow): RecentStatus {
  if (needsThem(row)) {
    return "needs";
  }
  return atWork(row) ? "working" : "yours";
}

/** Its mark: needs you's dot, a failure's (its own or a delegate's), the echo, or nothing. */
function markOf(
  row: BoardRow,
  status: RecentStatus,
  under: BoardRow[]
): MarkStatus {
  if (isStale(row)) {
    return "idle";
  }
  if (status === "needs") {
    return isFailed(row)
      ? "fail"
      : (asksStore.activityOf(row.id) !== "blocked" && waitingMark(under)) ||
          "attn";
  }
  if (under.some(isFailed)) {
    return "fail";
  }
  return status === "working" ? "live" : "idle";
}

/** The start of the local day `at` falls in, or of the one `days` before it. */
function startOfDay(at: number, days = 0): number {
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - days);
  return day.getTime();
}

/** The days before today that stand as days of their own: Older is what came before them. */
const OLDER_AFTER = 3;

/** The day group `at` falls in, by the reader's own calendar. */
function dayOf(at: number, now: number): Day {
  if (at >= startOfDay(now)) {
    return "today";
  }
  if (at >= startOfDay(now, 1)) {
    return "yesterday";
  }
  return at >= startOfDay(now, OLDER_AFTER) ? "threeDays" : "older";
}

/** The part of Older a session last active at `at` stands in, by the reader's own calendar. */
function spanOf(at: number, now: number): Span {
  if (at >= startOfDay(now, 7)) {
    return "week";
  }
  if (at >= startOfDay(now, 14)) {
    return "before";
  }
  const day = new Date(at);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}`;
}

/** A span's words: a month by its name, with its year when it isn't this one. */
function spanWords(span: Span): string {
  if (span === "week") {
    return sidebarWords.pastWeek;
  }
  if (span === "before") {
    return sidebarWords.weekBefore;
  }
  const [year, month] = span.split("-").map(Number);
  return new Date(year, month - 1).toLocaleDateString("en-US", {
    month: "long",
    year: year === new Date().getFullYear() ? undefined : "numeric",
  });
}

/** The newest span first: the week, the one before it, then the months. */
const SPAN_ORDER: Record<string, number> = { week: 0, before: 1 };
const newestSpan = (a: RecentGroup, b: RecentGroup): number =>
  (SPAN_ORDER[a.key] ?? 2) - (SPAN_ORDER[b.key] ?? 2) ||
  b.key.localeCompare(a.key);

/**
 * The start of today, read off the time on its own due time (`dueValue`):
 * what reads it is made again as the day turns, at midnight. Read off the
 * home's 15 s clock, every row of Recent was made again on each tick,
 * 12-18ms of the phone's board at rest (iOS 27.2 Simulator).
 */
const today = (): number => dueValue((now) => startOfDay(now), String);

/**
 * The sessions Recent reads: the board's listed rows, then the older ones
 * the hub answered the stored transcripts with (`boardStore.olderInstances`),
 * by id.
 */
class Sessions {
  readonly rows = $derived<BoardRow[]>([
    ...boardStore.listedInstances,
    ...boardStore.olderInstances,
  ]);
  readonly byId = $derived(
    new Map(this.rows.map((row) => [row.id, row] as const))
  );
  /** The ones the filter lists (session-filter.svelte.ts). */
  readonly shown = $derived(filterShown(this.byId));
}

const sessions = new Sessions();

/** A session that hangs under another: listed only where the hub stands above it (`automatic`). */
const nested = (row: BoardRow): boolean =>
  isNested(row) && !isHubParent(row.parentInstanceId);

/**
 * Which part of Older each session stands in, read off when it was last
 * active (`lastAt`, which reads the live pulses). The answer goes through
 * one string, equal while no session crosses into another part, so a pulse
 * that moves none wakes nothing that reads it: not the list, nor its rows.
 */
class Spans {
  readonly #said = $derived.by(() => {
    const now = today();
    const older = startOfDay(now, OLDER_AFTER);
    return sessions.rows
      .filter((row) => placeOf(row) < older && !nested(row))
      .map((row) => `${row.id} ${spanOf(lastAt(row) || placeOf(row), now)}`)
      .join("\n");
  });
  readonly byId = $derived(
    new Map(
      this.#said.split("\n").map((line) => line.split(" ") as [string, Span])
    )
  );
}

const spans = new Spans();

/** Continued into a session the list reads: that one takes its row. */
const continued = (row: BoardRow): boolean =>
  !!row.continuedInto && sessions.byId.has(row.continuedInto);

/**
 * A session the hub started on its own (core `isHubParent`) that hangs
 * under no session the list reads (core `railParentOf`): it stands at the
 * top, as nothing above it will draw it.
 */
const automatic = (row: BoardRow): boolean => {
  if (!isHubParent(row.parentInstanceId)) {
    return false;
  }
  const above = railParentOf(row, (id) => sessions.byId.get(id));
  return !(above && sessions.byId.has(above));
};

/** Whether a session belongs in Recent for itself, wherever it hangs; `from`, the one it was continued from. */
function wanted(row: BoardRow, from: BoardRow | undefined): boolean {
  if (continued(row)) {
    return false;
  }
  if (waitsOnReader(row)) {
    return true;
  }
  // Done takes a failed session off as it takes a quiet one.
  if (isDone(row)) {
    return false;
  }
  return isFailed(row) || theirs(row) || (from !== undefined && theirs(from));
}

/**
 * Whether a session stands at the top of Recent (see the module's head).
 * One holding a session it took charge of (`under`) that belongs there for
 * itself is listed though it would not be for its own: that one is found
 * under it. One pressed Done holds none (core `isAdopted`).
 */
function listedHere(
  row: BoardRow,
  under: readonly BoardRow[],
  continuedFrom: ReadonlyMap<string, BoardRow>
): boolean {
  const own = automatic(row);
  if (continued(row) || !(own || !isNested(row))) {
    return false;
  }
  if (
    under.some((one) => isTaken(one) && wanted(one, continuedFrom.get(one.id)))
  ) {
    return true;
  }
  return own
    ? sessions.shown.has(row.id) && (waitsOnReader(row) || !isDone(row))
    : wanted(row, continuedFrom.get(row.id));
}

/**
 * The transcripts stored on the machines that stand as rows: in a project's
 * folder on their machine, started by a person, wrapped by no session, as
 * the hub keeps them (`storedStore.storedTranscripts`, hub stored-recent.ts).
 * Their day is the list's, read with the clock.
 */
class StoredTranscripts {
  readonly entries = $derived.by(() => {
    const out: Omit<StoredEntry, "day" | "span">[] = [];
    for (const {
      machineId,
      projectId,
      info,
    } of storedStore.storedTranscripts) {
      const project = projectsStore.project(projectId);
      if (!project) {
        continue;
      }
      out.push({
        kind: "stored",
        key: `${machineId}:${info.sessionId}`,
        info,
        machineId,
        project,
        at: info.wroteAt ?? info.createdAt ?? 0,
        status: "yours",
        mark: "idle",
        unread: false,
        waits: false,
      });
    }
    return out;
  });
}

const stored = new StoredTranscripts();

/** Recent's rows, newest first: read only where the list is drawn. */
export function recentEntries(): RecentEntry[] {
  const listed = sessions.rows;
  const under = delegatesByTop(listed, sessions.byId);
  /** The sessions continued into another listed one, by that one: theirs if the old was. */
  const continuedFrom = new Map<string, BoardRow>();
  for (const row of listed) {
    if (continued(row) && row.continuedInto) {
      continuedFrom.set(row.continuedInto, row);
    }
  }
  const now = today();
  const entries: RecentEntry[] = [];
  for (const row of listed) {
    const delegates = under.get(row.id) ?? [];
    if (!listedHere(row, delegates, continuedFrom)) {
      continue;
    }
    const own = statusOf(row);
    // A session it took charge of that waits on the person is said on its row.
    const waiting = takenWaiting(delegates).length > 0;
    const status = waiting ? "needs" : own;
    const at = placeOf(row);
    entries.push({
      kind: "session",
      row,
      status,
      // A failed delegate's dot whether or not the filter lists it.
      mark: markOf(row, status, delegates),
      unread: endedUnseen(row),
      at,
      day: dayOf(at, now),
      span: spans.byId.get(row.id) ?? "week",
      rests: own === "yours" || isFailed(row),
      waits: waitsOnReader(row) || waiting,
      under: delegates.filter((one) => sessions.shown.has(one.id)),
    });
  }
  for (const entry of stored.entries) {
    entries.push({
      ...entry,
      day: dayOf(entry.at, now),
      span: spanOf(entry.info.lastModified, now),
    });
  }
  return entries.sort((a, b) => b.at - a.at || (keyOf(a) < keyOf(b) ? -1 : 1));
}

/** A row's key in the list: a session's id, a stored transcript's `machineId:sessionId`. */
const keyOf = (entry: RecentEntry): string =>
  entry.kind === "session" ? entry.row.id : entry.key;

/** The entry's project, if it is in one. */
const projectOf = (entry: RecentEntry) => {
  if (entry.kind === "stored") {
    return entry.project;
  }
  return entry.row.projectId
    ? projectsStore.project(entry.row.projectId)
    : null;
};

/** The machine a row is on. */
const machineOf = (entry: RecentEntry): string =>
  entry.kind === "session" ? entry.row.machineId : entry.machineId;

/** The group a session falls in, by one level: its key and its words. */
function groupOf(
  entry: RecentEntry,
  by: GroupBy | OlderGroupBy
): { key: string; label: string } {
  switch (by) {
    case "day":
      return { key: entry.day, label: sidebarWords[entry.day] };
    case "project": {
      const project = projectOf(entry);
      return project
        ? { key: project.id, label: project.name }
        : { key: "", label: sidebarWords.noProject };
    }
    case "area": {
      const id = areaIdOf(projectOf(entry));
      const name = id ? areas.nameOf(id) : null;
      return id && name
        ? { key: id, label: name }
        : { key: "", label: sidebarWords.noArea };
    }
    case "time":
      return { key: entry.span, label: spanWords(entry.span) };
    case "machine":
      return {
        key: machineOf(entry),
        label: machineName(machineOf(entry)),
      };
    default:
      return by satisfies never;
  }
}

/** Where a group's own groups stand: under its path, their folds named under `fold`. */
interface Above {
  fold: string;
  path: string;
  /** No level so far is a project's. */
  tall: boolean;
}
const TOP: Above = { fold: "", path: "", tall: true };

/** `name` a level under `above`, in a path or a fold's name. */
const beneath = (above: string, name: string): string =>
  above ? `${above}/${name}` : name;

/**
 * The entries under `levels`, each level a group parent in the order of its
 * newest session (the entries come newest first), so Today leads and a
 * project lately written in stands above one gone quiet; by time, the
 * newest part first.
 */
function groupsBy(
  entries: RecentEntry[],
  levels: readonly (GroupBy | OlderGroupBy)[],
  above: Above = TOP
): RecentGroup[] {
  const [by, ...rest] = levels;
  if (!by) {
    return [];
  }
  const groups = new Map<string, RecentGroup>();
  for (const entry of entries) {
    const { key, label } = groupOf(entry, by);
    let group = groups.get(key);
    if (!group) {
      const name = `${by}:${key}`;
      group = {
        by,
        key,
        label,
        path: beneath(above.path, name),
        fold: beneath(above.fold, name),
        entries: [],
        groups: [],
        sessions: [],
        tall: above.tall && by !== "project",
        whole: false,
      };
      groups.set(key, group);
    }
    group.entries.push(entry);
  }
  const out = [...groups.values()];
  for (const group of out) {
    fill(group, group.entries, rest);
  }
  return by === "time" ? out.sort(newestSpan) : out;
}

/** Hangs `entries` under `group`: in groups by `levels`, or with no level left, as its own rows. */
function fill(
  group: RecentGroup,
  entries: RecentEntry[],
  levels: readonly (GroupBy | OlderGroupBy)[]
): void {
  group.sessions = levels.length === 0 ? entries : [];
  group.groups = groupsBy(entries, levels, {
    path: group.path,
    fold: foldUnder(group.fold, group.by, group.key),
    tall: group.tall,
  });
}

/**
 * Older by its own levels: the sessions last active in the week, then one
 * last group of every other, in the same levels. By time first, the parts
 * of the time say that themselves, and it has no such group.
 */
function fillOlder(older: RecentGroup, levels: readonly OlderGroupBy[]): void {
  if (levels[0] === "time") {
    fill(older, older.entries, levels);
    return;
  }
  fill(
    older,
    older.entries.filter((entry) => entry.span === "week"),
    levels
  );
  const entries = older.entries.filter((entry) => entry.span !== "week");
  if (entries.length === 0) {
    return;
  }
  const beyond: RecentGroup = {
    ...older,
    by: "beyond",
    key: "",
    label: sidebarWords.overWeek(entries.length),
    path: beneath(older.path, "beyond"),
    fold: beneath(older.fold, "beyond"),
    entries,
  };
  fill(beyond, entries, levels);
  older.groups.push(beyond);
}

/**
 * Recent's groups: by `levels`, and with Day the first of them, Older by
 * `olderLevels` in place of the levels after Day. Days alone list every
 * session of every day but Older.
 */
export function recentGroups(
  entries: RecentEntry[],
  levels: readonly GroupBy[],
  olderLevels: readonly OlderGroupBy[]
): RecentGroup[] {
  const groups = groupsBy(entries, levels);
  if (levels[0] !== "day") {
    return groups;
  }
  for (const group of groups) {
    if (group.key === "older") {
      fillOlder(group, olderLevels);
    } else {
      group.whole = levels.length === 1;
    }
  }
  return groups;
}

/** What `entries` hold that calls for the person. */
export function tallyOf(entries: readonly RecentEntry[]): Tally {
  let needs = 0;
  let failed = 0;
  for (const entry of entries) {
    if (entry.waits) {
      needs += 1;
    } else if (entry.status === "needs") {
      failed += 1;
    }
  }
  return { needs, failed };
}

/** A machine group's operating system, for its mark. */
export const machineOs = (machineId: string): string =>
  boardStore.machines.find((machine) => machine.machineId === machineId)?.os ??
  "";
