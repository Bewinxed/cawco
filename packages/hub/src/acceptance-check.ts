/**
 * A finished task is checked once, by the decider its project's decision rules
 * name for Marking tasks done, as a check nested under the work it checks
 * (owner, 2026-12-08, decisions/judging-finished-work: "That decider checks
 * each finished task"). Its shape is the design check's (design-verify.ts):
 * a held finish, one reviewer, findings back to the worker.
 *
 * - **When.** A task attempt's `finish_item` (work-items.ts `finishHeld`),
 *   before it lands, once it states every acceptance criterion of its task
 *   met or not shown yet. A criterion stated unmet sends the finish back to
 *   the worker to fix ({@link unmetText}), whoever decides. A landing starts
 *   nothing; a delegation with no task, or a task with no criteria, is never
 *   checked; a coordinator's whole closes on its parts.
 * - **Who.** Caw, the Advisor, Common practice or an agent he added
 *   (core decides-lines.ts `doneLineOf`): one reviewer on that decider's
 *   harness and model (its delegate type, or Caw's settings for the
 *   project), its parent the worker's item, nested in the rails under the
 *   worker's session, which nests under the session that asked
 *   (work-item-state.ts `verifierParent`). You and the people he added
 *   review in his review stage; The agent's session marks the task itself
 *   (dispatch.ts `acceptanceOf`). A decider that can't run sends the task
 *   to his review stage, in Decision rules' words ("Advisor can't run: …").
 * - **What it reads.** The task, the item's brief and every later message
 *   its asker sent, the worker's whole tree against its base (its
 *   workspace cut from the worker's, the tree's uncommitted part as one
 *   patch, tree-snapshot.ts), then the worker's evidence, read after it
 *   forms its own findings.
 *   An attempt reopened after it landed is judged over everything it
 *   landed and what it adds now ({@link landedBefore}).
 * - **Rounds.** Findings go back to the worker as one message, each unmet
 *   criterion with what is wrong and where, and on the task as the
 *   reviewer's comment; the worker's chip says it is fixing them. Its next
 *   `finish_item`, its tree or its evidence changed, goes to the same
 *   reviewer while its session stays live:
 *   the new tree as one patch against the commit its clone was cut at. A
 *   pass runs the worker's held finish itself, so it lands, and its task
 *   is marked done by the decider (dispatch.ts `settle`).
 * - **Not shown yet.** A criterion only the landed work can show stays
 *   open: once the work lands the same reviewer is asked to check it
 *   against the landed commit ({@link AcceptanceCheck.landed}), and its
 *   word moves the task. With the reviewer gone, the task waits in his
 *   review stage with what will show it.
 * - **Ends.** A reviewer that ends with no verdict fails its round, and the
 *   worker is told to call finish_item again. A worker that ends while
 *   checked, or while it fixes, stops its reviewer. A hub that restarts
 *   keeps every round (the rows), and the chips say so again.
 */

import type { Member } from "@cawco/core/decides";
import { sessionLink } from "@cawco/core/references";
import { SAFE_GIT_SHELL } from "@cawco/core/safe-git";
import { shellQuote } from "@cawco/core/shell-quote";
import { shortSha } from "@cawco/core/short-id";
import { isHubParent } from "@cawco/core/triggers";
import { unhandled } from "@cawco/core/unhandled";
import { judgedWords } from "@cawco/core/words/judged";
import { triggerWords } from "@cawco/core/words/triggers";
import { workWords } from "@cawco/core/words/work";
import { ElysiaStatus } from "elysia";
import type { DbShape } from "./db";
import type { AcceptanceCheckRow } from "./db/acceptance-checks";
import type { WorkItemRow } from "./db/project-work";
import type {
  AcceptanceJudged,
  AcceptanceStatement,
  AcceptanceVerdict,
  DelegateCall,
  WorkItemSubmission,
} from "./db/stored-types";
import type { Run } from "./design-system";
import { earlierBlock, metWord, statementOf } from "./landing-run";
import type { ProblemsOf } from "./refusal";
import { criteriaOf } from "./task-file";
import { hubActor, type Tasks } from "./tasks";
import {
  type CloneAt,
  commandIn,
  dropPatch,
  snapshotTree,
  type TreeSnapshot,
} from "./tree-snapshot";
import { isLive, type Parent, verifierParent } from "./work-item-state";
import type { HubStart, WorkItems } from "./work-items";

/** What a reviewer's brief opens with. */
const REVIEWER_BRIEF = "You are the acceptance check";
/** The patch's name in the reviewer's `$TMPDIR/inputs/`, by round. */
const patchName = (round: number): string =>
  round === 1 ? "acceptance-check.patch" : `acceptance-check-${round}.patch`;

/** How a decider runs a check: the request fields that pick its harness and model. */
export type CheckRuns = Pick<DelegateCall, "harness" | "model" | "type">;

/** Whether a decider can run a check now: how, or why not in Decision rules' words. */
export type CheckReach =
  { ok: true; runs: CheckRuns } | { ok: false; reason: string };

/** What a finished attempt's check came to (dispatch.ts `acceptanceOf`). */
export type CheckOutcome =
  /** Every criterion met: marked done by `by`. */
  | { by: string; kind: "done" }
  /** A round runs on the landed work: the task stays until its word. */
  | { kind: "stay" }
  /** Waits for him: why, and what the task is told. */
  | { comment?: string; kind: "you"; why: string }
  /** Back to work: a criterion unmet once the work landed. */
  | { kind: "todo"; why: string };

export interface AcceptanceCheckDeps {
  /** What the check of work item `itemId` waits on now, as its worker reads it (check-waits.ts); undefined when it waits on nothing. */
  readonly checkWaits: (itemId: string) => string | undefined;
  readonly db: Pick<
    DbShape,
    | "acceptanceChecks"
    | "getInstancesByIds"
    | "landingsOf"
    | "project"
    | "sentBy"
    | "workItem"
    | "workItemTexts"
    | "workspacesNamed"
  >;
  /** The member the project's Decision rules name for marking tasks done (dispatch.ts `placement.acceptanceBy`). */
  readonly decider: (projectId: string) => Promise<Member>;
  /** What an item made, named by each thing's link (linked.ts `reportLines`); empty when it made none. */
  readonly madeLines: (item: WorkItemRow) => string;
  /** Whether `member` can run a check for the project now, and on what. */
  readonly reach: (member: Member, projectId: string) => CheckReach;
  /** Runs a command, inside the named workspace's boundary (design-system.ts `Run`). */
  readonly run: Run;
  /** Moves the worker's task again once a round on the landed work is judged (dispatch.ts `settle`). */
  readonly settle: (item: WorkItemRow) => void;
  readonly tasks: Pick<Tasks, "comment" | "get">;
  readonly workItems: {
    finishItem: (
      instanceId: string,
      request: WorkItemSubmission
    ) => ReturnType<WorkItems["finishItem"]>;
    handFromHub: WorkItems["handFromHub"];
    handMocks: WorkItems["handMocks"];
    holdWords: (itemId: string, words: string | null) => void;
    judgedMocks: WorkItems["judgedMocks"];
    sentBack: WorkItems["sentBack"];
    startForHub: (
      request: Omit<HubStart, "reuse">,
      parent: Parent
    ) => ReturnType<WorkItems["startForHub"]>;
    stopForHub: (itemId: string, why: string) => void;
    tellSession: (instanceId: string, content: string) => void;
  };
}

/** Whether `member` checks finished tasks itself (core decides-lines.ts `doneLineOf`). */
const checks = (member: Member): boolean => {
  switch (member.type) {
    case "caw":
    case "advisor":
    case "practice":
    case "agent":
      return true;
    case "you":
    case "person":
    case "channel":
    case "asker":
      return false;
    default:
      return unhandled("member type", member);
  }
};

/** A worker's statement of each criterion, as its brief and the reviewer read it. */
const statedLines = (
  stated: readonly AcceptanceStatement[] | undefined
): string =>
  (stated ?? [])
    .map((one) => `- ${metWord(one.met)}: ${one.line} (${one.evidence})`)
    .join("\n");

/** The criteria a verdict left to the landed work, each with what will show it. */
const notShownOf = (verdict: AcceptanceVerdict | null): AcceptanceJudged[] =>
  (verdict?.criteria ?? []).filter((one) => one.met === "not shown yet");

/** The criteria a verdict found unmet. */
const unmetOf = (verdict: AcceptanceVerdict | null): AcceptanceJudged[] =>
  (verdict?.criteria ?? []).filter((one) => one.met === false);

/** A list of criteria, one `- ` line each. */
const listed = (lines: readonly string[]): string =>
  lines.map((line) => `- ${line}`).join("\n");

/**
 * A reviewer's clone put back at its own branch before its item ends: only
 * while HEAD is the commit it was cut at, every round's patch taken back
 * out (tracked files reset, the files a patch added removed), then its
 * workspace's branch checked out again.
 */
const RESTORE = (base: string, branch: string): string =>
  [
    SAFE_GIT_SHELL,
    "set -e",
    `[ "$(git rev-parse HEAD)" = ${shellQuote(base)} ] || exit 0`,
    "git checkout --quiet --force HEAD -- .",
    "git clean -fdq",
    `git checkout --quiet ${shellQuote(branch)}`,
  ].join("\n");

/** A task that could not be read: what stops the finish. */
type TaskUnread = ProblemsOf<ReturnType<Tasks["get"]>>;

/** The task an attempt's finish is checked against, its criteria and its worker's clone. */
interface Subject {
  criteria: string[];
  projectId: string;
  task: { description: string; id: string; title: string };
  taskId: string;
  workspace: CloneAt & { base: string };
}

export const createAcceptanceCheck = (deps: AcceptanceCheckDeps) => {
  const { db, workItems } = deps;

  const comment = async (
    round: Pick<AcceptanceCheckRow, "projectId" | "taskId">,
    text: string,
    why: string
  ): Promise<void> => {
    const unwritten = (words: string) =>
      console.warn(
        `[acceptance-check] ${round.taskId}: its comment was not written: ${words}`
      );
    try {
      const written = await deps.tasks.comment(
        round.projectId,
        round.taskId,
        text,
        hubActor(why)
      );
      if (written instanceof ElysiaStatus) {
        unwritten(written.response.detail);
      }
    } catch (error) {
      unwritten(error instanceof Error ? error.message : String(error));
    }
  };

  /** The live session of a live item, or nothing. */
  const liveSession = (itemId: string | null): WorkItemRow | undefined => {
    const item = itemId ? db.workItem(itemId) : undefined;
    return item && isLive(item.state) ? item : undefined;
  };

  /** The rounds' reviewer, while its session takes the next one: the same decider, before any landing. */
  const warmReviewer = (
    latest: AcceptanceCheckRow | undefined,
    member: Member
  ): WorkItemRow | undefined =>
    latest && latest.decider === member.id && latest.landedSha === null
      ? liveSession(latest.checkerItemId)
      : undefined;

  /** What the worker's asker wrote it after its brief, since `since`: one block each. */
  const askerSaid = (item: WorkItemRow, since: Date | null): string => {
    if (!item.parentInstanceId || isHubParent(item.parentInstanceId)) {
      return "";
    }
    return db
      .sentBy(item.instanceId, item.parentInstanceId)
      .filter((sent) => since === null || sent.acceptedAt > since)
      .map(
        (sent) =>
          `On ${sent.acceptedAt.toISOString().slice(0, 16).replace("T", " ")} UTC:\n\n${sent.text}`
      )
      .join("\n\n---\n\n");
  };

  /**
   * What `item` landed on its base before this hand-in, each landing's diff
   * to read as part of the attempt's change: a follow-up that reopened it
   * adds to those, and the change on its tree alone need not meet a
   * criterion they already do. Empty for one that never landed.
   */
  const landedBefore = (item: WorkItemRow): string => {
    const diffs = db
      .landingsOf(item.id)
      .flatMap(({ onto, sha }) =>
        onto ? [`\`git diff ${onto} ${sha}\``] : []
      );
    return diffs.length === 0
      ? ""
      : ` This attempt has landed before, and what it landed is part of the change you judge, already in the tree you read: ${diffs.join(", ")}, oldest first. A criterion those landings meet, and the tree still does, is met.`;
  };

  /** The task an attempt's finish is checked against, its criteria and its worker's clone; nothing when it is not checked; its task's refused read. */
  const subjectOf = async (
    item: WorkItemRow
  ): Promise<Subject | undefined | TaskUnread> => {
    const { projectId, taskId } = item;
    if (!(projectId && taskId && db.project(projectId))) {
      return;
    }
    const task = await deps.tasks.get(projectId, taskId);
    if (task instanceof ElysiaStatus) {
      return task;
    }
    const criteria = criteriaOf(task.acceptance);
    const [workspace] = db.workspacesNamed(item.workspaceId);
    if (criteria.length === 0 || task.parts.length > 0 || !workspace) {
      return;
    }
    return { projectId, taskId, task, criteria, workspace };
  };

  /** The worker's evidence as a reviewer reads it: what it handed in now and what it named it made, then what it handed in before that this does not repeat (landing-run.ts `earlierBlock`). */
  const evidenceOf = (
    item: WorkItemRow,
    submission: WorkItemSubmission
  ): string =>
    `${submission.summary.trim() || "(no summary)"}\n\n${statedLines(submission.acceptance)}${deps.madeLines(item)}${earlierBlock((db.workItemTexts(item.id).handedIn ?? []).slice(0, -1), submission)}`;

  /** The reviewer's first brief: the task, what the worker was asked, the change, how to judge, how to answer, then the worker's evidence. */
  const briefOf = (
    item: WorkItemRow,
    subject: Subject,
    submission: WorkItemSubmission,
    at: TreeSnapshot
  ): string => {
    const { task, criteria, workspace } = subject;
    const project = db.project(subject.projectId)?.name ?? subject.projectId;
    const asked = db.workItemTexts(item.id).brief?.trim() || "(none kept)";
    const later = askerSaid(item, null);
    const setUp = at.patch
      ? `Run \`git apply --binary "$TMPDIR/inputs/${patchName(1)}"\` first: what the worker has not committed yet. Then read the whole change with \`git diff origin/${workspace.base}\` and \`git status\`.`
      : `Read the whole change with \`git diff origin/${workspace.base}...${at.head}\`.`;
    return [
      `${REVIEWER_BRIEF} for project “${project}”. A worker session says it has met every acceptance criterion of ${task.id} “${task.title}”. Before its work lands, you judge whether its whole change does. You never edit or fix the work: you judge, and the worker fixes.`,
      `## The task\n\n${task.description.trim() || "(no description)"}\n\nAcceptance criteria:\n\n${listed(criteria)}`,
      `## What the worker was asked\n\nIts brief:\n\n${asked}${later ? `\n\nWhat the session that asked wrote it since, oldest first:\n\n${later}` : ""}`,
      `## The change\n\nThe worker's work sits on commit ${at.head}, on top of origin/${workspace.base}; its objects are in your clone, which is checked out at it, detached. ${setUp}${at.mocks}${landedBefore(item)}`,
      `## How\n\nForm your own findings first, from the change itself: for each criterion, read the code it touches and run what proves it (the task's checks, and the build, lint and type check the repository's instructions name). Only then read the worker's evidence at the end of this brief, and test each claim in it against what you found. A criterion is met when the change makes it true now. Not met: say what is wrong and where (a file and line, a command and its output). Not shown yet: only when nothing but the landed work can show it (a release, a deploy, a live service), saying what will show it.`,
      `## Your answer\n\nCall acceptance_verdict once: every criterion word for word, each with \`met\` (true, false, or "not shown yet") and its note, and a summary. Then end your turn. When one is not met, the worker fixes it, and its next hand-in comes to you as a message: judge that round the same way. When one is not shown yet, a message asks you to check it once the work lands. The hub finishes your item.`,
      `## The worker's evidence (read last)\n\n${evidenceOf(item, submission)}`,
    ].join("\n\n");
  };

  /** A later round, said to the reviewer that took the first: the new tree, what its asker wrote since, the worker's new evidence. */
  const roundText = (
    item: WorkItemRow,
    taskId: string,
    round: number,
    base: string,
    since: Date,
    submission: WorkItemSubmission,
    { mocks, patch }: Pick<TreeSnapshot, "mocks" | "patch">
  ): string => {
    const later = askerSaid(item, since);
    const setUp = patch
      ? `Its whole change is now one patch from the commit your clone was cut at: run \`git checkout --quiet --force ${base} -- . && git clean -fdq && git apply --binary "$TMPDIR/inputs/${patchName(round)}"\`.`
      : `Its tree is now the commit your clone was cut at, ${base}: run \`git checkout --quiet --force ${base} -- . && git clean -fdq\`.`;
    return [
      `Round ${round} of the acceptance check of ${taskId}: the worker fixed what you found and handed in again. ${setUp}${mocks}${landedBefore(item)}`,
      ...(later
        ? [
            `What the session that asked wrote it since, oldest first:\n\n${later}`,
          ]
        : []),
      `Judge every criterion again as before, forming your own findings first, then read its evidence:\n\n${evidenceOf(item, submission)}`,
      "Call acceptance_verdict once, then end your turn.",
    ].join("\n\n");
  };

  /** The round as filed: the worker's tree at `at`, taken by `checkerItemId` once it is known. */
  const roundRow = (
    item: WorkItemRow & { projectId: string; taskId: string },
    member: Member,
    at: TreeSnapshot,
    base: string,
    submission: WorkItemSubmission
  ): AcceptanceCheckRow => ({
    id: crypto.randomUUID(),
    projectId: item.projectId,
    taskId: item.taskId,
    itemId: item.id,
    decider: member.id,
    deciderName: member.name,
    tree: at.tree,
    head: at.head,
    base,
    checkerItemId: null,
    landedSha: null,
    state: "checking",
    submission,
    verdict: null,
    failure: null,
    createdAt: new Date(),
    endedAt: null,
  });

  /** A round that could not start: filed failed with why, so the finish goes on and the task comes to him (dispatch.ts `acceptanceOf`). */
  const cannotStart = (
    round: AcceptanceCheckRow,
    reason: string
  ): undefined => {
    db.acceptanceChecks.put({
      ...round,
      state: "failed",
      failure: reason,
      endedAt: new Date(),
    });
    console.warn(
      `[acceptance-check] ${round.taskId}: attempt ${round.itemId}'s check did not start: ${reason}`
    );
  };

  /** Starts a fresh reviewer on round 1 of the worker's tree `at`; answers what the worker's finish_item says, or nothing when the finish goes on. */
  const firstRound = async (
    item: WorkItemRow & { projectId: string; taskId: string },
    subject: Subject,
    member: Member,
    submission: WorkItemSubmission,
    at: TreeSnapshot
  ): Promise<string | undefined> => {
    const { workspace } = subject;
    const round = roundRow(item, member, at, at.head, submission);
    const reached = deps.reach(member, item.projectId);
    if (!reached.ok) {
      return cannotStart(round, reached.reason);
    }
    db.acceptanceChecks.put(round);
    const failed = (detail: string): undefined => {
      db.acceptanceChecks.set(round.id, {
        state: "failed",
        failure: judgedWords.cantRun(member.name, detail),
        endedAt: new Date(),
      });
    };
    try {
      const begun = await workItems.startForHub(
        {
          title: "Acceptance check",
          notice: triggerWords.check(sessionLink(item.instanceId, item.title)),
          prompt: briefOf(item, subject, submission, at),
          lands: "none",
          cwd: workspace.path,
          machineId: workspace.machineId,
          // Kept work (Caw's, let finish as you turned him off) finishes
          // with its check, as yours does.
          origin: item.origin === "kept" ? "you" : item.origin,
          mayStart: [],
          ...reached.runs,
          detachAt: { commit: at.head, workspace: workspace.id },
          ...(at.patch ? { inputs: [at.patch] } : {}),
        },
        verifierParent("acceptance", {
          instanceId: item.instanceId,
          itemId: item.id,
          projectId: item.projectId,
          machineId: workspace.machineId,
          cwd: workspace.path,
        })
      );
      if (begun instanceof ElysiaStatus) {
        return failed(begun.response.detail);
      }
      db.acceptanceChecks.set(round.id, { checkerItemId: begun.item.id });
    } catch (error) {
      return failed(error instanceof Error ? error.message : String(error));
    }
    return checking(item, member, 1);
  };

  /** Hands round `count`, the worker's tree `at` against the commit the reviewer's clone was cut at, to the reviewer that took the rounds before; answers what the worker's finish_item says. */
  const laterRound = async (
    item: WorkItemRow & { projectId: string; taskId: string },
    subject: Subject,
    member: Member,
    submission: WorkItemSubmission,
    latest: AcceptanceCheckRow,
    reviewer: WorkItemRow,
    count: number,
    at: TreeSnapshot
  ): Promise<string | undefined> => {
    const unhanded =
      at.patch &&
      (await workItems.handFromHub(
        reviewer.instanceId,
        {
          id: reviewer.parentInstanceId ?? "",
          machineId: subject.workspace.machineId,
          projectId: item.projectId,
        },
        [at.patch]
      ));
    // Its story files are in no patch, and the reviewer's clone has the last round's.
    const refused =
      unhanded || (await workItems.handMocks(reviewer, subject.workspace.id));
    if (refused) {
      return `Your change could not be handed to the acceptance check: ${refused.response.detail}. Call finish_item again.`;
    }
    db.acceptanceChecks.put({
      ...roundRow(item, member, at, latest.base, submission),
      checkerItemId: reviewer.id,
    });
    workItems.tellSession(
      reviewer.instanceId,
      roundText(
        item,
        item.taskId,
        count,
        latest.base,
        latest.createdAt,
        submission,
        at
      )
    );
    return checking(item, member, count);
  };

  /** A round under way: said on the worker's chip, and what its finish_item answers. */
  const checking = (
    item: WorkItemRow & { taskId: string },
    member: Member,
    round: number
  ): string => {
    workItems.holdWords(item.id, judgedWords.beingChecked(member.name));
    console.log(
      `[acceptance-check] ${item.taskId}: attempt ${item.id}, round ${round}, goes to ${member.id}`
    );
    return `Not yet: Decision rules give Marking tasks done to ${member.name}, so it checks your whole change against the task's acceptance criteria before it lands. What it finds unmet comes back to you as one message: fix each and call finish_item again. On a pass the hub finishes your item itself. End your turn now.`;
  };

  /** What sends a finish back for criteria the worker stated unmet: each listed, to fix, to state not shown yet, or to finish blocked. */
  const unmetText = (lines: readonly string[]): string =>
    `Not yet: you stated ${lines.length === 1 ? "this acceptance criterion" : `these ${lines.length} acceptance criteria`} unmet:\n\n${listed(lines)}\n\nFix each, then call finish_item again with it met. One that only the landed work can show (a release, a deploy): state it \`met: "not shown yet"\`, its \`evidence\` saying what will show it. One you cannot meet: finish with \`blocked\`.`;

  /** The round a reviewer judges now; refused to any other session. */
  const openRoundOf = (actor: {
    workItemId?: string | null;
  }): AcceptanceCheckRow => {
    const round = actor.workItemId
      ? db.acceptanceChecks.ofChecker(actor.workItemId)
      : undefined;
    if (!round) {
      throw new Error(
        "acceptance_verdict is an acceptance check's reviewer's alone; this session runs none."
      );
    }
    if (round.state !== "checking") {
      throw new Error(
        `This round's verdict is in already (${round.state}): the next round comes to you as a message.`
      );
    }
    return round;
  };

  /** The criteria a round judges: every one of the task's before landing, the ones left to the landed work after. */
  const judgedIn = async (
    round: AcceptanceCheckRow
  ): Promise<string[] | TaskUnread> => {
    if (round.landedSha !== null) {
      const before = db.acceptanceChecks.passedBeforeLanding(round.itemId);
      return notShownOf(before?.verdict ?? null).map((one) => one.line);
    }
    const task = await deps.tasks.get(round.projectId, round.taskId);
    return task instanceof ElysiaStatus ? task : criteriaOf(task.acceptance);
  };

  /** A verdict's problem: a criterion it left out, or one left to the landed work after it landed; nothing when it reads. */
  const verdictProblem = (
    round: AcceptanceCheckRow,
    criteria: readonly string[],
    verdict: AcceptanceVerdict
  ): string | undefined => {
    const judged = criteria.map((line) => ({
      line,
      said: statementOf(verdict.criteria, line),
    }));
    const missing = judged.filter((one) => !one.said);
    if (missing.length > 0) {
      return `Judge every criterion, word for word as the task writes it. Missing:\n\n${listed(missing.map((one) => one.line))}`;
    }
    if (
      round.landedSha !== null &&
      judged.some((one) => one.said?.met === "not shown yet")
    ) {
      return "The work has landed: judge each of these met or not (true or false).";
    }
    const bare = judged.filter(
      (one) => one.said?.met !== true && !one.said?.note.trim()
    );
    return bare.length > 0
      ? `Say in its note what is wrong and where, or what will show it:\n\n${listed(bare.map((one) => one.line))}`
      : undefined;
  };

  /**
   * The reviewer's clone put back at its own branch before its item ends
   * ({@link RESTORE}). One that could not be is left as it is: its
   * finish_item names what is left, and its workspace holds it.
   */
  const restore = async (
    reviewer: { id: string; workItemId?: string | null },
    base: string
  ): Promise<void> => {
    const mine = reviewer.workItemId
      ? db.workItem(reviewer.workItemId)
      : undefined;
    const [workspace] = mine ? db.workspacesNamed(mine.workspaceId) : [];
    if (workspace?.state !== "active") {
      return;
    }
    try {
      await commandIn(
        deps.run,
        workspace,
        RESTORE(base, workspace.branch),
        workspace.branch
      );
    } catch (error) {
      console.warn(
        `[acceptance-check] reviewer ${reviewer.id}'s clone was not put back at ${workspace.branch}: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  };

  /** The worker's held finish run as it asked, once a round passed (landing, its task moved). */
  const finishWorker = (round: AcceptanceCheckRow): void => {
    const worker = liveSession(round.itemId);
    if (!(worker && round.submission)) {
      return;
    }
    const { instanceId } = worker;
    workItems
      .finishItem(instanceId, round.submission)
      .then((text) => {
        if (text instanceof ElysiaStatus) {
          workItems.tellSession(
            instanceId,
            `Your change passed the acceptance check, and its finish could not run: ${text.response.detail}. Call finish_item again.`
          );
        } else if (db.workItem(round.itemId)?.state !== "done") {
          workItems.tellSession(instanceId, text);
        }
      })
      .catch((error: unknown) =>
        workItems.tellSession(
          instanceId,
          `Your change passed the acceptance check, and its finish could not run: ${error instanceof Error ? error.message : String(error)}. Call finish_item again.`
        )
      );
  };

  /** The reviewer's own item finished, its clone put back first. */
  const finishReviewer = async (
    actor: { id: string; workItemId?: string | null },
    round: AcceptanceCheckRow,
    headline: string,
    summary: string
  ) => {
    await restore(actor, round.base);
    return await workItems.finishItem(actor.id, { headline, summary });
  };

  /**
   * The work landed with criteria only it can show: its reviewer, while
   * its session stays live, checks them against the landed commit, and
   * the task waits for its word; with none, the task waits for him with
   * what will show each.
   */
  const landed = (
    item: WorkItemRow,
    passed: AcceptanceCheckRow,
    open: AcceptanceJudged[]
  ): CheckOutcome => {
    const rows = open.map((one) => ({ line: one.line, note: one.note }));
    const reviewer = liveSession(passed.checkerItemId);
    if (!reviewer) {
      return {
        kind: "you",
        why: judgedWords.moved.notShown(open.length),
        comment: judgedWords.notShownYet(rows),
      };
    }
    const sha = item.landedSha ?? passed.head;
    db.acceptanceChecks.put({
      ...passed,
      id: crypto.randomUUID(),
      landedSha: sha,
      state: "checking",
      submission: null,
      verdict: null,
      createdAt: new Date(),
      endedAt: null,
    });
    workItems.tellSession(
      reviewer.instanceId,
      `The worker's change to ${passed.taskId} landed as ${shortSha(sha)}${item.landedOnto ? ` on top of ${shortSha(item.landedOnto)}` : ""}. Check what it could not show before, against the landed work:\n\n${judgedWords.unmetComment(rows)}\n\nThen call acceptance_verdict with each of these met or not (true or false) and its note, and end your turn.`
    );
    return { kind: "stay" };
  };

  /** Whether two hand-ins say the same to a reviewer: the summary, each criterion's statement and what each named it made, what {@link roundText} hands it. */
  const sameEvidence = (
    before: WorkItemSubmission | null,
    now: WorkItemSubmission
  ): boolean =>
    before?.summary === now.summary &&
    Bun.deepEquals(before.acceptance, now.acceptance) &&
    Bun.deepEquals(before.artifacts, now.artifacts) &&
    Bun.deepEquals(before.links, now.links);

  /**
   * The next round on the worker's tree as it stands: none when a pass
   * holds for it, the findings again when neither it nor the worker's
   * evidence changed since them (a finding may be on the evidence alone),
   * else to the warm reviewer or a fresh one. Answers what its finish_item
   * says.
   */
  const nextRound = async (
    item: WorkItemRow & { projectId: string; taskId: string },
    subject: Subject,
    member: Member,
    submission: WorkItemSubmission,
    latest: AcceptanceCheckRow | undefined
  ): Promise<string | undefined> => {
    const reviewer = warmReviewer(latest, member);
    const count = reviewer ? db.acceptanceChecks.rounds(item.id) + 1 : 1;
    const at = await snapshotTree(
      deps.run,
      subject.workspace,
      patchName(count),
      {
        mocks: workItems.judgedMocks,
        ...(reviewer && latest ? { against: latest.base } : {}),
      }
    );
    try {
      const same = latest?.tree === at.tree && latest.landedSha === null;
      if (same && latest.state === "passed") {
        return;
      }
      if (
        same &&
        latest.state === "unmet" &&
        reviewer &&
        sameEvidence(latest.submission, submission)
      ) {
        return `${latest.deciderName}'s findings on this change are still open: nothing changed since. Fix each, then call finish_item again:\n\n${judgedWords.unmetComment(unmetOf(latest.verdict))}`;
      }
      return reviewer && latest
        ? await laterRound(
            item,
            subject,
            member,
            submission,
            latest,
            reviewer,
            count,
            at
          )
        : await firstRound(item, subject, member, submission, at);
    } finally {
      // Copied into the reviewer's inputs, or not needed.
      if (at.patch) {
        await dropPatch(deps.run, subject.workspace, at.patch).catch(
          (error: unknown) =>
            console.warn(
              `[acceptance-check] ${subject.taskId}: ${at.patch} was not removed: ${error instanceof Error ? error.message : String(error)}`
            )
        );
      }
    }
  };

  /** A verdict on the criteria the landed work shows: the reviewer's item finishes, and the worker's task moves on it. */
  const landedVerdict = async (
    actor: { id: string; workItemId?: string | null },
    round: AcceptanceCheckRow & { landedSha: string },
    verdict: AcceptanceVerdict,
    unmet: number
  ) => {
    const finished = await finishReviewer(
      actor,
      round,
      unmet === 0
        ? `Every acceptance criterion of ${round.taskId} met once the work landed.`
        : `${unmet} acceptance ${unmet === 1 ? "criterion" : "criteria"} of ${round.taskId} unmet once the work landed.`,
      verdict.summary
    );
    const worker = db.workItem(round.itemId);
    if (worker) {
      deps.settle(worker);
    }
    return finished;
  };

  /** A not-met before landing: the worker told, as one message, and its chip says it fixes them; the reviewer waits for the next round. */
  const unmetVerdict = (
    round: AcceptanceCheckRow,
    verdict: AcceptanceVerdict,
    unmet: AcceptanceJudged[]
  ): string => {
    const worker = liveSession(round.itemId);
    if (worker) {
      workItems.holdWords(worker.id, judgedWords.fixing(unmet.length));
      workItems.sentBack(
        worker,
        `${round.deciderName} checked your change on ${shortSha(round.head)} against the task's acceptance criteria. Each of these is unmet; fix it before the work lands:\n\n${judgedWords.unmetComment(unmet)}\n\n${verdict.summary}\n\nFix each, then call finish_item again: the same check takes your next hand-in.`,
        workWords.criteriaUnmet(round.deciderName),
        unmet.map(({ line }) => line)
      );
    }
    return `Recorded: ${unmet.length} unmet. The worker fixes them, and its next hand-in comes to you as a message. End your turn.`;
  };

  /** A pass before landing: the worker's held finish runs; the reviewer finishes, or waits to check what only the landed work shows. */
  const passedVerdict = async (
    actor: { id: string; workItemId?: string | null },
    round: AcceptanceCheckRow,
    verdict: AcceptanceVerdict
  ) => {
    workItems.holdWords(round.itemId, null);
    finishWorker(round);
    if (notShownOf(verdict).length > 0) {
      return "Recorded. The work lands now; once it has, a message asks you to check what it could not show before. End your turn.";
    }
    return await finishReviewer(
      actor,
      round,
      `Every acceptance criterion of ${round.taskId} met.`,
      verdict.summary
    );
  };

  /** A reviewer's item ended with its round open: the round fails, and its worker hears it, or, once landed, its task moves. */
  const reviewerEnded = (taken: AcceptanceCheckRow, item: WorkItemRow) => {
    const how = `ended ${item.state}${item.error ? ` (${item.error.split("\n")[0]})` : ""}`;
    db.acceptanceChecks.set(taken.id, {
      state: "failed",
      failure: judgedWords.endedUnjudged(taken.deciderName, how),
      endedAt: new Date(),
    });
    const worker = db.workItem(taken.itemId);
    if (taken.landedSha !== null) {
      if (worker) {
        deps.settle(worker);
      }
      return;
    }
    workItems.holdWords(taken.itemId, null);
    if (worker && isLive(worker.state)) {
      workItems.sentBack(
        worker,
        `The acceptance check of your change ${how} with no verdict. Call finish_item again to check it again.`
      );
    }
  };

  /** A worker's item ended: an open round fails, and its reviewer stops, unless its work landed with criteria left for that reviewer. */
  const workerEnded = (latest: AcceptanceCheckRow, item: WorkItemRow) => {
    workItems.holdWords(item.id, null);
    if (latest.state === "checking" && latest.landedSha === null) {
      db.acceptanceChecks.set(latest.id, {
        state: "failed",
        failure: `the attempt ended ${item.state} while it was checked`,
        endedAt: new Date(),
      });
    }
    const waitsForLanding =
      item.state === "done" &&
      latest.state === "passed" &&
      notShownOf(latest.verdict).length > 0;
    if (
      latest.checkerItemId &&
      !waitsForLanding &&
      liveSession(latest.checkerItemId)
    ) {
      workItems.stopForHub(
        latest.checkerItemId,
        `the attempt it checked ended ${item.state}`
      );
    }
  };

  return {
    /**
     * work-items.ts `finishHeld`: the words a `finish_item` answers while
     * its criteria are unmet or a reviewer checks it, or nothing to go on;
     * the problem of a task that could not be read.
     */
    async hold(
      item: WorkItemRow,
      submission: WorkItemSubmission
    ): Promise<string | undefined | TaskUnread> {
      const subject = await subjectOf(item);
      if (!subject || subject instanceof ElysiaStatus) {
        return subject;
      }
      const unmet = subject.criteria.filter(
        (line) => statementOf(submission.acceptance, line)?.met === false
      );
      if (unmet.length > 0) {
        return unmetText(unmet);
      }
      const member = await deps.decider(subject.projectId);
      if (!checks(member)) {
        return;
      }
      const latest = db.acceptanceChecks.latest(item.id);
      if (latest?.state === "checking") {
        return [
          `Your change is still being checked by ${latest.deciderName}; its word comes to you.`,
          deps.checkWaits(item.id),
          "End your turn.",
        ]
          .filter(Boolean)
          .join(" ");
      }
      return await nextRound(
        { ...item, projectId: subject.projectId, taskId: subject.taskId },
        subject,
        member,
        submission,
        latest
      );
    },

    /** work-items.ts `checkHeld`: a reviewer judges the item's change now, or the item is a reviewer waiting for its worker's next round or its landing. */
    held(itemId: string): boolean {
      const latest = db.acceptanceChecks.latest(itemId);
      if (latest?.state === "checking" && latest.landedSha === null) {
        return true;
      }
      const taken = db.acceptanceChecks.ofChecker(itemId);
      if (!taken || taken.landedSha !== null) {
        return false;
      }
      return (
        taken.state === "unmet" ||
        (taken.state === "passed" && notShownOf(taken.verdict).length > 0)
      );
    },

    /** The session judging item `itemId`'s change now, once it started; undefined while none does. */
    reviewerOf(itemId: string): string | undefined {
      const latest = db.acceptanceChecks.latest(itemId);
      return latest?.state === "checking" && latest.checkerItemId
        ? db.workItem(latest.checkerItemId)?.instanceId
        : undefined;
    },

    /**
     * What a finished attempt's check came to, as its task moves
     * (dispatch.ts `acceptanceOf`, for a decider that checks): done by the
     * decider, a round on the landed work under way, back to work, or his.
     */
    outcome(item: WorkItemRow): CheckOutcome {
      const latest = db.acceptanceChecks.latest(item.id);
      if (!latest) {
        return { kind: "you", why: judgedWords.moved.review };
      }
      switch (latest.state) {
        case "checking":
          return { kind: "stay" };
        case "failed":
          return {
            kind: "you",
            why: judgedWords.moved.cameToYou(
              latest.failure ?? judgedWords.moved.review
            ),
          };
        case "unmet":
          return latest.landedSha === null
            ? { kind: "you", why: judgedWords.moved.review }
            : {
                kind: "todo",
                why: judgedWords.moved.unmetLanded(
                  latest.deciderName,
                  unmetOf(latest.verdict).length
                ),
              };
        case "passed": {
          const open = notShownOf(latest.verdict);
          return latest.landedSha !== null || open.length === 0
            ? { kind: "done", by: latest.deciderName }
            : landed(item, latest, open);
        }
        default:
          return unhandled("acceptance check state", latest.state);
      }
    },

    /** `acceptance_verdict`, from an acceptance check's reviewer alone. */
    async verdict(
      actor: { id: string; workItemId?: string | null },
      verdict: AcceptanceVerdict
    ) {
      const round = openRoundOf(actor);
      const criteria = await judgedIn(round);
      if (criteria instanceof ElysiaStatus) {
        return criteria;
      }
      const problem = verdictProblem(round, criteria, verdict);
      if (problem) {
        throw new Error(problem);
      }
      const unmet = unmetOf(verdict);
      db.acceptanceChecks.set(round.id, {
        state: unmet.length === 0 ? "passed" : "unmet",
        verdict,
        endedAt: new Date(),
      });
      if (unmet.length > 0) {
        await comment(
          round,
          judgedWords.unmetComment(unmet),
          judgedWords.fixing(unmet.length)
        );
      }
      console.log(
        `[acceptance-check] ${round.taskId}: ${unmet.length === 0 ? "passed" : `${unmet.length} unmet`}${round.landedSha ? ` once landed as ${shortSha(round.landedSha)}` : ""}, tree ${shortSha(round.tree)}`
      );
      if (round.landedSha !== null) {
        return await landedVerdict(
          actor,
          { ...round, landedSha: round.landedSha },
          verdict,
          unmet.length
        );
      }
      return unmet.length > 0
        ? unmetVerdict(round, verdict, unmet)
        : await passedVerdict(actor, round, verdict);
    },

    /**
     * A work item ended. A reviewer's with a round open fails it, and its
     * worker hears it (or, after landing, its task moves); a worker's while
     * checked or fixing stops its reviewer, unless its work landed with
     * criteria left for that reviewer to check.
     */
    itemEnded(item: WorkItemRow): void {
      const taken = db.acceptanceChecks.ofChecker(item.id);
      if (taken) {
        if (taken.state === "checking") {
          reviewerEnded(taken, item);
        }
        return;
      }
      const latest = db.acceptanceChecks.latest(item.id);
      if (latest) {
        workerEnded(latest, item);
      }
    },

    /** The hub started: each round's chip says so again (a round being checked, or a worker fixing what one found). */
    start(): void {
      for (const round of db.acceptanceChecks.open()) {
        if (round.landedSha !== null || !liveSession(round.itemId)) {
          continue;
        }
        workItems.holdWords(
          round.itemId,
          round.state === "checking"
            ? judgedWords.beingChecked(round.deciderName)
            : judgedWords.fixing(unmetOf(round.verdict).length)
        );
      }
    },
  };
};

/** The acceptance check, as the hub wires it. */
export type AcceptanceCheck = ReturnType<typeof createAcceptanceCheck>;
