/**
 * One repository is one project (Projects spec §5.1, D1). A folder added
 * later joins the project that links its remote (server.ts
 * `createOrJoinProject`); projects made before the hub matched remotes
 * (migration 0078), and a project that links a repository another one
 * already links, are folded here: projects joined by shared links into
 * their oldest.
 *
 * A fold is steps, each of which a second try finds done or finishes:
 *
 * 1. The duplicate's folder is read whole, and the kept project's stages.
 * 2. Its files the kept project lacks are copied in, one commit; a file both
 *    have keeps the kept project's copy, and the duplicate's goes to the
 *    trash with its folder, unless the kept one is a copy an earlier try
 *    made, which the duplicate's now takes the place of.
 * 3. Its tasks are taken in under the kept project's next numbers (tasks.ts
 *    `adopt`), one commit, each number kept in the database before it (db
 *    `projectMergeTasks`), so another try takes in only what is missing.
 * 4. In one transaction (db `foldProject`) its places, sessions, work items,
 *    notes, grants and fleet rows move, all that names one of its tasks by
 *    the number it has now; its row goes; and what is left is written as
 *    owed (db `projectFoldsOwed`).
 * 5. What is owed is done ({@link settleFolded}): its connections' pollers
 *    follow the kept project (connections.ts `projectFolded`), its folder is
 *    trashed (project-trash.ts, marked folded), its mock files move.
 *
 * A duplicate that could not be read whole or whose tasks did not move is
 * left as it is, said in the log, and tried again at the next start: only an
 * emptied duplicate is removed. Run once at hub start and whenever a project
 * gains a link, one run at a time; with nothing to fold it does nothing.
 */

import { join } from "node:path";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { ElysiaStatus } from "elysia";
import type { Connections } from "./connections";
import type { DbShape } from "./db";
import type { FoldOwedRow } from "./db/project-merges";
import type { ProjectRow } from "./db/projects";
import {
  folderFileTimes,
  hasProjectFolder,
  lastCommitOf,
  listFolder,
  projectRoot,
  readFolderFile,
  writeFolderFiles,
} from "./project-folder";
import { trashFoldedFolder } from "./project-trash";
import { fileTaskNumber, TaskDoc } from "./task-file";
import { CHANGES, TRAILERS } from "./task-history";
import { hubActor, STAGES_FILE, type Tasks } from "./tasks";

export interface MergeDeps {
  /** A duplicate's connections, granted to the project it joined (connections.ts `projectFolded`). */
  readonly connections: Pick<Connections, "projectFolded">;
  readonly db: Pick<
    DbShape,
    "connections" | "foldProject" | "listProjects" | "projectMerges"
  >;
  /** Says a project's folder was moved away: every machine checks its boundaries' access (server.ts `projectFolderMoved`). */
  readonly folderMoved: () => void;
  /** The projects whose pages' shared stores changed under them: read again as a page next joins (artifacts/page-stores.ts). */
  readonly pageStoresMoved: (projectIds: readonly string[]) => void;
  /** Says a machine's places changed: its fleet config goes again (project-placements.ts). */
  readonly placesChanged: (machineId: string, projectId: string) => void;
  /** Tells every dashboard the projects changed. */
  readonly projectsChanged: () => void;
  readonly tasks: Pick<Tasks, "adopt" | "stages">;
  /** A duplicate's mock files are the kept project's now (ui-mocks.ts `folded`). */
  readonly uiMocksFolded: (from: string, into: string) => Promise<void>;
}

const log = (line: string): void => console.log(`[project-merge] ${line}`);

/** A duplicate to fold, with the link it shares with another of its group. */
interface Duplicate {
  dup: ProjectRow;
  shared: string;
}

/** Oldest first: the order a group keeps its first by. */
const byAge = (a: ProjectRow, b: ProjectRow): number =>
  new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
  a.id.localeCompare(b.id);

/**
 * Every project `first` reaches through shared links, each with the link it
 * was reached by; each one reached is added to `grouped`.
 */
const reachedFrom = (
  first: ProjectRow,
  byLink: ReadonlyMap<string, ProjectRow[]>,
  grouped: Set<string>
): Duplicate[] => {
  const dups: Duplicate[] = [];
  const reach = [first];
  for (const one of reach) {
    for (const link of one.links) {
      for (const other of byLink.get(link) ?? []) {
        if (!grouped.has(other.id)) {
          grouped.add(other.id);
          reach.push(other);
          dups.push({ dup: other, shared: link });
        }
      }
    }
  }
  return dups;
};

/**
 * The projects that share a link, each group with its oldest first (the one
 * kept) and the rest each with a link it shares: projects joined through a
 * chain of shared links are one group (only `remote`'s group, when named).
 */
const duplicates = (
  projects: ProjectRow[],
  remote?: string
): { keep: ProjectRow; dups: Duplicate[] }[] => {
  const byLink = new Map<string, ProjectRow[]>();
  for (const project of projects) {
    for (const link of project.links) {
      byLink.set(link, [...(byLink.get(link) ?? []), project]);
    }
  }
  const grouped = new Set<string>();
  const groups: { keep: ProjectRow; dups: Duplicate[] }[] = [];
  for (const keep of [...projects].sort(byAge)) {
    if (grouped.has(keep.id)) {
      continue;
    }
    grouped.add(keep.id);
    const dups = reachedFrom(keep, byLink, grouped);
    const linked = [keep, ...dups.map(({ dup }) => dup)].flatMap(
      (one) => one.links
    );
    if (dups.length > 0 && (!remote || linked.includes(remote))) {
      groups.push({ keep, dups });
    }
  }
  return groups;
};

/** The duplicate's task files, read as text; the first the folder refuses. */
const taskFiles = async (dup: ProjectRow, paths: string[]) => {
  const reads = await Promise.all(
    paths.map(async (path) => {
      const file = await readFolderFile(dup.id, path);
      return file instanceof ElysiaStatus
        ? file
        : { path, content: file.content };
    })
  );
  const tasks: { content: string; path: string }[] = [];
  for (const read of reads) {
    if (read instanceof ElysiaStatus) {
      return read;
    }
    tasks.push(read);
  }
  return tasks;
};

/**
 * The duplicate's folder, read whole: its task files as text, every other
 * file as bytes. Undefined when the listing stopped at its cap; the
 * folder's refusal of a read.
 */
const readWhole = async (dup: ProjectRow) => {
  const has = await hasProjectFolder(dup.id);
  if (has instanceof ElysiaStatus) {
    return has;
  }
  if (!has) {
    return { tasks: [], others: [] };
  }
  const listing = await listFolder(dup.id, "", true);
  if (listing instanceof ElysiaStatus) {
    return listing;
  }
  if (listing.truncated) {
    return;
  }
  const files = listing.entries.filter((entry) => entry.kind === "file");
  const tasks = await taskFiles(
    dup,
    files
      .map((entry) => entry.path)
      .filter(
        (path) =>
          path.startsWith("tasks/") && fileTaskNumber(path) !== undefined
      )
  );
  if (tasks instanceof ElysiaStatus) {
    return tasks;
  }
  const root = projectRoot(dup.id);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const taken = new Set(tasks.map((task) => task.path));
  const others = await Promise.all(
    files
      .filter((entry) => !taken.has(entry.path))
      .map(async (entry) => ({
        path: entry.path,
        bytes: await Bun.file(join(root, entry.path)).bytes(),
      }))
  );
  return { tasks, others };
};

/** Whether the kept project's `path` is still a copy an earlier try at this merge made: its last commit says it came from `dup`. */
const stillCopy = async (keep: ProjectRow, dup: ProjectRow, path: string) => {
  const last = await lastCommitOf(keep.id, path, TRAILERS.from);
  return last instanceof ElysiaStatus ? last : last?.trailer === dup.id;
};

/**
 * Those of the duplicate's other files to write into the kept project: each
 * it lacks, and each an earlier try copied that changed since. The ones both
 * have are said. The folder's refusal.
 */
const toCopy = async (
  keep: ProjectRow,
  dup: ProjectRow,
  others: { bytes: Uint8Array; path: string }[]
) => {
  const root = projectRoot(keep.id);
  if (root instanceof ElysiaStatus) {
    return root;
  }
  const has = await hasProjectFolder(keep.id);
  if (has instanceof ElysiaStatus) {
    return has;
  }
  const listed = has ? await listFolder(keep.id, "", true) : undefined;
  if (listed instanceof ElysiaStatus) {
    return listed;
  }
  const kept = new Set(listed?.entries.map((entry) => entry.path));
  const copied: typeof others = [];
  for (const file of others) {
    // The kept project's stages stand, its stages.md or, without one, the
    // template it runs on: the duplicate's never replaces them.
    if (file.path !== STAGES_FILE) {
      if (!kept.has(file.path)) {
        copied.push(file);
        continue;
      }
      const here = await Bun.file(join(root, file.path)).bytes();
      if (Buffer.compare(here, file.bytes) === 0) {
        // The same words. One a stopped hub placed and never committed is
        // committed with the rest.
        copied.push(file);
        continue;
      }
      const copy = await stillCopy(keep, dup, file.path);
      if (copy instanceof ElysiaStatus) {
        return copy;
      }
      if (copy) {
        copied.push(file);
        continue;
      }
    }
    log(
      `${dup.name}'s ${file.path}: ${keep.name}'s own stands; ${dup.name}'s goes to the trash with its folder.`
    );
  }
  return copied;
};

/** The duplicate's other files copied into the kept project in one commit ({@link toCopy}); the folder's refusal. */
const copyOthers = async (
  keep: ProjectRow,
  dup: ProjectRow,
  others: { bytes: Uint8Array; path: string }[]
) => {
  const copied = await toCopy(keep, dup, others);
  if (copied instanceof ElysiaStatus) {
    return copied;
  }
  if (copied.length === 0) {
    return;
  }
  const written = await writeFolderFiles(
    keep.id,
    copied.map((file) => ({ path: file.path, content: file.bytes })),
    {
      author: { name: "hub" },
      // The hub's trailers (task-history.ts): a task file it carries over
      // is the hub's own, so its start is never judged as a stray write.
      message: [
        `${dup.name}'s files, merged in: ${copied.map((file) => file.path).join(", ")}`,
        "",
        `${TRAILERS.actor}: hub`,
        `${TRAILERS.mover}: hub`,
        `${TRAILERS.what}: ${dup.name}'s files, merged in`,
        `${TRAILERS.change}: ${CHANGES.merge}`,
        `${TRAILERS.from}: ${dup.id}`,
      ].join("\n"),
    }
  );
  return written instanceof ElysiaStatus ? written : undefined;
};

/**
 * What a fold owes once its rows moved: the kept project's connections'
 * pollers follow it, the duplicate's folder goes to the trash, its mock
 * files are the kept project's; then the fold is through. Each step finds
 * what an earlier try did done. The folder's refusal.
 */
const settleFolded = async (
  deps: MergeDeps,
  { fromId, intoId }: Pick<FoldOwedRow, "fromId" | "intoId">
) => {
  deps.connections.projectFolded(
    deps.db.connections
      .list()
      .filter((one) => deps.db.connections.projectsOf(one.id).includes(intoId))
      .map((one) => one.name),
    intoId
  );
  const has = await hasProjectFolder(fromId);
  if (has instanceof ElysiaStatus) {
    return has;
  }
  if (has) {
    // Marked folded, never listed as a forgotten project: its rows live on
    // in the kept one.
    const trashed = await trashFoldedFolder(fromId, intoId);
    if (trashed instanceof ElysiaStatus) {
      return trashed;
    }
    deps.folderMoved();
  }
  await deps.uiMocksFolded(fromId, intoId);
  deps.db.projectMerges.settled(fromId);
};

/** Says each task that came in at a stage the kept project does not have, to be moved. */
const sayStageless = (
  keep: ProjectRow,
  dup: ProjectRow,
  ids: ReadonlyMap<string, string>,
  tasks: readonly { content: string; path: string }[],
  stages: ReadonlySet<string>
): void => {
  for (const { content, path } of tasks) {
    const was = `tsk-${fileTaskNumber(path)}`;
    const { stage } = new TaskDoc(path, content).read().fields;
    if (stage && !stages.has(stage)) {
      log(
        `${ids.get(was) ?? was} (was ${was} of ${dup.name}) is in “${stage}”, which ${keep.name}'s stages do not have; move it to one of its stages.`
      );
    }
  }
};

/** The commit a project's folder stands at; empty while it has none. The folder's refusal. */
const standsAt = async (project: ProjectRow) => {
  const has = await hasProjectFolder(project.id);
  if (has instanceof ElysiaStatus) {
    return has;
  }
  if (!has) {
    return "";
  }
  const times = await folderFileTimes(project.id, "tasks");
  return times instanceof ElysiaStatus ? times : times.head;
};

/**
 * The duplicate's files and tasks taken into the kept project: again, for
 * what changed, until its folder stands where it did as it was read, so a
 * change made there meanwhile comes along. What was read, each task's new
 * id and the kept project's stages; undefined when its folder is too large
 * to read whole; the refusal that stopped it.
 */
const takeIn = async (
  deps: MergeDeps,
  keep: ProjectRow,
  { dup, shared }: Duplicate
) => {
  for (;;) {
    const at = await standsAt(dup);
    if (at instanceof ElysiaStatus) {
      return at;
    }
    const folder = await readWhole(dup);
    if (folder instanceof ElysiaStatus) {
      return folder;
    }
    if (!folder) {
      return;
    }
    // All that can refuse comes before its tasks do.
    const stages = await deps.tasks.stages(keep.id);
    if (stages instanceof ElysiaStatus) {
      return stages;
    }
    const uncopied = await copyOthers(keep, dup, folder.others);
    if (uncopied) {
      return uncopied;
    }
    const ids = await deps.tasks.adopt(
      keep.id,
      folder.tasks,
      hubActor(`${dup.name} shares ${shared} with this project`),
      { id: dup.id, name: dup.name }
    );
    if (ids instanceof ElysiaStatus) {
      return ids;
    }
    const now = await standsAt(dup);
    if (now instanceof ElysiaStatus) {
      return now;
    }
    if (now === at) {
      return { folder, ids, stages };
    }
  }
};

/** Folds one duplicate into `keep`; false when it was left as it is; a refusal that stopped it. */
const fold = async (
  deps: MergeDeps,
  keep: ProjectRow,
  { dup, shared }: Duplicate
) => {
  const taken = await takeIn(deps, keep, { dup, shared });
  if (taken instanceof ElysiaStatus) {
    return taken;
  }
  if (!taken) {
    log(
      `${dup.name} (${dup.id}) shares ${shared} with ${keep.name}'s projects, but its folder is too large to read whole; it is left as it is.`
    );
    return false;
  }
  const { folder, ids, stages } = taken;
  const moved = deps.db.foldProject(dup.id, keep.id, ids);
  deps.pageStoresMoved([dup.id, keep.id]);
  sayStageless(
    keep,
    dup,
    ids,
    folder.tasks,
    new Set(stages.stages.map((stage) => stage.name))
  );
  log(
    `${dup.name} (${dup.id}) folded into ${keep.name} (${keep.id}), one repository ${shared}: ${ids.size} task(s), ${folder.others.length} other file(s), ${moved.places} place(s), ${moved.sessions} session(s), ${moved.workItems} work item(s).`
  );
  for (const machineId of new Set(
    dup.places
      .filter((place) => place.kind !== "hub")
      .map((place) => place.machineId)
  )) {
    deps.placesChanged(machineId, keep.id);
  }
  await settled(deps, { fromId: dup.id, fromName: dup.name, intoId: keep.id });
  return true;
};

/** {@link settleFolded}, what stopped it said in the log: it is owed until the next run. */
const settled = async (deps: MergeDeps, owed: FoldOwedRow): Promise<void> => {
  const unsettled = (why: string) =>
    log(
      `${owed.fromName} (${owed.fromId}) is folded into ${owed.intoId}, and its folder or mock files are still to move: ${why}. The next start tries again.`
    );
  try {
    const refused = await settleFolded(deps, owed);
    if (refused) {
      unsettled(refused.response.detail);
    }
  } catch (error) {
    unsettled(error instanceof Error ? error.message : String(error));
  }
};

/** One duplicate and the project it folds into. */
interface Fold {
  into: string;
  one: Duplicate;
}

/**
 * A group's folds in the order they are made: each duplicate into the kept
 * project, but one an earlier try began taking into another of the group
 * into that one first, and that one after it. So a group that gained an
 * older project since takes no task in twice.
 */
const foldsOf = (
  { keep, dups }: { dups: Duplicate[]; keep: ProjectRow },
  startedInto: (id: string) => string[]
): Fold[] => {
  const members = new Set([keep.id, ...dups.map(({ dup }) => dup.id)]);
  const left = dups.map((one): Fold => ({
    one,
    into: startedInto(one.dup.id).find((id) => members.has(id)) ?? keep.id,
  }));
  const ordered: Fold[] = [];
  while (left.length > 0) {
    // One nothing else still folds into; begun merges make no circle, each
    // being into an older project.
    const at = left.findIndex(
      ({ one }) => !left.some(({ into }) => into === one.dup.id)
    );
    ordered.push(...left.splice(Math.max(at, 0), 1));
  }
  return ordered;
};

/** Folds one group ({@link foldsOf}); whether any of it was. Each fold is its own step: one that fails is said and left, and so is each into which it was still to go. */
const foldGroup = async (
  deps: MergeDeps,
  group: { dups: Duplicate[]; keep: ProjectRow }
): Promise<boolean> => {
  let changed = false;
  const held = new Set<string>();
  for (const { into, one } of foldsOf(
    group,
    deps.db.projectMerges.startedInto
  )) {
    const { dup } = one;
    const now = new Map(deps.db.listProjects().map((row) => [row.id, row]));
    const keep = now.get(into);
    const unfolded = (why: string) => {
      held.add(into);
      log(
        `${dup.name} (${dup.id}) was not folded into ${keep?.name ?? into}: ${why}. It is left as it is; the next start tries again.`
      );
    };
    const standing = now.get(dup.id);
    if (!(keep && standing)) {
      continue;
    }
    if (held.has(dup.id)) {
      unfolded("a project still folding into it was not");
      continue;
    }
    try {
      const folded = await fold(deps, keep, { ...one, dup: standing });
      if (folded instanceof ElysiaStatus) {
        unfolded(folded.response.detail);
      } else if (folded) {
        changed = true;
      } else {
        held.add(into);
      }
    } catch (error) {
      unfolded(error instanceof Error ? error.message : String(error));
    }
  }
  return changed;
};

/** One merge at a time: a link gained while the start's runs waits for it. */
const merges = makeKeyedLock();

/**
 * Finishes each fold a stopped hub left owed, then folds every group of
 * projects that share links into its oldest (only `remote`'s, when named).
 */
export const mergeSameRemote = (
  deps: MergeDeps,
  remote?: string
): Promise<void> =>
  merges.run("merge", async () => {
    for (const owed of deps.db.projectMerges.owed()) {
      await settled(deps, owed);
    }
    let changed = false;
    for (const group of duplicates(deps.db.listProjects(), remote)) {
      changed = (await foldGroup(deps, group)) || changed;
    }
    if (changed) {
      deps.projectsChanged();
    }
  });
