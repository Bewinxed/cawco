/** A machine's own reports on its socket, none naming a session: each is taken in whole. */

import {
  type BrowserKey,
  type PasskeyQrFrame,
  passkeyRequestIn,
} from "@cawco/core/browser";
import { NeutralSessionInfoSchema } from "@cawco/core/stored-shapes";
import { Effect } from "effect";
import { z } from "zod";
import { stagePlaceRef } from "../caw";
import { secureDashboardOrigins } from "../dashboard-url";
import type { HubContext } from "../hub-context";
import type { FrameAnswer, FrameRun } from "./frame-run";
import { isFleetReport } from "./wire-reads";

export type MachineReportsContext = Pick<
  HubContext,
  | "answerBorrow"
  | "artifacts"
  | "browserAsks"
  | "browserStream"
  | "browsers"
  | "db"
  | "fleetSyncs"
  | "keepFleetReport"
  | "keptConversations"
  | "lifetime"
  | "machineCalls"
  | "moves"
  | "folderMoves"
  | "passkeyRelay"
  | "pendingInstalls"
  | "registry"
  | "ridingReported"
  | "stageHeard"
  | "machineStages"
  | "find"
  | "streamRelay"
  | "transcripts"
  | "welcomeConverge"
  | "workItems"
>;

/** A machine's word that its stored transcripts moved (core `CatalogMovedFrame`), as the hub reads it. */
const MovedShape = z.object({
  moved: z.array(NeutralSessionInfoSchema),
  removed: z.array(z.string()),
});

export const machineReportStagesOf = (ctx: MachineReportsContext) => {
  // What a machine says on its socket, read in this order (agent-socket/frame-run.ts).
  const commandQueue = (run: FrameRun): FrameAnswer => {
    const body = run.message.payload;
    if (body.kind === "command_queue") {
      const { runId, queue } = body;
      ctx.machineCalls.commandQueues.get(runId)?.(queue);
      return "stop";
    }
    return "continue";
  };

  const stageChanged = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A workspace's stage changed: each of its sheets keeps the state.
    if (body.kind === "stage") {
      const frame = body;
      ctx.stageHeard(message.machineId, frame);
      ctx.artifacts.staged(message.machineId, frame);
      return "stop";
    }
    // Every stage it holds, as it registers: any other of its is over.
    if (body.kind === "stages") {
      ctx.machineStages.heardAll(message.machineId, body.stages);
      for (const frame of body.stages) {
        ctx.artifacts.staged(message.machineId, frame);
      }
      return "stop";
    }
    return "continue";
  };

  const stageCloneFiled = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A place's stage clone is cut and in step: filed as a workspace.
    if (body.kind === "stage-clone") {
      const frame = body;
      // A preview's place is kept by the create that named it (db
      // stage-places.ts); a sheet's is its session's folder.
      const kept = ctx.db.stagePlaces.get(frame.place);
      const by =
        kept?.machineId === message.machineId
          ? kept.namedBy
          : ctx.db
              .listInstances()
              .find(
                (one) =>
                  one.machineId === message.machineId &&
                  stagePlaceRef(one).id === frame.place &&
                  !ctx.workItems.workspaceOf(one)
              )?.id;
      if (!by) {
        console.warn(
          `[workspaces] ${message.machineId}: a stage clone of place ${frame.place} that no session there names was not filed`
        );
        return "stop";
      }
      ctx.lifetime.fork(
        `file the stage clone ${frame.id}`,
        Effect.tryPromise(() =>
          ctx.workItems.fileStageClone(message.machineId, frame, by)
        )
      );
      return "stop";
    }
    return "continue";
  };

  const browsersHeard = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A machine's browsers, whole: kept by the hub's browser registry
    // (browsers.ts, Projects spec §5.11), which tells every
    // dashboard the fleet's browsers whole (`browser_list`).
    if (body.kind === "browsers") {
      ctx.browsers.heard(message.machineId, body);
      ctx.browserStream.heard(message.machineId, body);
      return "stop";
    }
    return "continue";
  };

  const fleetReported = (run: FrameRun): FrameAnswer => {
    const { message, ws } = run;
    const body = message.payload;
    // The machine's fleet report, sent unasked as a converge ends or
    // a reading moved with no fleet change: kept, and the fleet MCP
    // changes its last delta carried go to the sessions there.
    if (body.kind === "fleet_report") {
      const { report, generation, convergedGeneration } = body;
      ctx.welcomeConverge.reported(message.machineId, convergedGeneration);
      if (isFleetReport(report)) {
        ctx.keepFleetReport(
          message.machineId,
          ws,
          report,
          ctx.ridingReported(message.machineId, generation ?? null)
        );
      }
      return "stop";
    }
    return "continue";
  };

  const catalogMoved = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // Its stored transcripts moved (agent catalog-index.ts), each as it
    // reads now: kept in the views thread's copy of its catalog, which
    // find and Recent's stored list read (views/catalogs.ts), and each one
    // the hub has built and no process feeds read again to its end
    // (transcripts.ts `storedMoved`).
    if (body.kind === "catalog_moved") {
      const moved = MovedShape.safeParse(body);
      if (moved.success) {
        ctx.keptConversations.seen(
          message.machineId,
          moved.data.moved.map((info) => info.sessionId)
        );
        ctx.transcripts.storedMoved(message.machineId, moved.data.moved);
        ctx.lifetime.fork(
          "keep the machine's moved transcripts",
          Effect.tryPromise(() =>
            ctx.find.catalogMoved(
              message.machineId,
              moved.data.moved,
              moved.data.removed
            )
          )
        );
      } else {
        console.warn(
          `[hub] ${message.machineId}'s catalog_moved did not read: ${z.prettifyError(moved.error)}`
        );
      }
      return "stop";
    }
    return "continue";
  };

  const fleetConverging = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // Its items as they converge (fleet-sync.ts): kept on its row.
    if (body.kind === "fleet_converge") {
      const { items, generation } = body;
      if (Array.isArray(items)) {
        ctx.fleetSyncs.converged(message.machineId, items);
        ctx.welcomeConverge.converging(message.machineId, generation, items);
      }
      return "stop";
    }
    return "continue";
  };

  const browserHandedBack = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A take-over its machine ended itself: the ask's session is told.
    if (body.kind === "browser_handback") {
      ctx.browsers.heardHandback({
        ...body,
        machineId: message.machineId,
      });
      ctx.passkeyRelay.heard(message.machineId, body.key, "ended");
      return "stop";
    }
    return "continue";
  };

  /** The browser ask the person holds `key`'s browser on `machineId` for: who asked, what the site is and why. */
  const takenFor = (
    machineId: string,
    key: BrowserKey
  ): PasskeyQrFrame["asked"] => {
    const requestId = ctx.db.browsers.get(machineId, key)?.takeover?.requestId;
    const ask = requestId ? ctx.browserAsks.get(requestId) : undefined;
    return (
      ask && {
        instanceId: ask.instanceId,
        reason: ask.reason,
        ...(ask.site ? { site: ask.site } : {}),
      }
    );
  };

  const passkeyHeard = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A FIDO URI the daemon made for a take-over's ceremony: kept for dashboards that
    // connect later, shown to every dashboard now, and the relay picks the
    // machines that scan for the phone's advert (passkey-relay.ts).
    if (body.kind === "passkey_qr") {
      const asked = takenFor(message.machineId, body.key);
      const qr: PasskeyQrFrame = {
        ...body,
        machineId: message.machineId,
        ...(passkeyRequestIn(body)
          ? { addresses: secureDashboardOrigins(ctx.registry) }
          : {}),
        ...(asked ? { asked } : {}),
      };
      ctx.browsers.heardPasskeyQr(qr);
      ctx.registry.broadcast({ verb: "frames", machineId: "hub", payload: qr });
      ctx.passkeyRelay.start(qr.key);
      return "stop";
    }
    // How the ceremony goes on its machine, or a scan macOS refused.
    if (body.kind === "passkey_status") {
      if (body.status === "ended") {
        ctx.browsers.passkeyEnded(body.key);
      }
      ctx.passkeyRelay.heard(message.machineId, body.key, body.status);
      return "stop";
    }
    // The advert a scanning machine caught goes to the take-over browsers
    // (browsers.ts); the scans go on until the QR's own phone is heard.
    if (body.kind === "passkey_advert") {
      const { serviceData, rssi, capturedAt } = body;
      ctx.lifetime.fork(
        "relay the passkey advert",
        Effect.tryPromise(() =>
          ctx.browsers.relayPasskeyAdvert(message.machineId, {
            serviceData,
            rssi,
            capturedAt,
          })
        )
      );
      return "stop";
    }
    return "continue";
  };

  const streamRelayHeard = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // The stream relay on its machine: the relay's record follows it.
    if (body.kind === "stream_relay") {
      ctx.streamRelay.heard({
        ...body,
        machineId: message.machineId,
      });
      return "stop";
    }
    return "continue";
  };

  const moveProgressed = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    if (body.kind === "move_progress") {
      ctx.moves.progress(message.machineId, body);
      return "stop";
    }
    if (body.kind === "folder_move_progress") {
      ctx.folderMoves.progress(message.machineId, body);
      return "stop";
    }
    if (body.kind === "workspace_cut") {
      ctx.workItems.cutting(message.machineId, body);
      return "stop";
    }
    return "continue";
  };

  const accountBorrowed = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    if (body.kind === "account_borrow") {
      ctx.lifetime.fork(
        "answer a borrow",
        Effect.tryPromise(() => ctx.answerBorrow(message.machineId, body)).pipe(
          Effect.catch((failed) =>
            Effect.sync(() => console.error(failed.cause))
          )
        )
      );
      return "stop";
    }
    return "continue";
  };

  const controlResultNamed = (run: FrameRun): FrameAnswer => {
    const { message, agentFrame } = run;
    const { kind } = message.payload;
    if (kind === "control_result" && !message.requestId) {
      message.requestId = agentFrame.requestId;
    }
    run.hubReply =
      kind === "control_result" &&
      message.requestId !== undefined &&
      (ctx.pendingInstalls.has(message.requestId) ||
        ctx.fleetSyncs.has(message.requestId));
    return "continue";
  };

  return {
    commandQueue,
    stageChanged,
    stageCloneFiled,
    browsersHeard,
    fleetReported,
    catalogMoved,
    fleetConverging,
    browserHandedBack,
    passkeyHeard,
    streamRelayHeard,
    moveProgressed,
    accountBorrowed,
    controlResultNamed,
  };
};
