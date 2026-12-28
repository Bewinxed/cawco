import {
  type Account,
  type AccountCheck,
  type AccountIdentity,
  type AccountKind,
  type AccountOverage,
  type AccountProbe,
  type AccountProvider,
  type AccountReading,
  type AccountReport,
  type AccountSignin,
  accountNameAmong,
  CLAUDE_PROVIDER,
  extraUsageOn,
  type ProviderAccountReading,
  type RefusalVerdict,
  type SessionAccountRead,
  type SigninState,
  sameIdentity,
} from "@cawco/core/accounts";
import { type BackoffPolicy, backoffWait } from "@cawco/core/backoff";
import { makeJoin } from "@cawco/core/effect/join";
import { AGY_PROVIDER } from "@cawco/core/harness/agy-account";
import { catalogHarnessOf } from "@cawco/core/model-names";
import { ModelInfoSchema } from "@cawco/core/stored-shapes";
import { HOUR_MS, MINUTE_MS } from "@cawco/core/time";
import {
  type ObservedRateLimitInfo,
  observedReading,
} from "@cawco/core/usage/observed";
import {
  type ClaudeExtraUsage,
  type ClaudeLimits,
  type LimitNotice,
  type OpenCodeGoLimits,
  READING_CURRENT_MS,
  type UsageLimitsResponse,
} from "@cawco/core/usage/types";
import {
  bearing,
  sameReset,
  standingWindows,
  windowKey,
} from "@cawco/core/usage/windows";
import { accountsWords } from "@cawco/core/words/accounts";
import { z } from "zod";
import type { DbShape } from "./db";
import type { CatalogReader } from "./db/accounts";
import { keptAs } from "./stored-json";

/**
 * The hub's half of accounts: where each is signed in, as machines report it,
 * and what its sessions' Claude Code says about its limits.
 */

/** Asks a machine's Claude harness for one account dir's initialize response; undefined when it could not say. */
export type AccountProber = (
  machineId: string,
  account: string
) => Promise<AccountProbe | undefined>;

/** Keeps what a session's Claude Code said of its account as it started: its plan. */
export const keepReading = (
  db: DbShape,
  accountId: string,
  read: SessionAccountRead,
  at = Date.now()
): void => {
  if (read.subscriptionType !== undefined) {
    db.accounts.putReading(
      accountId,
      { subscription: read.subscriptionType },
      at
    );
  }
};

/** A catalog as Claude Code's model list gives it. */
const MODELS = z.array(ModelInfoSchema);

/** The agent build `machineId` registered with, as a catalog's reader; undefined when it named none. */
const readerOn = (
  db: DbShape,
  machineId: string
): CatalogReader | undefined => {
  const build = db.machineFactsOf(machineId)?.build;
  if (!build) {
    return;
  }
  return build.commit
    ? { version: build.version, commit: build.commit }
    : { version: build.version };
};

/**
 * Whether `now`, the build a machine runs, is newer than `held`, the build
 * that read the account's catalog: then what its probe reads may have
 * changed (efc89f7b9b taught Antigravity's to read every model's context
 * window), so the catalog is read again at once. A catalog with no reader
 * kept was read before readers were, by an older build. Release versions
 * order by semver (`0.1.13-nightly.8786+efc89f7b9b`); two of one version
 * (a checkout's package version, which every commit shares) are told apart
 * by commit. A machine that named no build says nothing of it.
 */
const readByOlder = (
  held: CatalogReader | undefined,
  now: CatalogReader | undefined
): boolean => {
  if (!now) {
    return false;
  }
  if (!held) {
    return true;
  }
  const order = Bun.semver.order(now.version, held.version);
  return order > 0 || (order === 0 && now.commit !== held.commit);
};

/**
 * Keeps what a probe on `machineId` read of an account: its models, as its
 * catalog (replacing the one before, rows and all), with the agent build
 * that read it, and its plan. The models are
 * Claude Code's own list, taken into CawCo's type here (hub stored-json.ts
 * `keptAs`): a field its release adds is left out and said, and an effort
 * level it adds is kept as the string it is (`ModelInfo` holds the list's
 * effort words as Claude Code's, unenumerated), so neither makes the
 * catalog's write refuse.
 */
export const keepProbe = (
  db: DbShape,
  machineId: string,
  accountId: string,
  probe: AccountProbe,
  at = Date.now()
): void => {
  if (probe.models.length > 0) {
    db.accounts.putCatalog(
      accountId,
      keptAs(MODELS, probe.models, "the account's model list"),
      readerOn(db, machineId),
      at
    );
  }
  keepReading(db, accountId, probe, at);
};

/**
 * `account` with its organization id, read from its own store: a Claude
 * account named before ids were read has none, and the first read of its own
 * login that names one (a machine's report on its dir, a probe of it, its
 * sign-in's answer) fills it in. Matched by the store, which is the
 * account's, never by identity; only a login of the same email fills it, as
 * another email's org is no org of this account's. Any other account as it
 * is.
 */
export const withOrgIdFrom = (
  db: DbShape,
  account: Account,
  read: AccountIdentity
): Account => {
  const held = account.identity;
  if (
    !held ||
    held.orgId ||
    !read.orgId ||
    held.email.toLowerCase() !== read.email.toLowerCase()
  ) {
    return account;
  }
  const identity = { ...held, orgId: read.orgId };
  db.accounts.setIdentity(account.id, identity);
  console.log(
    `[accounts] ${accountNameAmong(account, db.accounts.list())}'s organization is ${read.orgId} (${read.organization || "unnamed"}), as its own login reads it; one identity is that email in that organization from now on.`
  );
  return { ...account, identity };
};

/** The {@link uncompared} lines already said, so a store read each minute says its line once. */
const saidUncompared = new Set<string>();

/**
 * Says, once per thing read, that `identity` could not be compared with any
 * account's: it names no organization id (an agent older than `orgId`, or a
 * read that names none), and an org's name is never taken for its id.
 */
export const uncompared = (identity: AccountIdentity, what: string): void => {
  const line = `[accounts] ${what} is ${identity.email}${identity.organization ? ` in ${identity.organization}` : ""}, but names no organization id, so it couldn't be compared with this hub's accounts: it is taken as nobody's.`;
  if (!saidUncompared.has(line)) {
    saidUncompared.add(line);
    console.warn(line);
  }
};

/** What one step of a reconcile did. */
interface Squared {
  changed: boolean;
  failed: boolean;
}

/**
 * The provider's account of `identity`: the one already signed in as it,
 * else one made now with no nickname (it goes by its email). Machines signed
 * in as the same identity share one account.
 */
export const accountOfIdentity = (
  db: DbShape,
  identity: AccountIdentity,
  kind: AccountKind,
  provider: AccountProvider
): Account => {
  if (!identity.orgId) {
    uncompared(identity, "A login moving into CawCo");
  }
  return (
    db.accounts.byIdentity(provider, identity) ??
    db.accounts.create({ provider, kind, identity })
  );
};

/**
 * How old an account's catalog may be before a session starting on it reads
 * it again ({@link refreshCatalog}). Ours: a model Claude Code adds or drops
 * reaches the pickers within the hour, at one probe an hour per account in
 * use.
 */
const CATALOG_FRESH_MS = HOUR_MS;

/** How a {@link refreshCatalog} went. */
type CatalogRead = "held" | "read" | "failed";

/** The probe each account's catalog waits on now: one at a time per account, shared by every read that asks meanwhile. */
const probing = makeJoin<string, CatalogRead>();

/**
 * How long after its `attempt`th failure in a row (from 0) a probe of an
 * account is tried again: 30 s, doubling to 30 minutes. The one schedule
 * for a probe that failed, whoever asked for it: a machine's account sync
 * (account-probes.ts `syncAccounts`) and a session's stale catalog
 * ({@link refreshCatalog}). What fails a probe (a locked login keychain, a
 * machine that does not answer, Claude Code refusing initialize) is a state
 * that outlasts the next session's start, and the catalog held serves the
 * pickers meanwhile, so the wait grows to half an hour rather than meeting
 * every start with another probe that fails.
 */
export const PROBE_RETRIES: BackoffPolicy = {
  firstMs: MINUTE_MS / 2,
  mostMs: 30 * MINUTE_MS,
  // About a day at its cap: a machine's next accounts report starts over.
  giveUp: { afterTries: 55 },
};
const probeRetryDelay = (attempt: number): number =>
  backoffWait(PROBE_RETRIES, attempt + 1);

/** Each account whose last probe failed: how many failed in a row, and when one may be tried again. */
const probeFailures = new Map<string, { attempt: number; until: number }>();

/** Reads the account's models through a probe of its dir on `machineId`, kept only when the dir still answers as the account. */
const probeCatalog = async (
  db: DbShape,
  machineId: string,
  account: Account,
  probe: AccountProber
): Promise<CatalogRead> => {
  const read = await probe(machineId, account.id);
  if (!read) {
    const attempt = (probeFailures.get(account.id)?.attempt ?? -1) + 1;
    probeFailures.set(account.id, {
      attempt,
      until: Date.now() + probeRetryDelay(attempt),
    });
    return "failed";
  }
  probeFailures.delete(account.id);
  const held = read.identity
    ? withOrgIdFrom(db, account, read.identity).identity
    : null;
  // A Claude probe is kept when its dir answers as the account. An
  // Antigravity probe names nobody (CawCo never reads its Google token):
  // its home is the account's own, so what it lists is the account's.
  const answersAsAccount = read.identity
    ? held !== null && sameIdentity(read.identity, held)
    : account.provider !== CLAUDE_PROVIDER;
  if (answersAsAccount) {
    keepProbe(db, machineId, account.id, read);
  }
  return "read";
};

/**
 * The account's catalog, read through a probe of its dir on `machineId`
 * when the hub has none, when the one it has was read by an older agent
 * build than `machineId` runs now ({@link readByOlder}), or (`stale`) when it
 * has one older than {@link CATALOG_FRESH_MS}. A probe names no model, so its list is the
 * account's own; a session's initialize lists models around the session's
 * model (core `SessionAccountRead`) and is never kept as one. A stale one
 * whose last probe failed is not probed again until {@link probeRetryDelay}
 * has passed. `held`: no probe ran; `failed`: the probe could not be read,
 * which the caller retries, and the catalog held stays.
 */
export const refreshCatalog = (
  db: DbShape,
  machineId: string,
  account: Account,
  probe: AccountProber,
  when: "missing" | "stale"
): Promise<CatalogRead> => {
  const held = db.accounts
    .catalogs()
    .find((one) => one.accountId === account.id);
  const now = Date.now();
  const current =
    held &&
    !readByOlder(
      db.accounts.catalogReader(account.id),
      readerOn(db, machineId)
    ) &&
    (when === "missing" || now - held.readAt < CATALOG_FRESH_MS);
  if (held && (current || now < (probeFailures.get(account.id)?.until ?? 0))) {
    return Promise.resolve("held");
  }
  // The promise edge of the account's one probe: this module's callers are
  // promise code, and it is given no lifetime of the hub's to run it on.
  return probing.runPromise(account.id, () =>
    probeCatalog(db, machineId, account, probe)
  );
};

/**
 * Where one account dir stands, as its `auth status` read it for the
 * machine's latest report: signed out, signed in as its account (the first sign-in names the
 * account), or signed in as someone else (`mismatch`). `uncompared`: signed
 * in as an identity that names no organization id, which says nothing of
 * whose it is, so the store is left as it was, as an unread one is.
 */
const dirState = (
  db: DbShape,
  account: Account,
  report: AccountReport
): SigninState | "uncompared" => {
  if (report.provider && report.provider !== account.provider) {
    return "mismatch";
  }
  // A provider's credential that names nobody (a sign-in with no email) is
  // signed in as whoever it is; only one that names someone can mismatch.
  if (report.loggedIn && !report.identity && report.provider) {
    return "signed-in";
  }
  if (!(report.loggedIn && report.identity)) {
    return "signed-out";
  }
  if (!report.identity.orgId) {
    uncompared(
      report.identity,
      `${accountNameAmong(account, db.accounts.list())}'s store`
    );
    return "uncompared";
  }
  if (!account.identity) {
    // One identity is one account: a fresh account's store signed in as
    // another account's identity is not named after it. The sign-in's own
    // answer joins it into that account (account-signin.ts `joinExisting`); until
    // then it is signed in as nobody of its own.
    if (db.accounts.byIdentity(account.provider, report.identity, account.id)) {
      return "signed-out";
    }
    db.accounts.setIdentity(account.id, report.identity);
    return "signed-in";
  }
  const held = withOrgIdFrom(db, account, report.identity).identity;
  return held && sameIdentity(held, report.identity) ? "signed-in" : "mismatch";
};

/**
 * Where one account store on `machineId` stands for a pass of a report
 * received at `receivedAt`, and whether the pass writes it. A sign-in settled
 * since the report came in stands. One the hub signed out when a session met
 * its credential refused for good (`reason`, ask-routing.ts `settleRefusal`)
 * stands too, reason and all, while the store reads signed in or signed out:
 * the store still holds that credential, which `auth status` reads as
 * signed in, so only a sign-in through CawCo brings it back. Signed in as
 * someone else is news, and is written.
 */
const squaredState = (
  db: DbShape,
  machineId: string,
  account: Account,
  report: AccountReport,
  receivedAt: number
): { state: SigninState; write: boolean } => {
  const here = db.accounts
    .signins()
    .find((one) => one.accountId === account.id && one.machineId === machineId);
  if (here && here.checkedAt > receivedAt) {
    return { state: here.state, write: false };
  }
  const state = dirState(db, account, report);
  if (state === "uncompared") {
    return { state: here?.state ?? "signed-out", write: false };
  }
  if (here?.state === "signed-out" && here.reason !== null) {
    return state === "mismatch"
      ? { state, write: true }
      : { state: "signed-out", write: false };
  }
  return { state, write: true };
};

/**
 * Squares the account sign-ins on `machineId` with what its agent just read
 * from every account store there of one kind: Claude's config dirs
 * (`claude`), or every other provider's credential stores (`providers`). Who
 * each store is signed in as decides its sign-in, every time, except one
 * settled since the report came in (`receivedAt`): a sign-in finished, or an
 * earlier pass of this same report, while it waited behind a probe; or one
 * the hub signed out on a refused credential ({@link squaredState}). A
 * store the report names `unread` (Claude Code gave no answer for it) is
 * left exactly as it was: no answer moves no sign-in. True when anything
 * changed; `failed` when a Claude catalog probe it needed could not be read,
 * which the caller retries.
 */
export const reconcileAccounts = async (
  db: DbShape,
  machineId: string,
  scope: "claude" | "providers",
  { reports, unread }: { reports: AccountReport[]; unread: string[] },
  receivedAt: number,
  probe: AccountProber
): Promise<Squared> => {
  const store = db.accounts;
  const ofScope = (account: Account | undefined): account is Account =>
    account !== undefined &&
    (account.provider === CLAUDE_PROVIDER) === (scope !== "providers");
  const mine = store
    .signins()
    .filter(
      (one) => one.machineId === machineId && ofScope(store.get(one.accountId))
    );
  // Read afresh each time: a pass waits on probes, and a sign-in can settle
  // while it does.
  const settledSince = (accountId: string) =>
    store
      .signins()
      .find(
        (one) =>
          one.accountId === accountId &&
          one.machineId === machineId &&
          one.checkedAt > receivedAt
      );
  let changed = false;
  let failed = false;

  for (const report of reports) {
    const found = store.get(report.account);
    if (!ofScope(found)) {
      continue;
    }
    const { state, write } = squaredState(
      db,
      machineId,
      found,
      report,
      receivedAt
    );
    const account = store.get(found.id) ?? found;
    if (write) {
      changed =
        store.putSignin({ accountId: account.id, machineId, state }) || changed;
    }
    // An account whose models are each account's own (core
    // `catalogHarnessOf`: Claude's, Antigravity's) has them read once it is
    // signed in, and again on the first report after its machine moves to
    // a newer build ({@link readByOlder}), as each new connection's first
    // report is taken. Claude's sessions read theirs again once stale
    // (agent-socket account-readings.ts); an Antigravity account's are read
    // again here, on its machine's next report past the hour.
    if (state === "signed-in" && catalogHarnessOf(account.provider)) {
      const read = await refreshCatalog(
        db,
        machineId,
        account,
        probe,
        account.provider === CLAUDE_PROVIDER ? "missing" : "stale"
      );
      failed = failed || read === "failed";
    }
  }

  // An account store the machine no longer has is an account it is not
  // signed in to. One it has and could not read is not gone.
  for (const signin of mine) {
    const gone =
      signin.state !== "signed-out" &&
      !settledSince(signin.accountId) &&
      !unread.includes(signin.accountId) &&
      !reports.some((report) => report.account === signin.accountId);
    if (gone) {
      changed = store.putSignin({ ...signin, state: "signed-out" }) || changed;
    }
  }
  return { changed, failed };
};

/**
 * A Claude account refused for good ({@link claudeCredentialRefused}): the
 * words its session met, and how far the refusal reaches. `machine`: the
 * credential one machine holds, which another machine's sign-in of the same
 * account does not share. `account`: the account's own access, refused
 * whatever credential asks.
 */
export interface ClaudeRefusal {
  reach: "machine" | "account";
  reason: string;
}

/** How far each refusing `SDKAssistantMessageError` reaches ({@link claudeCredentialRefused}). */
const REFUSAL_REACH = new Map<string, ClaudeRefusal["reach"]>([
  ["authentication_failed", "machine"],
  ["oauth_org_not_allowed", "account"],
]);

/**
 * Whether Claude Code's error in place of an answer refused its account for
 * good, read on the message's own `error` alone (the Agent SDK's
 * `SDKAssistantMessageError`), the message's words its reason:
 * - `authentication_failed`: the API turned down this machine's credential
 *   (revoked, or a refresh that can't succeed). Reach `machine`.
 * - `oauth_org_not_allowed`: the API refused Claude Code's subscription
 *   access for the account's organization, whatever credential asks. Claude
 *   Code raises it only on a 401 or 403 whose message says "OAuth
 *   authentication is currently not allowed for this organization" (2.1.308
 *   `h3t`, 2.1.311 `$9t`); its words are 2.1.311's "can't use your Claude
 *   subscription, usually because a payment is past due" for a Pro or Max
 *   credential, and "Your organization has disabled Claude subscription
 *   access for Claude Code" otherwise (2.1.311 `j2o`; 2.1.308 says the
 *   second for all). On 2026-11-04 one Max account met it on edge-runner
 *   (2.1.308) and on build-box (2.1.311), each on its own credential. Reach
 *   `account`.
 * Every other error (`server_error` among them, a refresh another of its
 * processes held as well as a server's failure) says nothing of the
 * account, and is no sign-out.
 */
export const claudeCredentialRefused = (
  error: string | undefined,
  text: string
): ClaudeRefusal | undefined => {
  const reach = error ? REFUSAL_REACH.get(error) : undefined;
  return reach
    ? { reach, reason: text.trim() || "Claude Code's sign-in was refused" }
    : undefined;
};

/**
 * Signs `accountId` out where `refusal` reaches ({@link ClaudeRefusal}): on
 * `machineId` alone, or on every machine it is signed in on. Each keeps the
 * refusal's words as its reason, and stays signed out whatever its store
 * reads until it is signed in again through CawCo ({@link squaredState}):
 * placement, the at-limit controller and the rebalancer take only an
 * account signed in on the session's machine. Answers the machines it
 * signed out now.
 */
export const signOutRefused = (
  db: DbShape,
  machineId: string,
  accountId: string,
  refusal: ClaudeRefusal
): string[] => {
  const out = db.accounts
    .signins()
    .filter(
      (one) =>
        one.accountId === accountId &&
        one.state === "signed-in" &&
        (refusal.reach === "account" || one.machineId === machineId)
    )
    .map((one) => one.machineId);
  for (const machine of out) {
    db.accounts.putSignin({
      accountId,
      machineId: machine,
      state: "signed-out",
      reason: refusal.reason,
      refusalReach: refusal.reach,
    });
  }
  return out;
};

/**
 * Signs `accountId` out on `machineId`, its sign-in just refused there, until
 * the machine's next word on it ({@link squaredState}: a sign-out with no
 * reason stands no longer than that): its agent looks at the sign-in, whose
 * token may have been refused with the sign-in still good, and reports it
 * either way. Answers the machine when this signed it out now.
 */
export const signOutUntilRead = (
  db: DbShape,
  machineId: string,
  accountId: string
): string[] =>
  db.accounts
    .signins()
    .some(
      (one) =>
        one.accountId === accountId &&
        one.machineId === machineId &&
        one.state === "signed-in"
    ) && db.accounts.putSignin({ accountId, machineId, state: "signed-out" })
    ? [machineId]
    : [];

/** How often an account Claude Code refused account-wide is checked again ({@link refusalsDue}). */
export const REFUSAL_CHECK_EVERY_MS = HOUR_MS;

/** The sign-ins of `accountId` an account-wide refusal signed out: the ones a check that is answered brings back. */
const refusedAccountWide = (db: DbShape, accountId: string): AccountSignin[] =>
  db.accounts
    .signins()
    .filter(
      (one) =>
        one.accountId === accountId &&
        one.state === "signed-out" &&
        one.refusalReach === "account"
    );

/**
 * The accounts refused account-wide whose last check (kept with the
 * account, `refusal_checked_at`, so a hub restart keeps the clock) is
 * {@link REFUSAL_CHECK_EVERY_MS} old by `now`, or that were never checked.
 */
export const refusalsDue = (db: DbShape, now: number): string[] => {
  const refused = new Set(
    db.accounts
      .signins()
      .filter(
        (one) => one.state === "signed-out" && one.refusalReach === "account"
      )
      .map((one) => one.accountId)
  );
  return [...refused].filter((accountId) => {
    const at = db.accounts.refusalCheckedAt(accountId);
    return at === null || now - at >= REFUSAL_CHECK_EVERY_MS;
  });
};

/**
 * One machine's answer to a check's turn as the account (core
 * `AccountCheck`), or `unread` with why there was none (offline, no answer
 * in time, its control failed): no verdict.
 */
export type RefusalCheckAnswer = AccountCheck | { kind: "unread"; why: string };

/** Runs a check's turn as `accountId` on `machineId` (server.ts, {@link CONTROL_CHECK_ACCOUNT}). */
export type RefusalChecker = (
  machineId: string,
  accountId: string
) => Promise<RefusalCheckAnswer>;

/**
 * Checks whether Claude Code still refuses `accountId` account-wide: one
 * turn as the account (`check`) on a machine its refusal signed out, which
 * still holds its credential, each `online` one in turn until one gives a
 * verdict. The first that is answered brings every such sign-in back,
 * signed in, its reason gone: placement takes the account again. The same
 * refusal ({@link claudeCredentialRefused}, reach `account`) keeps them out,
 * their reason Claude Code's words now. Anything else (a machine offline,
 * no answer in time, another error) is no verdict from that machine. The
 * check's time is kept with the account once a machine is asked
 * ({@link refusalsDue}). A refusal of one machine's credential (reach
 * `machine`) is never checked: it comes back on a sign-in.
 */
export const checkRefusal = async (
  db: DbShape,
  accountId: string,
  check: RefusalChecker,
  online: (machineId: string) => boolean,
  machineName: (machineId: string) => string,
  now = Date.now()
): Promise<RefusalVerdict> => {
  const out = refusedAccountWide(db, accountId);
  if (out.length === 0) {
    return { kind: "not-refused" };
  }
  const machines = out.map((one) => one.machineId).filter(online);
  if (machines.length === 0) {
    return {
      kind: "none",
      why: accountsWords.problem.checkWhy.noMachine,
    };
  }
  db.accounts.setRefusalCheckedAt(accountId, now);
  const whys: string[] = [];
  for (const machineId of machines) {
    const answer = await check(machineId, accountId);
    if (answer.kind === "answered") {
      // Read again: a sign-in may have settled one while the turn ran.
      const back = refusedAccountWide(db, accountId).map(
        (one) => one.machineId
      );
      for (const machine of back) {
        db.accounts.putSignin({
          accountId,
          machineId: machine,
          state: "signed-in",
        });
      }
      return { kind: "back", machines: back };
    }
    if (answer.kind === "unread") {
      whys.push(answer.why);
      continue;
    }
    const word = claudeCredentialRefused(answer.error, answer.text);
    if (word?.reach !== "account") {
      const text = answer.text.trim();
      whys.push(
        text
          ? accountsWords.problem.checkWhy.said(
              text,
              machineName(machineId),
              answer.error
            )
          : accountsWords.problem.checkWhy.answered(
              answer.error,
              machineName(machineId)
            )
      );
      continue;
    }
    for (const one of refusedAccountWide(db, accountId)) {
      db.accounts.putSignin({
        accountId,
        machineId: one.machineId,
        state: "signed-out",
        reason: word.reason,
        refusalReach: "account",
      });
    }
    return { kind: "refused", reason: word.reason };
  }
  return { kind: "none", why: whys.join("; ") };
};

/** Why extra usage is off, by Claude Code's `overageDisabledReason`, in words. */
const OFF_REASONS: Record<string, string> = {
  overage_not_provisioned: "not set up for this account",
  no_limits_configured: "not set up for this account",
  org_level_disabled: "turned off by the organization",
  org_service_level_disabled: "turned off by the organization",
  org_level_disabled_until: "turned off by the organization for now",
  seat_tier_level_disabled: "turned off for this seat",
  member_level_disabled: "turned off for this member",
  out_of_credits: "out of credits",
  seat_tier_zero_credit_limit: "no credit allowed for this seat",
  group_zero_credit_limit: "no credit allowed for this group",
  member_zero_credit_limit: "no credit allowed for this member",
};

/**
 * Extra usage as the account's last `rate_limit_event` said: on while
 * requests past the plan may run as extra usage (`overageStatus` allowed or
 * allowed with a warning), off when they are refused.
 */
const extraUsageOf = (
  overage: AccountOverage | null
): ClaudeExtraUsage | null => {
  if (!overage?.status) {
    return overage?.inUse
      ? { on: true, inUse: true, offReason: null, resetsAt: overage.resetsAt }
      : null;
  }
  const on = extraUsageOn(overage);
  return {
    on,
    inUse: overage.inUse,
    offReason:
      on || !overage.disabledReason
        ? null
        : (OFF_REASONS[overage.disabledReason] ?? null),
    resetsAt: overage.resetsAt,
  };
};

/**
 * An account's reading, as it stands at `now` (db `readings`), as
 * `ClaudeLimits`. A window whose reset passed while the reading is current
 * is that kind's fresh one, its next reset a span from now (core
 * `bearing`). The reading is stale, as of its time, once it is
 * {@link READING_CURRENT_MS} old. With no window standing it says why:
 * `signedIn`, the account is signed in on some machine, so a reading can
 * still come; `fault`, why its reads fail ({@link whyUnread}).
 */
const limitsOf = (
  reading: AccountReading | undefined,
  signedIn: boolean,
  fault: string | undefined,
  now: number
): ClaudeLimits => {
  const base = {
    extraUsage: extraUsageOf(reading?.overage ?? null),
    fetchedAt: reading?.lastSeenAt ?? now,
    subscription: reading?.subscription ?? null,
  };
  const windows = bearing(
    reading?.windows ?? [],
    undefined,
    now,
    reading?.windowKinds ?? null
  );
  if (reading && windows.length > 0) {
    return {
      ...base,
      stale: now - reading.lastSeenAt >= READING_CURRENT_MS,
      error: null,
      errorKind: null,
      windows,
    };
  }
  const none = { ...base, stale: false, windows: [] };
  if (!signedIn) {
    return { ...none, error: "not signed in", errorKind: "not-signed-in" };
  }
  if (fault !== undefined) {
    return { ...none, error: fault, errorKind: "unread" };
  }
  // Its provider named its windows once, and none of them stands now.
  return reading?.windowKinds?.length
    ? { ...none, error: accountsWords.limitsTooOld, errorKind: "unread" }
    : { ...none, error: "no reading yet", errorKind: "no-reading" };
};

/**
 * The account that speaks for a machine where a choice needs one Claude
 * account there (its default model's catalog), out of sign-ins already read:
 * the first account signed in there.
 */
const speakerAmong = (
  signins: readonly AccountSignin[],
  claude: ReadonlySet<string>,
  machineId: string
): string | undefined =>
  signins.find(
    (one) =>
      one.machineId === machineId &&
      one.state === "signed-in" &&
      claude.has(one.accountId)
  )?.accountId;

/** The ids of the Claude accounts. */
const claudeAccounts = (db: DbShape): Set<string> =>
  new Set(
    db.accounts
      .list()
      .filter((account) => account.provider === CLAUDE_PROVIDER)
      .map((account) => account.id)
  );

/** {@link speakerAmong}, reading the sign-ins for one machine's answer. */
export const machineAccount = (
  db: DbShape,
  machineId: string
): string | undefined =>
  speakerAmong(db.accounts.signins(), claudeAccounts(db), machineId);

/** A session as its account is read off it. */
interface SessionOnAccount {
  accountId: string | null;
  machineId: string;
}

/**
 * The accounts as one read sees them: each account's reading, and where
 * each is signed in. Read once per pass over the sessions, never once per
 * session: a board is thousands of rows, and reading every session again for
 * each of them is what held the hub's one thread for minutes once its first
 * account existed (nightly 2069, 2026-10-08).
 */
const accountsView = (db: Pick<DbShape, "accounts">, now: number) => {
  const readings = new Map(
    db.accounts.readings(now).map((reading) => [reading.accountId, reading])
  );
  const signedIn = Map.groupBy(
    db.accounts.signins().filter((one) => one.state === "signed-in"),
    (one) => one.accountId
  );
  return {
    limits: (accountId: string): ClaudeLimits => {
      const signins = signedIn.get(accountId) ?? [];
      return limitsOf(
        readings.get(accountId),
        signins.length > 0,
        whyUnread(signins),
        now
      );
    },
  };
};

/** `accountId`'s limits as they stand at `now`: what the hub's words of one account read (account-tools.ts). */
export const accountLimits = (
  db: Pick<DbShape, "accounts">,
  accountId: string,
  now: number
): ClaudeLimits => accountsView(db, now).limits(accountId);

/**
 * The limits each session runs under (its account's), read off one read of
 * the accounts: take one per pass over the sessions and ask it for each.
 */
export const sessionLimitsReader = (
  db: DbShape,
  now = Date.now()
): ((row: SessionOnAccount) => ClaudeLimits | undefined) => {
  const view = accountsView(db, now);
  return (row) => (row.accountId ? view.limits(row.accountId) : undefined);
};

/** A machine's OpenCode Go plan as its last reading still says it at `now`, by the rule of every account's ({@link limitsOf}). */
const goPlanAt = (plan: OpenCodeGoLimits, now: number): OpenCodeGoLimits => {
  const windows = bearing(
    standingWindows(plan.windows, plan.fetchedAt, now),
    undefined,
    now,
    plan.windows.map(windowKey)
  );
  return {
    ...plan,
    windows,
    stale: plan.stale || now - plan.fetchedAt >= READING_CURRENT_MS,
    error:
      plan.error ??
      (windows.length === 0 && plan.windows.length > 0
        ? accountsWords.limitsTooOld
        : null),
  };
};

/**
 * What the usage screens read (`/api/usage/limits`, and the `kind: 'usage'`
 * frame): each Claude account's and each Antigravity account's own limits,
 * by account; and each machine's OpenCode Go plan, read with its own key.
 */
export const usageLimits = (
  db: DbShape,
  now = Date.now()
): UsageLimitsResponse => {
  const view = accountsView(db, now);
  const goByMachine = new Map(
    db.listUsageLimits().map((row) => [row.machineId, row.openCodeGo])
  );
  const accounts = db.accounts.list();
  const limitsOfProvider = (provider: string) =>
    accounts
      .filter((account) => account.provider === provider)
      .map((account) => ({
        accountId: account.id,
        limits: view.limits(account.id),
      }));
  return {
    claude: limitsOfProvider(CLAUDE_PROVIDER),
    antigravity: limitsOfProvider(AGY_PROVIDER),
    openCodeGo: db.machineFacts().flatMap((agent) => {
      const plan = goByMachine.get(agent.machineId);
      return plan
        ? [
            {
              machineId: agent.machineId,
              hostname: agent.hostname,
              plan: goPlanAt(plan, now),
            },
          ]
        : [];
    }),
  };
};

/**
 * A turn on `accountId`, on a harness that reports every move of its
 * account's windows (descriptor `reportsLimitMoves`), ended at `at` on `machineId` with no report
 * of its limits: Claude Code emits a `rate_limit_event` whenever a window's
 * rounded percent or reset moves, so the account's windows still stood
 * then. Taken only from a machine the account is signed in on, as its
 * reports are (server.ts, `rate_limit_event`). True when the reading's
 * time moved.
 */
export const confirmReading = (
  db: DbShape,
  accountId: string,
  machineId: string,
  at: number
): boolean => {
  const signedIn = db.accounts
    .signins()
    .some(
      (one) =>
        one.accountId === accountId &&
        one.machineId === machineId &&
        one.state === "signed-in"
    );
  return signedIn && db.accounts.confirmReading(accountId, at) !== undefined;
};

/** Why each account's read last failed on a machine, by "<account> <machine>", until a read there succeeds. */
const readsFailing = new Map<string, string>();

/** An account's reads on one machine, as {@link readsFailing} keys them. */
const readsOn = (one: { accountId: string; machineId: string }): string =>
  `${one.accountId} ${one.machineId}`;

/** Why the reads of the account signed in by `signins` fail, on the first of its machines that says; undefined while none fails. */
const whyUnread = (signins: readonly AccountSignin[]): string | undefined =>
  signins.map((one) => readsFailing.get(readsOn(one))).find(Boolean);

/**
 * What each account's provider says of its limits, as its last reading
 * said: every reading carries it whole (agent usage/anthropic.ts), so
 * nothing of it is kept past the hub's own run.
 */
const noticesHeld = new Map<string, LimitNotice[]>();

/** What `accountId`'s provider says of its limits, as last read. */
export const noticesOn = (accountId: string): readonly LimitNotice[] =>
  noticesHeld.get(accountId) ?? [];

/**
 * An account's windows as one of its machines just read them from the
 * provider's own usage endpoint. Kept only while the account is signed in
 * there; a failed read keeps the last reading as it was, with its time, says
 * why in the log, and is why its limits aren't known once that reading no
 * longer counts ({@link limitsOf}).
 *
 * The read is the provider's whole answer at `readAt`, so it is the
 * account's from then on: its windows replace the ones held (percents that
 * went down included, as a usage reset at claude.ai lowers them), its
 * window set is the account's, and its bench is what it says: every bench
 * the account had ends, and each window at its limit benches the account,
 * for the model the window is scoped to (none: every model), until it
 * resets. A plan the read did not name keeps the one held.
 *
 * Claude's windows also come between reads, from each `rate_limit_event`
 * ({@link noteRateLimit}): the two are laid over each other in the order
 * they reach the hub, each a word on the account at its arrival. An event
 * after a read lays its windows over the read's, and never lowers a window's
 * percent within the same reset (an older header): after a reset at
 * claude.ai, only the next read lowers it, and every turn's end on the
 * account brings one (agent provider-usage.ts). True when the reading
 * moved.
 */
export const noteProviderReading = (
  db: DbShape,
  machineId: string,
  reading: ProviderAccountReading
): boolean => {
  const signedIn = db.accounts
    .signins()
    .some(
      (one) =>
        one.accountId === reading.accountId &&
        one.machineId === machineId &&
        one.state === "signed-in"
    );
  if (!signedIn) {
    return false;
  }
  const failing = readsOn({ accountId: reading.accountId, machineId });
  if (reading.error) {
    // Said once while the same read fails the same way, not at every read.
    if (readsFailing.get(failing) !== reading.error) {
      readsFailing.set(failing, reading.error);
      const account = db.accounts.get(reading.accountId);
      const named = account
        ? `${accountNameAmong(account, db.accounts.list())} (${account.id})`
        : reading.accountId;
      console.warn(
        `[accounts] ${named}'s windows could not be read on ${machineId}: ${reading.error}; the last reading stays, from ${reading.readAt > 0 ? new Date(reading.readAt).toISOString() : "no read yet"}. Said again only when its read fails otherwise, or reads again and then fails.`
      );
    }
    return false;
  }
  readsFailing.delete(failing);
  if (reading.notices) {
    noticesHeld.set(reading.accountId, reading.notices);
  }
  // The endpoint answers every window the account has: its set is those.
  db.accounts.putReading(
    reading.accountId,
    {
      windows: reading.windows,
      windowKinds: reading.windows.map(windowKey),
      ...(reading.plan === null ? {} : { subscription: reading.plan }),
    },
    reading.readAt
  );
  const lifted = db.accounts.liftBench(reading.accountId);
  const now = Date.now();
  const benched = reading.windows.flatMap((window) => {
    const until = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
    return window.percent >= 100 && Number.isFinite(until) && until > now
      ? [{ scope: window.scopeLabel, until }]
      : [];
  });
  for (const { scope, until } of benched) {
    db.accounts.setBench(reading.accountId, scope, until);
  }
  const back = lifted.filter(
    (scope) => !benched.some((one) => (one.scope ?? "") === scope)
  );
  if (back.length > 0) {
    console.info(
      `[accounts] ${reading.accountId} is off its bench (${back.map((scope) => scope || "every model").join(", ")}): its windows read on ${machineId} have none at its limit there`
    );
  }
  return true;
};

/**
 * A `rate_limit_event` from a session on `accountId` running `model`: the
 * account's windows move, its overage state with them, and a window that
 * refused a request benches the account (for that model, or for every one)
 * until it resets; a refusal of the usage credits benches it for what the
 * window that sent the request there covers (core `observedReading`).
 *
 * Every session on the account reports, each from the headers of its own
 * latest response, so events arrive out of order: a session whose last
 * response came earlier says a lower percent after another said a higher
 * one. Within one window (same kind, scope and reset) use only accumulates
 * until the reset, so a lower percent there is an older header, and the
 * window keeps the higher reading. The window set the event names (core
 * `ObservedReading.windowKinds`) is the account's whatever its percents:
 * the filter drops older percents, never a window from the set. A live read
 * of the account ({@link noteProviderReading}) knows no such filter: it is
 * the server's answer, and sets every window as it reads.
 */
export const noteRateLimit = (
  db: DbShape,
  accountId: string,
  info: ObservedRateLimitInfo,
  model: string | null,
  now = Date.now()
): void => {
  const held =
    db.accounts.readings().find((one) => one.accountId === accountId)
      ?.windows ?? [];
  const observed = observedReading(info, { model, held, now });
  const newer = observed.windows.filter(
    (window) =>
      !held.some(
        (prior) =>
          prior.kind === window.kind &&
          prior.scopeLabel === window.scopeLabel &&
          sameReset(prior.resetsAt, window.resetsAt) &&
          prior.percent > window.percent
      )
  );
  db.accounts.putReading(
    accountId,
    {
      windows: newer,
      windowKinds: observed.windowKinds,
      ...(observed.overage ? { overage: observed.overage } : {}),
    },
    now
  );
  if (observed.exhausted) {
    const until = observed.exhausted.resetsAt
      ? Date.parse(observed.exhausted.resetsAt)
      : Number.NaN;
    // A refusal that names no reset benches nothing: there is no time to
    // bench it until, and a guessed one would hold a good account out.
    if (Number.isFinite(until) && until > now) {
      db.accounts.setBench(accountId, observed.exhausted.scope, until);
    }
  }
};
