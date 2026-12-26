import { readFile } from "node:fs/promises";
import { boundedRead } from "@cawco/core/effect/bounded";
import { accountClaudeJson, accountConfigDir } from "@cawco/core/paths/claude";
import { secondsOf } from "@cawco/core/time";
import { unhandled } from "@cawco/core/unhandled";
import type {
  LimitNotice,
  LimitReset,
  LimitResetOutcome,
  LimitResetWait,
  LimitWindow,
} from "@cawco/core/usage/types";
import { Clock, Effect, Schema } from "effect";
import { z } from "zod";
import { accountEnv, authStatus, bareEnv, startable } from "../accounts";
import { claudeHostVersion, claudeToStart } from "../claude-version";
import { accountLogin } from "../move-login";
import { requestOf } from "./resets";

/**
 * A Claude subscription's live windows, as Anthropic's usage endpoint
 * answers them for one account's login: the read Claude Code itself makes
 * for its windows (2.1.325's `fetchUtilization` with `read: "windows"`, the
 * one its limit rechecks use; `/usage` asks the same path without
 * `skip_spend`), sent as it sends it:
 *
 *     GET https://api.anthropic.com/api/oauth/usage?skip_spend=1
 *     Authorization: Bearer <claudeAiOauth.accessToken>
 *     anthropic-beta: oauth-2025-04-20
 *     User-Agent: claude-cli/<version> (external, cli)
 *     Content-Type: application/json
 *     Accept: application/json, text/plain, *\/*
 *
 *     {"five_hour":{"utilization":6.0,"resets_at":"…"},"seven_day":{…},
 *      "seven_day_opus":null,"seven_day_sonnet":{…},"extra_usage":{…},
 *      "limits":[{"kind":"session","group":"session","percent":6,
 *        "resets_at":"…","severity":"normal","is_active":true,"scope":null},
 *       {"kind":"weekly_scoped","group":"weekly","percent":40,"resets_at":"…",
 *        "severity":"normal","is_active":false,
 *        "scope":{"model":{"display_name":"Fable"}}}, …]}
 *
 * The windows are the `limits` rows, as the server sent them: Claude Code's
 * own word on them is "Classify a row on this [its `kind`], never on a
 * label", and "a new meter needs no client release" (its `/usage` result
 * schema, 2.1.325). Their kinds are the ones a `rate_limit_event` maps onto
 * (core usage/observed.ts: `session`, `weekly_all`, `weekly_scoped` with
 * the model's `display_name`), so a read and an event name each window
 * alike. A row scoped to a surface (another client's meter, not a model's)
 * limits nothing Claude Code runs, and is left out. A body with no `limits`
 * at all (a server that predates them) is no reading: nothing is guessed
 * from its named fields.
 *
 * The login is Claude Code's own, read from its store for the account's dir
 * (move-login.ts `accountLogin`) at call time for one request and never
 * logged, persisted or returned. CawCo never renews it: Claude Code does,
 * under its own lock, in every process it starts in the dir, the `claude
 * auth status` the agent runs there each minute among them ("sign-in
 * refresh … after a short command such as `claude auth status`", Claude
 * Code 2.1.301). A login past its expiry, or one the endpoint refuses with
 * 401, has that `auth status` run once more and is read again; a second
 * refusal is the answer. A login with no `user:inference` scope is a Console
 * one, which has no plan windows to read; one with no `user:profile` scope
 * (a long-lived setup-token's) is refused by the endpoint, and says so
 * without asking.
 *
 * THE ACCOUNT'S UNUSED RESETS come in the same answer, asked with
 * `cedar_ember=1`, as Claude Code asks for its `/limit-reset` (read whole in
 * 2.1.330's source; 2.1.358 names the same keys):
 *
 *     "cedar_ember":{"eligible":true,"grants":[{"id":"…","resets_total":2,
 *       "resets_left":1,"ends_at":"…","clears":["seven_day"],"paused":false,
 *       "usable_now":true,"use_requires_limit":false,"blocking":[],
 *       "gives_back_weekly":false,"unavailable_reason":null}],
 *       "cooldown_until":null}
 *
 * One is used with ({@link useAnthropicReset}):
 *
 *     POST https://api.anthropic.com/api/organizations/<org>/reset_rate_limits
 *     {"program":"cedar_ember","grant_id":"…","request_id":"…"}
 *     {"result":"reset","resets_left":0,"cleared":["seven_day"]}
 *
 * Neither is documented. A block that doesn't read is no resets, and never
 * costs the windows beside it.
 *
 * WHAT ANTHROPIC SAYS OF A LIMIT (an offer that changes the count) is no part
 * of that answer. Claude Code shows it under the limit's bar from a setting
 * Anthropic serves it, `tengu_rate_limit_promo_notices`, whose last value it
 * keeps in the dir's `.claude.json`. It is read there ({@link accountFile}).
 */

const API_URL = "https://api.anthropic.com";
const WINDOWS_PATH = "/api/oauth/usage?skip_spend=1";
const WITH_RESETS_PATH = "/api/oauth/usage?cedar_ember=1&skip_spend=1";
const ORGANIZATIONS_URL = "https://api.anthropic.com/api/organizations";
/** The program a reset's use names. */
const RESETS_PROGRAM = "cedar_ember";
/** Claude Code's own bound on the read (`timeout:5000`, 2.1.325). */
// @limit external: Claude Code's own bound on the usage read, timeout:5000 (2.1.325)
const TIMEOUT_MS = 5000;
// @limit external: Claude Code's own bound on a reset's use, timeout:25000 (2.1.330)
const USE_TIMEOUT_MS = 25_000;
/** A login this close to its expiry is renewed first: the read would outlive it. */
const EXPIRY_MARGIN_MS = 60_000;

/** Claude Code's OAuth beta, as every request on a claude.ai login sends it. */
const OAUTH_BETA = "oauth-2025-04-20";
/** The scope a claude.ai subscription's login carries: one without it is a Console login. */
const INFERENCE_SCOPE = "user:inference";
/** The scope the usage endpoint asks for. */
const PROFILE_SCOPE = "user:profile";

const LoginSchema = z.object({
  claudeAiOauth: z.object({
    accessToken: z.string().min(1),
    expiresAt: z.number().nullish(),
    scopes: z.array(z.string()).nullish(),
    subscriptionType: z.string().nullish(),
  }),
});
type Login = z.infer<typeof LoginSchema>["claudeAiOauth"];

/** One `limits` row, as Claude Code's own schema for the endpoint's body reads it. */
const RowSchema = z.object({
  kind: z.string(),
  group: z.string(),
  percent: z.number(),
  resets_at: z.string().nullable(),
  severity: z.string(),
  is_active: z.boolean(),
  scope: z
    .object({
      model: z.object({ display_name: z.string() }).nullish(),
      surface: z.object({ display_name: z.string() }).nullish(),
    })
    .nullish(),
});

/** The limits a reset clears, by Claude Code's own names for them; one not here is left out. */
const CLEARED: Readonly<Record<string, LimitReset["clears"][number]>> = {
  five_hour: { group: "session", scopeLabel: null },
  seven_day: { group: "weekly", scopeLabel: null },
  seven_day_opus: { group: "weekly", scopeLabel: "Opus" },
  seven_day_overage_included: { group: "weekly", scopeLabel: "Fable" },
  seven_day_sonnet: { group: "weekly", scopeLabel: "Sonnet" },
};

const Names = z.array(z.string()).catch([]);

/** One of the account's resets, each field read as Claude Code reads it (2.1.330). */
const GrantSchema = z.object({
  id: z.string().min(1),
  resets_total: z.number().int().min(0).catch(0),
  resets_left: z.number().int().min(0),
  ends_at: z.string().nullish().catch(null),
  clears: Names,
  blocking: Names,
  paused: z.boolean().catch(false),
  usable_now: z.boolean().catch(false),
  use_requires_limit: z.boolean().catch(true),
  gives_back_weekly: z.boolean().catch(false),
  unavailable_reason: z.string().nullish().catch(null),
});
type Grant = z.infer<typeof GrantSchema>;

const ResetsSchema = z.object({
  eligible: z.boolean(),
  grants: z.array(z.unknown()).nullish(),
  cooldown_until: z.string().nullish().catch(null),
});

const BodySchema = z.object({
  limits: z.array(RowSchema).nullish(),
  cedar_ember: z.unknown().optional(),
});

const UsedSchema = z.object({
  result: z
    .enum([
      "reset",
      "already_used",
      "not_limited",
      "cooldown",
      "ineligible",
      "unavailable",
    ])
    .catch("unavailable"),
});

const NoticesSchema = z.object({
  tengu_rate_limit_promo_notices: z
    .array(z.object({ bar: z.string(), text: z.string().trim().min(1) }))
    .catch([]),
});

/** What the dir's `.claude.json` holds that this reads: who the login bills, and Anthropic's notices, under either name Claude Code has kept its settings by. */
const FileSchema = z.object({
  oauthAccount: z
    .object({ organizationUuid: z.string().min(1) })
    .nullish()
    .catch(null),
  cachedGrowthBookFeatures: NoticesSchema.nullish().catch(null),
  cachedFeatureFlags: NoticesSchema.nullish().catch(null),
});

/** An ISO time with its zone written: a `resets_at` without one is UTC. */
const ZONED = /(?:Z|[+-]\d{2}:?\d{2})$/iu;

/**
 * A row's reset as {@link LimitWindow.resetsAt} holds it, to the whole
 * second: a `rate_limit_event` names its reset in epoch seconds, and the two
 * name one window's reset alike.
 */
const resetOf = (raw: string | null): string | null => {
  if (!raw) {
    return null;
  }
  const at = Date.parse(ZONED.test(raw) ? raw : `${raw}Z`);
  return Number.isFinite(at)
    ? new Date(Math.floor(at / 1000) * 1000).toISOString()
    : null;
};

/** The rows as windows, each a model's or every model's; a surface's rows left out. */
const windowsOf = (rows: z.infer<typeof RowSchema>[]): LimitWindow[] =>
  rows.flatMap((row) =>
    row.scope?.surface
      ? []
      : [
          {
            kind: row.kind,
            group: row.group,
            percent: row.percent,
            severity: row.severity,
            resetsAt: resetOf(row.resets_at),
            scopeLabel: row.scope?.model?.display_name ?? null,
            isActive: row.is_active,
          },
        ]
  );

/** An ISO moment as epoch ms; null for none, or one that doesn't read. */
const momentOf = (raw: string | null | undefined): number | null => {
  const at = Date.parse(raw ?? "");
  return Number.isFinite(at) ? at : null;
};

/** Why `grant` can't be used now, from its own reason first, as Claude Code words it. */
const waitOf = (grant: Grant, cooling: boolean): LimitResetWait | null => {
  if (grant.usable_now) {
    return null;
  }
  if (grant.paused) {
    return "paused";
  }
  const reason = grant.unavailable_reason;
  if (reason === "needs_limit") {
    return "needs-limit";
  }
  if (reason === "cooldown" || (!reason && cooling)) {
    return "cooldown";
  }
  if (
    reason === "cannot_clear" ||
    reason?.startsWith("blocked_") ||
    (!reason && grant.blocking.length > 0)
  ) {
    return "other-limit";
  }
  return !reason && grant.use_requires_limit ? "needs-limit" : "unavailable";
};

/** The account's unused resets from the answer's block; none for a block that doesn't read, or an account not eligible. */
const resetsOf = (
  account: string,
  block: unknown,
  now: number
): LimitReset[] => {
  const read = ResetsSchema.safeParse(block);
  if (!(read.success && read.data.eligible)) {
    return [];
  }
  const cooling = (momentOf(read.data.cooldown_until) ?? 0) > now;
  return (read.data.grants ?? []).flatMap((raw): LimitReset[] => {
    const grant = GrantSchema.safeParse(raw);
    if (!grant.success || grant.data.resets_left === 0) {
      return [];
    }
    const { data } = grant;
    const endsAt = momentOf(data.ends_at);
    return endsAt !== null && endsAt <= now
      ? []
      : [
          {
            id: data.id,
            clears: data.clears.flatMap((name) => CLEARED[name] ?? []),
            endsAt,
            givesBackWeek: data.gives_back_weekly,
            left: data.resets_left,
            request: requestOf(account, {
              id: data.id,
              left: data.resets_left,
              total: data.resets_total,
            }),
            waits: waitOf(data, cooling),
          },
        ];
  });
};

/** What one read came to: the windows, the plan, Anthropic's notices, and the unused resets where they were asked for; or why there are none. */
export type AnthropicUsageRead =
  | {
      ok: true;
      notices: LimitNotice[];
      plan: string | null;
      resets?: LimitReset[];
      windows: LimitWindow[];
    }
  | Refused;

/** Why an ask of Anthropic came to nothing, in words. */
interface Refused {
  error: string;
  ok: false;
}

/** One try: its answer, a login to renew first (`stale`, with why), or a login with no plan windows (`none`). */
type Try<A> =
  | { kind: "answer"; answer: A | Refused }
  | { kind: "stale"; why: string }
  | { kind: "none" };

const failed = (error: string): Try<never> => ({
  kind: "answer",
  answer: { ok: false, error },
});

/** The login's refusal, as a try: it is renewed, and the ask goes once more. */
const REFUSED_LOGIN: Try<never> = {
  kind: "stale",
  why: "the endpoint refused its login (HTTP 401)",
};

/** A step of the read that failed before the endpoint answered: the login's read, the version's, the request itself. */
class UsageUnread extends Schema.TaggedError<UsageUnread>()("UsageUnread", {
  message: Schema.String,
  cause: Schema.Defect(),
}) {}

/** A failure of a step of the read as a {@link UsageUnread}, its words kept. */
const unread = (cause: unknown): UsageUnread =>
  new UsageUnread({
    message: cause instanceof Error ? cause.message : String(cause),
    cause,
  });

/** A promise step of the read, handed the read's signal, its rejection a {@link UsageUnread}. */
const step = <A>(
  run: (signal: AbortSignal) => Promise<A>
): Effect.Effect<A, UsageUnread> =>
  Effect.tryPromise({ try: run, catch: unread });

/**
 * The account dir's login, as Claude Code keeps it; undefined when it holds
 * none it can read. A parse's own error is never passed on: it quotes the
 * text it read.
 */
const loginOf = Effect.fn("loginOf")(function* (account: string) {
  yield* startable(account, "read for its usage");
  const secret = yield* step(() => accountLogin(account));
  if (!secret) {
    return;
  }
  let stored: unknown;
  try {
    stored = JSON.parse(secret);
  } catch {
    return;
  }
  const parsed = LoginSchema.safeParse(stored);
  return parsed.success ? parsed.data.claudeAiOauth : undefined;
});

/** What the dir's `.claude.json` says ({@link FileSchema}); undefined when there is none to read. */
const accountFile = Effect.fn("accountFile")(function* (account: string) {
  const text = yield* step(() =>
    readFile(accountClaudeJson(account), "utf8")
  ).pipe(Effect.orElseSucceed(() => ""));
  try {
    const read = FileSchema.safeParse(JSON.parse(text));
    return read.success ? read.data : undefined;
  } catch {
    // Being written, or not there: it says nothing now.
  }
});

/** The limits Anthropic's notices name, by the bar Claude Code draws them under. */
const NOTICED: Readonly<Record<string, LimitNotice["group"]>> = {
  five_hour: "session",
  seven_day: "weekly",
};

/** What Anthropic says of the account's limits now, as Claude Code last had it. */
const noticesFor = Effect.fn("noticesFor")(function* (account: string) {
  const file = yield* accountFile(account);
  const kept = file?.cachedGrowthBookFeatures ?? file?.cachedFeatureFlags;
  return (kept?.tengu_rate_limit_promo_notices ?? []).flatMap(
    ({ bar, text }): LimitNotice[] => {
      const group = NOTICED[bar];
      return group ? [{ group, text }] : [];
    }
  );
});

/** What Claude Code sends every request on a claude.ai login with; undefined when it says no version to name itself by. */
const headersFor = Effect.fn("headersFor")(function* (login: Login) {
  const version = yield* step(claudeHostVersion);
  const said = version.kind === "answered" ? version.value : undefined;
  return said
    ? {
        Authorization: `Bearer ${login.accessToken}`,
        "anthropic-beta": OAUTH_BETA,
        "User-Agent": `claude-cli/${said} (external, cli)`,
        "Content-Type": "application/json",
        Accept: "application/json, text/plain, */*",
      }
    : undefined;
});

const NO_VERSION =
  "Claude Code on this machine said no version, which it names itself to Anthropic by";

/** The endpoint's answer to `login`'s token, with the account's unused resets when they are asked for. */
const ask = Effect.fn("ask")(function* (
  account: string,
  login: Login,
  resets: boolean
) {
  const headers = yield* headersFor(login);
  if (!headers) {
    return failed(NO_VERSION);
  }
  const notices = yield* noticesFor(account);
  const now = yield* Clock.currentTimeMillis;
  return yield* boundedRead(
    TIMEOUT_MS,
    step(async (signal): Promise<Try<AnthropicUsageRead>> => {
      const response = await fetch(
        `${API_URL}${resets ? WITH_RESETS_PATH : WINDOWS_PATH}`,
        { headers, redirect: "error", signal }
      );
      if (response.status === 401) {
        await response.body?.cancel();
        return REFUSED_LOGIN;
      }
      if (!response.ok) {
        await response.body?.cancel();
        return failed(
          response.status === 429
            ? "Anthropic's usage endpoint asked to be read less often (HTTP 429)"
            : `Anthropic's usage endpoint answered HTTP ${response.status}`
        );
      }
      const body = BodySchema.safeParse(await response.json());
      if (!body.success) {
        return failed(
          `Anthropic's usage endpoint answered a body Claude Code's own schema does not read: ${body.error.message}`
        );
      }
      if (!body.data.limits) {
        return failed(
          "Anthropic's usage endpoint answered with no limits rows, so its windows were not read"
        );
      }
      return {
        kind: "answer",
        answer: {
          ok: true,
          notices,
          plan: login.subscriptionType ?? null,
          ...(resets
            ? { resets: resetsOf(account, body.data.cedar_ember, now) }
            : {}),
          windows: windowsOf(body.data.limits),
        },
      };
    })
  ).pipe(
    Effect.catchTag("Unanswered", ({ after }) =>
      Effect.succeed(
        failed(
          `Anthropic's usage endpoint did not answer within ${secondsOf(after)}s`
        )
      )
    )
  );
});

/** What stops an ask before the endpoint answers. */
type Unread = UsageUnread | Effect.Error<ReturnType<typeof startable>>;

/** One ask with the login the account's dir holds now. */
const tryOnce = Effect.fn("tryOnce")(function* <A>(
  account: string,
  asked: (login: Login) => Effect.Effect<Try<A>, Unread>
): Effect.fn.Return<Try<A>, Unread> {
  const login = yield* loginOf(account);
  if (!login) {
    return failed(
      "the account's dir on this machine holds no Claude login this read can use"
    );
  }
  const scopes = login.scopes ?? [];
  if (!scopes.includes(INFERENCE_SCOPE)) {
    return { kind: "none" };
  }
  if (!scopes.includes(PROFILE_SCOPE)) {
    return failed(
      `its login has no ${PROFILE_SCOPE} scope (a long-lived setup-token's), which Anthropic's usage endpoint refuses`
    );
  }
  if (
    typeof login.expiresAt === "number" &&
    login.expiresAt - (yield* Clock.currentTimeMillis) < EXPIRY_MARGIN_MS
  ) {
    return { kind: "stale", why: "its login is past its expiry" };
  }
  return yield* asked(login);
});

/**
 * Claude Code's own renewal of the dir's login: its `auth status`, which
 * renews a login near or past its expiry under Claude Code's lock. Its
 * answer is not read here: the read after it says whether the login works.
 */
const renew = Effect.fn("renew")(function* (account: string) {
  yield* step(claudeToStart);
  yield* authStatus(
    { ...bareEnv(), ...accountEnv(account) },
    accountConfigDir(account)
  ).pipe(Effect.mapError(unread));
});

/** `asked` with the account's login, renewed once when it is refused or past its expiry; undefined for a Console login. */
const withLogin = Effect.fn("withLogin")(function* <A>(
  account: string,
  asked: (login: Login) => Effect.Effect<Try<A>, Unread>
): Effect.fn.Return<A | Refused | undefined, Unread> {
  const first = yield* tryOnce(account, asked);
  if (first.kind !== "stale") {
    return first.kind === "answer" ? first.answer : undefined;
  }
  yield* renew(account);
  const second = yield* tryOnce(account, asked);
  switch (second.kind) {
    case "answer":
      return second.answer;
    case "none":
      return undefined;
    case "stale":
      return {
        ok: false,
        error: `${second.why}, and again after Claude Code's own \`claude auth status\` in its dir`,
      };
    default:
      unhandled("second", second);
  }
});

/**
 * The account's windows now, read with the login its dir holds on this
 * machine, and its unused resets when `resets` asks for them; undefined for
 * a Console login, which has none.
 */
export const anthropicUsage = (
  account: string,
  resets: boolean
): Effect.Effect<AnthropicUsageRead | undefined, Unread> =>
  withLogin(account, (login) => ask(account, login, resets));

/** How each answer to a reset's use reads. */
const USED: Readonly<
  Record<z.infer<typeof UsedSchema>["result"], LimitResetOutcome>
> = {
  already_used: "already-used",
  cooldown: "cooldown",
  ineligible: "gone",
  not_limited: "not-needed",
  reset: "used",
  unavailable: "unknown",
};

const outcome = (is: LimitResetOutcome): Try<LimitResetOutcome> => ({
  kind: "answer",
  answer: is,
});

/**
 * Uses the account's unused reset `reset`, sent once under `request`: a send
 * whose answer never came, or didn't read, is `unknown`, and the next press
 * sends the same id ({@link requestOf}). A refused login never reached the
 * reset, so its one renewal sends it again under that id.
 */
export const useAnthropicReset = Effect.fn("useAnthropicReset")(function* (
  account: string,
  reset: string,
  request: string
): Effect.fn.Return<LimitResetOutcome, Unread> {
  const organization = (yield* accountFile(account))?.oauthAccount
    ?.organizationUuid;
  if (!organization) {
    yield* Effect.logWarning(
      `[usage] ${account}: its Claude sign-in names no organization, so no reset was used`
    );
    return "refused";
  }
  const answer = yield* withLogin(
    account,
    Effect.fn("useReset")(function* (login: Login) {
      const headers = yield* headersFor(login);
      if (!headers) {
        return failed(NO_VERSION);
      }
      return yield* boundedRead(
        USE_TIMEOUT_MS,
        step(async (signal): Promise<Try<LimitResetOutcome>> => {
          const response = await fetch(
            `${ORGANIZATIONS_URL}/${encodeURIComponent(organization)}/reset_rate_limits`,
            {
              method: "POST",
              headers,
              body: JSON.stringify({
                program: RESETS_PROGRAM,
                grant_id: reset,
                request_id: request,
              }),
              redirect: "error",
              signal,
            }
          );
          if (response.status === 401) {
            await response.body?.cancel();
            return REFUSED_LOGIN;
          }
          if (response.status === 403 || response.status === 429) {
            await response.body?.cancel();
            return failed(
              `Anthropic answered a reset's use HTTP ${response.status}`
            );
          }
          if (!response.ok) {
            await response.body?.cancel();
            return outcome("unknown");
          }
          const used = UsedSchema.safeParse(await response.json());
          return outcome(used.success ? USED[used.data.result] : "unknown");
        })
      ).pipe(
        // Sent, with no answer heard: whether it was used is not known.
        Effect.catchTag(["Unanswered", "UsageUnread"], () =>
          Effect.succeed(outcome("unknown"))
        )
      );
    })
  );
  if (typeof answer === "string") {
    return answer;
  }
  yield* Effect.logWarning(
    `[usage] ${account}: its reset was not used: ${answer?.error ?? "a Console login has none"}`
  );
  return "refused";
});
