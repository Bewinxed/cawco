/**
 * The onboarding's sign-in: one agent signed in on one computer, with the
 * account picked for it, through the same flows Configure › Accounts signs
 * in by (accounts/flows.svelte.ts). The account is made by its first
 * sign-in, stands at `signIn` on the hub until it is done (so a reload takes
 * the same link or code up again), and is named by its email: nothing about
 * it is asked here.
 */
import {
  type Account,
  choiceKey,
  type ProviderChoice,
} from "@cawco/core/accounts";
import type { HarnessKind } from "@cawco/core/harness/kinds";
import { signsInApart, traitsOf } from "@cawco/core/harness/traits";
import { accountsWords } from "@cawco/core/words/accounts";
import { failureWords } from "#lib/platform/hub-read.js";
import type { DeviceFlow } from "../accounts/device.svelte";
import {
  codexFlow,
  codexKey,
  deviceFlow,
  dropFlow,
  flowKey,
  pasteFlow,
} from "../accounts/flows.svelte";
import { accountsOf, choicesOf, nextHue } from "../accounts/model.svelte";
import { SigninFlow } from "../accounts/signin.svelte";
import {
  accountsStore,
  createAccount,
  deleteAccount,
  patchAccount,
  sendAccountKey,
} from "../stores/accounts.svelte";

/** A Google Cloud project and location are asked for these: Configure › Accounts sets them up. */
const NEEDS_PLACE = new Set(["oauth-business", "agent-platform"]);

/** The ways `harness` signs in, the one most people hold first. */
export const waysOf = (harness: HarnessKind): ProviderChoice[] =>
  choicesOf().filter(
    (one) =>
      one.harnesses.includes(harness) &&
      !(one.agy !== undefined && NEEDS_PLACE.has(one.agy))
  );

/**
 * The way an agent signs in without asking which: its maker's plan, where
 * its accounts are one provider's (descriptor `soleProvider`) or it signs in
 * to a home of its own (core `signsInApart`), whose sign-in is listed before
 * its key. One that runs on any provider's account is asked.
 */
export const usualWay = (harness: HarnessKind): ProviderChoice | null => {
  const { soleProvider } = traitsOf(harness);
  const ways = waysOf(harness);
  if (soleProvider) {
    return ways.find((one) => one.provider === soleProvider) ?? null;
  }
  return signsInApart(harness)
    ? (ways.find((one) => one.signin !== "api-key") ?? null)
    : null;
};

/** An account's setup left at its sign-in on the hub: this one's, made before a reload. */
const leftBy = (way: ProviderChoice): Account | undefined =>
  accountsStore.accounts?.accounts.find(
    (one) =>
      one.setupStep === "signIn" &&
      choiceKey({ ...one, agy: one.agy?.method }) === choiceKey(way)
  );

export class SigningIn {
  readonly harness: HarnessKind;
  readonly machineId: string;
  readonly way: ProviderChoice;
  /** The key typed, for a way that takes one. */
  key = $state("");
  sending = $state(false);
  /** Why the key, or keeping the account, was refused. */
  refused = $state<string | null>(null);
  #keyDone = $state(false);
  #id = $state<string | null>(null);
  #making: Promise<string> | null = null;
  /** The link or code sign-in; none for a key. */
  readonly flow: SigninFlow | DeviceFlow | null;

  constructor(harness: HarnessKind, machineId: string, way: ProviderChoice) {
    this.harness = harness;
    this.machineId = machineId;
    this.way = way;
    this.#id = leftBy(way)?.id ?? null;
    const account = () => this.#account();
    const root = this.#root;
    if (way.signin === "paste-code") {
      this.flow = pasteFlow(
        flowKey(root, machineId),
        account,
        machineId,
        this.#id
      );
    } else if (way.signin === "device-code") {
      this.flow = signsInApart(harness)
        ? codexFlow(account, root, machineId)
        : deviceFlow(flowKey(root, machineId), account, machineId, this.#id);
    } else {
      this.flow = null;
    }
  }

  get #root(): string {
    return this.#id ?? `new:${choiceKey(this.way)}`;
  }

  /** The account's id, making it first: its first sign-in makes it. */
  #account(): Promise<string> {
    if (this.#id) {
      return Promise.resolve(this.#id);
    }
    const { agy, kind, provider } = this.way;
    this.#making ??= createAccount({
      provider,
      kind,
      hue: nextHue(accountsOf(provider)),
      setupStep: "signIn",
      ...(agy ? { agy: { method: agy } } : {}),
    }).then(
      ({ id }) => {
        this.#id = id;
        return id;
      },
      (error) => {
        this.#making = null;
        throw error;
      }
    );
    return this.#making;
  }

  /** The press that signs in: the provider's page in a new tab, or the code it asks for. */
  open(): Promise<void> {
    const { flow } = this;
    if (flow instanceof SigninFlow) {
      return flow.open();
    }
    return flow?.start() ?? Promise.resolve();
  }

  /** The key, sent to the computer; the hub keeps none. */
  async sendKey(): Promise<void> {
    const key = this.key.trim();
    if (this.sending || !key) {
      return;
    }
    this.sending = true;
    this.refused = null;
    try {
      const { machines } = await sendAccountKey(await this.#account(), key, [
        this.machineId,
      ]);
      const [answer] = machines;
      if (answer && "error" in answer) {
        this.refused = answer.error;
      } else if (answer?.result.state === "signed-in") {
        this.key = "";
        this.#keyDone = true;
      } else {
        this.refused = accountsWords.key.notTaken;
      }
    } catch (error) {
      this.refused = failureWords(error);
    } finally {
      this.sending = false;
    }
  }

  get problem(): string | null {
    return this.refused ?? this.flow?.problem ?? null;
  }

  get done(): boolean {
    return this.#keyDone || this.flow?.phase === "signed-in";
  }

  /** The provider's page is opening, or open, and approving it there is all it takes. */
  get approving(): boolean {
    const { flow } = this;
    if (flow instanceof SigninFlow) {
      return flow.waits || (flow.phase === "opening" && !flow.url);
    }
    return (
      flow !== null && (flow.waits || (flow.phase === "starting" && flow.here))
    );
  }

  /** A link, a code or a key is out, and its answer is still to come. */
  get live(): boolean {
    return this.sending || this.flow?.live === true;
  }

  /** Who it signed in as, where the sign-in or its account says; nobody for a key, whose account is named by its last letters. */
  get who(): string | null {
    if (!this.flow) {
      return null;
    }
    return (
      this.flow.email ??
      accountsStore.accounts?.accounts.find((one) => one.id === this.#id)
        ?.email ??
      null
    );
  }

  /** Signed in: the account's setup is over, so Configure offers nothing back. */
  async settle(): Promise<void> {
    const id = this.flow?.joined?.accountId ?? this.#id;
    if (id) {
      await patchAccount(id, { setupStep: null });
    }
    this.#dropFlow();
  }

  /** Put away for another way, or for good: the account no computer signed in goes with it. */
  async leave(): Promise<void> {
    const id = this.#id;
    this.#dropFlow();
    if (id && !this.done) {
      await deleteAccount(id);
    }
  }

  #dropFlow(): void {
    const { machineId } = this;
    for (const root of [`new:${choiceKey(this.way)}`, this.#id]) {
      if (root) {
        dropFlow(flowKey(root, machineId));
        dropFlow(codexKey(root, machineId));
      }
    }
  }
}
