/**
 * What the hub's route families read of the closure `createServer` builds:
 * its services, its parameters and the functions that say what a machine or
 * a session is called. A family's plugin (`routes/<family>.ts`) takes its
 * own `Pick` of this, so what it reads is named at its signature instead
 * of being every name in the closure's scope.
 *
 * Its members are the closure's own (closure-context.ts `ClosureContext`)
 * and what each section that reads the context makes, named by that
 * section's factory; those sections read ClosureContext and each other's
 * factories, never this file, which imports them.
 *
 * Built by {@link hubContextOf} at the top of the closure, before its
 * statements have made these: each member is read when asked for, once the
 * closure has run, as a closure's names are.
 */

import { keysOf } from "@cawco/core/keys-of";
import type { createAccountCarry } from "./account-carry";
import type { createAccountProbes } from "./account-probes";
import type { createAccountSignin } from "./account-signin";
import type { createArtifactPages } from "./artifact-pages";
import type { createAskRouting } from "./ask-routing";
import type { ClosureContext } from "./closure-context";
import type { createCompaction } from "./compaction";
import type { createContextReads } from "./context-reads";
import type { createContinuations } from "./continuations";
import type { createCutTurns } from "./cut-turns";
import type { createLaunches } from "./launches";
import type { createLimitMoves } from "./limit-moves";
import type { Linked } from "./linked";
import type { createLoginMoves } from "./login-moves";
import type { createMachineCommands } from "./machine-commands";
import type { createProjectConnect } from "./project-connect";
import type { createProjectLocate } from "./project-locate";
import type { createProjectNewFolder } from "./project-new-folder";
import type { createRelayControl } from "./relay-control";
import type { createSends } from "./sends";
import type { createSessionNotes } from "./session-notes";
import type { createSettingPicks } from "./setting-picks";
import type { createSpawns } from "./spawns";
import type { createStartHolds } from "./start-holds";

/** Locate folder: a project's checkout pointed at where its folder is now (project-locate.ts). */
interface ProjectLocateMember {
  /** Connect existing folder: another folder of a project's, named by hand (project-connect.ts). */
  projectConnect: ReturnType<typeof createProjectConnect>;
  projectLocate: ReturnType<typeof createProjectLocate>;
  /** New folder: one of a project's made on a machine named by hand (project-new-folder.ts). */
  projectNewFolder: ReturnType<typeof createProjectNewFolder>;
}

/** What each work item made (linked.ts). */
interface MadeMember {
  linked: Linked;
}

export interface HubContext
  extends
    ClosureContext,
    MadeMember,
    Pick<
      ReturnType<typeof createAccountCarry>,
      "claudeSessionsOn" | "readLaunchDirs"
    >,
    Pick<
      ReturnType<typeof createAccountProbes>,
      "freshAccountReports" | "readAccountUsageNow"
    >,
    Pick<
      ReturnType<typeof createAccountSignin>,
      | "codexSignins"
      | "forgetCodexEverywhere"
      | "homeStamps"
      | "unknownAccountsOf"
    >,
    Pick<ReturnType<typeof createArtifactPages>, "endPreviews">,
    Pick<
      ReturnType<typeof createAskRouting>,
      "askRefusal" | "delegateAskParent" | "settleRefusal"
    >,
    Pick<
      ReturnType<typeof createCompaction>,
      | "answeredSinceCompaction"
      | "compactionTurnEnded"
      | "fileAtThreshold"
      | "limitAnswerFailed"
      | "observeCompaction"
      | "recoverCompaction"
    >,
    Pick<ReturnType<typeof createContextReads>, "summariserRun">,
    Pick<
      ReturnType<typeof createContinuations>,
      "advanceContinuation" | "continuationsWhole" | "machineFor"
    >,
    Pick<
      ReturnType<typeof createCutTurns>,
      | "processDied"
      | "goneWithProcess"
      | "hearTurnsLeft"
      | "keepTasks"
      | "noteMachineLine"
      | "resumeCutTurn"
      | "resumeUnheardTurn"
      | "turnsLeft"
    >,
    Pick<
      ReturnType<typeof createLaunches>,
      | "bounded"
      | "startFolderOf"
      | "effortUnasked"
      | "launchSettled"
      | "startAnswered"
      | "startsOn"
      | "noteSessionSettings"
      | "sessionModeRefusal"
      | "settleLaunchesOn"
    >,
    Pick<
      ReturnType<typeof createLimitMoves>,
      | "landSessionDir"
      | "moveOwedAtRefusal"
      | "takeCredentialTurn"
      | "takeUpMovesOn"
    >,
    Pick<ReturnType<typeof createLoginMoves>, "answerBorrow" | "sleepFinished">,
    Pick<ReturnType<typeof createMachineCommands>, "learnCheckout">,
    ProjectLocateMember,
    Pick<
      ReturnType<typeof createRelayControl>,
      | "allowGranted"
      | "answerStanding"
      | "interruptByPerson"
      | "withdrawUnshown"
    >,
    Pick<
      ReturnType<typeof createSends>,
      | "carryYours"
      | "commandAwayWords"
      | "decideCustody"
      | "deliverSend"
      | "givenThere"
      | "handAgain"
      | "deliverToSession"
      | "interruptedTurns"
      | "keptSends"
      | "machineRemoved"
      | "notesOnly"
      | "observeTurn"
      | "takeBack"
      | "takeSendSignal"
      | "takeTaken"
      | "turnUnderWay"
      | "turnsWritten"
    >,
    Pick<
      ReturnType<typeof createSessionNotes>,
      | "endLeak"
      | "tellContainers"
      | "tellLeak"
      | "tellOthersFolder"
      | "tellWorkEnded"
    >,
    Pick<
      ReturnType<typeof createSettingPicks>,
      "applyHeldPicks" | "keepPick" | "processTakes"
    >,
    Pick<
      ReturnType<typeof createSpawns>,
      "placementOf" | "spawnFromHub" | "startModelAfter" | "startsRead"
    >,
    Pick<
      ReturnType<typeof createStartHolds>,
      "flushOwedStarts" | "sendSpawn"
    > {}

/** Each member's reader, so a member made later in the closure is read when it is asked for. */
type Readers = { [Member in keyof HubContext]: () => HubContext[Member] };

/** A context whose members are read through {@link Readers}, each when it is asked for. */
export const hubContextOf = (readers: Readers): HubContext => {
  // Cast kept: its members are accessors defined below, and `Object.defineProperty` answers the type it was given (https://github.com/microsoft/TypeScript/issues/43786).
  const context = {} as HubContext;
  for (const member of keysOf<keyof HubContext>(readers)) {
    Object.defineProperty(context, member, {
      enumerable: true,
      get: readers[member],
    });
  }
  return context;
};
