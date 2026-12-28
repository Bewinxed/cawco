/**
 * A session's sends and starts through its MCP tools (delegation-mcp.ts):
 * the caller's row read fresh, then the hub's one send path (sends.ts
 * `sessionSend`), the one step that writes a send's inputs and sends it
 * (work-items.ts `handOff`), or a start held until the session is in place
 * (spawns.ts `spawnSession`); what it carries out on its delegates
 * (`forward`): a send or an interrupt; and its answer to a delegate's ask
 * (`answerAsk`), which reaches the delegate running, asleep or done.
 * delegation-mcp.ts and delegation-actions.ts type their deps from these.
 */

import type { AskRecord } from "@cawco/core/asks";
import { controllerOf } from "@cawco/core/controller";
import type { HubEnvelope } from "@cawco/core/envelopes";
import type { ParkedAsk } from "@cawco/core/frames";
import type { PermissionMode } from "@cawco/core/harness/modes";
import type {
  ControlPayload,
  InstanceRow,
  SpawnPayload,
} from "@cawco/core/protocol";
import { CONTROL_INTERRUPT } from "@cawco/core/session/controls";
import type { PermissionResult } from "@cawco/core/session-messages";
import { askClosedWords } from "@cawco/core/words/ask-lines";

import { turnCutWords } from "@cawco/core/words/cuts";
import {
  delegateAnswerWords as answerWords,
  delegateWaitWords,
} from "@cawco/core/words/delegates";
import { ElysiaStatus, problem } from "elysia";
import { answerersOf, workOf } from "./answerers";
import type { ClosureContext } from "./closure-context";
import type { DbShape } from "./db";
import { answeredAskOf } from "./db/sends";
import type { createDelegateWaits } from "./delegate-waits";
import { sessionLabel } from "./labels";
import { awayProblem } from "./machine-answers";
import { answerPermission } from "./pending";
import type { createRelayControl } from "./relay-control";
import type { createSends, SessionSendEnvelope } from "./sends";
import { type createSpawns, peekParent } from "./spawns";
import { isLive } from "./work-item-state";
import { type HandoffInputs, mayStartRefusal } from "./work-items";

export type DelegationSendsDeps = Pick<
  ClosureContext,
  | "cutTurn"
  | "machineCalls"
  | "machineFault"
  | "noteInterrupt"
  | "pending"
  | "registry"
  | "sessionName"
  | "workItems"
> & {
  db: Pick<
    DbShape,
    "asks" | "getInstancesByIds" | "instanceIdOf" | "sendsIn" | "workItem"
  >;
  delegateWaits: Pick<ReturnType<typeof createDelegateWaits>, "personOnly">;
  saidInterrupt: ReturnType<typeof createRelayControl>["saidInterrupt"];
  sessionSend: ReturnType<typeof createSends>["sessionSend"];
  spawnSession: ReturnType<typeof createSpawns>["spawnSession"];
};

/**
 * What a session's tool call emits for the hub to carry out: any envelope
 * but a send, and a send only as a session's ({@link SessionSendEnvelope}),
 * which never speaks as the person.
 */
export type SessionEmitted =
  Exclude<HubEnvelope, { verb: "send" }> | SessionSendEnvelope;

/** A parent's answer as its delegate reads it: a denial with no words of its own says who denied what, by the kind of ask it was, the hub's (`owned`) or its process's (`parked`). */
const withDenial = (
  result: PermissionResult,
  owned: AskRecord | undefined,
  parked: ParkedAsk | undefined
): PermissionResult => {
  if (result.behavior !== "deny" || result.message) {
    return result;
  }
  const asked = owned?.asked.kind ?? parked?.payload.requestKind;
  return {
    ...result,
    message: asked === "question" ? answerWords.dismissed : answerWords.denied,
  };
};

export const createDelegationSends = (deps: DelegationSendsDeps) => {
  /** The row of the session whose tool call this is, read fresh: its permission may have changed mid-call; the problem when the hub has none. */
  const caller = (actor: InstanceRow) => {
    const [requester] = deps.db.getInstancesByIds([actor.id]);
    if (!requester) {
      return problem(400, {
        code: "delegation-caller-unknown",
        detail: "Unknown calling CawCo instanceId",
      });
    }
    return requester;
  };

  /**
   * The delegate `instanceId` names, which `requester` may control: the
   * session that directs it (core `controllerOf`), or its project's conversation (a co-parent of every work item of
   * the project, which may answer, steer and stop it); refused when it is
   * neither's.
   */
  const delegateDirected = (
    instanceId: string | undefined,
    requester: InstanceRow
  ) => {
    // A delegate named by a former id is acted on by its id now.
    const row = instanceId
      ? deps.db.getInstancesByIds([deps.db.instanceIdOf(instanceId)])[0]
      : undefined;
    if (!(
      row &&
      (controllerOf(row) === requester.id ||
        deps.workItems.ledBy(row.id, requester.id))
    )) {
      return problem(403, {
        code: "delegation-control-not-yours",
        detail:
          "you can only control the sessions you direct, or the work items of the project whose conversation you are",
      });
    }
    return row;
  };

  /**
   * Whether `requester` may answer what `row` asks: a session that answers
   * for it (answerers.ts), at any depth, as each is told of an ask that went
   * to the person; or the conversation of the project of the work it stands
   * on. Never the session whose work a check's reviewer checks.
   */
  const answersFor = (row: InstanceRow, requester: string): boolean =>
    answerersOf(deps.db, row).some((above) => above.id === requester) ||
    deps.workItems.ledBy(workOf(deps.db, row).id, requester);

  /** The session `instanceId` names, whose asks `requester` may answer ({@link answersFor}); refused when they aren't its. */
  const delegateAnswered = (instanceId: string, requester: InstanceRow) => {
    const [row] = deps.db.getInstancesByIds([deps.db.instanceIdOf(instanceId)]);
    return row && answersFor(row, requester.id)
      ? row
      : problem(403, {
          code: "delegation-control-not-yours",
          detail:
            "you can only answer the sessions you direct and the checks of their work, or the work items of the project whose conversation you are",
        });
  };

  /** Why `requester` can give its delegate `row` no turn again; undefined when it can. */
  const retiredReason = (
    row: InstanceRow,
    requester: InstanceRow
  ): string | undefined =>
    deps.workItems.refusal(row, {
      kind: "peer",
      from: requester.id,
      fromSession: requester.id,
    })?.reason;

  /**
   * What became of the answer to the hub's own ask `requestId`, which
   * `delegate` (as its row read before) is told: it has it, or it is kept at
   * the hub and is its next turn, waking it when it is at rest; or why it
   * did not reach it. Undefined for a harness's own prompt, whose process
   * took the answer.
   */
  const answerReached = (
    delegate: InstanceRow,
    requestId: string
  ): string | undefined => {
    const told = deps.db
      .sendsIn(delegate.id, ["pending", "read", "failed"])
      .findLast((send) => answeredAskOf(send) === requestId);
    if (!told) {
      return;
    }
    if (told.state === "failed") {
      return answerWords.unreached(told.reason ?? "the send failed");
    }
    return delegate.status === "sleeping"
      ? answerWords.wakes
      : answerWords.reaches;
  };

  /**
   * A delegate's ask answered by `requester`, its parent or its project's
   * conversation, whether the delegate runs or sleeps: a question the hub owns
   * (asks.ts) is its asker's parent's to answer too, and a permit is, as the prompt it was kept from was; an
   * ask the hub raised and settles itself (an approval, a browser or connect
   * ask, a move, a proposal) only the person answers (delegate-waits.ts
   * `personOnly`). The answer's problem goes on in its status and code,
   * said for the delegate the target named, and with how its item stands
   * when that has ended, since its asks ended with it. Answers what became
   * of the answer.
   */
  const answerForDelegate = async (
    row: InstanceRow,
    requester: InstanceRow,
    requestId: string,
    result: PermissionResult
  ) => {
    const owned = deps.db.asks.get(requestId);
    const parked = deps.pending.get(requestId);
    if (parked && deps.delegateWaits.personOnly(parked)) {
      return problem(403, {
        code: "delegation-ask-person-only",
        detail: delegateWaitWords.refused,
      });
    }
    if (owned && owned.instanceId !== row.id) {
      return problem(403, {
        code: "delegation-ask-not-theirs",
        detail: "That ask isn't this delegate's.",
      });
    }
    // Its refusal says which delegate the target named: an ask that is
    // no longer pending reads the same for every session otherwise.
    const said = (why: string) =>
      `Your delegate ${sessionLabel(row).tag}, ask ${requestId}: ${why}`;
    const item = row.workItemId ? deps.db.workItem(row.workItemId) : undefined;
    const over =
      item && !isLive(item.state)
        ? answerWords.itemOver(item.state, item.error)
        : undefined;
    // Closed before this answer, or its session past any turn: said with how
    // its item stands, and nothing is recorded.
    const unanswerable =
      owned && owned.state !== "open"
        ? askClosedWords(owned)
        : retiredReason(row, requester);
    if (unanswerable) {
      return problem(409, {
        code: "delegation-ask-unanswerable",
        detail: said(
          [unanswerable, over, answerWords.notRecorded]
            .filter(Boolean)
            .join(" ")
        ),
      });
    }
    const answered = await answerPermission(
      deps.pending,
      row.id,
      requestId,
      withDenial(result, owned, parked),
      { via: "session", name: deps.sessionName(requester) }
    ).catch((error: unknown) => {
      throw new Error(
        said(error instanceof Error ? error.message : String(error)),
        { cause: error }
      );
    });
    if (answered) {
      return problem(answered.status, {
        code: answered.response.code,
        detail: said(answered.response.detail),
      });
    }
    return answerReached(row, requestId) ?? "";
  };

  /**
   * A control `requester` sends its delegate `row` on its machine, from
   * `requester`; an interrupt is noted and cuts the turn it lands in, said
   * as that session's.
   */
  const controlDelegate = (
    envelope: HubEnvelope<"control">,
    row: InstanceRow,
    requester: InstanceRow,
    control: ControlPayload
  ) => {
    const agent = deps.registry.agent(row.machineId);
    if (!agent) {
      return awayProblem(
        row.machineId,
        deps.machineFault(row.machineId, "offline")
      );
    }
    deps.machineCalls.sendToMachine(agent, {
      ...envelope,
      instanceId: row.id,
      machineId: row.machineId,
      payload: { ...control, instanceId: row.id, from: requester.id },
    });
    if (control.method === CONTROL_INTERRUPT) {
      deps.saidInterrupt(row.id, `by session ${requester.id}`);
      deps.noteInterrupt(row.id);
      deps.cutTurn(
        row.id,
        turnCutWords.interruptFrom(`“${deps.sessionName(requester)}”`)
      );
    }
  };

  return {
    /** {@link answersFor}, by the session's id. */
    answersFor: (instanceId: string, requester: string): boolean => {
      const [row] = deps.db.getInstancesByIds([instanceId]);
      return row !== undefined && answersFor(row, requester);
    },
    caller,

    /**
     * Hands a session's send to the hub's one send path now, and answers
     * what became of it; a send that does not go answers the hub's problem.
     */
    deliver: async (envelope: SessionSendEnvelope, actor: InstanceRow) => {
      const requester = caller(actor);
      if (requester instanceof ElysiaStatus) {
        return requester;
      }
      const sent = deps.sessionSend(envelope, requester);
      if (!("hold" in sent) || sent.hold !== "recut") {
        return sent;
      }
      const reopens = await deps.workItems.reopening(
        envelope.payload.instanceId
      );
      return { ...sent, ...(reopens ? { reopens } : {}) };
    },

    /**
     * A handoff with inputs: written and sent in one step of the receiver's
     * workspace's turn (work-items.ts `handOff`).
     */
    handOff: async (
      target: string,
      inputs: unknown[],
      compose: (landed: HandoffInputs) => SessionSendEnvelope,
      actor: InstanceRow
    ) => {
      const requester = caller(actor);
      if (requester instanceof ElysiaStatus) {
        return requester;
      }
      return await deps.workItems.handOff(
        target,
        requester.id,
        inputs,
        (landed) => {
          const sent = deps.sessionSend(compose(landed), requester);
          return sent instanceof ElysiaStatus
            ? sent
            : { ...sent, ...(landed.cut ? { cut: landed.cut } : {}) };
        }
      );
    },

    /**
     * A session's start_session: the caller's own machine unless it named
     * one, refused to a leaf (one that may not start any type), held until
     * in place. Answers the folder it runs in as the hub settled it.
     */
    spawn: async (
      envelope: HubEnvelope<"spawn"> & {
        payload: { fallbackPermissionMode?: PermissionMode };
      },
      actor: InstanceRow
    ) => {
      const requester = caller(actor);
      if (requester instanceof ElysiaStatus) {
        return requester;
      }
      const refused = mayStartRefusal(requester, null);
      if (refused) {
        return problem(403, {
          code: "work-item-may-not-start",
          detail: refused,
        });
      }
      const { fallbackPermissionMode, ...asked } = envelope.payload;
      // The agent's check, nested under the agent whatever its call named.
      const { parentToolUseId } = peekParent(asked);
      const payload: SpawnPayload = {
        ...asked,
        parent: {
          instanceId: requester.id,
          ...(parentToolUseId ? { toolUseId: parentToolUseId } : {}),
        },
      };
      return await deps.spawnSession(
        envelope.machineId || requester.machineId,
        payload,
        "check",
        fallbackPermissionMode
      );
    },

    /**
     * Carries out what a call emitted, as session `actor`: a send through
     * the one send path, or an interrupt of a delegate it may control; the
     * hub's problem when it may not.
     */
    forward: (envelope: SessionEmitted, actor: InstanceRow) => {
      // The MCP resolver supplies the caller separately, never from provenance
      // on an envelope. Recheck the row in case its permission changed mid-call.
      const requester = caller(actor);
      if (requester instanceof ElysiaStatus) {
        return requester;
      }
      if (envelope.verb === "send") {
        const sent = deps.sessionSend(envelope, requester);
        return sent instanceof ElysiaStatus ? sent : undefined;
      }
      if (!(
        envelope.verb === "control" &&
        envelope.payload.method === CONTROL_INTERRUPT
      )) {
        throw new Error(`Unsupported delegation operation ${envelope.verb}`);
      }
      const row = delegateDirected(envelope.instanceId, requester);
      if (row instanceof ElysiaStatus) {
        return row;
      }
      const retired = retiredReason(row, requester);
      return retired
        ? problem(409, { code: "delegation-control-retired", detail: retired })
        : controlDelegate(envelope, row, requester, envelope.payload);
    },

    /**
     * `answer_delegate` from `actor`: `result` answers the ask `requestId`
     * of its delegate `instanceId`, in whatever state that is ({@link
     * answerForDelegate}). Answers what became of it; the hub's problem when
     * it may not be answered.
     */
    answerAsk: async (
      instanceId: string,
      requestId: string,
      result: PermissionResult,
      actor: InstanceRow
    ) => {
      const requester = caller(actor);
      if (requester instanceof ElysiaStatus) {
        return requester;
      }
      const row = delegateAnswered(instanceId, requester);
      return row instanceof ElysiaStatus
        ? row
        : await answerForDelegate(row, requester, requestId, result);
    },
  };
};

export type DelegationSends = ReturnType<typeof createDelegationSends>;
