/**
 * Whose a session is: one project, its own. The hub writes a session's
 * `projectId` as it starts (hub server.ts `projectOfStart`): the project its
 * start names (a delegate's names its parent's; `start_session` names the
 * one holding its folder, a project's folder on the hub included), else its
 * parent's, else the one holding its folder. Every reader reads that one
 * field: the rail, the home, the hub's stops before a project is forgotten.
 * Nothing walks outward from a session's folder to find more projects, so a
 * project whose checkout holds another's (one at the home folder) never
 * takes the other's sessions.
 *
 * What has no row to read a project from (a machine's stored transcript, a
 * session started with no project) is placed once, by its folder: the
 * deepest place on its machine that holds it ({@link projectAt}). The hub
 * reads a project's folder on the hub and a delegate workspace's clone
 * before that (server.ts `projectAtFolder`). The hub's migration that gave
 * every older row its project used the same rule.
 */

import type { ControlledRow } from "./controller";
import type { InstanceRow } from "./protocol";
import { standsUnderOf } from "./triggers";

/** A place a project has: a folder on one machine. */
interface MemberPlace {
  id: string;
  machineId: string;
  path: string;
}

/** A project as the rule reads it. */
export interface MemberProject {
  createdAt: string | number | Date;
  id: string;
  places: MemberPlace[];
  /** Its primary checkout's id; null while it has none. */
  primaryPlaceId: string | null;
}

const TRAILING_SLASH = /\/+$/u;
const folder = (cwd: string): string => cwd.replace(TRAILING_SLASH, "") || "/";
const contains = (root: string, path: string): boolean =>
  root === path || path.startsWith(root === "/" ? "/" : `${root}/`);
const time = (at: string | number | Date): number =>
  at instanceof Date ? at.getTime() : new Date(at).getTime();
const older = (a: MemberProject, b: MemberProject): boolean =>
  time(a.createdAt) < time(b.createdAt) ||
  (time(a.createdAt) === time(b.createdAt) && a.id < b.id);

/** The project's primary checkout; undefined while it has none. */
export const primaryPlaceOf = <P extends MemberProject>(
  project: P
): P["places"][number] | undefined =>
  project.places.find((place) => place.id === project.primaryPlaceId);

/**
 * The project whose place on `machineId` holds `cwd` most closely: the
 * deepest such place, the oldest project where two share it. Undefined when
 * no place holds it. A place at the home folder holds everything under it,
 * so it is chosen only where no deeper project's place does.
 */
export function projectAt<P extends MemberProject>(
  projects: readonly P[],
  at: { cwd: string; machineId: string }
): P | undefined {
  const cwd = folder(at.cwd);
  let best: { depth: number; project: P } | undefined;
  for (const project of projects) {
    for (const place of project.places) {
      if (place.machineId !== at.machineId) {
        continue;
      }
      const path = folder(place.path);
      if (!contains(path, cwd)) {
        continue;
      }
      if (
        !best ||
        path.length > best.depth ||
        (path.length === best.depth && older(project, best.project))
      ) {
        best = { project, depth: path.length };
      }
    }
  }
  return best?.project;
}

/** A session row as the tree reads it: its id, what started it, who directs it, and whether the person is done with it. */
export interface MemberTreeRow
  extends ControlledRow, Pick<InstanceRow, "doneAt" | "wroteAt"> {
  id: string;
}

/**
 * The session a row was started under: the one a run the hub started names
 * in its parent id (core triggers.ts `standsUnderOf`: the session a trigger
 * on a session is about, fleet watch's overseer run among them; a design
 * check's builder), else the one that started it. Whose project a row is
 * named by follows this, and what archiving a row takes with it, as a stop
 * does; where it stands in a list is {@link railParentOf}.
 */
export const startedUnderOf = (row: MemberTreeRow): string | null =>
  standsUnderOf(row.parentInstanceId) ?? row.parentInstanceId ?? null;

/** Whether the person pressed Done on a session after their last word to it: off Recent until they write to it again. */
export const isDone = ({
  doneAt,
  wroteAt,
}: Pick<MemberTreeRow, "doneAt" | "wroteAt">): boolean =>
  !!doneAt && (!wroteAt || time(doneAt) >= time(wroteAt));

/**
 * Whether `row`, a session with no work item, hangs under the session that
 * took charge of it: one `rowOf` finds and the person is not done with
 * ({@link isDone}). Done puts the controller away alone, so what it only
 * directs stands in its own place while it is.
 */
export const isAdopted = <T extends MemberTreeRow>(
  row: T,
  rowOf: (id: string) => T | undefined
): boolean => {
  const controller =
    !row.workItemId && row.controlledBy ? rowOf(row.controlledBy) : undefined;
  return controller !== undefined && !isDone(controller);
};

/**
 * THE SESSION A ROW HANGS UNDER, in every list that nests sessions: the one that directs it (core
 * `controllerOf`: a delegate's parent, or the session that took charge of
 * it), else the one it was started under ({@link startedUnderOf}). A
 * controller `rowOf` does not find, or the person is done with, is passed
 * over. No act on a tree reads this: archiving, a stop's walk, the account, the folder, the permissions and reports
 * follow the parent and the work item.
 *
 * A session may take charge of one it was started under. Who directs whom
 * never loops (hub control.ts), so of two that would hang under each other
 * the directed one does, and the other's start holds it nowhere: null.
 */
export const railParentOf = <T extends MemberTreeRow>(
  row: T,
  rowOf: (id: string) => T | undefined
): string | null => {
  const above = (one: T): string | null =>
    isAdopted(one, rowOf) ? (one.controlledBy ?? null) : startedUnderOf(one);
  const parent = above(row);
  if (!parent || row.workItemId || isAdopted(row, rowOf)) {
    return parent;
  }
  const seen = new Set<string>();
  let at = rowOf(parent);
  while (at && !seen.has(at.id)) {
    if (at.id === row.id) {
      return null;
    }
    seen.add(at.id);
    const next = above(at);
    at = next ? rowOf(next) : undefined;
  }
  return parent;
};

/**
 * The session at the top of a row's chain, over every row known: by where
 * rows hang ({@link railParentOf}), or by `above` (a cycle stops where it closes): the row a tree is listed by. One finder
 * per `byId`, which it reads as it stands: each chain is walked once, the
 * first time a row in it is asked, and every row on it is answered from
 * then on with no walk (a board of two thousand rows asks it of every row on
 * every change, most of them delegates). A cycle's rows all answer the row
 * the first walk into it closed at.
 */
export function topsIn<T extends MemberTreeRow>(
  byId: ReadonlyMap<string, T>,
  above: (row: T) => string | null = (row) =>
    railParentOf(row, (id) => byId.get(id))
): (row: T) => T {
  /** Each walked row's top; null while its own walk is on it. */
  const tops = new Map<string, T | null>();
  const parentOf = (row: T): T | undefined => {
    const parent = above(row);
    return parent ? byId.get(parent) : undefined;
  };
  /** Up from `row` to a row with no parent here, one already answered, or the one the chain closes on. */
  const walk = (row: T): T => {
    const chain: T[] = [];
    let at = row;
    let top: T | undefined;
    while (top === undefined) {
      tops.set(at.id, null);
      chain.push(at);
      const parent = parentOf(at);
      const held = parent && tops.get(parent.id);
      if (!parent || held === null) {
        top = at;
      } else if (held) {
        top = held;
      } else {
        at = parent;
      }
    }
    for (const one of chain) {
      tops.set(one.id, top);
    }
    return top;
  };
  // A row with no parent here is its own top: answered with nothing held.
  return (row) => tops.get(row.id) ?? (parentOf(row) ? walk(row) : row);
}
