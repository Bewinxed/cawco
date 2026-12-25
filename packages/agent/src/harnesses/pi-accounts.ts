/**
 * pi sessions on CawCo accounts. A session on an account runs on a runtime
 * whose credential store is composite: each provider the account opens
 * (core `providersOpenedBy`: an OpenCode Go key, Go's and Zen's) reads the
 * account's one credential (`~/.cawco/accounts/<id>/credential.json`, the
 * agent's), every other provider the machine's own `~/.pi/agent/auth.json`,
 * so a session on an account still sees the proxy and key models it always
 * did. pi's `ModelRuntime.create({ credentials })` takes the store
 * (dist/core/model-runtime.d.ts: `credentials?: CredentialStore`).
 *
 * pi never writes the account's credential: when pi wants it refreshed (its
 * `getAuth` refreshes under `modify` within five minutes of expiry), the
 * store asks the agent to refresh it (`POST /accounts/<id>/fresh` on the
 * agent's local gateway) and reads it again. The agent alone refreshes it,
 * through pi-ai's own refresh.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { providersOpenedBy } from "@cawco/core/accounts";
import { readWithin } from "@cawco/core/bounded";
import { isRecord } from "@cawco/core/is-record";
import {
  accountCredentialPath,
  credentialAccountIds,
} from "@cawco/core/paths/claude";
import { mcpGatewayPort } from "@cawco/core/ports";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { configurePage } from "@cawco/core/words/configure";
import type {
  AuthOperationOptions,
  Credential,
  CredentialInfo,
  CredentialStore,
} from "@earendil-works/pi-ai";
import { getAgentDir, ModelRuntime } from "@earendil-works/pi-coding-agent";
import { z } from "zod";
import { CredentialSchema } from "../provider-accounts";

/** The machine's own pi auth file, where pi itself reads it. */
const machineAuthPath = (): string => join(getAgentDir(), "auth.json");

/**
 * pi's own file-backed store class. pi 1.11.0 exports no constructor for it
 * (its package `exports` name `.` and its RPC entry alone); the runtime pi
 * builds with no `credentials` holds one (`new RuntimeCredentials(
 * DefaultAuthStorage.create(path))`, dist/core/model-runtime.js, its `store`,
 * dist/core/runtime-credentials.js),
 * so the class is read off that one store. Any other shape is refused loudly.
 */
interface FileStoreClass {
  create: (authPath?: string) => CredentialStore;
}
/**
 * Whether `value` is that class, by the one member read off it. pi keeps the
 * store on the runtime's private `credentials` (model-runtime.d.ts `private
 * readonly credentials`, untyped), so what is read off it is unknown until
 * this check.
 */
const isFileStoreClass = (value: unknown): value is FileStoreClass =>
  typeof value === "function" &&
  "create" in value &&
  typeof value.create === "function";
let fileStoreClass: Promise<FileStoreClass> | undefined;
const machineStore = async (): Promise<CredentialStore> => {
  fileStoreClass ??= (async () => {
    const runtime = await ModelRuntime.create({
      refreshOnCreate: false,
      modelsPath: null,
      authPath: machineAuthPath(),
    });
    const credentials: unknown = Reflect.get(runtime, "credentials");
    const store = isRecord(credentials) ? credentials.store : undefined;
    const cls = isRecord(store) ? store.constructor : undefined;
    if (!isFileStoreClass(cls)) {
      throw new Error(
        "This pi build keeps its credentials in a shape CawCo does not know, so its sessions cannot run on CawCo accounts."
      );
    }
    return cls;
  })();
  return (await fileStoreClass).create(machineAuthPath());
};

/** The account's credential and its provider, as the agent last wrote it. */
const readAccount = (
  accountId: string
): { credential: Credential; provider: string } | undefined => {
  try {
    const [entry] = Object.entries(
      z
        .record(z.string(), CredentialSchema)
        .parse(
          JSON.parse(readFileSync(accountCredentialPath(accountId), "utf8"))
        )
    );
    return entry ? { provider: entry[0], credential: entry[1] } : undefined;
  } catch {
    return undefined;
  }
};

/** Asks the agent to refresh the account's credential; it answers once it has, or why not. `over` hears that the sign-in is refused for good, before this throws. */
const askFresh = async (
  accountId: string,
  over?: () => void
): Promise<void> => {
  const asked = await readWithin(60_000, async (signal) => {
    const response = await fetch(
      `http://127.0.0.1:${mcpGatewayPort()}/accounts/${encodeURIComponent(accountId)}/fresh`,
      { method: "POST", signal }
    );
    if (response.status === 401) {
      over?.();
    }
    return { ok: response.ok, text: response.ok ? "" : await response.text() };
  });
  switch (asked.kind) {
    case "answered":
      if (!asked.value.ok) {
        throw new Error(
          `The agent did not refresh the account's sign-in: ${asked.value.text}`
        );
      }
      return;
    case "unanswered":
      throw new Error(
        `The agent did not answer the refresh of the account's sign-in within ${secondsOf(asked.after)} s.`
      );
    default:
      unhandled("read", asked);
  }
};

/** Each provider the account opens from its store; everything else from the machine's. */
class AccountCredentials implements CredentialStore {
  readonly #accountId: string;
  readonly #providers: ReadonlySet<string>;
  readonly #machine: CredentialStore;
  readonly #over: () => void;

  constructor(
    accountId: string,
    provider: string,
    machine: CredentialStore,
    over: () => void
  ) {
    this.#over = over;
    this.#accountId = accountId;
    this.#providers = new Set(providersOpenedBy("pi", provider));
    this.#machine = machine;
  }

  read(providerId: string, options?: AuthOperationOptions) {
    if (!this.#providers.has(providerId)) {
      return this.#machine.read(providerId, options);
    }
    return Promise.resolve(readAccount(this.#accountId)?.credential);
  }

  async list(
    options?: AuthOperationOptions
  ): Promise<readonly CredentialInfo[]> {
    const machine = await this.#machine.list(options);
    const held = readAccount(this.#accountId);
    return [
      ...machine.filter((one) => !this.#providers.has(one.providerId)),
      ...(held
        ? [...this.#providers].map((providerId) => ({
            providerId,
            type: held.credential.type,
          }))
        : []),
    ];
  }

  /** pi refreshing the account's credential: the agent does it, and this reads the result. */
  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions
  ): Promise<Credential | undefined> {
    if (!this.#providers.has(providerId)) {
      return await this.#machine.modify(providerId, fn, options);
    }
    await askFresh(this.#accountId, this.#over);
    return readAccount(this.#accountId)?.credential;
  }

  delete(providerId: string, options?: AuthOperationOptions): Promise<void> {
    if (!this.#providers.has(providerId)) {
      return this.#machine.delete(providerId, options);
    }
    return Promise.reject(
      new Error(
        `A CawCo account's sign-in is forgotten in ${configurePage("accounts")}, not by a session.`
      )
    );
  }
}

/** Each provider an account on this machine opens in pi (core `providersOpenedBy`: none for an account that does not run in pi, an Antigravity key's), with the account that opens it (the first, by id). */
const accountProviders = (): Map<string, string> => {
  const found = new Map<string, string>();
  for (const account of credentialAccountIds()) {
    const held = readAccount(account);
    for (const provider of held ? providersOpenedBy("pi", held.provider) : []) {
      if (!found.has(provider)) {
        found.set(provider, account);
      }
    }
  }
  return found;
};

/**
 * The machine's store with every account provider on the machine read from
 * its account: what pi can run here, accounts included. It lists models and
 * resolves names for the picker and for placement; no session runs on it.
 */
class MachineWithAccounts implements CredentialStore {
  readonly #machine: CredentialStore;

  constructor(machine: CredentialStore) {
    this.#machine = machine;
  }

  read(providerId: string, options?: AuthOperationOptions) {
    const account = accountProviders().get(providerId);
    return account
      ? Promise.resolve(readAccount(account)?.credential)
      : this.#machine.read(providerId, options);
  }

  async list(
    options?: AuthOperationOptions
  ): Promise<readonly CredentialInfo[]> {
    const accounts = accountProviders();
    const machine = await this.#machine.list(options);
    return [
      ...machine.filter((one) => !accounts.has(one.providerId)),
      ...[...accounts].flatMap(([providerId, account]) => {
        const held = readAccount(account);
        return held ? [{ providerId, type: held.credential.type }] : [];
      }),
    ];
  }

  async modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions
  ): Promise<Credential | undefined> {
    const account = accountProviders().get(providerId);
    if (!account) {
      return await this.#machine.modify(providerId, fn, options);
    }
    await askFresh(account);
    return readAccount(account)?.credential;
  }

  delete(providerId: string, options?: AuthOperationOptions): Promise<void> {
    return accountProviders().has(providerId)
      ? Promise.reject(
          new Error(
            `A CawCo account's sign-in is forgotten in ${configurePage("accounts")}.`
          )
        )
      : this.#machine.delete(providerId, options);
  }
}

/** pi's runtime over the machine's store and its accounts ({@link MachineWithAccounts}). */
export const machineWithAccountsRuntime = async (): Promise<ModelRuntime> =>
  await ModelRuntime.create({
    refreshOnCreate: false,
    credentials: new MachineWithAccounts(await machineStore()),
  });

/**
 * The runtime a session on the account runs on: the account's credential
 * under each provider it opens, everything else from the machine. Models, settings and
 * sessions are the machine's, so a session moves between accounts by being
 * reopened on another account's runtime. `over`: called as a request finds
 * the account's sign-in refused for good.
 */
export const accountRuntime = async (
  accountId: string,
  over: () => void
): Promise<ModelRuntime> => {
  const held = readAccount(accountId);
  if (!held) {
    throw new Error(
      `CawCo account ${accountId} holds no sign-in on this machine; sign it in on this machine in ${configurePage("accounts")}.`
    );
  }
  return await ModelRuntime.create({
    refreshOnCreate: false,
    credentials: new AccountCredentials(
      accountId,
      held.provider,
      await machineStore(),
      over
    ),
  });
};
