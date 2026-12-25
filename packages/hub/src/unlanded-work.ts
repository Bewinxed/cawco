/**
 * The unlanded work on a component (`design_map`, tsk-404): every other
 * folder of the project, live or held, whose changes touch its files, so a
 * session about to change it knows who already has. A live one (a
 * workspace something still works in, a session's own folder) is read on
 * its machine now (agent folder-changes.ts `folderWork`); a held one was
 * read as its boundary closed and is kept on its row (core
 * `WorkspaceHolding` `work`). A machine that doesn't answer in time is
 * named, never waited on.
 */
import { join, relative } from "node:path";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import type { FolderWork } from "@cawco/core/folder-work";
import { sessionLink } from "@cawco/core/references";
import type { CONTROL_FOLDER_WORK } from "@cawco/core/session/controls";
import type { DbShape } from "./db";
import type { WorkspaceRow } from "./db/project-work";
import { boardTitle } from "./labels";
import type { ControlAnswer } from "./machine-answers";
import type { TreePlace } from "./places";
import { normaliseRemote } from "./projects";

/** How long a machine has to say what its folders hold. Ours: past a busy machine's git over some dozens of folders, and short of a tool call a session thinks is stuck. */
const MACHINE_MS = 5000;

/** One folder's unlanded work on the files asked. */
export interface UnlandedWork {
  /** When any of the files last changed there, committed or not, ISO; null where git could not say. */
  changedAt: string | null;
  /** How many of its commits touch them. */
  commits: number;
  /** Its work ended with this not landed; else something still works there. */
  held: boolean;
  /** The session that has it, by its link and title. */
  session: string;
  /** They hold changes no commit has. */
  uncommitted: boolean;
}

/** The unlanded work on some files, and what could not be read for it, in words. */
export interface UnlandedOn {
  unread: string[];
  work: UnlandedWork[];
}

export interface UnlandedDeps {
  db: Pick<
    DbShape,
    | "activeWorkspacesOn"
    | "getInstancesByIds"
    | "heldWorkspaces"
    | "namedMachines"
    | "ownFolders"
    | "workItemsIn"
    | "workspacesNamed"
  >;
  machineName: (machineId: string) => string;
  /** A machine asked what its `dirs` hold of `files`; unanswered at once by one that is away. */
  read: (
    machineId: string,
    dirs: string[],
    files: string[],
    signal: AbortSignal
  ) => Promise<Bounded<ControlAnswer<typeof CONTROL_FOLDER_WORK>>>;
}

/** A folder that may hold work: where it is, and the session it is named by. */
interface Folder {
  dir: string;
  machineId: string;
  projectId: string | null;
  session: string;
}

/** What `work` holds of `files`; null where it touches none. */
function touching(
  { commits, dirty }: FolderWork,
  files: ReadonlySet<string>
): Pick<UnlandedWork, "changedAt" | "commits" | "uncommitted"> | null {
  const own = commits.filter((one) =>
    one.files.some((file) => files.has(file))
  );
  const uncommitted = dirty.files.some((file) => files.has(file));
  if (own.length === 0 && !uncommitted) {
    return null;
  }
  const at = [
    ...own.map((one) => one.at),
    ...(uncommitted && dirty.at ? [dirty.at] : []),
  ].map((one) => Date.parse(one));
  return {
    changedAt: at.length > 0 ? new Date(Math.max(...at)).toISOString() : null,
    commits: own.length,
    uncommitted,
  };
}

export const createUnlandedWork = ({ db, machineName, read }: UnlandedDeps) => {
  const linkOf = (instanceId: string): string => {
    const [row] = db.getInstancesByIds([instanceId]);
    return sessionLink(
      instanceId,
      row ? boardTitle(row) : "a session since removed"
    );
  };

  /** Workspace `row` as a folder, named by the session of its newest item; none for one no item ran in. */
  const ofWorkspace = (row: WorkspaceRow): Folder[] => {
    const [item] = db.workItemsIn(row.id);
    return item?.instanceId
      ? [
          {
            dir: row.path,
            machineId: row.machineId,
            projectId: item.projectId ?? null,
            session: linkOf(item.instanceId),
          },
        ]
      : [];
  };

  /** Every folder on `machineId` a session works in or comes back to: each workspace that isn't closed, and each session's own folder that stands. */
  const liveOn = (machineId: string): Folder[] => [
    ...db
      .activeWorkspacesOn(machineId)
      // A stage's clone holds what its place does, and is no one's work.
      .filter((row) => !row.stageFor)
      .flatMap(ofWorkspace),
    ...db.ownFolders.on(machineId).flatMap(({ folder }) => {
      const id = db.ownFolders.sessionsIn(machineId, folder.path).at(-1);
      const [row] = id ? db.getInstancesByIds([id]) : [];
      return folder.retired || !row
        ? []
        : [
            {
              dir: folder.path,
              machineId,
              projectId: row.projectId ?? null,
              session: linkOf(row.id),
            },
          ];
    }),
  ];

  /** The folder `place` is, and where its files are named from in it; null for one that is no session's or workspace's. */
  const folderOf = (
    place: TreePlace
  ): (Omit<Folder, "session"> & { from: string }) | null => {
    const [workspace] = db.workspacesNamed(place.id);
    if (workspace?.id === place.id) {
      const [item] = db.workItemsIn(workspace.id);
      return {
        dir: workspace.path,
        from: "",
        machineId: workspace.machineId,
        projectId: item?.projectId ?? null,
      };
    }
    const { session } = place;
    if (!session?.cwd) {
      return null;
    }
    const own = db.ownFolders.of(session.id)?.folder;
    return {
      dir: own?.path ?? session.cwd,
      from: own ? relative(own.path, session.cwd) : "",
      machineId: session.machineId,
      projectId: session.projectId ?? null,
    };
  };

  /** What `machineId`'s `dirs` hold of `files`, by folder; or why it can't be said. */
  const readOn = async (
    machineId: string,
    dirs: string[],
    files: string[]
  ): Promise<ReadonlyMap<string, FolderWork | null> | string> => {
    const answer = await readWithin(MACHINE_MS, (signal) =>
      read(machineId, dirs, files, signal)
    );
    if (answer.kind === "unanswered" || answer.value.kind === "unanswered") {
      return `${machineName(machineId)} did not answer in time`;
    }
    const { value } = answer.value;
    return value.ok
      ? new Map(value.result.map(({ dir, work }) => [dir, work]))
      : `${machineName(machineId)}: ${value.error ?? "it gave no reason"}`;
  };

  /** The unlanded work on `files` (from `place`'s root) in every other folder of its project; null where `place` is in none. */
  return async (
    place: TreePlace,
    named: readonly string[]
  ): Promise<UnlandedOn | null> => {
    const own = folderOf(place);
    if (!own) {
      return null;
    }
    const files = named.map((file) => join(own.from, file));
    const wanted = new Set(files);
    const inProject = (one: Folder): boolean =>
      one.projectId === own.projectId &&
      !(one.machineId === own.machineId && one.dir === own.dir);
    const unread: string[] = [];
    const found: { origin: string | null; work: UnlandedWork }[] = [];
    let origin: string | null = null;
    const keep = (
      session: string,
      held: boolean,
      work: FolderWork | null | undefined
    ): void => {
      if (!work) {
        unread.push(`the files of ${session}'s folder`);
        return;
      }
      const touched = touching(work, wanted);
      if (touched) {
        found.push({
          origin: work.origin,
          work: { ...touched, held, session },
        });
      }
    };
    await Promise.all(
      db.namedMachines().map(async ({ machineId }) => {
        const folders = liveOn(machineId).filter(inProject);
        const mine = machineId === own.machineId ? [own.dir] : [];
        const dirs = [
          ...new Set([...mine, ...folders.map((folder) => folder.dir)]),
        ];
        if (folders.length === 0) {
          return;
        }
        const answer = await readOn(machineId, dirs, files);
        if (typeof answer === "string") {
          unread.push(answer);
          return;
        }
        origin = (mine[0] && answer.get(mine[0])?.origin) || origin;
        for (const folder of folders) {
          keep(folder.session, false, answer.get(folder.dir));
        }
      })
    );
    for (const row of db.heldWorkspaces()) {
      for (const folder of ofWorkspace(row).filter(inProject)) {
        keep(folder.session, true, row.holding?.work);
      }
    }
    /** Two repositories of one project may name a file alike: only this one's work is said, where both say which they are. */
    const same = (other: string | null): boolean => {
      const [here, there] = [origin, other].map((one) =>
        one ? normaliseRemote(one) : null
      );
      return !(here && there) || here === there;
    };
    return {
      unread: unread.sort(),
      work: found
        .filter((one) => same(one.origin))
        .map((one) => one.work)
        .sort((a, b) => (b.changedAt ?? "").localeCompare(a.changedAt ?? "")),
    };
  };
};

export type UnlandedOnFiles = ReturnType<typeof createUnlandedWork>;
