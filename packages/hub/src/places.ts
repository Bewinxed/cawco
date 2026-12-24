/**
 * WHERE A HANDLE'S WORK IS (decision page passing-work, card `shape`: a
 * tool that reads files or runs something takes its place as one argument
 * the hub resolves). {@link Places.placeOf} reads any handle a tool takes
 * (handles.ts: a whole id, a handle of six or more of its first characters,
 * `name#handle`, a `cawco:` link, an old mention chip, or a name) and
 * answers the place it names:
 *
 * - a workspace: itself, followed to the one its work went on in
 *   (workspaces.ts `openedIn`);
 * - a session: its work item's workspace, else its own folder's place
 *   (caw.ts `stagePlaceRef`);
 * - a work item: its workspace;
 * - an artifact drawn from a workspace, a place or a design folder (served.ts
 *   `sheetOf`, `servedOf`; core stage.ts `designOf`): that tree;
 * - a place's or a design folder's own id: that tree;
 * - a machine: that machine's host, for an absolute `dir`.
 *
 * Each tree place carries what reach.ts judges of it ({@link Reachable}),
 * so a caller asks `reaches` once with the right its use needs
 * ({@link Places.reachedPlace}). A link a carried message names hands its
 * receiver alone the sight of what it names, when it had none
 * ({@link Places.handed}); a parent's grant names the thing a grant is
 * written under ({@link Places.thingNamed}).
 */

import { machineLabel } from "@cawco/core/machine-names";
import type { InstanceRow } from "@cawco/core/protocol";
import type { ReachRight } from "@cawco/core/reach-rights";
import {
  changeReference,
  commitReference,
  decisionReference,
  fileReference,
  parseReference,
  pinReference,
  referenceParts,
  workspaceLink,
} from "@cawco/core/references";
import type { NeutralOrigin } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import { designOf } from "@cawco/core/stage";
import { reachWords } from "@cawco/core/words/reach";
import { designArtifactOf, workspaceIdKindOf } from "@cawco/core/workspace-id";
import { problem } from "elysia";
import { servedOf, sheetOf } from "./artifacts/served";
import type { ArtifactRow } from "./db/artifacts";
import type { WorkItemRow, WorkspaceRow } from "./db/project-work";
import type { ReachGrantsDb } from "./db/reach-grants";
import { byHandle, type Handled, handleId, isHandle } from "./handles";
import {
  artifactReachable,
  type Reach,
  type Reachable,
  thingKey,
} from "./reach";

/**
 * Where a handle's work is: a tree a stage, a server or a file read runs in
 * (core workspace-id.ts: a clone workspace, a place over a session's
 * folder, a design folder), with what reach judges of it; or a machine's
 * host, for an absolute folder there.
 */
export type Place =
  | {
      /** The tree's id: a stage's, a server's or a read's place (artifact-events.ts `stageWhere`). */
      id: string;
      kind: "tree";
      /** How a sentence names it: a workspace by its link, `[workspace 6258447f](cawco:workspace/…)`. */
      said: string;
      /** The session whose folder a place is, when it is one: its port's server and its folder's files are found from it. */
      session?: InstanceRow;
      thing: Reachable;
    }
  | { kind: "machine"; machineId: string; said: string };

/** A place's tree, the kind every stage and server takes. */
export type TreePlace = Extract<Place, { kind: "tree" }>;

export interface PlacesDeps {
  /** Artifact `id`, by its whole id. */
  artifact: (id: string) => ArtifactRow | undefined;
  /** The artifacts whose id is, or begins with, `idOrPrefix`. */
  artifactsNamed: (idOrPrefix: string) => ArtifactRow[];
  grants: Pick<ReachGrantsDb, "grant">;
  /**
   * The place over a host-scope delegate's folder (workspaces.ts
   * `isHostFolder`, place-ref.ts `placeRefOf`): the place its session's own
   * folder is, as {@link PlacesDeps.placeIdOf} names it; none for any other
   * workspace, which is a clone.
   */
  hostPlaceOf: (workspace: WorkspaceRow) => string | undefined;
  instance: (id: string) => InstanceRow | undefined;
  /** The sessions whose id begins with `prefix`. */
  instancesByPrefix: (prefix: string) => InstanceRow[];
  machines: () => { hostname: string; machineId: string }[];
  /** The artifacts `caller` can name by a name or a handle (artifacts/access.ts `nameable`). */
  nameable: (caller: InstanceRow) => ArtifactRow[];
  /** The workspace what `workspace` served is opened in now (workspaces.ts `openedIn`). */
  openedIn: (workspace: WorkspaceRow) => WorkspaceRow;
  /** The workspace a session works in (work-items.ts `workspaceOf`); none for a session outside one. */
  ownWorkspace: (session: InstanceRow) => string | undefined;
  /** The place id over a session's own folder (caw.ts `stagePlaceRef`). */
  placeIdOf: (session: InstanceRow) => string;
  /** The session a place stands for: the one whose create named it, else one working in its folder. */
  placeSession: (id: string) => InstanceRow | undefined;
  reach: Reach;
  workItemsIn: (workspaceId: string) => WorkItemRow[];
  workItemsNamed: (idOrPrefix: string) => WorkItemRow[];
  workspacesNamed: (idOrPrefix: string) => WorkspaceRow[];
}

/** One thing a handle may name, as {@link Places.placeOf} reads it. */
type Named =
  | { kind: "artifact"; row: ArtifactRow }
  | { kind: "item"; row: WorkItemRow }
  | { kind: "machine"; row: { hostname: string; machineId: string } }
  | { kind: "session"; row: InstanceRow }
  | { kind: "tree"; id: string }
  | { kind: "workspace"; row: WorkspaceRow };

const NAMED_KEYS: Handled<Named> = {
  id: (one) => {
    switch (one.kind) {
      case "machine":
        return one.row.machineId;
      case "tree":
        return one.id;
      case "artifact":
      case "item":
      case "session":
      case "workspace":
        return one.row.id;
    }
  },
  names: (one) => {
    switch (one.kind) {
      case "machine":
        return [one.row.hostname, machineLabel(one.row.hostname)];
      case "artifact":
        return [one.row.name];
      case "item":
      case "session":
      case "tree":
      case "workspace":
        return [];
    }
  },
  said: (one) => {
    switch (one.kind) {
      case "machine":
        return `machine ${machineLabel(one.row.hostname)}`;
      case "artifact":
        return `${one.row.kind} ${one.row.name} (${shortId(one.row.id)})`;
      case "item":
        return `work item ${one.row.title} (${shortId(one.row.id)})`;
      case "session":
        return `session ${one.row.title ?? one.row.derivedTitle ?? "untitled"} (${shortId(one.row.id)})`;
      case "tree":
        return `tree ${one.id}`;
      case "workspace":
        return `workspace ${shortId(one.row.id)}`;
    }
  },
};

/** `one` and `other` as one thing: an artifact and the workspace it is drawn from, reached by either. */
const together = (one: Reachable, other: Reachable): Reachable => ({
  keys: [...new Set([...one.keys, ...other.keys])],
  holder: one.holder ?? other.holder ?? null,
  leavable: one.leavable,
  projectId: one.projectId ?? other.projectId,
  sessions: [...new Set([...one.sessions, ...other.sessions])],
});

/** A `cawco:` link in written words, its destination's kind and id. */
const LINK = /\(cawco:[a-z][a-z-]*\/[^)\s]+\)/gu;
/** A mention chip as a composer wrote it before mentions were references, `<cockpit#5a167bde>`: read in the messages written then. */
const CHIP = /<([\w.-]*#[0-9a-f]{6,})>/gu;

export const createPlaces = (deps: PlacesDeps) => {
  /** The sessions that worked in `workspace`, newest first, and its project: its items'. */
  const workspaceReachable = (workspace: WorkspaceRow): Reachable => {
    const items = deps.workItemsIn(workspace.id);
    const sessions = [...new Set(items.map((item) => item.instanceId))];
    return {
      keys: [
        thingKey.workspace(workspace.id),
        ...sessions.map(thingKey.session),
      ],
      leavable: true,
      projectId: items.find((item) => item.projectId)?.projectId ?? null,
      sessions,
    };
  };
  /** A session's own: itself, as the place over its folder is. */
  const sessionReachable = (session: InstanceRow): Reachable => ({
    keys: [thingKey.session(session.id)],
    leavable: true,
    projectId: session.projectId ?? null,
    sessions: [session.id],
  });
  /**
   * Workspace `named`, followed to the one its work went on in: its clone,
   * or a host-scope delegate's folder as its session's place is that
   * folder's ({@link PlacesDeps.hostPlaceOf}), read on the host.
   */
  const workspacePlace = (named: WorkspaceRow, also?: Reachable): TreePlace => {
    const at = deps.openedIn(named);
    const own = workspaceReachable(at);
    const thing =
      at.id === named.id ? own : together(own, workspaceReachable(named));
    const host = deps.hostPlaceOf(at);
    const [item] = host ? deps.workItemsIn(at.id) : [];
    const session = item ? deps.instance(item.instanceId) : undefined;
    return {
      kind: "tree",
      id: host ?? at.id,
      said: workspaceLink(at.id, `workspace ${shortId(at.id)}`),
      ...(session ? { session } : {}),
      thing: also ? together(also, thing) : thing,
    };
  };
  /** The place over session `session`'s own folder, it outside a workspace. */
  const folderPlace = (session: InstanceRow, also?: Reachable): TreePlace => {
    const own = sessionReachable(session);
    return {
      kind: "tree",
      id: deps.placeIdOf(session),
      said: `the folder ${session.cwd} of session ${shortId(session.id)}`,
      session,
      thing: also ? together(also, own) : own,
    };
  };
  /** Session `session`'s place: its work item's workspace, else its own folder's. */
  const sessionPlace = (session: InstanceRow): TreePlace => {
    const own = deps.ownWorkspace(session);
    const [workspace] = own ? deps.workspacesNamed(own) : [];
    return workspace
      ? workspacePlace(workspace, sessionReachable(session))
      : folderPlace(session);
  };
  /** Why `named` names no tree to work in, in words. */
  const placeless = (named: string, why: string) =>
    problem(409, {
      code: "place-none",
      detail: `${named} names no place to read or run in: ${why}`,
    });
  /** Tree `id` (a place's or a design folder's), reached through `also` when an artifact named it. */
  const treePlace = (id: string, also?: Reachable) => {
    switch (workspaceIdKindOf(id)) {
      case "clone": {
        const [workspace] = deps.workspacesNamed(id);
        return workspace
          ? workspacePlace(workspace, also)
          : placeless(id, "the workspace is gone.");
      }
      case "place": {
        const session = deps.placeSession(id);
        return session
          ? folderPlace(session, also)
          : placeless(id, "no session works in that folder any more.");
      }
      case "design": {
        const row = deps.artifact(designArtifactOf(id));
        const thing = also ?? (row && artifactReachable(row));
        if (!thing) {
          return placeless(id, "its design is gone.");
        }
        const tree: TreePlace = {
          kind: "tree",
          id,
          said: `the design folder of ${row?.name ?? shortId(id)}`,
          thing,
        };
        return tree;
      }
      case undefined:
        return placeless(id, "it is no workspace's id.");
    }
  };
  /** Artifact `row`'s place: the tree it is drawn from. */
  const artifactPlace = (row: ArtifactRow) => {
    const tree =
      designOf(row)?.tree ??
      sheetOf(row)?.workspace ??
      servedOf(row)?.workspace;
    return tree
      ? treePlace(tree, artifactReachable(row))
      : placeless(
          `The ${row.kind} ${row.name}`,
          "it is drawn from no workspace; a design graph or a served preview is."
        );
  };
  /**
   * Everything `asked` may name for `caller`: by id, the workspaces, sessions
   * work items and artifacts its handle begins, and a place's or design
   * folder's whole id; by name, the artifacts it can name; by id or name,
   * every machine.
   */
  const candidates = (caller: InstanceRow, asked: string): Named[] => {
    const id = handleId(asked);
    const byPrefix: Named[] = isHandle(asked)
      ? [
          ...deps
            .workspacesNamed(id)
            .map((row): Named => ({ kind: "workspace", row })),
          ...deps
            .instancesByPrefix(id)
            .map((row): Named => ({ kind: "session", row })),
          ...deps
            .workItemsNamed(id)
            .map((row): Named => ({ kind: "item", row })),
        ]
      : [];
    const tree = workspaceIdKindOf(id);
    const artifacts = [
      ...new Map(
        [
          ...(isHandle(asked) ? deps.artifactsNamed(id) : []),
          ...deps.nameable(caller),
        ].map((row) => [row.id, row])
      ).values(),
    ];
    return [
      ...byPrefix,
      ...(tree === "place" || tree === "design"
        ? [{ kind: "tree", id } as const]
        : []),
      ...artifacts.map((row): Named => ({ kind: "artifact", row })),
      ...deps.machines().map((row): Named => ({ kind: "machine", row })),
    ];
  };
  /** What `named` stands for as a place ({@link Place}). */
  const placeOfNamed = (named: Named) => {
    switch (named.kind) {
      case "workspace":
        return workspacePlace(named.row);
      case "session":
        return sessionPlace(named.row);
      case "item": {
        const [workspace] = deps.workspacesNamed(named.row.workspaceId);
        return workspace
          ? workspacePlace(workspace)
          : placeless(
              `Work item ${named.row.title} (${shortId(named.row.id)})`,
              "its workspace is gone."
            );
      }
      case "artifact":
        return artifactPlace(named.row);
      case "tree":
        return treePlace(named.id);
      case "machine": {
        const machine: Place = {
          kind: "machine",
          machineId: named.row.machineId,
          said: `machine ${machineLabel(named.row.hostname)}`,
        };
        return machine;
      }
    }
  };
  /**
   * The place `asked` names for `caller` (this module's head), or its
   * refusal: a name that names none or several (handles.ts), or a thing
   * drawn from no tree.
   */
  const placeOf = (caller: InstanceRow, asked: string) => {
    let named: Named;
    try {
      named = byHandle(asked, candidates(caller, asked), NAMED_KEYS, "place");
    } catch (error) {
      return problem(404, {
        code: "place-unnamed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    return placeOfNamed(named);
  };
  /**
   * The place `asked` names for `caller` (its own, {@link sessionPlace},
   * when it names none), when `caller` reaches it with `right` (reach.ts);
   * refused otherwise, naming the place and who reaches it. A machine is
   * reached by any session: what it reads there is held to its project's
   * reach by the machine (agent inputs.ts `admit`).
   */
  const reachedPlace = (
    caller: InstanceRow,
    asked: string | undefined,
    right: ReachRight
  ) => {
    const place =
      asked === undefined ? sessionPlace(caller) : placeOf(caller, asked);
    if (!("kind" in place) || place.kind === "machine") {
      return place;
    }
    return deps.reach.reaches(caller, place.thing, right)
      ? place
      : problem(403, {
          code: "place-unreached",
          detail:
            right === "copy"
              ? reachWords.copyRefused(place.said, asked ?? place.id)
              : reachWords.seeRefused(place.said, asked ?? place.id),
        });
  };
  /** The session that works in `place` now, for a message to it: its workspace's newest item's, or the session whose folder it is. */
  const sessionAt = (place: TreePlace): InstanceRow | undefined => {
    if (place.session) {
      return place.session;
    }
    const [item] = deps.workItemsIn(place.id);
    return item ? deps.instance(item.instanceId) : undefined;
  };
  /**
   * The session `asked` reaches through the work it names, for a message
   * to it (handoff's `target`): a workspace's, a work item's or an
   * artifact's place's ({@link sessionAt}). None when it names a session or
   * a machine, or nothing one way: the caller's own session resolver reads
   * those in its own words.
   */
  const sessionNamed = (
    caller: InstanceRow,
    asked: string
  ): InstanceRow | undefined => {
    let named: Named;
    try {
      named = byHandle(asked, candidates(caller, asked), NAMED_KEYS, "place");
    } catch {
      return;
    }
    if (named.kind === "session" || named.kind === "machine") {
      return;
    }
    const place = placeOfNamed(named);
    return "kind" in place && place.kind === "tree"
      ? sessionAt(place)
      : undefined;
  };
  /** The thing a `cawco:` link or a mention chip in a carried message names, with its grant key; none for one that names no thing of a place. */
  const linked = (
    caller: InstanceRow | null,
    kind: string,
    id: string
  ): { key: string; thing: Reachable } | undefined => {
    const artifact = (artifactId: string | undefined) => {
      const row = artifactId ? deps.artifact(artifactId) : undefined;
      return row
        ? {
            key: thingKey.artifact(row.heldFor ?? row.id),
            thing: artifactReachable(row),
          }
        : undefined;
    };
    const session = (handle: string | undefined) => {
      if (!handle) {
        return;
      }
      const [row, ...more] = deps.instancesByPrefix(handleId(handle));
      if (!row || more.length > 0) {
        return;
      }
      const place = sessionPlace(row);
      return { key: thingKey.session(row.id), thing: place.thing };
    };
    /** A workspace or a work item by its id or handle: its workspace's place. */
    const work = (handle: string | undefined) => {
      if (!handle) {
        return;
      }
      const wanted = handleId(handle);
      const [workspace, ...others] = [
        ...deps.workspacesNamed(wanted),
        ...deps
          .workItemsNamed(wanted)
          .flatMap((item) => deps.workspacesNamed(item.workspaceId)),
      ];
      if (!workspace || others.some((one) => one.id !== workspace.id)) {
        return;
      }
      const place = workspacePlace(workspace);
      const [key = thingKey.workspace(place.id)] = place.thing.keys;
      return { key, thing: place.thing };
    };
    switch (kind) {
      case "workspace":
        return work(id);
      case "commit":
        return work(commitReference(id)?.place);
      case "file":
        return work(fileReference(id)?.place);
      case "artifact":
        return artifact(id);
      case "pin":
        return artifact(pinReference(id)?.artifact);
      case "change":
        return artifact(changeReference(id)?.artifact);
      case "decision":
        return artifact(decisionReference(id)?.artifact);
      case "session":
      case "plan":
        return session(id);
      case "step":
        return session(referenceParts(id, 2)?.[0]);
      case "chip": {
        // A chip names a session most often; else any thing with a place.
        const named = session(id);
        if (named || !caller) {
          return named;
        }
        const place = placeOf(caller, id);
        const key =
          "kind" in place && place.kind === "tree" && place.thing.keys[0];
        return key && "thing" in place
          ? { key, thing: place.thing }
          : undefined;
      }
      default:
        return;
    }
  };
  /**
   * The links and mention chips message `text` carries from `origin` to
   * session `receiver` (card passing-work#handed): each thing one names
   * that its sender sees (reach.ts; the person sees everything) is granted
   * to the receiver to see from now on, the sender its grantor (null: the
   * person). A link to something the sender does not reach grants nothing,
   * and one the receiver already sees writes no grant: a delegate's report
   * linking its own work to its parent would otherwise stand as a grant
   * that outlives the line it came from.
   */
  const handed = (origin: NeutralOrigin, receiver: string, text: string) => {
    const person = origin.kind === "human";
    const sender =
      origin.kind === "peer" && origin.fromSession
        ? deps.instance(origin.fromSession)
        : undefined;
    const to = deps.instance(receiver);
    if (!(person || sender) || sender?.id === receiver || !to) {
      return;
    }
    const named = [
      ...[...text.matchAll(LINK)].flatMap((match) => {
        const parsed = parseReference(match[0].slice(1, -1));
        return parsed ? [parsed] : [];
      }),
      ...[...text.matchAll(CHIP)].map((match) => ({
        kind: "chip",
        id: match[1] ?? "",
      })),
    ];
    const granted = new Set<string>();
    for (const { kind, id } of named) {
      const one = linked(sender ?? null, kind, id);
      if (
        !one ||
        granted.has(one.key) ||
        (sender && !deps.reach.reaches(sender, one.thing, "see")) ||
        deps.reach.reaches(to, one.thing, "see")
      ) {
        continue;
      }
      granted.add(one.key);
      deps.grants.grant({
        grantee: receiver,
        grantor: sender?.id ?? null,
        right: "see",
        thing: one.key,
      });
    }
  };

  /**
   * Session `session` alone as a message reaches it (reach.ts `message`):
   * its own key, with no workspace it works in, so a message grant names a
   * session and nothing else.
   */
  const sessionThing = (session: InstanceRow): Reachable => ({
    keys: [thingKey.session(session.id)],
    leavable: false,
    projectId: session.projectId ?? null,
    sessions: [session.id],
  });
  /** A machine, which no grant names: it is no one's work. */
  const machineUnreached = (said: string) =>
    problem(400, {
      code: "reach-machine",
      detail: reachWords.machine(said),
    });
  /** The session a message grant on `named` names: itself, or the one working where it names ({@link sessionNamed}). */
  const sessionGranted = (caller: InstanceRow, asked: string, named: Named) => {
    const session =
      named.kind === "session" ? named.row : sessionNamed(caller, asked);
    return session
      ? {
          key: thingKey.session(session.id),
          said: NAMED_KEYS.said({ kind: "session", row: session }),
          session,
          thing: sessionThing(session),
        }
      : problem(409, {
          code: "reach-no-session",
          detail: reachWords.noSession(NAMED_KEYS.said(named)),
        });
  };
  /** The work a see or copy grant on `named` names: a session's place, an artifact, or a tree's. */
  const workGranted = (named: Named) => {
    const said = NAMED_KEYS.said(named);
    if (named.kind === "session") {
      return {
        key: thingKey.session(named.row.id),
        said,
        thing: sessionPlace(named.row).thing,
      };
    }
    if (named.kind === "artifact") {
      return {
        key: thingKey.artifact(named.row.heldFor ?? named.row.id),
        said,
        thing: artifactReachable(named.row),
      };
    }
    const place = placeOfNamed(named);
    if (!("kind" in place)) {
      return place;
    }
    if (place.kind === "machine") {
      return machineUnreached(place.said);
    }
    const [key = thingKey.workspace(place.id)] = place.thing.keys;
    return { key, said: place.said, thing: place.thing };
  };
  /**
   * The thing `asked` names for a grant of `right` (reach-calls.ts), any
   * handle {@link placeOf} takes, with the key its grant is written under
   * and how a sentence names it: for see and copy, a session's place (its
   * workspace, or its folder), a workspace, a work item's workspace, an
   * artifact, a place's or a design folder's tree; for message, the
   * session it names or the one working where it names. A machine is no
   * one's work.
   */
  const thingNamed = (
    caller: InstanceRow,
    asked: string,
    right: ReachRight
  ) => {
    let named: Named;
    try {
      named = byHandle(asked, candidates(caller, asked), NAMED_KEYS, "place");
    } catch (error) {
      return problem(404, {
        code: "place-unnamed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    if (named.kind === "machine") {
      return machineUnreached(NAMED_KEYS.said(named));
    }
    return right === "message"
      ? sessionGranted(caller, asked, named)
      : workGranted(named);
  };
  /**
   * Whether `caller` sees the work of item `item` (its workspace's, and its
   * session's) or of session `session` (its place's), by reach.ts's rule.
   */
  const sees = (
    caller: InstanceRow,
    of: { item: WorkItemRow } | { session: InstanceRow }
  ): boolean => {
    if ("session" in of) {
      return !!deps.reach.reaches(
        caller,
        sessionPlace(of.session).thing,
        "see"
      );
    }
    const { item } = of;
    const own: Reachable = {
      keys: [thingKey.session(item.instanceId)],
      leavable: true,
      projectId: item.projectId ?? null,
      sessions: [item.instanceId],
    };
    const [workspace] = deps.workspacesNamed(item.workspaceId);
    const thing = workspace
      ? together(own, workspacePlace(workspace).thing)
      : own;
    return !!deps.reach.reaches(caller, thing, "see");
  };

  /**
   * Where a chip of workspace `id` opens (dashboard reference-things.svelte.ts),
   * whatever tree the id names: a clone's newest work item; one no item
   * worked in, the session a place's stage clone serves, else the machine
   * it is on; a place, the session working in its folder; a design folder,
   * its artifact. Undefined when the hub holds nothing by it.
   */
  const opensOf = (
    id: string
  ):
    | { item: WorkItemRow }
    | { session: InstanceRow }
    | { artifact: ArtifactRow }
    | { machine: string }
    | undefined => {
    const session = (place: string | null | undefined) => {
      const row = place ? deps.placeSession(place) : undefined;
      return row ? { session: row } : undefined;
    };
    switch (workspaceIdKindOf(id)) {
      case "clone": {
        const row = deps.workspacesNamed(id).find((one) => one.id === id);
        if (!row) {
          return;
        }
        const [item] = deps.workItemsIn(row.id);
        return item
          ? { item }
          : (session(row.stageFor) ?? { machine: row.machineId });
      }
      case "place":
        return session(id);
      case "design": {
        const artifact = deps.artifact(designArtifactOf(id));
        return artifact ? { artifact } : undefined;
      }
      case undefined:
        return;
    }
  };

  return {
    handed,
    opensOf,
    placeOf,
    reachedPlace,
    sees,
    sessionNamed,
    sessionPlace,
    sessionThing,
    thingNamed,
  };
};

export type Places = ReturnType<typeof createPlaces>;
