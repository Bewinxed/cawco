/**
 * Each account's windows on this machine, read wherever the provider exposes
 * them, with the account's one credential: Claude's `api/oauth/usage`
 * (agent usage/anthropic.ts), ChatGPT's `wham/usage` (usage/chatgpt.ts),
 * OpenCode Go's `zen/go/v1/usage` (usage/opencode-go.ts), and an Antigravity
 * Google sign-in's through agy's own `/usage` in its home (usage/agy.ts),
 * where agy holds the sign-in and CawCo never reads it. Every 5 minutes
 * while the account is signed in here, shortly after each turn a session
 * runs on it (at most once a minute), and when the hub asks for one account
 * now ({@link readAccountUsage}). Every other provider exposes none: no
 * windows, and so no dials and no at-limit moves, though placement still
 * works. A credential is read at call time for one request and never logged.
 *
 * What a provider has on an account's limits beside their use, unused resets
 * and notices (core usage/types.ts `LimitOffers`), goes with every reading.
 * The resets are asked for once an hour ({@link asksResets}), and the
 * readings between carry the ones held.
 *
 * A read that fails keeps the last good windows, with their time, and says
 * why ({@link ProviderAccountReading.error}); the hub keeps that reading.
 */
import type {
  AccountResetUse,
  ProviderAccountReading,
} from "@cawco/core/accounts";
import { failureOf } from "@cawco/core/detach";
import { makeJoin } from "@cawco/core/effect/join";
import { accountIds, credentialAccountIds } from "@cawco/core/paths/claude";
import type { SpawnPayload } from "@cawco/core/protocol";
import { HOUR_MS } from "@cawco/core/time";
import type {
  LimitNotice,
  LimitReset,
  LimitResetOutcome,
  LimitWindow,
} from "@cawco/core/usage/types";
import { windowKey } from "@cawco/core/usage/windows";
import { Cause, Clock, Duration, Effect, Fiber } from "effect";
import type { AgentPorts } from "./agent-ports";
import { runFork, runPromise, thrownOf } from "./daemon-runtime";
import type { HarnessContext } from "./harness";
import { machineProviderAccountReports } from "./harnesses/agy-signin";
import { agyAccountIds } from "./harnesses/agy-store-files";
import {
  credentialStamp,
  freshened,
  lookAtSignIn,
  readHeld,
} from "./provider-accounts";
import { agyUsage } from "./usage/agy";
import { anthropicUsage, useAnthropicReset } from "./usage/anthropic";
import { chatgptClaims, chatgptUsage, useChatgptReset } from "./usage/chatgpt";
import { openCodeGoLimits } from "./usage/opencode-go";

/** How often a signed-in account's windows are read with nothing running on it. */
const PROVIDER_READ_INTERVAL_MS = 5 * 60_000;

/** How long after a turn ends its account's windows are read: one read for a burst of turns. */
const AFTER_TURN_MS = 3000;

/**
 * The least time between an account's reads that turns set going: Claude
 * Code's own (it answers a usage read from a snapshot younger than a
 * minute, 2.1.325), so a busy account is not read at every turn's end.
 */
const TURN_READ_SPACING_MS = 60_000;

/**
 * How often an account's unused resets are asked for: they change when the
 * provider grants one or the person uses one, days apart (Claude Code keeps
 * its own answer for three days, 2.1.330).
 */
const RESETS_INTERVAL_MS = HOUR_MS;

/** The providers of a pi-ai credential store whose windows CawCo can read. */
const METERED = new Set(["openai-codex", "opencode-go"]);

const last = new Map<string, ProviderAccountReading>();
const attempted = new Map<string, number>();
/** Each account's resets last asked for: when, and the limits it stood at then ({@link limitsAt}). */
const resetsAsked = new Map<string, { at: number; limits: string }>();
/** The accounts whose last read failed while it asked for their resets: the next asks for the windows alone, so the resets never cost them. */
const resetsFailed = new Set<string>();
/** Each account's read set going by a turn's end, while it waits to start ({@link readAccountSoon}). */
const soon = new Map<string, Fiber.Fiber<void>>();
/** Each account's read under way: a second ask joins it. */
const inFlight = makeJoin<string, ProviderAccountReading | undefined>();
/** Each reset's use under way, by the id it is sent under: a second press joins it. */
const using = makeJoin<string, AccountResetUse>();

/** The limits `accountId` stood at in its last reading. */
const limitsAt = (accountId: string): string =>
  JSON.stringify(
    (last.get(accountId)?.windows ?? [])
      .filter((window) => window.percent >= 100)
      .map(windowKey)
  );

/**
 * Whether the read due at `now` asks for the account's resets: once an hour,
 * and once more as it comes to a limit or leaves one, where one can start or
 * stop being usable.
 */
const asksResets = (accountId: string, now: number): boolean => {
  const asked = resetsAsked.get(accountId);
  return (
    !asked ||
    now - asked.at >= RESETS_INTERVAL_MS ||
    asked.limits !== limitsAt(accountId)
  );
};

/**
 * OpenCode Go's windows as the windows placement and at-limit read: its
 * rolling window is the `session` one, its weekly the `weekly_all`.
 */
const goWindows = (windows: LimitWindow[]): LimitWindow[] =>
  windows.map((window) => {
    if (window.kind === "rolling") {
      return { ...window, kind: "session" };
    }
    return window.kind === "weekly"
      ? { ...window, kind: "weekly_all" }
      : window;
  });

type Read =
  | {
      ok: true;
      notices?: LimitNotice[];
      plan: string | null;
      /** Absent where they were not asked for: the ones held stand. */
      resets?: LimitReset[];
      windows: LimitWindow[];
    }
  | { ok: false; error: string };

/** The account's ChatGPT sign-in, its token fresh: what a request on it is sent with, or why there is none. */
const chatgptSignIn = Effect.fn("chatgptSignIn")(function* (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
) {
  // A refresh that fails leaves the token as it is; the read says the rest.
  yield* freshened(accountId, ports, true).pipe(Effect.ignore);
  const now = readHeld(accountId);
  if (now?.credential.type !== "oauth") {
    return {
      ok: false,
      error: "the account holds no ChatGPT sign-in here",
    } as const;
  }
  const token = now.credential.access;
  const { accountId: chatgptId } = chatgptClaims(token);
  return chatgptId
    ? ({ ok: true, chatgptId, token } as const)
    : ({ ok: false, error: "the token names no ChatGPT account" } as const);
});

const readWindows = Effect.fn("readWindows")(function* (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">,
  resets: boolean
) {
  if (accountIds().includes(accountId)) {
    return yield* anthropicUsage(accountId, resets);
  }
  if (agyAccountIds().includes(accountId)) {
    return yield* agyUsage(accountId);
  }
  const held = readHeld(accountId);
  if (!(held && METERED.has(held.provider))) {
    return;
  }
  if (held.provider === "openai-codex") {
    const signIn = yield* chatgptSignIn(accountId, ports);
    return signIn.ok
      ? yield* chatgptUsage(signIn.token, signIn.chatgptId, resets)
      : (signIn satisfies Read);
  }
  if (held.credential.type !== "api_key") {
    return {
      ok: false,
      error: "the account holds no OpenCode Go key here",
    } satisfies Read;
  }
  const go = yield* openCodeGoLimits(held.credential.key ?? null);
  if (!go) {
    return {
      ok: false,
      error: "the account holds no OpenCode Go key here",
    } satisfies Read;
  }
  return go.error && !go.stale
    ? ({ ok: false, error: go.error } satisfies Read)
    : ({
        ok: true,
        plan: "OpenCode Go",
        windows: goWindows(go.windows),
      } satisfies Read);
});

/** One read of the account, kept as its last good one when it answered. */
const readOne = Effect.fn("readOne")(function* (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
) {
  const startedAt = yield* Clock.currentTimeMillis;
  attempted.set(accountId, startedAt);
  const alone = resetsFailed.delete(accountId);
  const resets = !alone && asksResets(accountId, startedAt);
  // Any way the read fails, a defect among them, is its answer: the last
  // good windows stand, with why.
  const failedRead = (error: unknown) =>
    Effect.succeed<Read>({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    });
  const read: Read | undefined = yield* readWindows(
    accountId,
    ports,
    resets
  ).pipe(Effect.catch(failedRead), Effect.catchDefect(failedRead));
  if (!read) {
    return;
  }
  const prior = last.get(accountId);
  if (!read.ok) {
    if (resets) {
      resetsFailed.add(accountId);
    }
    return {
      accountId,
      windows: prior?.windows ?? [],
      plan: prior?.plan ?? null,
      readAt: prior?.readAt ?? 0,
      error: read.error,
    } satisfies ProviderAccountReading;
  }
  const reading: ProviderAccountReading = {
    accountId,
    offers: {
      notices: read.notices ?? [],
      resets: read.resets ?? prior?.offers?.resets ?? [],
    },
    windows: read.windows,
    plan: read.plan,
    readAt: yield* Clock.currentTimeMillis,
    error: null,
  };
  last.set(accountId, reading);
  if (read.resets) {
    resetsAsked.set(accountId, { at: startedAt, limits: limitsAt(accountId) });
  }
  return reading;
});

/**
 * Reads one account's windows now, joining a read of it already under way;
 * undefined for an account whose provider has none, or that has no store
 * here. The hub's on-demand read (core accounts/controls.ts
 * `CONTROL_READ_ACCOUNT_USAGE`) and the beats alike.
 */
const accountUsage = (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Effect.Effect<ProviderAccountReading | undefined> =>
  inFlight.run(accountId, readOne(accountId, ports));

/** The promise edge of {@link accountUsage}. */
export const readAccountUsage = (
  accountId: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<ProviderAccountReading | undefined> =>
  runPromise(accountUsage(accountId, ports));

/** Sends the use of one of the account's resets to its provider; `refused` where it has no sign-in here to send it on. */
const sendReset = Effect.fn("sendReset")(function* (
  accountId: string,
  reset: string,
  request: string,
  ports: Pick<AgentPorts, "borrowAsk">
) {
  if (accountIds().includes(accountId)) {
    return yield* useAnthropicReset(accountId, reset, request);
  }
  if (readHeld(accountId)?.provider !== "openai-codex") {
    return "refused" satisfies LimitResetOutcome;
  }
  const signIn = yield* chatgptSignIn(accountId, ports);
  return signIn.ok
    ? yield* useChatgptReset(signIn.token, signIn.chatgptId, reset, request)
    : ("refused" satisfies LimitResetOutcome);
});

/**
 * Uses one of the account's unused resets, at the person's own press (core
 * accounts/controls.ts `CONTROL_USE_ACCOUNT_RESET`; nothing else in CawCo
 * calls it), then reads its windows and its resets anew. What stops it
 * before it is sent is `refused`.
 */
export const useAccountReset = (
  accountId: string,
  reset: string,
  request: string,
  ports: Pick<AgentPorts, "borrowAsk">
): Promise<AccountResetUse> =>
  runPromise(
    using.run(
      request,
      Effect.gen(function* () {
        const outcome = yield* sendReset(accountId, reset, request, ports).pipe(
          Effect.catch((error) =>
            Effect.logWarning(
              `[provider-usage] ${accountId}: its reset was not used: ${error.message}`
            ).pipe(Effect.as<LimitResetOutcome>("refused"))
          )
        );
        resetsAsked.delete(accountId);
        resetsFailed.delete(accountId);
        // Its own read, never one under way from before the use.
        const reading = yield* readOne(accountId, ports);
        return { outcome, reading: reading ?? null };
      })
    )
  );

/** Every metered account whose last read is 5 minutes old or more, read now. */
export const dueProviderAccounts = Effect.fn("dueProviderAccounts")(function* (
  ports: Pick<AgentPorts, "borrowAsk">
) {
  const now = yield* Clock.currentTimeMillis;
  const due = [
    ...new Set([
      ...accountIds(),
      ...credentialAccountIds(),
      ...agyAccountIds(),
    ]),
  ].filter(
    (accountId) =>
      now - (attempted.get(accountId) ?? 0) >= PROVIDER_READ_INTERVAL_MS
  );
  const readings = yield* Effect.forEach(
    due,
    (accountId) => accountUsage(accountId, ports),
    { concurrency: "unbounded" }
  );
  return readings.filter(
    (one): one is ProviderAccountReading => one !== undefined
  );
});

/** A borrowed sign-in's fresh token asked for on a session's line to the hub. */
const borrowThrough = (
  emit: HarnessContext["emit"]
): Pick<AgentPorts, "borrowAsk"> => ({
  borrowAsk: (frame) => emit({ verb: "frames", machineId: "", payload: frame }),
});

/**
 * A turn on the account just ended: its windows are read shortly, once for a
 * burst and no sooner than {@link TURN_READ_SPACING_MS} after its last read,
 * and sent on `emit`, the session's line to the hub. The wait is a fiber of
 * its own, interrupted by the next turn's end while it still waits; once
 * the read starts, it runs to its end.
 */
const readAccountSoon = (
  accountId: string,
  emit: HarnessContext["emit"]
): void => {
  const waiting = soon.get(accountId);
  if (waiting) {
    runFork(Fiber.interrupt(waiting));
  }
  const spaced =
    (attempted.get(accountId) ?? 0) + TURN_READ_SPACING_MS - Date.now();
  const read = Effect.sleep(
    Duration.millis(Math.max(AFTER_TURN_MS, spaced))
  ).pipe(
    Effect.andThen(
      Effect.sync(() => {
        soon.delete(accountId);
      })
    ),
    Effect.andThen(
      accountUsage(accountId, borrowThrough(emit)).pipe(
        Effect.tap((reading) =>
          Effect.sync(() => {
            if (reading) {
              emit({
                verb: "usage",
                machineId: "",
                payload: { accounts: [reading] },
              });
            }
          })
        ),
        // Once it has started, a later turn's end does not cut it short.
        Effect.uninterruptible
      )
    ),
    // A wait cut short by the next turn's end says nothing; a read that failed says why.
    Effect.catchCause((cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.void
        : Effect.logWarning(
            `[provider-usage] ${accountId}: ${failureOf(thrownOf(cause))}`
          )
    ),
    Effect.asVoid
  );
  soon.set(accountId, runFork(read));
};

/** The machine's OpenCode Go key, for the usage screens' per-machine Go reading: its first Go account's. */
export const machineGoKey = (): string | null => {
  for (const accountId of credentialAccountIds()) {
    const held = readHeld(accountId);
    if (
      held?.provider === "opencode-go" &&
      held.credential.type === "api_key"
    ) {
      return held.credential.key ?? null;
    }
  }
  return null;
};

/**
 * A turn on the account was refused its credential: its sign-in is looked at
 * ({@link lookAtSignIn}), and the hub hears where every account here stands
 * then, moved or not, as it holds this one signed out until it does.
 */
const lookAndSay = (
  accountId: string,
  used: string | undefined,
  emit: HarnessContext["emit"]
): void => {
  runFork(
    lookAtSignIn(accountId, used, borrowThrough(emit)).pipe(
      Effect.tap((looked) =>
        Effect.sync(() => {
          if (looked) {
            emit({
              verb: "usage",
              machineId: "",
              payload: { signins: machineProviderAccountReports() },
            });
          }
        })
      )
    )
  );
};

/** A session on an account: each turn's end reads the account's windows shortly after, and one its provider refused the credential has the sign-in looked at ({@link lookAndSay}). */
export const withAccountReads = (
  spec: SpawnPayload,
  ctx: HarnessContext
): HarnessContext => {
  const account = spec.accountDir?.accountId;
  if (!account) {
    return ctx;
  }
  // The credential the turn under way began on.
  let used = credentialStamp(account);
  return {
    ...ctx,
    frame: (message) => {
      ctx.frame(message);
      if (message.type === "result" && message.credentialRefused) {
        lookAndSay(account, used, ctx.emit);
      }
    },
    busy: (active) => {
      if (active) {
        used = credentialStamp(account);
      }
      ctx.busy(active);
      if (!active) {
        readAccountSoon(account, ctx.emit);
      }
    },
  };
};
