import {
  type Account,
  type AccountMove,
  type AccountProvider,
  type AccountReading,
  type AccountSignin,
  AT_LIMIT_PROVIDERS,
  accountNameAmong,
  accountProvidersOf,
  DEFAULT_AT_LIMIT,
  type HeldReason,
  isOnePlan,
  keepsGoingOnExtraUsage,
  moveBar,
  type NamedAccount,
  namedAccount,
  ownSignin,
  type StoppedBecause,
  type WaitReason,
} from "@cawco/core/accounts";
import { WORK_IN_FLIGHT } from "@cawco/core/binary-updates";
import { lookUntil } from "@cawco/core/effect/poll";
import { AGY_PROVIDER } from "@cawco/core/harness/agy-account";
import { harnessName } from "@cawco/core/harness/kinds";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { OVER_STATUSES } from "@cawco/core/protocol";
import { shortId } from "@cawco/core/short-id";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import {
  openedAt,
  windowKey,
  windowResetAt,
  windowUsed,
  windowWords,
} from "@cawco/core/usage/windows";
import {
  clockWords,
  dayWords,
  signedOutUntil,
  signInWayOn,
} from "@cawco/core/words/account-lines";
import { accountsWords } from "@cawco/core/words/accounts";
import { Deferred, Effect, Schema } from "effect";
import type { KeptOff } from "./account-marks";
import { type AdmissionShape, usdWords } from "./admission";
import { stoppedByCawOff } from "./caw-own";
import type { DbShape } from "./db";
import type { HeldMove, LimitHold, LimitStop } from "./db/at-limit";
import {
  type DecidedMove,
  type DecideFacts,
  decide as decideOne,
  type FactAccount,
  type MoveChoice,
  type MoveTrigger,
  type WaitWhy,
} from "./decide";
import { opensTurn } from "./keep-alive";
import type { HubTimer } from "./lifetime";
import {
  type AccountsRead,
  type AtLimitPorts,
  compactedLine,
  endedWorkOf,
  factsOf,
  fullWindow,
  type HeldWork,
  type Kept,
  kWords,
  type LimitRow,
  lineCost,
  linePrice,
  moveSideWords,
  type Outlook,
  planOf,
  refusedUntil,
  resetFor,
  type Stall,
  type TakenUpBy,
  WHOLE_MOVE_NOTICE_MS,
} from "./limit-decision";
import {
  type AccountRow,
  accountRows,
  arrivingBurn,
  floorOf,
  type PlacementInput,
  pacedOrder,
  pinnedOf,
  signedInForWords,
} from "./placement";
import { createRebalancer, readProvider } from "./rebalance";
import { LIMIT_ORIGIN } from "./session-word";

/**
 * A running Claude session whose account reached its limit: its turn was
 * refused. It moves whole to another account known to have room, in the same
 * chat, or, when no account has room, is held until the earliest moment one
 * does (its own account's reset, or another's that comes sooner), by its
 * provider's `atLimit` routing. Moving means re-reading the context without
 * its cache, since caches are per organization and workspace
 * (platform.claude.com/docs/en/build-with-claude/prompt-caching: "Different
 * organizations never share caches"), unless both accounts are in one
 * organization. How it is made small is the one decision's (decide.ts): a
 * cold cache moves whole unless the policy takes the cheapest path, a warm
 * one at its limit as the policy's `atLimit` names (its harness's own
 * `/compact` after the move, a fresh conversation opened on a summary,
 * limit-moves.ts `continueAsMove`, or whole, announced first:
 * {@link WHOLE_MOVE_NOTICE_MS}). Every outcome is one line in its
 * transcript saying what it cost and what the next best would have (core
 * `AccountMove`). Moves happen only between turns. A session stopped at its
 * limit, or on its refused sign-in, runs no turn. What it left running goes
 * on without its process as it moves (account-carry.ts `moveRowsToAccount`).
 * What can't (a monitor) ends with the move when a person waits on it, said
 * in its transcript first, and it is told on the new account. When nobody
 * does (a delegate's work), its move waits for that and never ends it
 * (decided 2026-11-19): it moves once that ends, or carries on at its reset.
 *
 * Where it goes, or whether it waits, is the one decision (decide.ts
 * `decide`) over what the hub already knows ({@link factsOf}): every
 * account's readings and floors, the moves admitted onto each
 * (admission.ts), organizations by id, the session's cache state, context
 * and measured prices, and who waits on it. No account is tried and failed
 * in turn. A move that fails for the target's part ({@link Kept.target})
 * goes to the next account the same decision weighed.
 *
 * The same controller decides ahead of any limit (rebalance.ts): at its
 * own turn's end, a session on an account that runs short moves only when
 * the move is free (its cache carries). It acts only on events: a refused
 * turn or sign-in, a turn's end, a person's move, a message held at a
 * limit, a machine back, and, for the holds alone, any change of their
 * provider's accounts (a reading, a sign-in, a bench) or the moment a hold
 * waits for ({@link plan}); no clock looks at every account. Decisions of
 * one provider are taken one at a time, in the order their events came
 * ({@link serially}).
 *
 * A turn that ran on its account's extra usage past a plan limit was not
 * refused: Claude Code answered it on the account's credits. The account's
 * setting (core `AtPlanLimit`) forces staying or moving, or, by default,
 * the decision prices the session's next turn on credits against the
 * cheapest move to plan room that holds, and takes the lower.
 *
 * It also answers a Claude session whose turn died on its account's
 * credential. Refused for good (ask-routing.ts `settleRefusal` signed the account
 * out on its machine): the session moves whole the same way, to an account
 * of the same organization first, and carries on there; with none to take
 * it, it is held, what it is sent waiting at the hub, until its account is
 * signed in again or another comes free. So is one that can't be started
 * because its account was signed out while it had no process
 * (limit-moves.ts `holdSignedOut`). Its parent is told, of the hold and of
 * the move.
 *
 * Whoever started the refused turn (a person, its parent, another session,
 * a wait's end or any other word of the hub's), the session moves to an
 * account with room, else is held until the earliest reset and carries on
 * then by itself; what it is sent meanwhile waits at the hub and goes once
 * it runs. While it is stopped, its tray chip and `delegate_list` say so
 * ({@link stall}). A stop that stands with nothing to carry it on, however
 * it came to (the hub went down before its answer, a move was dropped), is
 * held as the hub starts and at each look ({@link holdStops}).
 *
 * A session on an account no session is moved off by itself (Antigravity's,
 * core `AT_LIMIT_PROVIDERS`, or one whose windows CawCo doesn't read), or on
 * its machine's own sign-in, is held where it is until the reset its refusal
 * named, else the one its account's windows say, and carries on there
 * ({@link Seat}, {@link carryInPlace}): the decision is never asked, so it
 * goes nowhere else. With neither reset it is not held: its transcript says
 * so, and its turn ends as a failed one.
 *
 * A hold carries on by itself only within its provider's cutoff (core
 * `AtLimit.staleAfterHours`, a day by default): past its reset by more, or
 * held that long on a refused sign-in, it goes stale ({@link goneStale}):
 * nothing sends to it, wakes it or moves it, whatever looks at it (a
 * change of its accounts, a machine connecting, a hub's boot), until a
 * person or its parent writes to it. A hold whose session the person stops
 * is stale from then ({@link personStopped}).
 */

/* ------------------------------------------------------ the controller — */

/** How long a refused sign-in waits for its machine's word before it is taken as over ({@link createAtLimit}'s `lookedAtAgain`). */
// @limit measured: a look whose refresh went through was back in under 1 s on a live OpenCode session, and a renewed Codex sign-in is looked for every 2 s (2026-12-25); one that takes longer is held, and carries on as its word comes
const SIGNIN_LOOK_MS = 5000;

/**
 * How soon a refused session still mid-turn on its machine is looked at
 * again… The refused turn's result is the turn's end the hub hears
 * (agent-socket turn-flow.ts), and the machine may still report the session
 * busy as it reads it (server.ts `sessionIdle`); no later event comes for
 * that turn, so this poll, for that session alone, is what decides it.
 */
const SETTLE_MS = 5000;
/** …for this long: a session busy past it started a turn its account took. */
const SETTLE_FOR_MS = 2 * MINUTE_MS;

/**
 * Why the controller acts on a session: its limit refused a turn, Claude
 * Code refused the account's credential for good (either way it carries on
 * where it moves to), or a turn of it ran on its account's extra usage past
 * a plan limit and the account says to move at a plan limit (core
 * `AtPlanLimit`): that turn was answered, so it moves between turns and
 * waits there for its next message, and nothing holds it where it is.
 */
type Cause = "limit" | "refused-credential" | "extra-usage";

/**
 * Why `row` (placement's row of an account) can't take a session whatever
 * the price: another plan of its provider (core `isOnePlan`), not signed
 * in on its machine, not allowed by its project or task, refused its model
 * by its provider, benched, its limits never read, at its limit, or out of
 * the pinned strategy's backups. A sign-in that is all it lacks is marked
 * `open` (placement.ts `signInOpens`), for the decision to say whether it
 * would then take the session.
 * Null when it can: what it has left is the floor test's (decide.ts).
 */
const outOf = (
  row: AccountRow,
  how: {
    /** Its provider, when it is another plan of it. */
    otherPlan: string | null;
    pinned: string | null;
    /** Where a sign-in of it would be made. */
    signIn: { forWhat: string; machine: string };
    strategy: string;
  },
  now: number
): HeldReason | null => {
  if (how.otherPlan) {
    return { kind: "plan", provider: how.otherPlan };
  }
  if (!row.signedIn) {
    // Held out for the sign-in alone: nothing else would keep it out after.
    const open =
      row.signInOpens && !outOf({ ...row, signedIn: true }, how, now);
    return { kind: "signin", ...(open ? { open: how.signIn } : {}) };
  }
  if (row.notAllowedBy) {
    return { kind: "allowed", by: row.notAllowedBy };
  }
  if (row.marked) {
    return row.marked;
  }
  if (row.benchedUntil !== null) {
    return { kind: "benched" };
  }
  if (!row.read) {
    return { kind: "unread" };
  }
  if (row.windows.some((window) => windowUsed(window, now) >= 100)) {
    return { kind: "limit" };
  }
  if (how.strategy === "pinned" && row.id !== how.pinned && row.neverBackup) {
    return { kind: "backup" };
  }
  return null;
};

/**
 * Every account of `leaving`'s provider as the decision for `row` reads it
 * ({@link AtLimitPorts.accountRows}): placement's rows (placement.ts
 * `accountRows`) over the provider as read once (rebalance.ts
 * `readProvider`: the usage summary's paces, the burn already arriving on
 * each, `how.owed` the sessions on their way to an account and the ledger's
 * admitted moves), the ledger's figures (admission.ts), each window's floor
 * (placement.ts `floorOf`), and where the kind's strategy ranks it
 * (placement's own order, `AccountRow.ranked`), a sign-in a turn on `row`'s
 * machine proved since `how.provenSince` breaking ties; `row`'s own burn
 * and its model's window; and the provider's refusals the hub keeps for its
 * model (`how.keptOff`, hub account-marks.ts), which no move lands on.
 */
export const accountsRead = (
  db: DbShape,
  admission: Pick<AdmissionShape, "arrivals" | "ledger">,
  row: LimitRow,
  leaving: string,
  how: {
    asks: Pick<
      PlacementInput,
      "kind" | "projectAccounts" | "taskAccounts" | "typeAccount"
    >;
    keptOff: KeptOff;
    machineName: string;
    owed: ReadonlyMap<string, string>;
    provenSince: number;
    /** The sign-ins `row`'s harness can run on (core accounts/harness-signins.ts `harnessSignins`). */
    signins: AccountSignin[];
    window: number | null;
  }
): AccountsRead => {
  const from = db.accounts.get(leaving);
  const provider = from?.provider;
  // A one plan is left for no other plan (core `isOnePlan`).
  const onePlan = from !== undefined && isOnePlan(from);
  const now = Date.now();
  const accounts = db.accounts.list().filter(
    (account) =>
      account.provider === provider &&
      // One its conversation can't go on on is no choice of this session's;
      // another plan stays, listed with that as why ({@link outOf}).
      !(from && moveBar(from, account) === "method")
  );
  if (!provider) {
    return { accounts: [], current: undefined, burn: null, window: how.window };
  }
  const { asks } = how;
  const choice = db.accounts.routing(provider)[asks.kind];
  const strategy = {
    kind: choice.strategy,
    pinned: pinnedOf(choice, accounts) ?? null,
    prefers: asks.typeAccount ?? null,
  };
  const read = readProvider(db, provider, now, how.owed, admission.arrivals());
  const burn = read.burns.get(row.id) ?? null;
  const proven = db.turnUsage.accountsUsedOn(row.machineId, how.provenSince);
  const rows = accountRows(
    {
      accounts,
      signins: how.signins,
      harness: row.harness,
      readings: db.accounts.readings(),
      bench: db.accounts.bench(),
      routing: db.accounts.routing(provider),
      machineId: row.machineId,
      machineName: how.machineName,
      ...(row.model ? { model: row.model } : {}),
      ...asks,
      ...how.keptOff,
      paces: read.paces,
      burn,
      arrivals: read.arrivals.filter((one) => one.instanceId !== row.id),
      now,
    },
    ""
  );
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const order = pacedOrder(strategy.kind, strategy.pinned ?? undefined);
  const ranks = new Map(
    [...rows]
      .sort(
        (a, b) =>
          Number(b.id === strategy.prefers) -
            Number(a.id === strategy.prefers) ||
          order(a.ranked, b.ranked) ||
          Number(proven.has(b.id)) - Number(proven.has(a.id))
      )
      .map((one, at) => [one.id, at])
  );
  const fact = (one: AccountRow): FactAccount => {
    const account = byId.get(one.id);
    const ledger = admission.ledger(one.id, row.id, row.model, now);
    const windows = one.windows.map((window) => {
      const held = ledger.windows.find(
        (entry) => windowKey(entry.window) === windowKey(window)
      );
      return {
        window: {
          kind: window.kind,
          group: window.group,
          scopeLabel: window.scopeLabel,
        },
        usedPct: held?.usedPct ?? windowUsed(window, now),
        spentPct: held?.spentPct ?? null,
        pendingPct: held?.pendingPct ?? null,
        usdPerPct: held?.usdPerPct ?? null,
        floorPct: floorOf(account, window.group),
        resetAt: windowResetAt(window),
        openedAt: openedAt(window),
        pace: window.pace,
        tokensPerPct: window.tokensPerPct,
        arriving: arrivingBurn(one.arrivals, one.id, window, now),
      };
    });
    return {
      id: one.id,
      orgId: account?.identity?.orgId ?? null,
      out: outOf(
        one,
        {
          otherPlan:
            onePlan && account !== undefined && isOnePlan(account)
              ? account.provider
              : null,
          pinned: strategy.pinned,
          signIn: {
            forWhat: signedInForWords(row.harness),
            machine: how.machineName,
          },
          strategy: strategy.kind,
        },
        now
      ),
      backAt: one.backAt,
      pendingMoves: ledger.pendingMoves,
      rank: ranks.get(one.id) ?? rows.length,
      windows,
    };
  };
  const current = rows.find((one) => one.id === leaving);
  return {
    accounts: rows.filter((one) => one.id !== leaving).map(fact),
    current: current ? fact(current) : undefined,
    burn,
    window: how.window,
  };
};

/** A move as a line says what waits: "move from A to B", each named beside `accounts`. */
const actionWords = (
  current: Account,
  target: Account,
  accounts: readonly Account[]
): string =>
  `move from ${accountNameAmong(current, accounts)} to ${accountNameAmong(target, accounts)}`;

/** A decision on its provider's turn threw: `what` names it in the log ({@link createAtLimit}'s `serially`). */
class DecisionFailed extends Schema.TaggedError<DecisionFailed>()(
  "DecisionFailed",
  { what: Schema.String, cause: Schema.Defect() }
) {}

/** What a failure said, as a line quotes it. */
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * A session past caring: its process will not be woken by anything the hub
 * does here. One a continuation took the work item of (`continuedInto`)
 * never runs again: no hold of its is kept and no reset resumes it.
 */
const over = (
  row: Pick<LimitRow, "continuedInto" | "status"> | undefined
): boolean =>
  !row || row.continuedInto !== null || OVER_STATUSES.has(row.status);

/**
 * What a session waits at when its limit stops it: the account it is on, or,
 * with none, its machine's own sign-in of its harness. `moves`: the decision
 * takes it off that account by itself (core `AT_LIMIT_PROVIDERS`); any other
 * stays where it is until the reset. `provider`: whose at-limit policy its
 * hold's cutoff is.
 */
interface Seat {
  account: Account | undefined;
  moves: boolean;
  named: NamedAccount;
  provider: AccountProvider | undefined;
}

/** A decision that waits. */
type Waiting = Extract<MoveChoice, { kind: "wait" }>;
/** A decision that keeps a session going where it is, on extra usage. */
type Staying = Extract<MoveChoice, { kind: "stay" }>;

/** A wait's reason as its line says it: a person's move writes no line of its own. */
const lineWhy = (why: WaitWhy): WaitReason => (why === "hand" ? "full" : why);

export const createAtLimit = (ports: AtLimitPorts) => {
  const { db, lifetime } = ports;
  const rowOf = (id: string): LimitRow | undefined =>
    db.getInstancesByIds([id])[0];
  let timer: HubTimer | undefined;
  /** Sessions being moved right now: each is acted on once at a time. */
  const acting = new Set<string>();
  /** Refused sessions still mid-turn on their machine, by when they stop being looked at. */
  const settling = new Map<string, { timer: HubTimer; until: number }>();
  /** Sessions whose refused turn waits for its provider's turn to be answered ({@link answerRefused}). */
  const answering = new Set<string>();
  /**
   * Sessions stopped at their account's limit and on their way to another
   * account, being moved now or once their turn ends: the account each
   * leaves and the one it goes to ({@link stall}).
   */
  const towards = new Map<string, { from: Account; to: Account }>();
  /**
   * The move `instanceId`'s hold waits to make once its work in flight
   * ends, as its hold's row keeps it (db at-limit.ts `heldMove`), so a hub
   * restart keeps it: put, or gone (null).
   */
  const waitsToMove = (instanceId: string, move: HeldMove | null): void => {
    db.atLimit.putHeldMove(instanceId, move);
    if (!move) {
      moveSaid.delete(instanceId);
    }
  };

  /**
   * What each session's last decision read of its provider's accounts
   * ({@link accountsSeen}). While a hold's moment has not come and its
   * accounts read the same, a change of the accounts decides nothing new for
   * it ({@link unchanged}). Empty after a restart: each hold is decided once
   * more at the next change.
   */
  const decidedOn = new Map<string, string>();

  /** The journal line of each session's last move decision, said once while it says the same ({@link moveTo}). */
  const moveSaid = new Map<string, string>();

  /**
   * What a decision for `row` reads of each account of `provider` that can
   * change its outcome, as one comparable text: its windows' use (whole
   * percents) and resets, its bench, its sign-in on `row`'s machine, and
   * the moves admitted onto it. The account it is on is among them, its
   * reset with it.
   */
  const accountsSeen = (row: LimitRow, provider: string): string => {
    const bench = db.accounts.bench();
    const signins = ports.signinsFor(row.harness);
    return JSON.stringify(
      db.accounts
        .list()
        .filter((account) => account.provider === provider)
        .map((account) => [
          account.id,
          (readingOf(account.id)?.windows ?? []).map((one) => [
            windowKey(one),
            Math.round(one.percent),
            one.resetsAt,
          ]),
          bench
            .filter((one) => one.accountId === account.id)
            .map((one) => [one.scope, one.until]),
          signins.some(
            (one) =>
              one.accountId === account.id &&
              one.machineId === row.machineId &&
              one.state === "signed-in"
          ),
          ports.admission.pendingMoves(account.id, row.id),
        ])
    );
  };

  /**
   * Whether a change of the accounts leaves `held`'s outcome as it was:
   * its moment has not come (or it has none, as a refused sign-in's), and
   * its provider's accounts read as its last decision read them. Every
   * hold, whatever it waits for, its move's work in flight included.
   */
  const unchanged = (held: LimitHold, now: number): boolean => {
    const row = rowOf(held.instanceId);
    const seen = decidedOn.get(held.instanceId);
    return (
      row !== undefined &&
      seen !== undefined &&
      (held.until === null || held.until > now) &&
      seen === accountsSeen(row, providerOf(held.accountId))
    );
  };

  /**
   * `instanceId`'s move no longer waits for work in flight, and nothing is
   * said in its place (it carries on where it is, or never runs again): its
   * one line of that wait goes. A line said instead takes its place itself
   * ({@link AtLimitPorts.note}).
   */
  const waitEnded = (instanceId: string): void => {
    const line = db.atLimit.waitingMove(instanceId);
    if (line) {
      ports.unnote({ id: instanceId }, line.id);
    }
  };

  const readingOf = (accountId: string): AccountReading | undefined =>
    db.accounts.readings().find((one) => one.accountId === accountId);

  /**
   * The one decision (decide.ts) for `row` off `current`, for `cause`, now,
   * or, when a person moved it, for their move; undefined when its account
   * is none the hub reads.
   */
  const decide = (
    row: LimitRow,
    current: Account,
    cause: Cause,
    now: number
  ): { decision: MoveChoice; facts: DecideFacts } | undefined => {
    const facts = factsOf(db, ports, row, current, now);
    if (!facts) {
      return;
    }
    decidedOn.set(row.id, accountsSeen(row, current.provider));
    const byHand = ports.handMove(row);
    const trigger: MoveTrigger = byHand
      ? { kind: "hand", to: byHand, stopped: cause !== "extra-usage" }
      : { kind: cause };
    return { facts, decision: decideOne(facts, trigger) };
  };

  /** Whether `current` is signed in on `row`'s machine for its harness: not, once its credential was refused there. */
  const signedIn = (row: LimitRow, current: Account): boolean =>
    ports
      .signinsFor(row.harness)
      .some(
        (one) =>
          one.accountId === current.id &&
          one.machineId === row.machineId &&
          one.state === "signed-in"
      );

  /**
   * Holds `row` until `until`, the earliest moment an account takes it
   * again; the line is written once per hold, and again when that moment
   * moves (another account frees sooner, or a reading moved a reset) or the
   * account a sign-in would open changes. It
   * names every other account and why it didn't take the session, or that
   * it could. A hold nothing has said a line for yet ({@link holdStops})
   * says its own.
   */
  const hold = (row: LimitRow, current: Account, decision: Waiting): void => {
    const held = db.atLimit.hold(row.id);
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: current.id,
      until: decision.until,
    });
    const latest = db.atLimit.latestEvent(row.id);
    const said =
      held && latest && latest.at >= (held.since ?? 0) ? latest : undefined;
    const frees = decision.frees ? db.accounts.get(decision.frees) : undefined;
    const accounts = db.accounts.list();
    const named = decision.accounts.flatMap((one) => {
      const account = db.accounts.get(one.accountId);
      return account
        ? [
            {
              account: namedAccount(account, accounts),
              reason: one.reason,
              ...(one.backAt === undefined ? {} : { backAt: one.backAt }),
            },
          ]
        : [];
    });
    const line: Extract<AccountMove, { kind: "waiting" }> = {
      kind: "waiting",
      account: namedAccount(current, accounts),
      ...(frees ? { frees: namedAccount(frees, accounts) } : {}),
      accounts: named,
      until: decision.until,
      ...(decision.unknownReset ? { unknownReset: true as const } : {}),
      why: lineWhy(decision.why),
      tokens: decision.tokens,
    };
    // Said again when that moment moves, or the account to sign in does.
    const wayOn = (move: AccountMove | null | undefined) =>
      move?.kind === "waiting" ? signInWayOn(move.accounts ?? []) : undefined;
    if (
      said &&
      held?.until === decision.until &&
      wayOn(said.move) === wayOn(line)
    ) {
      return;
    }
    // A look again at a reset still unnamed moves only its own moment,
    // which the line does not say: the line it wrote stands.
    const last = said?.move;
    if (
      line.unknownReset &&
      last?.kind === "waiting" &&
      Bun.deepEquals({ ...last, until: 0 }, { ...line, until: 0 })
    ) {
      return;
    }
    ports.note(row, line);
  };

  /**
   * Holds `row`, whose credential was refused and which no other
   * account can take, with no reset to wait for (`until` null): what it is
   * sent waits at the hub until `current` is signed in again or another
   * account takes it ({@link lookAt}). Its line is written once per hold,
   * and said to its parent then: what happened, and what it waits for. It
   * is written again when the sign-in that would get it going changes.
   */
  const holdRefused = (row: LimitRow, current: Account): void => {
    const line = signedOutLine(row, current);
    const last = db.atLimit.latestEvent(row.id)?.move;
    if (
      !refusalSaid(row.id) ||
      (last?.kind === "signed-out" &&
        signedOutUntil({ ...last, spentUntil: undefined }) !==
          signedOutUntil({ ...line, spentUntil: undefined })) ||
      (last?.kind === "signed-out" &&
        (last.spentUntil === undefined) !== (line.spentUntil === undefined))
    ) {
      sayRefused(row, line);
    }
    putSignedOut(row, current);
  };

  /**
   * The line of `row`'s hold on `current`'s refused sign-in, with the
   * accounts the decision says would take it once signed in on its machine.
   */
  const signedOutLine = (
    row: LimitRow,
    current: Account
  ): Extract<AccountMove, { kind: "signed-out" }> => {
    const now = Date.now();
    const accounts = db.accounts.list();
    const line = {
      kind: "signed-out" as const,
      account: namedAccount(current, accounts),
    };
    const facts = factsOf(db, ports, row, current, now);
    const verdicts = facts
      ? decideOne(facts, { kind: "refused-credential" }).accounts
      : [];
    const open = verdicts.flatMap(({ accountId, reason }) => {
      const account = db.accounts.get(accountId);
      return account && reason.kind === "signin" && reason.open
        ? [{ account: namedAccount(account, accounts), reason }]
        : [];
    });
    if (open.length === 0) {
      return line;
    }
    const spentUntil = refusedUntil(
      db.accounts.bench(now),
      readingOf(current.id),
      current.id,
      row.model,
      now
    );
    return {
      ...line,
      accounts: open,
      ...(spentUntil === null ? {} : { spentUntil }),
    };
  };

  /** Whether `instanceId`'s hold on a refused sign-in was said, to its transcript and its parent: any but one an announced move stands in ({@link announce}), whose line says the move alone. */
  const refusalSaid = (instanceId: string): boolean =>
    heldSignedOut(instanceId) &&
    db.atLimit.latestEvent(instanceId)?.move?.kind !== "moving";

  /** `line`, what `row`'s refused sign-in came to, in its transcript, and to its parent the first time: a later try is no news. */
  const sayRefused = (row: LimitRow, line: AccountMove): void => {
    const told = refusalSaid(row.id);
    ports.note(row, line);
    if (!told) {
      ports.tellParent(row, line);
    }
  };

  /** Whether `instanceId` is held on a refused sign-in: a hold with no reset. */
  const heldSignedOut = (instanceId: string): boolean =>
    db.atLimit.hold(instanceId)?.until === null;

  /** `row`'s hold on `current`'s refused sign-in, in place of any it had. */
  const putSignedOut = (row: LimitRow, current: Account): void =>
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: current.id,
      until: null,
    });

  /**
   * Why each session on extra usage past its plan limit stays there, as last
   * logged: said once per reason, not at every turn's end.
   */
  const extraUsageSaid = new Map<string, string>();

  /** Logs why `row` stays on `current`'s extra usage, once while the reason holds. */
  const sayOnExtraUsage = (row: LimitRow, reason: string): void => {
    if (extraUsageSaid.get(row.id) === reason) {
      return;
    }
    extraUsageSaid.set(row.id, reason);
    console.info(`[at-limit] ${ports.named(row)} ${reason}`);
  };

  /**
   * `row` ran its turn on `current`'s extra usage past a plan limit, and the
   * decision keeps it there: nothing holds it, as its turns are answered
   * there. Its log line says both prices.
   */
  const stillOnExtraUsage = (
    row: LimitRow,
    current: Account,
    decision: Staying
  ): void => {
    const named = accountNameAmong(current, db.accounts.list());
    const because: Record<Staying["why"], string> = {
      off: "moving to another account at the limit is switched off",
      full: "no other account it may run on holds it now",
      credits: `${named} says to keep going on its extra usage`,
      dearer: `its next turn there costs ${usdWords(decision.stayUsd)} on credits, and the first move that holds costs ${usdWords(decision.moveUsd)}`,
      unknown: "its next turn's price there is unknown",
      waiting: "a person waits on it",
      ended: "its work item ended",
      holds: "its account holds it",
    };
    sayOnExtraUsage(
      row,
      `ran its turn on ${named}'s extra usage, past its plan limit, and keeps going there: ${because[decision.why]}. Each turn's end decides again.`
    );
  };

  /**
   * A turn of `row` ended on its account's extra usage past a plan limit:
   * the account's last reading says extra usage is in use, and a window that
   * bears on the session's model is spent (or the account is benched for
   * it). The account's setting (core `AtPlanLimit`) decides: it keeps going
   * there, or moves between turns to an account with plan room, as at a
   * refused turn, except that nothing holds it when none has room. One a
   * person or a rebalance already moves, one held or being decided, and Caw's
   * own work with Caw off ({@link stoppedByCawOff}) are left as they are.
   */
  const extraUsageTurn = async (instanceId: string): Promise<void> => {
    const row = rowOf(instanceId);
    const current = row ? currentOf(row) : undefined;
    const now = Date.now();
    const reading = current ? readingOf(current.id) : undefined;
    if (
      over(row) ||
      !(row && current && reading?.overage?.inUse) ||
      refusedUntil(
        db.accounts.bench(now),
        reading,
        current.id,
        row.model,
        now
      ) === null
    ) {
      extraUsageSaid.delete(instanceId);
      return;
    }
    if (keepsGoingOnExtraUsage(current, reading)) {
      const named = accountNameAmong(current, db.accounts.list());
      sayOnExtraUsage(
        row,
        `ran its turn on ${named}'s extra usage, past its plan limit, and stays there: ${named} says to keep going on extra usage at a plan limit.`
      );
      return;
    }
    if (
      ports.handMove(row) ||
      acting.has(row.id) ||
      settling.has(row.id) ||
      db.atLimit.hold(row.id) ||
      stoppedByCawOff(db, row)
    ) {
      return;
    }
    await act(row, current, "extra-usage");
  };

  /**
   * Looks at a refused session again shortly: its machine still had its turn
   * running when the refusal came. Given up once {@link SETTLE_FOR_MS} has
   * passed: a session busy that long is in a turn its account took. One that
   * is in no turn (its machine away, an ask of it parked) is held from then
   * ({@link holdStops}).
   */
  const settle = (
    row: LimitRow,
    current: Account,
    cause: Cause,
    /** What waits for its turn's end, as a line says it: "move from A to B". */
    what: string
  ): void => {
    const was = settling.get(row.id);
    const until = was?.until ?? Date.now() + SETTLE_FOR_MS;
    if (was) {
      lifetime.cancel(was.timer);
    } else {
      console.info(
        `[at-limit] ${ports.named(row)} can't ${what} yet: it is inside a turn, and a session moves only between turns. The hub looks again every ${SETTLE_MS / 1000} s for ${SETTLE_FOR_MS / 60_000} minutes.`
      );
    }
    if (lifetime.closed() || Date.now() >= until) {
      settling.delete(row.id);
      towards.delete(row.id);
      const named = accountNameAmong(current, db.accounts.list());
      console.info(
        `[at-limit] ${ports.named(row)} is still not between turns ${SETTLE_FOR_MS / 60_000} minutes after ${named} refused one, so the hub stops looking every ${SETTLE_MS / 1000} s: a turn running that long is one ${named} took. In no turn, it is held on ${named}.`
      );
      return;
    }
    const next = lifetime.after("at-limit settle", SETTLE_MS, () => {
      const fresh = rowOf(row.id);
      if (over(fresh) || !fresh) {
        settling.delete(row.id);
        return;
      }
      lifetime.fork(
        "at-limit settle",
        serially(current.provider, "a settling session's look", () =>
          act(fresh, current, cause).catch((error: unknown) => {
            console.error(failedWords(fresh, current, error));
          })
        )
      );
    });
    settling.set(row.id, { timer: next, until });
  };

  /** The line a failure of the controller's own answer to `current`'s limit writes. */
  const failedWords = (
    row: LimitRow,
    current: Account,
    error: unknown
  ): string => {
    const named = accountNameAmong(current, db.accounts.list());
    return `[at-limit] ${ports.named(row)}: the hub's answer to ${named}'s limit failed: ${messageOf(error)}. It stays on ${named} as it was; the next change of its accounts, or a message to it, decides again.`;
  };

  /** The line a move writes: what it re-read and what the decision priced, beside the next best, and the window, or the refused sign-in, that sent it. */
  const movedNote = (
    row: LimitRow,
    current: Account,
    target: Account,
    move: DecidedMove,
    tokens: number | null,
    now: number,
    cause: Cause
  ): Extract<AccountMove, { kind: "moved" }> => {
    const atLimit = cause === "limit";
    const full = atLimit
      ? fullWindow(readingOf(current.id), row.model, now)
      : undefined;
    const accounts = db.accounts.list();
    return {
      kind: "moved",
      from: namedAccount(current, accounts),
      to: namedAccount(target, accounts),
      sameOrganization: move.carries,
      ...lineCost(move),
      price: linePrice(move.price, accounts),
      ...(cause === "refused-credential"
        ? { because: { kind: "refused" as const } }
        : {}),
      ...(cause === "extra-usage"
        ? { because: { kind: "extra-usage" as const } }
        : {}),
      tokens,
      window: full ? windowWords(full) : null,
      resetsAt: atLimit ? resetFor(db, row, current, now) : null,
    };
  };

  /** When `row` may go on on `current` again: the reset that refused it, else the policy's wait from now. */
  const holdUntil = (row: LimitRow, current: Account, now: number): number =>
    resetFor(db, row, current, now) ??
    now + db.accounts.routing(current.provider).atLimit.waitMinutes * MINUTE_MS;

  /**
   * Moving `row` whole to `target` failed: it goes on in its conversation,
   * still on `current`. Its transcript says so in the words of what failed
   * (once for the same failure, however often a retry meets it again).
   * `held`: it is held until its reset, each look deciding again whether to
   * wait or try once more; `since`, its hold's start, is kept. One
   * whose credential was refused (`refused`) has no reset: it is held until
   * a look finds it an account.
   */
  const unmoved = (
    row: LimitRow,
    current: Account,
    target: Account,
    reason: string,
    how: {
      held: boolean;
      refused: boolean;
      since: number | undefined;
      waits: boolean;
    }
  ): void => {
    // A move waiting for work in flight is one line, said again in its
    // place when its target or reason changes ({@link AtLimitPorts.note});
    // any other is said once for the same failure.
    const last = how.waits
      ? db.atLimit.waitingMove(row.id)?.move
      : db.atLimit.latestEvent(row.id)?.move;
    const repeated =
      last?.kind === "unmoved" &&
      last.action === "move" &&
      last.reason === reason &&
      last.to?.id === target.id &&
      last.from?.id === current.id;
    if (!repeated) {
      // Said once, as the line written the first time logged itself: it
      // already says the hub tries again.
      const accounts = db.accounts.list();
      const line = {
        kind: "unmoved",
        action: "move",
        ...(how.refused ? { signedOut: true as const } : {}),
        from: namedAccount(current, accounts),
        to: namedAccount(target, accounts),
        step: "start",
        reason,
        ...(how.waits ? { waits: true as const } : {}),
      } as const;
      if (how.refused) {
        sayRefused(row, line);
      } else {
        ports.note(row, line);
      }
    }
    if (!how.held) {
      return;
    }
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: current.id,
      until: how.refused ? null : holdUntil(row, current, Date.now()),
      ...(how.since === undefined ? {} : { since: how.since }),
    });
    ports.changed();
    plan();
  };

  /**
   * Moves `row` onto `target`, made small as the decided move says
   * ({@link planOf}), its line written once it has moved whole or compacts
   * there; a compaction before the move, or a summary, writes its own as it
   * goes. A move off a refused sign-in is also said to whoever hears its
   * reports. What its process holds for later becomes what `work` says
   * (account-carry.ts `moveRowsToAccount`), and a move that ended some says
   * so. Answers why it did not move.
   */
  const carryMove = async (
    row: LimitRow,
    current: Account,
    target: Account,
    move: DecidedMove,
    tokens: number | null,
    cause: Cause,
    work: HeldWork
  ): Promise<Kept | undefined> => {
    const refused = cause === "refused-credential";
    const plan = planOf(move);
    const moved = compactedLine(
      movedNote(row, current, target, move, tokens, Date.now(), cause),
      plan,
      row.harness
    );
    const line = crypto.randomUUID();
    // Its announcement gives way to the move it announced.
    const announced = db.atLimit.latestEvent(row.id);
    if (announced?.move?.kind === "moving") {
      ports.unnote(row, announced.id);
    }
    // A turn extra usage answered is over: the session waits there for its
    // next message, as a move between turns does.
    const carryOn = {
      limit: "limit",
      "refused-credential": "signin",
      "extra-usage": false,
    } as const;
    const done = await ports.move(
      row,
      move,
      carryOn[cause],
      plan.method === "whole" ? undefined : { line, move: moved, plan },
      work
    );
    if ("kept" in done) {
      return done.kept;
    }
    if ("later" in done) {
      return undefined;
    }
    const { ended } = done;
    ports.note(
      row,
      ended && ended.tasks.length > 0
        ? { ...moved, ended: { tasks: ended.tasks.length } }
        : moved,
      line
    );
    if (refused) {
      ports.tellParent(row, moved);
    }
    return undefined;
  };

  /** Timers that carry out an announced move whole at its moment, by session ({@link announce}). */
  const notices = new Map<string, HubTimer>();

  /**
   * When `row`'s move whole to `target` goes: the moment its last line, an
   * announcement of that move, names; undefined when none stands.
   */
  const announcedAt = (row: LimitRow, target: Account): number | undefined => {
    const last = db.atLimit.latestEvent(row.id)?.move;
    return last?.kind === "moving" && last.to.id === target.id
      ? last.at
      : undefined;
  };

  /**
   * A move whole the policy names for a context it would otherwise compact
   * at a limit ({@link DecidedMove} `announce`), announced in `row`'s
   * transcript before it goes (core `AccountMove` `moving`): true while it
   * waits its {@link WHOLE_MOVE_NOTICE_MS}, held there meanwhile at its
   * limit, and decided again at its moment; false once that has passed,
   * when it goes. A person who stops the session meanwhile keeps it where
   * it is.
   */
  const announce = (
    row: LimitRow,
    current: Account,
    target: Account,
    move: DecidedMove,
    tokens: number | null,
    cause: Cause,
    now: number
  ): boolean => {
    const was = announcedAt(row, target);
    if (was !== undefined && was <= now) {
      return false;
    }
    const at = was ?? now + WHOLE_MOVE_NOTICE_MS;
    if (was === undefined) {
      const accounts = db.accounts.list();
      ports.note(row, {
        kind: "moving",
        from: namedAccount(current, accounts),
        to: namedAccount(target, accounts),
        at,
        tokens,
        ...lineCost(move),
      });
      console.info(
        `[at-limit] ${ports.named(row)} moves whole from ${accountNameAmong(current, accounts)} to ${accountNameAmong(target, accounts)} at ${clockWords(at)}, as its provider's policy says for a conversation this large; stopping it before then keeps it where it is.`
      );
    }
    if (cause === "limit") {
      db.atLimit.putHold({
        instanceId: row.id,
        accountId: current.id,
        until: at,
      });
    } else if (cause === "refused-credential") {
      putSignedOut(row, current);
    }
    const pending = notices.get(row.id);
    if (pending) {
      lifetime.cancel(pending);
    }
    notices.set(
      row.id,
      lifetime.after("at-limit notice", Math.max(0, at - now), () => {
        notices.delete(row.id);
        const fresh = rowOf(row.id);
        if (!fresh || over(fresh)) {
          return;
        }
        lifetime.fork(
          "at-limit notice",
          serially(current.provider, "an announced move", () =>
            act(fresh, current, cause).catch((error: unknown) => {
              console.error(failedWords(fresh, current, error));
            })
          )
        );
      })
    );
    return true;
  };

  /**
   * The move a person asked of `row` ({@link AtLimitPorts.handMove}), as the
   * decision took it for them: carried out once it is between turns, while
   * that account can take it; held until that account is back while it
   * cannot. Nothing else is done to it at its limit meanwhile: it is not
   * moved elsewhere, as the person chose a move.
   */
  const carryByHand = async (
    row: LimitRow,
    current: Account,
    toId: string,
    decision: MoveChoice,
    cause: Cause
  ): Promise<void> => {
    const target = db.accounts.get(toId);
    const accounts = db.accounts.list();
    const from = accountNameAmong(current, accounts);
    const to = target
      ? accountNameAmong(target, accounts)
      : "the account a person chose";
    if (decision.kind !== "move") {
      settling.delete(row.id);
      const until =
        decision.kind === "wait"
          ? decision.until
          : holdUntil(row, current, Date.now());
      // Held without a transcript line of its own: its account's "waiting"
      // line would name the wrong reset, and the person's move already says
      // where it goes.
      if (db.atLimit.hold(row.id)?.until !== until) {
        console.info(
          `[at-limit] ${ports.named(row)} can't move from ${from} to ${to} yet, as a person asked: ${to} can't take it now, until ${clockWords(until)}. It is held on ${from} and moves when ${to} is back; nothing else is done to it meanwhile.`
        );
      }
      db.atLimit.putHold({
        instanceId: row.id,
        accountId: current.id,
        until,
      });
      return;
    }
    // Only between turns: never inside a tool round, never over a turn
    // someone started since.
    if (!(await ports.idle(row))) {
      settle(
        row,
        current,
        cause,
        `move from ${from} to ${to}, as a person asked`
      );
      return;
    }
    const was = settling.get(row.id);
    if (was) {
      lifetime.cancel(was.timer);
      settling.delete(row.id);
    }
    if (target) {
      towards.set(row.id, { from: current, to: target });
    }
    console.info(
      `[at-limit] ${ports.named(row)} moves from ${from} to ${to} now, as a person asked: it is between turns and ${to} can take it. It takes its whole conversation and carries on there.`
    );
    await ports.carryHandMove(row);
  };

  /**
   * Whether `row` no longer runs on `current`: a decision moves a session
   * off `current` only while it runs there, so a timer or a look that began
   * before another move took it off decides nothing ({@link lookAt}).
   */
  const left = (row: LimitRow, current: Account): boolean => {
    const on = ports.accountOf(row);
    if (on === current.id) {
      return false;
    }
    const accounts = db.accounts.list();
    const now = on ? db.accounts.get(on) : undefined;
    console.info(
      `[at-limit] ${ports.named(row)} isn't decided again off ${accountNameAmong(current, accounts)}: it runs on ${now ? accountNameAmong(now, accounts) : "no account"} now.`
    );
    return true;
  };

  /** `row`, on an account the hub reads no decision for now: said, and held when that account's sign-in was refused, as nothing else would wait for it. */
  const undecided = (row: LimitRow, current: Account, cause: Cause): void => {
    console.info(
      `[at-limit] ${ports.named(row)} isn't decided: ${accountNameAmong(current, db.accounts.list())} is none of its provider's accounts the hub reads now. The next change of the accounts decides again.`
    );
    if (cause === "refused-credential") {
      holdRefused(row, current);
    }
  };

  /**
   * Moves `row` off `current`, or holds it, as the one decision says
   * (decide.ts); one a person moved, only as they asked
   * ({@link carryByHand}).
   */
  const act = async (
    row: LimitRow,
    current: Account,
    cause: Cause = "limit"
  ): Promise<void> => {
    if (acting.has(row.id) || over(row)) {
      return;
    }
    if (left(row, current)) {
      return;
    }
    if (ports.moving(row)) {
      // A compaction ahead of a move that its limit has now overtaken: what
      // the limit decides replaces it. Any other is under way already.
      if (cause === "extra-usage" || !db.atLimit.compaction(row.id)) {
        return;
      }
      console.info(
        `[at-limit] ${ports.named(row)} was compacting ahead of its move, and ${accountNameAmong(current, db.accounts.list())} refused a turn of it meanwhile, so that compaction ends and its limit decides now.`
      );
      ports.dropCompaction(row);
    }
    acting.add(row.id);
    try {
      const now = Date.now();
      const decided = decide(row, current, cause, now);
      if (!decided) {
        undecided(row, current, cause);
        return;
      }
      const byHand = ports.handMove(row);
      if (byHand) {
        await carryByHand(row, current, byHand, decided.decision, cause);
        return;
      }
      await carryOut(row, current, decided.facts, decided.decision, cause);
    } finally {
      acting.delete(row.id);
      // On its way still only while its turn's end is awaited.
      if (!settling.has(row.id)) {
        towards.delete(row.id);
      }
      holdStops();
      ports.changed();
      plan();
    }
  };

  /**
   * One decision for `row` off `current`, carried out: held, kept going on
   * extra usage, or moved to its first move's account. A target whose own
   * part fails (its account's dir, not the session's process:
   * {@link Kept.target}) passes it to the next move the same decision
   * weighed; any other failure holds it as it was, a look deciding again.
   */
  const carryOut = async (
    row: LimitRow,
    current: Account,
    facts: DecideFacts,
    decision: MoveChoice,
    cause: Cause
  ): Promise<void> => {
    if (decision.kind === "wait") {
      waits(row, current, facts, decision, cause);
      return;
    }
    if (decision.kind === "stay") {
      settling.delete(row.id);
      waitsToMove(row.id, null);
      waitEnded(row.id);
      if (cause === "extra-usage") {
        stillOnExtraUsage(row, current, decision);
      } else if (cause === "refused-credential") {
        holdRefused(row, current);
      } else {
        hold(row, current, {
          ...decision,
          kind: "wait",
          why: "full",
          until: holdUntil(row, current, facts.now),
        });
      }
      return;
    }
    const moves = decision.moves.flatMap((move) => {
      const target = db.accounts.get(move.to);
      return target ? [{ move, target }] : [];
    });
    for (const [at, { move, target }] of moves.entries()) {
      const last = at === moves.length - 1;
      const failed = await moveTo(row, current, target, move, {
        facts,
        tokens: decision.tokens,
        cause,
        last,
      });
      if (!failed) {
        return;
      }
      console.info(
        `[at-limit] ${ports.named(row)} couldn't move to ${accountNameAmong(target, db.accounts.list())} (${failed}), so it goes to the next account the same decision weighed${last ? "; none is left, so it is held" : ""}.`
      );
    }
  };

  /** What staying on `current` costs, as a move's line says it beside what moving costs. */
  const waitSide = (
    current: Account,
    move: DecidedMove,
    cause: Cause
  ): string => {
    const from = accountNameAmong(current, db.accounts.list());
    if (move.carries) {
      return "one organization and its cache warm, so its cache carries";
    }
    if (cause === "refused-credential") {
      return `${from}'s sign-in is refused, so it can't go on there at all`;
    }
    if (cause === "extra-usage") {
      return `${from}'s extra usage costs ${usdWords(move.price.next?.usd ?? null)} for its next turn there`;
    }
    return move.price.next?.what === "wait"
      ? `waiting for ${from}'s reset would cost ${usdWords(move.price.next.usd)}`
      : `${from} is at its limit`;
  };

  /**
   * Reserves `row`'s move to `target` before any await, so a decision
   * meanwhile counts it: its charge on the ledger (its re-read and its next
   * turn there, and its burn arriving there), its chip on its way (one on
   * extra usage was answered, not stopped: its chip says nothing, as at a
   * move ahead of a limit).
   */
  const reserve = (
    row: LimitRow,
    current: Account,
    target: Account,
    move: DecidedMove,
    facts: DecideFacts,
    cause: Cause
  ): void => {
    const next = facts.session.costs.nextTurnUsd;
    ports.admission.charge(
      row,
      target.id,
      move.usd === null || next === null ? null : move.usd + next,
      facts.session.burn
    );
    if (cause !== "extra-usage") {
      towards.set(row.id, { from: current, to: target });
    }
    ports.changed();
  };

  /** A reserved move that did not go: its charge, and its arrival with it, goes. */
  const unreserve = (row: LimitRow): void => {
    ports.admission.refund(row.id);
  };

  /**
   * A move whose carry left `row` where it was (`kept`): one on extra usage
   * goes on there, its next turn's end deciding again; any other is held,
   * its hold keeping its start (`since`), and one whose move waits for work
   * that can't go on without its process says so, the move it waits to
   * make kept on its hold. Answers why when the target's own part failed, so
   * the next target may take it.
   */
  const keptAt = (
    row: LimitRow,
    current: Account,
    target: Account,
    kept: Kept,
    how: {
      cause: Cause;
      last: boolean;
      since: number | undefined;
    }
  ): string | undefined => {
    unreserve(row);
    if (how.cause === "extra-usage" && !kept.target) {
      sayOnExtraUsage(
        row,
        `ran its turn on ${accountNameAmong(current, db.accounts.list())}'s extra usage and isn't moved yet: ${kept.why}. Its next turn's end decides again.`
      );
      return;
    }
    const waits = kept.later !== undefined;
    unmoved(row, current, target, kept.why, {
      held: !kept.target || how.last,
      refused: how.cause === "refused-credential",
      since: how.since,
      waits,
    });
    waitsToMove(
      row.id,
      kept.later === undefined ? null : { to: target.id, why: kept.later }
    );
    return kept.target ? kept.why : undefined;
  };

  /**
   * A move of `row` failed on a fault of the hub's own, its hold already
   * dropped: still on `current`, it is held there as it was (`held`), until
   * its reset. The log says what failed ({@link serially}).
   */
  const heldAsItWas = (
    row: LimitRow,
    current: Account,
    cause: Cause,
    held: LimitHold | undefined
  ): void => {
    const now = rowOf(row.id);
    if (cause !== "limit" || !now || ports.accountOf(now) !== current.id) {
      return;
    }
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: current.id,
      until: holdUntil(row, current, Date.now()),
      ...(held?.since === undefined ? {} : { since: held.since }),
    });
  };

  /**
   * One move of `row` to `target`, as the decision took it: reserved before
   * any await ({@link reserve}); only between turns. Answers why when the
   * target's own part failed, so the next target may take it; held or
   * settling otherwise.
   *
   * What it left running goes on without its process where it can. What
   * can't is never ended for the move while nobody waits on it (decided
   * 2026-11-19): the move waits for it, decided again whenever its hold is.
   * A person waiting on it is not made to: its transcript says what stands
   * in the way, then the move ends that. One on extra usage was answered,
   * and moves only between turns with nothing running.
   */
  const moveTo = async (
    row: LimitRow,
    current: Account,
    target: Account,
    move: DecidedMove,
    how: {
      cause: Cause;
      facts: DecideFacts;
      last: boolean;
      tokens: number | null;
    }
  ): Promise<string | undefined> => {
    const { cause, facts, tokens } = how;
    const { now } = facts;
    reserve(row, current, target, move, facts, cause);
    // Only between turns: never inside a tool round, never over a turn
    // someone started since.
    if (!(await ports.idle(row))) {
      unreserve(row);
      settle(
        row,
        current,
        cause,
        actionWords(current, target, db.accounts.list())
      );
      return;
    }
    const was = settling.get(row.id);
    if (was) {
      lifetime.cancel(was.timer);
      settling.delete(row.id);
    }
    const held = db.atLimit.hold(row.id);
    if (
      move.announce &&
      announce(row, current, target, move, tokens, cause, now)
    ) {
      unreserve(row);
      return;
    }
    db.atLimit.dropHold(row.id);
    const accounts = db.accounts.list();
    const to = accountNameAmong(target, accounts);
    const said = `[at-limit] ${ports.named(row)} moves from ${accountNameAmong(current, accounts)} to ${to}: moving ${moveSideWords(move, tokens, to)}; ${waitSide(current, move, cause)}.`;
    // The same decision again (its move still waiting) says nothing new.
    if (moveSaid.get(row.id) !== said) {
      moveSaid.set(row.id, said);
      console.info(said);
    }
    if (cause === "extra-usage") {
      extraUsageSaid.delete(row.id);
      const named = accountNameAmong(current, accounts);
      console.info(
        `[at-limit] ${ports.named(row)} ran its turn on ${named}'s extra usage, past its plan limit, so it moves to ${to} now, between turns, as the decision priced it. It waits there for its next message.`
      );
    }
    const carry = (work: HeldWork) =>
      carryMove(row, current, target, move, tokens, cause, work).catch(
        (error: unknown) => {
          heldAsItWas(row, current, cause, held);
          throw error;
        }
      );
    let kept = await carry(cause === "extra-usage" ? "waits" : "runs-on");
    if (kept?.later !== undefined && facts.session.personWaiting) {
      unmoved(row, current, target, kept.why, {
        held: false,
        refused: cause === "refused-credential",
        since: held?.since,
        waits: true,
      });
      kept = await carry("ends");
    }
    if (!kept) {
      waitsToMove(row.id, null);
      return;
    }
    return keptAt(row, current, target, kept, {
      cause,
      last: how.last,
      since: held?.since,
    });
  };

  /**
   * A decision that keeps `row` where it is: held there; one whose
   * credential was refused, held until an account can take it. A wait its
   * cache makes free, or its reset's nearness, is said once in the log with
   * both sides' prices.
   */
  const waits = (
    row: LimitRow,
    current: Account,
    facts: DecideFacts,
    decision: Waiting,
    cause: Cause
  ): void => {
    settling.delete(row.id);
    // Whatever it waited for before, this decision keeps it here now.
    waitsToMove(row.id, null);
    waitEnded(row.id);
    if (cause === "extra-usage") {
      return;
    }
    if (cause === "refused-credential") {
      holdRefused(row, current);
      return;
    }
    if (
      (decision.why === "soon" || decision.why === "free") &&
      db.atLimit.hold(row.id)?.until !== decision.until
    ) {
      sayWait(row, current, facts, decision);
    }
    hold(row, current, decision);
  };

  /** Says why `row` waits for its own reset, with what waiting and moving each cost. */
  const sayWait = (
    row: LimitRow,
    current: Account,
    facts: DecideFacts,
    decision: Waiting
  ): void => {
    const from = accountNameAmong(current, db.accounts.list());
    const { cache } = facts.session;
    const moving = `the first move that holds would cost ${usdWords(decision.moveUsd)}`;
    console.info(
      `[at-limit] ${ports.named(row)} waits on ${from} for its reset at ${clockWords(decision.until)}, which costs ${usdWords(decision.stayUsd)}: ${decision.why === "free" && cache.kind === "warm" ? `its prompt cache lasts until ${clockWords(cache.until)}, past the reset` : `the reset is within ${facts.policy.waitMinutes} minutes`}, where ${moving} (${kWords(decision.tokens)}).`
    );
  };

  /** The account a refused session is on, when it runs on one the hub knows. */
  const currentOf = (row: LimitRow): Account | undefined => {
    const accountId = ports.accountOf(row);
    return accountId ? db.accounts.get(accountId) : undefined;
  };

  /** `row`'s {@link Seat} on `account`; none: on its machine's own sign-in. */
  const seatOn = (row: LimitRow, account: Account | undefined): Seat => ({
    account,
    moves:
      account !== undefined && AT_LIMIT_PROVIDERS.includes(account.provider),
    named: account
      ? namedAccount(account, db.accounts.list())
      : ownSignin(row.harness),
    provider:
      account?.provider ?? accountProvidersOf(row.harness, row.model)[0],
  });

  /** `row`'s {@link Seat} on the account `accountId`; undefined when the hub no longer has that account. */
  const seatOf = (
    row: LimitRow,
    accountId: string | null | undefined
  ): Seat | undefined => {
    const account = accountId ? db.accounts.get(accountId) : undefined;
    return accountId && !account ? undefined : seatOn(row, account);
  };

  /** When `seat`'s account takes `row` again ({@link resetFor}); null when nothing says, and for a machine's own sign-in. */
  const readReset = (row: LimitRow, seat: Seat, now: number): number | null =>
    seat.account ? resetFor(db, row, seat.account, now) : null;

  /** Writes the line of a stop nothing carries `row` on past, and why. */
  const noteStopped = (
    row: LimitRow,
    seat: Seat,
    why: { because: StoppedBecause } | { unknownReset: true }
  ): void =>
    ports.note(row, {
      kind: "stopped",
      account: seat.named,
      resetsAt: null,
      ...why,
    });

  /**
   * Whether `row` stays at its limit with nothing carrying it on: Caw's own
   * work in a project whose Caw is off ({@link stoppedByCawOff}), as with
   * Caw off nothing wakes a model on his behalf (Projects §5.3), neither a
   * move to a free account nor a resume at the reset. Its hold goes, and its
   * transcript says so once per limit: the line stands in for a wait written
   * while Caw was on, which would otherwise read as carried on at the reset.
   */
  const stays = (row: LimitRow, seat: Seat): boolean => {
    const project = stoppedByCawOff(db, row);
    if (!project) {
      return false;
    }
    const held = db.atLimit.hold(row.id);
    const resetsAt =
      readReset(row, seat, Date.now()) ??
      (seat.moves ? null : held?.until) ??
      null;
    db.atLimit.dropHold(row.id);
    waitEnded(row.id);
    const last = db.atLimit.latestEvent(row.id)?.move;
    if (!(
      last?.kind === "stopped" &&
      last.account.id === seat.named.id &&
      last.resetsAt === resetsAt
    )) {
      // Its line says it, in the log too ({@link AtLimitPorts.note}).
      ports.note(row, { kind: "stopped", account: seat.named, resetsAt });
    }
    if (held) {
      ports.changed();
    }
    return true;
  };

  /**
   * One held on its refused credential: it carries on where it is once its
   * account is signed in there again, and until then moves as soon as
   * another account can take it.
   */
  const lookAtSignedOut = async (
    row: LimitRow,
    current: Account,
    taken: TakenUpBy | undefined
  ): Promise<void> => {
    if (!ports.signinsHeard(row.harness, row.machineId)) {
      // The machine's word on it is a look of its own.
      return;
    }
    if (!signedIn(row, current)) {
      await act(row, current, "refused-credential");
    } else if ((await ports.idle(row)) && takesCarryOn(row, taken)) {
      db.atLimit.dropHold(row.id);
      console.info(
        `[at-limit] ${ports.named(row)}: ${accountNameAmong(current, db.accounts.list())} is signed in again on its machine, so it carries on there.`
      );
      carriesOn(row, "signin", taken);
    }
  };

  /**
   * Waits for the word of `instanceId`'s machine on the sign-in its turn was
   * just refused: it may be good already, with nobody to tell and nowhere to
   * move. An OpenCode or pi token that had only gone stale is made anew
   * (agent provider-accounts.ts `lookAtSignIn`); Codex's is every session's
   * of the account, so another may have renewed it, or the refusal is an old
   * one said again after an update (codex-home.ts `refuseCodexSignIn`). Not
   * Claude Code's, which settles its own, or a key.
   */
  const lookedAtAgain = (instanceId: string): Effect.Effect<void> => {
    const row = rowOf(instanceId);
    const current = row ? currentOf(row) : undefined;
    return row && current?.kind === "oauth"
      ? Effect.asVoid(
          lookUntil(
            { every: 100, deadlineMs: SIGNIN_LOOK_MS },
            Effect.sync(() => signedIn(row, current) || undefined)
          )
        )
      : Effect.void;
  };

  /** What becomes of a session whose turn ended on its refused credential: it carries on where its sign-in is good again, else moves or is held. */
  const answerSignedOut = async (instanceId: string): Promise<void> => {
    const row = rowOf(instanceId);
    const current = row ? currentOf(row) : undefined;
    if (!(row && current)) {
      return;
    }
    const named = accountNameAmong(current, db.accounts.list());
    if (signedIn(row, current)) {
      console.info(
        `[at-limit] ${ports.named(row)}'s turn ended because ${named}'s sign-in was refused, and it is good again on its machine, so it carries on there.`
      );
      if ((await ports.idle(row)) && takesCarryOn(row, undefined)) {
        carriesOn(row, "signin", undefined);
      }
      return;
    }
    console.info(
      `[at-limit] ${ports.named(row)}'s turn ended because ${harnessName(row.harness)}'s sign-in with ${named} was refused, so ${named} is signed out on its machine. It moves to another account and carries on there; with none to take it, it is held at the hub.`
    );
    await act(row, current, "refused-credential");
  };

  /**
   * Whether `row` takes its carry-on now. One that can't (its wake refused)
   * keeps its hold: each look asks again, until it goes stale. Taken up,
   * it goes on by the word that did.
   */
  const takesCarryOn = (
    row: LimitRow,
    taken: TakenUpBy | undefined
  ): boolean => {
    const refused = taken ? undefined : ports.carryRefusal(row);
    if (refused === undefined) {
      return true;
    }
    const said = `[at-limit] ${ports.named(row)} can't carry on yet: ${refused} It stays held, and the next change of its accounts asks again.`;
    if (moveSaid.get(row.id) !== said) {
      moveSaid.set(row.id, said);
      console.info(said);
    }
    return false;
  };

  /**
   * `row`, its hold just dropped, carries on where what `stopped` it left
   * it. Taken up past the cutoff ({@link takenUp}), the carry-on is a note
   * the turn of the word that took it up reads, and what was kept for it
   * goes now; for a Continue, nothing is carried on.
   */
  const carriesOn = (
    row: LimitRow,
    stopped: "limit" | "signin",
    taken: TakenUpBy | undefined
  ): void => {
    if (taken !== "continue") {
      ports.resume(row, stopped, taken === "word");
    }
    if (taken) {
      ports.changed();
    }
  };

  /** How long past its reset `seat`'s provider still carries a hold on by itself, ms (core `AtLimit.staleAfterHours`). */
  const cutoffOf = ({ provider }: Seat): number =>
    (provider ? db.accounts.routing(provider).atLimit : DEFAULT_AT_LIMIT)
      .staleAfterHours * HOUR_MS;

  /**
   * Whether `held` is past the cutoff at `now`: its reset passed more than
   * the cutoff ago, or, held on a refused sign-in (no reset), it was held
   * that long.
   */
  const pastCutoff = (held: LimitHold, seat: Seat, now: number): boolean =>
    now - (held.until ?? held.since ?? now) > cutoffOf(seat);

  /**
   * THE RULE FOR A STALE HOLD: `row`, held past the cutoff, is never carried
   * on by the hub: nothing is sent to it, nothing wakes it, nothing moves it.
   * Its hold stays, keeping what it is sent at the hub, marked stale once:
   * its transcript says so, the person is told in Needs you, its parent reads it in `delegate_list`
   * ({@link stall}), and the carry-on it would have been sent goes, as a
   * note, with the turn a person's or its parent's word starts
   * ({@link takenUp}). Continued with continue_session, stopped or discarded,
   * its hold ends.
   */
  const goneStale = (
    row: LimitRow,
    seat: Seat,
    held: LimitHold,
    now: number
  ): void => {
    if (held.staleAt !== null) {
      return;
    }
    db.atLimit.markStale(row.id, now);
    waitsToMove(row.id, null);
    waitEnded(row.id);
    const { name: from } = seat.named;
    const hours = cutoffOf(seat) / HOUR_MS;
    const since = held.since ?? now;
    const day = dayWords(since);
    let why = `it stopped at ${from}'s limit on ${day}`;
    if (held.until === null) {
      why = `its sign-in was refused on ${day}`;
    } else if (held.until > since) {
      why = `${from}'s limit reset on ${dayWords(held.until)} at ${clockWords(held.until)}`;
    }
    noteStopped(row, seat, {
      because: {
        kind: "stale",
        since,
        hours,
        ...(held.until === null ? { signedOut: true as const } : {}),
      },
    });
    console.info(
      `[at-limit] ${ports.named(row)}: ${why}, more than ${hours} hours ago, so its hold is stale and the hub no longer carries it on by itself: nothing is sent to it or wakes it. It waits in Needs you and its parent's delegate_list until a person or its parent writes to it, or it is continued, stopped or discarded.`
    );
    const words = accountsWords.staleNotice;
    ports.stale(
      row,
      held.until === null
        ? words.signedOutTitle(from, day)
        : words.title(from, day),
      words.body(hours)
    );
    ports.changed();
  };

  /**
   * A person's or its parent's word, or a Continue, reached `row`, its hold
   * stale ({@link goneStale}, {@link personStopped}): its hold is theirs to take up now
   * ({@link carriesOn}). Its notice goes; one still within its cutoff is
   * carried on again as any hold is, and one on a refused sign-in counts its
   * cutoff from now. Answers the hold as it stands.
   */
  const takenUp = (
    row: LimitRow,
    seat: Seat,
    held: LimitHold,
    now: number
  ): LimitHold => {
    ports.unstale(row);
    console.info(
      `[at-limit] ${ports.named(row)}'s hold was stale, and it is written to by a person or its parent, or continued, so the hub takes its hold up again: a message's turn reads its carry-on, a Continue's filing turn goes on its own.`
    );
    if (held.until !== null && pastCutoff(held, seat, now)) {
      return held;
    }
    const since = held.until === null ? now : (held.since ?? now);
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: held.accountId,
      until: held.until,
      since,
    });
    return { ...held, since, staleAt: null };
  };

  /**
   * One held session, its hold as it stands now: stale or past the cutoff, nothing is
   * done to it ({@link goneStale}) unless `asked`: a person's or its
   * parent's word, or a Continue, took it up ({@link takenUp}); else it is
   * carried on ({@link carryHold}). One that runs no more has its hold
   * dropped. Read as it stands when its turn comes ({@link serially}): one an
   * earlier decision ended (it moved the session, or carried it on at its
   * reset) is not looked at. Two looks side by side once each moved the
   * same session (build-box, 2026-11-05 12:40:30: a move re-reading 1,000k
   * tokens cold, 3 s after the first).
   */
  const lookAt = async (
    instanceId: string,
    now: number,
    asked: TakenUpBy | undefined
  ): Promise<void> => {
    const held = db.atLimit.hold(instanceId);
    if (held) {
      await lookAtHeld(held, now, asked);
    }
  };

  /** {@link lookAt}'s one hold, read as it stands. */
  const lookAtHeld = async (
    held: LimitHold,
    now: number,
    asked: TakenUpBy | undefined
  ): Promise<void> => {
    const row = rowOf(held.instanceId);
    const seat = row ? seatOf(row, held.accountId) : undefined;
    // One whose work ended carries nothing on; the word that takes it up
    // again reopens that work.
    const ended =
      row !== undefined && asked === undefined && endedWorkOf(db, row);
    if (over(row) || !row || !seat || ended) {
      db.atLimit.dropHold(held.instanceId);
      waitsToMove(held.instanceId, null);
      waitEnded(held.instanceId);
      if (held.staleAt !== null) {
        ports.unstale({ id: held.instanceId });
      }
      ports.changed();
      return;
    }
    if (held.staleAt === null && !pastCutoff(held, seat, now)) {
      await carrySeat(row, seat, held, now, undefined);
    } else if (asked === undefined) {
      goneStale(row, seat, held, now);
    } else {
      await carrySeat(row, seat, takenUp(row, seat, held, now), now, asked);
    }
  };

  /** One held session carried on: as the decision says, or where it is, when nothing moves it off its {@link Seat}. */
  const carrySeat = (
    row: LimitRow,
    seat: Seat,
    held: LimitHold,
    now: number,
    taken: TakenUpBy | undefined
  ): Promise<void> => {
    const { account, moves } = seat;
    // A refused sign-in's hold names no reset, on whichever account it is.
    return account && (moves || held.until === null)
      ? carryHold(row, account, held, now, taken)
      : carryInPlace(row, seat, held, now, taken);
  };

  /**
   * One held session no decision moves ({@link Seat}): before its reset it
   * waits, its line saying until when; at it, it carries on where it is once
   * it is between turns. A window of its account still spent at that moment
   * holds it until that window's own reset. Only a person's move takes it
   * anywhere else.
   */
  const carryInPlace = async (
    row: LimitRow,
    seat: Seat,
    held: LimitHold,
    now: number,
    taken: TakenUpBy | undefined
  ): Promise<void> => {
    if (ports.handMove(row)) {
      if (await ports.idle(row)) {
        await ports.carryHandMove(row);
      }
      return;
    }
    if (stays(row, seat)) {
      return;
    }
    const named = held.until !== null && held.until > now ? held.until : null;
    const until = named ?? readReset(row, seat, now);
    if (until !== null) {
      waitsInPlace(row, seat, held, until);
      return;
    }
    if ((await ports.idle(row)) && takesCarryOn(row, taken)) {
      db.atLimit.dropHold(row.id);
      console.info(
        `[at-limit] ${ports.named(row)}: ${seat.named.name}'s limit has reset, so it carries on there, told to pick up where the limit stopped it.`
      );
      carriesOn(row, "limit", taken);
    }
  };

  /** Holds `row` at its {@link Seat} until `until`, its line written once per hold, and again when that moment moves. */
  const waitsInPlace = (
    row: LimitRow,
    seat: Seat,
    held: LimitHold,
    until: number
  ): void => {
    if (held.until !== until) {
      db.atLimit.putHold({
        instanceId: row.id,
        accountId: held.accountId,
        until,
      });
    }
    const latest = db.atLimit.latestEvent(row.id);
    if (
      latest?.move?.kind === "waiting" &&
      latest.move.until === until &&
      latest.at >= (held.since ?? 0)
    ) {
      return;
    }
    ports.note(row, {
      kind: "waiting",
      account: seat.named,
      until,
      why: "stays",
      tokens: row.contextTokens,
    });
    ports.changed();
  };

  /**
   * One held session carried on: past its own account's reset, it carries
   * on where it is once it is between turns; past the moment another account
   * frees, or before either, a decision moves it to an account that can take
   * it (or holds it again). One held on its refused credential (`until` null)
   * carries on where it is once its account is signed in there again, and
   * until then moves as soon as another account can take it. `taken`: who
   * took up its stale hold ({@link carriesOn}).
   */
  const carryHold = async (
    row: LimitRow,
    current: Account,
    held: LimitHold,
    now: number,
    taken: TakenUpBy | undefined
  ): Promise<void> => {
    // A person moved it: its hold ends at that move, not at its reset.
    if (ports.handMove(row)) {
      await act(
        row,
        current,
        held.until === null ? "refused-credential" : "limit"
      );
      return;
    }
    if (held.until === null) {
      await lookAtSignedOut(row, current, taken);
      return;
    }
    if (stays(row, seatOn(row, current))) {
      return;
    }
    const ownReset = resetFor(db, row, current, now);
    if (held.until > now || (ownReset !== null && ownReset > now)) {
      await act(row, current);
      return;
    }
    if ((await ports.idle(row)) && takesCarryOn(row, taken)) {
      db.atLimit.dropHold(row.id);
      waitsToMove(row.id, null);
      waitEnded(row.id);
      console.info(
        `[at-limit] ${ports.named(row)}: ${accountNameAmong(current, db.accounts.list())}'s limit has reset, so it carries on there, told to pick up where the limit stopped it.`
      );
      carriesOn(row, "limit", taken);
    }
  };

  /**
   * The holds in the order admission takes them: sessions a person waits
   * on first, then orchestrators with live children, then the rest; each
   * group by how long it has been held.
   */
  const admissionOrder = (holds: LimitHold[]): LimitHold[] => {
    // The held rows and their children, by key: never the fleet's every row.
    const ids = holds.map((held) => held.instanceId);
    const parents = new Set(
      db
        .childrenOf(ids)
        .flatMap((one) => (over(one) ? [] : [one.parentInstanceId]))
    );
    const byId = new Map(
      db.listedInstancesByIds(ids).map((one) => [one.id, one])
    );
    const rank = (held: LimitHold): number => {
      const row = byId.get(held.instanceId);
      if (!row) {
        return 3;
      }
      if (ports.waitedOn(row)) {
        return 0;
      }
      return parents.has(row.id) ? 1 : 2;
    };
    return holds
      .map((held) => ({ held, rank: rank(held) }))
      .sort(
        (a, b) => a.rank - b.rank || (a.held.since ?? 0) - (b.held.since ?? 0)
      )
      .map((one) => one.held);
  };

  /**
   * The provider of `accountId`, whose decisions run one at a time
   * ({@link serially}); "" for an account the hub no longer has.
   */
  const providerOf = (accountId: string | null | undefined): string =>
    (accountId ? db.accounts.get(accountId)?.provider : undefined) ?? "";

  /** Each provider's decisions, one at a time: the next starts once the one before it ended. */
  const chains = makeKeyedLock();

  /**
   * Runs `work` once every decision of `provider` before it has ended, so
   * decisions of one provider are taken one at a time, in the order their
   * events came. A failure is logged as `what`'s and ends only that work.
   * On a free provider `work` starts as this runs, before its first wait.
   */
  const serially = Effect.fnUntraced(
    function* (provider: string, what: string, work: () => Promise<void>) {
      yield* chains.withLock(
        provider,
        Effect.tryPromise({
          try: work,
          catch: (cause) => new DecisionFailed({ what, cause }),
        })
      );
    },
    Effect.catchTag("DecisionFailed", (failed) =>
      Effect.sync(() => {
        console.error(
          `[at-limit] ${failed.what} failed: ${messageOf(failed.cause)}`
        );
      })
    )
  );

  /**
   * One look at every hold of `provider`, one decision each in admission
   * order ({@link admissionOrder}): each charges its move to the ledger,
   * its burn arriving on its target, before the next is decided. A look a
   * change of the accounts asked for (`accountsMoved`) passes over each
   * hold whose outcome that change leaves as it was ({@link unchanged}).
   */
  const lookAtHolds = async (
    provider: string,
    accountsMoved: boolean
  ): Promise<void> => {
    const now = Date.now();
    const all = db.atLimit.holds();
    // What a session no longer held last read is let go.
    const heldIds = new Set(all.map((one) => one.instanceId));
    for (const id of decidedOn.keys()) {
      if (!heldIds.has(id)) {
        decidedOn.delete(id);
      }
    }
    const holds = all.filter(
      (one) =>
        providerOf(one.accountId) === provider &&
        !(accountsMoved && unchanged(one, now))
    );
    for (const held of admissionOrder(holds)) {
      await lookAt(held.instanceId, now, undefined);
    }
  };

  /**
   * The look queued for each provider's holds ({@link lookAgain}), whether
   * only a change of the accounts asked for it, and its end, which every
   * caller it took waits on.
   */
  const looksQueued = new Map<
    string,
    { accountsMoved: boolean; looked: Deferred.Deferred<void> }
  >();

  /**
   * `provider`'s holds decided again, after the decisions queued before:
   * one look queued at a time, a change while it waits taken by it (its
   * caller waits on that look). `accountsMoved`: only a change of the
   * accounts asks; any other cause (a hold's moment) looks at every hold.
   */
  const lookAgain = Effect.fnUntraced(function* (
    provider: string,
    why: string,
    accountsMoved: boolean
  ) {
    const queued = looksQueued.get(provider);
    if (queued !== undefined) {
      queued.accountsMoved &&= accountsMoved;
      return yield* Deferred.await(queued.looked);
    }
    // Made in place, not yielded, so nothing runs between the read above
    // and the claim below.
    const entry = { accountsMoved, looked: Deferred.makeUnsafe<void>() };
    // Queued before its turn is asked for: a turn nothing holds begins at
    // once, and takes it off the queue as it begins.
    looksQueued.set(provider, entry);
    yield* serially(provider, `the look at the holds (${why})`, async () => {
      looksQueued.delete(provider);
      await lookAtHolds(provider, entry.accountsMoved);
      plan();
    }).pipe(
      Effect.onExit((exit) => {
        // Cut before its turn began (the hub closed): a later ask queues
        // a look of its own rather than waiting on this one.
        if (looksQueued.get(provider) === entry) {
          looksQueued.delete(provider);
        }
        return Deferred.done(entry.looked, exit);
      })
    );
  });

  /**
   * Whether the hub carried `stop`'s session on since: its carry-on is on
   * its way, or went and failed (its row in the transcript says why), or a
   * send is about to start its turn: one its process was handed, or a
   * person's or a session's message kept until its machine takes it.
   */
  const carriedSince = (stop: LimitStop): boolean =>
    db.sendsIn(stop.instanceId, ["pending", "failed"]).some((send) => {
      const { origin } = send.body;
      return (
        (send.state === "pending" &&
          !(send.owedHeld && origin?.kind === "system") &&
          opensTurn(send.body)) ||
        (origin?.kind === "system" &&
          origin.name === LIMIT_ORIGIN &&
          send.acceptedAt.getTime() >= stop.at)
      );
    });

  /**
   * Until when a stop nothing holds is held: the reset its refusal named;
   * else that of the window that refused it, one spent now and open since
   * before it stopped (one that opened after the stop never refused it);
   * else the stop itself, so the look at it carries it on, or, past the
   * cutoff, says it is stale. A session nothing moves ({@link Seat}) is
   * never carried on at a moment no one named: with no reset of its refusal's
   * own it is stale once past the cutoff, whatever its account's windows say
   * by then, before it waits only for a window that says one, and is not
   * held at all when its transcript says already that none was known.
   * Undefined: not held.
   */
  const stopHeldUntil = (
    row: LimitRow,
    seat: Seat,
    stop: LimitStop,
    now: number
  ): number | undefined => {
    const last = db.atLimit.latestEvent(row.id);
    if (
      last?.move?.kind === "stopped" &&
      last.move.unknownReset &&
      last.at >= stop.at
    ) {
      return;
    }
    if (stop.resetsAt !== null) {
      return stop.resetsAt;
    }
    const { account, moves } = seat;
    if (!moves && now - stop.at > cutoffOf(seat)) {
      return stop.at;
    }
    const full =
      account && stop.accountId === account.id
        ? fullWindow(readingOf(account.id), row.model, now)
        : undefined;
    const opened = full ? openedAt(full) : null;
    const reset = full ? windowResetAt(full) : null;
    if (opened !== null && opened <= stop.at && reset !== null) {
      return reset;
    }
    return moves ? stop.at : undefined;
  };

  /**
   * THE RULE FOR A STOP NOTHING CARRIES ON: every session a usage limit
   * stopped (db at-limit.ts `standingStops`) that nothing will send on is
   * held, and its holds looked at, so none stands unheld whatever dropped
   * it: the hub went down between the refusal and its answer or under a
   * move, a move it owed was dropped, its machine was away as the hub looked
   * for its turn's end. Left as they are: one being answered, moved or
   * waited on now, or going on another way ({@link AtLimitPorts.goingOn}),
   * one already carried on ({@link carriedSince}), one that is over or whose
   * work ended, Caw's own work with Caw off, and one with no reset to hold
   * it until ({@link stopHeldUntil}). Its hold's start is its stop, so an old one goes stale at its first
   * look ({@link goneStale}) and starts no turn.
   */
  const holdStops = (): void => {
    if (lifetime.closed()) {
      return;
    }
    const held = new Set(db.atLimit.holds().map((one) => one.instanceId));
    const stops = db.atLimit
      .standingStops()
      .filter(
        ({ instanceId }) =>
          !(
            held.has(instanceId) ||
            acting.has(instanceId) ||
            answering.has(instanceId) ||
            settling.has(instanceId)
          )
      );
    if (stops.length === 0) {
      return;
    }
    const rows = new Map(
      db
        .getInstancesByIds(stops.map((stop) => stop.instanceId))
        .map((row) => [row.id, row])
    );
    const now = Date.now();
    const providers = new Set<string>();
    for (const stop of stops) {
      const row = rows.get(stop.instanceId);
      const seat = row ? seatOf(row, ports.accountOf(row)) : undefined;
      if (
        !(row && seat) ||
        over(row) ||
        endedWorkOf(db, row) ||
        stoppedByCawOff(db, row) ||
        ports.goingOn(row) ||
        carriedSince(stop)
      ) {
        continue;
      }
      const until = stopHeldUntil(row, seat, stop, now);
      if (until === undefined) {
        continue;
      }
      const accountId = seat.account?.id ?? null;
      db.atLimit.putHold({
        instanceId: row.id,
        accountId,
        until,
        since: stop.at,
      });
      providers.add(providerOf(accountId));
      console.info(
        `[at-limit] ${ports.named(row)} stopped at its limit on ${dayWords(stop.at)} at ${clockWords(stop.at)} and nothing was carrying it on, so it is held on ${seat.named.name} and looked at now.`
      );
    }
    for (const provider of providers) {
      lifetime.fork(
        "at-limit look",
        lookAgain(provider, "a stop nothing carried on", false)
      );
    }
  };

  /** Whether any hold is carried on by the hub now: one not stale. */
  const anyHeld = (): boolean =>
    db.atLimit.holds().some((one) => one.staleAt === null);

  const rebalancer = createRebalancer({
    db,
    lifetime,
    ports,
    acting,
    accountsChanged: () => accountsChanged(),
  });

  /**
   * The hub says the accounts moved (a reading, a sign-in, a bench, at
   * every one: account-probes.ts `publishUsage`), or a bench ended: every
   * hold is decided again, by provider, the moves and resets that read
   * changed counted; with nothing held, nothing is read. An account newly
   * signed in, or back from its bench, also says on the Accounts page what
   * that did to the holds it reached. A stop nothing holds is held first
   * ({@link holdStops}).
   */
  const accountsChanged = (): void => {
    const came = rebalancer.came();
    holdStops();
    if (!anyHeld() || lifetime.closed()) {
      return;
    }
    const providers = new Set(
      db.atLimit
        .holds()
        .filter((one) => one.staleAt === null)
        .map((one) => providerOf(one.accountId))
    );
    for (const provider of providers) {
      const reached = came.filter((one) => one.provider === provider);
      const before = reached.map((one) => ({
        came: one,
        held: rebalancer.heldOn(one.provider, one.machineId),
      }));
      lifetime.fork(
        "at-limit look",
        Effect.gen(function* () {
          yield* lookAgain(provider, "its accounts changed", true);
          for (const one of before) {
            rebalancer.notify(one.came, one.held);
          }
        })
      );
    }
  };

  /**
   * The moment a hold waits for next: its reset, else, once that passed, the
   * moment it goes stale ({@link goneStale}). Undefined for a stale hold, and
   * for one whose moments have both passed: a change of its accounts, a
   * message to it or its machine coming back decides it then.
   */
  const nextMoment = (held: LimitHold, now: number): number | undefined => {
    if (held.staleAt !== null) {
      return;
    }
    const row = rowOf(held.instanceId);
    const seat = row ? seatOf(row, held.accountId) : undefined;
    const start = held.until ?? held.since ?? now;
    const moments = [
      held.until,
      seat ? start + cutoffOf(seat) + 1000 : null,
    ].filter((at): at is number => at !== null && at > now);
    return moments.length > 0 ? Math.min(...moments) : undefined;
  };

  /**
   * Arms the one timer the controller keeps: the soonest moment a hold
   * waits for ({@link nextMoment}), its provider's holds decided again
   * then. Nothing when nothing is held.
   */
  const plan = (): void => {
    lifetime.cancel(timer);
    timer = undefined;
    if (lifetime.closed()) {
      return;
    }
    const now = Date.now();
    let soonest: { at: number; provider: string } | undefined;
    for (const held of db.atLimit.holds()) {
      const at = nextMoment(held, now);
      if (at !== undefined && (!soonest || at < soonest.at)) {
        soonest = { at, provider: providerOf(held.accountId) };
      }
    }
    if (!soonest) {
      return;
    }
    const { provider } = soonest;
    timer = lifetime.after("at-limit hold's moment", soonest.at - now, () => {
      timer = undefined;
      lifetime.fork(
        "at-limit look",
        lookAgain(provider, "a hold's moment came", false)
      );
    });
  };

  /**
   * A hold whose move waits on work in flight, as its stalled words say it:
   * where it moves and what it waits for. Nobody waits on it, so no move
   * ends that work (decided 2026-11-19): it moves when the work ends, or
   * carries on where it is at its own reset, `until`, when one is named.
   */
  const carryStall = (
    from: string,
    carry: { to: string; why: string },
    resets: number | null
  ): Stall => {
    const to = db.accounts.get(carry.to);
    const toName = to
      ? accountNameAmong(to, db.accounts.list())
      : "another account";
    const work = carry.why.startsWith(WORK_IN_FLIGHT)
      ? carry.why.slice(WORK_IN_FLIGHT.length)
      : carry.why;
    if (resets !== null) {
      return {
        words: accountsWords.stalled.carryingUntilReset(
          from,
          toName,
          work,
          clockWords(resets)
        ),
        until: resets,
      };
    }
    return { words: accountsWords.stalled.carrying(from, toName, work) };
  };

  /**
   * Whether signing in another account is no way out for one held at `seat`:
   * on its machine's own sign-in, which no account replaces; on a plan its
   * terms keep it on (core `isOnePlan`); or on Antigravity, whose
   * conversation goes on only on an account signed in the same way (core
   * `moveBar`), which "another account" doesn't say.
   */
  const staysOn = ({ account }: Seat): boolean =>
    !account || account.provider === AGY_PROVIDER || isOnePlan(account);

  /**
   * A hold as its stalled words say it: held past the cutoff, carried on
   * once written to ({@link goneStale}); on a refused sign-in; its move
   * waiting for work in flight ({@link carryStall}); or until the earliest
   * reset, its own account's or another's that frees first. `stays`:
   * {@link staysOn}.
   */
  const heldStall = (held: LimitHold): Stall => {
    const row = rowOf(held.instanceId);
    const seat = row ? seatOf(row, held.accountId) : undefined;
    const stall = heldWords(held, seat?.named.name ?? "its account");
    return seat && staysOn(seat) ? { ...stall, stays: true } : stall;
  };

  /** {@link heldStall}'s words, `name` the account or sign-in it is held on. */
  const heldWords = (held: LimitHold, name: string): Stall => {
    const words = accountsWords.stalled;
    if (held.staleAt !== null) {
      const day = dayWords(held.since ?? held.staleAt);
      return {
        words:
          held.until === null
            ? words.staleSignedOut(name, day)
            : words.stale(name, day),
        stale: true,
      };
    }
    if (held.until === null) {
      return { words: words.refused(name) };
    }
    const carry = db.atLimit.heldMove(held.instanceId);
    if (carry) {
      return carryStall(name, carry, held.until);
    }
    return waitStall(held.instanceId, name, held.until);
  };

  /**
   * A hold until `until` as its stalled words say it, from the line its
   * last decision wrote: on its way at `until`, held with no reset its
   * account named (counting down to nothing), or until the earliest reset,
   * its own account's or another's that frees first.
   */
  const waitStall = (
    instanceId: string,
    name: string,
    until: number
  ): Stall => {
    const words = accountsWords.stalled;
    const last = db.atLimit.latestEvent(instanceId)?.move;
    const clock = clockWords(until);
    if (last?.kind === "moving" && last.at === until) {
      return { words: words.movingAt(name, last.to.name, clock), until };
    }
    if (last?.kind === "waiting" && last.unknownReset) {
      return { words: words.unknownReset(name) };
    }
    const frees =
      last?.kind === "waiting" && last.until === until ? last.frees : undefined;
    return {
      words: frees
        ? words.waitingOn(name, frees.name, clock)
        : words.waiting(name, clock),
      until,
    };
  };

  /**
   * A turn of `instanceId` was refused at its account's limit, and has
   * ended: a person's move owed to it is all that is done; else the one
   * decision moves it or holds it ({@link act}), whoever started the turn.
   * Nothing for one whose stop no longer stands (the person stopped it, or
   * a new turn began, while this waited), nor for one whose work ended: it
   * takes no carry-on.
   */
  const answerRefused = async (instanceId: string): Promise<void> => {
    const row = rowOf(instanceId);
    const seat = row ? seatOf(row, ports.accountOf(row)) : undefined;
    if (!(row && seat)) {
      return;
    }
    const stop = db.atLimit
      .standingStops()
      .find((one) => one.instanceId === instanceId);
    if (endedWorkOf(db, row) || !stop) {
      console.info(
        `[at-limit] ${ports.named(row)}'s refused turn isn't carried on: its work ended, the person stopped it, or a new turn of it began.`
      );
      return;
    }
    const now = Date.now();
    const { account } = seat;
    if (!(account && seat.moves)) {
      await holdInPlace(row, seat, stop, now);
      return;
    }
    const resets = readReset(row, seat, now);
    console.info(
      `[at-limit] ${ports.named(row)}'s turn was refused: ${seat.named.name} is at its limit${resets === null ? "" : ` until ${clockWords(resets)}`}. ${ports.handMove(row) ? "A person moved it, so that move is all the hub does with it." : "The hub decides now, from what it knows of every account, whether it moves whole or waits."}`
    );
    // A person moved it: that move is all that is done, whoever started
    // the turn and whoever's work it is.
    if (ports.handMove(row)) {
      await act(row, account);
      return;
    }
    if (!stays(row, seat)) {
      await act(row, account);
    }
  };

  /**
   * Holds `row`, refused at a {@link Seat} nothing moves it off, until the
   * reset its refusal named, else the one its account's windows say, and
   * looks at it ({@link carryInPlace}). It is asked only of a refusal with
   * one ({@link carries}).
   */
  const holdInPlace = async (
    row: LimitRow,
    seat: Seat,
    stop: LimitStop,
    now: number
  ): Promise<void> => {
    const until = stop.resetsAt ?? readReset(row, seat, now);
    if (until === null) {
      return;
    }
    console.info(
      `[at-limit] ${ports.named(row)}'s turn was refused: ${seat.named.name} is at its limit until ${clockWords(until)}. It is moved nowhere, so it is held there and carries on then.`
    );
    db.atLimit.putHold({
      instanceId: row.id,
      accountId: seat.account?.id ?? null,
      until,
    });
    await lookAt(row.id, now, undefined);
    ports.changed();
    plan();
  };

  /**
   * Whether a refusal of `instanceId` at its limit, its reset as the refusal
   * named it (`resetsAt`), is this controller's to answer: always on an
   * account it moves sessions off, else only with a reset still ahead to
   * hold it until, named or read ({@link Seat}).
   */
  const carries = (
    instanceId: string,
    resetsAt: number | undefined
  ): boolean => {
    const row = rowOf(instanceId);
    const seat = row ? seatOf(row, ports.accountOf(row)) : undefined;
    if (!(row && seat)) {
      return false;
    }
    const now = Date.now();
    return (
      seat.moves ||
      (resetsAt !== undefined && resetsAt > now) ||
      readReset(row, seat, now) !== null
    );
  };

  /**
   * `instanceId`'s hold looked at now, after the decisions of its provider
   * queued before ({@link serially}): its machine is back, or a message to
   * it is held at its limit. The move a person asked is carried out, or
   * the move this controller decides goes, as at any look; `why` is logged
   * with it. Nothing for a session held by nothing, or being acted on.
   * Past the cutoff it is carried on only when `asked`: the message is a
   * person's or its parent's, or a Continue's ({@link goneStale}).
   */
  const lookAtNow = Effect.fnUntraced(function* (
    instanceId: string,
    why: string,
    asked?: TakenUpBy
  ) {
    const held = db.atLimit.hold(instanceId);
    if (!held) {
      return;
    }
    yield* serially(
      providerOf(held.accountId),
      `the look at ${shortId(instanceId)}'s hold`,
      async () => {
        const now = db.atLimit.hold(instanceId);
        if (
          !now ||
          acting.has(instanceId) ||
          (now.staleAt !== null && asked === undefined)
        ) {
          return;
        }
        const row = rowOf(instanceId);
        console.info(
          `[at-limit] ${row ? ports.named(row) : instanceId} is looked at again now: ${why}.`
        );
        await lookAt(instanceId, Date.now(), asked);
        plan();
      }
    );
  });

  /**
   * The person stopped `instanceId` (their Stop or interrupt): the hub no
   * longer carries it on. A look waiting on its turn's end and an announced
   * move are cancelled, and its hold is stale from now, as one past the
   * cutoff is ({@link goneStale}): it stays, keeping what the session is
   * sent, until the person or its parent writes. Its transcript says so;
   * nothing goes to Needs you, as the person did it. One not held needs no
   * mark: its stop no longer stands (db `standingStops`).
   */
  const personStopped = (instanceId: string): void => {
    const was = settling.get(instanceId);
    if (was) {
      lifetime.cancel(was.timer);
      settling.delete(instanceId);
      towards.delete(instanceId);
    }
    const notice = notices.get(instanceId);
    if (notice) {
      lifetime.cancel(notice);
      notices.delete(instanceId);
    }
    const held = db.atLimit.hold(instanceId);
    const row = rowOf(instanceId);
    const seat = held && row ? seatOf(row, held.accountId) : undefined;
    if (!(held && row && seat) || held.staleAt !== null) {
      return;
    }
    db.atLimit.markStale(instanceId, Date.now());
    waitsToMove(instanceId, null);
    waitEnded(instanceId);
    // One whose process their Stop ends says that in its own line.
    if (!db.ownedInstance(instanceId)?.endIntent) {
      noteStopped(row, seat, {
        because: {
          kind: "person",
          ...(held.until === null ? { signedOut: true as const } : {}),
        },
      });
    }
    ports.changed();
    plan();
  };

  // The sign-ins and benches as they stand, learnt; the holds' next moment armed.
  rebalancer.came();
  plan();

  return {
    /**
     * `instanceId` stopped at its account's limit, in words, while it is:
     * on its way to an account that can take it (now, or once its turn
     * ends), its move waiting for work in flight ({@link carryStall}),
     * held until the earliest reset (`until`, epoch ms;
     * its own account's, or another's that frees first and takes it), held
     * on a refused sign-in until an account can take it, or held past the
     * cutoff (`stale`), carried on only once written to; a hold whose
     * provider's saved policy does not read says so. Undefined while it
     * runs.
     */
    stall(instanceId: string): Stall | undefined {
      const held = db.atLimit.hold(instanceId);
      if (held) {
        const stall = heldStall(held);
        const provider = providerOf(held.accountId);
        return provider && db.accounts.atLimitUnread(provider) !== null
          ? {
              ...stall,
              words: accountsWords.stalled.policyUnread(stall.words),
            }
          : stall;
      }
      const moving = towards.get(instanceId);
      if (!moving) {
        return undefined;
      }
      const accounts = db.accounts.list();
      return {
        words: accountsWords.stalled.moving(
          accountNameAmong(moving.from, accounts),
          accountNameAmong(moving.to, accounts)
        ),
      };
    },
    /** Every session {@link stall} says is stopped now: held, or on its way to another account. */
    stalled(): string[] {
      return [
        ...new Set([
          ...db.atLimit.holds().map((one) => one.instanceId),
          ...towards.keys(),
        ]),
      ];
    },
    /**
     * Whether `instanceId` is in this controller's hands now: held until a
     * reset, its refused turn about to be answered, looked at again while its refused turn settles, or being
     * moved. What it is told next is this controller's to send.
     */
    handling(instanceId: string): boolean {
      return (
        acting.has(instanceId) ||
        answering.has(instanceId) ||
        settling.has(instanceId) ||
        db.atLimit.hold(instanceId) !== undefined
      );
    },
    /**
     * Whether `instanceId` runs no turn, and so reads nothing it is sent,
     * until a reset, a sign-in or a word from the person: held, and not on
     * its way to another account at an announced moment ({@link announce}).
     */
    waitsOut(instanceId: string): boolean {
      const held = db.atLimit.hold(instanceId);
      const last = held && db.atLimit.latestEvent(instanceId)?.move;
      return (
        held !== undefined &&
        !(last?.kind === "moving" && last.at === held.until)
      );
    },
    /** {@link lookAtNow}, for a caller outside this file. */
    lookNow: lookAtNow,
    /**
     * `instanceId`'s process said its background work changed (cut-turns.ts
     * `keepTasks`): a hold whose move waits for that work is decided again
     * now ({@link lookAtNow}); anything else is left as it is.
     */
    workChanged(instanceId: string): void {
      if (db.atLimit.heldMove(instanceId)) {
        lifetime.fork(
          "at-limit look",
          lookAtNow(instanceId, "the work its move waits for changed")
        );
      }
    },
    /**
     * `instanceId` never runs again (a continuation took its work item on):
     * its hold goes, and with it the resume at its reset; a look still
     * waiting on its turn's end is cancelled, and it is on its way nowhere.
     */
    forget(instanceId: string): void {
      const was = settling.get(instanceId);
      if (was) {
        lifetime.cancel(was.timer);
        settling.delete(instanceId);
      }
      towards.delete(instanceId);
      waitsToMove(instanceId, null);
      rebalancer.forget(instanceId);
      const notice = notices.get(instanceId);
      if (notice) {
        lifetime.cancel(notice);
        notices.delete(instanceId);
      }
      waitEnded(instanceId);
      extraUsageSaid.delete(instanceId);
      const held = db.atLimit.hold(instanceId);
      db.atLimit.dropHold(instanceId);
      if (held && held.staleAt !== null) {
        ports.unstale({ id: instanceId });
      }
      if (held || was) {
        console.info(
          `[at-limit] ${shortId(instanceId)} was continued in a new session, so its ${held ? `hold${held.until === null ? "" : ` until ${clockWords(held.until)}`}` : "look at its turn's end"} is dropped: nothing resumes it.`
        );
      }
      ports.changed();
      plan();
    },
    /**
     * `instanceId`'s move to `accountId` failed after it was under way (a
     * summary that could not be written or folded, server.ts
     * `summaryMoveFailed`; `why` in the hub's words): it stays where it is,
     * the failure said once in its transcript, and, `stopped` at its limit
     * or on a refused sign-in, held there as any session no account took
     * ({@link unmoved}). Nothing moves it some other way.
     */
    moveFailed(
      instanceId: string,
      accountId: string,
      why: string,
      stopped: false | "limit" | "signin"
    ): void {
      const row = rowOf(instanceId);
      const current = row ? currentOf(row) : undefined;
      const target = db.accounts.get(accountId);
      if (!(row && current && target)) {
        return;
      }
      unmoved(row, current, target, why, {
        held: stopped !== false,
        refused: stopped === "signin",
        since: undefined,
        waits: false,
      });
    },
    /** {@link carries}, for a caller outside this file. */
    carries,
    /**
     * A refusal of `instanceId` at its limit named no reset and none could
     * be read, on an account or a sign-in nothing moves it off, so nothing
     * holds it: its transcript says so, and its turn ends as a failed one.
     * `again`: its turn before ended at its limit too (its item's own tries,
     * provider-retries.ts), so a line that says it already stands.
     */
    resetUnnamed(instanceId: string, again: boolean): void {
      const row = rowOf(instanceId);
      const seat = row ? seatOf(row, ports.accountOf(row)) : undefined;
      const last = db.atLimit.latestEvent(instanceId)?.move;
      const said = again && last?.kind === "stopped" && last.unknownReset;
      if (row && seat && !said) {
        noteStopped(row, seat, { unknownReset: true });
      }
    },
    /**
     * A turn of `instanceId` ended with an answer: it went on by itself (a
     * background command's end started it), so a hold it stood in is over,
     * and what it was kept goes. A stale one stays: it is a person's or its
     * parent's to take up.
     */
    wentOn(instanceId: string): void {
      if (db.atLimit.hold(instanceId)?.staleAt === null) {
        db.atLimit.dropHold(instanceId);
        ports.changed();
        plan();
      }
    },
    /**
     * What the router would do with `instanceId` now, read and nothing
     * carried out (`account_read`): held at its limit or on a refused
     * sign-in, or owing a person's move, the decision a look would take
     * ({@link decide}); else what its next turn's end would (rebalance.ts
     * `outlook`). Undefined for a session on no account the hub reads.
     */
    outlook(instanceId: string): Outlook | undefined {
      const row = rowOf(instanceId);
      const current = row ? currentOf(row) : undefined;
      if (!(row && current)) {
        return;
      }
      const held = db.atLimit.hold(instanceId);
      const byHand = ports.handMove(row);
      // Held where nothing moves it, no decision is taken for it.
      const decided = held && seatOn(row, current).moves;
      if (!(decided || byHand)) {
        return rebalancer.outlook(row, current);
      }
      // A person's move owed to a session that runs is decided as not
      // stopped, as {@link decide} takes any cause but a limit's.
      let cause: Cause = "extra-usage";
      if (decided) {
        cause = held.until === null ? "refused-credential" : "limit";
      }
      const looked = decide(row, current, cause, Date.now());
      if (!looked) {
        return;
      }
      return {
        kind: "decided",
        facts: looked.facts,
        decision: looked.decision,
        trigger: byHand
          ? { kind: "hand", to: byHand, stopped: cause !== "extra-usage" }
          : { kind: cause },
      };
    },
    /**
     * Where `instanceId` would go off its account if that account's
     * credential were refused now: the first target of that decision, or none
     * when no account can take it.
     */
    credentialMoveTo(instanceId: string): string | undefined {
      const row = rowOf(instanceId);
      const current = row ? currentOf(row) : undefined;
      if (!(row && current)) {
        return;
      }
      const facts = factsOf(db, ports, row, current, Date.now());
      const decision = facts
        ? decideOne(facts, { kind: "refused-credential" })
        : undefined;
      return decision?.kind === "move" ? decision.moves[0]?.to : undefined;
    },
    /** A turn of `instanceId` was refused at its account's limit, and has ended. */
    turnRefused: (instanceId: string): Effect.Effect<void> =>
      // The answer, in its provider's turn.
      Effect.suspend(() => {
        answering.add(instanceId);
        return serially(
          providerOf(rowOf(instanceId)?.accountId),
          `the answer to ${shortId(instanceId)}'s refused turn`,
          () => {
            answering.delete(instanceId);
            return answerRefused(instanceId);
          }
        ).pipe(
          Effect.ensuring(Effect.sync(() => answering.delete(instanceId)))
        );
      }),
    /**
     * A turn of `instanceId` ended on its account's credential refused, and
     * the account is signed out for its harness on its machine:
     * it moves whole to another account and carries on there; with none to
     * take it, it is held ({@link holdRefused}).
     */
    signedOut: (instanceId: string): Effect.Effect<void> =>
      Effect.andThen(
        lookedAtAgain(instanceId),
        // The answer, in its provider's turn.
        Effect.suspend(() =>
          serially(
            providerOf(rowOf(instanceId)?.accountId),
            `the answer to ${shortId(instanceId)}'s refused sign-in`,
            () => answerSignedOut(instanceId)
          )
        )
      ),
    /**
     * `instanceId` can't be started: its account is not signed in on its
     * machine and no other can take it (limit-moves.ts `holdSignedOut`). It
     * is held as one whose turn was refused is ({@link holdRefused}), and
     * carries on the same way. Whether it is held: not one that is over, or
     * that never began a conversation.
     */
    holdSignedOut(instanceId: string): boolean {
      const row = rowOf(instanceId);
      const current = row ? currentOf(row) : undefined;
      if (!(row?.sessionId && current) || over(row)) {
        return false;
      }
      if (!heldSignedOut(instanceId)) {
        holdRefused(row, current);
        ports.changed();
        plan();
      }
      return true;
    },
    /**
     * A turn of `instanceId` ended as any turn does, after the decisions of
     * its provider queued before: one its account's extra usage answered
     * past a plan limit moves, or stays, as that account says
     * ({@link extraUsageTurn}); any other is decided ahead of its account's
     * run-out (rebalance.ts `turnEnded`).
     */
    turnEnded(instanceId: string): void {
      const row = rowOf(instanceId);
      lifetime.fork(
        "at-limit turn's end",
        serially(
          providerOf(row?.accountId),
          `the decision at ${shortId(instanceId)}'s turn's end`,
          async () => {
            await extraUsageTurn(instanceId);
            await rebalancer.turnEnded(instanceId);
          }
        )
      );
    },
    accountsChanged,
    personStopped,
    /**
     * The hub started: every stop nothing carried on while it was down, or
     * before it, is held ({@link holdStops}). A machine's register looks at
     * each hold on it (limit-moves.ts `takeUpMovesOn`).
     */
    start(): void {
      holdStops();
      plan();
    },
  };
};
