import { fetchHeard } from "@cawco/core/bounded";
import { boundedWhileLive } from "@cawco/core/effect/bounded";
import { makeJoin } from "@cawco/core/effect/join";
import { secondsOf } from "@cawco/core/time";
import type {
  LimitReset,
  LimitResetOutcome,
  LimitWindow,
} from "@cawco/core/usage/types";
import { Effect } from "effect";
import { z } from "zod";
import { runPromise } from "../daemon-runtime";
import { fromPromise } from "../rejected";
import { requestOf } from "./resets";

/**
 * A ChatGPT subscription's live windows, as ChatGPT's own usage endpoint
 * answers them for the token of one sign-in:
 *
 *     GET https://chatgpt.com/backend-api/wham/usage
 *     Authorization: Bearer <access token>
 *     ChatGPT-Account-Id: <chatgpt_account_id>
 *     {"plan_type":"pro","rate_limit":{
 *        "primary_window":{"used_percent":12,"limit_window_seconds":18000,"reset_at":1760000000},
 *        "secondary_window":{"used_percent":40,"limit_window_seconds":604800,"reset_at":1760400000}}}
 *
 * (https://github.com/crafter-station/not-codex-micro/blob/main/RESEARCH.md;
 * Codex's own parser, codex-rs/codex-api/src/rate_limits.rs.) Each window maps
 * onto the {@link LimitWindow} placement, forecasts and at-limit already read,
 * by its length: 18000 s is the `session` window, 604800 s the weekly one
 * (`weekly_all`), and a window of any other length is kept under a kind of
 * its own (`window_86400s`), of no group CawCo knows a span for, so it is
 * read as a window of unknown length rather than left out. The token is read at call time for one request
 * and never logged, persisted or returned.
 *
 * The account's unused resets are Codex's, read and used as Codex does
 * (codex-rs/backend-client/src/client/rate_limit_resets.rs and types.rs,
 * read 2026-12-26): the usage answer counts them, and with any, their list
 * says which and until when:
 *
 *     {…,"rate_limit_reset_credits":{"available_count":2}}
 *     GET  …/wham/rate-limit-reset-credits
 *     {"available_count":2,"credits":[{"id":"…","status":"available",
 *        "reset_type":"codex_rate_limits","expires_at":"2027-01-09T00:00:00Z"}]}
 *     POST …/wham/rate-limit-reset-credits/consume
 *     {"redeem_request_id":"…","credit_id":"…"}
 *     {"code":"reset","windows_reset":2}
 *
 * `CAWCO_CHATGPT_BASE_URL` points the read at another host: a test-only
 * setting for a scratch rig's mock, unset in production.
 */

const DEFAULT_BASE_URL = "https://chatgpt.com/backend-api";

const TRAILING_SLASHES = /\/+$/u;

export const chatgptBaseUrl = (): string =>
  (process.env.CAWCO_CHATGPT_BASE_URL || DEFAULT_BASE_URL).replace(
    TRAILING_SLASHES,
    ""
  );

const WindowRaw = z.object({
  limit_window_seconds: z.number().nullish(),
  reset_after_seconds: z.number().nullish(),
  reset_at: z.number().nullish(),
  used_percent: z.number().nullish(),
});

const UsageRaw = z.object({
  plan_type: z.string().nullish(),
  rate_limit: z
    .object({
      primary_window: WindowRaw.nullish(),
      secondary_window: WindowRaw.nullish(),
    })
    .nullish(),
  rate_limit_reset_credits: z
    .object({ available_count: z.number() })
    .nullish()
    .catch(null),
});
type UsageRaw = z.infer<typeof UsageRaw>;

const CreditRaw = z.object({
  expires_at: z.string().nullish().catch(null),
  id: z.string().min(1),
  status: z.string(),
});

const CreditsRaw = z.object({ credits: z.array(z.unknown()) });

const ConsumedRaw = z.object({
  code: z.enum(["reset", "nothing_to_reset", "no_credit", "already_redeemed"]),
});

const FIVE_HOURS_S = 18_000;
const WEEK_WINDOW_S = 604_800;

/**
 * The window kind and group a window of this length is: a kind of its own,
 * of group `other`, for a length CawCo has no name for; `window` when the
 * answer gave no length.
 */
const shapeOf = (
  seconds: number | null | undefined
): { kind: string; group: string } => {
  if (seconds === FIVE_HOURS_S) {
    return { kind: "session", group: "session" };
  }
  if (seconds === WEEK_WINDOW_S) {
    return { kind: "weekly_all", group: "weekly" };
  }
  return {
    kind: typeof seconds === "number" ? `window_${seconds}s` : "window",
    group: "other",
  };
};

const severityOf = (percent: number): string => {
  if (percent >= 100) {
    return "critical";
  }
  return percent >= 80 ? "warning" : "normal";
};

/** The answer's windows, by length ({@link shapeOf}). */
const chatgptWindows = (body: UsageRaw, now = Date.now()): LimitWindow[] =>
  [body.rate_limit?.primary_window, body.rate_limit?.secondary_window].flatMap(
    (raw) => {
      if (!raw) {
        return [];
      }
      const shape = shapeOf(raw.limit_window_seconds);
      const percent = raw.used_percent ?? 0;
      let resetsAt: string | null = null;
      if (typeof raw.reset_at === "number") {
        resetsAt = new Date(raw.reset_at * 1000).toISOString();
      } else if (typeof raw.reset_after_seconds === "number") {
        resetsAt = new Date(now + raw.reset_after_seconds * 1000).toISOString();
      }
      return [
        {
          ...shape,
          percent,
          severity: severityOf(percent),
          resetsAt,
          scopeLabel: null,
          isActive: percent >= 100,
        },
      ];
    }
  );

/** What one read came to: the windows and plan, or the HTTP status that refused it. */
export type ChatgptUsageRead =
  | {
      ok: true;
      plan: string | null;
      /** The account's unused resets, where they were asked for. */
      resets?: LimitReset[];
      windows: LimitWindow[];
    }
  | { ok: false; status: number | null; error: string };

/** What every request on one sign-in is sent with. */
const headersOf = (accessToken: string, chatgptAccountId: string) => ({
  Authorization: `Bearer ${accessToken}`,
  "ChatGPT-Account-Id": chatgptAccountId,
  accept: "application/json",
});

const CREDITS_PATH = "/wham/rate-limit-reset-credits";

/** The account's unused resets, each clearing every window it has; none when their list doesn't read. */
const creditsRead = async (
  headers: ReturnType<typeof headersOf>,
  chatgptAccountId: string,
  windows: readonly LimitWindow[],
  signal: AbortSignal,
  alive: () => void
): Promise<LimitReset[]> => {
  const response = await fetchHeard(
    `${chatgptBaseUrl()}${CREDITS_PATH}`,
    { headers, redirect: "error", signal },
    alive
  );
  if (!response.ok) {
    await response.body?.cancel();
    return [];
  }
  const read = CreditsRaw.safeParse(await response.json());
  const now = Date.now();
  return (read.success ? read.data.credits : []).flatMap(
    (raw): LimitReset[] => {
      const credit = CreditRaw.safeParse(raw);
      if (!(credit.success && credit.data.status === "available")) {
        return [];
      }
      const { expires_at: ends, id } = credit.data;
      const at = Date.parse(ends ?? "");
      const endsAt = Number.isFinite(at) ? at : null;
      return endsAt !== null && endsAt <= now
        ? []
        : [
            {
              id,
              clears: windows.map(({ group, scopeLabel }) => ({
                group,
                scopeLabel,
              })),
              endsAt,
              givesBackWeek: false,
              left: 1,
              request: requestOf(chatgptAccountId, { id, left: 1, total: 1 }),
              waits: null,
            },
          ];
    }
  );
};

/** The usage reads in flight, by ChatGPT account and whether they ask for its resets: a read due while the last is still out joins it (core effect/join.ts). */
const usageReads = makeJoin<string, ChatgptUsageRead>();

/**
 * Reads one sign-in's windows with its access token and ChatGPT account id,
 * waited on while its bytes arrive (core bounded.ts `fetchHeard`); a read
 * due while the last for the account is still out joins it. Every way it
 * fails is its answer (`ok: false`, a wire shape the hub keeps), so it
 * never fails itself.
 */
export const chatgptUsage = Effect.fn("chatgptUsage")(
  (
    accessToken: string,
    chatgptAccountId: string,
    resets: boolean
  ): Effect.Effect<ChatgptUsageRead> =>
    usageReads.run(
      `${chatgptAccountId} ${resets}`,
      boundedWhileLive((alive) =>
        fromPromise(async (signal): Promise<ChatgptUsageRead> => {
          const headers = headersOf(accessToken, chatgptAccountId);
          const response = await fetchHeard(
            `${chatgptBaseUrl()}/wham/usage`,
            { headers, redirect: "error", signal },
            alive
          );
          if (!response.ok) {
            await response.body?.cancel();
            return {
              ok: false,
              status: response.status,
              error: `ChatGPT's usage endpoint answered HTTP ${response.status}`,
            };
          }
          const body = UsageRaw.parse(await response.json());
          const windows = chatgptWindows(body);
          const count = body.rate_limit_reset_credits?.available_count ?? 0;
          // None left is said by the count alone; the list is read when asked.
          const held =
            count > 0 && resets
              ? await creditsRead(
                  headers,
                  chatgptAccountId,
                  windows,
                  signal,
                  alive
                  // The windows are read: their list failing costs only itself.
                ).catch(() => [])
              : [];
          return {
            ok: true,
            plan: body.plan_type ?? null,
            ...(resets || count === 0 ? { resets: held } : {}),
            windows,
          };
        })
      ).pipe(
        Effect.catchTag("Unanswered", ({ after }) => {
          // No reading: the caller keeps the last one it holds.
          const error = `ChatGPT's usage endpoint did not answer within ${secondsOf(after)}s`;
          return Effect.logWarning(
            `[usage] ${error}; the last reading stands`
          ).pipe(
            Effect.as<ChatgptUsageRead>({
              ok: false,
              status: null,
              error,
            })
          );
        }),
        Effect.catchTag("Rejected", ({ message }) =>
          Effect.succeed<ChatgptUsageRead>({
            ok: false,
            status: null,
            error: `ChatGPT's usage endpoint could not be read: ${message}`,
          })
        )
      )
    )
);

/** The promise edge of {@link chatgptUsage}. */
export const readChatgptUsage = (
  accessToken: string,
  chatgptAccountId: string
): Promise<ChatgptUsageRead> =>
  runPromise(chatgptUsage(accessToken, chatgptAccountId, false));

/** How each answer to a reset's use reads. */
const CONSUMED: Readonly<
  Record<z.infer<typeof ConsumedRaw>["code"], LimitResetOutcome>
> = {
  already_redeemed: "already-used",
  no_credit: "gone",
  nothing_to_reset: "not-needed",
  reset: "used",
};

/**
 * Uses the sign-in's unused reset `reset`, sent once under `request`
 * ({@link requestOf}): a send whose answer never came, or didn't read, is
 * `unknown`, and the next press sends the same id.
 */
export const useChatgptReset = (
  accessToken: string,
  chatgptAccountId: string,
  reset: string,
  request: string
): Effect.Effect<LimitResetOutcome> =>
  boundedWhileLive((alive) =>
    fromPromise(async (signal): Promise<LimitResetOutcome> => {
      const response = await fetchHeard(
        `${chatgptBaseUrl()}${CREDITS_PATH}/consume`,
        {
          method: "POST",
          headers: {
            ...headersOf(accessToken, chatgptAccountId),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            credit_id: reset,
            redeem_request_id: request,
          }),
          redirect: "error",
          signal,
        },
        alive
      );
      if ([401, 403, 429].includes(response.status)) {
        await response.body?.cancel();
        return "refused";
      }
      if (!response.ok) {
        await response.body?.cancel();
        return "unknown";
      }
      const answer = ConsumedRaw.safeParse(await response.json());
      return answer.success ? CONSUMED[answer.data.code] : "unknown";
    })
  ).pipe(
    // Sent, with no answer heard: whether it was used is not known.
    Effect.catchTag(["Rejected", "Unanswered"], () =>
      Effect.succeed<LimitResetOutcome>("unknown")
    )
  );

/** The claims of a ChatGPT access token CawCo reads: never the token itself. */
export interface ChatgptClaims {
  /** `https://api.openai.com/auth`.chatgpt_account_id */
  accountId: string | null;
  /** `https://api.openai.com/profile`.email */
  email: string | null;
  /** `https://api.openai.com/auth`.chatgpt_plan_type */
  plan: string | null;
}

const CLAIMS_PART = z.record(z.string(), z.unknown()).catch({});

/** A JWT's payload, unverified: it names who a token is, for a store the machine wrote itself. */
export const chatgptClaims = (accessToken: string): ChatgptClaims => {
  let payload: Record<string, unknown> = {};
  try {
    const part = accessToken.split(".")[1] ?? "";
    payload = z
      .record(z.string(), z.unknown())
      .parse(
        JSON.parse(
          Buffer.from(
            part.replaceAll("-", "+").replaceAll("_", "/"),
            "base64"
          ).toString("utf8")
        )
      );
  } catch {
    payload = {};
  }
  const auth = CLAIMS_PART.parse(payload["https://api.openai.com/auth"] ?? {});
  const profile = CLAIMS_PART.parse(
    payload["https://api.openai.com/profile"] ?? {}
  );
  const text = (value: unknown): string | null =>
    typeof value === "string" && value ? value : null;
  return {
    accountId: text(auth.chatgpt_account_id),
    email: text(profile.email) ?? text(payload.email),
    plan: text(auth.chatgpt_plan_type),
  };
};
