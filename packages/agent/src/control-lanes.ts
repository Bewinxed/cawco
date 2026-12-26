/**
 * The lanes machine-scoped controls wait in (session.ts `dispatch`): one
 * queue per key, each control declared with the lane it takes
 * (`SessionSupervisor.declareControl`), so no ladder names them apart.
 */

import type {
  ControlArgs,
  ControlName,
  ControlResult,
} from "@cawco/core/control-table";

/** A control as its lane reads it: the hub's request id, and its own arguments. */
interface LaneAsk<K extends ControlName> {
  args: ControlArgs<K>;
  requestId: string;
}

/** The queue key control `K` waits in; `undefined` for the default (`machine:<method>`). */
export type ControlLane<K extends ControlName> = (
  control: LaneAsk<K>
) => string | undefined;

/** What control `K`'s handler answers, now or once it has run. */
export type ControlAnswer<K extends ControlName> =
  ControlResult<K> | Promise<ControlResult<K>>;

/**
 * A machine-scoped control as declared: what it runs, called with its own
 * arguments, and its lane. A `read` is one the hub may let go
 * (`CONTROL_ABANDON`), handed a signal that aborts then.
 */
export type MachineControl<K extends ControlName> =
  | {
      call: (...args: ControlArgs<K>) => ControlAnswer<K>;
      lane?: ControlLane<K>;
    }
  | {
      lane: ControlLane<K>;
      read: (signal: AbortSignal, ...args: ControlArgs<K>) => ControlAnswer<K>;
    };

/**
 * A sign-in's completion, each ask in a lane of its own: with no code it
 * waits up to a minute on the person, and neither a code pasted meanwhile,
 * nor the page asking again after a reload, nor another account's sign-in
 * waits behind it.
 */
export const signinWaitLane: ControlLane<
  "completeAccountLogin" | "completeCodexLogin" | "completeProviderLogin"
> = (control) => `signin-wait:${control.requestId}`;

/** The lanes of the controls a harness owns (harness.ts `machineControls`), for those that take one. */
export const HARNESS_LANES: { [K in ControlName]?: ControlLane<K> } = {
  completeAccountLogin: signinWaitLane,
};

/** The machine-scoped controls declared, each under its own name. */
export type MachineControls = { [K in ControlName]?: MachineControl<K> };

/** An image generation with a request id runs in a lane of its own: a slow one blocks no machine busy probe and no other control. */
export const imageLane: ControlLane<"generateImage"> = (control) =>
  control.requestId ? `image:${control.requestId}` : undefined;

/**
 * A command the hub runs (a landing's git, up to an hour):
 * commands in one directory run one after another, and nothing else waits
 * for them.
 */
export const commandLane: ControlLane<"runCommand"> = (control) =>
  `command:${control.args[0]}`;

/**
 * A move's steps (each naming its job as `args[0].jobId`) queue per job:
 * two jobs never wait on each other, and
 * a hub asking again for a step in flight waits on that one run.
 */
export const moveLane: ControlLane<
  "movePrepare" | "moveSnapshot" | "moveClone" | "moveLfs"
> = (control) => `move:${control.args[0].jobId}`;

/**
 * A move of a project's folder (folder-move.ts): its steps one after another
 * in its job's own lane, never behind another job's hours-long copy; a read
 * in a lane of its own; a Drop beside its job's lane, so it stops a copy in
 * flight rather than waiting for its end.
 */
export const folderMoveLane: ControlLane<
  | "folderMoveRename"
  | "folderMoveCopy"
  | "folderMovePlace"
  | "folderMoveRemove"
  | "folderSessionsCarry"
> = (control) => `folder-move:${control.args[0].jobId}`;
export const folderMoveDropLane: ControlLane<"folderMoveDrop"> = (control) =>
  `folder-move-drop:${control.args[0].jobId}`;
export const folderMoveReadLane: ControlLane<"folderMoveRead"> = (control) =>
  `folder-move-read:${control.requestId}`;

/**
 * A design graph's build, its files' read and its removal, one after another
 * for one design and never behind another's: a look that finds a build
 * standing answers at once whatever else the machine builds, which the
 * daemon bounds by memory (stage.ts `buildRoom`). A build's stories are
 * read in a lane of their own ({@link stageBuildAskLane}).
 */
export const stageBuildLane: ControlLane<
  "stageBuildDrop" | "stageBuildFiles"
> = (control) => `stage-build:${control.args[1].artifact}`;

/**
 * A design graph's build in its design's lane ({@link stageBuildLane}). A
 * read of its stories, which draws them, the walk that finds which are
 * steady, and a `quiet` build, which waits its turn in the machine's line,
 * each go beside it, so the next build never waits on one.
 */
export const stageBuildAskLane: ControlLane<"stageBuild"> = (control) => {
  const [, { artifact, quiet, read, steady }] = control.args;
  if (steady) {
    return `stage-build-steady:${artifact}`;
  }
  if (read) {
    return `stage-build-read:${artifact}`;
  }
  return `${quiet ? "stage-build-quiet" : "stage-build"}:${artifact}`;
};

/**
 * What one workspace's stage is asked (`what`), one after another there and
 * never behind another workspace's: a stage's cold start takes seconds.
 */
export const stageLane =
  (
    what: string
  ): ControlLane<
    | "stageComponents"
    | "stageDesign"
    | "stageEnsure"
    | "stageServe"
    | "stageTune"
    | "stageWrite"
  > =>
  (control) =>
    `stage-${what}:${control.args[0].id}`;

/** The lane of workspace `id`'s cut and its end. */
export const workspaceLaneOf = (id: string): string => `workspace:${id}`;

/** A late create must finish before its discard; different workspace ids do not queue together. */
export const workspaceCreateLane: ControlLane<"workspaceCreate"> = (control) =>
  workspaceLaneOf(control.args[1]);

/** A workspace's other controls, in its create's lane, by the workspace its first argument names. */
export const workspaceLane: ControlLane<
  | "workspaceArchive"
  | "workspaceDiscard"
  | "workspacePutAway"
  | "workspaceOutputs"
  | "hostOutputs"
  | "outputRead"
  | "outputsCarry"
  | "hostScratchRemove"
  | "workspaceWorkEnd"
  | "workspaceBundle"
  | "workspaceAt"
> = (control) => workspaceLaneOf(control.args[0].id);
