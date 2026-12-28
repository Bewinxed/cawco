import { humanSize } from "@cawco/core/attachments";
import type { CommandResult } from "@cawco/core/commands/controls";
import { fenced } from "@cawco/core/fence";
import type { CheckoutMove, LandsMode } from "@cawco/core/injected";
import type { InstanceRow } from "@cawco/core/protocol";
import { referenceHref } from "@cawco/core/references";
import { ORIGIN_AS_SET, SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { knowsNotControl } from "@cawco/core/session/controls";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortId, shortSha } from "@cawco/core/short-id";
import { hubParentOf } from "@cawco/core/triggers";
import { mockChangeLines } from "@cawco/core/ui-mocks-record";
import type { WaitWords } from "@cawco/core/words/delegate-waits";
import { folderConflictWords } from "@cawco/core/words/folder-conflict";
import { uiMocksWords } from "@cawco/core/words/ui-mocks";
import { workWords } from "@cawco/core/words/work";
import {
  CONTROL_WORKSPACE_LAND,
  OUTPUTS_DIR,
  type OutputListed,
  type OutputsListed,
} from "@cawco/core/workspace/controls";
import { Effect, Result } from "effect";
import type { CommitMakers } from "./commit-makers";
import type { DbShape } from "./db";
import type { WorkItemRow, WorkspaceRow } from "./db/project-work";
import type {
  AcceptanceStatement,
  LandingPhase,
  LandingPush,
  WorkItemSubmission,
  WorkLanding,
} from "./db/stored-types";
import {
  type KeptOnCommit,
  keptBothLog,
  keptOnCommits,
} from "./kept-both-tasks";
import {
  type BranchOutcome,
  branchPushCheck,
  failedWith,
  type LandingTurn,
  land,
  landingQueue,
  pushBranch,
  type Refusal,
  reportedCommits,
  reportedDiffstat,
  reportedRange,
} from "./landing";
import { type CutOff, cutOffBy } from "./machine-answers";
import { machineName } from "./machine-name";
import { CommandStopped, WouldWait } from "./machine-pause";
import { madeRefusal } from "./made-refusal";
import {
  type FolderTaken,
  folderFreeBytes,
  folderRefuses,
  storedProjectRoot,
  takeFolderFiles,
} from "./project-folder";
import { isProblem } from "./refusal";
import type { MocksTaken, MocksTree } from "./ui-mocks";
import { LIVE } from "./work-item-state";
import type { Workspaces, WorkspacesDeps } from "./workspaces";
import {
  brokenNames,
  FIND_LISTED,
  isFolderOverlay,
  isHostFolder,
  landingBranch,
  OutputsWait,
  outputsFolder,
  refOf,
  SCRATCH_OUTPUTS,
  SCRATCH_OUTPUTS_LIST,
  scratchOutputsOf,
} from "./workspaces";
import type { Writes } from "./writes";

/** What an item's landing waits for, its chip's words and the whole of it, and since when (epoch ms). */
export type LandingWait = WaitWords & { since: number };

/** The line a parent's report carries about the item behind it. */
export const reportLine = (item: WorkItemRow): string =>
  LIVE.has(item.state)
    ? `\n\n[Work item ${shortId(item.id)} is ${item.state} in workspace ${shortId(item.workspaceId)}.]`
    : `\n\n[Work item ${shortId(item.id)} is ${item.state} in workspace ${shortId(item.workspaceId)}. A handoff to it continues this same session.]`;
/** Lines of diffstat a report keeps: the last, its summary, always among them. */
const DIFFSTAT_LINES = 40;
/** A full commit id, as a machine names one: never an option or a ref. */
const COMMIT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/u;
/** A git tree's name, as `git rev-parse <commit>^{tree}` prints it. */
const TREE_SHA = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u;
/**
 * The shell that says of each output whether it is missing, a link, or a
 * file of some size. A folder is said file by file, so a link inside it is
 * refused and each file meets the size limit; a folder with no files in it
 * is missing.
 */
const outputProbe = (path: string): string =>
  `p=${shellQuote(path)}; if [ -L "$p" ]; then echo "link 0 $p"; elif [ -d "$p" ]; then find "$p" ${FIND_LISTED} | LC_ALL=C sort | while IFS= read -r f; do if [ -L "$f" ]; then echo "link 0 $f"; else echo "file $(wc -c < "$f" | tr -d ' ') $f"; fi; done; ${brokenNames("file", '"$p"')}; [ -n "$(find "$p" -type f | head -n 1)" ] || echo "missing 0 $p"; elif [ ! -f "$p" ]; then echo "missing 0 $p"; else echo "file $(wc -c < "$p" | tr -d ' ') $p"; fi`;
// @limit external: Linux's MAX_ARG_STRLEN, 131,072 bytes for one argument (32 pages, include/uapi/linux/binfmts.h)
const MAX_ARG_STRLEN = 131_072;
/** The longest one probe command runs: half the OS's limit on one argument. */
// @limit external: half of Linux's MAX_ARG_STRLEN, 131,072 bytes for one argument (32 pages, include/uapi/linux/binfmts.h)
const PROBE_COMMAND_LIMIT = MAX_ARG_STRLEN / 2;
/**
 * The probe of {@link outputProbe} for every output, in as few commands as
 * stay under {@link PROBE_COMMAND_LIMIT}, so any number of outputs works
 * under the OS's argument limit.
 */
const outputsProbes = (outputs: string[]): string[] => {
  const commands: string[] = [];
  let batch: string[] = [];
  let length = 0;
  for (const path of outputs) {
    const probe = outputProbe(path);
    if (batch.length > 0 && length + probe.length > PROBE_COMMAND_LIMIT) {
      commands.push(batch.join("; "));
      batch = [];
      length = 0;
    }
    batch.push(probe);
    length += probe.length + 2;
  }
  if (batch.length > 0) {
    commands.push(batch.join("; "));
  }
  return commands;
};
/**
 * An item's outputs as they stand ({@link createLandingRun} `outputsNow`):
 * the declared ones, by path from the workspace's root, with those found
 * nowhere; and what is in `$TMPDIR/outputs/`, by path under it.
 */
interface OutputsNow {
  declared: OutputListed[];
  missing: string[];
  /** The folders in `$TMPDIR/outputs/` that a tool makes again, left out of `scratch`: a host-scope workspace's, whose machine tells them. */
  remade: string[];
  scratch: OutputListed[];
}
/** Whether `listed` holds a file at `path`, or under it as a folder. */
const holdsAt = (listed: readonly OutputListed[], path: string): boolean =>
  listed.some(
    (one) => !one.link && (one.path === path || one.path.startsWith(`${path}/`))
  );
/** The paths of the links in `listed`. */
const linksIn = (listed: readonly OutputListed[]): string[] =>
  listed.filter((one) => one.link).map((one) => one.path);
/** What is wrong with the outputs themselves, a sentence each: one found nowhere, a link, or a file in `$TMPDIR/outputs/` at the path of a declared one's, since both land there. */
const outputsSaid = ({ declared, missing, scratch }: OutputsNow): string[] => {
  const taken = new Set(declared.map((one) => one.path));
  const twins = scratch
    .filter((one) => taken.has(one.path))
    .map((one) => one.path);
  const links = linksIn(declared);
  const scratchLinks = linksIn(scratch);
  return [
    ...(missing.length > 0
      ? [
          `These outputs are nowhere: ${missing.join(", ")}; write each at its path from the workspace's root, or at that path under ${SCRATCH_OUTPUTS}.`,
        ]
      : []),
    ...(links.length > 0
      ? [
          `These outputs are links, and the hub copies files: ${links.join(", ")}. Write the file itself at that path.`,
        ]
      : []),
    ...(scratchLinks.length > 0
      ? [
          `These files in ${SCRATCH_OUTPUTS} are links, and the hub copies files: ${scratchLinks.join(", ")}. Write the file itself there.`,
        ]
      : []),
    ...(twins.length > 0
      ? [
          `These files in ${SCRATCH_OUTPUTS} would land where your declared outputs of the same path land: ${twins.join(", ")}. Rename one.`,
        ]
      : []),
  ];
};
/** Where a workspace's checkout is: HEAD, and the tree it holds. */
interface CheckoutHead {
  commit: string;
  tree: string;
}
/**
 * The landing line of an item that landed on its base: where, whether its
 * turn rebased again, and each time it stepped out of its turn.
 */
const landedLine = (
  base: string,
  landed: { rebased: boolean; sha: string },
  steps: string[]
): string => {
  const after = landed.rebased
    ? `${base} had moved by its turn, so it rebased again`
    : `${base} had not moved by its turn`;
  const stepped =
    steps.length > 0
      ? `; it stepped out of its turn ${steps.length === 1 ? "once" : `${steps.length} times`}, the last time because ${steps.at(-1)}`
      : "";
  return `${workWords.landedOn(base)} at ${shortSha(landed.sha)}, rebased on top of ${base}; ${after}${stepped}.`;
};
/** The statement of `line` among an attempt's (`finish_item`'s `acceptance`), matched as the task writes it, any case and spacing; undefined when it stated none. */
export const statementOf = <T extends Pick<AcceptanceStatement, "line">>(
  stated: readonly T[] | null | undefined,
  line: string
): T | undefined => {
  const key = (text: string) => text.trim().replace(/\s+/gu, " ").toLowerCase();
  return stated?.find((one) => key(one.line) === key(line));
};

/** A statement's word for whether its criterion is met. */
export const metWord = (met: AcceptanceStatement["met"]): string => {
  if (met === "not shown yet") {
    return "Not shown yet";
  }
  return met ? "Met" : "Unmet";
};

/** What an attempt stated of its task's acceptance criteria, one line each; nothing when it stated none. */
export const acceptanceBlock = (
  stated: WorkItemSubmission["acceptance"]
): string =>
  stated?.length
    ? `\n\nAcceptance:\n${stated.map((one) => `- ${metWord(one.met)}: ${one.line} (${one.evidence})`).join("\n")}`
    : "";

/** The findings, numbered; nothing when there are none. */
export const findingsBlock = (
  findings: WorkItemSubmission["findings"]
): string =>
  findings?.length
    ? `\n\nFindings:\n${findings.map((finding, index) => `${index + 1}. ${finding.title}: ${finding.detail}`).join("\n")}`
    : "";
/** Whether `later` says all `earlier` did: its report holds that one's words, and its findings each of that one's. */
const saysAll = (
  later: WorkItemSubmission,
  earlier: WorkItemSubmission
): boolean =>
  later.summary.includes(earlier.summary.trim()) &&
  (earlier.findings ?? []).every((finding) =>
    later.findings?.some((one) => Bun.deepEquals(one, finding))
  );

/** Those of `earlier`, an item's finish_items oldest first, that no later one (`last` among them) says all of. */
const unrepeated = (
  earlier: readonly WorkItemSubmission[],
  last?: WorkItemSubmission
): WorkItemSubmission[] =>
  earlier.filter(
    (one, index) =>
      ![...earlier.slice(index + 1), ...(last ? [last] : [])].some((later) =>
        saysAll(later, one)
      )
  );

/**
 * What an item's session handed in with the finish_items `earlier` that did
 * not go through, each whole, for whoever judges or reads its work (its
 * parent's report, its acceptance check): a delegate that finishes again
 * often says "as in my previous report", and neither saw that one. One a
 * later finish says all of is left out ({@link unrepeated}).
 */
export const earlierBlock = (
  earlier: readonly WorkItemSubmission[],
  last?: WorkItemSubmission
): string =>
  unrepeated(earlier, last)
    .map(
      (one) =>
        `\n\n---\n\n${workWords.handedInEarlier}: ${one.headline}\n\n${one.summary}${one.blocked ? `\n\nBlocked: ${one.blocked.command}${fenced(one.blocked.error)}` : ""}${acceptanceBlock(one.acceptance)}${findingsBlock(one.findings)}`
    )
    .join("");
/**
 * What landing a finished item came to: done (with the pull request it
 * opened or found, landing `pr`), back to its session, or refused.
 */
type Landed =
  | {
      kind: "done";
      line: string;
      /** The story files it changed, as a list names them (ui-mocks.ts `changed`); none when it changed none. */
      mocks?: string[];
      /** Its machine's answer that `line` says, for a folder's (core `WorkspaceLanded`). */
      answer?: string;
      /** What it put where, when it pushed (the item's `landed`). */
      landed?: WorkLanding;
      prUrl?: string;
      /** Work its item's row has no field for: files it wrote into a folder, or a repository with no remote to land on. */
      wrote?: true;
    }
  | { kind: "refused"; line: string; prUrl?: string }
  /** `about`: the paths it is sent back for. `answer`: its machine's answer that says why, for a folder's (core `WorkspaceLanded`). */
  | { kind: "retry"; text: string; about?: string[]; answer?: string }
  | { kind: "stopped"; text: string };
/**
 * What a landing that went writes on its item: what it put where and the
 * pull request it opened. A follow-up with nothing new to land keeps what
 * the item landed before.
 */
const landedFields = (
  landing: Landed
): { landed?: WorkLanding; prUrl?: string } =>
  landing.kind === "done"
    ? {
        ...(landing.landed ? { landed: landing.landed } : {}),
        ...(landing.prUrl ? { prUrl: landing.prUrl } : {}),
      }
    : {};
/**
 * Whether `item`'s report owes what it made: one a session or the
 * dispatcher asked work of does. A check's verifier hands in its verdict, a
 * routine's run its answer, and a trigger's session with no task its
 * conclusion, each kept where the hub reads it.
 */
const owesMade = (item: WorkItemRow): boolean => {
  const parent = hubParentOf(item.parentInstanceId);
  return (
    parent === undefined || (parent.kind === "thing" && item.taskId !== null)
  );
};
/** `item`'s row as `landing` leaves it, before it is written: what landed now, or in an earlier round. */
const asLanded = (item: WorkItemRow, landing: Landed): WorkItemRow => {
  const { landed, prUrl } = landedFields(landing);
  return {
    ...item,
    ...(landed ? { landedOnto: landed.onto, landedSha: landed.sha } : {}),
    ...(prUrl ? { prUrl } : {}),
  };
};
/** A landing its item's stop ended before it pushed (landing.ts `Stopped`): nothing landed, nothing reported. */
const stoppedLanding = (item: WorkItemRow): Landed => ({
  kind: "stopped",
  text: `${item.title} was stopped while it landed; nothing was landed or reported.`,
});
/** The letters `git status --porcelain` opens a line with. */
const STATUS_LETTERS = /^\S+\s+/u;
/** The paths `git status --porcelain` lists, each after its two letters and a space. */
const changedPaths = (files: string): string[] =>
  files.split("\n").map((line) => line.trim().replace(STATUS_LETTERS, ""));
/** The text that hands uncommitted work back to the session, for a landing that takes only commits. */
const dirtyText = (files: string, where: string): string =>
  `Not landed: the workspace has changes that are not committed, new files included. The hub lands only commits, so landing now could leave ${where} without them. Commit them, delete them, or move scratch to $TMPDIR, then call finish_item again.${fenced(files)}`;
/**
 * A refused landing's line, its first sentence what failed: the step git was
 * on, from which machine, and a branch that moved before every push, or a
 * push the boundary cut off, when the state after it says so. Then git's
 * words, and where the commits are.
 */
const refusedLine = (
  refusal: Refusal,
  landing: { head: "Not landed" | "Not pushed"; target: string },
  workspace: WorkspaceRow,
  machine: string
): string => {
  const { head, target } = landing;
  const step: Record<Refusal["step"], string> = {
    fetch: `the fetch of origin/${workspace.base}`,
    rebase: `the rebase onto origin/${workspace.base}`,
    "push check": `the push check (git push --dry-run to ${target})`,
    push: `the push to ${target}`,
    read: "reading the workspace's git",
  };
  let said = `${step[refusal.step]} on ${machine} failed`;
  if (refusal.cause === "taken") {
    said = `${target} on origin was moved by someone other than the hub, so it was not replaced`;
  } else if (refusal.cause === "race") {
    said = `${target} moved on origin before each of the hub's ${refusal.tries} pushes, so every one was turned down as behind it`;
  } else if (refusal.cause === "cut-off") {
    said = `${step.push} was cut off, and ${target} does not hold the commits`;
  } else if (refusal.step === "push check") {
    said = `${step["push check"]} from ${machine} was refused`;
  } else if (refusal.step === "push") {
    said = `${step.push} was refused`;
  }
  return `${head}: ${said}.${fenced(refusal.detail)}\nThe commits are on branch ${workspace.branch} in workspace ${shortId(workspace.id)}.`;
};
/**
 * Why a finished item fails, when it does: the
 * landing's line (its first sentence the step that failed), or, once it
 * landed, the line on the outputs that did not arrive.
 */
const failureOf = (
  landing: Exclude<Landed, { kind: "retry" | "stopped" }>,
  collected: { ok: boolean; line: string }
): string | undefined => {
  if (landing.kind !== "done") {
    return landing.line;
  }
  return collected.ok ? undefined : collected.line.trim();
};
/**
 * A finished item's report to its parent: what it said it did (its own
 * report, quoting what it ran), how it landed and its outputs, then `tail`
 * (commits, diffstat, findings). A failure leads it, so the parent reads why
 * before what.
 */
const finishedReport = (
  summary: string,
  landing: Exclude<Landed, { kind: "retry" | "stopped" }>,
  collected: { ok: boolean; line: string },
  tail: string
): string => {
  const failure = failureOf(landing, collected);
  if (!failure) {
    return `${summary}\n\n${landing.line}${collected.line}${tail}`;
  }
  const landed =
    landing.kind === "done" ? `\n\n${landing.line}` : collected.line;
  return `${failure}\n\n${summary}${landed}${tail}`;
};
/**
 * What `finish_item` answers once a landing ended its item: done, or failed
 * because it could not land or its outputs did not arrive. `held` is the
 * words on a group's held report.
 */
const landedText = (
  landing: Exclude<Landed, { kind: "retry" | "stopped" }>,
  collected: { ok: boolean; line: string },
  held: string
): { done: boolean; text: string } => {
  if (landing.kind !== "done") {
    return {
      done: false,
      text: `The work could not land. ${landing.line}${collected.line}\n\nThe item has failed and your parent has the details. End your turn.`,
    };
  }
  return collected.ok
    ? {
        done: true,
        text: `${landing.line}${collected.line}\n\nThe item is done${held}. End your turn.`,
      }
    : {
        done: false,
        text: `${landing.line} But the outputs did not arrive.${collected.line}\n\nThe item has failed and your parent has the details. End your turn.`,
      };
};
/** A push to an item's own branch that did not happen, as its landing. */
const unpushed = (
  pushed: Exclude<BranchOutcome, { kind: "pushed" | "stopped" }>,
  workspace: WorkspaceRow,
  branch: string,
  lands: LandsMode,
  machine: string
): Landed => {
  switch (pushed.kind) {
    case "dirty":
      return {
        kind: "retry",
        about: changedPaths(pushed.files),
        text: dirtyText(pushed.files, branch),
      };
    case "nothing":
      return {
        kind: "done",
        line: `Nothing to push: ${workspace.base} already holds every commit in this workspace${lands === "pr" ? ", so no pull request was opened" : ""}.`,
      };
    case "no-remote":
      return {
        kind: "done",
        line: "Not pushed: this workspace's repository has no remote.",
        wrote: true,
      };
    case "refused":
      return {
        kind: "refused",
        line: refusedLine(
          pushed,
          { head: "Not pushed", target: `branch ${branch}` },
          workspace,
          machine
        ),
      };
  }
};

/** How many ends of its machine's agent by itself, each in the middle of one landing, end that landing: once may be anything (as a start's, agent request-record.ts). */
const LANDING_ENDS = 2;
/** How long a landing leaves an agent that takes no call before it ends, or gives up ending, before it asks again. */
const AGENT_ENDS_MS = 5000;

/** A landing's run cut off: how, the failure that said so, and whether its machine is on the connection it began on. */
interface LandingCut {
  cutOff: CutOff;
  error: unknown;
  onNow: boolean;
}

/** What a landing came to, as the delegate reads it; `about`, the paths it is sent back for; `stands`: nothing yet, and it goes on by itself. */
interface LandingSettled {
  about?: string[];
  done: boolean;
  stands?: true;
  text: string;
}

/**
 * The fields that say an item's landing is over: no landing under way and no
 * submission waiting. `update` clears the landing's phase with them.
 */
export const LANDING_ENDED = {
  landingPush: null,
  landingSince: null,
  submission: null,
} as const;

/**
 * What a landing run reads of the hub that work items read nothing of: the
 * hub hands it to createWorkItems as one `forLandings`, passed on whole.
 */
export interface LandingsHub {
  /** Who made the commits a workspace hands in, and what else landed since (commit-makers.ts). */
  readonly commitMakers: Pick<CommitMakers, "handedIn" | "lookOver">;
  /** The connection a machine's agent has now, by its socket's id; none while it is away. */
  readonly connection: (machineId: string) => string | undefined;
  /**
   * A landing on the base kept both copies of binary files both sides
   * changed (core kept-both.ts): each commit that kept pairs, read off the
   * branch, for the person to pick which copy goes on (kept-both-tasks.ts).
   */
  readonly keptBoth: (item: WorkItemRow, kept: KeptOnCommit[]) => void;
  /**
   * What an item made, as its report names it to its reader, each thing by
   * its link (linked.ts `reportLines`); empty when it made none.
   */
  readonly madeLines: (item: WorkItemRow) => string;
  /** A task's title as its project's index has it: a pull request's title. */
  readonly taskTitle?: (
    projectId: string,
    taskId: string
  ) => string | undefined;
  /** The write door: a landing's pull or merge request goes through it (writes.ts). */
  readonly writes: Pick<Writes, "post">;
}

interface LandingRunDeps
  extends
    LandingsHub,
    Pick<WorkspacesDeps, "call" | "command" | "db" | "lifetime" | "uiMocks"> {
  readonly closeTurn: (item: WorkItemRow, turnOver: boolean) => void;
  readonly finish: (
    item: WorkItemRow,
    change: Parameters<DbShape["updateWorkItem"]>[1],
    how?: { stopped?: boolean }
  ) => WorkItemRow;
  readonly heldForGroup: (ended: WorkItemRow) => boolean;
  readonly published: (
    item: WorkItemRow | undefined
  ) => WorkItemRow | undefined;
  readonly report: (
    row: InstanceRow,
    body: string,
    failed: boolean,
    notice?: boolean,
    headline?: string,
    outputs?: string[]
  ) => void;
  readonly update: (
    id: string,
    asked: Parameters<DbShape["updateWorkItem"]>[1]
  ) => WorkItemRow | undefined;
  readonly workspaces: Workspaces;
}

export const createLandingRun = ({
  call,
  closeTurn,
  command,
  commitMakers,
  db,
  finish,
  heldForGroup,
  keptBoth,
  lifetime,
  madeLines,
  published,
  report,
  taskTitle,
  uiMocks,
  update,
  workspaces,
  writes,
  connection,
}: LandingRunDeps) => {
  /**
   * Each landing this hub process runs, by item: aborted as its item ends
   * ({@link finish}), which cancels every command the landing has running,
   * through the runner that started each (machine-commands.ts
   * `runOnMachine`, `how.stop`).
   */
  const landingStops = new Map<string, AbortController>();
  /** Whether this hub process runs item `itemId`'s landing now ({@link settleLanding}): a resume leaves it to that run. */
  const landingRuns = (itemId: string): boolean => landingStops.has(itemId);
  /** Item `itemId`'s landing, if this hub runs one, cancelled as its item ends: every command of it stops ({@link landingStops}). */
  const stopLanding = (itemId: string): void => {
    landingStops.get(itemId)?.abort();
  };
  /**
   * Items whose landing waits for something now: what its status says, and
   * since when. In memory: a hub that starts says it again as the landing
   * it resumes waits (work-items.ts `resumeLandings`).
   */
  const landingWaits = new Map<string, LandingWait>();
  /** Where `item`'s landing stands now ({@link LandingPhase}), stored as it moves there. */
  const landingAt = (item: WorkItemRow, phase: LandingPhase): void => {
    if (db.workItem(item.id)?.landingPhase !== phase) {
      update(item.id, { landingPhase: phase });
    }
  };
  /**
   * What an item's landing waits for, as its status says it (WorkItemSummary
   * `checkQueue`): a shared slot ("queued for …"), its machine's pause
   * ("waiting: studio-mac is paused until 00:57"), another command in
   * its folder, or its turn to land ("queued to land on main behind …");
   * null once it waits no more. Every wait between `finish_item` and the
   * item's outcome comes here: before 2026-10-16 items queued to land sat
   * with nothing said. Its chip says the wait's `short` words.
   */
  const landingWait = (itemId: string, words: WaitWords | null): void => {
    if (words) {
      landingWaits.set(itemId, {
        ...words,
        since: landingWaits.get(itemId)?.since ?? Date.now(),
      });
    } else if (!landingWaits.delete(itemId)) {
      return;
    }
    published(db.workItem(itemId));
  };
  /** One landing at a time per repository and branch (landing.ts). */
  const landings = landingQueue();

  /** Ends `id`'s landing: no landing under way and no submission waiting ({@link LANDING_ENDED}). */
  const endLanding = (id: string): WorkItemRow | undefined =>
    update(id, LANDING_ENDED);
  /**
   * Whether the landing `item` is in was stopped (landing.ts `LandingDeps.stopped`):
   * the item ended (a stop cancels it and clears its `landingSince`), or its
   * row marks a landing other than the one `item` was read in.
   */
  const landingStopped = (item: WorkItemRow): (() => boolean) => {
    const since = item.landingSince?.getTime();
    return () => {
      const now = db.workItem(item.id);
      return !(
        now &&
        LIVE.has(now.state) &&
        since !== undefined &&
        now.landingSince?.getTime() === since
      );
    };
  };
  /**
   * The report's commits and diffstat: what `landing` put on the item's
   * base, or, where it put nothing there, what the workspace holds that the
   * base does not (landing.ts {@link reportedRange}). Each command prints
   * only what the report shows; one git could not answer says so.
   */
  const reportedChanges = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    landing: Exclude<Landed, { kind: "retry" | "stopped" }>
  ): Promise<string> => {
    // A folder has no commits: its landing line names every path it changed.
    if (isFolderOverlay(workspace)) {
      return "";
    }
    const git = (cmd: string) => runIn(workspace, item)(cmd, undefined);
    const range = reportedRange(
      `origin/${workspace.base}`,
      landing.kind === "done" ? landing.landed : undefined
    );
    const [commits, diffstat] = await Promise.all([
      git(reportedCommits(range)),
      git(reportedDiffstat(range, DIFFSTAT_LINES)),
    ]);
    if (commits.exitCode !== 0) {
      return `\n\nCommits:${fenced(`git could not list them: ${failedWith(commits)}`)}`;
    }
    // In no commit, so no diffstat names them.
    const mocks =
      landing.kind === "done" && landing.mocks?.length
        ? `\n\n${uiMocksWords.changed}:${fenced(landing.mocks.join("\n"))}`
        : "";
    if (!commits.stdout.trim()) {
      return `\n\nCommits:${fenced("(none)")}\n\nDiffstat:${fenced("(no changes)")}${mocks}`;
    }
    return `\n\nCommits:${fenced(commits.stdout.trim())}\n\nDiffstat:${fenced(diffstat.stdout.trim() || "(no changes)")}${mocks}`;
  };
  /**
   * Runs a command in the item's workspace, inside its boundary, with every
   * `git` in it run as `safe-git.ts` says: no hook or config the workspace
   * wrote runs for the hub. Each wait it makes (its machine's pause, another
   * command in the folder, a boundary starting) is the item's status
   * ({@link landingWait}); `noWait`, in a landing turn, it makes none and
   * throws {@link WouldWait} instead. The item's end cancels it while its
   * landing runs ({@link landingStops}), all but a push (`lands`), which
   * runs to its end.
   */
  const runIn =
    (workspace: WorkspaceRow, item: WorkItemRow) =>
    (
      cmd: string,
      timeoutMs: number | undefined,
      noWait = false,
      lands = false,
      moves?: string,
      landsOn?: string
    ): Promise<CommandResult> =>
      command(
        workspace.machineId,
        workspace.path,
        `${SAFE_GIT_SHELL}${cmd}`,
        timeoutMs,
        refOf(workspace),
        {
          onWait: (words) => landingWait(item.id, words),
          noWait,
          ...(moves ? { moves } : {}),
          ...(landsOn ? { landsOn } : {}),
          ...(lands ? {} : { stop: landingStops.get(item.id)?.signal }),
        }
      );
  /**
   * The pairs a landing's rebase kept both copies of (core kept-both.ts),
   * read off the commits it put on the branch, told to the hub
   * ({@link LandingsHub.keptBoth}). A read git turns down tells nothing:
   * the commits stand landed, and the trailers stay on them.
   */
  const tellKeptBoth = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    landed: { onto: string; sha: string }
  ): Promise<void> => {
    const read = await runIn(workspace, item)(
      keptBothLog({ from: landed.onto, to: landed.sha }),
      undefined,
      false,
      true
    );
    if (read.exitCode !== 0) {
      console.warn(
        `[landing] ${shortId(item.id)}: its kept copies could not be read: ${read.stderr.trim()}`
      );
      return;
    }
    const kept = keptOnCommits(read.stdout);
    if (kept.length > 0) {
      keptBoth(item, kept);
    }
  };
  /** Who made the commits `workspace` holds and `upstream` does not, as the rebase that lands them reads it (landing.ts `LandingDeps.makers`). */
  const makersIn =
    (workspace: WorkspaceRow, item: WorkItemRow) =>
    (upstream: string): Promise<string> =>
      commitMakers.handedIn(workspace, item.projectId, upstream, (cmd) =>
        runIn(workspace, item)(cmd, undefined)
      );
  /** HEAD of the workspace's checkout and the tree it holds, read whatever stops the item's landing; nothing when git cannot say. */
  const headOf = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<CheckoutHead | undefined> => {
    const read = await runIn(workspace, item)(
      "git rev-parse HEAD HEAD^{tree}",
      undefined,
      false,
      true
    );
    const [commit = "", tree = ""] = read.stdout.trim().split("\n");
    return read.exitCode === 0 && COMMIT_ID.test(commit) && TREE_SHA.test(tree)
      ? { commit, tree }
      : undefined;
  };
  /**
   * The landing rebased workspace `id`'s commits onto origin's `base`, HEAD
   * going `from` → `to` (landing.ts `onBase`, landed or not): its row's
   * `movedUntold` says so to the next message its session reads
   * (work-items.ts `movedTold`), when the move changed a file. A stamp
   * alone (landing.ts `STAMP`, every commit's first landing) rewrites
   * each commit's message and leaves the tree as it was: HEAD moved, no file
   * did, and there is nothing to install again, so it is told nothing. One
   * still untold keeps where it started and follows HEAD: a clone cut again
   * stays the new clone it is, at `to` now; an earlier landing's move keeps
   * its `from`.
   */
  const movedByLanding = (
    id: string,
    base: string,
    from: CheckoutHead,
    to: CheckoutHead
  ): void => {
    const [row] = db.workspacesNamed(id);
    const prior = row?.movedUntold ?? undefined;
    if (!prior && from.tree === to.tree) {
      return;
    }
    const move: CheckoutMove =
      prior?.kind === "recut"
        ? { ...prior, commit: to.commit }
        : {
            kind: "landing",
            branch: base,
            from: prior?.kind === "landing" ? prior.from : from.commit,
            to: to.commit,
          };
    db.updateWorkspace(id, { movedUntold: move });
  };
  /** `tree`, `workspace`'s, its commands run whatever stops `item` from here. */
  const landedTree = (
    tree: MocksTree,
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): MocksTree => {
    const run = runIn(workspace, item);
    return { ...tree, run: (cmd) => run(cmd, undefined, false, true) };
  };
  /** The item in the landing queue: named as `“title” (id)`, its wait its status. */
  const turnOf = (item: WorkItemRow): LandingTurn => ({
    who: `“${item.title}” (${shortId(item.id)})`,
    onWait: (words) => landingWait(item.id, words),
  });
  /**
   * Lands a finished item's commits on its workspace's base branch
   * (landing.ts): rebased on top of the branch outside the queue, then its
   * turn. Answers the line the report and the delegate read when the item
   * can be done; the text that hands it back to its delegate (`retry`:
   * uncommitted work, a conflict); or the line that says why it could not
   * land (`refused`).
   */
  const landOnBase = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<Landed> => {
    const { base } = workspace;
    /** The times it stepped out of its turn, and why the last time. */
    const stepped: string[] = [];
    landingAt(item, "turn");
    const before = await headOf(workspace, item);
    const run = runIn(workspace, item);
    const tree = workspaces.mocksTree(workspace, item.projectId);
    let taken: MocksTaken | undefined;
    const outcome = await land(base, {
      run,
      mocks: tree && {
        check: async () => {
          const met = await uiMocks.look({
            ...tree,
            run: (cmd) => run(cmd, undefined, true),
          });
          return met && "both" in met
            ? uiMocksWords.overlap(met.both, false)
            : undefined;
        },
        take: async () => {
          taken = await takeMocks(workspace, item);
        },
      },
      makers: makersIn(workspace, item),
      turn: turnOf(item),
      onStepOut: (words) => {
        stepped.push(words);
      },
      onPush: (push) => {
        update(item.id, { landingPush: push });
      },
      lifetime,
      queue: landings,
      skip: db.workItemOutputs(item.id),
      stopped: landingStopped(item),
    });
    const after = await headOf(workspace, item);
    if (before && after && before.commit !== after.commit) {
      movedByLanding(workspace.id, base, before, after);
      if (tree && before.tree !== after.tree) {
        // Its session goes on in the code as it is now, whatever became of
        // the landing. An overlap marked here is said as it next lands.
        await uiMocks.offer(landedTree(tree, workspace, item));
      }
    }
    // Its own push, cut off before it was heard of, is why the base holds it all.
    const went = db.workItem(item.id)?.landingPush;
    if (outcome.kind === "nothing" && went && went.sha === after?.commit) {
      return await landedOnBase(
        workspace,
        item,
        went,
        stepped,
        await takeMocks(workspace, item)
      );
    }
    switch (outcome.kind) {
      case "stopped":
        return stoppedLanding(item);
      case "landed":
        return await landedOnBase(workspace, item, outcome, stepped, taken);
      case "mocks":
        return { kind: "retry", text: outcome.text };
      case "nothing": {
        const held = `${base} already holds every commit in this workspace.`;
        // Every commit is there: its story files alone changed, or a try
        // before this one ended between the push and them.
        return withMocks(
          item,
          await takeMocks(workspace, item),
          { kind: "done", line: `Nothing to land: ${held}` },
          held
        );
      }
      case "no-remote":
        return {
          kind: "done",
          line: "Not landed: this workspace's repository has no remote.",
          wrote: true,
        };
      case "dirty":
        return {
          kind: "retry",
          about: changedPaths(outcome.files),
          text: dirtyText(outcome.files, base),
        };
      case "conflict":
        return {
          kind: "retry",
          about: outcome.files.split("\n"),
          text: `Not landed: your commits conflict with origin/${base} in:${fenced(outcome.files)}\nThe hub undid its rebase. Rebase onto origin/${base} yourself, resolve the conflicts, commit, and call finish_item again.`,
        };
      case "refused":
        return {
          kind: "refused",
          line: refusedLine(
            outcome,
            { head: "Not landed", target: base },
            workspace,
            machineName(db, workspace.machineId)
          ),
        };
    }
  };
  /** What a landing that put `push` on its base comes to: its kept copies told, its story files `taken` after it. */
  const landedOnBase = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    push: LandingPush,
    stepped: string[],
    taken: MocksTaken | undefined
  ): Promise<Landed> => {
    await tellKeptBoth(workspace, item, push);
    if (item.projectId) {
      commitMakers.lookOver(item.projectId);
    }
    return withMocks(item, taken, {
      kind: "done",
      landed: { sha: push.sha, onto: push.onto },
      line: landedLine(workspace.base, push, stepped),
    });
  };
  /** The story files of `workspace`, whose commits are on its base, taken into its project's folder (ui-mocks.ts `take`), whatever stops the item from here. */
  const takeMocks = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<MocksTaken | undefined> => {
    const tree = workspaces.mocksTree(workspace, item.projectId);
    return (
      tree && (await uiMocks.take(landedTree(tree, workspace, item), item))
    );
  };
  /** `done`, its commits on the base, with the story files taken after them; back to the session where they were not. `commits`: what is said of its commits where none went now, so its story files, when it took any, are what landed. */
  const withMocks = (
    item: WorkItemRow,
    taken: MocksTaken | undefined,
    done: Extract<Landed, { kind: "done" }>,
    commits?: string
  ): Landed => {
    if (taken === undefined) {
      return done;
    }
    if ("changed" in taken) {
      const { changed } = taken;
      return {
        ...done,
        mocks: changed,
        ...(commits === undefined
          ? {}
          : { line: uiMocksWords.landedAlone(changed.length, commits) }),
      };
    }
    if (done.landed) {
      // Its commits stay landed, whatever its session goes on to do.
      update(item.id, landedFields(done));
    }
    return {
      kind: "retry",
      about: taken.both,
      text: uiMocksWords.overlap(taken.both, true),
    };
  };
  /**
   * The report of an item that just ended through `finish_item`, to its parent;
   * or, for a done item of a group, held for the group's one report
   * (work-items.ts `settleGroup`) — a failure reports at once. Answers what the
   * delegate is told of a hold.
   */
  const reportOrHold = (
    row: InstanceRow,
    ended: WorkItemRow,
    body: string,
    headline: string,
    outputs: string[]
  ): string => {
    if (heldForGroup(ended)) {
      return `; your parent hears of it with the rest of group “${ended.group}”`;
    }
    report(
      row,
      `${body}${reportLine(ended)}`,
      ended.state === "failed",
      false,
      headline,
      outputs
    );
    return "";
  };
  /**
   * A pull request's body: what the delegate said it did, and where its
   * report is. A summary that leans on one it handed in before is followed
   * by that one, in words for a reader who knows nothing of CawCo; one it
   * repeats is left out, whatever findings went with it, as none are here.
   */
  const pullRequestBody = (item: WorkItemRow, summary: string): string =>
    [
      summary.trim(),
      ...unrepeated(
        (db.workItemTexts(item.id).handedIn ?? [])
          .slice(0, -1)
          .map((one) => ({ headline: one.headline, summary: one.summary })),
        { headline: "", summary }
      ).map((one) => `${workWords.earlierNotes}\n\n${one.summary.trim()}`),
      workWords.pullRequestFrom(
        item.taskId ? item.title : null,
        referenceHref("session", item.instanceId)
      ),
    ].join("\n\n");
  /**
   * The commit the hub last pushed to `item`'s own branch
   * ({@link landingBranch}): the newest branch landing of every attempt at
   * its task in its project, the item's own earlier rounds among them, or of
   * the item alone when it is no task's. Undefined: the hub never pushed there.
   * A landing whose record does not read (`landedUnread`) is none of them:
   * the hub cannot vouch it pushed there, so a branch at it is refused, not
   * pushed over.
   */
  const lastBranchPush = (item: WorkItemRow): string | undefined => {
    const now = db.workItem(item.id) ?? item;
    const sharing =
      now.projectId && now.taskId
        ? db.projectAttempts(now.projectId, now.taskId)
        : [now];
    let last: { at: number; sha: string } | undefined;
    for (const attempt of sharing) {
      const at = attempt.landedAt?.getTime() ?? 0;
      if (
        attempt.landedSha !== null &&
        attempt.landedOnto === null &&
        attempt.landedUnread === null &&
        (!last || at > last.at)
      ) {
        last = { at, sha: attempt.landedSha };
      }
    }
    return last?.sha;
  };
  /**
   * Lands an item that lands `branch` or `pr`: its commits pushed as they are
   * to `cawco/<task or item>`, and for `pr`, a pull request against the base
   * branch opened, or the open one found. gh turning the pull request down
   * refuses the landing in gh's words.
   */
  const landOnBranch = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    summary: string
  ): Promise<Landed> => {
    const { base } = workspace;
    const branch = landingBranch(item);
    if (
      workspaces.mocksTree(workspace, item.projectId) &&
      workspaces.merged(item) &&
      (await headOf(workspace, item))?.commit === item.landedSha
    ) {
      // Nothing to push: its story files alone were left to go.
      const line = `${item.prUrl ?? branch} is merged already.`;
      return withMocks(
        item,
        await takeMocks(workspace, item),
        { kind: "done", line },
        line
      );
    }
    const pushed = await pushBranch(base, branch, {
      last: lastBranchPush(item),
      lifetime,
      makers: makersIn(workspace, item),
      run: runIn(workspace, item),
      skip: db.workItemOutputs(item.id),
      stopped: landingStopped(item),
    });
    if (pushed.kind === "stopped") {
      return stoppedLanding(item);
    }
    if (pushed.kind !== "pushed") {
      const landing = unpushed(
        pushed,
        workspace,
        branch,
        item.lands,
        machineName(db, workspace.machineId)
      );
      // No commit of its own, so its story files have none to wait for.
      return pushed.kind === "nothing" && landing.kind === "done"
        ? withMocks(
            item,
            await takeMocks(workspace, item),
            landing,
            landing.line
          )
        : landing;
    }
    const mocks = mockChangeLines(
      await workspaces.mocksChanged(workspace, item.projectId)
    );
    const waits = mocks.length > 0 ? ` ${uiMocksWords.waits(base)}` : "";
    const at = `${branch} at ${shortSha(pushed.sha)}`;
    const landed: WorkLanding = {
      sha: pushed.sha,
      onto: null,
      at: Date.now(),
    };
    if (item.lands !== "pr") {
      return {
        kind: "done",
        landed,
        mocks,
        line: `Pushed to branch ${at} on origin; ${base} is untouched.${waits}`,
      };
    }
    const opened = await pullRequestFor(workspace, item, summary, at, landed);
    return opened.kind === "done"
      ? { ...opened, mocks, line: `${opened.line}${waits}` }
      : opened;
  };
  /**
   * Opens the pull or merge request for an item's pushed branch, or finds
   * the open one, through the write door (writes.ts): the workspace's
   * machine makes it on its origin's forge with its own sign-in there, and
   * the door records it for the item's task. A forge that turns it down
   * refuses the landing in its words.
   */
  const pullRequestFor = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    summary: string,
    at: string,
    landed: WorkLanding
  ): Promise<Landed> => {
    const { base } = workspace;
    const branch = landingBranch(item);
    const machine = machineName(db, workspace.machineId);
    const title =
      (item.projectId && item.taskId
        ? taskTitle?.(item.projectId, item.taskId)
        : undefined) ?? item.title;
    const origin = (
      await runIn(workspace, item)(`git ${ORIGIN_AS_SET.join(" ")}`, undefined)
    ).stdout.trim();
    const outcome = await lifetime.run(
      Effect.result(
        writes.post({
          by: { work: item.id },
          target: { machine: workspace.machineId, repo: origin },
          op: {
            op: "change-request.open",
            base,
            head: branch,
            title,
            body: pullRequestBody(item, summary),
          },
          projectId: item.projectId ?? null,
          taskId: item.taskId ?? null,
        })
      )
    );
    const made = Result.isSuccess(outcome) ? outcome.success : undefined;
    const url = made?.item?.url;
    if (!(made && url)) {
      const said = Result.isFailure(outcome)
        ? outcome.failure.words
        : "the forge returned no pull or merge request.";
      if (
        Result.isFailure(outcome) &&
        outcome.failure.reason === "unanswered"
      ) {
        return {
          kind: "refused",
          line: `Pushed to branch ${at}, but ${machine} can't tell whether it opened the pull or merge request. It said:${fenced(said)}\nWhere none stands from ${branch} into ${base}, open it by hand.`,
        };
      }
      return {
        kind: "refused",
        line: `Pushed to branch ${at}, but ${machine} did not open the pull or merge request. It said:${fenced(said)}\nOpen it by hand from ${branch} into ${base}, or start the task again once ${machine} can.`,
      };
    }
    return {
      kind: "done",
      landed,
      prUrl: url,
      line: made.existing
        ? `Pushed to branch ${at}, which updates its open pull or merge request: ${url}`
        : `Pushed to branch ${at} and opened a pull or merge request against ${base}: ${url}`,
    };
  };
  /**
   * Lands a finished item the way it lands: on its base
   * ({@link landOnBase}), on a branch, through a pull request, or not at all.
   */
  const landFinished = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    submission: WorkItemSubmission
  ): Promise<Landed> => {
    switch (item.lands) {
      case "none":
        if (!isFolderOverlay(workspace)) {
          await makersIn(workspace, item)(`origin/${workspace.base}`);
        }
        return {
          kind: "done",
          mocks: mockChangeLines(
            await workspaces.mocksChanged(workspace, item.projectId)
          ),
          line:
            db.workItemOutputs(item.id).length > 0
              ? "Nothing pushed: this item lands none, and its outputs are what it hands in."
              : "Nothing pushed: this item lands none.",
        };
      case "branch":
      case "pr":
      case "main":
        // A folder lands by its change set into the folder itself; a
        // repository by git, on its base or a branch of its own.
        if (isFolderOverlay(workspace)) {
          return await landFolder(workspace, submission.replace ?? []);
        }
        return item.lands === "main"
          ? await landOnBase(workspace, item)
          : await landOnBranch(workspace, item, submission.summary);
    }
  };
  /**
   * Lands a finished folder item's change set in its folder, by the agent on
   * its machine, outside every wall (agent folder-landing.ts). A path changed
   * there too since the delegate's start holds the landing off and goes back
   * to the delegate with both versions, until it settles it by what it writes
   * there or by its finish_item's `replace`. What was replaced of the
   * folder's own is kept in a carry, and the line its parent reads names it,
   * and what stayed. The machine keeps what a landing came to until it hears,
   * at the next one, that the hub has it ({@link landingHeard}): one whose
   * answer was lost with the hub is answered again, whole. The services its work touched are the delegate's
   * report's to name, and its parent's to restart.
   */
  const landFolder = async (
    workspace: WorkspaceRow,
    replace: readonly string[]
  ): Promise<Landed> => {
    const machine = machineName(db, workspace.machineId);
    /** Whether part of it may stand in the folder ({@link WorkspaceRow} `landingOpen`). */
    const open = (landingOpen: boolean): void => {
      db.updateWorkspace(workspace.id, { landingOpen });
    };
    const before = db.workspacesNamed(workspace.id)[0].landingOpen;
    open(true);
    const landing = await call(workspace.machineId, CONTROL_WORKSPACE_LAND, [
      refOf(workspace),
      [...replace],
      workspace.landingHeard,
      true,
    ]).catch((error: unknown) => {
      if (knowsNotControl(error, CONTROL_WORKSPACE_LAND)) {
        return;
      }
      throw error;
    });
    if (!landing) {
      open(before);
      return { kind: "retry", text: folderConflictWords.olderAgent(machine) };
    }
    const {
      answer,
      back,
      changed,
      conflicts,
      folder,
      kept,
      left,
      news = [],
      part,
      refused,
      unsure,
    } = landing;
    if (landing.unread) {
      open(before);
      return {
        kind: "retry",
        answer,
        text: folderConflictWords.unread(landing.unread, folder),
      };
    }
    open(conflicts.length > 0 && (changed.length > 0 || part !== undefined));
    if (conflicts.length > 0) {
      return {
        kind: "retry",
        // Its first sentence is how much landed, when some did: no file named after that is one that didn't.
        ...(changed.length > 0
          ? {}
          : { about: conflicts.map(({ path }) => path) }),
        answer,
        text: `${folderConflictWords.heldOff(conflicts, folder, changed, part)}${folderConflictWords.kept(kept, folder, machine)}`,
      };
    }
    const rest = `${folderConflictWords.back(back, folder)}${folderConflictWords.left(left, folder)}${folderConflictWords.kept(kept, folder, machine)}${folderConflictWords.refused(refused, folder)}${folderConflictWords.unsure(unsure, folder)}`;
    const none = rest
      ? "Nothing landed."
      : `Nothing to land: every change in this workspace is in ${folder}, or landed there before.`;
    const landed =
      changed.length > 0
        ? folderConflictWords.landed(changed, folder, machine)
        : none;
    return {
      kind: "done",
      answer,
      ...(changed.length > 0 ? { wrote: true as const } : {}),
      line: `${landed}${rest}${news.map((line) => `\n${line}`).join("")}`,
    };
  };
  /** What a shell in the item's workspace printed, inside its boundary; throws `failed` with its words when it could not. */
  const printed = async (
    workspace: WorkspaceRow,
    item: WorkItemRow,
    cmd: string,
    failed: string
  ): Promise<string> => {
    const ran = await runIn(workspace, item)(cmd, undefined);
    if (ran.exitCode !== 0) {
      throw new Error(`${failed}: ${failedWith(ran)}`);
    }
    return ran.stdout;
  };
  /**
   * The item's outputs as they stand now: each declared one, a file or every
   * file of a folder, and, for an item of a project, what it left in
   * `$TMPDIR/outputs/`, read inside the workspace's boundary, or on its host
   * for a host-scope one (workspaces.ts `hostOutputs`). A declared one that
   * is not at its path but is at that path in `$TMPDIR/outputs/` is there:
   * both land at the same place.
   */
  const outputsNow = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<OutputsNow> => {
    const said: string[] = [];
    for (const probe of outputsProbes(db.workItemOutputs(item.id))) {
      said.push(
        await printed(
          workspace,
          item,
          probe,
          "the hub could not look for the item's outputs"
        )
      );
    }
    const lines = said.join("\n");
    let found: OutputsListed = { listed: [] };
    if (item.projectId) {
      found = isHostFolder(workspace)
        ? await workspaces.hostOutputs(workspace)
        : {
            listed: scratchOutputsOf(
              await printed(
                workspace,
                item,
                SCRATCH_OUTPUTS_LIST,
                `${SCRATCH_OUTPUTS} could not be listed`
              )
            ),
          };
    }
    const { listed: scratch, remade = [] } = found;
    // One in a folder that is declared too is listed by both.
    const declared = new Map(
      scratchOutputsOf(lines).map((one) => [one.path, one])
    );
    return {
      declared: [...declared.values()],
      missing: lines
        .split("\n")
        .filter((line) => line.startsWith("missing 0 "))
        .map((line) => line.slice("missing 0 ".length))
        .filter((path) => !holdsAt(scratch, path)),
      remade,
      scratch,
    };
  };
  /**
   * What keeps the item's outputs from being collected, while its session
   * can still act on it: one found nowhere, a link (which could lead
   * anywhere), a file the project's folder does not take (project-folder.ts
   * `folderRefuses`), or more than its disk has free. The text that sends
   * the item back; else nothing.
   */
  const outputsProblem = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<string | undefined> => {
    const now = await outputsNow(workspace, item);
    const problems = outputsSaid(now);
    if (item.projectId) {
      const folder = outputsFolder(item);
      const files = [...now.declared, ...now.scratch].filter(
        (one) => !one.link
      );
      const refused = await folderRefuses(
        item.projectId,
        files.map(({ path, size }) => ({ path: `${folder}/${path}`, size }))
      );
      if (isProblem(refused)) {
        return `Not landed: the project's folder could not be read for the item's outputs: ${refused.response.detail} Call finish_item again.`;
      }
      if (refused.length > 0) {
        problems.push(
          workWords.outputsUnfit(
            refused.map(({ path, why }) => ({
              path: path.slice(folder.length + 1),
              why,
            }))
          )
        );
      }
      const total = files.reduce((sum, one) => sum + one.size, 0);
      const free = await folderFreeBytes({ id: item.projectId });
      if (total > free) {
        problems.push(
          workWords.outputsNoRoom(humanSize(total), humanSize(free))
        );
      }
    }
    return problems.length > 0
      ? `Not landed: the item's outputs are not ready. ${problems.join(" ")} Then call finish_item again.`
      : undefined;
  };
  /**
   * The item's outputs ({@link outputsNow}), each read on its own and
   * written into its project's folder in one commit (project-folder.ts
   * `takeFolderFiles`), under the item's assets folder at its path from the
   * workspace's root, or under `$TMPDIR/outputs/`; null when there are none.
   * Links are not read.
   */
  const copyOutputs = async (
    workspace: WorkspaceRow,
    item: WorkItemRow & { projectId: string }
  ) => {
    const folder = outputsFolder(item);
    const { declared, remade, scratch } = await outputsNow(workspace, item);
    const files: { path: string; content: Uint8Array }[] = [];
    const add = (path: string, content: Uint8Array | undefined): void => {
      if (content) {
        files.push({ path: `${folder}/${path}`, content });
      }
    };
    const read = async (from: string, named: string): Promise<Uint8Array> =>
      Buffer.from(
        await printed(
          workspace,
          item,
          `base64 < ${from}`,
          `${named} could not be read`
        ),
        "base64"
      );
    for (const { link, path } of declared) {
      add(path, link ? undefined : await read(shellQuote(path), path));
    }
    for (const { link, path } of scratch) {
      if (link) {
        continue;
      }
      add(
        path,
        isHostFolder(workspace)
          ? await workspaces.outputRead(workspace, path)
          : await read(
              `"$TMPDIR/${OUTPUTS_DIR}/"${shellQuote(path)}`,
              `${SCRATCH_OUTPUTS}${path}`
            )
      );
    }
    if (files.length === 0) {
      return null;
    }
    const taken = await takeFolderFiles(item.projectId, files, {
      author: { name: item.title },
      message: `assets: ${item.taskId ? `outputs of ${item.taskId}, attempt ${shortId(item.id)}` : `outputs of work item ${shortId(item.id)}`}`,
    });
    return isProblem(taken) ? taken : { ...taken, remade };
  };
  /** The report's lines on outputs as the project's folder took them ({@link copyOutputs}): each path it holds, and each it turned down. */
  const copiedLine = (
    projectId: string,
    { commits, refused, remade }: FolderTaken & { remade: readonly string[] }
  ): { ok: boolean; line: string; paths: string[] } => {
    const turnedDown =
      refused.length > 0
        ? `\n\n${workWords.outputsTurnedDown(refused)}\n${workWords.outputsStillThere}`
        : "";
    if (!commits) {
      return { ok: false, line: turnedDown, paths: [] };
    }
    // Absolute, as the project's workspaces on the hub's machine read them
    // (core workspace-policy.ts `projectFolder`); a delegate on any machine
    // reads them by the folder path with `folder_read`.
    const root = storedProjectRoot({ id: projectId });
    return {
      ok: refused.length === 0,
      paths: commits.paths,
      line: `\n\nOutputs, copied into the project's folder ${commits.changed ? `at ${shortSha(commits.sha)}` : "(already there, unchanged)"}, readable by the project's delegates (on the hub's machine at these paths, on any machine with folder_read and the path after ${root}/):\n${commits.paths.map((path) => `- ${root}/${path}`).join("\n")}${remade.length > 0 ? `\n\n${workWords.outputsRemade(remade)}` : ""}${turnedDown}`,
    };
  };
  /**
   * Copies the item's outputs from its workspace into its project's folder,
   * under `assets/<task or item>/` ({@link copyOutputs}): its declared
   * outputs and whatever it left in `$TMPDIR/outputs/`. The report's lines
   * on them, whether they all arrived, and the paths they arrived at from the
   * folder's root. Those that did not are still in the workspace, whose close
   * keeps them and tells the parent where (workspaces.ts
   * `keepScratchOutputs`); a declared one holds the workspace, as any change
   * does. A machine that cannot hand them over until it updates throws
   * (workspaces.ts `OutputsWait`): the item waits for it.
   */
  const collectOutputs = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<{ ok: boolean; line: string; paths: string[] }> => {
    const { projectId } = item;
    if (!projectId) {
      return db.workItemOutputs(item.id).length > 0
        ? {
            ok: false,
            line: "\n\nOutputs not collected: the item belongs to no project.",
            paths: [],
          }
        : { ok: true, line: "", paths: [] };
    }
    const folder = outputsFolder(item);
    const uncollected = (reason: string) => ({
      ok: false,
      line: `\n\nOutputs not collected into ${folder}/: ${reason} ${workWords.outputsStillThere}`,
      paths: [],
    });
    try {
      const written = await copyOutputs(workspace, { ...item, projectId });
      if (!written) {
        return { ok: true, line: "", paths: [] };
      }
      if (isProblem(written)) {
        return uncollected(written.response.detail);
      }
      return copiedLine(projectId, written);
    } catch (error) {
      // Cut off, the landing they are part of runs again ({@link settleLanding}).
      if (error instanceof OutputsWait || cutOffBy(error)) {
        throw error;
      }
      return uncollected(
        error instanceof Error ? error.message : String(error)
      );
    }
  };
  /**
   * After `workspace`'s item landed on its base: the commit each workspace
   * up its `from` chain was cut at (workspaces.ts `cutFrom`) is vouched landed when
   * `git cherry` in this clone, against the branch it just pushed, finds
   * every patch of it there (no `+` line), and that workspace is read again
   * (workspaces.ts `resettleSoon`). A landing rebases a workspace's own commits, so
   * main carries new commits for them: the workspace it was cut from still
   * had the originals, on no remote, and stayed held for good (2026-10-18,
   * three of the 38 retired by hand). A patch the landing changed (a
   * conflict resolved on the way) is not vouched: that source stays held,
   * and its parent decides.
   */
  const vouchLanded = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<void> => {
    const target = shellQuote(`origin/${workspace.base}`);
    let [row] = db.workspacesNamed(workspace.id);
    while (
      row?.cutFromWorkspace &&
      row.cutFromCommit !== null &&
      row.cutFromLanded === false
    ) {
      const from = {
        workspace: row.cutFromWorkspace,
        commit: row.cutFromCommit,
      };
      if (!COMMIT_ID.test(from.commit)) {
        return;
      }
      const cherry = await runIn(workspace, item)(
        `git cherry ${target} ${from.commit}`,
        undefined
      );
      if (
        cherry.exitCode !== 0 ||
        cherry.stdout.split("\n").some((line) => line.startsWith("+"))
      ) {
        console.log(
          `[workspaces] ${row.id}: the work of ${shortSha(from.commit)}, cut from workspace ${from.workspace}, is not all on ${workspace.base}: ${cherry.exitCode === 0 ? "git cherry names patches not there" : failedWith(cherry)}`
        );
        return;
      }
      db.updateWorkspace(row.id, { cutFromLanded: true });
      console.log(
        `[workspaces] ${row.id}: landed the work of workspace ${from.workspace} at ${shortSha(from.commit)}; that workspace is read again`
      );
      workspaces.resettleSoon(from.workspace);
      [row] = db.workspacesNamed(from.workspace);
    }
  };
  /**
   * What `item`'s finish hears when its outputs are not ready to collect
   * ({@link outputsProblem}): its landing ends and the problem goes back to
   * it. Nothing when they are ready.
   */
  const outputsUnready = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<{ done: false; text: string } | undefined> => {
    const unready = await outputsProblem(workspace, item);
    if (!unready) {
      return undefined;
    }
    endLanding(item.id);
    return { done: false, text: unready };
  };
  /** The hub has what its machine answered a landing of `workspace`'s folder, `answer`: stored with its item's report, or sent back to its session. */
  const landingHeard = (
    workspace: WorkspaceRow,
    answer: string | undefined
  ): void => {
    if (answer !== undefined) {
      db.updateWorkspace(workspace.id, { landingHeard: answer });
    }
  };
  /**
   * A finished item, to its end: its outputs must be in its workspace (else
   * it is back to running, told which are not); then it lands as its row
   * says and its outputs are collected,
   * and it is done (or failed, when it could not land or its outputs did not
   * arrive) with the report the hub builds sent to its parent. Landed on its
   * base, what it was cut `from` is vouched landed ({@link vouchLanded}).
   */
  const landAndReport = async (
    item: WorkItemRow,
    row: InstanceRow,
    workspace: WorkspaceRow,
    submission: WorkItemSubmission
  ) => {
    const unready = await outputsUnready(workspace, item);
    if (unready) {
      return unready;
    }
    const landing = await landFinished(workspace, item, submission);
    if (landing.kind === "retry") {
      endLanding(item.id);
      landingHeard(workspace, landing.answer);
      return {
        done: false,
        text: landing.text,
        ...(landing.about ? { about: landing.about } : {}),
      };
    }
    return await reportLanding(item, row, workspace, submission, landing);
  };
  /**
   * Whether an item's row says it made anything: a commit it landed (now or
   * in an earlier round), a pull request, what its report named, or
   * anything an item its session delegated made.
   */
  const madeAnything = (item: WorkItemRow): boolean =>
    item.landedSha !== null ||
    item.landedUnread !== null ||
    item.prUrl !== null ||
    (item.made !== null &&
      item.made.artifacts.length + item.made.links.length > 0) ||
    db
      .workItemsOfParents([item.instanceId])
      .some((one) => one.id !== item.id && madeAnything(one));
  /**
   * Whether the report of `item`, its row as its landing left it, hands back
   * nothing though it owes what it made ({@link owesMade}). Outputs that did
   * not arrive are something: they fail the item in their own words.
   */
  const madeNothing = (
    item: WorkItemRow,
    landing: Extract<Landed, { kind: "done" }>,
    collected: { ok: boolean; paths: string[] }
  ): boolean =>
    owesMade(item) &&
    collected.ok &&
    collected.paths.length === 0 &&
    !(landing.wrote || (landing.mocks?.length && item.lands !== "none")) &&
    !madeAnything(item);
  /**
   * A landing that went or was refused, to the item's end: its outputs
   * collected when it went, the report built and sent, the item done or
   * failed. A stopped landing's item is settled already: its text alone.
   */
  const reportLanding = async (
    item: WorkItemRow,
    row: InstanceRow,
    workspace: WorkspaceRow,
    submission: WorkItemSubmission,
    landing: Exclude<Landed, { kind: "retry" }>
  ) => {
    // Its stop settled the row already.
    if (landing.kind === "stopped") {
      console.log(
        `[work-items] ${item.id}: its landing stopped as the item ended; nothing was landed or reported`
      );
      return { done: false, text: landing.text };
    }
    if (landing.kind === "done" && item.lands === "main") {
      await vouchLanded(workspace, item);
    }
    // A refused landing's outputs are collected too: its item fails, and
    // its workspace, $TMPDIR with it, goes once nothing holds it.
    const collected = await collectOutputs(workspace, item);
    const after = asLanded(item, landing);
    if (landing.kind === "done" && madeNothing(after, landing, collected)) {
      endLanding(item.id);
      landingHeard(workspace, landing.answer);
      return {
        done: false,
        text: madeRefusal.nothing({ files: item.projectId !== null }),
      };
    }
    const failure = failureOf(landing, collected);
    const earlier = earlierBlock(
      (db.workItemTexts(item.id).handedIn ?? []).slice(0, -1),
      submission
    );
    const body = finishedReport(
      submission.summary,
      landing,
      collected,
      `${isHostFolder(workspace) ? "" : await reportedChanges(workspace, item, landing)}${acceptanceBlock(submission.acceptance)}${findingsBlock(submission.findings)}${madeLines(after)}${earlier}`
    );
    const ended = finish(db.workItem(item.id) ?? item, {
      ...(failure ? { state: "failed", error: failure } : { state: "done" }),
      result: body,
      summary: submission.summary,
      headline: submission.headline,
      digest: `${submission.summary.trim()}\n${landing.line}${collected.line}${earlier}`,
      handedIn: null,
      ...landedFields(landing),
      ...LANDING_ENDED,
    });
    if (landing.kind === "done" && db.workItemTexts(item.id).result === body) {
      landingHeard(workspace, landing.answer);
    }
    const held = reportOrHold(
      row,
      ended,
      body,
      submission.headline,
      collected.paths
    );
    return landedText(landing, collected, held);
  };
  /**
   * THE run of a `finish_item`, against the submission stored on its row, to
   * an outcome. The live call and a hub start-up resume both come here. A
   * landing that goes back to the item's session (uncommitted work, a
   * conflict) or ends it, and one a command of it throws on, stops the row
   * landing. Answers the text the delegate reads, and whether the item is
   * done.
   *
   * One whose machine was cut off in the middle of it (its agent restarted, or
   * it went away) was refused by nobody: it stays on its row and runs again
   * from its first step once that machine is back, which is safe to run
   * twice, as after the hub's own restart ({@link cutLandingOver}). Until 2026-12-26 it ended there, handed
   * back to a session that may have been asleep, with some of a folder
   * written and nobody told.
   *
   * The row is read here, never handed in: its `landingSince` is what names
   * this landing ({@link landingStopped}), and a copy read before the
   * landing was marked names none, so it reads as stopped at its first
   * check. On 2026-11-17 every landing ended so (the gate's removal took the
   * re-read the gate made after it ran), and nothing landed for an hour.
   */
  const settleLanding = async (itemId: string): Promise<LandingSettled> => {
    /** How often its machine's agent ended by itself in the middle of it. */
    let ends = 0;
    for (;;) {
      const item = db.workItem(itemId);
      const submission = item?.submission;
      if (!(item && submission && item.landingSince && LIVE.has(item.state))) {
        return {
          done: false,
          text: `${item ? `${item.title} is ${item.state} and not landing` : "The item is gone"}; nothing was landed or reported.`,
        };
      }
      const ran = await runLanding(item, submission);
      if (!("cutOff" in ran)) {
        return ran;
      }
      ends += Number(ran.cutOff === "itself");
      const over = cutLandingOver(item, ends, ran);
      if (over) {
        return over;
      }
      console.log(
        `[work-items] ${item.id}: its machine's agent ended in the middle of its landing; it runs again from its first step`
      );
    }
  };
  /** One run of a landing to its outcome, or how it was cut off ({@link LandingCut}): its row says it lands still then, for the run that takes it up. */
  const runLanding = async (
    item: WorkItemRow,
    submission: WorkItemSubmission
  ): Promise<LandingSettled | LandingCut> => {
    const [{ machineId }] = db.workspacesNamed(item.workspaceId);
    const began = connection(machineId);
    const stop = new AbortController();
    landingStops.set(item.id, stop);
    let cutOff: CutOff | undefined;
    try {
      return await landSubmitted(item, submission);
    } catch (error) {
      cutOff = stop.signal.aborted ? undefined : cutOffBy(error);
      if (cutOff === "ending") {
        // Its row's landing still while it waits: a register leaves it to this run.
        await lifetime.run(Effect.sleep(AGENT_ENDS_MS));
      }
      if (cutOff) {
        return { cutOff, error, onNow: connection(machineId) === began };
      }
      endLanding(item.id);
      if (error instanceof CommandStopped) {
        return stoppedWith(item, error);
      }
      throw error;
    } finally {
      landingStops.delete(item.id);
      // A wait an error cut short leaves no words behind it.
      landingWait(item.id, null);
      // An item stopped while it landed was not settled for it (workspaces.ts `holdsOf`).
      if (!LIVE.has((db.workItem(item.id) ?? item).state)) {
        workspaces.settleSoon(item.workspaceId);
      }
      // What waited out the landing goes: into the turn a refused landing
      // hands back, or, landed, once the turn that called finish_item is over.
      if (!cutOff) {
        closeTurn(item, false);
      }
    }
  };
  /**
   * What a landing that was cut off comes to, when it does not run again
   * now. It runs again where its machine registered anew since the run began,
   * or its agent may yet end ({@link AGENT_ENDS_MS}). Its machine away: it
   * stands on its row, and that machine's register takes it up (work-items.ts
   * `resumeLandings`). Its machine's agent ended by itself
   * {@link LANDING_ENDS} times in the middle of it: it may be what ends it,
   * and would at every return, so it is over, said to its session. No answer
   * on a connection that stands: running it again would wait on the same
   * silence, so it fails with that.
   */
  const cutLandingOver = (
    item: WorkItemRow,
    ends: number,
    { cutOff, error, onNow }: LandingCut
  ): LandingSettled | undefined => {
    const [workspace] = db.workspacesNamed(item.workspaceId);
    const machine = machineName(db, workspace.machineId);
    if (ends >= LANDING_ENDS) {
      endLanding(item.id);
      closeTurn(item, false);
      const text = workWords.landingEndedAgent(machine, landsIn(workspace));
      console.warn(`[work-items] ${item.id}: ${text}`);
      return { done: false, text };
    }
    if (connection(workspace.machineId) === undefined) {
      return {
        done: false,
        stands: true,
        text: workWords.landingWaits(machine),
      };
    }
    if (onNow && cutOff === "lost") {
      endLanding(item.id);
      closeTurn(item, false);
      throw error;
    }
    return undefined;
  };
  /** Where `workspace`'s work lands, as a sentence names it: its folder, or its branch in its repository. */
  const landsIn = (workspace: WorkspaceRow): string =>
    isFolderOverlay(workspace)
      ? workspace.repoRoot
      : `${workspace.base} of ${workspace.repoRoot}`;
  /**
   * A landing its item's end cancelled ({@link landingStops}): a stop, not a
   * failure. The item's end settled its row; the text is what the delegate
   * reads.
   */
  const stoppedWith = (
    item: WorkItemRow,
    error: CommandStopped
  ): { done: boolean; text: string } => {
    const now = db.workItem(item.id) ?? item;
    console.log(
      `[work-items] ${item.id}: its landing was stopped as the item ended (${now.state}); every command it had running was cancelled: ${error.message}`
    );
    return {
      done: false,
      text: `${now.title} is ${now.state} now; its landing stopped with it, and nothing was landed or reported.`,
    };
  };
  /**
   * A host-scope item's finish_item: no clone, so no landing and no
   * diffstat; its report and its `$TMPDIR/outputs/` are the whole of it, a
   * link or a file the folder does not take there sent back first
   * ({@link outputsProblem}). Files its machine cannot hand over yet send it
   * back too, nothing lost and nothing failed.
   */
  const reportHost = async (
    item: WorkItemRow,
    row: InstanceRow,
    workspace: WorkspaceRow,
    submission: WorkItemSubmission
  ) => {
    const unready = await outputsUnready(workspace, item);
    if (unready) {
      return unready;
    }
    try {
      return await reportLanding(item, row, workspace, submission, {
        kind: "done",
        line: "Nothing landed: it ran with host scope.",
      });
    } catch (error) {
      if (!(error instanceof OutputsWait)) {
        throw error;
      }
      endLanding(item.id);
      return {
        done: false,
        text: `Not finished: ${error.message} Call finish_item again then.`,
      };
    }
  };
  /**
   * {@link settleLanding}'s run: a landing refused before it starts
   * ({@link refusedBefore}) reported, every other landed and reported.
   */
  const landSubmitted = async (
    item: WorkItemRow,
    submission: WorkItemSubmission
  ) => {
    const [row] = db.getInstancesByIds([item.instanceId]);
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (isHostFolder(workspace)) {
      return await reportHost(item, row, workspace, submission);
    }
    const refused = await refusedBefore(workspace, item);
    if (refused) {
      return await reportLanding(item, row, workspace, submission, refused);
    }
    return await landAndReport(item, row, workspace, submission);
  };
  /**
   * An item whose outputs did not read as they became rows (schema.ts
   * `workItems.outputsUnread`) lands nothing, whichever way it lands but
   * `none`: the hub cannot tell which of its files were declared outputs,
   * and an output its landing does not pass over is committed with the
   * rest. Refused before anything is pushed; its outputs that read are still
   * collected ({@link reportLanding}). Nothing for any other item.
   */
  const outputsUnreadRefused = (
    item: WorkItemRow
  ): Extract<Landed, { kind: "refused" }> | undefined =>
    item.outputsUnread !== null && item.lands !== "none"
      ? {
          kind: "refused",
          line: workWords.outputsUnreadRefused(item.outputsUnread),
        }
      : undefined;
  /**
   * A landing refused before it starts: one whose outputs did not read
   * ({@link outputsUnreadRefused}); a branch or a pull request whose push
   * will be refused (landing.ts `branchPushCheck`; a landing on its base
   * checks inside `land`). The refused landing, or nothing.
   */
  const refusedBefore = async (
    workspace: WorkspaceRow,
    item: WorkItemRow
  ): Promise<Extract<Landed, { kind: "refused" }> | undefined> => {
    const unread = outputsUnreadRefused(item);
    if (unread) {
      return unread;
    }
    if (item.lands !== "branch" && item.lands !== "pr") {
      return;
    }
    const branch = landingBranch(item);
    const refused = await branchPushCheck(
      lifetime,
      runIn(workspace, item),
      branch,
      lastBranchPush(item)
    );
    return refused
      ? {
          kind: "refused",
          line: refusedLine(
            refused,
            { head: "Not pushed", target: `branch ${branch}` },
            workspace,
            machineName(db, workspace.machineId)
          ),
        }
      : undefined;
  };

  return {
    /** While item `itemId`'s landing waits (a shared machine slot, a pause, its turn to land): what its status says, and since when ({@link landingWait}). */
    landingWaitOf: (itemId: string): LandingWait | null =>
      landingWaits.get(itemId) ?? null,
    landingWait,
    landingRuns,
    /** The items whose landing this hub process runs now ({@link landingStops}). */
    landingItems: (): string[] => [...landingStops.keys()],
    stopLanding,
    settleLanding,
    runIn,
  };
};
