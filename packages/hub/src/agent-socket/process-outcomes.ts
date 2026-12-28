/** What a session's process said of a send and of itself ending. */

import { relaunchOf } from "@cawco/core/relaunch";
import type { HubContext } from "../hub-context";
import type { FrameAnswer, FrameRun } from "./frame-run";

export type ProcessOutcomesContext = Pick<
  HubContext,
  | "db"
  | "processDied"
  | "launchSettled"
  | "lifecycle"
  | "losePending"
  | "machineCalls"
  | "processGeneration"
  | "sessionAsleep"
  | "stopAnswered"
  | "takeBack"
  | "takeSendSignal"
  | "takeTaken"
>;

export const processOutcomeStagesOf = (ctx: ProcessOutcomesContext) => {
  const rejectedSend = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // One send did not go: its record says so, and nothing else does.
    if (body.kind === "rejected" && message.instanceId) {
      const { uuid, error } = body;
      ctx.takeSendSignal(message.instanceId, {
        kind: "rejected",
        uuid,
        error,
      });
      return "stop";
    }
    return "continue";
  };

  const heldSend = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A send no process took, handed back whole by its machine: owed
    // again for the session's next process ({@link takeBack}).
    if (body.kind === "held_send" && message.instanceId) {
      const { send } = body;
      ctx.takeBack(message.machineId, message.instanceId, send);
      return "stop";
    }
    return "continue";
  };

  const takenSend = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A send handed over again that the session took already: read, if
    // it still has it, and no turn follows (sends.ts `takeTaken`).
    if (body.kind === "taken_send" && message.instanceId) {
      const { uuid, cut } = body;
      ctx.takeTaken(message.instanceId, uuid, cut === true);
      return "stop";
    }
    return "continue";
  };

  const stopped = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    if (body.kind === "stopped" && message.instanceId) {
      ctx.stopAnswered(
        {
          instanceId: message.instanceId,
          machineId: message.machineId,
          processGeneration: run.agentFrame.processGeneration,
        },
        "runner-gone"
      );
      // What a confirmed end leaves behind is server.ts `confirmed`'s. One
      // that is not this process's, as a start took the stop back, does
      // nothing: that start's process runs.
      ctx.lifecycle.confirm(message.machineId, message.instanceId, body);
      return "stop";
    }
    return "continue";
  };

  const asleep = (run: FrameRun): FrameAnswer => {
    const { message, agentFrame } = run;
    const body = message.payload;
    if (body.kind === "asleep" && message.instanceId) {
      const [process] = ctx.db.getInstancesByIds([message.instanceId]);
      if (
        process &&
        agentFrame.processGeneration === ctx.processGeneration(process)
      ) {
        const { died } = body;
        ctx.lifecycle.heardGone(process.id, ctx.processGeneration(process));
        // Its process is gone: the credential it ran on grants
        // nothing from here, wherever that credential was printed
        // (a shell's env, a transcript). Its wake, a resume or a
        // restart after a signal, is a launch, which mints its
        // own (grantLaunch); a continuation is a session of its
        // own, with its own.
        ctx.db.revokeSessionIdentity(message.instanceId);
        ctx.launchSettled(
          message.instanceId,
          died ? "its process died" : "it went to sleep",
          ctx.processGeneration(process)
        );
        if (died) {
          ctx.processDied(message.machineId, message.instanceId, died);
        } else {
          ctx.sessionAsleep(message.instanceId);
        }
      }
      return "stop";
    }
    return "continue";
  };

  const recoveryUnavailable = (run: FrameRun): FrameAnswer => {
    const { message, agentFrame } = run;
    const { kind } = message.payload;
    if (kind === "recovery_unavailable" && message.instanceId) {
      const [process] = ctx.db.getInstancesByIds([message.instanceId]);
      if (
        !process ||
        agentFrame.processGeneration !== ctx.processGeneration(process)
      ) {
        return "stop";
      }
      ctx.lifecycle.unavailable(message.instanceId);
      ctx.db.settleUnavailableRecovery(message.instanceId);
      // A stored conversation stays resumable: what it was sent and
      // never read goes to the process that next runs it.
      ctx.losePending(
        message.instanceId,
        relaunchOf(process).kind !== "refused"
      );
      // Its held process is no longer this session's: what waited
      // for one goes to its next start.
      ctx.machineCalls.processEvent(message.instanceId);
      return "stop";
    }
    return "continue";
  };

  return {
    rejectedSend,
    heldSend,
    takenSend,
    stopped,
    asleep,
    recoveryUnavailable,
  };
};
