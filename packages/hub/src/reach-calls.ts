/**
 * A PARENT'S SAY OVER WHAT ITS DELEGATES REACH outside their own line
 * (reach.ts), the owner on decision page passing-work, card side
 * (2026-12-01): "it needs to be explicit, and a parent can grant agents
 * that right at any time, delegates can ask a parent to view other agent's
 * work, perhaps, and the parent can grant it, or revoke it".
 *
 * - {@link ReachCalls.grant} (`reach_grant`): a session grants one of its
 *   delegates, at any depth under it and of its project, a right on a thing
 *   it reaches with that right itself; or it, or a session above the
 *   grantor, revokes one. One row per grantee, thing and right
 *   (db/reach-grants.ts): granted again, it is refreshed.
 * - {@link ReachCalls.ask} (`reach_ask`): a delegate asks its parent, by
 *   the route a delegate's ask takes (ask-routing.ts `askParent`), and the
 *   parent's `answer_delegate` answers it ({@link ReachCalls.answer}):
 *   allowed, the grant is written; denied, the delegate is told so.
 *   One whose delegate's work ends first waits on no one from then
 *   ({@link ReachCalls.withdrawEnded}).
 * - {@link ReachCalls.messages}: `handoff`'s sender check, the message
 *   right of reach.ts.
 * - {@link ReachCalls.listed}: the grants standing under a session, as
 *   `delegate_list` lists them.
 *
 * Each grant and revoke is told to its grantee as a message from the
 * grantor, in words that carry no `cawco:` link, so the send door hands
 * nothing by it (places.ts `handed`).
 */

import type { HubEnvelope } from "@cawco/core/envelopes";
import { handoffMarker } from "@cawco/core/injected";
import type { InstanceRow } from "@cawco/core/protocol";
import {
  isReachRight,
  REACH_ASK_TOOL,
  type ReachRight,
} from "@cawco/core/reach-rights";
import { shortId } from "@cawco/core/short-id";
import { askWorkEndedWords } from "@cawco/core/words/ask-lines";
import { reachWords } from "@cawco/core/words/reach";
import { ElysiaStatus, problem } from "elysia";
import { answererOf, answerersOf } from "./answerers";
import type { DbShape } from "./db";
import type { MovedAsk } from "./db/control";
import type { GrantRow } from "./db/reach-grants";
import { byHandle, type Handled } from "./handles";
import { boardTitle, sessionLabel } from "./labels";
import type { Places } from "./places";
import { ago } from "./presenters/words";
import { type Reach, type Reachable, thingOf } from "./reach";
import { sessionWord } from "./session-word";

/** The system origin of the person's grant or refusal, told to its delegate as CawCo's notice. */
const REACH_ORIGIN = "reach";

/** Who grants or answers a reach ask: a session, or the person, who stands above every session. */
type Grantor = InstanceRow | "person";

export interface ReachCallsDeps {
  /** The route a delegate's ask takes to its parent (ask-routing.ts `askParent`). */
  askParent: (
    delegate: InstanceRow,
    parent: { id: string; machineId: string },
    ask: {
      body: string;
      input: Record<string, unknown>;
      instruction: string;
      requestId: string;
      requestKind: "question" | "tool";
      toolName: string;
    }
  ) => void;
  db: Pick<
    DbShape,
    | "artifacts"
    | "delegateAsk"
    | "getInstancesByIds"
    | "openReachAsks"
    | "reachAskers"
    | "reachGrants"
    | "recordDelegateEvent"
    | "rewriteDelegateAsk"
    | "settleDelegateAsk"
    | "withdrawDelegateAsk"
    | "workItem"
  >;
  /** The one send path (sends.ts `deliverSend`): a problem when the send may not go. */
  deliverSend: (envelope: HubEnvelope<"send">) => unknown;
  /** Whether the session's work item ended and has not been reopened; false for one with none. */
  itemEnded: (instance: InstanceRow) => boolean;
  /** The parent a delegate's ask goes to, while a message reaches it (ask-routing.ts `delegateAskParent`). */
  parentOf: (delegate: InstanceRow) => InstanceRow | undefined;
  places: Pick<Places, "sessionThing" | "thingNamed">;
  /** A delegate's ask or its answer, to every dashboard (server.ts `publishDelegateEvent`). */
  publishDelegateEvent: (
    machineId: string,
    event: ReturnType<DbShape["recordDelegateEvent"]>
  ) => void;
  reach: Pick<Reach, "reaches">;
  /** `grantee`'s grants on `things` (reach.ts `thingKey`) were revoked: each preview its browser was let into by one of them alone closes to it. */
  takenBack: (grantee: InstanceRow, things: ReadonlySet<string>) => void;
  /** The session and every session under it (delegation-tree.ts `sessionsUnder`). */
  under: (session: InstanceRow) => Set<string>;
}

/** A session as a grant's sentences name it: its title and handle. */
const sessionSaid = (row: InstanceRow): string =>
  `${boardTitle(row)} (${sessionLabel(row).tag})`;

const DELEGATE_KEYS: Handled<InstanceRow> = {
  id: (row) => row.id,
  names: (row) => [row.title, row.derivedTitle],
  said: sessionSaid,
};

/** What a reach ask records of itself, for its answer to grant (delegate_events `payload.input`). */
interface AskedReach {
  at: string;
  /** The parent can't reach it with this right, so it can't grant it: only the person can. */
  onlyPerson: boolean;
  right: ReachRight;
  /** The thing `at` named, as the `cawco:` link its chip is drawn by. */
  thing: string;
}

export const createReachCalls = (deps: ReachCallsDeps) => {
  const one = (id: string | null) =>
    id ? deps.db.getInstancesByIds([id])[0] : undefined;
  /** `asked`, a session under `caller` (its own excluded) of its project; refused in words otherwise. */
  const delegateNamed = (caller: InstanceRow, asked: string) => {
    const under = [...deps.under(caller)].filter((id) => id !== caller.id);
    let row: InstanceRow;
    try {
      row = byHandle(
        asked,
        deps.db.getInstancesByIds(under),
        DELEGATE_KEYS,
        "delegate of yours"
      );
    } catch (error) {
      return problem(404, {
        code: "reach-delegate-unnamed",
        detail: error instanceof Error ? error.message : String(error),
      });
    }
    return row.projectId === caller.projectId
      ? row
      : problem(403, {
          code: "reach-other-project",
          detail: reachWords.otherProject(sessionSaid(row)),
        });
  };
  /**
   * Tells `grantee` `text` as a message from `grantor`, or from the person
   * as CawCo's notice (a system send under {@link REACH_ORIGIN}): why not,
   * when the send may not go.
   */
  const tell = (
    grantor: Grantor,
    grantee: InstanceRow,
    text: string
  ): string => {
    let envelope: HubEnvelope<"send">;
    if (grantor === "person") {
      envelope = sessionWord(
        grantee,
        text,
        { kind: "system", name: REACH_ORIGIN, line: text },
        { shouldQuery: false }
      );
    } else {
      const { name } = sessionLabel(grantor);
      envelope = sessionWord(
        grantee,
        `${handoffMarker(name, grantor.id)}${text}`,
        { kind: "peer", from: grantor.id, name, fromSession: grantor.id },
        { shouldQuery: false }
      );
    }
    const sent = deps.deliverSend(envelope);
    return sent instanceof ElysiaStatus
      ? reachWords.untold(String(sent.response.detail))
      : reachWords.told;
  };
  /** How a grantor's sentences name it: a session by its title and handle, the person as such. */
  const grantorSaid = (grantor: Grantor): string =>
    grantor === "person" ? reachWords.thePerson : sessionSaid(grantor);
  /**
   * The nearest session above `session` that reaches `thing` with `right`,
   * of its project, so its `reach_grant` to a delegate below is taken; as a
   * sentence names it, or null when only the person can grant it.
   */
  const grantorAbove = (
    session: InstanceRow,
    thing: Reachable,
    right: ReachRight
  ): string | null => {
    const grantor = answerersOf(deps.db, session).find(
      (up) =>
        up.projectId === session.projectId &&
        deps.reach.reaches(up, thing, right)
    );
    return grantor ? sessionSaid(grantor) : null;
  };
  /** A reach ask on `named` as `parent` reads it, and whether `parent` can grant it. */
  const askTo = (
    parent: InstanceRow,
    named: { said: string; thing: Reachable },
    right: ReachRight,
    reason: string
  ) => {
    const onlyPerson = !deps.reach.reaches(parent, named.thing, right);
    return {
      body: reachWords.askBody(right, named.said, reason),
      instruction: onlyPerson
        ? reachWords.askNotYourGrant(
            right,
            grantorAbove(parent, named.thing, right)
          )
        : reachWords.askInstruction,
      onlyPerson,
    };
  };
  /**
   * `grantor` grants `grantee` `right` on the thing `at` names, which a
   * session grantor reaches with that right itself (the person reaches
   * everything); `grantee` is told. The person's grant names `at` as the
   * grantee asked it, so the grantee's own handle reads it. `waiting`: it
   * answers an ask, which stays open when it is refused.
   */
  const write = (
    grantor: Grantor,
    grantee: InstanceRow,
    at: string,
    right: ReachRight,
    waiting: boolean
  ) => {
    const named = deps.places.thingNamed(
      grantor === "person" ? grantee : grantor,
      at,
      right
    );
    if (named instanceof ElysiaStatus) {
      return named;
    }
    if (
      grantor !== "person" &&
      !deps.reach.reaches(grantor, named.thing, right)
    ) {
      return problem(403, {
        code: "reach-grantor-unreached",
        detail: reachWords.grantorUnreached(
          right,
          named.said,
          grantorAbove(grantor, named.thing, right),
          waiting
        ),
      });
    }
    const made = deps.db.reachGrants.grant({
      grantee: grantee.id,
      grantor: grantor === "person" ? null : grantor.id,
      right,
      thing: named.key,
    });
    const delegate = sessionSaid(grantee);
    const told = tell(
      grantor,
      grantee,
      reachWords.toldGranted(grantorSaid(grantor), right, named.said, at)
    );
    return `${
      made === "granted"
        ? reachWords.granted(delegate, right, named.said)
        : reachWords.refreshed(delegate, right, named.said)
    } ${told}`;
  };
  /**
   * `caller` revokes `grantee`'s grants on what `at` names (`right` alone,
   * or every right): those it or a session under it made, since only a
   * grant's grantor or a session above it revokes it. Every key the thing
   * answers to counts, so nothing granted reaches it after.
   */
  const revoke = (
    caller: InstanceRow,
    grantee: InstanceRow,
    at: string,
    right: ReachRight | undefined
  ) => {
    // What `at` names: its work for see and copy, and for a message the
    // session working there, whose key a message grant names.
    const named = deps.places.thingNamed(caller, at, right ?? "see");
    if (named instanceof ElysiaStatus) {
      return named;
    }
    const { said } = named;
    const keys = new Set([named.key, ...named.thing.keys]);
    if (!right) {
      const session = deps.places.thingNamed(caller, at, "message");
      if (!(session instanceof ElysiaStatus)) {
        keys.add(session.key);
      }
    }
    const mine = deps.under(caller);
    const standing = deps.db.reachGrants
      .standingTo([grantee.id])
      .filter((row) => keys.has(row.thing) && (!right || row.right === right));
    const ours = standing.filter(
      (row) => row.grantor !== null && mine.has(row.grantor)
    );
    const others = standing.length - ours.length;
    const delegate = sessionSaid(grantee);
    if (ours.length === 0) {
      return [
        reachWords.noneToRevoke(delegate, said),
        others > 0 && reachWords.othersStand(others),
      ]
        .filter(Boolean)
        .join(" ");
    }
    deps.db.reachGrants.revoke(ours.map((row) => row.id));
    deps.takenBack(grantee, keys);
    const rights = [...new Set(ours.map((row) => row.right))];
    const told = tell(
      caller,
      grantee,
      reachWords.toldRevoked(sessionSaid(caller), rights, said)
    );
    return [
      reachWords.revoked(delegate, rights, said),
      told,
      others > 0 && reachWords.othersStand(others),
    ]
      .filter(Boolean)
      .join(" ");
  };
  /** How a standing grant's thing reads in a list: what it names, and the handle `at` takes back. */
  const thingSaid = (key: string): string => {
    const { id, kind } = thingOf(key);
    if (kind === "session") {
      const row = one(id);
      return row
        ? `session ${sessionSaid(row)}`
        : `session ${shortId(id)} (at="${id}")`;
    }
    if (kind === "artifact") {
      const row = deps.db.artifacts.get(id);
      return row
        ? `the ${row.kind} ${row.name} (at="${id}")`
        : `artifact ${shortId(id)} (at="${id}")`;
    }
    return `${kind} ${shortId(id)} (at="${id}")`;
  };

  /**
   * The reach ask `requestId` routed to `caller` (the person stands above
   * every session, so every one is theirs), still waiting, with its
   * delegate, the parent it was asked of and what it asks; a problem when
   * it is another's, answered, or names what the hub no longer holds;
   * undefined when it is no reach ask.
   */
  const askOf = (caller: Grantor, requestId: string) => {
    const recorded = deps.db.delegateAsk(requestId);
    if (recorded?.kind !== "ask" || recorded.toolName !== REACH_ASK_TOOL) {
      return;
    }
    if (caller !== "person" && recorded.parentInstanceId !== caller.id) {
      return problem(403, {
        code: "reach-ask-not-yours",
        detail: reachWords.askNotYours(requestId),
      });
    }
    if (recorded.status !== "pending") {
      return problem(409, {
        code: "reach-ask-settled",
        detail:
          recorded.status === "withdrawn"
            ? reachWords.askWithdrawn(requestId)
            : reachWords.askSettled(requestId),
      });
    }
    const delegate = one(recorded.instanceId);
    const { input } = recorded.payload;
    const at = typeof input?.at === "string" ? input.at : undefined;
    const right = isReachRight(input?.right) ? input.right : undefined;
    return delegate && at && right
      ? { at, delegate, parent: recorded.parentInstanceId, right }
      : problem(410, {
          code: "reach-ask-gone",
          detail: reachWords.askGone(requestId),
        });
  };

  /**
   * The reach asks of `instanceId` still open, withdrawn as its work ends
   * (its item finished, failed or was stopped) or the session does for
   * good: no work waits on the reach any more, so nobody is asked for it.
   */
  const withdrawEnded = (instanceId: string): void => {
    const open = deps.db.openReachAsks(instanceId);
    const delegate = open.length > 0 ? one(instanceId) : undefined;
    for (const { requestId } of open) {
      const withdrawn = deps.db.withdrawDelegateAsk(requestId);
      if (withdrawn && delegate) {
        deps.publishDelegateEvent(delegate.machineId, withdrawn);
      }
    }
  };

  return {
    /**
     * `reach_grant`: `caller` grants its delegate `delegate` `right` on
     * `at`, or with `revoke` takes grants back. Answers what it did in a
     * sentence, or a problem in words.
     */
    grant: (
      caller: InstanceRow,
      input: {
        at: string;
        delegate: string;
        revoke?: boolean;
        right?: ReachRight;
      }
    ) => {
      const grantee = delegateNamed(caller, input.delegate);
      if (grantee instanceof ElysiaStatus) {
        return grantee;
      }
      if (input.revoke) {
        return revoke(caller, grantee, input.at, input.right);
      }
      if (!input.right) {
        return problem(400, {
          code: "reach-right-needed",
          detail: reachWords.rightNeeded,
        });
      }
      return write(caller, grantee, input.at, input.right, false);
    },
    /**
     * `reach_ask`: `caller` asks its parent for `right` on `at`, with
     * `reason`. Answers what it did in a sentence, or a problem in words.
     */
    ask: (
      caller: InstanceRow,
      input: { at: string; reason: string; right: ReachRight }
    ) => {
      const { at, reason, right } = input;
      if (deps.itemEnded(caller)) {
        return problem(409, {
          code: "reach-item-ended",
          detail: askWorkEndedWords,
        });
      }
      const named = deps.places.thingNamed(caller, at, right);
      if (named instanceof ElysiaStatus) {
        return named;
      }
      if (deps.reach.reaches(caller, named.thing, right)) {
        return reachWords.reachedAlready(right, named.said);
      }
      const parentRow = answererOf(deps.db, caller);
      if (!parentRow) {
        return problem(409, {
          code: "reach-no-parent",
          detail: reachWords.noParent,
        });
      }
      const parent = deps.parentOf(caller);
      if (!parent) {
        return problem(409, {
          code: "reach-parent-away",
          detail: reachWords.parentAway(sessionSaid(parentRow)),
        });
      }
      const { body, instruction, onlyPerson } = askTo(
        parent,
        named,
        right,
        reason
      );
      const asked: AskedReach = {
        at,
        onlyPerson,
        right,
        thing: `cawco:${encodeURI(named.key.replace(":", "/"))}`,
      };
      deps.askParent(caller, parent, {
        body,
        input: { ...asked, reason },
        instruction,
        requestId: `reach-${crypto.randomUUID()}`,
        requestKind: "tool",
        toolName: REACH_ASK_TOOL,
      });
      return reachWords.asked(
        sessionSaid(parent),
        right,
        named.said,
        onlyPerson
      );
    },
    /**
     * A delegate's reach ask `requestId` answered by `caller`: the parent it
     * was routed to (`answer_delegate`), or the person, who stands above
     * every session (the delegate's card in the dashboard). Allowed, the
     * grant is written as `reach_grant` writes it, the person's by the
     * person; denied, the delegate is told so. Undefined for any other
     * request, which answers as a parked ask does.
     */
    answer: (caller: Grantor, requestId: string, allow: boolean) => {
      const asked = askOf(caller, requestId);
      if (asked === undefined || asked instanceof ElysiaStatus) {
        return asked;
      }
      const { at, delegate, parent, right } = asked;
      let answered: string;
      if (allow) {
        const written = write(caller, delegate, at, right, true);
        if (written instanceof ElysiaStatus) {
          return written;
        }
        answered = written;
      } else {
        const named = deps.places.thingNamed(
          caller === "person" ? delegate : caller,
          at,
          right
        );
        const said = named instanceof ElysiaStatus ? at : named.said;
        answered = `${reachWords.denied(sessionSaid(delegate), right, said)} ${tell(
          caller,
          delegate,
          reachWords.toldDenied(grantorSaid(caller), right, said)
        )}`;
      }
      deps.publishDelegateEvent(
        delegate.machineId,
        deps.db.recordDelegateEvent({
          instanceId: delegate.id,
          parentInstanceId: parent,
          kind: "answer",
          requestId,
          payload: {
            behavior: allow ? "allow" : "deny",
            by: caller === "person" ? "person" : "session",
          },
        })
      );
      deps.db.settleDelegateAsk(requestId, allow ? "answered" : "denied");
      return answered;
    },
    withdrawEnded,
    /**
     * As the hub comes back: a reach ask left open past its session's work
     * item's end is withdrawn, with no word to anyone.
     */
    boot: (): void => {
      for (const instanceId of deps.db.reachAskers()) {
        const row = one(instanceId);
        if (row && deps.itemEnded(row)) {
          withdrawEnded(instanceId);
        }
      }
    },
    /**
     * The reach ask `asked` as `controller`, whose it is since its delegate
     * was handed over, reads it: whether it can grant it is judged anew, and
     * the record says so. Undefined for any other ask, and for one whose
     * delegate or thing is gone.
     */
    movedTo: (controller: InstanceRow, asked: MovedAsk) => {
      const { at, reason, right } = asked.input;
      const delegate = one(asked.instanceId);
      if (!(
        asked.toolName === REACH_ASK_TOOL &&
        delegate &&
        typeof at === "string" &&
        isReachRight(right)
      )) {
        return;
      }
      const named = deps.places.thingNamed(delegate, at, right);
      if (named instanceof ElysiaStatus) {
        return;
      }
      const { onlyPerson, ...said } = askTo(
        controller,
        named,
        right,
        typeof reason === "string" ? reason : ""
      );
      deps.db.rewriteDelegateAsk(asked.requestId, {
        ...asked.input,
        onlyPerson,
      });
      return said;
    },
    /** Why `answer_delegate` may not forward request `requestId` to the person: a reach ask, which its parent grants or which waits on the person already; undefined for any other. */
    kept: (requestId: string): string | undefined => {
      const asked = deps.db.delegateAsk(requestId);
      if (asked?.kind !== "ask" || asked.toolName !== REACH_ASK_TOOL) {
        return;
      }
      return asked.payload.input?.onlyPerson === true
        ? reachWords.askWithPerson
        : reachWords.askKept;
    },
    /**
     * Why `caller` may not `handoff` to `target` (reach.ts `message`), named
     * by `asked` as the call named it; undefined when it may.
     */
    messages: (
      caller: InstanceRow,
      target: InstanceRow,
      asked: string
    ): string | undefined =>
      deps.reach.reaches(caller, deps.places.sessionThing(target), "message")
        ? undefined
        : reachWords.messageRefused(sessionSaid(target), asked),
    /** The grants standing to the sessions under `caller`, a line each, for `delegate_list`. */
    listed: (caller: InstanceRow): string[] => {
      const under = [...deps.under(caller)].filter((id) => id !== caller.id);
      const rows: GrantRow[] = deps.db.reachGrants.standingTo(under);
      if (rows.length === 0) {
        return [];
      }
      const now = Date.now();
      return [
        reachWords.listHeading,
        ...rows.map((row) => {
          const grantee = one(row.grantee);
          const by = one(row.grantor);
          return reachWords.listLine(
            grantee ? sessionSaid(grantee) : shortId(row.grantee),
            row.right,
            thingSaid(row.thing),
            by ? sessionSaid(by) : reachWords.byPerson,
            ago(row.at, now)
          );
        }),
      ];
    },
  };
};

export type ReachCalls = ReturnType<typeof createReachCalls>;

/** {@link ReachCalls} bound to the session that calls them (delegation-mcp.ts). */
export interface ReachFor {
  readonly answer: (
    requestId: string,
    allow: boolean
  ) => ReturnType<ReachCalls["answer"]>;
  readonly ask: (
    input: Parameters<ReachCalls["ask"]>[1]
  ) => ReturnType<ReachCalls["ask"]>;
  readonly grant: (
    input: Parameters<ReachCalls["grant"]>[1]
  ) => ReturnType<ReachCalls["grant"]>;
  readonly kept: ReachCalls["kept"];
  readonly messages: (target: InstanceRow, asked: string) => string | undefined;
}

/** `calls` bound to session `caller`. */
export const reachFor = (calls: ReachCalls, caller: InstanceRow): ReachFor => ({
  answer: (requestId, allow) => calls.answer(caller, requestId, allow),
  ask: (input) => calls.ask(caller, input),
  grant: (input) => calls.grant(caller, input),
  kept: calls.kept,
  messages: (target, asked) => calls.messages(caller, target, asked),
});
