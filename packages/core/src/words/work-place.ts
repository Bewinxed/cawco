/**
 * Where a project's work runs, said to the person: the question that asks
 * for a folder (the dashboard's project/PlaceAsk.svelte, on a project's
 * board as it is set up and in Needs you once work waits on it), the line
 * on an attempt saying which folder was picked and why, and the sentences
 * the hub holds work with.
 */
import type {
  HeldForPlace,
  NewFolderFrom,
  PlaceHold,
  PlaceWhy,
  WorkNeed,
} from "../work-place";

/** What a need asks for, after "needs". */
const needs: Record<WorkNeed, string> = {
  apple: "a Mac",
  linux: "Linux",
  containers: "containers",
  browser: "a browser",
  office: "Office tools",
  "signed-in": "the project's browser",
  power: "a powerful machine",
};

/** Whether `runs_on` asks for a kind of machine, never one by its name. */
const isKind = (runsOn: string): runsOn is "apple" | "linux" =>
  runsOn === "apple" || runsOn === "linux";

/** `runs_on` as the machine it asks for: a capability's kind of machine, or the machine's own name. */
const wanted = (runsOn: string): string =>
  isKind(runsOn) ? needs[runsOn] : runsOn;

/** Where none of a project's folders is, after the machine {@link asked} for: on one of a kind, or on the one named. */
const nowhere = (held: Pick<HeldForPlace, "runsOn">): string =>
  held.runsOn && !isKind(held.runsOn) ? "there" : "on one";

const and = (names: readonly string[]): string =>
  new Intl.ListFormat("en", { type: "conjunction" }).format(names);

/** What held work asked of its machine; nothing when it asked for none. */
const asked = (held: Pick<HeldForPlace, "need" | "runsOn">): string | null => {
  if (held.runsOn) {
    return wanted(held.runsOn);
  }
  return held.need ? needs[held.need] : null;
};

/** Why the folder was picked, as a clause after it. */
const because = (why: PlaceWhy): string => {
  switch (why.reason) {
    case "named":
      return "chosen for this task";
    case "need":
      return why.need ? `needs ${needs[why.need]}` : "fits the work";
    case "only":
      return "the only folder that can run it";
    case "account":
      return "the project's account is signed in there";
    case "near":
      return "where the session that started it works";
    case "main":
      return "the main folder";
    case "first":
      return "the first folder that can run it";
  }
};

export const workPlaceWords = {
  // ── The question ──
  /** Its title, on a project that has no folder or none that fits. */
  ask: (project: string) => `Where should ${project}'s work run?`,
  /** On the board, under the project's own name. */
  askHere: "Where should its work run?",
  /** Its line in Needs you: why it is asked now. `machines` are named when a fitting folder's machine is away. */
  line: (held: HeldForPlace, machines: readonly string[]): string => {
    const need = asked(held);
    const lines: Record<PlaceHold, string> = {
      none: "It has no folder yet.",
      unfit: `The work needs ${need ?? "another machine"}, and none of its folders is ${nowhere(held)}.`,
      away: `Its folder is on ${and(machines)}, which ${machines.length === 1 ? "is" : "are"} away. Work starts when ${machines.length === 1 ? "it's" : "one is"} back, or in a folder you add.`,
      gone: `Its folder on ${and(machines)} is gone.`,
    };
    return lines[held.why];
  },
  /** What waits on the answer: one by its title, more counted. */
  waits: (titles: readonly string[]): string =>
    titles.length === 1
      ? `Waiting: ${titles[0]}`
      : `${titles.length} tasks waiting`,
  machine: "Machine",
  /** Two ways to give a folder, as one choice. */
  how: "Folder",
  howNew: "New folder",
  howExisting: "Existing folder",
  path: "Path",
  add: "Add folder",
  adding: "Adding…",
  /** Over a place a session named: the person's to confirm. */
  suggested: "The session that made this project suggested the folder below.",
  /** The need was the model's reading: its way past it. */
  anyway: (machine: string) => `Run on ${machine} anyway`,
  copying: (machine: string) => `Copying to ${machine}`,
  noMachines: "No machine is online.",
  /** Opens the question from a Needs you row. */
  choose: "Choose a folder",

  // ── What a new folder holds, said before it is made ──
  newFrom: (
    from: NewFolderFrom,
    project: string,
    machineName: (id: string) => string
  ): string => {
    switch (from.kind) {
      case "empty":
        return "A new, empty folder.";
      case "machine":
        return `A copy of ${project} from ${machineName(from.machineId)}, with its unsaved work.`;
      case "hub":
        return `A copy of ${project} as last saved to CawCo.`;
      case "outside":
        return `A copy of ${from.link}, as last pushed.`;
    }
  },
  /** Under a copy made while its folders' machines are away. */
  staysBehind: (machines: readonly string[]) =>
    `Changes only on ${and(machines)} stay there.`,
  /** The files are on a machine that is away and nowhere else. */
  onlyThere: (project: string, machines: readonly string[]) =>
    `${project}'s files are only on ${and(machines)}, which ${machines.length === 1 ? "is" : "are"} away. Connect a folder that has them, or wait.`,
  /** A path typed for a folder that is not there (existing), or holds something (new). */
  nothingThere: (path: string, machine: string) =>
    `There is no folder at ${path} on ${machine}.`,
  somethingThere: (path: string, machine: string) =>
    `${path} on ${machine} already holds files. Choose Existing folder to use it.`,
  machineAway: (machine: string) =>
    `${machine} is offline. Pick a machine that is online.`,
  remoteUnread: (machine: string, link: string, why: string) =>
    `${machine} can't read ${link}: ${why}. Sign ${machine}'s git in to it, or connect a folder that has the code.`,
  notMade: (path: string, machine: string, why: string) =>
    `${machine} could not make ${path}: ${why}`,
  fleet: "The Fleet project keeps its own folder.",

  // ── The pick, on an attempt ──
  picked: (path: string, machine: string, why: PlaceWhy) =>
    `${path} on ${machine}: ${because(why)}`,
  /** A task's or a project's say over the pick: the machine its sessions run on. */
  runsOn: "Runs on",
  anyMachine: "Any machine that fits",
  /** The kinds of machine a task's file may name, as the choice reads them; any other value is a machine's own name. */
  kinds: { apple: "Any Mac", linux: "Any Linux machine" } as Readonly<
    Record<string, string>
  >,

  // ── Held work, to whoever started it ──
  /** Why a start waits or is refused, as a whole sentence. */
  held: (
    project: string,
    held: HeldForPlace,
    machines: readonly string[]
  ): string => {
    const need = asked(held);
    const lines: Record<PlaceHold, string> = {
      none: `${project} has no folder to work in. The person is asked for one in Needs you`,
      unfit: `This work needs ${need ?? "another machine"}, and none of ${project}'s folders is ${nowhere(held)}. The person is asked for one in Needs you`,
      away: `${project}'s folder${need ? ` that can run this (it needs ${need})` : ""} is on ${and(machines)}, which ${machines.length === 1 ? "is" : "are"} offline or paused. The person sees it in Needs you and can add another`,
      gone: `${project}'s folder on ${and(machines)} is no longer there. The person is asked for one in Needs you`,
    };
    return `${lines[held.why]}.`;
  },
  /** A delegate's machine that the project's Runs on leaves out. */
  leftOut: (project: string, runsOn: string, machine: string) =>
    `${project}'s work runs only on ${wanted(runsOn)}, never on ${machine}. Leave machine out, and it runs there.`,
  heldStarts: "It starts by itself once a folder can take it.",
  forkElsewhere: (project: string, machine: string) =>
    `A fork runs on its parent's machine, and ${project} has no folder on ${machine}. Delegate without fork.`,
  /** A `place` card on a setup page, withdrawn: the question is the person's alone. */
  cardWithdrawn:
    "Where a project's work runs is yours alone to choose, so no one's answer here stands. Choose it in the project's Settings.",
} as const;
