/**
 * Accounts of every provider other than Claude's, on this machine.
 *
 * An account is one sign-in or one key for one provider, held once per
 * machine in `~/.cawco/accounts/<id>/credential.json`, in pi-ai's credential
 * format (`{ "<provider>": { "type": "oauth" | "api_key", … } }`). The agent
 * is its only writer: it signs in through pi-ai's own login, writes a key the
 * hub relayed, and refreshes an OAuth credential through pi-ai's own refresh
 * (`ModelRuntime.getAuth`, which refreshes under the store's `modify`).
 * Every harness on the machine that speaks the provider uses this one
 * credential: pi sessions read it through their runtime's store, and the
 * account's own OpenCode server through the credential the agent puts on it
 * ({@link opencodeCredentialsOf}), again on every change. Nothing holds a
 * second copy of a grant: refresh tokens rotate, so copies sign each other
 * out, and OpenCode's copy carries a marker where a rotating refresh token
 * would be.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type AccountIdentity,
  type AccountJoinedOn,
  type AccountReport,
  accountRunsIn,
  BORROWED_REFRESH,
  type HomeCredential,
  type HomeLoginMoved,
  type LentAccess,
  type ProviderSigninChallenge,
  type ProviderSigninResult,
  providersOpenedBy,
  sameIdentity,
} from "@cawco/core/accounts";
import type { BackoffPolicy } from "@cawco/core/backoff";
import { type Bounded, QUIET_MS } from "@cawco/core/bounded";
import { backoffSchedule } from "@cawco/core/effect/backoff-schedule";
import {
  boundedRead,
  boundedWhileLive,
  Gone,
} from "@cawco/core/effect/bounded";
import { makeJoin } from "@cawco/core/effect/join";
import { makeFolder } from "@cawco/core/folders";
import { descriptorOf } from "@cawco/core/harness/kinds";
import { PI } from "@cawco/core/harness/pi";
import { makeKeyedLock } from "@cawco/core/keyed-lock";
import { sessionIdentityDir } from "@cawco/core/paths/cawco";
import {
  accountCredentialPath,
  accountsRoot,
  credentialAccountIds,
} from "@cawco/core/paths/claude";
import {
  codexAccountHome,
  opencodeAccountHome,
  opencodeDataDir,
} from "@cawco/core/paths/harnesses";
import { keyTail } from "@cawco/core/short-id";
import { writeStateFile } from "@cawco/core/state-file";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import { lendWaitWords } from "@cawco/core/words/lend-waits";
import { GITHUB_API_VERSION_HEADER } from "@cawco/providers/github/client";
import type {
  AuthOperationOptions,
  Credential,
  CredentialInfo,
  CredentialStore,
  OAuthCredential,
} from "@earendil-works/pi-ai";
import { getAgentDir, ModelRuntime } from "@earendil-works/pi-coding-agent";
import {
  Cache,
  Clock,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Predicate,
  Schema,
} from "effect";
import { z } from "zod";
import { removeAccountDir } from "./accounts";
import type { AgentPorts, OpencodeOwnCredential } from "./agent-ports";
import { runFork, runPromise, runSync } from "./daemon-runtime";
import { hearHub } from "./hub-heard";
import {
  isSignInRefused,
  markSignInRefused,
  signInStamp,
} from "./refused-signins";
import { fromPromise, type Rejected } from "./rejected";
import { storeRead } from "./stores/client";
import { chatgptClaims, readChatgptUsage } from "./usage/chatgpt";
import { fetchOpenCodeGoLimits } from "./usage/opencode-go";

// ── The store ────────────────────────────────────────────────────────────

/**
 * An account's credential as its store keeps it: pi-ai's `Credential`
 * (auth/types.ts), an API key or OAuth tokens with whatever else the
 * provider's flow kept beside them, and a key moved from OpenCode's own
 * store keeps OpenCode's `metadata` beside it (an Azure resource, a
 * Cloudflare account), which its account's OpenCode server is given back
 * ({@link opencodeCredentialsOf}).
 */
export const CredentialSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("api_key"),
    key: z.string().optional(),
    env: z.record(z.string(), z.string()).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  }),
  z.looseObject({
    type: z.literal("oauth"),
    refresh: z.string(),
    access: z.string(),
    expires: z.number(),
  }),
]);

type HeldCredential = z.infer<typeof CredentialSchema>;

/** What an account's store holds: its provider and its one credential. */
export interface Held {
  credential: HeldCredential;
  provider: string;
}

/** The account's credential as it is on disk now; undefined when it holds none. */
export const readHeld = (accountId: string): Held | undefined => {
  try {
    const stored = z
      .record(z.string(), CredentialSchema)
      .parse(
        JSON.parse(readFileSync(accountCredentialPath(accountId), "utf8"))
      );
    const [entry] = Object.entries(stored);
    return entry ? { provider: entry[0], credential: entry[1] } : undefined;
  } catch {
    return undefined;
  }
};

/**
 * Who hears that an account's credential changed: the OpenCode harness, which
 * puts it on the account's running server ({@link opencodeCredentialsOf}).
 */
const credentialListeners = new Set<(accountId: string) => void>();

/** Calls `listener` with the account each time its credential is written or gone. */
export const onAccountCredential = (
  listener: (accountId: string) => void
): void => {
  credentialListeners.add(listener);
};

const credentialChanged = (accountId: string): void => {
  for (const listener of credentialListeners) {
    listener(accountId);
  }
};

/**
 * Written whole and moved into place, owner-only; then said to whoever
 * listens, so a sign-in, a key, a refresh and a sign-out reach the account's
 * OpenCode server the moment they are made.
 */
const writeHeld = async (
  accountId: string,
  held: Held | undefined
): Promise<void> => {
  const path = accountCredentialPath(accountId);
  await makeFolder(dirname(path), { mode: 0o700 });
  await writeStateFile(
    path,
    JSON.stringify(held ? { [held.provider]: held.credential } : {}, null, 2),
    { mode: 0o600 }
  );
  credentialChanged(accountId);
};

/**
 * Before anything of an account goes from this machine: every OpenCode
 * session in its server's database moved to the machine's server, so the
 * conversation outlives the account, and the account's server ended
 * ({@link OpencodeAccountsHost.carryOut}). A session that does not move
 * stops the removal with nothing of the account touched.
 */
const carryOutOpencode = async (
  accountId: string,
  { opencodeAccounts }: Pick<AgentPorts, "opencodeAccounts">
): Promise<void> => {
  if (
    existsSync(join(opencodeAccountHome(accountId), "opencode", "opencode.db"))
  ) {
    await opencodeAccounts.carryOut(accountId);
  }
};

/**
 * The account's store here gone (any Claude session in it carried out
 * first, {@link removeAccountDir}), and its OpenCode server's data with it,
 * once {@link carryOutOpencode} has moved its sessions out. A Codex home
 * that holds Codex's own sign-in stays: it is signed out on its own
 * (harnesses/codex-home.ts `forgetCodexLogin`), and with the account by the
 * hub, or by the sweep of the stores it no longer knows.
 */
const removeAccount = async (accountId: string): Promise<void> => {
  const codex = codexAccountHome(accountId);
  if (existsSync(join(codex, "auth.json"))) {
    const root = join(accountsRoot(), accountId);
    for (const entry of await readdir(root)) {
      if (join(root, entry) !== codex) {
        await rm(join(root, entry), { recursive: true, force: true });
      }
    }
  } else {
    await removeAccountDir(accountId);
  }
  credentialChanged(accountId);
  await rm(opencodeAccountHome(accountId), { recursive: true, force: true });
};

/** One write at a time per account, in this process: the only writer. */
const writing = makeKeyedLock<string>();
const serial = <T>(accountId: string, work: () => Promise<T>): Promise<T> =>
  writing.run(accountId, work);

/** pi-ai's store over one account's file: the account's provider only. */
class AccountStore implements CredentialStore {
  readonly #account: string;
  readonly #provider: string;

  constructor(account: string, provider: string) {
    this.#account = account;
    this.#provider = provider;
  }

  read(providerId: string, _options?: AuthOperationOptions) {
    const held = readHeld(this.#account);
    return Promise.resolve(
      providerId === this.#provider && held?.provider === providerId
        ? held.credential
        : undefined
    );
  }

  list(_options?: AuthOperationOptions): Promise<readonly CredentialInfo[]> {
    const held = readHeld(this.#account);
    return Promise.resolve(
      held ? [{ providerId: held.provider, type: held.credential.type }] : []
    );
  }

  modify(
    providerId: string,
    fn: (current: Credential | undefined) => Promise<Credential | undefined>,
    options?: AuthOperationOptions
  ): Promise<Credential | undefined> {
    if (providerId !== this.#provider) {
      return Promise.reject(
        new Error(
          `Account ${this.#account} holds ${this.#provider}, not ${providerId}.`
        )
      );
    }
    const account = this.#account;
    const change = Effect.gen(function* () {
      const current = readHeld(account);
      const was =
        current?.provider === providerId ? current.credential : undefined;
      // pi-ai's refresh, when it is one (auth/resolve.js
      // `refreshStoredOAuthCredential`): inside the account's turn, so two
      // asks never both spend one refresh token.
      const next = yield* fromPromise(() => fn(was));
      // pi-ai's refresh answers its own fields only: who the sign-in is
      // stays on it while it is the same grant (the same refresh token; a
      // Copilot refresh keeps its GitHub token). A new sign-in written over
      // it is someone to be asked about again.
      const kept = was ? keptIdentity(was) : undefined;
      const written =
        kept &&
        was?.type === "oauth" &&
        next?.type === "oauth" &&
        was.refresh === next.refresh &&
        !keptIdentity(next)
          ? { ...next, [IDENTITY]: kept }
          : next;
      if (written !== undefined) {
        yield* fromPromise(() =>
          writeHeld(account, { provider: providerId, credential: written })
        );
      }
      return written ?? current?.credential;
    });
    // The promise edge of the account's read, change and write: one turn of
    // its lock, whose wait `options.signal` may let go of (pi-ai's "signal
    // cancels only the wait for the lock"); from the read to the write
    // nothing cuts it, since a refresh may already have rotated the token.
    return runPromise(
      writing.withLock(account, Effect.uninterruptible(change)),
      options?.signal ? { signal: options.signal } : undefined
    );
  }

  delete(providerId: string, _options?: AuthOperationOptions): Promise<void> {
    return serial(this.#account, async () => {
      if (readHeld(this.#account)?.provider === providerId) {
        await writeHeld(this.#account, undefined);
      }
    });
  }
}

/**
 * The agent's pi-ai runtime over each account's store, by account and
 * provider, kept once made; one that failed to be made is not kept, and
 * the next ask makes it again.
 */
const runtimes = runSync(
  Cache.makeWith(
    (key: string) => {
      const [accountId = "", provider = ""] = key.split("\u0000");
      return fromPromise(() =>
        ModelRuntime.create({
          refreshOnCreate: false,
          credentials: new AccountStore(accountId, provider),
        })
      );
    },
    {
      capacity: Number.POSITIVE_INFINITY,
      timeToLive: (exit) =>
        Exit.isSuccess(exit) ? Duration.infinity : Duration.zero,
    }
  )
);

/** The agent's pi-ai runtime over one account's store: its login, refresh and request auth. */
const runtimeFor = (
  accountId: string,
  provider: string
): Effect.Effect<ModelRuntime, Rejected> =>
  Cache.get(runtimes, `${accountId}\u0000${provider}`);

/** The promise edge of {@link runtimeFor}. */
const runtimeOf = (
  accountId: string,
  provider: string
): Promise<ModelRuntime> => runPromise(runtimeFor(accountId, provider));

/**
 * Whether pi-ai keeps an account of `provider`: signs it in, refreshes it
 * and signs it out. pi-ai is pi's provider library, so it keeps exactly the
 * providers an account of runs in pi (core `accountRunsIn`); one a harness
 * owns (Antigravity's, agy's) is that harness's alone.
 */
const piAiKeeps = (provider: string): boolean =>
  accountRunsIn(PI.kind, provider);

/** How long before its expiry an OAuth credential is refreshed. */
const FRESH_FOR_MS = 15 * 60_000;

/** A refresh the provider answered with no (its refresh token refused, the grant revoked): the sign-in wants signing in again. */
export class RefreshRefused extends Schema.TaggedError<RefreshRefused>()(
  "RefreshRefused",
  { account: Schema.String, message: Schema.String, cause: Schema.Defect() }
) {}

/** A refresh the provider gave no word on the sign-in for: it was not reached, or failed on its own side. Tried again later. */
export class RefreshUnanswered extends Schema.TaggedError<RefreshUnanswered>()(
  "RefreshUnanswered",
  { account: Schema.String, message: Schema.String, cause: Schema.Defect() }
) {}

/** A lender's fresh access token the hub did not bring: the lender said no, or the store is no longer its borrowed sign-in. */
export class LendRefused extends Schema.TaggedError<LendRefused>()(
  "LendRefused",
  { account: Schema.String, message: Schema.String }
) {}

/** A lender's fresh access token the hub brought no word of: the hub went quiet a spell, or its link dropped, while it was asked. */
export class LendUnanswered extends Schema.TaggedError<LendUnanswered>()(
  "LendUnanswered",
  { account: Schema.String, message: Schema.String }
) {}

/** Why a refresh did not happen ({@link freshened}). */
export type RefreshFailed =
  RefreshRefused | RefreshUnanswered | LendRefused | LendUnanswered;

/** The HTTP status a pi-ai refresh names in its error's words: `(401)`, `status 401`, `status=400`, `HTTP 400`, `: 400 `. */
const SAID_STATUS = /(?:^|[\s(=])([1-5]\d{2})(?=[\s):;,]|$)/u;
/** What a token endpoint answers for a grant it takes no more (RFC 6749, 5.2, and the providers that say it as a refusal). */
const GRANT_REFUSED: ReadonlySet<string> = new Set(["400", "401", "403"]);

/**
 * Whether a refresh failed because the provider refused the grant: the
 * status its answer came with, which pi-ai names in its error's words alone
 * (1.11.0's auth/oauth/*.js), along its causes. Anything else (a network
 * that isn't there, which its ChatGPT refresh words with no cause left, a
 * timeout, a 429, a server's own failure) says nothing of the sign-in.
 */
const grantRefused = (error: unknown): boolean => {
  let at: unknown = error;
  for (let depth = 0; depth < 8 && at instanceof Error; depth += 1) {
    const status = SAID_STATUS.exec(at.message)?.[1];
    if (status !== undefined) {
      return GRANT_REFUSED.has(status);
    }
    at = at.cause;
  }
  return false;
};

/** A refresh's failure, typed as an answer or none, its words kept. */
const refreshFailed =
  (account: string) =>
  (cause: unknown): RefreshRefused | RefreshUnanswered => {
    const message = cause instanceof Error ? cause.message : String(cause);
    return grantRefused(cause)
      ? new RefreshRefused({ account, message, cause })
      : new RefreshUnanswered({ account, message, cause });
  };

/**
 * Refreshes the account's OAuth credential through pi-ai's own refresh when
 * it has less than {@link FRESH_FOR_MS} left; a key, or a credential with
 * time left, is left as it is. Every refresh of every account goes through
 * here, one at a time per account: pi-ai refreshes inside the store's
 * `modify`, which holds the account's turn of {@link writing}. A borrowed
 * sign-in is never refreshed here: a fresh access token is asked of its
 * lender ({@link borrowFresh}). `periodic`: asked by a timer, not by
 * something that needs the sign-in now.
 */
export const freshened = (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">,
  periodic = false
): Effect.Effect<void, RefreshFailed> =>
  refreshedFor(accountId, ports, FRESH_FOR_MS, periodic).pipe(
    Effect.tapError((error) =>
      Effect.sync(() => {
        if (signInOver(error)) {
          refusedSignIn(accountId);
        }
      })
    )
  );

/** Whether a refresh failed because the sign-in is over: its provider refused it, or its lender did. */
export const signInOver = (error: unknown): boolean =>
  error instanceof RefreshRefused || error instanceof LendRefused;

/** The account's sign-in is over on this machine until it is signed in again (refused-signins.ts). */
const refusedSignIn = (accountId: string): void => {
  const file = accountCredentialPath(accountId);
  if (!isSignInRefused(file)) {
    markSignInRefused(file);
    console.warn(
      `[accounts] ${accountId}: its provider takes its sign-in no more, so it is signed out on this machine until it is signed in again`
    );
  }
};

/** The credential each account's last look made ({@link lookAtSignIn}), as its file stood. */
const lookedAt = new Map<string, string>();

/** The account's credential as its file stands now, to tell it from a later one; none when it holds none. */
export const credentialStamp = (accountId: string): string | undefined =>
  signInStamp(accountCredentialPath(accountId));

/** How a look whose refresh got no answer waits before it asks again: for as long as it takes, as the session is held meanwhile and nothing else asks. */
const LOOK_AGAIN: BackoffPolicy = {
  firstMs: 2000,
  mostMs: 60_000,
  giveUp: {
    never:
      "the hub holds every session of the account until it hears what came of the look, so one given up would hold them for good; it ends with the provider's answer",
  },
};

/**
 * A session's turn on the account, begun on the credential `used`
 * ({@link credentialStamp}), was refused it (`401`). A token can be refused
 * before its time with the sign-in still good, so an OAuth sign-in is
 * refreshed now, whatever time it has left: refused too, it is over;
 * refreshed, the session goes on with the new token. One refused with the
 * very token such a refresh made is over as well. One written anew since the
 * turn began (another session's look, the timer's refresh, a sign-in) is
 * not what was refused, and stands. Answers whether there was a sign-in to
 * look at: the hub holds the session signed out until it hears what came of
 * it. A key is no sign-in: refused, it is refused for good.
 */
export const lookAtSignIn = Effect.fn("lookAtSignIn")(function* (
  accountId: string,
  used: string | undefined,
  ports: Pick<AgentPorts, "borrowAsk">
) {
  const held = readHeld(accountId);
  if (held?.credential.type !== "oauth") {
    return false;
  }
  const now = credentialStamp(accountId);
  if (now !== used) {
    return true;
  }
  if (now !== undefined && lookedAt.get(accountId) === now) {
    refusedSignIn(accountId);
    return true;
  }
  const left = held.credential.expires - (yield* Clock.currentTimeMillis);
  yield* refreshedFor(accountId, ports, Math.max(left, 0) + 1000, false).pipe(
    Effect.retry({
      while: (error) => !signInOver(error),
      schedule: backoffSchedule(LOOK_AGAIN),
    }),
    Effect.match({
      onFailure: (error) => {
        if (signInOver(error)) {
          refusedSignIn(accountId);
        }
      },
      onSuccess: () => {
        const made = credentialStamp(accountId);
        if (made !== undefined) {
          lookedAt.set(accountId, made);
        }
      },
    })
  );
  return true;
});

/** The account's OAuth credential refreshed when it has less than `validMs` left ({@link freshened}). */
const refreshedFor = Effect.fn("refreshedFor")(function* (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">,
  validMs: number,
  periodic: boolean
): Effect.fn.Return<void, RefreshFailed> {
  const held = readHeld(accountId);
  if (held?.credential.type !== "oauth" || !piAiKeeps(held.provider)) {
    return;
  }
  if (held.credential.expires - (yield* Clock.currentTimeMillis) > validMs) {
    return;
  }
  const lender = lenderOf(held.credential);
  if (lender) {
    return yield* borrowFresh(
      accountId,
      lender,
      held.credential.access,
      periodic,
      ports
    );
  }
  const runtime = yield* runtimeFor(accountId, held.provider).pipe(
    Effect.mapError(({ cause }) => refreshFailed(accountId)(cause))
  );
  yield* Effect.tryPromise({
    try: () => runtime.getAuth(held.provider, { minOAuthValidityMs: validMs }),
    catch: refreshFailed(accountId),
  });
});

/** The promise edge of {@link freshened}: it rejects with the typed failure, whose words are the refresh's own. */
export const freshen = (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">,
  periodic = false
): Promise<void> => runPromise(freshened(accountId, ports, periodic));

/** How a refresh that did not happen is said in the log. */
const REFRESH_FAILED_SAID: Record<RefreshFailed["_tag"], string> = {
  RefreshRefused: "refresh refused",
  RefreshUnanswered: "refresh got no answer",
  LendRefused: "lend refused",
  LendUnanswered: "lend got no answer",
};

/** Keeps every OAuth credential on the machine fresh, one after another; a failure is said and tried again next time. */
export const freshenEvery = Effect.fn("freshenEvery")(function* (
  ports: Pick<AgentPorts, "borrowAsk">
) {
  yield* Effect.forEach(
    credentialAccountIds(),
    (account) =>
      freshened(account, ports, true).pipe(
        Effect.catch((error) =>
          Effect.logWarning(
            `[accounts] ${account}: ${REFRESH_FAILED_SAID[error._tag]}: ${error.message}`
          )
        )
      ),
    { discard: true }
  );
});

// ── Who a credential is ──────────────────────────────────────────────────

/**
 * A provider credential's identity: an email in an organization whose name
 * is already an id (a key's fingerprint, a GitHub host, a ChatGPT account
 * id), so it is its `orgId` too (core `AccountIdentity`).
 */
const providerIdentity = (
  email: string,
  organization: string
): AccountIdentity => ({ email, organization, orgId: organization });

/** A key as an identity: its last four characters, and a fingerprint of it. */
// @limit measured: 16 hex characters are 64 bits of SHA-256; the keys one machine holds, so two collide after about 2^32 names
const keyIdentity = (key: string): AccountIdentity =>
  providerIdentity(
    `…${keyTail(key)}`,
    `key:${createHash("sha256").update(key).digest("hex").slice(0, 16)}`
  );

/**
 * Who a sign-in is, kept on its credential where the provider's token names
 * nobody (Copilot's GitHub token): written when it signs in or moves in
 * ({@link withIdentity}), and carried across pi-ai's refresh, which writes a
 * credential of its own fields only ({@link AccountStore.modify}).
 */
const IDENTITY = "cawcoIdentity";

const KEPT_IDENTITY = z.object({ email: z.string(), organization: z.string() });

const keptIdentity = (
  credential: HeldCredential
): AccountIdentity | undefined => {
  const kept = KEPT_IDENTITY.safeParse(
    credential.type === "oauth" ? credential[IDENTITY] : undefined
  );
  return kept.success
    ? providerIdentity(kept.data.email, kept.data.organization)
    : undefined;
};

/** GitHub's host for a Copilot sign-in: github.com, or its Enterprise domain (pi-ai's `normalizeDomain`). */
const githubDomain = (credential: OAuthCredential): string => {
  const enterprise = credential.enterpriseUrl;
  return typeof enterprise === "string" && enterprise.trim()
    ? enterprise.trim().replace(LEADING_SCHEME, "").replace(TRAILING_PATH, "")
    : "github.com";
};
const LEADING_SCHEME = /^https?:\/\//u;
const TRAILING_PATH = /\/.*$/u;

/**
 * A Copilot sign-in's GitHub user, read with its GitHub token (`refresh`,
 * where pi-ai and OpenCode both keep it) from GitHub's REST API on the
 * sign-in's own domain, `api.<domain>`, as pi-ai reaches it
 * (github-copilot.js 244-268: `https://api.${domain}/copilot_internal/v2/token`).
 * Its login is who it is; the domain tells github.com from an Enterprise.
 */
const GITHUB_IDENTITY_MS = 15_000;

/** GitHub's answer to who a token is: the login is all that is read. */
const GITHUB_USER = z.object({ login: z.unknown().optional() });

/** Who a Copilot sign-in is, not read from GitHub: no token to ask with, a refusal, no answer in time, or no user named. */
class IdentityUnread extends Schema.TaggedError<IdentityUnread>()(
  "IdentityUnread",
  { message: Schema.String }
) {}

const githubIdentity = Effect.fn("githubIdentity")(function* (
  credential: OAuthCredential
) {
  const domain = githubDomain(credential);
  const token = credential.refresh;
  if (!token) {
    return yield* new IdentityUnread({
      message: "The Copilot sign-in holds no GitHub token.",
    });
  }
  const user = yield* boundedRead(
    GITHUB_IDENTITY_MS,
    Effect.tryPromise({
      try: async (signal) => {
        const response = await fetch(`https://api.${domain}/user`, {
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "User-Agent": "CawCo",
            ...GITHUB_API_VERSION_HEADER,
          },
          signal,
        });
        if (!response.ok) {
          throw new Error(
            `GitHub (${domain}) answered ${response.status} when asked who the Copilot sign-in is.`
          );
        }
        return GITHUB_USER.parse(await response.json());
      },
      catch: (cause) =>
        new IdentityUnread({
          message: cause instanceof Error ? cause.message : String(cause),
        }),
    })
  ).pipe(
    Effect.catchTag("Unanswered", () =>
      Effect.fail(
        new IdentityUnread({
          message: `GitHub (${domain}) did not answer within ${GITHUB_IDENTITY_MS / 1000} s when asked who the Copilot sign-in is.`,
        })
      )
    )
  );
  if (typeof user.login !== "string" || !user.login) {
    return yield* new IdentityUnread({
      message: `GitHub (${domain}) named no user for the Copilot sign-in.`,
    });
  }
  return providerIdentity(user.login, `github:${domain}`);
});

/**
 * The credential with who it is kept on it, read from the provider where its
 * token names nobody: Copilot's, from GitHub ({@link githubIdentity}, run at
 * its promise edge here). Any other as it is.
 */
const withIdentity = async (
  provider: string,
  credential: HeldCredential
): Promise<HeldCredential> =>
  provider === "github-copilot" &&
  credential.type === "oauth" &&
  !keptIdentity(credential)
    ? {
        ...credential,
        [IDENTITY]: await runPromise(githubIdentity(credential)),
      }
    : credential;

/** Who a credential is, as far as it says. */
export const identityOf = (
  provider: string,
  credential: HeldCredential
): AccountIdentity | undefined => {
  const kept = keptIdentity(credential);
  if (kept) {
    return kept;
  }
  if (credential.type === "api_key") {
    return credential.key ? keyIdentity(credential.key) : undefined;
  }
  const claims = chatgptClaims(credential.access);
  const accountId =
    (typeof credential.accountId === "string" ? credential.accountId : null) ??
    claims.accountId;
  const email =
    claims.email ??
    (typeof credential.email === "string" ? credential.email : null);
  return email ? providerIdentity(email, accountId ?? provider) : undefined;
};

/** Every provider account's store on this machine and who it is signed in as; one whose sign-in its provider refused reads signed out (refused-signins.ts). */
export const providerAccountReports = (): AccountReport[] =>
  credentialAccountIds().map((account) => {
    const held = readHeld(account);
    const identity = held
      ? identityOf(held.provider, held.credential)
      : undefined;
    return {
      account,
      loggedIn:
        held !== undefined && !isSignInRefused(accountCredentialPath(account)),
      ...(held
        ? {
            provider: held.provider,
            kind: held.credential.type === "oauth" ? "oauth" : "api_key",
          }
        : {}),
      ...(identity ? { identity } : {}),
    } satisfies AccountReport;
  });

/**
 * A ChatGPT access token's standing now: the plan its account is on, the
 * usage endpoint's word (current, so an upgrade counts at once), else the
 * token's claim (set when the token was issued); or the HTTP status 401 the
 * endpoint refused the token with, a sign-in ChatGPT no longer takes.
 * `accountId`: the ChatGPT account the token is for, which the endpoint asks
 * (the credential's own, else its claim).
 */
export const chatgptStanding = async (
  access: string,
  accountId: string | null
): Promise<{ plan: string | null; rejected: boolean }> => {
  const claims = chatgptClaims(access);
  if (!accountId) {
    return { plan: claims.plan, rejected: false };
  }
  const read = await readChatgptUsage(access, accountId);
  if (read.ok) {
    return { plan: read.plan ?? claims.plan, rejected: false };
  }
  return { plan: claims.plan, rejected: read.status === 401 };
};

/** The plan a ChatGPT token's account is on ({@link chatgptStanding}). */
const planOf = async (held: Held): Promise<string | null> => {
  if (held.provider !== "openai-codex" || held.credential.type !== "oauth") {
    return null;
  }
  const { accountId } = chatgptClaims(held.credential.access);
  return (await chatgptStanding(held.credential.access, accountId)).plan;
};

// ── One grant, lent ──────────────────────────────────────────────────────

/** The machine a borrowed sign-in was lent by, kept on it beside its access token. */
const LENDER = "cawcoLender";

/** The machine that lent `credential`, when it is borrowed ({@link BORROWED_REFRESH}). */
const lenderOf = (credential: HeldCredential): string | undefined => {
  if (credential.type !== "oauth" || credential.refresh !== BORROWED_REFRESH) {
    return undefined;
  }
  const lender = credential[LENDER];
  return typeof lender === "string" && lender ? lender : undefined;
};

/** A lent access token as the borrower's store keeps it: no refresh token, ever. */
const borrowedCredential = (
  lender: string,
  lent: LentAccess
): OAuthCredential => ({
  type: "oauth",
  access: lent.access,
  refresh: BORROWED_REFRESH,
  expires: lent.expires,
  ...(lent.accountId ? { accountId: lent.accountId } : {}),
  [IDENTITY]: lent.identity,
  [LENDER]: lender,
});

/** Asks waiting on the hub's answer, by request id: settled by {@link accountLent}. */
const lendWaits = new Map<
  string,
  {
    accountId: string;
    answered: Deferred.Deferred<void, LendRefused>;
    lender: string;
  }
>();
/** The ask under way per account: callers at once share it. */
const asking = makeJoin<string, void, LendRefused | LendUnanswered>();
/**
 * Why the last ask for each account failed, with the access token it was
 * asked for: a timer does not ask again for the same token
 * ({@link freshened}'s `periodic`), so a lender that is away is said once,
 * not every minute. Something that needs the sign-in now asks again.
 */
const lendRefused = new Map<string, { access: string; why: string }>();

/**
 * One ask of the hub for a lender's fresh access token: sent, and its
 * answer waited for ({@link accountLent}); the wait is dropped however it
 * ends.
 */
const askLender = (
  accountId: string,
  lender: string,
  { borrowAsk }: Pick<AgentPorts, "borrowAsk">
): Effect.Effect<void, LendRefused> =>
  Effect.suspend(() => {
    const requestId = randomUUID();
    const answered = Deferred.makeUnsafe<void, LendRefused>();
    lendWaits.set(requestId, { accountId, lender, answered });
    borrowAsk({ kind: "account_borrow", accountId, lender, requestId });
    return Deferred.await(answered).pipe(
      Effect.ensuring(Effect.sync(() => lendWaits.delete(requestId)))
    );
  });

/**
 * A borrowed sign-in near its expiry: a fresh access token asked of its
 * lender through the hub, written into the account's store when it comes.
 * Waited on while the hub is heard (hub-heard.ts, core `boundedWhileLive`):
 * the hub answers every ask it forwards, so its word comes; the link's
 * drop ends the wait.
 */
const borrowFresh = (
  accountId: string,
  lender: string,
  access: string,
  periodic: boolean,
  ports: Pick<AgentPorts, "borrowAsk">
): Effect.Effect<void, LendRefused | LendUnanswered> =>
  Effect.suspend(() => {
    const refused = lendRefused.get(accountId);
    if (periodic && refused?.access === access) {
      return Effect.void;
    }
    return asking.run(
      accountId,
      boundedWhileLive((alive) =>
        Effect.acquireUseRelease(
          Effect.sync(() => {
            const dropped = Deferred.makeUnsafe<never, Gone>();
            const stop = hearHub({
              alive,
              gone: () =>
                Deferred.doneUnsafe(
                  dropped,
                  Effect.fail(new Gone({ what: "the hub's link" }))
                ),
            });
            return { dropped, stop };
          }),
          ({ dropped }) =>
            Effect.raceFirst(
              askLender(accountId, lender, ports),
              Deferred.await(dropped)
            ),
          ({ stop }) => Effect.sync(stop)
        )
      ).pipe(
        Effect.catchTag("Unanswered", ({ reason }) =>
          Effect.fail(
            new LendUnanswered({
              account: accountId,
              message:
                reason === "dead"
                  ? lendWaitWords.dropped(accountId)
                  : lendWaitWords.quiet(accountId, secondsOf(QUIET_MS)),
            })
          )
        ),
        Effect.tap(() => Effect.sync(() => lendRefused.delete(accountId))),
        Effect.tapError((error) =>
          Effect.sync(() =>
            lendRefused.set(accountId, { access, why: error.message })
          )
        )
      )
    );
  });

/**
 * The hub's answer to a borrower: a lender's fresh access token written into
 * the account's store, or why there is none. `requestId` null: the lender
 * came back and the hub brings what an earlier ask could not get.
 */
export const accountLent = async (
  requestId: string | null,
  answer: LentAccess | { error: string },
  accountId?: string
): Promise<{ written: boolean }> => {
  const wait = requestId ? lendWaits.get(requestId) : undefined;
  const target = wait?.accountId ?? accountId;
  if (!target) {
    return { written: false };
  }
  const settle = (outcome: Effect.Effect<void, LendRefused>) => {
    if (wait) {
      Deferred.doneUnsafe(wait.answered, outcome);
    }
  };
  if ("error" in answer) {
    settle(
      Effect.fail(new LendRefused({ account: target, message: answer.error }))
    );
    return { written: false };
  }
  const written = await serial(target, async () => {
    const held = readHeld(target);
    const lender = held ? lenderOf(held.credential) : undefined;
    const as = held ? identityOf(held.provider, held.credential) : undefined;
    if (
      !(held && lender) ||
      held.provider !== answer.provider ||
      !(as && sameIdentity(as, answer.identity)) ||
      (wait && wait.lender !== lender)
    ) {
      return false;
    }
    await writeHeld(target, {
      provider: held.provider,
      credential: borrowedCredential(lender, answer),
    });
    return true;
  });
  if (written) {
    lendRefused.delete(target);
    settle(Effect.void);
  } else {
    settle(
      Effect.fail(
        new LendRefused({
          account: target,
          message: `Account ${target}'s store here is not a borrowed sign-in of ${answer.identity.email} any more.`,
        })
      )
    );
  }
  return { written };
};

/**
 * The account's working sign-in, lent: refreshed here first when it is near
 * its expiry (this machine's own refresh, the grant's only refresher), then
 * its access token, its expiry and who it is. Never its refresh token.
 */
export const lendAccount = async (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<LentAccess> => {
  const held = readHeld(accountId);
  if (!held) {
    throw new Error("This machine holds no sign-in of the account.");
  }
  if (held.credential.type !== "oauth") {
    throw new Error("Only a sign-in is lent, never a key.");
  }
  if (lenderOf(held.credential)) {
    throw new Error(
      "This machine's sign-in of the account is itself borrowed."
    );
  }
  await freshen(accountId, ports);
  const now = readHeld(accountId);
  if (now?.credential.type !== "oauth") {
    throw new Error("The account's sign-in is gone from this machine.");
  }
  const identity = identityOf(now.provider, now.credential);
  if (!identity) {
    throw new Error("The account's sign-in does not say who it is.");
  }
  const { credential } = now;
  const chatgptAccount =
    (typeof credential.accountId === "string" ? credential.accountId : null) ??
    (now.provider === "openai-codex"
      ? chatgptClaims(credential.access).accountId
      : null);
  return {
    access: credential.access,
    expires: credential.expires,
    identity,
    provider: now.provider,
    ...(chatgptAccount ? { accountId: chatgptAccount } : {}),
  };
};

// ── Signing in ───────────────────────────────────────────────────────────

const COMPLETE_WAIT_MS = 60_000;
/** A sign-in method that asks for a device code, by its id or its label. */
const DEVICE_OPTION = /device/iu;
const DEVICE_LABEL = /device|headless/iu;
/** A pi key resolved at request time (`!command`, `$VAR`): not a key to move. */
const RESOLVED_KEY = /^[!$]/u;
const DEVICE_FLOW_TIMED_OUT = /Device flow timed out|expired/iu;

/** A sign-in not started: the account holds another provider here, or it ended before it showed anything. */
class SignInRefused extends Schema.TaggedError<SignInRefused>()(
  "SignInRefused",
  { message: Schema.String }
) {}

/** What a sign-in's run came to: signed in, its device code expired, or why it failed. */
type SignInEnd = "done" | "expired" | Error;

interface SignIn {
  /** A code the sign-in asks to have pasted, when it asks for one: given once. */
  readonly code: Deferred.Deferred<string>;
  readonly expiresAt: number | null;
  /** pi-ai's sign-in, running: interrupted, its signal aborts it. */
  readonly login: Fiber.Fiber<SignInEnd>;
  readonly provider: string;
}

const signIns = new Map<string, SignIn>();

/** Ends the account's sign-in, if one waits: its run interrupted, its entry gone. */
const endSignIn = (accountId: string): void => {
  const signIn = signIns.get(accountId);
  signIns.delete(accountId);
  if (signIn) {
    runFork(Fiber.interrupt(signIn.login));
  }
};

/**
 * pi-ai's own OAuth sign-in for `provider` into the account's store, run on
 * a fiber of its own that outlives this call: it waits on the person. Its
 * challenge (a device code, or a link) is said on `shown`; a code it asks to
 * have pasted is read from `code`.
 */
const runLogin = (
  runtime: ModelRuntime,
  provider: string,
  shown: Deferred.Deferred<ProviderSigninChallenge>,
  code: Deferred.Deferred<string>
): Fiber.Fiber<SignInEnd> =>
  runFork(
    fromPromise((signal) =>
      runtime.login(provider, "oauth", {
        signal,
        prompt: (prompt) => {
          if (prompt.type === "select") {
            const device = prompt.options.find(
              (option) =>
                DEVICE_OPTION.test(option.id) || DEVICE_LABEL.test(option.label)
            );
            return Promise.resolve((device ?? prompt.options[0])?.id ?? "");
          }
          if (prompt.type === "manual_code") {
            // The promise edge of the wait for the pasted code.
            return runPromise(Deferred.await(code));
          }
          // A question the sign-in asks with a default (Copilot's enterprise
          // domain): the default.
          return Promise.resolve("");
        },
        notify: (event) => {
          if (event.type === "device_code") {
            Deferred.doneUnsafe(
              shown,
              Effect.succeed({
                verificationUrl: event.verificationUri,
                userCode: event.userCode,
                expiresAt: Date.now() + (event.expiresInSeconds ?? 900) * 1000,
              })
            );
          } else if (event.type === "auth_url") {
            Deferred.doneUnsafe(shown, Effect.succeed({ url: event.url }));
          }
        },
      })
    ).pipe(
      Effect.as<SignInEnd>("done"),
      Effect.catch(({ cause }) => {
        const failed =
          cause instanceof Error ? cause : new Error(String(cause));
        return Effect.succeed<SignInEnd>(
          DEVICE_FLOW_TIMED_OUT.test(failed.message) ? "expired" : failed
        );
      })
    )
  );

/** How a sign-in's run ended, an interrupted one as its own failure. */
const endOf = (exit: Exit.Exit<SignInEnd>, provider: string): SignInEnd =>
  Exit.isSuccess(exit)
    ? exit.value
    : new Error(`${provider}'s sign-in was ended before it finished.`);

/**
 * Starts pi-ai's own OAuth sign-in for `provider` into the account's store:
 * its device-code method where it has one, so the person can finish it on
 * any device; else its link, after which they paste the code it ends on.
 */
const beginSignIn = Effect.fn("beginSignIn")(function* (
  accountId: string,
  provider: string
) {
  endSignIn(accountId);
  const held = readHeld(accountId);
  if (held && held.provider !== provider) {
    return yield* new SignInRefused({
      message: `This account holds ${held.provider} on this machine, not ${provider}.`,
    });
  }
  const runtime = yield* runtimeFor(accountId, provider);
  const shown = Deferred.makeUnsafe<ProviderSigninChallenge>();
  const code = Deferred.makeUnsafe<string>();
  const login = runLogin(runtime, provider, shown, code);
  // Whichever comes first: the challenge, or the sign-in's end. Waiting on
  // the end lets go of the wait alone; the sign-in runs on.
  const first = yield* Effect.raceFirst(
    Deferred.await(shown).pipe(Effect.map((said) => ({ challenge: said }))),
    Fiber.await(login).pipe(
      Effect.map((exit) => ({ ended: endOf(exit, provider) }))
    )
  );
  if ("ended" in first) {
    // pi-ai's own refusal as it said it, else that it ended unseen.
    return yield* first.ended instanceof Error
      ? Effect.fail(first.ended)
      : new SignInRefused({
          message: `${provider}'s sign-in ended before it showed anything.`,
        });
  }
  const { challenge } = first;
  signIns.set(accountId, {
    code,
    login,
    provider,
    expiresAt: "expiresAt" in challenge ? challenge.expiresAt : null,
  });
  return challenge;
});

/** The promise edge of {@link beginSignIn}. */
export const beginProviderLogin = (
  accountId: string,
  provider: string
): Promise<ProviderSigninChallenge> =>
  runPromise(beginSignIn(accountId, provider));

/** A sign-in finished: who it is, kept or signed straight out as someone else's. */
const settled = async (
  accountId: string,
  expected: AccountIdentity | null
): Promise<ProviderSigninResult> => {
  const signed = readHeld(accountId);
  if (!signed) {
    throw new Error(
      "The sign-in finished but the account's store holds nothing."
    );
  }
  // Who it is, asked of the provider where its token says nobody.
  const credential = await withIdentity(signed.provider, signed.credential);
  if (credential !== signed.credential) {
    await serial(accountId, () =>
      writeHeld(accountId, { provider: signed.provider, credential })
    );
  }
  const held = { provider: signed.provider, credential };
  const identity = identityOf(held.provider, held.credential);
  if (expected && identity && !sameIdentity(expected, identity)) {
    await (await runtimeOf(accountId, held.provider)).logout(held.provider);
    return { state: "mismatch", email: identity.email };
  }
  return {
    state: "signed-in",
    email: identity?.email ?? null,
    identity: identity ?? null,
    plan: await planOf(held),
  };
};

/**
 * Feeds a pasted code to a sign-in that asked for one, or waits up to a
 * minute for the person to enter the device code, and says how it stands.
 */
export const completeProviderLogin = async (
  code: string | null,
  accountId: string,
  expected: AccountIdentity | null
): Promise<ProviderSigninResult> => {
  const signIn = signIns.get(accountId);
  if (!signIn) {
    return { state: "expired" };
  }
  if (code) {
    Deferred.doneUnsafe(signIn.code, Effect.succeed(code.trim()));
  }
  // Not finished yet within the wait: the sign-in still waits for the
  // person, and runs on.
  const outcome = await runPromise(
    boundedRead(
      COMPLETE_WAIT_MS,
      Fiber.await(signIn.login).pipe(
        Effect.map((exit) => endOf(exit, signIn.provider))
      )
    ).pipe(Effect.catchTag("Unanswered", () => Effect.succeed(undefined)))
  );
  if (outcome === undefined) {
    return signIn.expiresAt === null || Date.now() < signIn.expiresAt
      ? { state: "pending" }
      : { state: "expired" };
  }
  signIns.delete(accountId);
  if (outcome === "expired") {
    return { state: "expired" };
  }
  if (outcome instanceof Error) {
    throw outcome;
  }
  return await settled(accountId, expected);
};

/** Ends every sign-in still waiting, for the daemon's exit. */
export const endProviderSignIns = (): void => {
  for (const accountId of [...signIns.keys()]) {
    endSignIn(accountId);
  }
};

/**
 * A key the person typed in the dashboard, relayed by the hub for this
 * machine: written into the account's store. A key other than the one the
 * account already is is refused as someone else's.
 */
export const setProviderKey = async (
  accountId: string,
  provider: string,
  key: string,
  expected: AccountIdentity | null
): Promise<ProviderSigninResult> => {
  const trimmed = key.trim();
  if (!trimmed) {
    throw new Error("The key is empty.");
  }
  const identity = keyIdentity(trimmed);
  if (expected && !sameIdentity(expected, identity)) {
    return { state: "mismatch", email: identity.email };
  }
  const held = readHeld(accountId);
  if (held && held.provider !== provider) {
    throw new Error(
      `This account holds ${held.provider} on this machine, not ${provider}.`
    );
  }
  await serial(accountId, () =>
    writeHeld(accountId, {
      provider,
      credential: { type: "api_key", key: trimmed },
    })
  );
  return {
    state: "signed-in",
    email: identity.email,
    identity,
    plan: null,
  };
};

/** Signs the account's store out (pi-ai's logout) and deletes its dir. */
export const forgetProviderAccount = (
  accountId: string,
  ports: Pick<AgentPorts, "opencodeAccounts">
): Promise<void> => dropStore(accountId, ports, true);

// ── The machine's own stores, and the one-time move out of them ──────────

const piStorePath = (): string => join(getAgentDir(), "auth.json");

/**
 * How long a read of OpenCode's own sign-ins is given on the agent's stores
 * thread (stores/opencode-reads.ts), ms: the machine's OpenCode database is
 * another process's live store, multi-gigabyte on build-box, and a read of it
 * waits on its disk and its writer's locks there, never on the loop. Past
 * this the read is unanswered and its caller keeps what it had. Our call:
 * five times the thread's own wait on a lock.
 */
const OWN_READ_MS = 5000;

/** A read of OpenCode's own sign-ins that must answer: its value, or a refusal saying it did not. */
const answered = <T>(read: Bounded<T>): T => {
  switch (read.kind) {
    case "answered":
      return read.value;
    case "unanswered":
      throw new Error(
        `OpenCode's own sign-ins were not read within ${secondsOf(read.after)} s (${read.reason})`
      );
    default:
      unhandled("read", read);
  }
};

/**
 * When each of OpenCode's own sign-ins on this machine last changed (a
 * sign-in, a refresh, a removal), by credential id, read-only, never their
 * values. Empty for a database 2.0 has not made yet; unanswered while the
 * stores thread is held.
 */
export const opencodeOwnChanges = (): Promise<
  Bounded<Record<string, number>>
> => storeRead("opencode.ownChanges", undefined, OWN_READ_MS);

/**
 * What kind each of OpenCode's own active sign-ins on this machine is
 * (`oauth`, `key`, …), by its integration, read-only: the type alone, never
 * its value. Empty for a database 2.0 has not made yet.
 */
export const opencodeOwnSignInTypes = async (): Promise<
  Record<string, string>
> =>
  answered(await storeRead("opencode.ownSignInTypes", undefined, OWN_READ_MS));

/**
 * OpenCode's own active sign-ins on this machine, values included, read-only
 * from the machine's database on the stores thread: no server is started to
 * list them. None for a database 2.0 has not made yet.
 */
export const opencodeOwnCredentialRows = async (): Promise<
  OpencodeOwnCredential[]
> =>
  answered(await storeRead("opencode.ownCredentials", undefined, OWN_READ_MS));

/**
 * The providers OpenCode's own sign-ins on this machine are for (each active
 * credential's integration), read-only, never their values: the providers the
 * machine's server sends requests to with them. None for a database 2.0 has
 * not made yet.
 */
export const opencodeOwnIntegrations = async (): Promise<string[]> =>
  answered(await storeRead("opencode.ownIntegrations", undefined, OWN_READ_MS));

/**
 * The machine's OpenCode database as its files stand: the database and its
 * write-ahead log, each by size and mtime. 2.0 keeps it in WAL mode, so a
 * sign-in written since the last checkpoint moves only the `-wal` file. Two
 * equal stamps mean no write reached either file between them.
 */
const opencodeDbStamp = async (): Promise<string> => {
  const db = join(opencodeDataDir(), "opencode.db");
  const files = await Promise.all(
    [db, `${db}-wal`].map((path) =>
      stat(path).then(
        (found) => `${found.size}:${found.mtimeMs}`,
        () => "none"
      )
    )
  );
  return files.join("/");
};

/** OpenCode's sign-in rows as last read, and the files' stamp they were read at. */
let ownRowsRead: { rows: string; stamp: string } | undefined;

/**
 * A fingerprint of pi's and OpenCode's own stores as they are now: it
 * changes whenever a login is made, refreshed or moved out there, so the hub
 * moves a login made under a connected machine at once
 * ({@link HeartbeatPayload.homeStores}). Never the stores' contents.
 * OpenCode's are its sign-ins' ids and when each last changed, read on the
 * stores thread only when its database's files moved since the last read
 * ({@link opencodeDbStamp}): the beat asks every minute, and the database
 * is multi-gigabyte on build-box. Undefined when that read is unanswered, so
 * nothing is taken for a change.
 */
export const homeStoresStamp = async (): Promise<string | undefined> => {
  const [pi, stamp] = await Promise.all([
    readFile(piStorePath()).catch(() => "absent"),
    opencodeDbStamp(),
  ]);
  if (ownRowsRead?.stamp !== stamp) {
    const own = await storeRead("opencode.ownRows", undefined, OWN_READ_MS);
    if (own.kind === "unanswered") {
      return;
    }
    ownRowsRead = { rows: own.value, stamp };
  }
  // @limit measured: 16 hex characters are 64 bits of SHA-256; the provider accounts one machine holds, so two collide after about 2^32 names
  return createHash("sha256")
    .update(pi)
    .update("\u0000")
    .update(ownRowsRead.rows)
    .digest("hex")
    .slice(0, 16);
};

const JsonSchema = z.record(z.string(), z.record(z.string(), z.unknown()));
type Json = z.infer<typeof JsonSchema>;

/** pi's or OpenCode's own store at `path`, read off the loop; empty when absent or unreadable. */
const readJson = async (path: string): Promise<Json> => {
  try {
    return JsonSchema.parse(JSON.parse(await readFile(path, "utf8")));
  } catch {
    return {};
  }
};

const writeJson = async (path: string, value: Json): Promise<void> => {
  await makeFolder(dirname(path), { mode: 0o700 });
  await writeStateFile(path, JSON.stringify(value, null, 2), { mode: 0o600 });
};

/** pi's entry as pi-ai's credential, or undefined for one CawCo does not hold. */
const piCredentialOf = (
  entry: Record<string, unknown>
): HeldCredential | undefined => {
  if (entry.type === "api_key" && typeof entry.key === "string") {
    // A `!command` or `$VAR` key is resolved by pi at request time: not a key to move.
    return RESOLVED_KEY.test(entry.key)
      ? undefined
      : { type: "api_key", key: entry.key };
  }
  if (entry.type !== "oauth") {
    return undefined;
  }
  const oauth = CredentialSchema.safeParse(entry);
  return oauth.success ? oauth.data : undefined;
};

/**
 * An OpenCode 2.0 credential's value as pi-ai's, or undefined for one CawCo
 * does not hold: an external one (a sign-in another program keeps), and
 * CawCo's own marker ({@link OPENCODE_MARKER}). A key keeps what OpenCode
 * keeps beside it (an Azure resource, a Cloudflare account); a sign-in keeps
 * its metadata as pi-ai's fields, ChatGPT's `accountID` as its `accountId`
 * and Copilot's `enterpriseUrl` as it is.
 */
const opencodeCredentialFrom = (
  value: Record<string, unknown>
): HeldCredential | undefined => {
  const metadata = Predicate.isObject(value.metadata)
    ? value.metadata
    : undefined;
  if (
    value.key === OPENCODE_MARKER ||
    value.access === OPENCODE_MARKER ||
    value.refresh === OPENCODE_MARKER
  ) {
    return undefined;
  }
  if (value.type === "key" && typeof value.key === "string") {
    return {
      type: "api_key",
      key: value.key,
      ...(metadata ? { metadata } : {}),
    };
  }
  if (
    value.type === "oauth" &&
    typeof value.access === "string" &&
    typeof value.refresh === "string" &&
    typeof value.expires === "number"
  ) {
    const { accountID, ...rest } = metadata ?? {};
    return {
      ...rest,
      ...(typeof accountID === "string" ? { accountId: accountID } : {}),
      type: "oauth",
      access: value.access,
      refresh: value.refresh,
      expires: value.expires,
    };
  }
  return undefined;
};

/** Whether two credentials are the same grant: the same refresh token, or the same key. */
const sameGrant = (a: HeldCredential, b: HeldCredential): boolean =>
  a.type === "oauth"
    ? b.type === "oauth" && a.refresh === b.refresh
    : b.type === "api_key" && (a.key ?? null) === (b.key ?? null);

/** An entry of a machine's own store as read now, and how to take it out while it is still the one read. */
interface StoreEntry {
  credential: HeldCredential;
  /** Removes the entry when it is still the same grant; false when its store changed it meanwhile, and it stays. */
  drop: () => Promise<boolean>;
}

/** The credential OpenCode uses for `integrationID` on the machine's server, as a store entry. */
const opencodeEntry = async (
  integrationID: string,
  { opencodeAccounts: host }: Pick<AgentPorts, "opencodeAccounts">
): Promise<StoreEntry | undefined> => {
  const found = (await host.ownCredentials()).find(
    (one) => one.integrationID === integrationID
  );
  const credential = found ? opencodeCredentialFrom(found.value) : undefined;
  if (!(found && credential)) {
    return undefined;
  }
  return {
    credential,
    drop: async () => {
      const now = (await host.ownCredentials()).find(
        (one) => one.id === found.id
      );
      const still = now ? opencodeCredentialFrom(now.value) : undefined;
      if (!(still && sameGrant(still, credential))) {
        return false;
      }
      await host.removeOwnCredential(found.id);
      return true;
    },
  };
};

const readPiEntry = async (
  storeProvider: string
): Promise<StoreEntry | undefined> => {
  const path = piStorePath();
  const entry = (await readJson(path))[storeProvider];
  const credential = entry ? piCredentialOf(entry) : undefined;
  return credential
    ? { credential, drop: () => dropPiEntry(path, storeProvider, credential) }
    : undefined;
};

const READ_STORE: Record<
  HomeCredential["store"],
  (
    storeProvider: string,
    ports: Pick<AgentPorts, "opencodeAccounts">
  ) => Promise<StoreEntry | undefined>
> = {
  opencode: opencodeEntry,
  pi: readPiEntry,
};

/** One entry of pi's or OpenCode's own store, read now. */
const readStoreEntry = async (
  store: HomeCredential["store"],
  storeProvider: string,
  ports: Pick<AgentPorts, "opencodeAccounts">
): Promise<StoreEntry | undefined> =>
  await READ_STORE[store](storeProvider, ports);

/** The account provider an OAuth entry in `store` is for, where the store's own id for it differs (its descriptor's `storeOAuthProviders`). */
const oauthProviderIn = (
  store: HomeCredential["store"],
  storeProvider: string
): string | undefined => {
  const providers: Readonly<Record<string, string>> =
    descriptorOf(store).storeOAuthProviders;
  return providers[storeProvider];
};

/** The account provider an entry in a store is for. */
const providerOfEntry = (
  store: HomeCredential["store"],
  storeProvider: string,
  credential: HeldCredential
): string =>
  credential.type === "oauth"
    ? (oauthProviderIn(store, storeProvider) ?? storeProvider)
    : storeProvider;

/**
 * Every credential in pi's and OpenCode's own stores on this machine a CawCo
 * account can hold. A Claude subscription's OAuth there (`anthropic`) is
 * never listed: Anthropic's terms keep it in Claude Code alone, and it stays
 * where it is. One whose provider cannot say who it is (GitHub not
 * answering for a Copilot sign-in) is not listed, and the agent says why.
 */
export const readHomeCredentials = async ({
  opencodeAccounts,
}: Pick<AgentPorts, "opencodeAccounts">): Promise<HomeCredential[]> => {
  const pi = Object.entries(await readJson(piStorePath())).map(
    ([storeProvider, entry]) => ({
      store: "pi" as const,
      storeProvider,
      credential: piCredentialOf(entry),
    })
  );
  // OpenCode's are in the machine's server's database, read in place; a
  // read that fails lists none of them, and says why, while pi's are listed.
  const opencode = (
    await opencodeAccounts.ownCredentials().catch((error: unknown) => {
      moveLog(
        `OpenCode's own sign-ins are not listed: ${error instanceof Error ? error.message : String(error)}`
      );
      return [];
    })
  ).map((one) => ({
    store: "opencode" as const,
    storeProvider: one.integrationID,
    credential: opencodeCredentialFrom(one.value),
  }));
  const entries = [...pi, ...opencode].flatMap(
    ({ store, storeProvider, credential }) =>
      credential && storeProvider !== "anthropic"
        ? [
            {
              store,
              storeProvider,
              credential,
              provider: providerOfEntry(store, storeProvider, credential),
            },
          ]
        : []
  );
  const listed = await Promise.all(
    entries.map(async ({ store, storeProvider, credential, provider }) => {
      const known = await withIdentity(provider, credential).catch(
        (error: unknown) => {
          moveLog(
            `${store}'s ${storeProvider} is not listed: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      );
      const identity = known ? identityOf(provider, known) : undefined;
      return identity
        ? [
            {
              store,
              storeProvider,
              provider,
              kind:
                credential.type === "oauth"
                  ? ("oauth" as const)
                  : ("api_key" as const),
              identity,
            },
          ]
        : [];
    })
  );
  return listed.flat();
};

const moveLog = (line: string): void => {
  console.log(`[move-login] ${line}`);
};

/** A borrowed sign-in answers while its access token, refreshed by its lender only, has time left. */
const borrowedAnswers = async (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<string | undefined> => {
  await freshen(accountId, ports);
  const now = readHeld(accountId);
  return now?.credential.type === "oauth" && now.credential.expires > Date.now()
    ? undefined
    : "the borrowed sign-in has run out";
};

/**
 * Whether the account answers with the credential just written: ChatGPT's
 * usage endpoint for a ChatGPT sign-in, OpenCode Go's for its key, pi-ai's
 * own request auth for any other OAuth sign-in (refreshed by it if it has
 * run out), a borrowed sign-in by its time left ({@link borrowedAnswers}),
 * and the store giving the key back for any other key (no provider-neutral
 * endpoint answers for a key without spending it).
 * Undefined when it answers; else why not.
 */
const answers = async (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<string | undefined> => {
  const held = readHeld(accountId);
  if (!held) {
    return "the account's store holds nothing";
  }
  if (held.provider === "openai-codex" && held.credential.type === "oauth") {
    await freshen(accountId, ports);
    const now = readHeld(accountId);
    if (now?.credential.type !== "oauth") {
      return "the refreshed sign-in is gone";
    }
    const claims = chatgptClaims(now.credential.access);
    const read = claims.accountId
      ? await readChatgptUsage(now.credential.access, claims.accountId)
      : { ok: false as const, error: "the token names no ChatGPT account" };
    return read.ok ? undefined : read.error;
  }
  if (held.credential.type === "api_key") {
    if (held.provider === "opencode-go") {
      const go = await fetchOpenCodeGoLimits(held.credential.key ?? null);
      return go?.error ?? undefined;
    }
    return held.credential.key ? undefined : "the store gave no key back";
  }
  if (lenderOf(held.credential)) {
    return await borrowedAnswers(accountId, ports);
  }
  const auth = await (
    await runtimeOf(accountId, held.provider)
  )
    .getAuth(held.provider)
    .catch(() => undefined);
  return auth
    ? undefined
    : `pi-ai gives no request auth for ${held.provider} from it`;
};

/** What a credential's move into an account reaches out through: the hub for a lender's fresh token, and OpenCode's own store. */
type HomePorts = Pick<AgentPorts, "borrowAsk" | "opencodeAccounts">;

/**
 * Moves one credential out of pi's or OpenCode's own store into an account:
 * written into the account's store, checked to answer, and only then removed
 * from the store it came from, if that entry is still the one moved. Any
 * failure before that empties the account's store and leaves the original as
 * it was.
 */
export const moveHomeCredential = async (
  accountId: string,
  ports: HomePorts,
  store: HomeCredential["store"],
  storeProvider: string,
  expected: AccountIdentity
): Promise<HomeLoginMoved> => {
  const entry = await readStoreEntry(store, storeProvider, ports);
  const read = entry?.credential;
  // Already moved: a hub that stopped while the move ran asks for it again.
  const held = read ? undefined : readHeld(accountId);
  const heldAs = held ? identityOf(held.provider, held.credential) : undefined;
  if (heldAs && sameIdentity(heldAs, expected)) {
    moveLog(
      `already moved: account ${accountId} holds ${store}'s ${storeProvider}`
    );
    return { store: "the account's credential file" };
  }
  if (!(entry && read)) {
    throw new Error(
      `${store}'s own store on this machine holds no ${storeProvider} credential CawCo can hold; nothing was moved.`
    );
  }
  const provider = providerOfEntry(store, storeProvider, read);
  // Who it is, asked of the provider where its token says nobody, and kept
  // on it in the account's store.
  const credential = await withIdentity(provider, read);
  const identity = identityOf(provider, credential);
  if (!(identity && sameIdentity(identity, expected))) {
    throw new Error(
      `${store}'s ${storeProvider} credential on this machine is not ${expected.email} any more; nothing was moved.`
    );
  }
  if (readHeld(accountId)) {
    throw new Error(
      "The account already holds a credential on this machine; nothing was moved."
    );
  }
  moveLog(`writing ${store}'s ${storeProvider} into account ${accountId}`);
  await serial(accountId, () => writeHeld(accountId, { provider, credential }));
  const undo = async (why: string): Promise<never> => {
    await serial(accountId, () => writeHeld(accountId, undefined));
    moveLog(`not moved, the account's copy removed: ${why}`);
    throw new Error(
      `${why} Nothing was moved; ${store}'s own ${storeProvider} on this machine is as it was.`
    );
  };
  const refused = await answers(accountId, ports).catch((error: unknown) =>
    error instanceof Error ? error.message : String(error)
  );
  if (refused) {
    // Its own sign-in does not answer: nothing moves, and the hub lends the
    // account's working one here when another machine holds it.
    await serial(accountId, () => writeHeld(accountId, undefined));
    moveLog(
      `not moved, the account's copy removed: it did not answer: ${refused}`
    );
    return { store: "nothing", expired: refused };
  }
  if (!(await entry.drop())) {
    return undo(`${store} changed its own ${storeProvider} during the move.`);
  }
  moveLog(`moved; ${store}'s own store no longer holds ${storeProvider}`);
  return { store: "the account's credential file" };
};

/**
 * The pi entry a move took, removed from pi's store when it is still the one
 * taken (the same refresh token, the same key); false when pi changed it
 * meanwhile, and it stays.
 */
const dropPiEntry = async (
  path: string,
  storeProvider: string,
  taken: HeldCredential
): Promise<boolean> => {
  const now = await readJson(path);
  const entry = now[storeProvider];
  const still = entry ? piCredentialOf(entry) : undefined;
  if (!(still && sameGrant(still, taken))) {
    return false;
  }
  const { [storeProvider]: _moved, ...rest } = now;
  await writeJson(path, rest);
  return true;
};

/**
 * A machine whose own sign-in of the account's identity expired
 * ({@link HomeLoginMoved.expired}) runs on the account's working one, lent
 * by `lender`: the lent access token written into the account's store here
 * (never a refresh token), checked to answer, and then the expired entry
 * removed from its store, as a move removes the entry it took.
 */
export const borrowAccount = async (
  accountId: string,
  ports: HomePorts,
  lender: string,
  lent: LentAccess,
  store: HomeCredential["store"],
  storeProvider: string,
  expected: AccountIdentity
): Promise<HomeLoginMoved> => {
  const entry = await readStoreEntry(store, storeProvider, ports);
  const read = entry?.credential;
  const held = readHeld(accountId);
  const heldAs = held ? identityOf(held.provider, held.credential) : undefined;
  if (!read && held && heldAs && sameIdentity(heldAs, expected)) {
    moveLog(
      `already borrowed: account ${accountId} holds ${store}'s ${storeProvider}`
    );
    return { store: "the account's credential file" };
  }
  if (!(entry && read)) {
    throw new Error(
      `${store}'s own store on this machine holds no ${storeProvider} credential; nothing was borrowed.`
    );
  }
  const provider = providerOfEntry(store, storeProvider, read);
  const identity = identityOf(provider, read);
  if (
    !(
      identity &&
      sameIdentity(identity, expected) &&
      sameIdentity(lent.identity, expected)
    ) ||
    lent.provider !== provider
  ) {
    throw new Error(
      `The lent sign-in is not ${store}'s own ${storeProvider} (${expected.email}); nothing was borrowed.`
    );
  }
  if (held) {
    throw new Error(
      "The account already holds a credential on this machine; nothing was borrowed."
    );
  }
  moveLog(`writing the account ${accountId}'s sign-in, lent by ${lender}`);
  await serial(accountId, () =>
    writeHeld(accountId, {
      provider,
      credential: borrowedCredential(lender, lent),
    })
  );
  const undo = async (why: string): Promise<never> => {
    await serial(accountId, () => writeHeld(accountId, undefined));
    moveLog(`not borrowed, the account's copy removed: ${why}`);
    throw new Error(
      `${why} Nothing was borrowed; ${store}'s own ${storeProvider} on this machine is as it was.`
    );
  };
  const refused = await answers(accountId, ports).catch((error: unknown) =>
    error instanceof Error ? error.message : String(error)
  );
  if (refused) {
    return undo(`The lent sign-in did not answer: ${refused}.`);
  }
  if (!(await entry.drop())) {
    return undo(`${store} changed its own ${storeProvider} meanwhile.`);
  }
  moveLog(
    `borrowed; ${store}'s own store no longer holds its expired ${storeProvider}`
  );
  return { store: "the account's credential file" };
};

/**
 * Drops an account's store here: its sign-in signed out (`signOut`), or, when
 * its credential is another account's now, nothing signed out.
 */
const dropStore = async (
  accountId: string,
  ports: Pick<AgentPorts, "opencodeAccounts">,
  signOut: boolean
): Promise<void> => {
  endSignIn(accountId);
  await carryOutOpencode(accountId, ports);
  const held = signOut ? readHeld(accountId) : undefined;
  // A borrowed sign-in is its lender's grant: dropped here, never signed out.
  // A provider pi-ai does not keep (an Antigravity key, agy's own) has
  // nothing to sign out there, and its harness's home goes with the dir.
  if (held && !lenderOf(held.credential) && piAiKeeps(held.provider)) {
    await (await runtimeOf(accountId, held.provider)).logout(held.provider);
  }
  runSync(
    Effect.forEach(
      [...runSync(Cache.keys(runtimes))].filter((key) =>
        key.startsWith(`${accountId}\u0000`)
      ),
      (key) => Cache.invalidate(runtimes, key),
      { discard: true }
    )
  );
  await removeAccount(accountId);
};

/**
 * A sign-in made into `from` came out as `into`, an account that already is
 * `expected` ({@link CONTROL_JOIN_PROVIDER_ACCOUNT}). When `into` already
 * holds a credential here, `from`'s is a second grant of the same person:
 * signed out through pi-ai and dropped. Else it moves into `into`'s store,
 * checked to answer there ({@link answers}) before `from`'s store is dropped;
 * one that does not answer stays where it was.
 */
export const joinProviderAccount = async (
  from: string,
  into: string,
  expected: AccountIdentity,
  ports: HomePorts
): Promise<AccountJoinedOn> => {
  const held = readHeld(from);
  if (!held) {
    throw new Error("The sign-in's store on this machine holds nothing.");
  }
  const identity = identityOf(held.provider, held.credential);
  if (!(identity && sameIdentity(identity, expected))) {
    throw new Error(`The sign-in on this machine is not ${expected.email}.`);
  }
  if (readHeld(into)) {
    await forgetProviderAccount(from, ports);
    moveLog(
      `${from} joined ${into}: ${into}'s own sign-in kept, ${from}'s signed out`
    );
    return { outcome: "kept" };
  }
  await serial(into, () => writeHeld(into, held));
  const refused = await answers(into, ports).catch((error: unknown) =>
    error instanceof Error ? error.message : String(error)
  );
  if (refused) {
    await serial(into, () => writeHeld(into, undefined));
    throw new Error(
      `${expected.email}'s sign-in did not answer as ${into}'s: ${refused}. It stays where it was.`
    );
  }
  await dropStore(from, ports, false);
  moveLog(`${from} joined ${into}: its sign-in is ${into}'s here now`);
  return { outcome: "moved" };
};

// ── OpenCode: each account's own server and its store ─────────────────

/**
 * Put in an account's OpenCode credential where the refresh token of a
 * sign-in whose refresh token rotates would be: pi-ai stays its only
 * refresher, and the agent puts each fresh access token on the server ahead
 * of its expiry. A refresh OpenCode tried with it would fail at the provider.
 */
const OPENCODE_MARKER = "cawco-account";

/**
 * The OpenCode 2.0 sign-in method each sign-in OpenCode has its own provider
 * code for is put under (`GET /api/integration` on 2.0.28: `openai`'s
 * `chatgpt-browser`, the Codex sign-in pi-ai's is; `github-copilot`'s and
 * `xai`'s `device`). Any other sign-in's access token goes in as a key, which
 * is how OpenCode sends a key to a provider it has no sign-in code for.
 */
const OAUTH_METHODS: Readonly<Record<string, string>> = {
  openai: "chatgpt-browser",
  "github-copilot": "device",
  xai: "device",
};

/** An OpenCode 2.0 credential (`Credential.CreateInput`'s `integrationID` and `value`). */
export interface OpencodeCredential {
  integrationID: string;
  value:
    | { type: "key"; key: string; metadata?: Record<string, unknown> }
    | {
        type: "oauth";
        methodID: string;
        access: string;
        refresh: string;
        expires: number;
        metadata?: Record<string, unknown>;
      };
}

/**
 * The account's credential as OpenCode 2.0 takes it, once under each
 * OpenCode provider the account opens (core `providersOpenedBy`: an
 * OpenCode Go key under Go's and Zen's); none for a key the account holds
 * none of. Under each:
 * - a key: the key, with what OpenCode kept beside it;
 * - ChatGPT and xAI: the access token and its expiry (and ChatGPT's account),
 *   with {@link OPENCODE_MARKER} for the refresh token they rotate;
 * - Copilot: the GitHub token as both, which does not rotate, expiring never;
 * - any other sign-in: its access token as the key.
 */
export const opencodeCredentialsOf = (held: Held): OpencodeCredential[] =>
  providersOpenedBy("opencode", held.provider).flatMap((integrationID) => {
    const one = opencodeCredentialUnder(held, integrationID);
    return one ? [one] : [];
  });

/** The account's credential as OpenCode 2.0 takes it under `integrationID` ({@link opencodeCredentialsOf}). */
const opencodeCredentialUnder = (
  held: Held,
  integrationID: string
): OpencodeCredential | undefined => {
  const { credential } = held;
  if (credential.type === "api_key") {
    const { key, metadata } = credential;
    return key
      ? {
          integrationID,
          value: { type: "key", key, ...(metadata ? { metadata } : {}) },
        }
      : undefined;
  }
  const methodID = OAUTH_METHODS[integrationID];
  if (!methodID) {
    return { integrationID, value: { type: "key", key: credential.access } };
  }
  if (integrationID === "github-copilot") {
    const { enterpriseUrl } = credential;
    return {
      integrationID,
      value: {
        type: "oauth",
        methodID,
        refresh: credential.refresh,
        access: credential.refresh,
        expires: 0,
        ...(typeof enterpriseUrl === "string" && enterpriseUrl
          ? { metadata: { enterpriseUrl } }
          : {}),
      },
    };
  }
  // 2.0.28's ChatGPT method sends `metadata.accountID` as its
  // `chatgpt-account-id` header (its openai plugin: `u?.metadata?.accountID`).
  const accountID =
    integrationID === "openai"
      ? ((typeof credential.accountId === "string"
          ? credential.accountId
          : null) ?? chatgptClaims(credential.access).accountId)
      : null;
  return {
    integrationID,
    value: {
      type: "oauth",
      methodID,
      access: credential.access,
      refresh: OPENCODE_MARKER,
      expires: credential.expires,
      ...(accountID ? { metadata: { accountID } } : {}),
    },
  };
};

/**
 * The provider settings a key carries (pi-ai's `ApiKeyCredential.env`: "Provider-scoped
 * environment/config values such as Cloudflare account/gateway ids"), for its
 * OpenCode server's environment: OpenCode reads Google Vertex's project and
 * location, Bedrock's region and SAP's deployment only from there
 * (provider/provider.ts 343-369, 550-598, 620-629 at v1.18.34). Each account
 * has its own server, so two accounts' settings never meet.
 */
export const opencodeAccountEnv = (
  accountId: string
): Record<string, string> => {
  const credential = readHeld(accountId)?.credential;
  return credential?.type === "api_key" ? { ...credential.env } : {};
};

/**
 * The entries CawCo kept in OpenCode 1.x's own store before each account had
 * a server of its own (`cawco-account` as a key or an access token, which made
 * OpenCode run CawCo's plugin for the provider): removed, so the machine's
 * own OpenCode server lists only the sign-ins really there. A real entry is
 * never touched. It runs as the agent starts, before 2.0 first converts the
 * 1.x database, which imports this file's entries into its credentials
 * (`import_legacy_credentials`), so no marker becomes a credential there.
 * The file that plugin read each session's account from
 * (`opencode-accounts-<hub>.json` beside the session credentials) goes too.
 */
export const dropOpencodeMarkers = Effect.fn("dropOpencodeMarkers")(
  function* () {
    const stale = (yield* Effect.promise(() =>
      readdir(sessionIdentityDir()).catch((): string[] => [])
    )).filter(
      (file) => file.startsWith("opencode-accounts-") && file.endsWith(".json")
    );
    yield* fromPromise(() =>
      Promise.all(
        stale.map((file) =>
          rm(join(sessionIdentityDir(), file), { force: true })
        )
      )
    );
    const path = join(opencodeDataDir(), "auth.json");
    const store = yield* fromPromise(() => readJson(path));
    const kept = Object.fromEntries(
      Object.entries(store).filter(
        ([, entry]) =>
          entry.key !== OPENCODE_MARKER && entry.access !== OPENCODE_MARKER
      )
    );
    if (Object.keys(kept).length !== Object.keys(store).length) {
      yield* fromPromise(() => writeJson(path, kept));
      yield* Effect.logInfo(
        "[accounts] OpenCode's own store no longer holds CawCo's account markers"
      );
    }
  }
);

// ── The providers an account can be for ─────────────────────────────────

/**
 * pi-ai's OAuth sign-ins that ask for a device code, in pi-ai 1.0.1
 * (dist/auth/oauth/*.js notify `device_code`): finishable from any device.
 * openrouter's is a localhost callback; pi-ai's `openai` OAuth is a second
 * ChatGPT flow, and ChatGPT is `openai-codex` here.
 */
const DEVICE_CODE = new Set([
  "openai-codex",
  "github-copilot",
  "xai",
  "kimi-coding",
  "meta",
  "radius",
]);

/** pi-ai's providers on this machine (its own and those models.json adds), with how each signs in. */
export const piProviders = async () => {
  const runtime = await ModelRuntime.create({ refreshOnCreate: false });
  return runtime.getProviders().map((provider) => {
    const oauth = Boolean(provider.auth.oauth) && provider.id !== "openai";
    return {
      id: provider.id,
      name: provider.name || provider.id,
      oauth,
      deviceCode: oauth && DEVICE_CODE.has(provider.id),
      key: Boolean(provider.auth.apiKey),
    };
  });
};
