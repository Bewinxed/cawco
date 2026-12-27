/**
 * What the update screens say, as pure functions of what the hub reports:
 * the Update cell of a machine, the Running cell, the rail's count and the
 * one notice. Nothing here knows Svelte.
 */

import {
  type BinaryUpdatePhase,
  type BinaryUpdatePolicy,
  type BinaryUpdateState,
  type BuildCrash,
  holdPhrases,
  hubWaitWords,
  type KeptProcess,
  RESTART_WAIT_CAP_MS,
  type RetiringKeeper,
  type UnmanagedReason,
  unmanagedWords,
} from "@cawco/core/binary-updates";
import type { CawStatus } from "@cawco/core/project-conversation";
import { shortSha } from "@cawco/core/short-id";
import { MINUTE_MS } from "@cawco/core/time";
import { downloadWords } from "@cawco/core/words/downloads";
import { spawnWords } from "@cawco/core/words/spawn";
import { updatesWords } from "@cawco/core/words/updates";
import { span } from "../span";

/** The part of a machine row these functions read. */
export interface UpdateMachine {
  binaryUpdate?: BinaryUpdateState;
  build?: { commit?: string };
  hostname: string;
  /** Offline: its update as it last said it, and when the hub last heard from it (core `MachineStatus.lastBinaryUpdate`). */
  lastBinaryUpdate?: { seenAt: number | null; state: BinaryUpdateState };
  machineId: string;
  status: string;
}

export const isOnline = (machine: { status: string }): boolean =>
  machine.status === "online";

const NIGHTLY_SUFFIX = /-nightly\.(\d+)$/u;
const LIST_MARK = /^(?:[-*+]|\d+\.)\s+/u;
const HEADING = /^#{1,6}\s+(.+?)\s*#*$/u;

/** A version as people read it: no build suffix, and a nightly as `nightly 412`. */
export function displayVersion(version: string): string {
  const plus = version.indexOf("+");
  const bare = plus === -1 ? version : version.slice(0, plus);
  const nightly = NIGHTLY_SUFFIX.exec(bare);
  return nightly ? `nightly ${nightly[1]}` : bare;
}

/** One section of a release's notes: `### New`, `### Improved`, `### Fixed`, or none. */
interface NoteSection {
  heading?: string;
  items: string[];
}

/** A release's notes, as markdown every surface renders the same way. */
export interface ReleaseNotes {
  /** Every section, each its heading and then its bullets. */
  full: string;
  /**
   * The notes in one line, by section: "4 new · 3 improved · 2 fixed";
   * notes written before sections, "5 changes".
   */
  tally: string;
}

/**
 * Splits the notes (docs/releases/README.md) at their headings: each
 * heading opens a section, each other line is one bullet of it. Notes
 * written before sections are bullets under no heading: one list.
 */
function sectionsOf(notes: string): NoteSection[] {
  const sections: NoteSection[] = [];
  let open: NoteSection | undefined;
  for (const raw of notes.split("\n")) {
    const line = raw.trim();
    if (line === "") {
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      open = { heading: heading[1], items: [] };
      sections.push(open);
      continue;
    }
    if (!open) {
      open = { items: [] };
      sections.push(open);
    }
    open.items.push(line.replace(LIST_MARK, ""));
  }
  return sections.filter((section) => section.items.length > 0);
}

const markdownOf = (sections: NoteSection[]): string =>
  sections
    .map((section) =>
      [
        ...(section.heading ? [`### ${section.heading}`, ""] : []),
        ...section.items.map((item) => `- ${item}`),
      ].join("\n")
    )
    .join("\n\n");

/** The notes a build carries, or null when it carries none. */
export function releaseNotes(notes: string | undefined): ReleaseNotes | null {
  const sections = sectionsOf(notes ?? "");
  if (sections.length === 0) {
    return null;
  }
  const count = sections.reduce(
    (sum, section) => sum + section.items.length,
    0
  );
  return {
    full: markdownOf(sections),
    tally: sections.every((section) => section.heading)
      ? sections
          .map(
            (section) =>
              `${section.items.length} ${section.heading?.toLowerCase()}`
          )
          .join(", ")
      : plural(count, "change"),
  };
}

/** The commit a version was built from: "c1b5a44f74" of "0.1.13-nightly.9687+c1b5a44f74". */
const commitOf = (version: string): string => version.split("+")[1] ?? "";

/** The release a dashboard build shipped in, as the update toast says it. */
export interface BuildRelease {
  notes: ReleaseNotes | null;
  /** As shown: "nightly 9687". */
  version: string;
}

/**
 * The release `build` (a dashboard build's short commit) shipped in, read
 * off the hub's own machine, which serves the dashboard; null while that
 * machine says another build, or none (a checkout run from source).
 */
export function releaseOf(
  build: string,
  machines: readonly UpdateMachine[]
): BuildRelease | null {
  const state = machines.find((m) => m.binaryUpdate?.hostsHub)?.binaryUpdate;
  const commit = commitOf(state?.installedVersion ?? "");
  // Each shortens the one commit to a length of its own.
  if (!state || commit === "") {
    return null;
  }
  if (!(commit.startsWith(build) || build.startsWith(commit))) {
    return null;
  }
  const { availableVersion, installedVersion, landed } = state;
  const landedNotes =
    landed?.version === installedVersion ? landed.notes : undefined;
  return {
    notes: releaseNotes(
      landedNotes ??
        (availableVersion === installedVersion ? state.notes : undefined)
    ),
    version: displayVersion(installedVersion),
  };
}

export const plural = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? "" : "s"}`;

type CellButton = "retry" | "error" | "cancel" | "install";
type CellIcon = "clock" | "download" | "spinner";

export interface Cell {
  buttons: CellButton[];
  /** What Read the error shows, where the machine's update did not fail and so holds no error of its own. */
  error?: string;
  /** A failure: the destructive badge with the error dot. */
  fail: boolean;
  icon?: CellIcon;
  /** A second line under the words. */
  meta?: string;
  /** Plain muted words with no badge (a machine that takes no update here). */
  plain: boolean;
  /** Which row of the table in the spec matched. */
  row: number;
  text: string;
}

const EMPTY = (row: number): Cell => ({
  row,
  text: "",
  plain: false,
  fail: false,
  buttons: [],
});

const channelName = (channel: BinaryUpdatePolicy["channel"]): string =>
  channel === "nightly" ? "Nightly" : "Stable";

const words = (...parts: string[]): string =>
  parts.filter((part) => part !== "").join(" ");

/** A kept process as a row names it, in parentheses after the words: its program, without its path or arguments, and its pid. */
const processWords = ({ command, pid }: KeptProcess): string => {
  const [program = ""] = command.split(" ");
  return `${program.slice(program.lastIndexOf("/") + 1)}, pid ${pid}`;
};

/** What holds a keeper, in words: `a process CawCo didn't start (conmon, pid 1234)`, `2 processes … (conmon, pid 1234; sleep, pid 88)`. */
const heldBy = (kept: readonly KeptProcess[]): string =>
  `${kept.length === 1 ? "a process" : `${kept.length} processes`} CawCo didn't start (${kept.map(processWords).join("; ")})`;

/** One earlier build still running, in words: what keeps it, that it isn't answering, or the sessions left on it. */
function retiringWords(keeper: RetiringKeeper): string {
  const v = displayVersion(keeper.version);
  if (keeper.kept) {
    return `${v} is still running: ${heldBy(keeper.kept)} ${keeper.kept.length === 1 ? "runs" : "run"} inside it, and CawCo doesn't end ${keeper.kept.length === 1 ? "a process" : "processes"} it didn't start. ${v} ends once ${keeper.kept.length === 1 ? "that process ends" : "they end"}.`;
  }
  if (keeper.notAnswering) {
    return `${v} isn't answering.${keeper.sessions > 0 ? ` It had ${plural(keeper.sessions, "session")} running when it last answered.` : ""} CawCo leaves it as it is until it answers again.`;
  }
  return `${plural(keeper.sessions, "session")} still running on ${v}`;
}

/**
 * A hand-over still under way, in words: `3 sessions still running on
 * nightly 2229`, or, for a keeper whose unit holds a process CawCo didn't
 * start, what keeps it and what lets it go, or, for one that gave no answer,
 * that it isn't answering. Empty when no earlier keeper holds anything.
 * Nothing waits on it: new sessions start on the current build.
 */
const handingOver = (u: BinaryUpdateState): string =>
  (u.retiringKeepers ?? []).map(retiringWords).join(", ");

/**
 * What a ready build waits for, in words: the work in flight its restart
 * would cut (`2 tool calls`, `1 image generation`). Empty when nothing holds it.
 */
/**
 * How far a download is, in words: "45 of 118 MB" on the machine, or the
 * hub's own fetch while the machine waits on it. Undefined before the first
 * byte is counted.
 */
const downloadProgress = (u: BinaryUpdateState): string | undefined => {
  if (u.phase !== "downloading") {
    return undefined;
  }
  if (u.hubFetch) {
    return downloadWords.hubFetching(u.hubFetch.received, u.hubFetch.total);
  }
  return u.download
    ? downloadWords.progress(u.download.received, u.download.total)
    : undefined;
};

const waitsOn = (u: BinaryUpdateState): string[] =>
  u.phase === "ready" && u.waitingOn ? holdPhrases(u.waitingOn) : [];

/** The cell a machine's Update column shows. First match wins. */
export function cellFor(
  machine: UpdateMachine,
  policy: BinaryUpdatePolicy
): Cell {
  if (!isOnline(machine)) {
    return machine.lastBinaryUpdate
      ? offlineCell(machine.lastBinaryUpdate, policy)
      : EMPTY(1);
  }
  const u = machine.binaryUpdate;
  // An online machine whose agent reported no state takes no update here,
  // as one that says it takes none does (`unmanaged`).
  if (!u) {
    return unmanagedCell("unreported", undefined);
  }
  if (u.sessiondKept) {
    return keptCell(u.sessiondKept);
  }
  const cell = phaseCell(u, policy);
  const crash = staysOn(u);
  // A build that keeps crashing is said wherever the cell has nothing newer to say.
  return crash && (cell.row === 8 || cell.row === 12)
    ? {
        ...EMPTY(17),
        fail: true,
        text: updatesWords.crashedStays,
        buttons: ["error"],
        error: updatesWords.stillCrashing(
          updatesWords.crashParts[crash.part],
          crash.how
        ),
      }
    : cell;
}

/** The crash of the build this machine runs and stays on; none where it went back, or runs another by now. */
const staysOn = (u: BinaryUpdateState): BuildCrash | undefined =>
  u.crashed?.stays && u.crashed.version === u.installedVersion
    ? u.crashed
    : undefined;

/** The crash this machine went back from, while that is its last update. */
const wentBackFrom = (u: BinaryUpdateState): BuildCrash | undefined =>
  u.crashed && !u.crashed.stays && u.crashed.version === u.failedVersion
    ? u.crashed
    : undefined;

/**
 * Row 16: an offline machine, with what its update last said, in plain
 * words with nothing to press (nothing reaches it now), and under it that
 * it is offline and when it was last heard from.
 */
const offlineCell = (
  last: NonNullable<UpdateMachine["lastBinaryUpdate"]>,
  policy: BinaryUpdatePolicy
): Cell => {
  const said = last.state.sessiondKept
    ? keptCell(last.state.sessiondKept)
    : phaseCell(last.state, policy);
  return {
    ...EMPTY(16),
    plain: true,
    text: said.text,
    meta: [spawnWords.machines.offline, seenWords(last.seenAt)]
      .filter((part) => part !== undefined)
      .join(", "),
  };
};

/** When the hub last heard from a machine, in words; none when it never did. */
const seenWords = (seenAt: number | null): string | undefined => {
  if (seenAt === null) {
    return undefined;
  }
  const ago = Date.now() - seenAt;
  return ago < MINUTE_MS
    ? updatesWords.lastSeenNow
    : updatesWords.lastSeen(span(ago));
};

/** Row 2: a machine that takes no update by this route, and why. */
const unmanagedCell = (
  reason: UnmanagedReason,
  error: string | undefined
): Cell => ({
  ...EMPTY(2),
  plain: true,
  text: unmanagedWords(reason, error),
});

/** Row 13: the current sessiond isn't answering, and isn't restarted while processes CawCo didn't start hold it. */
const keptCell = (kept: readonly KeptProcess[]): Cell => ({
  ...EMPTY(13),
  fail: true,
  text: `No session can start on this machine: the process that keeps its sessions running stopped answering. CawCo can't restart it while ${heldBy(kept)} ${kept.length === 1 ? "runs" : "run"} inside it. Handoff: end ${kept.length === 1 ? "that process" : "them"}. The restart follows, and sessions start again.`,
});

/**
 * Rows 4 and 15: a failed update. Row 15 is a trial no helper could decide
 * (`unconfirmedVersion`) on the build that runs: it is running unconfirmed,
 * neither rolled back nor tried again by itself, so it never reads as an
 * install that failed and retries.
 */
const failedCell = (u: BinaryUpdateState, v: string, cur: string): Cell =>
  u.unconfirmedVersion === u.installedVersion
    ? {
        ...EMPTY(15),
        fail: true,
        text: updatesWords.runningUnconfirmed(cur),
        // No Retry: Install now of the build that runs installs nothing, and
        // no path checks a running build's health again outside a trial.
        buttons: ["error"],
      }
    : {
        ...EMPTY(4),
        fail: true,
        text: v
          ? `${v} did not install. It retries by itself.`
          : "The update did not install. It retries by itself.",
        buttons: ["error"],
      };

/** Row 3: a build that didn't start, or (a crash after it was kept) kept ending, and the build this machine went back to. */
const rolledBackCell = (u: BinaryUpdateState, cur: string): Cell =>
  wentBackFrom(u)
    ? {
        ...EMPTY(3),
        fail: true,
        text: updatesWords.crashedBack(shownVersion(u.failedVersion)),
        // No Retry: the hub offers it to no machine.
        buttons: ["error"],
      }
    : {
        ...EMPTY(3),
        fail: true,
        text: `${u.failedVersion ? displayVersion(u.failedVersion) : "The update"} did not start. Rolled back to ${cur}, which is running.`,
        buttons: ["retry", "error"],
      };

/** Rows 2 to 12, 14 and 15: the cell by the update's phase. */
function phaseCell(u: BinaryUpdateState, policy: BinaryUpdatePolicy): Cell {
  const v = u.availableVersion ? displayVersion(u.availableVersion) : "";
  const cur = displayVersion(u.installedVersion);
  switch (u.phase) {
    case "failed-rolled-back":
      return rolledBackCell(u, cur);
    case "failed":
      return failedCell(u, v, cur);
    case "installing":
      return { ...EMPTY(5), icon: "spinner", text: words("Installing", v) };
    case "downloading":
      return {
        ...EMPTY(6),
        icon: "spinner",
        text: words("Downloading", v),
        meta: downloadProgress(u),
      };
    case "ready": {
      const waiting = waitsOn(u);
      return {
        ...EMPTY(7),
        icon: "clock",
        text: words(
          v,
          waiting.length > 0
            ? "installs when its work in flight ends"
            : "installs within a minute"
        ),
        meta: waiting.length > 0 ? waiting.join(", ") : undefined,
        buttons: policy.autoUpdate ? [] : ["cancel"],
      };
    }
    case "waiting-sessions": {
      if (u.installedVersion === u.availableVersion) {
        return current(8, u);
      }
      const held = u.heldChildren ?? 0;
      return {
        ...EMPTY(9),
        icon: "clock",
        text: words(
          v,
          `installs when ${held} ${held === 1 ? "session ends" : "sessions end"}`
        ),
      };
    }
    case "waiting-for-channel":
      return {
        ...EMPTY(10),
        icon: "clock",
        text: `Stays on ${cur} until ${channelName(policy.channel)} has a newer build`,
      };
    case "waiting-for-hub":
      return {
        ...EMPTY(14),
        icon: "clock",
        text: hubWaitWords(v, u.hubWait ?? "behind"),
        buttons: policy.autoUpdate ? [] : ["cancel"],
      };
    case "available":
      return {
        ...EMPTY(11),
        icon: "download",
        text: words(v, "available"),
        buttons: ["install"],
      };
    case "unmanaged":
      return unmanagedCell(u.unmanaged ?? "unreported", u.error);
    case "installed":
    case "none":
      break;
  }
  return current(12, u);
}

/** Rows 8 and 12, the build is the newest there is: blank, or the keeper handover still under way. */
const current = (row: 8 | 12, u: BinaryUpdateState): Cell => {
  const text = handingOver(u);
  return { ...EMPTY(row), plain: text !== "", text };
};

/** The build is the newest there is: rows 8 and 12 of the table. */
export function isCurrent(machine: UpdateMachine): boolean {
  if (!(isOnline(machine) && machine.binaryUpdate)) {
    return false;
  }
  const { row } = cellFor(machine, { autoUpdate: true, channel: "stable" });
  return row === 8 || row === 12;
}

/** What the Running cell says: the version, or the commit of a source checkout, or a dash. */
export function runningOf(machine: UpdateMachine): string {
  if (!isOnline(machine)) {
    // What it ran when it was last heard from.
    const last = machine.lastBinaryUpdate?.state;
    return last?.installedVersion && last.unmanaged !== "source"
      ? displayVersion(last.installedVersion)
      : "—";
  }
  if (machine.binaryUpdate && machine.binaryUpdate.unmanaged !== "source") {
    return displayVersion(machine.binaryUpdate.installedVersion);
  }
  return machine.build?.commit ? shortSha(machine.build.commit) : "—";
}

/** Machines waiting on the operator: a failed update, a sessiond kept from its restart, or (auto-update off) one to install. */
export function attention(
  machines: UpdateMachine[],
  policy: BinaryUpdatePolicy
): number {
  return machines.filter((machine) => {
    const { row } = cellFor(machine, policy);
    return (
      row === 3 ||
      row === 4 ||
      row === 13 ||
      row === 15 ||
      row === 17 ||
      (row === 11 && !policy.autoUpdate)
    );
  }).length;
}

/** The machines with an update to install now (row 11). */
export const installable = <T extends UpdateMachine>(
  machines: T[],
  policy: BinaryUpdatePolicy
): T[] => machines.filter((machine) => cellFor(machine, policy).row === 11);

// ── the notice ───────────────────────────────────────────────────────────

type NoticeKind = 1 | 2 | 3 | 4 | 5 | 6 | 8 | 9 | 10;

/** What the hub refused of an install this tab asked for, or of its cancel. */
export interface Refusal {
  act: "install" | "cancel";
  /** The refusal in the error formula's words. */
  reason: string;
}
type LineState = "plain" | "done" | "busy" | "wait";

interface NoticeLine {
  state: LineState;
  text: string;
}

export interface Notice {
  /**
   * The notice ids acknowledging it records on the hub (notices.svelte.ts):
   * the events it announces, so it is gone on every tab and device.
   */
  acks: string[];
  /** The primary button, when the notice has one. */
  action?: "retry" | "install-all";
  /** Caw: a still mark, or (needs-you) the one that moves. */
  caw: { moves: boolean; status: CawStatus };
  /** Machines the notice stands for, by id. */
  closing?: string;
  /** `Configure update behaviour` (Configure › Updates) is offered. */
  configure: boolean;
  /** Show the failure glyph before the title. */
  failed: boolean;
  kind: NoticeKind;
  lines: NoticeLine[];
  /** Ids of the machines it stands for. */
  machineIds: string[];
  /** The build's release notes, for the notices that speak of one build (4, 5, 6). */
  notes?: ReleaseNotes | null;
  title: string;
  /** The version the notice speaks of, as shown. */
  version: string;
}

export interface NoticeInput {
  /** The machines whose install this tab commanded. */
  commanded: ReadonlySet<string>;
  machines: UpdateMachine[];
  /**
   * The build the dashboard serves, when it is newer than this tab
   * (served-build.svelte.ts); otherwise null.
   */
  newerBuild: string | null;
  policy: BinaryUpdatePolicy;
  /** What the hub refused of this tab's asks, by machine id, until acted on. */
  refused: ReadonlyMap<string, Refusal>;
  /** The notice ids acknowledged on any tab or device (notices.svelte.ts). */
  seen: ReadonlySet<string>;
}

/** A landing's notice id: the landing itself, by its machine and when it finished. */
const landingId = (machineId: string, landing: { at: number }): string =>
  `landed:${machineId}:${landing.at}`;

/** The machines, with every landing someone has acknowledged taken off. */
function unseenLandings<T extends UpdateMachine>(
  machines: T[],
  seen: ReadonlySet<string>
): T[] {
  return machines.map((machine) => {
    const state = machine.binaryUpdate;
    return state?.landed && seen.has(landingId(machine.machineId, state.landed))
      ? { ...machine, binaryUpdate: { ...state, landed: undefined } }
      : machine;
  });
}

/** The ids of the landings the machines carry. */
const landingIds = (machines: UpdateMachine[]): string[] =>
  machines.flatMap((m) =>
    m.binaryUpdate?.landed
      ? [landingId(m.machineId, m.binaryUpdate.landed)]
      : []
  );

const doneOn = (u: BinaryUpdateState): boolean =>
  u.availableVersion !== undefined && u.installedVersion === u.availableVersion;

const byName = (a: UpdateMachine, b: UpdateMachine): number =>
  a.hostname.localeCompare(b.hostname);

/** A machine that reports an update. */
interface ReportingMachine extends UpdateMachine {
  binaryUpdate: BinaryUpdateState;
}

/** What every notice builder reads: the machines that report an update, and how to name one. */
interface Ctx {
  input: NoticeInput;
  machines: ReportingMachine[];
  name: (machine: UpdateMachine) => string;
}

const stateOf = (machine: ReportingMachine): BinaryUpdateState =>
  machine.binaryUpdate;

const shownVersion = (version: string | undefined): string =>
  displayVersion(version ?? "");

/** Whether another machine still runs an older build than `version`, which crashed on `machine`, and so would have got it. */
const othersWaitFor = (
  machines: readonly ReportingMachine[],
  machine: ReportingMachine,
  version: string | undefined
): boolean =>
  machines.some((one) => {
    const { installedVersion, phase } = stateOf(one);
    return (
      one !== machine && phase !== "unmanaged" && installedVersion !== version
    );
  });

/** 1. A rollback nobody has seen, or a machine back on the build before after a crash. */
function rolledBack({ machines, name }: Ctx): Notice | null {
  const [machine] = machines
    .filter((m) => stateOf(m).landed?.outcome === "rolled-back")
    .sort(byName);
  if (!machine) {
    return null;
  }
  const state = stateOf(machine);
  const v = shownVersion(state.landed?.version);
  const cur = displayVersion(state.installedVersion);
  if (wentBackFrom(state)) {
    // It is over, and nothing waits on anyone: no failure to mark.
    return {
      acks: landingIds([machine]),
      kind: 1,
      title: updatesWords.backOn(name(machine), cur),
      failed: false,
      lines: [{ state: "plain", text: updatesWords.wentBackWhy(v) }],
      closing: othersWaitFor(machines, machine, state.landed?.version)
        ? updatesWords.othersKeep(v)
        : undefined,
      configure: false,
      caw: { status: "sleeping", moves: false },
      machineIds: [machine.machineId],
      version: v,
    };
  }
  return {
    acks: landingIds([machine]),
    kind: 1,
    title: `CawCo ${v} did not install on ${name(machine)}`,
    failed: true,
    lines: [
      {
        state: "plain",
        text: `It did not start, so ${name(machine)} went back to ${cur} and is running. It will not try ${v} again by itself.`,
      },
    ],
    configure: true,
    action: "retry",
    caw: { status: "needs-you", moves: true },
    machineIds: [machine.machineId],
    version: v,
  };
}

/** A crash's notice id: the crash itself, by its machine and when it was called. */
const crashId = (machineId: string, at: number): string =>
  `crashed:${machineId}:${at}`;

/**
 * 10. A build keeps crashing on a machine that can't go back from it by
 * itself (cli binary-apply.ts `answerCrash`): what each crash costs, what
 * ends it, and why the machine doesn't go back.
 */
function keepsCrashing({ input, machines, name }: Ctx): Notice | null {
  const [machine] = machines
    .filter((m) => {
      const crash = staysOn(stateOf(m));
      return crash && !input.seen.has(crashId(m.machineId, crash.at));
    })
    .sort(byName);
  const crash = machine && staysOn(stateOf(machine));
  if (!(machine && crash?.stays)) {
    return null;
  }
  const v = displayVersion(crash.version);
  const { autoUpdate } = input.policy;
  return {
    acks: [crashId(machine.machineId, crash.at)],
    kind: 10,
    title: updatesWords.keepsCrashing(v, name(machine)),
    failed: false,
    lines: [
      { state: "plain", text: updatesWords.crashCosts[crash.part] },
      {
        state: "plain",
        text: autoUpdate ? updatesWords.fixInstalls : updatesWords.fixWaits,
      },
    ],
    closing:
      crash.stays === "none" ? undefined : updatesWords.crashStays[crash.stays],
    configure: false,
    caw: { status: "needs-you", moves: true },
    machineIds: [machine.machineId],
    version: v,
  };
}

/** A keeper restart's notice id: the restart itself, by its machine and when the wedge was called. */
const keeperRestartId = (machineId: string, at: number): string =>
  `keeper:${machineId}:${at}`;

/**
 * 8. A machine's sessiond stopped answering and the agent restarted it,
 * or, an earlier build's keeper still holding sessions after a handover,
 * removed it (agent keeper-watchdog.ts). Every session it held ended with it,
 * which is why it is said even though nothing is left to do.
 */
function keeperRestarted({ input, machines, name }: Ctx): Notice | null {
  const [machine] = machines
    .filter((m) => {
      const restart = stateOf(m).keeperRestart;
      return (
        restart && !input.seen.has(keeperRestartId(m.machineId, restart.at))
      );
    })
    .sort(byName);
  const restart = machine && stateOf(machine).keeperRestart;
  if (!(machine && restart)) {
    return null;
  }
  const minutesSilent = Math.max(1, Math.round(restart.silentForMs / 60_000));
  const silent = `It stopped answering for ${plural(minutesSilent, "minute")} (${plural(restart.dials, "call")}, no reply)`;
  return {
    acks: [keeperRestartId(machine.machineId, restart.at)],
    kind: 8,
    title: restart.retiring
      ? `An earlier build on ${name(machine)} was removed`
      : `CawCo restarted the process that keeps ${name(machine)}'s sessions running`,
    failed: true,
    lines: [
      {
        state: "plain",
        text: restart.retiring
          ? `${silent}. It was still running from before the update, holding the sessions started on it. New sessions were already starting on the current build, and still do.`
          : `${silent}, so no session could start there. It was restarted and sessions start there again.`,
      },
      {
        state: "plain",
        text: `${restart.children === 1 ? "The 1 process" : `The ${restart.children} processes`} it held ended with it: the sessions running there stopped.`,
      },
      {
        state: "plain",
        text: `What it was doing is saved on ${name(machine)} in ${restart.diagnostics}.`,
      },
    ],
    configure: false,
    caw: { status: "needs-you", moves: false },
    machineIds: [machine.machineId],
    version: "",
  };
}

/**
 * 9. The hub refused an install (or its cancel) this tab asked for: said in
 * Caw's panel, where the update is parked, as it is under the machine's row
 * where it was asked, until Retry or its ✕ (The Work Outlives Its Surface
 * Rule). It is this tab's, so it is acknowledged here, not on the hub.
 */
function refusedHere({ input, name }: Ctx): Notice | null {
  const asked = input.machines
    .filter((m) => input.refused.has(m.machineId))
    .sort(byName);
  const [lead] = asked;
  const refusal = lead && input.refused.get(lead.machineId);
  if (!(lead && refusal)) {
    return null;
  }
  const v = shownVersion(lead.binaryUpdate?.availableVersion);
  return {
    acks: [],
    kind: 9,
    title:
      refusal.act === "cancel"
        ? `The install on ${name(lead)} was not called off`
        : updatesWords.notInstalled(v, name(lead)),
    failed: true,
    lines: asked.map((m) => ({
      state: "plain",
      text: input.refused.get(m.machineId)?.reason ?? "",
    })),
    configure: true,
    action: "retry",
    caw: { status: "needs-you", moves: true },
    machineIds: asked.map((m) => m.machineId),
    version: v,
  };
}

const COMMANDED_PHASES: readonly BinaryUpdatePhase[] = [
  "available",
  "downloading",
  "ready",
  "waiting-for-hub",
  "installing",
];

/** One machine's line in the installing notice. */
function installLine(machine: ReportingMachine, name: string): NoticeLine {
  const state = stateOf(machine);
  if (doneOn(state)) {
    return { state: "done", text: `✓ ${name}` };
  }
  if (state.phase === "installing") {
    return { state: "busy", text: `${name} is restarting` };
  }
  if (state.phase === "downloading") {
    const progress = downloadProgress(state);
    return {
      state: "busy",
      text: `${name} is downloading${progress ? `, ${progress}` : ""}`,
    };
  }
  if (state.phase === "waiting-for-hub") {
    return { state: "wait", text: updatesWords.installLineWaitsForHub(name) };
  }
  const waiting = waitsOn(state);
  if (waiting.length > 0) {
    return {
      state: "wait",
      text: `${name} waits for ${waiting.join(", ")}`,
    };
  }
  return { state: "wait", text: `${name} is waiting` };
}

/** 2. An install this tab asked for, or the hub restarting under it. */
function installing({ input, machines, name }: Ctx): Notice | null {
  const inSet = machines
    .filter((m) => input.commanded.has(m.machineId) || stateOf(m).hostsHub)
    .filter(
      (m) =>
        input.commanded.has(m.machineId) || stateOf(m).phase === "installing"
    )
    .sort(byName);
  const running = inSet.some((m) => {
    const state = stateOf(m);
    return (
      (input.commanded.has(m.machineId) &&
        COMMANDED_PHASES.includes(state.phase)) ||
      (state.hostsHub && state.phase === "installing")
    );
  });
  if (!running) {
    return null;
  }
  const v = shownVersion(
    inSet.map((m) => stateOf(m).availableVersion).find(Boolean)
  );
  // This install of this build on these machines: a new command shows it again.
  const id = `installing:${v}:${inSet.map((m) => m.machineId).join(",")}`;
  if (input.seen.has(id)) {
    return null;
  }
  const lines: NoticeLine[] = [];
  if (inSet.length > 1) {
    const done = inSet.filter((m) => doneOn(stateOf(m))).length;
    lines.push({
      state: "plain",
      text: `${done} of ${inSet.length} machines done`,
    });
  }
  // @limit external: a sentence names three things and counts the rest, four chunks, what working memory holds (Cowan 2001, https://doi.org/10.1017/S0140525X01003922)
  if (inSet.length <= 3) {
    lines.push(...inSet.map((m) => installLine(m, name(m))));
  }
  const hub = inSet.find((m) => stateOf(m).hostsHub && !doneOn(stateOf(m)));
  return {
    acks: [id],
    kind: 2,
    title: `Installing CawCo ${v}`,
    failed: false,
    lines,
    closing: hub
      ? `The hub restarts with ${name(hub)}. This page reconnects by itself.`
      : undefined,
    configure: true,
    caw: { status: "working", moves: false },
    machineIds: inSet.map((m) => m.machineId),
    version: v,
  };
}

/** 3. Everything this tab asked for has landed. */
function landedAll({ input, machines }: Ctx): Notice | null {
  const asked = machines.filter((m) => input.commanded.has(m.machineId));
  const [first] = asked;
  if (!(first && asked.every((m) => doneOn(stateOf(m))))) {
    return null;
  }
  const v = shownVersion(stateOf(first).availableVersion);
  return {
    // This install of this build on these machines, never the landings: it
    // shows no notes, so each landing stays notice 6, notes and all, until
    // its ✕ once this one goes.
    acks: [`running:${v}:${asked.map((m) => m.machineId).join(",")}`],
    kind: 3,
    title: `CawCo ${v} is running on ${plural(asked.length, "machine")}`,
    failed: false,
    lines: [],
    configure: false,
    caw: { status: "done", moves: false },
    machineIds: asked.map((m) => m.machineId),
    version: v,
  };
}

/**
 * Notices 4 and 5's id: the build and how many machines wait for it, so
 * one more machine waiting shows it again.
 */
const readyId = (count: number, version: string): string =>
  `ready:${count}:${version}`;

/** 4. Auto-update is off and a build waits for a person. */
function waitsForYou({ input, machines }: Ctx): Notice | null {
  const waiting = installable(machines, input.policy).sort(byName);
  const [lead] = waiting;
  if (input.policy.autoUpdate || !lead) {
    return null;
  }
  const state = stateOf(lead);
  const v = shownVersion(state.availableVersion);
  return {
    acks: [readyId(waiting.length, v)],
    kind: 4,
    title: updatesWords.ready(v),
    failed: false,
    lines: [],
    notes: releaseNotes(state.notes),
    closing: "Auto-update is off. It waits until you install it.",
    configure: true,
    action: "install-all",
    caw: { status: "needs-you", moves: true },
    machineIds: waiting.map((m) => m.machineId),
    version: v,
  };
}

/** 5. Auto-update is on and work in flight holds machines back. */
function heldBack({ input, machines }: Ctx): Notice | null {
  const held = machines
    .filter((m) => waitsOn(stateOf(m)).length > 0)
    .sort(byName);
  const [lead] = held;
  if (!(input.policy.autoUpdate && lead)) {
    return null;
  }
  const state = stateOf(lead);
  const v = shownVersion(state.availableVersion);
  return {
    acks: [readyId(held.length, v)],
    kind: 5,
    title: updatesWords.ready(v),
    failed: false,
    lines: [],
    notes: releaseNotes(state.notes),
    closing: `Each machine installs it once its work in flight ends, within ${RESTART_WAIT_CAP_MS / 60_000} minutes. Turns keep running through it. ${held.length} ${held.length === 1 ? "is" : "are"} waiting now.`,
    configure: true,
    caw: { status: "ready", moves: false },
    machineIds: held.map((m) => m.machineId),
    version: v,
  };
}

/**
 * 6. A build landed that nobody has acknowledged. The toast shows the notes'
 * summary and opens to the whole; the Home card shows the whole. It stands for
 * the landing itself (`landed`), so nothing else the machine reports
 * afterwards brings it back once it is acknowledged. The machines given have
 * the acknowledged landings taken off (`unseenLandings`).
 */
function updatedNotice(machines: UpdateMachine[]): Notice | null {
  const landed = machines
    .filter(
      (m) => isOnline(m) && m.binaryUpdate?.landed?.outcome === "installed"
    )
    .sort(byName);
  const [lead] = landed;
  const landing = lead?.binaryUpdate?.landed;
  if (!landing) {
    return null;
  }
  const v = displayVersion(landing.version);
  return {
    acks: landingIds(landed),
    kind: 6,
    title: `CawCo updated to ${v}`,
    failed: false,
    lines: [],
    notes: releaseNotes(landing.notes),
    configure: true,
    caw: { status: "sleeping", moves: false },
    machineIds: landed.map((m) => m.machineId),
    version: v,
  };
}

/** Notices 4 and 5 someone already acknowledged are not shown again. */
const unlessSeen = (notice: Notice | null, input: NoticeInput) =>
  notice?.acks.every((id) => input.seen.has(id)) ? null : notice;

/**
 * The one notice the screen shows, or null. First match wins. A tab older
 * than the dashboard serving it says only the landing that replaced the
 * dashboard, and everything else waits for its reload, since an old tab may
 * misread what it is sent; the reload itself is the update toast's
 * (update-toast.svelte.ts), and the reloaded tab says the landing again,
 * notes and all, until its ✕.
 */
export function noticeFor(
  input: NoticeInput,
  label: (hostname: string) => string
): Notice | null {
  const machines = unseenLandings(input.machines, input.seen);
  const ctx: Ctx = {
    input,
    machines: machines.filter(
      (machine): machine is typeof machine & ReportingMachine =>
        isOnline(machine) && machine.binaryUpdate !== undefined
    ),
    name: (machine) => label(machine.hostname),
  };
  if (input.newerBuild !== null) {
    return landedAll(ctx) ?? updatedNotice(machines);
  }
  return (
    rolledBack(ctx) ??
    keepsCrashing(ctx) ??
    keeperRestarted(ctx) ??
    refusedHere(ctx) ??
    installing(ctx) ??
    landedAll(ctx) ??
    unlessSeen(waitsForYou(ctx), input) ??
    unlessSeen(heldBack(ctx), input) ??
    updatedNotice(machines)
  );
}
