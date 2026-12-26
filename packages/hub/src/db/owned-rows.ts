/**
 * What hangs off a session, a machine and a project, in one place: each
 * table that names one, the column that names it, and what happens to its
 * rows when the owner goes, folds, re-keys or is removed. Each operation
 * walks its rows here in this order ({@link walkOwned}): a plain one runs
 * the statement its kind says, a `custom` one the handler its function
 * keeps for that table, which the handler's type holds to this list. A
 * column with a foreign key is the schema's to answer; every other that
 * names an owner is listed here, or in {@link KNOWN_UNOWNED}, which
 * migrations:check holds to the schema. The two operations that hand one
 * owner's rows to another answer for every column, keyed or not: a project
 * merged into another ({@link LEFT_IN_FOLD}), a session going on in a new
 * conversation ({@link LEFT_IN_CONTINUATION}).
 */

import { getTableName, isNotNull, ne, type SQL, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { map, type NonEmptyReadonlyArray } from "effect/Array";
import { idList } from "./id-list";
import { ownerKey } from "./owner-columns";
import {
  acceptanceChecks,
  accountLeaves,
  accountSignins,
  actions,
  agents,
  artifacts,
  asks,
  awayNotes,
  browsers,
  capabilityCalls,
  cardSettlings,
  changingQuestions,
  chosenModes,
  commitMakers,
  completedTurns,
  connectionProjects,
  contextCompactions,
  contextRises,
  continuations,
  delegateEvents,
  designChecks,
  designOffers,
  designProposals,
  doneRoutesOwed,
  eventRoutes,
  externalComments,
  externalItems,
  externalWrites,
  fleetHarnessConfig,
  fleetHookHistory,
  fleetHooks,
  fleetMemoryDocProjects,
  fleetWatchCauses,
  fleetWatchHits,
  fleetWatchNotices,
  folderMoves,
  heldPicks,
  heldTriggers,
  inboundEvents,
  instanceAliases,
  instanceConversations,
  instanceForkStart,
  instanceLaunchClone,
  instanceLaunchSkills,
  instanceMayStart,
  instanceRewind,
  instanceStartingSet,
  instances,
  instanceTooling,
  keptSignIns,
  leftConversations,
  lfsRefusals,
  limitCompactions,
  limitEvents,
  limitHolds,
  limitStops,
  lineAnchors,
  loginMoves,
  machineKeys,
  mcpServers,
  memoryBriefings,
  movedFromSessions,
  moveEndings,
  moves,
  owedMoves,
  pageStoreUpdates,
  parkedAsks,
  planChanges,
  planWakes,
  presenceClients,
  presenceDevices,
  previewPasses,
  previewPorts,
  projectAccounts,
  projectBlocks,
  projectFoldsOwed,
  projectLinks,
  projectMergeTasks,
  projectNotes,
  projectOffers,
  projectPlaces,
  projects,
  projectTaskEdges,
  projectTaskFields,
  projectTaskLabels,
  projectTaskOutputs,
  projectTasks,
  projectTriggerSettings,
  purgedSessions,
  queuedTaskStarts,
  queuedWorkItems,
  reachGrants,
  relays,
  removedMachines,
  routineFindings,
  ruleState,
  rules,
  sentMessages,
  sessionIdentities,
  sessionLines,
  sessionPlanStepComments,
  sessionPlanSteps,
  sessionPlans,
  sessionPulls,
  sessionTasks,
  sessionViewed,
  shownPreviews,
  skills,
  sshMachines,
  stagePlaces,
  stageTrees,
  strandedSessions,
  streamMarks,
  taskCommentIds,
  taskInput,
  taskLinks,
  taskRuns,
  taskTriggers,
  taskWaitFlags,
  trackerLinkSyncedLabels,
  trackerLinks,
  treeStops,
  trimOffers,
  turnCuts,
  turnUsage,
  untoldWrites,
  usageBuckets,
  usageLimits,
  viewProposals,
  watches,
  workItems,
  workspaceCreates,
  workspaces,
} from "./schema";
import type { Tx } from "./tx";

/** One column that names an owner, and what each row-moving operation but a continuation does with its rows. */
interface OwnedColumn {
  readonly column: SQLiteColumn;
  /**
   * dropInstances: `delete` the rows of the sessions that go, `null` the
   * column on what only pointed at one, or `custom`. What a rolled-back
   * update's sessions did is taken back by it too: every table whose rows it
   * deletes, and no `custom` one (trial-work.ts `ownTables`).
   */
  readonly drop?: "delete" | "null" | "custom";
  /** foldProject: `move` the duplicate's rows onto the kept project; `once`: a key of the table's names the project, so a row the kept project has under it stands and the duplicate's goes; or `custom`. */
  readonly foldProject?: "move" | "once" | "custom";
  /** deleteMachine: the rows go with the machine. */
  readonly goesWithMachine?: true;
  /** dropInstances, a `delete`: the rows that stay though their session goes. */
  readonly keeps?: SQL;
  /** rekeyMachine: `move` onto the new id; `keyed`: the machine is in the row's key, so a row the new id holds keeps its place and the old one goes; or `custom`. */
  readonly rekey?: "move" | "keyed" | "custom";
  /**
   * foldProject, a `move` or `once`: the columns that name a task of the
   * project, each made the task's number in the kept one as its row moves. A
   * task that did not come (its file was gone) has no number there: the
   * column is emptied where it may be, else the row stays the duplicate's.
   */
  readonly tasks?: readonly SQLiteColumn[];
}

/**
 * What a session's rows do as it goes on in a new conversation, by the two
 * ways it does:
 *
 * - `fold` (fold.ts `foldInto`): one session, the former's row gone. `move`
 *   a former's rows onto the survivor, `once` keeps the survivor's own row
 *   where both hold one, `drop` leaves behind what `why` says is not the
 *   session's any more, or `custom`.
 * - `carry` (fold.ts `carryOn`): a session of its own, the one before it
 *   standing as it was read and never run again. `move`, `once` and `custom`
 *   as above; `live`: what is still live of it goes in the same transaction
 *   with the work it is part of (db/control.ts `handOverAll`, db/instances.ts
 *   `carryOwn`, work-items.ts `continuedIn`); or why it `stays`.
 *
 * What a fold carries, a session of its own says of too: the type's to hold.
 */
type Continued =
  | {
      readonly carry: "custom" | "live" | "move" | "once" | { stays: string };
      readonly fold: "custom" | "move" | "once";
    }
  | { readonly fold: "drop"; readonly why: string }
  | { readonly fold?: never };

/** One column that names an owner, and what each row-moving operation does with its rows. */
export type OwnedRow = OwnedColumn & Continued;

/** Why a row stays with a session that went on in one of its own (`carry`). */
const STAYS = {
  /** Its transcript, read on its own page as it was. */
  told: { stays: "Part of its own transcript, which its page still shows." },
  /** Who did a thing, once. */
  record: {
    stays:
      "The record of who did it: its row stands to be named, and what is sent to it goes to the session it went on in (sends.ts `toContinuation`).",
  },
} as const;

/**
 * Every column that names a session, a machine or a project and is moved
 * by hand, by table, in the order each operation walks its own. Across
 * tables the order is free: no trigger or key ties one table's statement
 * to another's here, and each function runs what one table's rows need of
 * another (the owner's own row last) outside the walk: deleteMachine's
 * `agents` row goes after the rows that go with it.
 */
export const OWNED_ROWS = [
  // A former session's rows, and what a session's going takes (fold order).
  // Moved row by row by foldInto itself: its owed and envelope carry the id.
  // One that goes on in a session of its own hands on what it was owed after
  // its opening (sends.ts `moveOwedSend`).
  {
    column: sentMessages.instanceId,
    fold: "custom",
    carry: STAYS.told,
    drop: "delete",
  },
  {
    column: instances.parentInstanceId,
    fold: "move",
    carry: "live",
    drop: "null",
  },
  // Who directs it: the session its controller goes on in, else the person.
  {
    column: instances.controlledBy,
    fold: "move",
    carry: "live",
    drop: "null",
  },
  {
    column: instances.continuedInto,
    fold: "move",
    carry: {
      stays: "The chain is followed to its end (sends.ts `continuationNow`).",
    },
  },
  // Whose the delegates in a fork's copied history are (launches.ts `forkLineage`).
  { column: instances.forkedFrom, fold: "move", carry: STAYS.record },
  { column: workItems.instanceId, fold: "move", carry: "live" },
  { column: workItems.parentInstanceId, fold: "move", carry: "live" },
  // Whose name a sign-in the person gave stands under: the chat it goes on in.
  { column: keptSignIns.instanceId, fold: "move", carry: "move" },
  { column: queuedWorkItems.parentInstanceId, fold: "move", carry: "live" },
  { column: queuedTaskStarts.parentInstanceId, fold: "move", carry: "live" },
  {
    column: delegateEvents.instanceId,
    fold: "move",
    carry: "custom",
    drop: "delete",
  },
  {
    column: delegateEvents.parentInstanceId,
    fold: "move",
    carry: "live",
    drop: "delete",
  },
  // Whose a workspace is to let go of (workspaces.ts `decides`).
  { column: workspaces.createdByInstanceId, fold: "move", carry: "move" },
  { column: stagePlaces.namedBy, fold: "move", carry: "move" },
  { column: projects.conversationInstanceId, fold: "move", carry: "move" },
  // What it may reach, what it let others reach, and what others may reach of
  // it: gone with a deleted one by their keys, but for `thing`, no key.
  { column: reachGrants.grantor, fold: "move", carry: "move" },
  { column: reachGrants.grantee, fold: "move", carry: "move" },
  { column: reachGrants.thing, fold: "move", carry: "move" },
  // Writes made for others in the folder it works in, not told to it yet.
  { column: untoldWrites.instanceId, fold: "move", carry: "move" },
  // A session's own words and records go with its row, as its transcript
  // does: the hub's notes that are lines of its transcript, what it asked,
  // its parked asks, its plan, its design proposals, its project offer and
  // the turns it claimed. Read by its id alone, none has a reader once it
  // is gone.
  {
    column: projectNotes.instanceId,
    fold: "move",
    carry: STAYS.told,
    drop: "delete",
  },
  {
    column: limitEvents.instanceId,
    fold: "move",
    carry: STAYS.told,
    drop: "delete",
  },
  // Why each turn the hub cut was cut, said on the former's own calls.
  { column: turnCuts.instanceId, fold: "move", carry: STAYS.told },
  // Kept: the spend admission.ts reads of an account's window since its
  // reading (`db.turnUsage.list`), whoever spent it; pruned after 14 days.
  { column: turnUsage.instanceId, fold: "move", carry: STAYS.record },
  // Whose each commit is, for as long as the commit stands.
  { column: commitMakers.instanceId, fold: "move", carry: STAYS.record },
  // Kept too: a day's counts, read for the starting sets by the session's
  // project and type (db/capability-calls.ts `bySession`); old days go.
  { column: capabilityCalls.instanceId, fold: "custom", carry: STAYS.record },
  { column: artifacts.instanceId, fold: "move", carry: "live" },
  { column: artifacts.madeBy, fold: "move", carry: "live" },
  // What its panel shows, the port its own pages keep their storage on, and
  // its browser's way in to them: with its artifacts.
  { column: shownPreviews.instanceId, fold: "once", carry: "once" },
  { column: previewPorts.instanceId, fold: "once", carry: "once" },
  { column: previewPasses.instanceId, fold: "move", carry: "move" },
  // The files of its changes the person marked viewed.
  { column: sessionViewed.instanceId, fold: "once", carry: "once" },
  // One the person approved stays until its change is on the default branch.
  {
    column: designProposals.instanceId,
    fold: "move",
    carry: "move",
    drop: "delete",
    keeps: isNotNull(designProposals.approvedIn),
  },
  // A session of its own takes on what is still open.
  {
    column: asks.instanceId,
    fold: "move",
    carry: "custom",
    drop: "delete",
  },
  // Off the person's list with the ask or the artifact it is of, and on the
  // session that goes on with the work.
  { column: changingQuestions.askedBy, fold: "move", carry: "move" },
  { column: changingQuestions.workedBy, fold: "move", carry: "move" },
  { column: sessionLines.instanceId, fold: "move", carry: STAYS.told },
  // The note it wrote the person while they were away: the survivor's own
  // stands, else the one a former wrote.
  {
    column: awayNotes.instanceId,
    fold: "once",
    carry: {
      stays:
        "Its own words to the person, shown on its page until they close it.",
    },
  },
  { column: lineAnchors.instanceId, fold: "move", carry: STAYS.told },
  // The conversations before it, put together with the former's own.
  {
    column: instanceConversations.instanceId,
    fold: "custom",
    carry: STAYS.told,
  },
  {
    column: completedTurns.instanceId,
    fold: "once",
    carry: STAYS.told,
    drop: "delete",
  },
  // Its steps and the person's comments on them are the plan's by their key.
  // A session of its own takes a copy, and the waits.
  {
    column: sessionPlans.instanceId,
    fold: "once",
    carry: "custom",
    drop: "delete",
  },
  // Its steps' waits on pull requests and runs (db/task-links.ts `planLinkOwner`).
  {
    column: taskLinks.taskId,
    fold: "once",
    carry: { stays: "Written with the steps' copy (db/session-plans.ts)." },
  },
  // The person's changes to its plan, and to those it hears of: kept when it
  // goes. A session of its own takes on those not told or settled yet.
  { column: planChanges.instanceId, fold: "move", carry: "custom" },
  {
    column: planChanges.receiver,
    fold: "move",
    carry: { stays: "Taken on with the change itself, by its session." },
  },
  // The wakes its plan's ended waits owe it (step-waits.ts): sent to the
  // session that goes on as this one, gone with a deleted one.
  {
    column: planWakes.instanceId,
    fold: "move",
    carry: "move",
    drop: "delete",
  },
  // What became of the background work of its last process, not told yet.
  { column: moveEndings.instanceId, fold: "once", carry: "once" },
  // The requests it opened or took over: the session going on owns them; a session that
  // goes takes its ownership with it.
  {
    column: sessionPulls.instanceId,
    fold: "move",
    carry: "move",
    drop: "delete",
  },
  // Offered once, whichever conversation it goes on in.
  {
    column: projectOffers.instanceId,
    fold: "once",
    carry: "once",
    drop: "delete",
  },
  // One about anything but the conversation goes by its own cause, whatever
  // becomes of the session (fleet-watch.ts `isOver`). Never a `custom`: what a
  // session was told in an update that was undone comes back by its `delete`
  // (trial-work.ts).
  {
    column: fleetWatchNotices.instanceId,
    fold: "move",
    carry: STAYS.record,
    drop: "delete",
    keeps: ne(fleetWatchNotices.cause, "conversation"),
  },
  // The sessions a cause reached, and how far each was told.
  { column: fleetWatchHits.instanceId, fold: "move", carry: STAYS.record },
  // Who proposed, asked, made or ran a thing, kept when that session goes:
  // the same session goes on, so it is named by its id now.
  { column: actions.proposedBy, fold: "move", carry: STAYS.record },
  { column: cardSettlings.askedBy, fold: "move", carry: STAYS.record },
  // The one that settles the card, and may (settling.ts).
  { column: cardSettlings.instanceId, fold: "move", carry: "move" },
  // It hears the round's verdict (design-verify.ts `toRequester`).
  { column: designChecks.requesterId, fold: "move", carry: STAYS.record },
  { column: eventRoutes.createdBy, fold: "move", carry: STAYS.record },
  { column: relays.createdBy, fold: "move", carry: STAYS.record },
  { column: watches.createdBy, fold: "move", carry: STAYS.record },
  { column: taskTriggers.createdBy, fold: "move", carry: STAYS.record },
  { column: taskTriggers.madeInInstance, fold: "move", carry: STAYS.record },
  { column: taskRuns.instanceId, fold: "move", carry: STAYS.record },
  // A stop of its tree under way reaches it by its id now: its rows go as
  // each end is confirmed (tree-stops.ts).
  ...[treeStops.instanceId, treeStops.parentId, treeStops.rootId].map(
    (column) =>
      ({
        column,
        fold: "move",
        carry: {
          stays:
            "The stop is of the session it was asked of, whose process ends.",
        },
      }) as const
  ),
  // Revoked, so what its credentials grant ends with it.
  {
    column: sessionIdentities.instanceId,
    fold: "custom",
    carry: { stays: "Its credential ends with its process." },
    drop: "custom",
  },
  {
    column: limitHolds.instanceId,
    fold: "drop",
    why: "It waited out a limit where the former ran; the new conversation runs.",
    drop: "delete",
  },
  {
    column: limitCompactions.instanceId,
    fold: "drop",
    why: "A compaction of the conversation it went on from (continuations.ts `dropCompaction`).",
    drop: "delete",
  },
  {
    column: limitStops.instanceId,
    fold: "drop",
    why: "The former's last turn met a limit; the new conversation's has not.",
    drop: "delete",
  },
  {
    column: owedMoves.instanceId,
    fold: "drop",
    why: "The new conversation started on the account it was placed on.",
  },
  {
    column: strandedSessions.instanceId,
    fold: "drop",
    why: "It was left on no account; the new conversation has one.",
  },
  {
    column: parkedAsks.instanceId,
    fold: "drop",
    why: "A prompt the former's process waits on ends with it; what the hub asks for the session is `asks`.",
    drop: "delete",
  },
  {
    column: ruleState.instanceId,
    fold: "drop",
    why: "Where a rule stands with the turns of the former's conversation: the new one has matched nothing.",
    drop: "delete",
  },
  {
    column: movedFromSessions.instanceId,
    fold: "drop",
    why: "The former's process ran from a credential that moved; the new one's does not.",
  },
  // What a session may start and starts with: its own, never a former's
  // (a fold gives the survivor its oldest row's list, foldInto).
  {
    column: instanceMayStart.instanceId,
    fold: "custom",
    carry: { stays: "Its start gave it the same (spawns.ts `carriedFrom`)." },
    drop: "delete",
  },
  ...[
    instanceStartingSet.instanceId,
    instanceLaunchSkills.instanceId,
    instanceLaunchClone.instanceId,
    instanceForkStart.instanceId,
    instanceRewind.instanceId,
  ].map(
    (column) =>
      ({
        column,
        fold: "drop",
        why: "What the former's process was launched with; the new one's own launch says its own (spawns.ts `carriedFrom`).",
        drop: "delete",
      }) as const
  ),
  // What a machine re-joining under a new id moves (rekeyMachine order);
  // `goesWithMachine` is what deleteMachine takes with it.
  { column: agents.machineId, rekey: "custom" },
  { column: instances.machineId, rekey: "move" },
  { column: workspaces.machineId, rekey: "move" },
  { column: stagePlaces.machineId, rekey: "move", goesWithMachine: true },
  { column: stageTrees.machineId, rekey: "move", goesWithMachine: true },
  { column: workspaceCreates.machineId, rekey: "move" },
  { column: artifacts.machineId, rekey: "move" },
  { column: parkedAsks.machineId, rekey: "move" },
  { column: movedFromSessions.machineId, rekey: "move" },
  { column: fleetWatchNotices.machineId, rekey: "custom" },
  { column: keptSignIns.machineId, rekey: "move" },
  { column: moves.sourceMachineId, rekey: "move" },
  { column: moves.targetMachineId, rekey: "move" },
  { column: folderMoves.sourceMachineId, rekey: "move" },
  { column: folderMoves.targetMachineId, rekey: "move" },
  { column: rules.scopeMachineId, rekey: "move" },
  {
    column: projectPlaces.machineId,
    rekey: "keyed",
    goesWithMachine: true,
  },
  { column: projects.suggestedMachineId, rekey: "move" },
  {
    column: accountSignins.machineId,
    rekey: "keyed",
    goesWithMachine: true,
  },
  { column: loginMoves.machineId, rekey: "keyed" },
  {
    column: usageLimits.machineId,
    rekey: "keyed",
    goesWithMachine: true,
  },
  { column: machineKeys.machineId, rekey: "keyed" },
  { column: leftConversations.machineId, rekey: "keyed" },
  { column: sshMachines.machineId, rekey: "move" },
  { column: chosenModes.machineId, rekey: "keyed" },
  { column: usageBuckets.machineId, rekey: "custom" },
  // A project folded into another (foldProject order). Its outside items
  // first: what names one (a request a session opened, an event) goes with it.
  { column: externalItems.projectId, foldProject: "custom" },
  { column: projectPlaces.projectId, foldProject: "custom" },
  { column: projectLinks.projectId, foldProject: "custom" },
  { column: instances.projectId, foldProject: "custom" },
  { column: workItems.projectId, foldProject: "custom" },
  { column: projectNotes.projectId, foldProject: "move" },
  { column: commitMakers.projectId, foldProject: "move" },
  { column: rules.scopeProjectId, foldProject: "move" },
  { column: taskTriggers.projectId, foldProject: "custom" },
  { column: eventRoutes.projectId, foldProject: "move" },
  // Both take in the events of a repository both watch, under one key.
  {
    column: inboundEvents.projectId,
    foldProject: "once",
    tasks: [inboundEvents.taskId],
  },
  {
    column: actions.projectId,
    foldProject: "move",
    tasks: [actions.taskId],
  },
  { column: relays.projectId, foldProject: "move" },
  { column: moves.projectId, foldProject: "move" },
  { column: artifacts.projectId, foldProject: "custom" },
  { column: fleetWatchNotices.projectId, foldProject: "move" },
  // A cause's task by the project it is in, before the cause itself: one
  // cause of both is one, whichever project its task was filed in.
  {
    column: fleetWatchCauses.taskProjectId,
    foldProject: "move",
    tasks: [fleetWatchCauses.taskId],
  },
  { column: fleetWatchCauses.projectId, foldProject: "custom" },
  { column: fleetWatchHits.projectId, foldProject: "move" },
  { column: instances.delegateTypeProject, foldProject: "move" },
  { column: fleetHooks.projectId, foldProject: "move" },
  { column: fleetHookHistory.projectId, foldProject: "move" },
  { column: mcpServers.projectId, foldProject: "move" },
  { column: skills.projectId, foldProject: "move" },
  { column: fleetHarnessConfig.projectId, foldProject: "move" },
  { column: projectOffers.projectId, foldProject: "move" },
  { column: connectionProjects.projectId, foldProject: "custom" },
  { column: watches.projectId, foldProject: "custom" },
  {
    column: fleetMemoryDocProjects.projectId,
    foldProject: "custom",
  },
  {
    column: queuedTaskStarts.projectId,
    foldProject: "once",
    tasks: [queuedTaskStarts.taskId],
  },
  { column: queuedWorkItems.projectId, foldProject: "custom" },
  // What waits for a session or for the person, and what was said once.
  { column: heldTriggers.projectId, foldProject: "custom" },
  {
    column: taskInput.projectId,
    foldProject: "move",
    tasks: [taskInput.taskId],
  },
  {
    column: taskCommentIds.projectId,
    foldProject: "move",
    tasks: [taskCommentIds.taskId],
  },
  {
    column: taskWaitFlags.projectId,
    foldProject: "once",
    tasks: [taskWaitFlags.taskId],
  },
  // From here to the checks, but for the proposed views, no key holds the
  // row to its project: a deleted one's stands, so what was offered or
  // raised once stays said, and a check's round its record.
  { column: designProposals.projectId, foldProject: "move" },
  { column: viewProposals.projectId, foldProject: "once" },
  { column: lfsRefusals.projectId, foldProject: "once" },
  { column: trimOffers.projectId, foldProject: "once" },
  {
    column: designOffers.projectId,
    foldProject: "once",
    tasks: [designOffers.taskId, designOffers.builtTaskId],
  },
  // What its tasks' attempts were checked for.
  {
    column: acceptanceChecks.projectId,
    foldProject: "move",
    tasks: [acceptanceChecks.taskId],
  },
  {
    column: designChecks.projectId,
    foldProject: "move",
    tasks: [designChecks.taskId],
  },
  // What went to and came from its outside services.
  { column: sessionPulls.projectId, foldProject: "move" },
  {
    column: externalComments.projectId,
    foldProject: "once",
    tasks: [externalComments.taskId],
  },
  {
    column: externalWrites.projectId,
    foldProject: "move",
    tasks: [externalWrites.taskId],
  },
  // A move of its folder under way, and the state its pages share.
  { column: folderMoves.projectId, foldProject: "custom" },
  { column: pageStoreUpdates.projectId, foldProject: "custom" },
  // An earlier fold into it, not through yet.
  { column: projectFoldsOwed.intoId, foldProject: "move" },
] as const satisfies readonly OwnedRow[];

type Owned = (typeof OWNED_ROWS)[number];

/** An operation the registry drives, by the field that says what it does. */
export type OwnedOp = "carry" | "drop" | "fold" | "foldProject" | "rekey";

/** The rows `op` walks. */
type RowsOf<O extends OwnedOp> = Extract<Owned, { readonly [K in O]: unknown }>;

/** The tables whose rows `op` leaves to its function's own code. */
export type HandledBy<O extends OwnedOp> = Extract<
  Owned,
  { readonly [K in O]: "custom" }
>["column"]["_"]["tableName"];

/** A row `op` runs one statement for: its column and what the statement does. */
export type PlainRow<O extends OwnedOp> = Exclude<
  RowsOf<O>,
  { readonly [K in O]: "custom" }
>;

/** The rows `op` leaves to its function's own code. */
type CustomRow<O extends OwnedOp> = Extract<
  RowsOf<O>,
  { readonly [K in O]: "custom" }
>;

/**
 * Runs `op` over its rows, in the registry's order: a `custom` row by its
 * table's handler in `handlers`, every other by `plain`. `handlers` names
 * each `custom` table of `op`, and no other: the type's to hold.
 */
export const walkOwned = <O extends OwnedOp>(
  op: O,
  handlers: { readonly [T in HandledBy<O>]: () => void },
  plain: (row: PlainRow<O>) => void
): void => {
  const handler = (row: CustomRow<O>): void => {
    const handle: unknown = Reflect.get(
      handlers,
      getTableName(row.column.table)
    );
    if (typeof handle !== "function") {
      throw new Error(
        `owned-rows: ${op} has no handler for ${row.column.name}`
      );
    }
    handle();
  };
  const walked = (row: Owned): row is RowsOf<O> => op in row;
  const custom = (row: RowsOf<O>): row is CustomRow<O> =>
    Reflect.get(row, op) === "custom";
  const plainly = (row: RowsOf<O>): row is PlainRow<O> => !custom(row);
  for (const row of OWNED_ROWS) {
    if (!walked(row)) {
      continue;
    }
    if (custom(row)) {
      handler(row);
    } else if (plainly(row)) {
      plain(row);
    }
  }
};

/**
 * The rows of `column` that name a session of `from`, `to`'s from here, in
 * the caller's transaction: each its id, or the key it is written in
 * (owner-columns.ts `ownerKey`). `once`: a row `to` holds under the same key
 * stands, and `from`'s goes. `but`: rows left as they are.
 */
export const handRows = (
  tx: Tx,
  column: SQLiteColumn,
  from: NonEmptyReadonlyArray<string>,
  to: string,
  { but, once }: { but?: NonEmptyReadonlyArray<string>; once: boolean }
): void => {
  const by = sql.identifier(column.name);
  const named = sql`${by} IN (${idList(map(from, (id) => ownerKey(column, id)))})`;
  const besides = but ? sql` AND id NOT IN (${idList(but)})` : sql``;
  tx.run(
    sql`UPDATE OR IGNORE ${column.table} SET ${by} = ${ownerKey(column, to)} WHERE ${named}${besides}`
  );
  if (once) {
    tx.run(sql`DELETE FROM ${column.table} WHERE ${named}`);
  }
};

/** The rows deleteMachine takes with the machine. */
export const GO_WITH_MACHINE = OWNED_ROWS.filter(
  (row): row is Extract<Owned, { goesWithMachine: true }> =>
    "goesWithMachine" in row
);

/**
 * The columns of `table` a fold moves or keeps onto the survivor, as a union
 * of the schema's own column types: what else hands a session's rows to
 * another holds its columns to this type.
 */
export type FoldMoved<Table extends SQLiteTable> = Extract<
  Owned,
  {
    readonly fold: "move" | "once";
    readonly column: { readonly _: { readonly tableName: Table["_"]["name"] } };
  }
>["column"];

/**
 * Columns that name a project whose rows a fold does not carry over
 * (db/projects.ts `foldProject`), each with why nothing of them is missed:
 * they go with the duplicate's row, or stand as they are. Every column that
 * names a project is here or has a `foldProject` in {@link OWNED_ROWS},
 * which migrations:check holds to the schema, so a table added later is not
 * dropped in a merge unsaid.
 */
export const LEFT_IN_FOLD: readonly {
  readonly column: SQLiteColumn;
  readonly reason: string;
}[] = [
  ...[
    projectTasks.projectId,
    projectTaskEdges.projectId,
    projectTaskFields.projectId,
    projectTaskLabels.projectId,
    projectTaskOutputs.projectId,
  ].map((column) => ({
    column,
    reason:
      "The task index, made again in the kept project from the files it took in (tasks.ts `adopt`).",
  })),
  {
    column: taskLinks.projectId,
    reason:
      "A task's links are made again from its file, and a plan's as its steps are written over (db/session-plans.ts `foldPlans`).",
  },
  {
    column: routineFindings.projectId,
    reason:
      "What was filed from a program's output comes with its tasks, claimed before their files are (tasks.ts `adopt`).",
  },
  ...[
    projectAccounts.projectId,
    projectBlocks.projectId,
    projectTriggerSettings.projectId,
    doneRoutesOwed.projectId,
  ].map((column) => ({
    column,
    reason:
      "How the project was set up: the kept project's own settings stand, as its stages do.",
  })),
  ...[trackerLinks.projectId, trackerLinkSyncedLabels.projectId].map(
    (column) => ({
      column,
      reason:
        "What its tasks and their issues agreed on under its own tracker binding, which ends with it (db/watches.ts `foldWatches`).",
    })
  ),
  {
    column: previewPorts.projectId,
    reason:
      "The port its pages were served on: they are the kept project's, served on its own.",
  },
  {
    column: browsers.projectId,
    reason:
      "Its browser as its machine last said, under a key of its own: the row is that frame's, rewritten by the next one.",
  },
  {
    column: projectMergeTasks.fromId,
    reason: "What this very merge numbered: done with once its rows moved.",
  },
  {
    column: projectMergeTasks.intoId,
    reason:
      "What a merge into it that was cut short numbered there: it is finished before this one begins (project-merge.ts `foldsOf`).",
  },
  {
    column: projectFoldsOwed.fromId,
    reason:
      "A project folded before, whose row is gone: it folds into nothing again.",
  },
];

/** Why a row is the former conversation's or its process's, and no session's that goes on from it. */
const OF_THE_CONVERSATION =
  "Read of the conversation the former ran, or kept for its process: the new conversation has its own, and this goes with the former's row.";

/** Why a row names an id no session goes on from. */
const OF_A_JOB =
  "A job's own session under the id the job gave it: the job is deleted soon after it settles, and a former id resolves by its alias meanwhile.";

/**
 * Columns that name a session whose rows a session leaves behind as it goes
 * on in a new conversation, whichever way it does ({@link Continued}), each
 * with why nothing of the session is missed. Every column that names a
 * session is here or has a `fold` in {@link OWNED_ROWS}, which
 * migrations:check holds to the schema: a key that cascades takes a row away
 * with the former's unsaid (its reach grants went that way, 2026-12-25), so
 * a table added later says which it is.
 */
export const LEFT_IN_CONTINUATION: readonly {
  readonly column: SQLiteColumn;
  readonly reason: string;
}[] = [
  ...[
    contextCompactions.instanceId,
    contextRises.instanceId,
    instanceTooling.instanceId,
    memoryBriefings.instanceId,
    sessionTasks.instanceId,
    streamMarks.instanceId,
  ].map((column) => ({ column, reason: OF_THE_CONVERSATION })),
  {
    column: heldPicks.instanceId,
    reason:
      "Picks held for a process on a machine that is away: a continuation starts only once its machine is here, which hands them over first (agent-socket/machine-return-steps.ts `picksApplied`).",
  },
  ...[sessionPlanSteps.instanceId, sessionPlanStepComments.instanceId].map(
    (column) => ({
      column,
      reason: "They go where their plan does, by its key (`session_plans`).",
    })
  ),
  ...[instanceAliases.id, instanceAliases.instanceId].map((column) => ({
    column,
    reason:
      "The former ids themselves, written as the fold begins (db/fold.ts `foldContinued`).",
  })),
  ...[
    continuations.sourceInstanceId,
    continuations.summariserInstanceId,
    continuations.targetInstanceId,
    moves.targetInstanceId,
    queuedWorkItems.queuedInstanceId,
  ].map((column) => ({ column, reason: OF_A_JOB })),
];

/**
 * Columns that name a session, machine or project, have no foreign key and
 * nothing moves or drops, each with why its rows stand without their owner.
 * Adding a key or a cleanup is the owner's to decide (the schema's change);
 * until then the check holds this list to the schema, so a new one is a
 * decision with its reason written here.
 */
export const KNOWN_UNOWNED: readonly {
  readonly column: SQLiteColumn;
  readonly reason: string;
}[] = [
  {
    column: accountLeaves.machineId,
    reason:
      "A removed account's store the machine still holds, until that machine signs it out (server.ts `leaveAccounts`); a machine removed first leaves its row standing.",
  },
  {
    column: browsers.projectId,
    reason:
      "A `project:` browser's project, as its machine's last `browsers` frame said: the row is that frame's, rewritten by the next one, not the project's.",
  },
  {
    column: continuations.sourceInstanceId,
    reason:
      "A continuation job's session: the job is kept only minutes after it settles, then deleted (db/continuations.ts).",
  },
  {
    column: continuations.summariserInstanceId,
    reason:
      "A continuation job's session: the job is kept only minutes after it settles, then deleted (db/continuations.ts).",
  },
  {
    column: continuations.targetInstanceId,
    reason:
      "A continuation job's session: the job is kept only minutes after it settles, then deleted (db/continuations.ts).",
  },
  {
    column: designProposals.machineId,
    reason:
      "Where an agent's proposed design change is written: the proposal is deleted once answered, and stands until then whatever its machine does.",
  },
  {
    column: instanceAliases.id,
    reason:
      "A former id of a session a fold took in: the alias is the record that the id now names `instance_id`, so it outlives the former row by design.",
  },
  {
    column: instanceAliases.instanceId,
    reason:
      "The session a former id now names: an alias of a session that went resolves to an id no row holds.",
  },
  {
    column: lfsRefusals.machineId,
    reason:
      "The machine of the checkout an LFS endpoint was refused in: the record outlives a removed machine.",
  },
  {
    column: moves.targetInstanceId,
    reason:
      "A project move's session, held under this id from the move's start until its start step spawns it (moves.ts): the move is kept a while after it settles, then deleted.",
  },
  {
    column: presenceClients.machineId,
    reason:
      "The machine a presence client is or runs on: the row is the device's last word, dropped once the device is silent a day.",
  },
  {
    column: presenceDevices.machineId,
    reason:
      "A machine the person opted in to presence: the opt-in outlives a removed machine.",
  },
  {
    column: projectFoldsOwed.fromId,
    reason:
      "A project folded into another, whose row is gone: the row is what is owed for it, and goes once that is done (project-merge.ts).",
  },
  {
    column: purgedSessions.machineId,
    reason:
      "A purge's machine: by design no key, so a machine removed later leaves its purges standing for find to leave out.",
  },
  {
    column: queuedWorkItems.queuedInstanceId,
    reason:
      "The id a queued delegate's session will take, minted before any row holds it: there is no session to own it yet.",
  },
  {
    column: removedMachines.machineId,
    reason:
      "A machine the person removed: the row is the record that it went, read by rows that still name it.",
  },
];
