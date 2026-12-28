import {
  ASK_USER_QUESTION,
  BROWSER_ASK_TOOL,
  CONNECT_ASK_TOOL,
} from "@cawco/core/ask-tools";
import type { AskAnswer, AskRecord, AskWithdrawnBy } from "@cawco/core/asks";
import type { ArrivingAsk, ParkedAsk } from "@cawco/core/frames";
import type { InstanceRow } from "@cawco/core/protocol";
import type { PermissionResult } from "@cawco/core/session-messages";
import { ParkedAskShape } from "@cawco/core/stored-shapes";
import { Context, Effect, Layer } from "effect";
import { Db, type DbShape } from "./db";
import { parkedToolAsk } from "./parked-ask";
import { parkedQuestion } from "./parked-question";
import type { AnyProblem } from "./refusal";

/**
 * Every ask that waits on an answer, keyed by its request id, so a dashboard
 * that connects while one waits can still answer it: a harness's prompt that
 * holds its session's turn ({@link holdsTurn}), and the asks the hub owns,
 * which hold none.
 *
 * A harness's own prompts outlive this hub, as the process blocked on them does:
 * they are kept in the database and read back as it boots, so the hub that
 * comes back holds them before any agent has replayed its own, and every
 * screen that reads `/api/pending` meanwhile still shows them. An ask the
 * hub owns (core asks.ts, its `asks` row) is listed here as the envelope
 * every screen reads ({@link askEnvelope}), from its row as the hub boots.
 */
export interface PendingShape {
  /** The asks put away ({@link putAway}), as asked: what one said as it was last back is no news while it is changed again. */
  readonly away: () => ParkedAsk[];
  /**
   * A relaunch or a death answers every question its process had open; an
   * ask the hub owns stays ({@link outlivesSession}).
   */
  readonly forget: (instanceId: string) => void;
  /** The parked ask itself, for whoever answers it away from a dashboard. */
  readonly get: (requestId: string) => ParkedAsk | undefined;
  readonly list: () => ParkedAsk[];
  /**
   * The asks held open for the process of each session in `instanceIds`, by
   * request id: what a returning agent is told of the sessions it takes back
   * (core `RegisterAckPayload.parkedAsks`). One whose id an ask the hub owns
   * has too is left out: an answer to it would be that one's.
   */
  readonly ofProcesses: (
    instanceIds: readonly string[]
  ) => Record<string, string[]>;
  /** Called with an ask's session whenever one of its asks parks, goes to the person or leaves. Set once by the server. */
  readonly onMoved: (listener: (instanceId: string) => void) => void;
  /**
   * The one place an ask's end is heard: called for every parked ask that
   * leaves, by `resolve` or `forget`, whichever path settled it. Set once by
   * the server, which tells every dashboard.
   */
  readonly onSettled: (listener: SettledListener) => void;
  /**
   * Set once by the server: stamps what an ask says on every surface (its
   * `presentation`, ask-presentation.ts) onto its payload. Every ask already
   * held, the ones kept across a restart included, is stamped at once, and
   * every ask parked after it as it parks.
   */
  readonly presentWith: (present: Presenter) => void;
  /**
   * An ask the hub owns goes off every list while what it asks about is
   * being changed (changing.ts): held aside, named by {@link away} alone. An
   * answer to it is taken still, and ends it as any ({@link resolve}); it is
   * back as it is remembered again. False for one not parked.
   */
  readonly putAway: (requestId: string) => boolean;
  /**
   * `outlivesHub` marks a session process's own ask, which is kept across
   * this hub's restart; one the hub raised for itself is not.
   */
  readonly remember: (
    requestId: string,
    envelope: ArrivingAsk,
    outlivesHub?: boolean
  ) => boolean;
  /** `said`: what the hub can say of how the ask ended ({@link Settlement}). */
  readonly resolve: (
    requestId: string,
    outcome?: "answered" | "cancelled",
    said?: Settlement
  ) => boolean;
  /**
   * A parked ask routed to its session's parent made the person's: its
   * `routedTo` gone from the parked copy and from what the hub keeps of it
   * (the process's kept copy, or the hub's own ask's row), so a restart
   * reads it back as the person's.
   */
  readonly unroute: (requestId: string) => void;
}

/**
 * An ask closed before anyone answered it: by the hub because it no longer
 * applies (its session ended for good, a proposal's file changed under it),
 * by its asker, which took it back, or by another session of its project.
 */
export interface AskClosed {
  by: AskWithdrawnBy;
  /** Closed with no word to any session: one left over from long ago (asks.ts `boot`). */
  untold?: boolean;
  /** A sentence with no stop. */
  why: string;
}

/** What the hub can say of how an ask ended, beyond answered or cancelled. */
interface Settlement {
  /** An answered ask: what won and where it came from. */
  answer?: AskAnswer;
  /** A shown ask closed before anyone answered it, by whom and why: said to whoever hears it end. */
  closed?: AskClosed;
  /**
   * A cancellation the hub can explain: an ask it could not show anyone
   * (`askRefusal` in server.ts).
   */
  why?: string;
}

/** Hears every parked ask that leaves, with what the hub could say of it. */
type SettledListener = (
  envelope: ParkedAsk,
  outcome: "answered" | "cancelled",
  said?: Settlement
) => void;

/** Stamps a parked ask's presentation onto its payload. */
type Presenter = (envelope: ArrivingAsk) => void;

/**
 * An ask the hub owns (core asks.ts) as the `permission_request` every
 * screen, push and answer reads today: the one shim from its row to the
 * ledger, until the screens read the rows themselves. A question parks as
 * an {@link ASK_USER_QUESTION}, which every card, push and answer path
 * draws and answers as a question, its card with it (parked-question.ts);
 * an approve ask as the CawCo call it
 * approves; a connect or browser ask as the call that asked it, its card's
 * facts beside the input. `askId` marks each as the hub's own. A permit routed to its
 * session's parent carries `routedTo`, as its live prompt did, so every
 * screen and push that left the prompt to the parent leaves the permit too.
 */
export const askEnvelope = (
  ask: AskRecord,
  asker: Pick<InstanceRow, "harness" | "id" | "machineId">
): ArrivingAsk => {
  const where = {
    askId: ask.id,
    raisedAt: ask.back?.at ?? ask.raisedAt,
    ...(ask.routedTo ? { routedTo: ask.routedTo } : {}),
    ...(ask.step ? { step: ask.step } : {}),
    ...(ask.toolUseId ? { toolUseId: ask.toolUseId } : {}),
  };
  const { asked } = ask;
  if (asked.kind === "question") {
    return parkedToolAsk(
      asker,
      ask.id,
      ASK_USER_QUESTION,
      parkedQuestion(ask.id, asked, ask.back?.said),
      {
        ...where,
        requestKind: "question",
        ...(asked.subagent ? { subagent: asked.subagent } : {}),
      }
    );
  }
  // A permit is the harness's own prompt, by the harness's tool name.
  if (asked.kind === "permit") {
    return parkedToolAsk(asker, ask.id, asked.tool, asked.input, {
      ...where,
      ...(asked.destructive ? { destructive: asked.destructive } : {}),
      ...(asked.grants ? { grants: asked.grants } : {}),
      ...(asked.subagent ? { subagent: asked.subagent } : {}),
      ...(asked.suggestions ? { suggestions: asked.suggestions } : {}),
    });
  }
  if (asked.kind === "connect") {
    const { access, reason, server } = asked.connect;
    return parkedToolAsk(
      asker,
      ask.id,
      CONNECT_ASK_TOOL,
      { reason, server, access },
      { ...where, connectAsk: asked.connect }
    );
  }
  // The page it is pinned to stays with the hub.
  if (asked.kind === "browser") {
    const { origin, reason } = asked.browser;
    return parkedToolAsk(
      asker,
      ask.id,
      BROWSER_ASK_TOOL,
      { reason, origin },
      { ...where, browserAsk: asked.browser }
    );
  }
  return parkedToolAsk(
    asker,
    ask.id,
    `mcp__cawco__${asked.tool}`,
    asked.input,
    {
      ...where,
      ...(asked.source ? { sourceFacts: asked.source } : {}),
    }
  );
};

/**
 * Whether an ask stays when its session's process ends: one the hub owns
 * ({@link askEnvelope}). No process waits on it; it goes only when its
 * session's work ends (asks.ts `withdrawEnded`).
 */
export const outlivesSession = (envelope: ArrivingAsk): boolean =>
  envelope.payload.askId !== undefined;

/**
 * Whether an ask holds its session's turn: a harness's own prompt, its
 * process blocked on the call until it is answered. Every other ask waits
 * beside its session, which goes on.
 */
export const holdsTurn = (envelope: ArrivingAsk): boolean =>
  envelope.payload.processGeneration !== undefined &&
  !outlivesSession(envelope);

export class Pending extends Context.Service<Pending, PendingShape>()(
  "Pending"
) {}

/** `from`: where the answer was given, said with the ask's end to every screen. */
type AnswerHandler = (
  instanceId: string,
  requestId: string,
  result: PermissionResult,
  from: AnswerFrom
) => Promise<AnyProblem | undefined>;
/** Where an answer was given: an {@link AskAnswer} without its behaviour, which the answer itself carries. */
export type AnswerFrom = Omit<AskAnswer, "behavior">;
const permissionAnswers = new WeakMap<PendingShape, AnswerHandler>();
export const onPermissionAnswer = (
  pending: PendingShape,
  handler: AnswerHandler
) => permissionAnswers.set(pending, handler);
/** Every device waits for the same delivered-and-settled receipt. */
export const answerPermission = (
  pending: PendingShape,
  instanceId: string,
  requestId: string,
  result: PermissionResult,
  from: AnswerFrom
): Promise<AnyProblem | undefined> => {
  const handler = permissionAnswers.get(pending);
  if (!handler) {
    return Promise.reject(new Error("Permission answering is not ready."));
  }
  return handler(instanceId, requestId, result, from);
};

/** The payload field the hub stamps; see `raisedAt` on `permission_request`. */
const raisedAtOf = (envelope: ArrivingAsk | undefined): number | undefined =>
  envelope?.payload.raisedAt;

/** The open asks the hub owns, as envelopes; one whose session is gone is withdrawn at boot (asks.ts). */
const ownedAsks = (db: DbShape): ArrivingAsk[] => {
  const open = db.asks.open();
  const askers = new Map(
    db
      .getInstancesByIds(open.map((ask) => ask.instanceId))
      .map((row) => [row.id, row] as const)
  );
  return open.flatMap((ask) => {
    const asker = askers.get(ask.instanceId);
    return asker ? [askEnvelope(ask, asker)] : [];
  });
};

/**
 * An envelope that says what it asks, taken into `ParkedAsk`: what a machine
 * stamped beside its declared keys is left out, and one that is not a
 * permission request throws, so it is never parked or broadcast.
 */
const taken = (envelope: ArrivingAsk): ParkedAsk =>
  ParkedAskShape.parse(envelope);

/** A session process's ask as it arrives, before the hub stamps its `presentation`: that field is the hub's to write. */
const ArrivingAskShape = ParkedAskShape.unwrap().extend({
  payload: ParkedAskShape.unwrap().shape.payload.omit({ presentation: true }),
});

/**
 * The fields a session process's ask is unreadable by, as dotted paths
 * (`payload.toolName`); none when `remember` can take it. Reads the ask
 * untouched, so an unreadable one is never stamped, parked or broadcast.
 */
export const unreadFields = (envelope: ArrivingAsk): string[] | undefined => {
  const read = ArrivingAskShape.safeParse(envelope);
  return read.success
    ? undefined
    : [...new Set(read.error.issues.map((issue) => issue.path.join(".")))];
};

const make = (db: DbShape): PendingShape => {
  const parked = db.parkedAsks;
  // What the hub held parked when it last stopped, by request id. The asks
  // the hub owns join it as the presenter stamps them (`presentWith`): an ask
  // is a `ParkedAsk` once it says what it asks.
  const requests = new Map<string, ParkedAsk>(
    parked
      .list()
      .flatMap((envelope) =>
        envelope.requestId ? [[envelope.requestId, envelope] as const] : []
      )
  );
  /** The asks off every list for now ({@link PendingShape.putAway}), by request id. */
  const aside = new Map<string, ParkedAsk>();
  const owned = ownedAsks(db);
  // A daemon replay must not resurrect a request that already left this ledger.
  const settledIds = new Set<string>();
  let settled: SettledListener | undefined;
  let movedTo: ((instanceId: string) => void) | undefined;
  const moved = ({ instanceId }: ParkedAsk): void => {
    if (instanceId) {
      movedTo?.(instanceId);
    }
  };
  let present: Presenter | undefined;
  const resolve: PendingShape["resolve"] = (requestId, outcome, said) => {
    const envelope = requests.get(requestId) ?? aside.get(requestId);
    if (!envelope) {
      return false;
    }
    requests.delete(requestId);
    aside.delete(requestId);
    parked.drop(requestId);
    settledIds.add(requestId);
    settled?.(envelope, outcome ?? "answered", said);
    moved(envelope);
    return true;
  };

  return {
    onMoved: (listener) => {
      movedTo = listener;
    },
    onSettled: (listener) => {
      settled = listener;
    },
    presentWith: (presenter) => {
      present = presenter;
      for (const envelope of requests.values()) {
        presenter(envelope);
      }
      for (const envelope of owned.splice(0)) {
        presenter(envelope);
        const ask = taken(envelope);
        if (ask.requestId) {
          (db.changing.get(ask.requestId) ? aside : requests).set(
            ask.requestId,
            ask
          );
        }
      }
    },
    /**
     * Parks an ask and stamps the moment the hub first saw it onto its
     * payload, before the payload is relayed or replayed from `/api/pending`.
     * A daemon replay of the same request keeps the first stamp, so the wait
     * every device shows is the same wait, a replay after this hub restarted
     * included. An ask the hub raises itself may carry its own first stamp,
     * which stands.
     */
    remember: (requestId, envelope, outlivesHub = false) => {
      if (settledIds.has(requestId)) {
        return false;
      }
      if (!present) {
        throw new Error(
          "An ask was parked before the hub could say what it asks."
        );
      }
      present(envelope);
      envelope.payload.raisedAt =
        raisedAtOf(requests.get(requestId)) ??
        raisedAtOf(envelope) ??
        Date.now();
      const ask = taken(envelope);
      requests.set(requestId, ask);
      aside.delete(requestId);
      // A process's prompt the hub now owns (asks.ts `keep`) is read back
      // from its row, no longer from the process's kept copy.
      if (outlivesHub) {
        parked.save(requestId, ask);
      } else {
        parked.drop(requestId);
      }
      moved(ask);
      return true;
    },
    away: () =>
      [...aside].map(([id, envelope]) => {
        const ask = db.asks.get(id);
        return ask?.back && ask.asked.kind === "question"
          ? {
              ...envelope,
              payload: {
                ...envelope.payload,
                input: parkedQuestion(id, ask.asked),
              },
            }
          : envelope;
      }),
    putAway: (requestId) => {
      const envelope = requests.get(requestId);
      if (!envelope) {
        return false;
      }
      requests.delete(requestId);
      aside.set(requestId, envelope);
      moved(envelope);
      return true;
    },
    get: (requestId) => requests.get(requestId),
    unroute: (requestId) => {
      const envelope = requests.get(requestId);
      const payload = envelope?.payload;
      if (!(envelope && payload?.routedTo !== undefined)) {
        return;
      }
      // biome-ignore lint/performance/noDelete: the payload is broadcast verbatim, so the field must be absent, not present-but-undefined.
      delete payload.routedTo;
      if (payload.askId === undefined) {
        parked.save(requestId, envelope);
      } else {
        db.asks.unroute(requestId);
      }
      moved(envelope);
    },
    resolve,
    forget: (instanceId) => {
      for (const [requestId, envelope] of requests) {
        if (envelope.instanceId === instanceId && !outlivesSession(envelope)) {
          resolve(requestId, "cancelled");
        }
      }
    },
    list: () => [...requests.values()],
    ofProcesses: (instanceIds) => {
      const asks: Record<string, string[]> = Object.fromEntries(
        instanceIds.map((id) => [id, []])
      );
      for (const [requestId, { instanceId }] of requests) {
        if (instanceId && !db.asks.get(requestId)) {
          asks[instanceId]?.push(requestId);
        }
      }
      return asks;
    },
  };
};

export const PendingLayer = Layer.effect(Pending)(
  Effect.gen(function* () {
    const db = yield* Db;
    return make(db);
  })
);
