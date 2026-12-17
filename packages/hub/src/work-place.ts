/**
 * Where a project's work runs (Projects spec §5.1): one rule for every start
 * the hub places in a project (a task's attempt and a routine's run,
 * dispatch.ts; a delegate whose brief names no folder, work-items.ts
 * `placedFor`; a trigger's session and the project's conversation, caw.ts).
 *
 * - **The folders are the person's.** A project's folders are its checkouts,
 *   each one the person gave (project-connect.ts, project-new-folder.ts,
 *   moves.ts); no model names one, and a project with none runs nothing.
 *   The Fleet project alone has no checkout (§5.1, D31): its folder on the
 *   hub is its one folder, and on another machine its `runs_on` names, a
 *   folder of CawCo's there ({@link foldersOf}).
 * - **Which of them fits** ({@link standingOf}) is code's: one on a machine
 *   its `runs_on` names, that is online and not paused, whose folder is
 *   there, of the repository the work is in. None fitting is a
 *   {@link HeldForPlace}: the start is held or refused, and the person is
 *   asked (offers-waiting.ts `place`).
 * - **What the work needs** is read by a model, Jev (jev-placement.ts
 *   `jevNeeds`): a yes or no for each need one of the folders' machines
 *   lacks, never the choice of a folder. Code holds the answer against what
 *   each machine reports, so a lone Linux folder is no place for a Mac's
 *   work. With Jev off or failing no need is read, and the rest of the rule
 *   picks; the session that files or starts work says what it needs with
 *   `runs_on` either way, and a start that has one asks no model.
 * - **Among several that fit** ({@link chosen}): the ones with the project's
 *   account signed in, then those the work would rather have (its browser's
 *   sign-ins, power), then the starting session's own, the main folder, the
 *   first added. The step that left one is the pick's reason, kept on its
 *   work item and shown on its task ({@link PlaceWhy}).
 */
import type { AccountSignin } from "@cawco/core/accounts";
import type { MachineCapabilities } from "@cawco/core/capabilities";
import { isFleetProject } from "@cawco/core/fleet-project";
import { unhandled } from "@cawco/core/unhandled";
import type {
  HeldForPlace,
  PlaceReason,
  PlaceWhy,
  WorkNeed,
} from "@cawco/core/work-place";
import { mustMeet, WORK_NEEDS } from "@cawco/core/work-place";
import { ElysiaStatus } from "elysia";
import type { PlaceRow, ProjectRow } from "./db/projects";
import { onAccountMachines } from "./placement";
import type { projectRoot } from "./project-folder";
import { fits, type PlacedMachine } from "./runs-on";

/** What the rule reads of the fleet, each read as it is asked. */
export interface WorkFleet {
  /** Whether the project's own browser lives on the machine, with its sign-ins. */
  browserOn: (projectId: string, machineId: string) => boolean;
  /** What the machine reported it can run; undefined before it has. */
  capabilities: (machineId: string) => MachineCapabilities | undefined;
  /** The project's folder on the hub, absolute on the hub's machine (project-folder.ts `projectRoot`). */
  hubFolder: (projectId: string) => ReturnType<typeof projectRoot>;
  /** The machine the hub runs on; undefined before it is read. */
  hubMachine: () => string | undefined;
  /** Every machine the hub knows, online or not. */
  machines: () => readonly PlacedMachine[];
  /** A folder of CawCo's for the project on a machine, under its home; undefined while its home is not known. */
  ownFolder: (projectId: string, machineId: string) => string | undefined;
  signins: () => readonly AccountSignin[];
  /** Whether work can start on the machine now: its agent connected, and it is not paused. */
  usable: (machineId: string) => boolean;
}

/** A piece of work as the model reads it. */
export interface WorkRead {
  /**
   * What its reading is kept under, for work that starts again: a task's id,
   * and its words' hash, a reading under another being out of date. Null for
   * work that starts once.
   */
  kept: { hash: string; id: string } | null;
  text: string;
  title: string;
}

/** What a start asks of its place; each left out, anywhere. */
export interface WorkAsk {
  /** The folder of the session that started it: never the hub's own guess at one. */
  near?: { cwd: string; machineId: string };
  /** A task's `runs_on` (runs-on.ts): a machine or a capability. */
  runsOn?: string | null;
}

/** A folder work can run in. */
interface WorkFolder {
  cwd: string;
  isPrimary: boolean;
  machineId: string;
  missing: boolean;
  /** Its repository's root commit; null when it was not read, or has none. */
  root: string | null;
}

/** Where the work runs and why, or why it waits. */
export type WorkPick =
  | { cwd: string; kind: "folder"; machineId: string; why: PlaceWhy }
  | { held: HeldForPlace; kind: "held" };

type Standing =
  | { folders: WorkFolder[]; kind: "folders" }
  | { held: HeldForPlace; kind: "held" };

type ProjectFacts = Pick<ProjectRow, "id" | "inEffect" | "name" | "places">;

const within = (root: string, path: string): boolean =>
  path === root || path.startsWith(`${root}/`);

const folderOf = (place: PlaceRow): WorkFolder => ({
  cwd: place.path,
  isPrimary: place.isPrimary,
  machineId: place.machineId,
  missing: place.missing,
  root: place.root,
});

/**
 * The Fleet project's folder for work that names `runsOn`: its folder on the
 * hub, or one of CawCo's on each other machine `runsOn` names.
 */
const fleetFolders = (
  project: ProjectFacts,
  fleet: WorkFleet,
  runsOn: string | null
): WorkFolder[] => {
  const hub = fleet.hubMachine();
  return fleet
    .machines()
    .filter((machine) =>
      runsOn ? fits(runsOn, machine) : machine.machineId === hub
    )
    .flatMap(({ machineId }) => {
      const onHub = machineId === hub;
      const cwd = onHub
        ? fleet.hubFolder(project.id)
        : fleet.ownFolder(project.id, machineId);
      return cwd === undefined || cwd instanceof ElysiaStatus
        ? []
        : [{ cwd, isPrimary: onHub, machineId, missing: false, root: null }];
    });
};

/**
 * The folders a project's work may run in: its checkouts of the repository
 * the work is in (the starting session's, else the main folder's), so work
 * never lands in another of its repositories because the right one's
 * machine is away. A checkout whose repository was never read counts.
 */
const foldersOf = (
  project: ProjectFacts,
  fleet: WorkFleet,
  { near, runsOn }: WorkAsk
): WorkFolder[] => {
  if (isFleetProject(project.id)) {
    return fleetFolders(project, fleet, runsOn ?? null);
  }
  const folders = project.places
    .filter((place) => place.kind === "checkout")
    .map(folderOf);
  const from =
    near &&
    folders.find(
      (one) => one.machineId === near.machineId && within(one.cwd, near.cwd)
    );
  const root = (from ?? folders.find((one) => one.isPrimary))?.root ?? null;
  return root === null
    ? folders
    : folders.filter((one) => one.root === null || one.root === root);
};

/** Whether a machine reported it can run `id`; one that has not reported is not ruled out. */
const can = (
  fleet: WorkFleet,
  machineId: string,
  id: "browser" | "container-runtime" | "office-tools"
): boolean => {
  const reported = fleet.capabilities(machineId);
  return (
    !reported || reported.items.some((item) => item.id === id && item.available)
  );
};

/** Cores and memory as one figure to rank by: cores first, memory between equals; 0 when it has not said. */
const powerOf = (fleet: WorkFleet, machineId: string): number => {
  const reported = fleet.capabilities(machineId);
  return (reported?.cores ?? 0) * 1e6 + (reported?.memoryGib ?? 0);
};

/** Whether a machine has what `need` asks for. `power` is a ranking, so every machine has some. */
const meets = (
  need: WorkNeed,
  machineId: string,
  project: ProjectFacts,
  fleet: WorkFleet
): boolean => {
  const machine = fleet
    .machines()
    .find((known) => known.machineId === machineId);
  switch (need) {
    case "apple":
    case "linux":
      return !!machine && fits(need, machine);
    case "containers":
      return can(fleet, machineId, "container-runtime");
    case "browser":
      return can(fleet, machineId, "browser");
    case "office":
      return can(fleet, machineId, "office-tools");
    case "signed-in":
      return fleet.browserOn(project.id, machineId);
    case "power":
      return true;
    default:
      return unhandled("work need", need);
  }
};

const heldFor = (
  why: HeldForPlace["why"],
  asked: { need?: WorkNeed; runsOn: string | null },
  folders: readonly WorkFolder[] = []
): Standing => ({
  kind: "held",
  held: {
    why,
    need: asked.need ?? null,
    runsOn: asked.runsOn,
    machines: [...new Set(folders.map((one) => one.machineId))],
  },
});

/**
 * Which of a project's folders can take work now, or why none can: `runs_on`
 * and the needs that must be met first, since a folder that is away and fits
 * is worth waiting for and one that does not fit is not.
 */
const standingOf = (
  project: ProjectFacts,
  fleet: WorkFleet,
  ask: WorkAsk = {},
  needs: readonly WorkNeed[] = []
): Standing => {
  const runsOn = ask.runsOn ?? null;
  const folders = foldersOf(project, fleet, ask);
  if (folders.length === 0) {
    return isFleetProject(project.id)
      ? heldFor("unfit", { runsOn })
      : heldFor("none", { runsOn });
  }
  const named = runsOn
    ? new Set(
        fleet
          .machines()
          .filter((machine) => fits(runsOn, machine))
          .map((machine) => machine.machineId)
      )
    : null;
  let fitting = folders.filter((one) => named?.has(one.machineId) ?? true);
  if (fitting.length === 0) {
    return heldFor("unfit", { runsOn });
  }
  let need: WorkNeed | undefined;
  for (const each of needs.filter(mustMeet)) {
    const met = fitting.filter((one) =>
      meets(each, one.machineId, project, fleet)
    );
    if (met.length === 0) {
      return heldFor("unfit", { need: each, runsOn });
    }
    if (met.length < fitting.length) {
      need = each;
    }
    fitting = met;
  }
  const there = fitting.filter((one) => !one.missing);
  if (there.length === 0) {
    return heldFor("gone", { need, runsOn }, fitting);
  }
  const up = there.filter((one) => fleet.usable(one.machineId));
  return up.length === 0
    ? heldFor("away", { need, runsOn }, there)
    : { kind: "folders", folders: up };
};

/**
 * The needs worth asking a model about: each that a machine of one of the
 * project's folders lacks, so its answer could rule a folder out, and, with
 * several folders to pick from, each that tells them apart.
 */
const needsToAsk = (
  project: ProjectFacts,
  fleet: WorkFleet,
  ask: WorkAsk = {}
): WorkNeed[] => {
  const machines = [
    ...new Set(foldersOf(project, fleet, ask).map((one) => one.machineId)),
  ];
  const up = machines.filter(fleet.usable);
  return WORK_NEEDS.filter((need) => {
    if (mustMeet(need)) {
      return machines.some((id) => !meets(need, id, project, fleet));
    }
    const told = up.map((id) =>
      need === "power"
        ? powerOf(fleet, id)
        : Number(meets(need, id, project, fleet))
    );
    return new Set(told).size > 1;
  });
};

/** The folders among `from` that `keep` holds of, or all of them when it holds of none. */
const narrowed = (
  from: WorkFolder[],
  keep: (folder: WorkFolder) => boolean
): WorkFolder[] => {
  const kept = from.filter(keep);
  return kept.length > 0 ? kept : from;
};

/** The order left once nothing else tells the folders apart: the starting session's, the main folder, the first. */
const inOrder = (
  folders: WorkFolder[],
  near: WorkAsk["near"]
): { folder: WorkFolder; reason: PlaceReason } => {
  const here = near
    ? (folders.find(
        (one) => one.machineId === near.machineId && within(one.cwd, near.cwd)
      ) ?? folders.find((one) => one.machineId === near.machineId))
    : undefined;
  if (here) {
    return { folder: here, reason: "near" };
  }
  const main = folders.find((one) => one.isPrimary);
  return main
    ? { folder: main, reason: "main" }
    : { folder: folders[0], reason: "first" };
};

const whyOf = (
  reason: PlaceReason,
  need: WorkNeed | null = null
): PlaceWhy => ({ reason, need });

/** The folder among `folders`, every one of which can take the work, and the step that decided it. */
const chosen = (
  project: ProjectFacts,
  fleet: WorkFleet,
  ask: WorkAsk,
  folders: WorkFolder[],
  needs: readonly WorkNeed[]
): { folder: WorkFolder; why: PlaceWhy } => {
  if (ask.runsOn) {
    const { folder } = inOrder(folders, ask.near);
    return { folder, why: whyOf("named") };
  }
  // Folders a need ruled out are why one is left, when any were up.
  const open = standingOf(project, fleet, ask);
  const ruledOut =
    open.kind === "folders" && open.folders.length > folders.length
      ? needs.find(
          (need) =>
            mustMeet(need) &&
            open.folders.some(
              (one) => !meets(need, one.machineId, project, fleet)
            )
        )
      : undefined;
  const [first] = folders;
  if (folders.length === 1) {
    return {
      folder: first,
      why: ruledOut ? whyOf("need", ruledOut) : whyOf("only"),
    };
  }
  const signedIn = onAccountMachines(
    folders,
    project.inEffect.account.value,
    fleet.signins()
  );
  if (signedIn.length === 1) {
    return { folder: signedIn[0], why: whyOf("account") };
  }
  let left = signedIn;
  for (const need of needs.filter((each) => !mustMeet(each))) {
    const most = Math.max(...left.map((one) => powerOf(fleet, one.machineId)));
    left = narrowed(left, (one) =>
      need === "power"
        ? powerOf(fleet, one.machineId) === most
        : meets(need, one.machineId, project, fleet)
    );
    if (left.length === 1) {
      return { folder: left[0], why: whyOf("need", need) };
    }
  }
  const { folder, reason } = inOrder(left, ask.near);
  return { folder, why: whyOf(reason) };
};

/** The folder work runs in by code alone, its needs as already read (`needs`), or why it waits. */
const pickOf = (
  project: ProjectFacts,
  fleet: WorkFleet,
  ask: WorkAsk = {},
  needs: readonly WorkNeed[] = []
): WorkPick => {
  const standing = standingOf(project, fleet, ask, needs);
  if (standing.kind === "held") {
    return standing;
  }
  const { folder, why } = chosen(project, fleet, ask, standing.folders, needs);
  return {
    kind: "folder",
    cwd: folder.cwd,
    machineId: folder.machineId,
    why,
  };
};

export interface WorkPlacesDeps {
  readonly fleet: WorkFleet;
  /** Makes one of CawCo's own folders on a machine, where the Fleet project's work runs off the hub. */
  readonly makeFolder: (machineId: string, path: string) => Promise<void>;
  /** The needs of `asked` the work has, as the model reads them; null with no model to ask, or none that answered. */
  readonly readNeeds: (
    projectId: string,
    work: Pick<WorkRead, "text" | "title">,
    asked: readonly WorkNeed[]
  ) => Promise<WorkNeed[] | null>;
}

/** The project's places for its work, as every start reads them. */
export const createWorkPlaces = ({
  fleet,
  makeFolder,
  readNeeds,
}: WorkPlacesDeps) => {
  /**
   * Each piece of work's needs as last read, by project and work: read again
   * only when its words change or another need is asked, so a routine run
   * every quarter hour asks once and stays where it was.
   */
  const read = new Map<
    string,
    { asked: string; hash: string; needs: WorkNeed[] }
  >();

  const needsOf = async (
    project: ProjectFacts,
    ask: WorkAsk,
    work: WorkRead
  ): Promise<WorkNeed[]> => {
    const asking = needsToAsk(project, fleet, ask);
    if (ask.runsOn || asking.length === 0) {
      return [];
    }
    const key = work.kept && `${project.id}\0${work.kept.id}`;
    const asked = asking.join(",");
    const kept = key ? read.get(key) : undefined;
    if (kept && kept.hash === work.kept?.hash && kept.asked === asked) {
      return kept.needs;
    }
    const needs = await readNeeds(project.id, work, asking);
    if (needs && key && work.kept) {
      read.set(key, { asked, hash: work.kept.hash, needs });
    }
    return needs ?? [];
  };

  return {
    /**
     * Whether `cwd` on a machine is where Caw talks, or a folder cut from it,
     * never a folder of the project's: work starts in none (the project's
     * folder on the hub, which a conversation from before 2026-12-17 may
     * still run in, included). The Fleet project's folders are its work's.
     */
    isHome: (projectId: string, machineId: string, cwd: string): boolean => {
      if (isFleetProject(projectId)) {
        return false;
      }
      const onHub =
        machineId === fleet.hubMachine()
          ? fleet.hubFolder(projectId)
          : undefined;
      const own = fleet.ownFolder(projectId, machineId);
      return (
        cwd === "" ||
        (typeof onHub === "string" && within(onHub, cwd)) ||
        (own !== undefined && within(own, cwd))
      );
    },

    /** Where the project's work would run now by code alone: the conversation's place, and what a look polls. */
    now: (project: ProjectRow, ask?: WorkAsk): WorkPick =>
      pickOf(project, fleet, ask),

    /**
     * Where `work` runs: its needs read, then picked as the machines stand
     * once they are, since a model's answer takes seconds.
     */
    async pick(
      project: ProjectRow,
      ask: WorkAsk,
      work: WorkRead
    ): Promise<WorkPick> {
      const standing = standingOf(project, fleet, ask);
      if (standing.kind === "held" && standing.held.why === "none") {
        return standing;
      }
      const needs = await needsOf(project, ask, work);
      const picked = pickOf(project, fleet, ask, needs);
      if (
        picked.kind === "folder" &&
        isFleetProject(project.id) &&
        picked.machineId !== fleet.hubMachine()
      ) {
        await makeFolder(picked.machineId, picked.cwd);
      }
      return picked;
    },

    /** The machines a new folder could take held work on, by what it asks of one; every machine when it asks nothing. */
    fitting: (
      project: ProjectRow,
      { need, runsOn }: Pick<HeldForPlace, "need" | "runsOn">
    ): string[] =>
      fleet
        .machines()
        .filter(
          (machine) =>
            (!runsOn || fits(runsOn, machine)) &&
            (!need || meets(need, machine.machineId, project, fleet))
        )
        .map((machine) => machine.machineId),

    /** Why work held for a place still waits, `held` as it was kept; undefined once a folder can take it. */
    stillHeld(
      project: ProjectRow,
      held: Pick<HeldForPlace, "need" | "runsOn">
    ): HeldForPlace | undefined {
      const standing = standingOf(
        project,
        fleet,
        { runsOn: held.runsOn },
        held.need ? [held.need] : []
      );
      return standing.kind === "held" ? standing.held : undefined;
    },
  };
};

export type WorkPlaces = ReturnType<typeof createWorkPlaces>;
