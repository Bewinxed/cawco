/**
 * Which harnesses a person may pick for a machine: those a start can run on
 * there, by the rule the hub refuses a start by (core
 * accounts/harness-signins.ts `hasHarnessSignin`). Installed, and, for a
 * harness each account signs in itself (descriptor `homeLogin` "none"), an
 * account signed in for it there. Every place a harness is picked for a
 * machine reads it here.
 */

import { choiceKey } from "@cawco/core/accounts";
import {
  type HarnessSigninFacts,
  hasAccountSignin,
  hasHarnessSignin,
} from "@cawco/core/accounts/harness-signins";
import {
  descriptorOf,
  HARNESSES,
  type HarnessKind,
  harnessName,
} from "@cawco/core/harness/kinds";
import { signsInItself, traitsOf } from "@cawco/core/harness/traits";
import type { AgentRow } from "@cawco/core/protocol";
import type { StartFix } from "@cawco/core/start-fix";
import { accountsWords } from "@cawco/core/words/accounts";
import { configurePage } from "@cawco/core/words/configure";
import { spawnWords } from "@cawco/core/words/spawn";
import { accountsStore } from "./stores/accounts.svelte";

type OfferMachine = Pick<AgentRow, "harnesses" | "machineId">;

/** The harnesses installed on `machine`, in {@link HARNESSES} order. */
export const installedOn = (
  machine: OfferMachine | null | undefined
): HarnessKind[] =>
  HARNESSES.filter((kind) =>
    machine?.harnesses?.some(
      (entry) => entry.harness === kind && entry.installed
    )
  );

/** The hub's accounts as the sign-in rules read them; null until they are read. */
const signinFacts = (): HarnessSigninFacts | null => {
  const view = accountsStore.accounts;
  const choices = accountsStore.accountProviders;
  return view && choices
    ? {
        accounts: view.accounts,
        apart: { codex: view.codexSignins },
        choices,
        signins: view.signins,
      }
    : null;
};

/**
 * Whether `machineId` holds a sign-in a start of `harness` can run on. Until
 * the hub's accounts are read it does: the hub's own refusal of a start
 * says so then, and a picker that opened before the read never drops the
 * person's harness for it.
 */
export const signedInOn = (
  harness: HarnessKind,
  machineId: string
): boolean => {
  const facts = signinFacts();
  return !facts || hasHarnessSignin(harness, machineId, facts);
};

/**
 * Whether `harness` is known to be signed out wherever `machines` have it:
 * no account signed in for it, and the machine's own login, where the
 * harness has one, reported signed out. A machine that hasn't said, or can't
 * read its login, claims nothing; nor does anything until the hub's accounts
 * are read.
 */
export const signedOutOn = (
  harness: HarnessKind,
  machines: readonly OfferMachine[]
): boolean => {
  const facts = signinFacts();
  const holding = machines.filter((one) => installedOn(one).includes(harness));
  return (
    facts !== null &&
    holding.length > 0 &&
    holding.every(
      ({ harnesses, machineId }) =>
        !hasAccountSignin(harness, machineId, facts) &&
        (signsInItself(harness) ||
          harnesses?.find((one) => one.harness === harness)?.auth ===
            "unauthenticated")
    )
  );
};

/** Whether `harness` runs on `machineId` on a store of its own there, with no CawCo account signed in for it: the hub names no model for a start on one (hub start-models.ts), so its form does. */
export const runsOnOwnStore = (
  harness: HarnessKind,
  machineId: string
): boolean => {
  const facts = signinFacts();
  return (
    facts !== null &&
    !signsInItself(harness) &&
    !hasAccountSignin(harness, machineId, facts)
  );
};

/**
 * Whether `model` runs on `harness` with nobody signed in to it: a harness
 * that lists models of a provider of its own name has a keyless tier there
 * (OpenCode's `opencode/…`; hub server.ts `cawFreeWay` holds the same of a
 * project's Caw).
 */
export const runsKeyless = (harness: HarnessKind, model: string): boolean =>
  model.startsWith(`${harness}/`);

/** What a form that starts on `machine` reads of its harnesses. */
export interface MachineHarnesses {
  installed: HarnessKind[];
  machineName: string;
  /** Of `installed`, those known to be signed out there ({@link signedOutOn}). */
  unsigned: HarnessKind[];
}

/**
 * `machine`'s harnesses as a form that starts there reads them; every one,
 * with no machine picked. One the machine has not reported yet (its agent
 * reports each as it finds it) is not claimed missing: the hub says that it
 * is still checking.
 */
export const harnessesAt = (
  machine: OfferMachine | null | undefined,
  machineName: string
): MachineHarnesses => {
  const installed = HARNESSES.filter(
    (kind) =>
      machine?.harnesses?.find((one) => one.harness === kind)?.installed ?? true
  );
  return {
    installed,
    machineName,
    unsigned: machine
      ? installed.filter((kind) => signedOutOn(kind, [machine]))
      : [],
  };
};

/**
 * Why `harness` can't start there, as its place in the model list says it,
 * and which of the two it is; null when it can. The form holds Start by it
 * and the list draws it, so the two never disagree.
 */
export const harnessOff = (
  harness: HarnessKind,
  {
    installed,
    machineName,
    unsigned,
  }: Omit<MachineHarnesses, "unsigned"> & { unsigned: readonly HarnessKind[] }
): { kind: "missing" | "signed-out"; words: string } | null => {
  if (!installed.includes(harness)) {
    return {
      kind: "missing",
      words: spawnWords.model.harnessNotOn(harnessName(harness), machineName),
    };
  }
  return unsigned.includes(harness)
    ? {
        kind: "signed-out",
        words: accountsWords.problem.missingOn(machineName, 0),
      }
    : null;
};

/** What a harness picker shows for `machine`: the harnesses a start can run on, and those installed with no account signed in for them. */
export const harnessOffer = (
  machine: OfferMachine | null | undefined
): { offered: HarnessKind[]; unsigned: HarnessKind[] } => {
  const installed = installedOn(machine);
  const unsigned = machine
    ? installed.filter((kind) => !signedInOn(kind, machine.machineId))
    : [];
  return {
    offered: installed.filter((kind) => !unsigned.includes(kind)),
    unsigned,
  };
};

/** The harnesses a start can run on on any of `machines`, in {@link HARNESSES} order. */
export const offeredOnAny = (
  machines: readonly OfferMachine[]
): HarnessKind[] =>
  HARNESSES.filter((kind) =>
    machines.some((machine) => harnessOffer(machine).offered.includes(kind))
  );

/**
 * Where `harness` is signed in: the one account it can run on, or, with
 * none yet, a new account's setup on that provider's row. A harness that
 * runs on several providers' accounts, or has several accounts, starts from
 * the page that lists them.
 */
const signInHref = (harness: HarnessKind): string => {
  const provider = traitsOf(harness).soleProvider;
  const own = (accountsStore.accounts?.accounts ?? []).filter(
    (one) => one.provider === provider
  );
  const [first] = own;
  if (!first) {
    const row = accountsStore.accountProviders?.find(
      (one) => one.provider === provider
    );
    return row
      ? `/config/accounts/new?choice=${encodeURIComponent(choiceKey(row))}`
      : "/config/accounts/new";
  }
  if (own.length > 1) {
    return "/config/accounts";
  }
  const id = encodeURIComponent(first.id);
  return first.setupStep
    ? `/config/accounts/new?account=${id}`
    : `/config/accounts/${id}`;
};

/**
 * Where a refused start of `harness` on `machine` (its name) is put right,
 * and what its link says: New Session's notice and a project's page read it
 * alike.
 */
export const startFixWay = (
  fix: StartFix,
  harness: HarnessKind,
  machine: string
): { href: string; label: string } => {
  switch (fix) {
    case "sign-in":
      return {
        label: accountsWords.setup.signInOn(machine),
        href: signInHref(harness),
      };
    case "cli-tools":
      return {
        label: spawnWords.form.open(configurePage(fix)),
        href: `/config/cli-tools#tool-${descriptorOf(harness).tool}`,
      };
    case "accounts":
      return {
        label: spawnWords.form.open(configurePage(fix)),
        href: "/config/accounts",
      };
    default:
      return fix satisfies never;
  }
};
