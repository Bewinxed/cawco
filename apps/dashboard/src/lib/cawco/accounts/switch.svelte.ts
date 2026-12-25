/**
 * Moving a session to another account from its menu: which accounts it can
 * move to, and the move in flight. A session can move to an account of its
 * own provider that is signed in on its machine, running or not: the account
 * is the session's, and its next launch runs on it. The hub moves it whole,
 * now if it is at rest, else at its next turn boundary, or once its machine
 * is connected again; until its row names the
 * new account, the row's dot shows the account it is moving to and the menu
 * says so.
 */
import {
  type Account,
  type AccountProvider,
  moveBar,
} from "@cawco/core/accounts";
import { accountsWords } from "@cawco/core/words/accounts";
import { chatgptPlanWords } from "@cawco/core/words/chatgpt-plan";
import { type MoveWait, owedMoveWords } from "@cawco/core/words/owed-moves";
import { SvelteMap } from "svelte/reactivity";
import { failureWords } from "#lib/platform/hub-read.js";
import type { BoardRow } from "../links";
import { modelLabel } from "../models.svelte";
import { faultOn, pendingOn } from "../session-acts.svelte";
import { accountsStore } from "../stores/accounts.svelte";
import { boardStore, machineConnected } from "../stores/board.svelte";
import { moveInstanceAccount } from "../stores/row-acts.svelte";
import { accountsOf, nameOf, signinState } from "./model.svelte";

/** Session id → the account it is moving to. */
/**
 * What the account switch reads of the session it stands on: a row of the
 * hub's, or a stored transcript whose resume names an account (dashboard
 * client `ResumePlan`), which is no row yet.
 */
export type AccountHolder = Pick<
  BoardRow,
  "accountId" | "id" | "machineId" | "owedMove"
> &
  Partial<Pick<BoardRow, "harness">>;

const moving = new SvelteMap<string, string>();

/**
 * The account a session bills, as the hub keeps it. A session with none on
 * record bills no provider the hub knows, so it is offered no move.
 */
const accountOfSession = (instance: AccountHolder): Account | undefined =>
  accountsStore.accounts?.accounts.find((one) => one.id === instance.accountId);

/**
 * The accounts a session can run on, in fill-first order: its provider's,
 * signed in on its machine, that its conversation can go on on (core
 * `moveBar`). `of` names the provider for a holder on no
 * account (a stored transcript whose sign-in is no account of CawCo's).
 */
export function signedInHere(
  instance: AccountHolder,
  of?: AccountProvider
): Account[] {
  const on = accountOfSession(instance);
  const provider = on?.provider ?? of;
  if (!provider) {
    return [];
  }
  const signins = accountsStore.accounts?.signins ?? [];
  return accountsOf(provider).filter(
    (one) =>
      signinState(signins, one.id, instance.machineId) === "signed-in" &&
      !(on && moveBar(on, one))
  );
}

/** {@link signedInHere}, for the menu: empty unless there is a choice (two or more). */
export function switchable(instance: AccountHolder): Account[] {
  const eligible = signedInHere(instance);
  return eligible.length > 1 ? eligible : [];
}

/**
 * The account a session is moving to, until its row names that account: the
 * move this tab is asking for, else the one the hub keeps for its next
 * launch (its row's `owedMove`), which a reload reads the same.
 */
export function movingTo(instance: AccountHolder): string | undefined {
  const target = moving.get(instance.id) ?? instance.owedMove?.accountId;
  return target && target !== instance.accountId ? target : undefined;
}

/** Whether this tab's ask for a move is on its way to the hub: no other pick goes meanwhile. */
export const asking = (instance: AccountHolder): boolean =>
  moving.has(instance.id);

/** The account a session's row draws: the one it is moving to, else its own. */
export const shownAccount = (instance: AccountHolder): string | null =>
  movingTo(instance) ?? instance.accountId ?? null;

/**
 * What the move a session is making waits on (its row's `owedMove.waits`,
 * the hub's, never guessed: a session stopped at its limit has no turn to
 * end), or its machine away, as its conversation is copied there: core
 * words/owed-moves.ts `MoveWait`. A move with nothing to wait on goes now.
 */
function waitOf(instance: AccountHolder): MoveWait {
  if (!machineConnected(instance.machineId)) {
    const host =
      boardStore.machines.find((one) => one.machineId === instance.machineId)
        ?.hostname || instance.machineId;
    return { kind: "machine", host };
  }
  switch (instance.owedMove?.waits) {
    case "turn":
      return { kind: "turn" };
    case "work":
      return { kind: "work" };
    case "machine":
    case undefined:
      return { kind: "now" };
  }
}

/** The model picked to go with a session's move, by name; undefined when none rides it. */
function pickedWith(instance: AccountHolder): string | undefined {
  const picked = instance.owedMove?.model;
  return picked === undefined
    ? undefined
    : modelLabel(picked, instance.harness ?? undefined);
}

/**
 * When the move a session is making takes effect, in its rows' words, or
 * undefined when it makes none: the hub moves a session at rest (asleep,
 * stopped, stopped at its limit, or running between turns) at once; one
 * mid-turn at the turn's end; one whose background work keeps its process
 * when that work ends; one whose machine is away once that machine is
 * connected again. A model picked meanwhile is named with it: it goes
 * with the move ({@link pickedWith}).
 */
export function movingWords(instance: AccountHolder): string | undefined {
  const target = movingTo(instance);
  if (target === undefined) {
    return;
  }
  const account = accountsStore.accounts?.accounts.find(
    (one) => one.id === target
  );
  return owedMoveWords.moving(
    account ? nameOf(account) : "another account",
    pickedWith(instance),
    waitOf(instance)
  );
}

/**
 * A model picked to go with a relaunch the session owes on the account it
 * already names (one a model crossing providers asked), in its menu's
 * words; undefined when no such pick waits. A pick riding a move to
 * another account is said by that move ({@link movingWords}).
 */
export function pickWords(instance: AccountHolder): string | undefined {
  const picked = pickedWith(instance);
  return picked === undefined || movingTo(instance) !== undefined
    ? undefined
    : owedMoveWords.runs(picked, waitOf(instance));
}

/**
 * A session's move that was shown waiting and didn't happen, in the hub's
 * words (its row's `moveRefused`: the account it stays on, the one it wasn't
 * moved to, and why). Its stop at its account's limit is no fault
 * ({@link stopWords}).
 */
export function accountFault(instance: BoardRow): string | undefined {
  return movingTo(instance) === undefined
    ? (instance.moveRefused ?? undefined)
    : undefined;
}

/**
 * A session stopped at its account's limit: what happened and when it carries on, in the hub's words
 * (its row's `stalled`); with no other account signed in on its machine,
 * then the way out (with one, the account picker above it is the way). One
 * that signing in another account doesn't free (its `stays`) only waits. A ChatGPT
 * session's way out is its offer (core `StallOffer`), said here unless the
 * caller draws it beside the words (`offerDrawn`). Undefined while it runs, or
 * while a move it was given is on its way (that move says itself).
 */
export function stopWords(
  instance: BoardRow,
  offerDrawn = false
): string | undefined {
  const { stalled } = instance;
  if (!stalled || movingTo(instance) !== undefined) {
    return;
  }
  // It goes on no other ChatGPT plan by itself: the person continues it.
  if (stalled.offer) {
    const way = stalled.offer.key
      ? chatgptPlanWords.way
      : chatgptPlanWords.wayNoKey;
    return offerDrawn ? `${stalled.words}.` : `${stalled.words}. ${way}.`;
  }
  // With another account here the picker right above says the way out;
  // with none, the line names the one there is, if there is one.
  return stalled.stays || switchable(instance).length > 0
    ? `${stalled.words}.`
    : `${stalled.words}. Sign in another account on its machine to move it now.`;
}

/**
 * Asks the hub to move the session, whatever its state. Its rows say so
 * until they name the new account ({@link movingWords}). Asking for the
 * account it runs on while it owes a move calls that move off; asking
 * again for the one it waits to reach until its background work ends moves
 * it now, that work ending (hub limit-moves.ts `moveByHand`). A refusal
 * stays on its rows, in the hub's words, with Try again.
 */
export async function moveTo(
  instance: AccountHolder,
  accountId: string
): Promise<void> {
  const owed = instance.owedMove?.accountId;
  if (
    asking(instance) ||
    (accountId === owed && instance.owedMove?.waits !== "work") ||
    (accountId === instance.accountId && owed === undefined)
  ) {
    return;
  }
  moving.set(instance.id, accountId);
  try {
    const runsOn = accountsStore.accounts?.accounts.find(
      (one) => one.id === instance.accountId
    );
    await moveInstanceAccount(
      instance.id,
      accountId,
      runsOn ? nameOf(runsOn) : accountsWords.itsAccount
    );
  } catch (error) {
    moving.delete(instance.id);
    faultOn(instance.id, {
      reason: failureWords(error),
      again: () => moveTo(instance, accountId),
    });
  }
}

/** The words each session's rows were given for its move, by session. */
const said = new Map<string, string>();

/**
 * This tab's asks the hub has answered, gone: the row names the account,
 * or the hub keeps the move for it (`owedMove`), or it ran on that account
 * all along (a move called off).
 */
function settleAsks(): void {
  for (const [id, target] of moving) {
    const row = boardStore.instances.find((one) => one.id === id);
    if (
      !row ||
      row.accountId === target ||
      row.owedMove?.accountId === target
    ) {
      moving.delete(id);
    }
  }
}

/** Each session's rows say the move it is making ({@link movingWords}), and stop once it makes none. */
function sayMoves(): void {
  const now = new Map<string, string>();
  for (const row of boardStore.instances) {
    const words = movingWords(row);
    if (words) {
      now.set(row.id, words);
    }
  }
  for (const [id, words] of now) {
    if (said.get(id) !== words) {
      pendingOn(id, words);
      said.set(id, words);
    }
  }
  for (const id of [...said.keys()]) {
    if (!now.has(id)) {
      pendingOn(id, undefined);
      said.delete(id);
    }
  }
}

/**
 * The moves, followed: an ask settled as its move lands, and each row's move
 * said on the row as it goes. The app starts it once (start.ts `startApp`);
 * importing this module starts nothing, and until the start no move is said
 * and no ask settled. Returns its stop.
 */
export const startSwitch = (): (() => void) =>
  $effect.root(() => {
    $effect(() => {
      settleAsks();
      sayMoves();
    });
  });
