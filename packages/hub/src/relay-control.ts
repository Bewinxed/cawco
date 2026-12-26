import { CONTROL_USE_ACCOUNT_RESET } from "@cawco/core/accounts/controls";
import { RESOLVE_PERMISSION, WITHDRAW_PERMISSION } from "@cawco/core/ask-tools";
import { ANSWER_ACTS, type AskAnswer } from "@cawco/core/asks";
import type { HubEnvelope } from "@cawco/core/envelopes";
import { INSPECT_CONFIG } from "@cawco/core/fleet";
import type { ArrivingAsk } from "@cawco/core/frames";
import { harnessName } from "@cawco/core/harness/kinds";
import { traitsOf } from "@cawco/core/harness/traits";
import { isRecord } from "@cawco/core/is-record";
import type { ControlPayload, InstanceRow } from "@cawco/core/protocol";
import { questionsOf } from "@cawco/core/question";
import {
  CONTROL_INTERRUPT,
  CONTROL_RELOAD_SKILLS,
  CONTROL_SET_MODEL,
} from "@cawco/core/session/controls";
import type { PermissionResult } from "@cawco/core/session-messages";
import { shortId } from "@cawco/core/short-id";
import {
  STAGE_COMPONENTS,
  STAGE_DESIGN,
  STAGE_ENSURE,
  STAGE_RENDER,
  STAGE_WARM,
  STAGE_WRITE,
} from "@cawco/core/stage";
import {
  STAGE_BUILD,
  STAGE_BUILD_DROP,
  STAGE_BUILD_FILES,
} from "@cawco/core/stage-build";
import { PermissionResultSchema } from "@cawco/core/stored-shapes";
import { unshownAskMessage } from "@cawco/core/words/ask-lines";
import { turnCutWords } from "@cawco/core/words/cuts";
import { awaySendWords } from "@cawco/core/words/held-sends";
import { pictureWords } from "@cawco/core/words/pictures";
import { turnWords } from "@cawco/core/words/turns";
import {
  CONTROL_HOST_OUTPUTS,
  CONTROL_HOST_SCRATCH_REMOVE,
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_CLEAR,
  CONTROL_INPUTS_COPY,
  CONTROL_INPUTS_LIST,
  CONTROL_INPUTS_READ,
  CONTROL_INPUTS_ROOM,
  CONTROL_INPUTS_WRITE,
  CONTROL_OUTPUT_READ,
  CONTROL_OUTPUTS_CARRY,
  CONTROL_OWN_FOLDER_REST,
  CONTROL_OWN_FOLDER_RETIRE,
  CONTROL_OWN_FOLDERS_POINT,
  CONTROL_WORKSPACE_ARCHIVE,
  CONTROL_WORKSPACE_AT,
  CONTROL_WORKSPACE_BOUNDARY,
  CONTROL_WORKSPACE_BUNDLE,
  CONTROL_WORKSPACE_CHANGES,
  CONTROL_WORKSPACE_CLONES,
  CONTROL_WORKSPACE_CREATE,
  CONTROL_WORKSPACE_DISCARD,
  CONTROL_WORKSPACE_FOLDERS,
  CONTROL_WORKSPACE_LAND,
  CONTROL_WORKSPACE_ORIGIN,
  CONTROL_WORKSPACE_OUTPUTS,
  CONTROL_WORKSPACE_PUT_AWAY,
  CONTROL_WORKSPACE_SAVE,
  CONTROL_WORKSPACE_WORK_END,
} from "@cawco/core/workspace/controls";
import { Effect } from "effect";
import { ElysiaStatus, problem } from "elysia";
import { answeredWithOriginal } from "./ask-presentation";
import type { ClosureContext } from "./closure-context";
import type { PublicInstanceRow } from "./db/instances";
import {
  awayProblem,
  type ControlResult,
  unansweredIn,
} from "./machine-answers";
import type { AnswerFrom } from "./pending";
import { answerPermission } from "./pending";
import { PERSON_CONTROLS } from "./person-acts";
import type { AnyProblem } from "./refusal";
import type { createSends } from "./sends";
import { type SettingPick, settingPickOf } from "./setting-pick-shapes";
import type { createSettingPicks } from "./setting-picks";
import { unreachable } from "./unreachable";
import type { ClientSocket } from "./wire-socket";

/** Workspace controls only the hub sends: a dashboard's control naming one is refused at the relay. */
const HUB_WORKSPACE_CONTROLS: ReadonlySet<string> = new Set([
  CONTROL_WORKSPACE_SAVE,
  CONTROL_INPUTS_ADMIT,
  CONTROL_INPUTS_CLEAR,
  CONTROL_INPUTS_COPY,
  CONTROL_INPUTS_LIST,
  CONTROL_INPUTS_READ,
  CONTROL_INPUTS_ROOM,
  CONTROL_INPUTS_WRITE,
  CONTROL_WORKSPACE_LAND,
  CONTROL_WORKSPACE_ARCHIVE,
  CONTROL_WORKSPACE_AT,
  CONTROL_WORKSPACE_BOUNDARY,
  CONTROL_WORKSPACE_BUNDLE,
  CONTROL_WORKSPACE_CHANGES,
  CONTROL_WORKSPACE_CLONES,
  CONTROL_WORKSPACE_CREATE,
  CONTROL_WORKSPACE_DISCARD,
  CONTROL_WORKSPACE_FOLDERS,
  CONTROL_WORKSPACE_OUTPUTS,
  CONTROL_WORKSPACE_PUT_AWAY,
  CONTROL_WORKSPACE_ORIGIN,
  CONTROL_WORKSPACE_WORK_END,
  CONTROL_HOST_OUTPUTS,
  CONTROL_HOST_SCRATCH_REMOVE,
  CONTROL_OUTPUT_READ,
  CONTROL_OUTPUTS_CARRY,
  CONTROL_OWN_FOLDER_REST,
  CONTROL_OWN_FOLDER_RETIRE,
  CONTROL_OWN_FOLDERS_POINT,
]);
/**
 * Stage controls only the hub sends (`onStage`), with the workspace or place
 * it resolved for the session or sheet: one a dashboard sent would start the
 * project's own toolchain, or write files, at whatever path it named.
 */
const HUB_STAGE_CONTROLS: ReadonlySet<string> = new Set([
  STAGE_COMPONENTS,
  STAGE_DESIGN,
  STAGE_ENSURE,
  STAGE_RENDER,
  STAGE_WARM,
  STAGE_WRITE,
  STAGE_BUILD,
  STAGE_BUILD_FILES,
  STAGE_BUILD_DROP,
]);
/** Why a dashboard's control naming `method` is the hub's alone, or nothing when it may go to the machine. */
const hubOwnedControl = (method: string): string | undefined => {
  if (method === CONTROL_RELOAD_SKILLS) {
    return "Skills reload when synced fleet content changes.";
  }
  if (method === INSPECT_CONFIG) {
    // The raw inspection carries a connector's keys; a dashboard reads it
    // masked, through POST /api/agents/:machineId/inspect.
    return `${method} is the hub's to send. Read a machine's config with POST /api/agents/:machineId/inspect.`;
  }
  if (method === CONTROL_USE_ACCOUNT_RESET) {
    // The person's own press, through the route that keeps it theirs (person-acts.ts).
    return `${method} is the hub's to send. An account's reset is used with POST /api/accounts/:id/resets/:reset/use.`;
  }
  if (HUB_WORKSPACE_CONTROLS.has(method)) {
    return `${method} is the hub's to send. A workspace retires on its own once its work lands; a held one is discarded with POST /api/workspaces/:id/archive and discard: true.`;
  }
  if (HUB_STAGE_CONTROLS.has(method)) {
    return `${method} is the hub's to send, for a session's design graph or design_map.`;
  }
};

/** Why a permission's answer that names no ask, or says neither allow nor deny, is not given. */
export const ANSWER_UNREAD =
  "This answer names no ask, or says neither allow nor deny.";

/** The first argument of a `control` of `method`, when it is a string. */
const controlArg = (
  control: ControlPayload,
  method: string
): string | undefined => {
  const id = control.method === method ? control.args?.[0] : undefined;
  return typeof id === "string" ? id : undefined;
};

/**
 * A `control` answering a permission: the ask it answers, and what it says,
 * read as a permission's answer. None when it names no ask, or says
 * neither allow nor deny.
 */
const answerOfControl = (
  control: ControlPayload
):
  | { act?: AskAnswer["act"]; requestId: string; result: PermissionResult }
  | undefined => {
  const [requestId, said, how] = control.args ?? [];
  if (control.method !== RESOLVE_PERMISSION || typeof requestId !== "string") {
    return undefined;
  }
  const result = PermissionResultSchema.safeParse(said);
  const act = isRecord(how)
    ? ANSWER_ACTS.find((one) => one === how.act)
    : undefined;
  return result.success
    ? { requestId, result: result.data, ...(act ? { act } : {}) }
    : undefined;
};

export type RelayControlContext = Pick<
  ClosureContext,
  | "accountProviderFor"
  | "answeredFrom"
  | "answeringPermissions"
  | "releaseTurns"
  | "awaySends"
  | "byIdNow"
  | "claimAccount"
  | "cutTurn"
  | "db"
  | "designSystem"
  | "machineCalls"
  | "pickAsks"
  | "endSession"
  | "forward"
  | "hubAsks"
  | "installArgs"
  | "lifetime"
  | "installAsk"
  | "keepPrompt"
  | "machineFault"
  | "moves"
  | "stoppedByPerson"
  | "notifications"
  | "owedMoves"
  | "ownsPermission"
  | "pickWithMove"
  | "pending"
  | "pendingInstalls"
  | "recordDelegateAnswer"
  | "registry"
  | "relaunchOnAccount"
  | "sendToClient"
  | "sessionIdle"
  | "typeProposals"
  | "silentWords"
  | "streams"
> &
  Pick<
    ReturnType<typeof createSends>,
    "commandAwayWords" | "deliverSend" | "givenThere"
  > &
  Pick<ReturnType<typeof createSettingPicks>, "keepPick" | "processTakes">;

export const createRelayControl = (ctx: RelayControlContext) => {
  /**
   * A dashboard's `send` command, taken: the one send path, and a log line.
   * Its record — pending, or failed with why — is the answer every tab hears.
   * One the hub refuses outright, keeping no record (a conversation gone),
   * answers its problem: the command is answered `failed` with it
   * (stream.ts), else the tab that sent it waits on a record that never
   * comes.
   */
  const relaySend = (message: HubEnvelope<"send">) => {
    // Provenance (NEW.md, cross-session delivery incident): which tab it
    // believed it was sending from. It is the one thing that makes "a send
    // landed on the wrong session" provable after the fact instead of merely
    // suspected.
    // `presenceId` is the tab's presence, cut as the `[presence]` lines cut
    // it: the send reads against what that tab said it had in front.
    const { provenance } = message.payload;
    // The person's own words are their input, on the device they came
    // from, before the send is handed on: its presence line, and the end of
    // an away stretch, read them.
    if (message.payload.message.origin.kind === "human") {
      ctx.notifications.spoke(
        provenance?.presenceId,
        message.payload.instanceId
      );
    }
    // A picture its session's harness does not take (Claude Code takes
    // Anthropic's four alone), refused before it is taken, in the words its
    // composer says it in; one that hands its pictures on to its provider
    // takes any a provider takes.
    const [row] = ctx.db.getInstancesByIds([message.payload.instanceId]);
    const { pictureTypes } = traitsOf(row?.harness);
    const unsent = (message.payload.images ?? []).find(
      ({ mediaType }) => !pictureTypes.includes(mediaType)
    );
    if (unsent && row) {
      return problem(422, {
        code: "picture-type-refused",
        detail: pictureWords.typeRefused(
          unsent.mediaType,
          harnessName(row.harness),
          pictureTypes
        ),
      });
    }
    const record = ctx.deliverSend(message);
    const taken =
      record instanceof ElysiaStatus
        ? `not taken: ${record.response.detail}`
        : (record?.state ?? "not taken");
    console.log(
      `[hub] send -> ${message.payload.instanceId} (${taken})${
        provenance
          ? ` client ${provenance.clientId ?? "?"} presence ${provenance.presenceId ? shortId(provenance.presenceId) : "?"}`
          : ""
      }`
    );
    return record instanceof ElysiaStatus ? record : undefined;
  };

  /**
   * A dashboard's `control`, whole: relay it, route its reply back, settle
   * whatever the call answers (a parked permission, a delegate's ask, a tool
   * cell, a fleet sync). Extracted for the same reason as {@link relaySend}.
   *
   * `replyAsFrame`: a dashboard's `control` verb is answered with a
   * `control_result` frame on its socket; a command envelope (stream.ts, the
   * five control kinds a command carries) is answered by settling that
   * command, and a frame too would report the same outcome twice.
   */
  /**
   * One answer transaction for dashboards, the app and parent tools. The
   * machine's receipt and the ledger's settlement must both precede success.
   * `from` is where it was given, said to every screen with the ask's end.
   */
  const answerPendingPermission = async (
    instanceId: string,
    requestId: string,
    answer: PermissionResult,
    from: AnswerFrom
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one transaction validates ownership, hub-raised answers, delivery receipts and concurrent process death before reporting success.
  ): Promise<AnyProblem | undefined> => {
    // An ask the hub owns (asks.ts), named by its id alone: taken once
    // from its row, which runs what it asked as it was shown; a second
    // answer is refused there, saying who gave the first and when. One told
    // to the asker's parent (a question, a routed permit) is filed as its
    // answer there too, as a live prompt's is below.
    if (ctx.hubAsks.answer(requestId, answer, from)) {
      const [asker] = ctx.db.getInstancesByIds([
        ctx.db.asks.get(requestId)?.instanceId ?? "",
      ]);
      if (asker) {
        ctx.recordDelegateAnswer(
          asker.machineId,
          asker.id,
          requestId,
          answer,
          from
        );
      }
      return;
    }
    const parked = ctx.pending.get(requestId);
    if (!parked || parked.instanceId !== instanceId) {
      throw new Error("That request is no longer pending.");
    }
    // Clients held the ask with its secrets hidden; the call runs as asked.
    const result = answeredWithOriginal(parked, answer);
    if (ctx.answeringPermissions.has(requestId)) {
      throw new Error("That request is already being answered.");
    }
    // Its process is on a machine that is away: the hub keeps the prompt as
    // its own ask and takes the answer now, which waits for that machine as
    // the person's words do and is given to the prompt if it still stands
    // there (asks.ts `arrived`).
    if (!ctx.registry.agent(parked.machineId) && ctx.keepPrompt(parked)) {
      return await answerPendingPermission(instanceId, requestId, answer, from);
    }
    const receipt: { answer: AskAnswer; outcome?: "answered" | "cancelled" } = {
      answer: { ...from, behavior: result.behavior },
    };
    ctx.answeringPermissions.set(requestId, receipt);
    try {
      // A delegate type proposal (type-proposals.ts): applied or rejected
      // here, its ask settled once that is done; one that no longer applies
      // stays parked. It reads the person's own answer: the files they
      // edited in the card's diff (`updatedInput.edits`) are theirs, the
      // proposal itself the hub's kept file, never the client's copy.
      if (ctx.typeProposals.owns(requestId)) {
        const refused = await ctx.typeProposals.answer(requestId, answer);
        if (refused) {
          return refused;
        }
        if (receipt.outcome !== "answered") {
          throw new Error("That request is no longer pending.");
        }
        return;
      }
      // A design proposal (design-system.ts): written and committed, or
      // declined, its session told either way.
      if (ctx.designSystem.owns(requestId)) {
        const failed = await ctx.designSystem.answer(requestId, result);
        if (failed) {
          return failed;
        }
        if (receipt.outcome !== "answered") {
          throw new Error("That request is no longer pending.");
        }
        return;
      }
      // A hub-raised ask is settled here, never delivered to a machine: a
      // move.
      if (ctx.moves.answer(requestId, result)) {
        if (receipt.outcome !== "answered") {
          throw new Error("That request is no longer pending.");
        }
        return;
      }
      if (!ctx.ownsPermission(parked)) {
        ctx.pending.resolve(requestId, "cancelled");
        throw new Error("That request is no longer pending.");
      }
      const delivered = await ctx.machineCalls.callAgent(
        parked.machineId,
        RESOLVE_PERMISSION,
        [requestId, result],
        undefined,
        instanceId
      );
      switch (delivered.kind) {
        case "unanswered":
          throw new Error(
            delivered.reason === "dead"
              ? ctx.machineFault(parked.machineId, "offline")
              : `Permission answer got no reply: ${ctx.silentWords(parked.machineId, delivered)}.`
          );
        case "answered":
          if (!delivered.value.ok) {
            throw new Error(
              delivered.value.error ?? "The session refused the answer."
            );
          }
          break;
        default:
          throw unreachable(delivered);
      }
      if (receipt.outcome === "cancelled" || !ctx.ownsPermission(parked)) {
        ctx.pending.resolve(requestId, "cancelled");
        throw new Error("That request is no longer pending.");
      }
      ctx.pending.resolve(requestId);
      if (receipt.outcome !== "answered") {
        throw new Error("That request is no longer pending.");
      }
      ctx.recordDelegateAnswer(
        parked.machineId,
        instanceId,
        requestId,
        result,
        from
      );
    } finally {
      ctx.answeringPermissions.delete(requestId);
      // One whose answer did not land still holds its turn, and the person
      // may have left its chat meanwhile.
      ctx.releaseTurns();
    }
  };

  /**
   * The person's answer to a prompt, kept while its machine was away, given
   * to the process that holds that prompt still (asks.ts `arrived`): its
   * message is let go once the process has it, and goes as a message when it
   * did not take it.
   */
  const answerStanding = (
    ask: ArrivingAsk,
    { result, send }: { result: PermissionResult; send: string }
  ): void => {
    const requestId = ask.requestId ?? "";
    ctx.givenThere(
      send,
      Effect.tryPromise(async () => {
        const told = await ctx.machineCalls.callAgent(
          ask.machineId,
          RESOLVE_PERMISSION,
          [requestId, result],
          undefined,
          ask.instanceId
        );
        const took = told.kind === "answered" && told.value.ok;
        if (took) {
          ctx.hubAsks.given(requestId);
        }
        console.log(
          `[hub] answer kept for ${ask.instanceId ?? "none"}'s prompt ${requestId}: ${took ? "given to it, as it still stood" : "not taken, so it goes as a message"}`
        );
        return took;
      })
    );
  };

  /** A prompt a grant answers, allowed at its process with `result` (asks.ts `arrived`); said in the log either way. */
  const allowGranted = async (
    ask: ArrivingAsk,
    result: PermissionResult
  ): Promise<void> => {
    const requestId = ask.requestId ?? "";
    const allowed = await ctx.machineCalls.callAgent(
      ask.machineId,
      RESOLVE_PERMISSION,
      [requestId, result],
      undefined,
      ask.instanceId
    );
    let said: string;
    switch (allowed.kind) {
      case "unanswered":
        said = ctx.silentWords(ask.machineId, allowed);
        break;
      case "answered":
        said = allowed.value.ok
          ? "allowed"
          : (allowed.value.error ?? "the machine refused it");
        break;
      default:
        throw unreachable(allowed);
    }
    console.log(
      `[hub] granted call session=${ask.instanceId ?? "none"} request=${requestId}: ${said}`
    );
  };

  /**
   * A prompt taken back from the process that asked it: its call refused in
   * `words`, and its turn goes on. A machine that is away hears it as its
   * agent says the prompt again (turn-flow.ts `permissionAsked`).
   */
  const withdrawPrompt = async (
    ask: ArrivingAsk,
    words: string
  ): Promise<void> => {
    const requestId = ask.requestId ?? "";
    const withdrawn = await ctx.machineCalls.callAgent(
      ask.machineId,
      WITHDRAW_PERMISSION,
      [requestId, words],
      undefined,
      ask.instanceId
    );
    let said: string;
    switch (withdrawn.kind) {
      case "unanswered":
        said = ctx.silentWords(ask.machineId, withdrawn);
        break;
      case "answered":
        said = withdrawn.value.ok
          ? "the session was told and goes on"
          : (withdrawn.value.error ?? "the machine refused it");
        break;
      default:
        throw unreachable(withdrawn);
    }
    console.log(
      `[hub] prompt taken back session=${ask.instanceId ?? "none"} request=${requestId}: ${said}`
    );
  };

  /**
   * An ask admission refused (`askRefusal`) is taken back from the process
   * that asked it, in words saying it could not be shown and why, so its
   * turn goes on instead of waiting on a question nobody was shown.
   */
  const withdrawUnshown = (ask: ArrivingAsk, why: string): Promise<void> => {
    const { toolName, input } = ask.payload;
    const question = questionsOf(toolName, input) !== null;
    return withdrawPrompt(ask, unshownAskMessage(question, why));
  };

  const relayPermissionAnswer = (
    message: HubEnvelope<"control">,
    dashboard: ClientSocket,
    replyAsFrame: boolean
  ): boolean => {
    if (message.payload.method !== RESOLVE_PERMISSION) {
      return false;
    }
    const answer = answerOfControl(message.payload);
    const correlationId = message.requestId ?? message.payload.requestId;
    const reply = (frame: ControlResult): void => {
      if (replyAsFrame) {
        ctx.sendToClient(dashboard, {
          ...message,
          verb: "frames",
          payload: frame,
        });
      } else {
        ctx.streams.settleCommand(correlationId, frame);
      }
    };
    const failed = (reason: string): void => {
      console.error(
        `[hub] dashboard permission.answer ${answer?.requestId ?? "(no request)"} failed: ${reason}`
      );
      reply({
        kind: "control_result",
        requestId: correlationId,
        ok: false,
        error: reason,
      });
    };
    if (!answer) {
      failed(ANSWER_UNREAD);
      return true;
    }
    const from = ctx.answeredFrom(dashboard);
    if (!from) {
      failed(PERSON_CONTROLS.get(RESOLVE_PERMISSION) ?? ANSWER_UNREAD);
      return true;
    }
    // The correlation id belongs to the control; args[0] belongs to the ask.
    // A receipt is sent only after delivery AND the pending ledger settlement.
    answerPermission(
      ctx.pending,
      message.instanceId ?? message.payload.instanceId ?? "",
      answer.requestId,
      answer.result,
      { ...from, ...(answer.act ? { act: answer.act } : {}) }
    ).then(
      (refused) =>
        refused
          ? failed(refused.response.detail)
          : reply({
              kind: "control_result",
              requestId: correlationId,
              ok: true,
            }),
      (error: unknown) =>
        failed(error instanceof Error ? error.message : String(error))
    );
    return true;
  };

  /** Whether moving a pi or OpenCode row to `model` changes the provider of the account it runs on (or none). */
  const crossesProvider = (
    row: InstanceRow | undefined,
    model: string
  ): row is InstanceRow => {
    if (!row || traitsOf(row.harness).soleProvider !== null) {
      return false;
    }
    const current = row.accountId
      ? ctx.db.accounts.get(row.accountId)?.provider
      : undefined;
    // Read against the account it runs on: an OpenCode `openai/…` model
    // stays on the OpenAI API key it runs on, a ChatGPT plan signed in or
    // not (launch-accounts.ts `accountProviderFor`).
    return (
      ctx.accountProviderFor(
        row.machineId,
        row.harness,
        model,
        row.accountId ?? undefined
      ) !== current
    );
  };

  /**
   * A model change on a pi or OpenCode session that crosses into or out of
   * an account provider: the running process would go on reading the store
   * it started on, so its row takes the account placement gives the new
   * model (none for a model outside accounts) and the model rides a
   * relaunch owed to it ({@link owedMoves}, `model`): now when it is at
   * rest, else when its turn ends. A refusal when no account can take the
   * new model.
   */
  const crossModel = async (
    row: InstanceRow,
    model: string
  ): Promise<"carried" | { refusal: string }> => {
    // Read against the account it runs on, as `crossesProvider` reads it.
    const next = ctx.accountProviderFor(
      row.machineId,
      row.harness,
      model,
      row.accountId ?? undefined
    );
    const placed = next
      ? ctx.claimAccount(row.machineId, { ...row, model })
      : { accountId: undefined };
    if ("refusal" in placed) {
      return placed;
    }
    ctx.db.patchInstance(row.id, { accountId: placed.accountId ?? null });
    ctx.owedMoves.set(row.id, { move: null, waits: "turn", model });
    if (await ctx.sessionIdle(row)) {
      ctx.relaunchOnAccount(row.id);
    }
    return "carried";
  };

  /**
   * How a model picked for `row` goes, when a move carries it: one that
   * crosses an account provider ({@link crossModel}), or one picked while
   * the session owes a move to another account (limit-moves.ts
   * `pickWithMove`), judged against the account it lands on and carried
   * with the move. Undefined for every other pick. Either way the process a
   * move leaves is never asked to change: its account may be the one
   * refusing it.
   */
  const movedModelOf = (
    row: PublicInstanceRow,
    model: string
  ): Promise<"carried" | { refusal: string }> | undefined => {
    if (
      ctx.owedMoves.get(row.id)?.to === undefined &&
      crossesProvider(row, model)
    ) {
      return crossModel(row, model);
    }
    const taken = ctx.pickWithMove(row, model);
    return taken === undefined ? undefined : Promise.resolve(taken);
  };

  /**
   * How a setting picked for `instanceId` goes, when the hub answers it
   * itself: a model a move carries ({@link movedModelOf}), or any pick no
   * process takes now, kept on its row for its next launch
   * (setting-picks.ts `keepPick`), in any state of the session. Undefined
   * for a pick its running process takes, which goes on to its machine.
   */
  const settingPickFor = (
    instanceId: string,
    pick: SettingPick
  ): Promise<"carried" | "kept" | { refusal: string }> | undefined => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!row) {
      return;
    }
    if (pick.method === CONTROL_SET_MODEL) {
      // A person picked its model: from here on it is theirs, never swapped
      // for the hub's next pick at a refusal (start-model-moves.ts).
      ctx.db.patchInstance(instanceId, { hubModel: false });
      const moved = movedModelOf(row, pick.value);
      if (moved !== undefined) {
        return moved;
      }
    }
    return ctx.processTakes(row)
      ? undefined
      : Promise.resolve(ctx.keepPick(row, pick));
  };

  /**
   * A dashboard's pick of a setting the hub answers itself
   * ({@link settingPickFor}): never relayed. False for every other control,
   * and for a pick the session's running process takes, which goes on to
   * the machine.
   */
  const relaySettingPick = (
    message: HubEnvelope<"control">,
    dashboard: ClientSocket,
    replyAsFrame: boolean
  ): boolean => {
    const { instanceId, payload } = message;
    const read = settingPickOf(payload.method, payload.args?.[0]);
    if (!(instanceId && read)) {
      return false;
    }
    const requestId = message.requestId ?? payload.requestId;
    const receipt = (frame: ControlResult): void => {
      if (replyAsFrame) {
        ctx.sendToClient(dashboard, {
          ...message,
          verb: "frames",
          payload: frame,
        });
      } else {
        ctx.streams.settleCommand(requestId, frame);
      }
    };
    const pick =
      "refusal" in read
        ? Promise.resolve(read)
        : settingPickFor(instanceId, read);
    if (!pick) {
      return false;
    }
    // The receipt is sent when the pick is decided, or when deciding it
    // threw: a pick that failed says so on the command that asked for it.
    ctx.lifetime.fork(
      "setting pick",
      Effect.tryPromise({ try: () => pick, catch: (error) => error }).pipe(
        Effect.match({
          onSuccess: (taken) =>
            receipt(
              typeof taken === "string"
                ? { kind: "control_result", requestId, ok: true }
                : {
                    kind: "control_result",
                    requestId,
                    ok: false,
                    error: taken.refusal,
                  }
            ),
          onFailure: (error) => {
            const reason =
              error instanceof Error ? error.message : String(error);
            console.error(
              `[hub] dashboard ${payload.method} for ${instanceId} failed: ${reason}`
            );
            receipt({
              kind: "control_result",
              requestId,
              ok: false,
              error: reason,
            });
          },
        })
      )
    );
    return true;
  };

  /** A control refused with `error`, its receipt on the socket that asked (a frame, or the Ledger command's settlement). */
  const refuseControl = (
    message: HubEnvelope<"control">,
    dashboard: ClientSocket,
    replyAsFrame: boolean,
    error: string
  ): void => {
    const requestId = message.requestId ?? message.payload.requestId;
    const frame: ControlResult = {
      kind: "control_result",
      requestId,
      ok: false,
      error,
    };
    if (replyAsFrame) {
      ctx.sendToClient(dashboard, {
        ...message,
        verb: "frames",
        payload: frame,
      });
    } else {
      ctx.streams.settleCommand(requestId, frame);
    }
  };

  const relayControl = (
    asked: HubEnvelope<"control">,
    dashboard: ClientSocket,
    replyAsFrame = true
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: transcript deletion shares the control receipt path but records intent before machine delivery
  ): boolean => {
    const message = ctx.byIdNow(asked);
    // The person's own controls are answered on the person's dashboard
    // alone (person-acts.ts), never on an agent's browser.
    const personOnly = PERSON_CONTROLS.get(message.payload.method);
    if (personOnly && !ctx.answeredFrom(dashboard)) {
      refuseControl(message, dashboard, replyAsFrame, personOnly);
      return true;
    }
    if (relaySettingPick(message, dashboard, replyAsFrame)) {
      return true;
    }
    // The hub owns skill reloads: an unchanged catalog must retain the CLI's
    // sent-skills record, whoever asks to reload it.
    // It owns every workspace control too: archive and a move to another
    // commit delete a clone's work, and only the hub reads it first. And
    // every stage control: only the hub resolves where a stage may run.
    const hubOwned = hubOwnedControl(message.payload.method);
    if (hubOwned) {
      refuseControl(message, dashboard, replyAsFrame, hubOwned);
      return true;
    }
    if (relayPermissionAnswer(message, dashboard, replyAsFrame)) {
      return true;
    }
    // A `control` asking a machine to delete a transcript names its session.
    const deleted = controlArg(message.payload, "deleteSession");
    if (deleted && ctx.registry.agent(message.machineId)) {
      const rows = ctx.db
        .sessionOwnership(message.machineId)
        .filter((row) => row.sessionId === deleted);
      // An agent's browser is asked nothing, so what the person wrote there
      // and still waits keeps the session from it.
      const waiting = ctx.answeredFrom(dashboard)
        ? 0
        : rows.reduce(
            (count, row) => count + ctx.awaySends.kept({ instanceId: row.id }),
            0
          );
      if (waiting > 0) {
        refuseControl(
          message,
          dashboard,
          replyAsFrame,
          awaySendWords.refusedToAgents(waiting)
        );
        return true;
      }
      // The person purges the session: an agent's find no longer answers
      // with it.
      ctx.db.find.purge(message.machineId, [deleted]);
      if (rows.length > 0) {
        for (const row of rows) {
          ctx.endSession(row.id, "delete-transcript", { kind: "person" });
        }
        const requestId = message.requestId ?? message.payload.requestId;
        const frame: ControlResult = {
          kind: "control_result",
          requestId,
          ok: true,
        };
        if (replyAsFrame) {
          ctx.sendToClient(dashboard, {
            ...message,
            verb: "frames",
            payload: frame,
          });
        } else {
          ctx.streams.settleCommand(requestId, frame);
        }
        return true;
      }
    }
    const requestId = message.requestId ?? message.payload.requestId;
    // A press carries what the hub's own installs do (`installAsk`): the
    // fleet's pin as the hub holds it, whatever the pressing surface had,
    // else the release to reach, so a copy its updater leaves older answers
    // why and keeps its Retry. A press is no automatic update.
    const toolId = controlArg(message.payload, "installTool");
    // One install of a tool on a machine at a time: a press while one runs
    // (another dashboard's press, Update all, CawCo's own pass) joins it and
    // is answered with its answer, never sent as a second install.
    const running = toolId
      ? [...ctx.pendingInstalls.values()].find(
          (install) =>
            install.machineId === message.machineId && install.toolId === toolId
        )
      : undefined;
    if (running && requestId) {
      running.joined = [
        ...(running.joined ?? []),
        { dashboard, requestId, replyAsFrame },
      ];
      noteControl(message);
      return true;
    }
    const ask = toolId ? ctx.installAsk(toolId) : {};
    const { newest } = ask;
    const correlated = {
      ...message,
      requestId,
      ...(toolId
        ? {
            payload: {
              ...message.payload,
              args: ctx.installArgs(toolId, ask, false, "person"),
            },
          }
        : {}),
    };
    if (!ctx.forward(correlated, dashboard, replyAsFrame)) {
      return false;
    }
    // A per-cell install or retry, clicked rather than swept: the chip
    // turns on every dashboard, not only the one that clicked it.
    if (toolId && requestId) {
      ctx.pendingInstalls.set(requestId, {
        machineId: message.machineId,
        toolId,
        ...(newest ? { newest } : {}),
      });
      const cell = ctx.db.agentTools(message.machineId)[toolId];
      const updated = cell?.version;
      // The version it puts on, when known: the one version a copy behind
      // is wanted at, else the release it is sent to reach.
      const to =
        cell?.wants && !cell.wants.orNewer ? cell.wants.version : newest;
      ctx.db.setAgentToolCell(message.machineId, {
        id: toolId,
        state: "installing",
        ...(updated ? { version: updated } : {}),
        ...(to ? { to } : {}),
        startedBy: "person",
        at: Date.now(),
      });
    }
    noteControl(message);
    return true;
  };

  /** Every interrupt of a session's turn the hub sends, and who asked for it, in the log. */
  const saidInterrupt = (instanceId: string, by: string): void => {
    console.log(`${turnWords.interruptOpening(instanceId)} ${by}`);
  };

  /**
   * The person stopped a session's turn: the log says from which tab, as a
   * send's line does (read against its presence's lines), the error closing
   * that turn is the stop's receipt on every screen, and the call it cut says
   * it was the person's Stop.
   */
  const turnStopped = (
    instanceId: string,
    provenance: ControlPayload["provenance"]
  ): void => {
    saidInterrupt(
      instanceId,
      provenance
        ? turnWords.fromScreenBy(
            provenance.clientId ?? "?",
            provenance.presenceId ? shortId(provenance.presenceId) : "?"
          )
        : turnWords.fromScreen
    );
    ctx.stoppedByPerson(instanceId);
    ctx.cutTurn(instanceId, turnCutWords.stop);
  };

  /**
   * The person's Stop of a turn, asked as a web request (routes/person-stops.ts):
   * undefined once the session's machine took it, else the problem that says
   * why the turn may still run.
   */
  const interruptByPerson = async (
    instanceId: string,
    provenance: ControlPayload["provenance"]
  ): Promise<AnyProblem | undefined> => {
    const [row] = ctx.db.getInstancesByIds([instanceId]);
    if (!row) {
      return problem(404, {
        code: "no-session",
        detail: "No session with that id on this hub.",
      });
    }
    const { machineId } = row;
    if (!ctx.registry.agent(machineId)) {
      return awayProblem(machineId, ctx.commandAwayWords(machineId));
    }
    const asked = ctx.machineCalls.callAgent(
      machineId,
      CONTROL_INTERRUPT,
      [],
      undefined,
      row.id
    );
    turnStopped(row.id, provenance);
    const answer = await asked;
    switch (answer.kind) {
      case "unanswered":
        return unansweredIn(machineId, answer, {
          away: ctx.commandAwayWords(machineId),
          silent: `Stop got no reply: ${ctx.silentWords(machineId, answer)}.`,
        });
      case "answered":
        return answer.value.ok
          ? undefined
          : problem(502, {
              code: "turn-not-stopped",
              detail: answer.value.error ?? "The session refused the stop.",
            });
      default:
        throw unreachable(answer);
    }
  };

  /** A control that interrupts a session's turn stops it ({@link stoppedByPerson}). */
  const noteControl = (message: HubEnvelope<"control">): void => {
    // A setting's pick, which every later launch of the session runs on
    // (launches.ts `bounded`), once the process answers: its row takes it
    // when the process applied it, or keeps it when no process was there to
    // take it, never when the process refused it (pi, a level its model has
    // none of), which every relaunch would otherwise ask for (agent-socket
    // control-replies.ts).
    const pick = settingPickOf(
      message.payload.method,
      message.payload.args?.[0]
    );
    const requestId = message.requestId ?? message.payload.requestId;
    if (pick && !("refusal" in pick) && message.instanceId && requestId) {
      ctx.pickAsks.set(requestId, { instanceId: message.instanceId, pick });
    }
    if (message.payload.method === CONTROL_INTERRUPT && message.instanceId) {
      turnStopped(message.instanceId, message.payload.provenance);
    }
  };

  return {
    relaySend,
    answerPendingPermission,
    allowGranted,
    answerStanding,
    interruptByPerson,
    withdrawPrompt,
    withdrawUnshown,
    relayControl,
    saidInterrupt,
  };
};
