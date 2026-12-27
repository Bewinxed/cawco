/** A control's answer finding who waits on it, and the fan-out to dashboards. */

import { FLEET_DELTA } from "@cawco/core/fleet";
import {
  CONTROL_SET_EFFORT,
  CONTROL_SET_MODEL,
} from "@cawco/core/session/controls";
import { INSTALL_TOOL } from "@cawco/core/tools";
import { AskCard } from "../ask-presentation";
import type { HubContext } from "../hub-context";
import { answerOf, type ControlResult } from "../machine-answers";
import { externalizeImages } from "../media";
import type { SettingPick } from "../setting-pick-shapes";

import type { FrameAnswer, FrameRun } from "./frame-run";

export type ControlRepliesContext = Pick<
  HubContext,
  | "db"
  | "fleetSyncs"
  | "keepPick"
  | "keepCopiesOn"
  | "lifecycle"
  | "machineCalls"
  | "machineName"
  | "pending"
  | "pendingInstalls"
  | "pickAsks"
  | "registry"
  | "sendToClient"
  | "startAnswered"
  | "streams"
  | "transcripts"
  | "welcomeConverge"
>;

export const controlReplyStagesOf = (ctx: ControlRepliesContext) => {
  const installAnswered = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    // An install answering, whoever asked for it: the cell is the hub's
    // to keep, and the reply still goes wherever it was going.
    const install = message.requestId
      ? ctx.pendingInstalls.get(message.requestId)
      : undefined;
    if (
      install &&
      message.payload.kind === "control_result" &&
      message.requestId
    ) {
      ctx.pendingInstalls.delete(message.requestId);
      // Each press that joined it is answered with this answer, under its
      // own request id, where it waits (relay-control.ts).
      for (const joined of install.joined ?? []) {
        const result: ControlResult = {
          ...message.payload,
          requestId: joined.requestId,
        };
        if (joined.replyAsFrame) {
          ctx.sendToClient(joined.dashboard, {
            ...message,
            requestId: joined.requestId,
            payload: result,
          });
        } else {
          ctx.streams.settleCommand(joined.requestId, result);
        }
      }
      // A copy left older than the release it was sent to reach says
      // why on its row (agent tools.ts `install`), and is due no other
      // until a newer release (core `toolUpdateOf`).
      // Its answer read as the install's type where it arrives: one that is
      // not a tool's status changes no cell, and the frame goes on.
      const status = answerOf(
        INSTALL_TOOL,
        message.payload,
        ctx.machineName(message.machineId)
      );
      if (status.ok) {
        ctx.db.setAgentToolCell(message.machineId, status.result);
      }
      // The answer moves whether a copy there is due, and an install
      // that was in flight held back the pass for that tool: it runs
      // now (tool-installs.ts `keepCopies`).
      ctx.keepCopiesOn(message.machineId);
    }
    return "continue";
  };

  const syncAnswered = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    // A transcript delete answering: once the machine says it is gone,
    // every row that named it goes with it, through the one
    // per-session delete, and every dashboard sees it leave.
    // A sync answering, whoever asked for it: the machine's own account
    // of what it now has is the hub's to keep, and the reply still goes
    // wherever it was going.
    // A refusal is kept too, in the machine's words, on its row.
    if (
      message.requestId &&
      message.payload.kind === "control_result" &&
      ctx.fleetSyncs.has(message.requestId)
    ) {
      // Read as a delta's ACK where it arrives: one that is not its type
      // is the machine's refusal of the delta, and the frame goes on.
      const ack = answerOf(
        FLEET_DELTA,
        message.payload,
        ctx.machineName(message.machineId)
      );
      ctx.fleetSyncs.answered(message.requestId, ack);
      ctx.welcomeConverge.answered(message.machineId, ack);
    }
    return "continue";
  };

  const controlAnswered = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A control a route is waiting on: the reply is that request's
    // answer and nobody else's news.
    if (body.kind === "control_result" && message.requestId) {
      ctx.lifecycle.answered(message.requestId, body.ok);
      ctx.startAnswered(
        message.requestId,
        body.ok ? undefined : (body.error ?? "")
      );
      // A request the hub watches (a forwarded one, a launch's start) is
      // answered: its watch ends, and its reply is routed, never unrouted.
      if (ctx.machineCalls.sentAnswered(message.requestId)) {
        run.hubReply = true;
      }
      const answering = ctx.machineCalls.waiting.get(message.requestId);
      if (answering) {
        ctx.machineCalls.waiting.delete(message.requestId);
        answering(body);
        return "stop";
      }
      // One whose caller was told no answer came is nobody's: said
      // once and dropped as it came. Read on for dashboards, a late
      // transcript's pictures were stored one by one on the hub's
      // thread, and three such answers held it past its updater's
      // 3 s (nightly 5575, build-box, 2026-10-24 22:53:59).
      if (ctx.machineCalls.lateAnswer({ ...message, payload: body })) {
        return "stop";
      }
    }
    return "continue";
  };

  /** A pick its process applied: the session's row takes it, the mode from its receipt (launches.ts `noteSessionSettings`). */
  const pickApplied = (instanceId: string, pick: SettingPick): void => {
    if (pick.method === CONTROL_SET_EFFORT) {
      ctx.db.chooseEffort(instanceId, pick.value);
    }
    if (pick.method === CONTROL_SET_MODEL) {
      ctx.db.patchInstance(instanceId, { model: pick.value });
    }
  };

  const pickAnswered = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // A setting's pick answered (relay-control.ts `noteControl`). Applied,
    // its row takes it, which every later launch of the session runs on.
    // With no process to take it (`not-running`: it ended or slept before
    // the hub heard), it is kept on its row as any pick no process takes is
    // (setting-picks.ts `keepPick`), and the command is answered with what
    // that did. One the process refused (pi: its model has no such level)
    // is not kept, and its command fails in the process's words.
    if (body.kind !== "control_result" || !message.requestId) {
      return "continue";
    }
    const asked = ctx.pickAsks.get(message.requestId);
    if (!asked) {
      return "continue";
    }
    ctx.pickAsks.delete(message.requestId);
    if (body.ok) {
      pickApplied(asked.instanceId, asked.pick);
      return "continue";
    }
    if (body.refusal?.kind !== "not-running") {
      return "continue";
    }
    const [row] = ctx.db.getInstancesByIds([asked.instanceId]);
    const kept = row
      ? ctx.keepPick(row, asked.pick)
      : { refusal: body.error ?? "" };
    message.payload = {
      kind: "control_result",
      requestId: body.requestId,
      ...(body.instanceId ? { instanceId: body.instanceId } : {}),
      ...(kept === "kept" ? { ok: true } : { ok: false, error: kept.refusal }),
    };
    return "continue";
  };

  /**
   * The start a rewind went with, answered: made, the conversation is back
   * there for good; refused, its transcript was never cut. One a stop ended
   * while it waited for the session's turn is still the person's rewind: it
   * goes with the session's next start.
   */
  const rewindAnswered = (requestId: string, made: boolean): void => {
    const rewound = ctx.db.rewinds.carriedBy(requestId);
    if (
      !rewound ||
      (!made && ctx.db.ownedInstance(rewound)?.endIntent === "stop")
    ) {
      return;
    }
    ctx.db.rewinds.drop(rewound);
    if (!made) {
      ctx.transcripts.reread(rewound);
    }
  };

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one stage of the agent socket: its branches are this frame kind's handling in its fixed sequence.
  const fanOut = (run: FrameRun): FrameAnswer => {
    const { message } = run;
    const body = message.payload;
    // From here on the message is bound for dashboards, which get
    // images as references to fetch when shown, not as bytes.
    externalizeImages(message.payload);
    // A control's reply that settles a Ledger command turns into that
    // command's `applied`/`failed` ack. Read BEFORE the routing below
    // but allowed to preempt nothing: if a dashboard is also waiting on
    // this request id the old way, it still gets its reply.
    const settled =
      body.kind === "control_result" &&
      message.requestId !== undefined &&
      ctx.streams.settleCommand(message.requestId, body);
    if (body.kind === "control_result" && message.requestId) {
      rewindAnswered(message.requestId, body.ok);
    }
    // A control's reply belongs to the dashboard that asked; the rest is fan-out.
    const requester =
      message.requestId && body.kind === "control_result"
        ? ctx.registry.takeRequester(message.requestId)
        : undefined;
    if (body.kind === "control_result" && requester) {
      ctx.sendToClient(requester, { ...message, payload: body });
    }
    // An acknowledged command's reply is that command's news and nobody
    // else's — the same rule as the line above, in the newer dialect.
    // Without it the reply would fall through to the fleet-wide
    // broadcast that an unrouted `control_result` gets today, and every
    // dashboard would draw an error for a command it never sent.
    else if (settled) {
      return "stop";
    } else if (body.kind === "control_result") {
      // A reply without a live requester is not fleet news. This
      // includes late answers after a socket closed or a read timed out.
      if (!run.hubReply) {
        ctx.machineCalls.logUnroutedReply({ ...message, payload: body });
      }
      return "stop";
    } else if (body.kind === "frame" && message.instanceId) {
      // Folded into the session's transcript here, for every frame and
      // whether or not anyone follows it: what it changed is sequenced
      // onto the session's stream, so the ring can answer a resume from
      // a socket that connects a minute from now. Everything else —
      // permission_request, instances, delegate_event, usage, pulse,
      // error, and any kind a future build adds — broadcasts, so an
      // unknown kind is never silently dropped.
      ctx.transcripts.ingest(message.instanceId, body);
    } else if (body.kind === "permission_request") {
      // A parked ask goes out as its card, its secrets hidden
      // (`AskCard`); the ledger keeps the call as it was asked. One that is
      // not parked is a fault in the stages before this one.
      const ask = message.requestId
        ? ctx.pending.get(message.requestId)
        : undefined;
      if (!ask) {
        throw new Error(
          `Permission request ${message.requestId ?? "(no id)"} reached the fan-out without being parked.`
        );
      }
      ctx.registry.broadcast(AskCard.of(ask));
    } else {
      ctx.registry.broadcast({ ...message, payload: body });
    }
    return "continue";
  };

  return {
    installAnswered,
    syncAnswered,
    pickAnswered,
    controlAnswered,
    fanOut,
  };
};
