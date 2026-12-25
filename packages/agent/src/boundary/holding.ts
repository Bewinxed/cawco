/**
 * What holds a workspace's boundary open: its live work items, attached
 * sessions and running commands, and when it was last held.
 */

import { join } from "node:path";
import { isGone } from "@cawco/core/absent";
import { QUIET_MS } from "@cawco/core/bounded";
import { commandLines } from "@cawco/core/process-identity";
import { workspaceIdKindOf } from "@cawco/core/workspace-id";
import type { HeldProc } from "../keepers";
import { inView, overlaySync, ownFolderSync } from "../layer";
import { sessionOfProc } from "../proc-id";
import { launchedHook } from "./launched-hook";
import { executors } from "./processes";
import {
  closeUnderWay,
  isStarting,
  startUnderWay,
  stateDir,
  withClose,
} from "./state";

/**
 * When each workspace's boundary was last ensured or seen held
 * ({@link liveWhy}): its quiet time counts from there. One first seen by this
 * agent counts from that look, so a restart gives every boundary its full
 * quiet time again.
 */
const liveAt = new Map<string, number>();

/** Workspace `id`'s boundary was ensured or seen held at `at` ({@link liveAt}). */
export const sawHeld = (id: string, at: number): void => {
  liveAt.set(id, at);
};

/** When workspace `id`'s boundary was last ensured or seen held, if this agent has seen it. */
export const heldSince = (id: string): number | undefined => liveAt.get(id);

/** Workspace `id`'s boundary is closed: nothing counts its quiet time now. */
export const forgetHeld = (id: string): void => {
  liveAt.delete(id);
};

/**
 * Runs an archive's close of workspace `id` (`close`) as one step against its
 * starts: after the start under way, if any, has ended and the close before
 * it has finished, and with an ensure arriving meanwhile waiting until it is
 * done (ensure.ts `ensureNow`). A start the close did not wait for would run on
 * with its generation's dir, FIFO and state dir taken from under it, or start
 * a boundary the close has already passed.
 */
export const closedWhile = <T>(
  id: string,
  close: () => Promise<T>
): Promise<T> => {
  const before = [startUnderWay(id), closeUnderWay(id)];
  const work = Promise.allSettled(before).then(close);
  const held = work.then(
    () => undefined,
    () => undefined
  );
  return withClose(id, held, work);
};

/**
 * What the agent knows holds a workspace that this module cannot read for
 * itself, handed in by the daemon (looks.ts `watchQuietBoundaries`).
 */
export interface BoundaryHolders {
  /** The workspaces whose port a preview this agent serves names (preview.ts `servingPreviews`). */
  readonly previews: () => Iterable<string>;
  /** The workspaces a carried session's commands run in (session.ts `boundedWorkspaces`), whatever its harness. */
  readonly sessions: () => Iterable<string>;
}

/**
 * The workspaces with a live work item on this machine, as the hub said on
 * its last answer to a beat (`HeartbeatAckPayload.liveWorkspaces`); none yet
 * until it has said, and nothing closes until then.
 */
let hubLive: ReadonlySet<string> | undefined;

/** What {@link hubLive} holds now. */
export const hubLiveNow = (): ReadonlySet<string> | undefined => hubLive;

/** Takes the hub's list of workspaces with a live work item ({@link hubLive}). */
export const liveWorkItems = (ids: readonly string[]): void => {
  hubLive = new Set(ids);
};

/** What the processes here show, read once for every workspace a look covers. */
export interface Commands {
  /** The scripts of the boundary hook each held session's process was launched with, by its pid ({@link launchedHook}). */
  readonly hooks: ReadonlyMap<number, readonly string[]>;
  /** Every process's command line. */
  readonly lines: readonly { command: string; pid: number }[];
}

/** What {@link liveWhy} reads, once for every workspace a look covers. */
export interface LiveFacts {
  /**
   * Every process's command line, read once for the look and only once a
   * workspace's use turns on it: a command on its way in, or a session in a
   * place (a person's own folder), known by the hook it was launched with. A
   * look whose every workspace has a session attached, a live work item or
   * a preview reads no process.
   */
  readonly commands: () => Promise<Commands>;
  readonly hub: ReadonlySet<string>;
  readonly previews: ReadonlySet<string>;
  /** Every live process a keeper holds. */
  readonly procs: readonly HeldProc[];
  readonly sessions: ReadonlySet<string>;
}

/** What {@link attachedIn} reads of the processes for a workspace that is no place: nothing. */
const NO_COMMANDS: Commands = { hooks: new Map(), lines: [] };

/** Whether `proc` is a live session's own process. */
const isSession = (proc: HeldProc): boolean =>
  proc.alive && sessionOfProc(proc.procId) !== undefined;

/** The scripts of the hook process `pid` was launched with; none for one that has ended, or whose hook can't be read. */
const hooksOf = async (pid: number): Promise<readonly string[]> => {
  try {
    const hook = await launchedHook(pid);
    return typeof hook === "object" ? hook.names : [];
  } catch (error) {
    if (isGone(error)) {
      return [];
    }
    throw error;
  }
};

/** {@link Commands} as they stand now, `procs` being what the keepers hold. */
export const commandsNow = async (
  procs: readonly HeldProc[]
): Promise<Commands> => {
  const [lines, hooks] = await Promise.all([
    commandLines(),
    Promise.all(
      procs
        .filter(isSession)
        .map(async ({ pid }) => [pid, await hooksOf(pid)] as const)
    ),
  ]);
  return { hooks: new Map(hooks), lines };
};

/**
 * Whether a session's process a keeper holds may run a command in workspace
 * `id`, whose folder is `path`: a Claude Code or pi process started in its
 * copy (every session there runs in its boundary), one in its view's mount
 * namespace for a Linux view (layer.ts `inView`), or, for a place (a
 * person's own folder, where the person's own sessions run on the
 * host), one launched with the place's hook. A sleeping session has no
 * process. Read off the keepers, so it holds for a CLI this agent has not
 * adopted yet.
 */
export const attachedIn = (
  id: string,
  path: string,
  procs: readonly HeldProc[],
  commands: Commands
): boolean => attachedProcs(id, path, procs, commands).length > 0;

/** The session processes {@link attachedIn} counts in workspace `id`. */
export const attachedProcs = (
  id: string,
  path: string,
  procs: readonly HeldProc[],
  commands: Commands
): HeldProc[] => {
  const hook = join(stateDir(id), "hook");
  return procs.filter((proc) => {
    if (!isSession(proc)) {
      return false;
    }
    switch (workspaceIdKindOf(id)) {
      case "place":
        return commands.hooks.get(proc.pid)?.includes(hook) ?? false;
      // No session runs in a design folder: its stage alone does.
      case "design":
      case undefined:
        return false;
      case "clone":
        break;
    }
    // A Linux view's path is the person's folder, where their own sessions
    // and every other view's run too: its sessions are those in its view.
    if (overlaySync(id)) {
      return inView(id, proc.pid);
    }
    // A path that is no folder of the workspace's own names the person's
    // (a view whose layer is gone, or one never made): nothing is in it.
    return (
      ownFolderSync(id, path) &&
      proc.cwd !== undefined &&
      (proc.cwd === path || proc.cwd.startsWith(`${path}/`))
    );
  });
};

/** Whether a session's process is attached in workspace `id` or a command is on its way into it: the start's own test, before the hub or the sessions are heard (control.ts `rearmHooks`). */
export const inUse = (
  id: string,
  path: string,
  procs: readonly HeldProc[],
  commands: Commands
): boolean =>
  attachedIn(id, path, procs, commands) ||
  executors(commands.lines, id).length > 0;

/**
 * Why workspace `id`'s boundary must run now, in words; nothing when nothing
 * holds it. THE list of what holds a boundary:
 *
 *  - it is starting;
 *  - a session that may run a command there is attached: carried by this
 *    agent with its commands bounded there, or its process held by a keeper
 *    ({@link attachedIn}); a session asleep is not;
 *  - a work item there is live, as the hub says;
 *  - a preview this agent serves names a port in it;
 *  - a command is on its way in or running ({@link executors}).
 */
export const liveWhy = async (
  id: string,
  path: string,
  facts: LiveFacts
): Promise<string | undefined> => {
  if (isStarting(id)) {
    return "its boundary is starting";
  }
  if (
    facts.sessions.has(id) ||
    attachedIn(
      id,
      path,
      facts.procs,
      workspaceIdKindOf(id) === "place" ? await facts.commands() : NO_COMMANDS
    )
  ) {
    return "a session there is attached";
  }
  if (facts.hub.has(id)) {
    return "a work item there is live";
  }
  if (facts.previews.has(id)) {
    return "a preview shows a server in it";
  }
  if (executors((await facts.commands()).lines, id).length > 0) {
    return "a command runs in it";
  }
};

/**
 * Whether workspace `id`'s boundary was ensured or seen held within the
 * fleet's one quiet spell (core bounded.ts `QUIET_MS`): what holds a
 * boundary is said again each beat (the hub names a live or landing item's
 * workspace in its answer to each, `HeartbeatAckPayload.liveWorkspaces`),
 * so one nothing has held for a quiet spell closes (looks.ts
 * `closeQuietly`). A closed one costs its next command one sandbox start,
 * waited on while its host writes or works.
 */
export const recentlyHeld = (id: string): boolean =>
  Date.now() - (liveAt.get(id) ?? 0) < QUIET_MS;
