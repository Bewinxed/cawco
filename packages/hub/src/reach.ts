/**
 * THE ONE RULE OF WHO MAY REACH WHAT another session works on (decision
 * page passing-work, 2026-12-01): a workspace's files, a view drawn from
 * them, an artifact, a work item's report, a session's attachments. Every
 * tool that reads or copies such a thing asks {@link Reach.reaches} with the
 * right it needs, and keeps no rule of its own.
 *
 * - `see`: read its files, open a view of them, read its artifacts, pins
 *   and report. Its own; a session of the caller's delegation tree in the
 *   same project worked there or holds it; the caller leads its project;
 *   its writers left it to the project; or it was granted to a session of
 *   the caller's tree (a link a carried message handed, places.ts
 *   `handed`).
 * - `copy`: copy its whole tree (`delegate from`) or run a command there (a
 *   preview's `serve`). Its own; a session above the work in its delegation
 *   tree, in the same project; the caller leads its project; or a copy grant
 *   to the caller or a session above it. Never a sibling's or a handed
 *   link's (the owner on card passing-work#copy: "parents can, but not
 *   agents, unless the parent allows them").
 *
 * Giving a session a turn or stopping it is no right here: who may stays
 * work-items.ts `reopens`.
 */

import type { InstanceRow } from "@cawco/core/protocol";
import type { ReachRight } from "@cawco/core/reach-rights";
import type { ArtifactRow } from "./db/artifacts";
import type { ReachGrantsDb } from "./db/reach-grants";

/** How a caller reached a thing: what {@link Reach.reaches} answers, for a check that takes only some ways. */
export type Way = "own" | "tree" | "above" | "lead" | "left" | "granted";

/** What the rule judges of a thing: who worked on it and where it belongs. */
export interface Reachable {
  /** The session whose panel holds it (an artifact's); none for a workspace. */
  holder?: string | null;
  /**
   * What a grant names it by, `<kind>:<id>` ({@link thingKey}): its own key
   * first, then those of what holds it (a workspace's sessions), so a grant
   * of a session reaches the workspace it works in.
   */
  keys: readonly string[];
  /** Whether its writers can leave it to their project: not an artifact's version held for another's panel. */
  leavable: boolean;
  projectId: string | null;
  /** The sessions that worked there or hold it. */
  sessions: readonly string[];
}

/** A grant's key for each kind of thing ({@link Reachable.keys}). */
export const thingKey = {
  artifact: (id: string) => `artifact:${id}`,
  session: (id: string) => `session:${id}`,
  workspace: (id: string) => `workspace:${id}`,
} as const;

/** An artifact as the rule judges it: its holder and its maker, its project, its key. */
export const artifactReachable = (
  row: Pick<
    ArtifactRow,
    "heldFor" | "id" | "instanceId" | "madeBy" | "projectId"
  >
): Reachable => ({
  keys: [thingKey.artifact(row.heldFor ?? row.id)],
  holder: row.instanceId,
  leavable: row.heldFor === null && row.instanceId !== null,
  projectId: row.projectId,
  sessions: [
    ...new Set([row.instanceId, row.madeBy].filter((id): id is string => !!id)),
  ],
});

export interface ReachDeps {
  /** Cold as handoff's check finds it: what it left, its project takes up. */
  cold: (instance: InstanceRow) => boolean;
  grants: Pick<ReachGrantsDb, "standing">;
  instance: (id: string) => InstanceRow | undefined;
  instances: (ids: string[]) => InstanceRow[];
  /** Whether the session's work item ended. */
  itemEnded: (instance: InstanceRow) => boolean;
  /** The projects the session leads: its project's conversation, a trigger's fresh session. */
  ledProjects: (instance: InstanceRow) => string[];
  /** Whether no one can give the session a turn again. */
  stranded: (instance: InstanceRow) => boolean;
  /** Every session of the caller's delegation tree, itself included (delegation-tree.ts `treeSessions`). */
  tree: (instance: InstanceRow) => Set<string>;
}

export const createReach = (deps: ReachDeps) => {
  /** The sessions above `session`: its parent, that one's parent, up to the top. */
  const above = (session: InstanceRow): Set<string> => {
    const up = new Set<string>();
    let at = session.parentInstanceId;
    while (at && !up.has(at)) {
      up.add(at);
      at = deps.instance(at)?.parentInstanceId ?? null;
    }
    return up;
  };
  /**
   * Whether session `writer` can never act again, nor anyone for it: it is
   * stranded, or its work item ended and no session up its delegation tree
   * can still act (none there is stranded or past its own item's end).
   */
  const goneForGood = (writer: InstanceRow): boolean =>
    deps.stranded(writer) ||
    (deps.itemEnded(writer) &&
      !deps
        .instances([...above(writer)])
        .some((up) => !(deps.stranded(up) || deps.itemEnded(up))));
  /**
   * Whether a session up `writer`'s delegation tree keeps what the writer
   * left: one warm and not stranded, so it can still act on its tree's
   * work. Each one judged once in `judged`, under its own key.
   */
  const lineKeeps = (
    writer: InstanceRow,
    judged: Map<string, boolean>
  ): boolean =>
    [...above(writer)].some((id) => {
      const key = `up:${id}`;
      let keeps = judged.get(key);
      if (keeps === undefined) {
        const up = deps.instance(id);
        keeps = !!up && !deps.stranded(up) && !deps.cold(up);
        judged.set(key, keeps);
      }
      return keeps;
    });
  /**
   * Whether writer `id` has left its work to `caller`'s project: of that
   * project, not the caller, and cold or gone for good with no warm session
   * up its line, judged once per walk in `judged`. A writer the hub no
   * longer holds acts no more; a holder it doesn't hold is no one's panel.
   */
  const writerLeft = (
    caller: InstanceRow,
    id: string,
    holds: boolean,
    find: (id: string) => InstanceRow | undefined,
    judged: Map<string, boolean>
  ): boolean => {
    if (id === caller.id) {
      return false;
    }
    const writer = find(id);
    if (!writer) {
      return !holds;
    }
    if (writer.projectId !== caller.projectId) {
      return false;
    }
    let left = judged.get(id);
    if (left === undefined) {
      left =
        (deps.cold(writer) || goneForGood(writer)) &&
        !lineKeeps(writer, judged);
      judged.set(id, left);
    }
    return left;
  };
  /**
   * Whether `thing` is what its writers left in `caller`'s project: of that
   * project, and every session that worked there or holds it left it
   * ({@link writerLeft}), so the person's work never waits on a session no
   * one can wake. A running or warm writer keeps its own, and a warm
   * session up a writer's delegation tree keeps its tree's. `find` reads a
   * session's row; `judged` keeps each verdict across one walk.
   */
  const left = (
    caller: InstanceRow,
    thing: Reachable,
    find: (id: string) => InstanceRow | undefined = deps.instance,
    judged = new Map<string, boolean>()
  ): boolean =>
    !!caller.projectId &&
    thing.leavable &&
    thing.sessions.length > 0 &&
    thing.projectId === caller.projectId &&
    thing.sessions.every((id) =>
      writerLeft(caller, id, id === thing.holder, find, judged)
    );
  /** Whether a grant of `right` (or more) on `thing` stands for a session `holds` accepts. */
  const granted = (
    thing: Reachable,
    right: ReachRight,
    holds: (grantee: string) => boolean
  ): boolean =>
    deps.grants
      .standing(thing.keys)
      .some(
        (grant) =>
          (right === "see" || grant.right === "copy") && holds(grant.grantee)
      );
  /**
   * How `caller` reaches `thing` with `right`, or null when it may not
   * (this module's rule). Each way is tried in the order named there, the
   * cheapest first.
   */
  const reaches = (
    caller: InstanceRow,
    thing: Reachable,
    right: ReachRight
  ): Way | null => {
    if (thing.sessions.includes(caller.id)) {
      return "own";
    }
    const workers = deps
      .instances([...thing.sessions])
      .filter((one) => one.projectId === caller.projectId);
    // See is the caller's whole tree's; copy, the sessions above the work.
    const tree = right === "see" ? deps.tree(caller) : undefined;
    const up = right === "copy" ? above(caller) : undefined;
    if (tree && workers.some((one) => tree.has(one.id))) {
      return "tree";
    }
    if (!tree && workers.some((one) => above(one).has(caller.id))) {
      return "above";
    }
    if (thing.projectId && deps.ledProjects(caller).includes(thing.projectId)) {
      return "lead";
    }
    if (tree && left(caller, thing)) {
      return "left";
    }
    return granted(thing, right, (grantee) =>
      tree ? tree.has(grantee) : grantee === caller.id || !!up?.has(grantee)
    )
      ? "granted"
      : null;
  };

  return { above, left, reaches };
};

export type Reach = ReturnType<typeof createReach>;
