/**
 * Configure → Accounts, as data: the providers the fleet knows, what an
 * account is called and drawn in, where it is signed in and what is wrong
 * with that, how a provider's routing reads in a line, and which accounts the
 * rail counts as faults. Everything here is derived from what `/api/accounts`
 * and `/api/accounts/providers` answered (`accountsStore.accounts`,
 * `accountsStore.accountProviders`) and the fleet's machines.
 */
import {
  ACCOUNT_RULES,
  type Account,
  type AccountAccess,
  type AccountCredit,
  type AccountProvider,
  type AccountSignin,
  AT_LIMIT_PROVIDERS,
  accountNameAmong,
  CHATGPT_PROVIDER,
  CLAUDE_PROVIDER,
  LIMITED_PROVIDERS,
  type NameableAccount,
  type ProviderChoice,
  type ProviderRouting,
  type RebalanceNotice,
  type SigninState,
} from "@cawco/core/accounts";
import type { AccountHue, PlacementStrategy } from "@cawco/core/accounts/kinds";
import {
  HARNESSES,
  type HarnessKind,
  harnessName,
} from "@cawco/core/harness/kinds";
import { signsInApart } from "@cawco/core/harness/traits";
import { machineLabel } from "@cawco/core/machine-names";
import { keyTail } from "@cawco/core/short-id";
import { sinceWords } from "@cawco/core/words/account-lines";
import { accountsWords as words } from "@cawco/core/words/accounts";
import { spawnWords } from "@cawco/core/words/spawn";
import { accountsStore } from "../stores/accounts.svelte";
import { boardStore } from "../stores/board.svelte";

/** The colours an account can take, in the order the swatches offer them. */
const SWATCHES: readonly AccountHue[] = words.swatches.map(
  (swatch) => swatch.hue
);

/** A new account's colour: the first swatch none of its provider's accounts wears. */
export const nextHue = (accounts: Account[]): AccountHue =>
  SWATCHES.find((hue) => !accounts.some((one) => one.hue === hue)) ??
  SWATCHES[accounts.length % SWATCHES.length];

const ELLIPSIS = /^…/u;

/**
 * The name it goes by beside the fleet's other accounts (core
 * `accountNameAmong`): its nickname, else its email, with its organization
 * after it when another account of its provider signs in as that email; a
 * key with no nickname goes by its last four characters (its identity's
 * email is `…a1b2`).
 */
export const nameOf = (
  account: NameableAccount & Partial<Pick<Account, "kind">>
): string => {
  if (account.kind === "api_key" && !account.label && account.email) {
    return words.keyTail(keyTail(account.email.replace(ELLIPSIS, "")));
  }
  return accountNameAmong(account, accountsStore.accounts?.accounts ?? []);
};

// ── Providers ───────────────────────────────────────────────────────────

/** The picker's rows, as the hub serves them; empty until read. */
export const choicesOf = (): ProviderChoice[] =>
  accountsStore.accountProviders ?? [];

/** A provider row as the picker names it: "OpenRouter API key", "Anthropic Console". */
export function choiceLabel(choice: ProviderChoice): string {
  if (choice.provider === CLAUDE_PROVIDER) {
    return choice.kind === "console" ? words.anthropicConsole : words.claude;
  }
  return choice.name;
}

/** What a provider is called: its first picker row's name ("Claude" for Anthropic). */
export const providerName = (provider: AccountProvider): string =>
  choicesOf().find((one) => one.provider === provider)?.name ??
  (provider === CLAUDE_PROVIDER ? words.claude : provider);

/** The harnesses that use an account of a provider. */
function providerHarnesses(provider: AccountProvider): HarnessKind[] {
  if (provider === CLAUDE_PROVIDER) {
    return ["claude"];
  }
  return [
    ...new Set(
      choicesOf()
        .filter((one) => one.provider === provider)
        .flatMap((one) => one.harnesses)
    ),
  ];
}

/** Whether CawCo reads the provider's limits: its accounts' reserves and every strategy apply. */
export const providerLimits = (provider: AccountProvider): boolean =>
  LIMITED_PROVIDERS.includes(provider);

/** Whether CawCo carries the provider's sessions at a limit (core `AT_LIMIT_PROVIDERS`): its routing has an At the limit step. */
export const providerAtLimit = (provider: AccountProvider): boolean =>
  AT_LIMIT_PROVIDERS.includes(provider);

/** "Claude Code", "OpenCode and pi": the harnesses that use a provider's accounts. */
export const harnessWords = (provider: AccountProvider): string =>
  words.harnessList(
    HARNESSES.filter((harness) =>
      providerHarnesses(provider).includes(harness)
    ).map((harness) => harnessName(harness))
  );

// ── Machines ────────────────────────────────────────────────────────────

/** The machines that run any of a provider's harnesses: those an account of it signs in on. */
export function machinesFor(provider: AccountProvider) {
  const harnesses = providerHarnesses(provider);
  return boardStore.machines.filter((machine) =>
    machine.harnesses?.some((entry) =>
      harnesses.some((kind) => kind === entry.harness)
    )
  );
}

export type AccountMachine = ReturnType<typeof machinesFor>[number];

/** The provider's harnesses `machine` runs, in the fleet's order. */
export const harnessesOn = (
  machine: AccountMachine,
  provider: AccountProvider
): HarnessKind[] =>
  HARNESSES.filter(
    (harness) =>
      providerHarnesses(provider).includes(harness) &&
      (machine.harnesses?.some((entry) => entry.harness === harness) ?? false)
  );

/** Where a ChatGPT account is signed in for Codex: its Codex home on the machine. */
export const codexState = (
  accountId: string,
  machineId: string
): SigninState =>
  accountsStore.accounts?.codexSignins.some(
    (one) => one.accountId === accountId && one.machineId === machineId
  )
    ? "signed-in"
    : "signed-out";

/**
 * How many Codex sessions a Codex sign-out of the account on the machine
 * waits for, while it waits (hub limit-moves.ts `signOutCodex`); null when
 * none waits.
 */
export const codexLeaving = (
  accountId: string,
  machineId: string
): number | null =>
  accountsStore.accounts?.codexLeaving.find(
    (one) => one.accountId === accountId && one.machineId === machineId
  )?.sessions ?? null;

export const machineName = (machine: AccountMachine): string =>
  machineLabel(machine.hostname);

/** A machine that can take a sign-in now: its daemon is connected. */
export const machineOnline = (machine: AccountMachine): boolean =>
  machine.status === "online";

// ── Accounts ────────────────────────────────────────────────────────────

/** The hub's accounts (one provider's, given one), in fill-first order; empty until read. */
export const accountsOf = (provider?: AccountProvider): Account[] =>
  (accountsStore.accounts?.accounts ?? [])
    .filter((one) => provider === undefined || one.provider === provider)
    .sort((a, b) => a.order - b.order);

/** One provider's accounts, as the list groups them. */
interface ProviderGroup {
  accounts: Account[];
  name: string;
  provider: AccountProvider;
}

/**
 * Each provider that has an account, in the picker's order; a provider no
 * connected machine knows any more (its machines are offline) after them.
 */
export function groupsOf(): ProviderGroup[] {
  const accounts = accountsOf();
  const known = [...new Set(choicesOf().map((one) => one.provider))];
  const rest = [...new Set(accounts.map((one) => one.provider))]
    .filter((provider) => !known.includes(provider))
    .sort();
  return [...known, ...rest].flatMap((provider) => {
    const mine = accounts.filter((one) => one.provider === provider);
    return mine.length > 0
      ? [{ provider, name: providerName(provider), accounts: mine }]
      : [];
  });
}

/**
 * When the hub last wrote an account-wide refusal of the account on one of
 * its machines (the newest such sign-in's `checkedAt`, epoch ms), or null
 * when none holds it out: what the hub's check (Check again) can bring back.
 * A refusal written again reads a newer time.
 */
function refusedAccountWideAt(account: Account): number | null {
  const times = (accountsStore.accounts?.signins ?? [])
    .filter(
      (one) =>
        one.accountId === account.id &&
        one.state === "signed-out" &&
        one.refusalReach === "account"
    )
    .map((one) => one.checkedAt);
  return times.length > 0 ? Math.max(...times) : null;
}

/** A provider's refusal of the account the hub keeps (hub account-marks.ts): for want of credit, or the use of one model. */
type AccountMark =
  | { kind: "credit"; mark: AccountCredit }
  | { kind: "access"; mark: AccountAccess };

/**
 * The newest mark of a provider refusing the account, for want of credit
 * or the use of a model (hub account-marks.ts), or none: a model the hub
 * picks keeps off it until a turn on that provider or model is answered,
 * it signs in again, or Check again acknowledges a top-up or the model
 * enabled.
 */
function markOf(account: Account): AccountMark | null {
  const marks: AccountMark[] = [
    ...(accountsStore.accounts?.credit ?? []).map((mark) => ({
      kind: "credit" as const,
      mark,
    })),
    ...(accountsStore.accounts?.access ?? []).map((mark) => ({
      kind: "access" as const,
      mark,
    })),
  ].filter((one) => one.mark.accountId === account.id);
  return marks.reduce<AccountMark | null>(
    (newest, one) =>
      newest && newest.mark.since >= one.mark.since ? newest : one,
    null
  );
}

/**
 * What Check again under the account's row answers, as the moment it was
 * written, or null when nothing does: an account-wide refusal it checks
 * again ({@link refusedAccountWideAt}), or a credit or access mark it
 * acknowledges a top-up or the model enabled of ({@link markOf}). A newer
 * one reads a newer time.
 */
export function checkableAt(account: Account): number | null {
  const refused = refusedAccountWideAt(account);
  const marked = markOf(account)?.mark.since ?? null;
  if (refused === null || marked === null) {
    return refused ?? marked;
  }
  return Math.max(refused, marked);
}

/** Where the account stands on a machine; signed out when the hub has no row. */
export function signinState(
  signins: AccountSignin[],
  accountId: string,
  machineId: string
): SigninState {
  return (
    signins.find(
      (one) => one.accountId === accountId && one.machineId === machineId
    )?.state ?? "signed-out"
  );
}

/**
 * What is wrong with an account, in its row's one line, or null: a machine
 * signed it in as somebody else, it is signed in nowhere (with Claude
 * Code's words when the hub signed it out on a refusal), or an online
 * machine that runs its harnesses doesn't have it. An offline machine is
 * not a problem.
 */
/**
 * Whether each of an account's sign-ins on a machine is made: its own,
 * where the machine runs a harness that reads it, and, for a ChatGPT
 * account where it runs Codex, Codex's own.
 */
function signinsOn(account: Account, machine: AccountMachine): boolean[] {
  const harnesses = harnessesOn(machine, account.provider);
  const codex =
    account.provider === CHATGPT_PROVIDER && harnesses.some(signsInApart);
  const own = harnesses.some((one) => !(codex && signsInApart(one)));
  return [
    ...(own
      ? [
          signinState(
            accountsStore.accounts?.signins ?? [],
            account.id,
            machine.machineId
          ) === "signed-in",
        ]
      : []),
    ...(codex
      ? [codexState(account.id, machine.machineId) === "signed-in"]
      : []),
  ];
}

export function problemOf(account: Account): string | null {
  const signins = (accountsStore.accounts?.signins ?? []).filter(
    (one) => one.accountId === account.id
  );
  const online = machinesFor(account.provider).filter(machineOnline);
  const someoneElse = online.find(
    (machine) =>
      signinState(signins, account.id, machine.machineId) === "mismatch"
  );
  if (someoneElse) {
    return words.problem.someoneElse(machineName(someoneElse));
  }
  const codex = (accountsStore.accounts?.codexSignins ?? []).some(
    (one) => one.accountId === account.id
  );
  if (!(codex || signins.some((one) => one.state === "signed-in"))) {
    // Signed out by the hub on a refusal: its words say why.
    const refused = signins.find((one) => one.reason)?.reason;
    return refused ?? words.problem.nowhere;
  }
  const marked = markOf(account);
  if (marked?.kind === "credit") {
    return spawnWords.startModel.creditProblem(
      marked.mark.provider,
      sinceWords(marked.mark.since, Date.now())
    );
  }
  if (marked?.kind === "access") {
    return spawnWords.startModel.accessProblem(
      spawnWords.startModel.notEnabled(
        marked.mark.model,
        nameOf(account),
        sinceWords(marked.mark.since, Date.now())
      ),
      marked.mark.model
    );
  }
  const missing = online.filter((machine) =>
    signinsOn(account, machine).some((signedIn) => !signedIn)
  );
  if (missing.length === 0) {
    return null;
  }
  return words.problem.missingOn(machineName(missing[0]), missing.length - 1);
}

/**
 * A machine's own login moved into CawCo: the account it went into, the
 * store and machine it came from and when, and whether a machine that runs
 * the account's harnesses still lacks it. Its notice id is acknowledged on
 * the hub once.
 */
export interface MovedLogin {
  account: Account;
  at: number;
  /** "from OpenCode on gauntlet". */
  from: string;
  id: string;
  /** Online machines that could use it and aren't signed in to it yet. */
  missing: number;
  /** What it is called in the notice: a key leads with its provider ("Anthropic key ••••4DEY"). */
  name: string;
}

/**
 * An account's name where nothing around it says what it is: a key with no
 * nickname goes by four characters, so its provider and "key" lead.
 */
const namedForNotice = (account: Account): string =>
  account.kind === "api_key" && !account.label
    ? `${account.provider === CLAUDE_PROVIDER ? "Anthropic" : providerName(account.provider)} key ${nameOf(account)}`
    : nameOf(account);

/** Every move whose notice nobody has acknowledged, newest first. */
export function movedLogins(seen: ReadonlySet<string>): MovedLogin[] {
  const view = accountsStore.accounts;
  if (!view) {
    return [];
  }
  return view.signins
    .flatMap((signin) => {
      const account = view.accounts.find((one) => one.id === signin.accountId);
      const from = boardStore.machines.find(
        (one) => one.machineId === signin.machineId
      );
      if (!(account && signin.movedAt !== null && signin.movedFrom && from)) {
        return [];
      }
      const id = `moved-login:${account.id}:${signin.machineId}:${signin.movedAt}`;
      if (seen.has(id)) {
        return [];
      }
      return [
        {
          account,
          at: signin.movedAt,
          from: `from ${harnessName(signin.movedFrom)} on ${machineLabel(from.hostname)}`,
          id,
          missing: machinesFor(account.provider).filter(
            (machine) =>
              machineOnline(machine) &&
              signinState(view.signins, account.id, machine.machineId) !==
                "signed-in"
          ).length,
          name: namedForNotice(account),
        },
      ];
    })
    .sort((a, b) => b.at - a.at);
}

/** What adding an account set moving, nobody has acknowledged yet, newest first. */
export const rebalancesUnseen = (
  seen: ReadonlySet<string>
): RebalanceNotice[] =>
  (accountsStore.accounts?.rebalances ?? []).filter((one) => !seen.has(one.id));

/**
 * An account the rail counts as a fault: one a machine signed in as
 * somebody else, or one signed in nowhere. One whose setup is unfinished is
 * neither yet: its row says where the setup was left.
 */
function faulted(account: Account, signins: AccountSignin[]): boolean {
  if (account.setupStep) {
    return false;
  }
  const mine = signins.filter((one) => one.accountId === account.id);
  return (
    mine.some((one) => one.state === "mismatch") ||
    !mine.some((one) => one.state === "signed-in")
  );
}

/** The accounts the Accounts rail entry flags. */
export function accountFaults(): number {
  const view = accountsStore.accounts;
  return view
    ? view.accounts.filter((account) => faulted(account, view.signins)).length
    : 0;
}

// ── Routing ─────────────────────────────────────────────────────────────

/** A provider's routing as the hub holds it (its defaults until saved). */
export const routingOf = (provider: AccountProvider): ProviderRouting | null =>
  accountsStore.accounts?.routing.find((one) => one.provider === provider) ??
  null;

/** A strategy, as the picker draws it and its figure plays it. */
export interface Strategy {
  board: "pinned" | "fill" | "spread" | "soonest";
  id: PlacementStrategy;
  label: string;
  line: string;
}

/** The figure each strategy plays. */
const BOARDS: Record<PlacementStrategy, Strategy["board"]> = {
  pinned: "pinned",
  "fill-first": "fill",
  spread: "spread",
  "soonest-reset": "soonest",
};

/** The strategies, in the picker's order, as core's words name them. */
export const STRATEGIES: readonly Strategy[] = words.strategies.map(
  (strategy) => ({ ...strategy, board: BOARDS[strategy.id] })
);

export const strategyLabel = (id: PlacementStrategy): string =>
  STRATEGIES.find((one) => one.id === id)?.label ?? id;

/** The account a pinned choice names: its own, else the first in order. */
export function pinnedOf(
  accounts: Account[],
  pinnedAccountId: string | undefined
): Account | undefined {
  return (
    accounts.find((one) => one.id === pinnedAccountId) ??
    [...accounts].sort((a, b) => a.order - b.order)[0]
  );
}

/** "Pinned to you@gmail.com" or "Soonest reset". */
function choiceLine(
  accounts: Account[],
  choice: ProviderRouting["yours"]
): string {
  const label = strategyLabel(choice.strategy);
  if (choice.strategy !== "pinned") {
    return label;
  }
  const pinned = pinnedOf(accounts, choice.pinnedAccountId);
  return pinned ? words.routingEditor.pinnedTo(label, nameOf(pinned)) : label;
}

/** "You: Pinned to you@gmail.com · Delegates: Soonest reset". */
export const routingLine = (
  accounts: Account[],
  routing: Pick<ProviderRouting, "yours" | "delegates">
): string =>
  words.routingEditor.line(
    choiceLine(accounts, routing.yours),
    choiceLine(accounts, routing.delegates)
  );

/** The terms that cover moving a conversation between subscriptions. */
export const TERMS_URL = ACCOUNT_RULES.termsUrl;
