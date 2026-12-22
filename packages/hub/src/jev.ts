/**
 * TypeSafe's Jev — the hub's one Jev client, for meaning rules, fleet watch,
 * suggestions and placement — and the one rule for which
 * route it takes.
 *
 * Jev is called through the AI SDK: `experimental_decide` from `ai` on
 * `@ai-sdk/typesafe-ai`'s decision model
 * (https://ai-sdk.dev/providers/ai-sdk-providers/typesafe-ai). Two routes
 * reach the same System One API, one provider each:
 * - **typesafe**: TypeSafe's own base URL (the provider's default) with the
 *   key the hub holds.
 * - **openrouter**: OpenRouter's TypeSafe-compatible System One base URL with
 *   the key Settings connects by OAuth
 *   (https://openrouter.ai/docs/guides/community/typesafe-sdk —
 *   "`jev-latest` is routed as `~typesafe/jev-latest`").
 *
 * A held TypeSafe key is the route; otherwise OpenRouter; neither is Jev off.
 * A route that fails says so in its own words and is never swapped for the
 * other.
 *
 * One call answers every question at once against one shared `state`
 * (https://docs.typesafe.ai/patterns/fan-out.md: "All questions are evaluated
 * in parallel").
 */
import { createTypeSafeAi } from "@ai-sdk/typesafe-ai";
import { type BackoffPolicy, backoffWait } from "@cawco/core/backoff";
import { type Bounded, readWithin } from "@cawco/core/bounded";
import { MINUTE_MS, secondsOf } from "@cawco/core/time";
import { costForUsage } from "@cawco/core/usage/pricing";
import type { JevTrouble, JevTroubleKind } from "@cawco/core/words/jev";
import {
  APICallError,
  type Experimental_DecisionQuestion,
  Experimental_DecisionRefusalError,
  type Experimental_DecisionResult,
  type Experimental_DecisionState,
  experimental_decide,
  RetryError,
} from "ai";
import { Schema } from "effect";
import type { DbShape } from "./db";
import type { JevResult } from "./jev-types";

type JevRoute = "typesafe" | "openrouter";

/** The route Jev takes and the key it takes it with. */
export interface JevAccess {
  readonly key: string;
  readonly route: JevRoute;
}

/** Each route's own name, as its failures are reported. */
const ROUTE_NAME: Record<JevRoute, string> = {
  typesafe: "TypeSafe",
  openrouter: "OpenRouter",
};

/**
 * Each route's provider settings past its key: TypeSafe's is the provider's
 * default base URL; OpenRouter's is its System One base URL, with its app
 * attribution headers.
 */
const ROUTE_SETTINGS: Record<
  JevRoute,
  { baseURL?: string; headers?: Record<string, string> }
> = {
  typesafe: {},
  openrouter: {
    baseURL: "https://openrouter.ai/api/v1",
    headers: {
      "HTTP-Referer": "https://github.com/bewinxed/cawco",
      "X-OpenRouter-Title": "CawCo",
    },
  },
};

/** The model the hub asks: TypeSafe's alias for its latest stable Jev. */
const JEV_MODEL = "jev-latest";

/**
 * The route Jev takes now: the TypeSafe key while the hub holds one, else the
 * OpenRouter connection, else none (Jev is off). The one place either is
 * chosen.
 */
export const jevAccess = (
  db: Pick<DbShape, "getJevSettings" | "getOpenRouterConnection">
): JevAccess | undefined => {
  const typesafe = db.getJevSettings().typesafeKey;
  if (typesafe) {
    return { route: "typesafe", key: typesafe };
  }
  const openrouter = db.getOpenRouterConnection();
  return openrouter
    ? { route: "openrouter", key: openrouter.apiKey }
    : undefined;
};

/**
 * Retries the AI SDK may take inside one ask: as many as the ask's deadline
 * leaves time for. Its backoff doubles from 2 s and honours `retry-after`;
 * the deadline's abort ends the wait, and the ask is unanswered.
 */
const RETRIES_WITHIN_DEADLINE = Number.MAX_SAFE_INTEGER;

/** "Jev did not answer within N s": an unanswered ask, in every caller's words. */
export const jevUnanswered = (after: number): string =>
  `Jev did not answer within ${secondsOf(after)} s`;

/** An ask's cost as its log line says it: `$<usd>`, or that it is not known. */
export const jevCost = (usage: JevResult["usage"]): string =>
  usage.costUsd === undefined ? "cost not known" : `$${usage.costUsd}`;

/**
 * What a refusing status means for the person, by HTTP's own meaning of it:
 * 402 Payment Required is the route's credit run out, 401 Unauthorized its
 * key refused. Both are fixed in Settings; any other status is not theirs to
 * fix, and has no kind.
 */
const TROUBLE_OF_STATUS: Readonly<Record<number, JevTroubleKind>> = {
  401: "key",
  402: "credit",
};

/**
 * The route's API refused the ask. `message` is the status and the body as
 * the API wrote them, for the log; `trouble` is what the person can fix,
 * when the status says one ({@link TROUBLE_OF_STATUS}).
 */
class JevRefused extends Schema.TaggedError<JevRefused>()("JevRefused", {
  message: Schema.String,
  trouble: Schema.optional(Schema.Literals(["credit", "key"])),
  cause: Schema.optional(Schema.Unknown),
}) {}

/**
 * How long a route in trouble is left alone before one ask tries it again:
 * from a minute, doubling to half an hour. The refusal holds until the
 * person adds credit or mends the key, on the provider's own page as often
 * as here, and nothing tells the hub they did: OpenRouter's fix for a 402 is
 * "Add more credits and retry the request"
 * (openrouter.ai/docs/api-reference/errors).
 */
const TROUBLE_RETRIES: BackoffPolicy = {
  firstMs: MINUTE_MS,
  mostMs: 30 * MINUTE_MS,
  giveUp: {
    never:
      "a refused ask costs nothing, and only the next one learns that credit was added or the key mended",
  },
};

/**
 * The fixable refusal the route last met, and the key it met it with: set
 * when an ask is refused for credit or its key. While it stands for the
 * route and key asked on, one ask goes out each time `askAt` comes, and the
 * rest are refused here ({@link askJev}); the first answered ends it. A new
 * key or a new route starts with none.
 */
let lastTrouble:
  | { askAt: number; key: string; tries: number; trouble: JevTrouble }
  | undefined;

/** An ask on `access` was refused for `kind`: the trouble stands, its next ask put off a step further ({@link TROUBLE_RETRIES}). */
const troubled = (access: JevAccess, kind: JevTroubleKind): void => {
  const now = Date.now();
  const tries = (jevTrouble(access) ? (lastTrouble?.tries ?? 0) : 0) + 1;
  lastTrouble = {
    askAt: now + backoffWait(TROUBLE_RETRIES, tries),
    key: access.key,
    tries,
    trouble: { kind, route: access.route, at: now },
  };
};

/**
 * The trouble that holds an ask on `access` back now, or null when it may
 * go: none stands, or its next try is due, which this ask takes, so the
 * asks beside it wait for what it meets.
 */
const heldBack = (access: JevAccess): JevTrouble | null => {
  const standing = jevTrouble(access);
  if (!(standing && lastTrouble)) {
    return null;
  }
  const now = Date.now();
  if (now < lastTrouble.askAt) {
    return standing;
  }
  lastTrouble.askAt = now + backoffWait(TROUBLE_RETRIES, lastTrouble.tries);
  return null;
};

/**
 * What Settings says is wrong with Jev's route now, or null: the trouble the
 * last ask on `access`'s route and key met, while they are still Jev's.
 */
export const jevTrouble = (access: JevAccess | undefined): JevTrouble | null =>
  access &&
  lastTrouble?.key === access.key &&
  lastTrouble.trouble.route === access.route
    ? lastTrouble.trouble
    : null;

/** Each fixable trouble as a held ask's log line says why it was not sent. */
const TROUBLE_LOG: Readonly<Record<JevTroubleKind, string>> = {
  credit: "its credit ran out (402)",
  key: "it refused its key (401)",
};

/** How long Try again waits for Jev: the page waits on it. */
const TRY_AGAIN_TIMEOUT_MS = 10_000;

/**
 * The person's Try again under Jev in Configure › Models: the standing
 * trouble is let go and one ask goes out on `access`, so the page reads
 * whether the route answers again; a refusal sets the trouble back. Its
 * failure is logged here, and the trouble it sets is the answer.
 */
export const jevTryAgain = async (access: JevAccess): Promise<void> => {
  lastTrouble = undefined;
  try {
    const asking = await askJev(
      access,
      { prompt: "Try again" },
      {
        answers: {
          type: "boolean",
          instructions: "Is `prompt` written in English?",
        },
      },
      { timeoutMs: TRY_AGAIN_TIMEOUT_MS }
    );
    console.log(
      `[jev] try again on route=${access.route}: ${asking.kind === "answered" ? `answered, cost=${jevCost(asking.value.usage)}` : jevUnanswered(asking.after)}`
    );
  } catch (error) {
    console.warn(
      `[jev] try again on route=${access.route} failed: ${error instanceof Error ? error.message : String(error)}`
    );
  }
};

/**
 * A failed ask in the route's words, by the AI SDK's error class: the status
 * and body the API answered, or the questions Jev declined. Retries spent
 * are read through to their last failure. Anything else (an abort among
 * them) is thrown as it came.
 */
const failureOf = (route: JevRoute, error: unknown): unknown => {
  if (RetryError.isInstance(error)) {
    return failureOf(route, error.lastError);
  }
  if (APICallError.isInstance(error)) {
    return new JevRefused({
      message: `${ROUTE_NAME[route]} answered ${error.statusCode ?? "no status"}: ${error.responseBody ?? error.message}`,
      ...(error.statusCode !== undefined &&
      TROUBLE_OF_STATUS[error.statusCode] !== undefined
        ? { trouble: TROUBLE_OF_STATUS[error.statusCode] }
        : {}),
      cause: error,
    });
  }
  if (Experimental_DecisionRefusalError.isInstance(error)) {
    return new Error(
      `${ROUTE_NAME[route]}: Jev declined to answer ${error.questionIds.join(", ")}`,
      { cause: error }
    );
  }
  return error;
};

/**
 * TypeSafe's confidence per question, from the provider's metadata: a
 * number under its question id, each one checked as it is read.
 */
const confidenceOf = (
  metadata: Experimental_DecisionResult<
    Record<string, Experimental_DecisionQuestion>
  >["providerMetadata"]
): Record<string, number> => {
  const given = metadata?.typesafe?.confidence;
  if (typeof given !== "object" || given === null || Array.isArray(given)) {
    return {};
  }
  return Object.fromEntries(
    Object.entries(given).flatMap(([id, value]) =>
      typeof value === "number" ? [[id, value]] : []
    )
  );
};

/**
 * Asks every question in one call on `access`'s route, within `timeoutMs`.
 * A throttled or failing-upstream answer (429, 5xx) is asked again with the
 * AI SDK's exponential backoff inside that time; still failing when it runs
 * out is unanswered. While {@link jevTrouble} stands for the route and key,
 * an ask it holds back throws at once, unsent ({@link heldBack}). Every
 * other failure throws with the route, the status and the body as the API wrote them ({@link failureOf}).
 */
export function askJev<
  const Questions extends Readonly<
    Record<string, Experimental_DecisionQuestion>
  >,
>(
  access: JevAccess,
  state: Experimental_DecisionState,
  questions: Questions,
  options: { timeoutMs: number }
): Promise<Bounded<JevResult<Questions>>> {
  // A route out of credit or refusing its key would refuse every client's
  // ask alike (suggestions as the person types, meaning rules, fleet watch,
  // placement: 1,227 refused in a day, the week before 2026-12-07), so all
  // but the one that tries it again are refused here without a request.
  const held = heldBack(access);
  if (held) {
    return Promise.reject(
      new JevRefused({
        message: `${ROUTE_NAME[access.route]} not asked: ${TROUBLE_LOG[held.kind]} at ${new Date(held.at).toISOString()}; it is tried again by itself, or at once with Try again under Jev in Configure › Models`,
        trouble: held.kind,
      })
    );
  }
  const model = createTypeSafeAi({
    apiKey: access.key,
    ...ROUTE_SETTINGS[access.route],
  }).decisionModel(JEV_MODEL);
  return readWithin(options.timeoutMs, async (deadline) => {
    let result: Experimental_DecisionResult<Questions>;
    try {
      result = await experimental_decide({
        model,
        state,
        questions,
        maxRetries: RETRIES_WITHIN_DEADLINE,
        abortSignal: deadline,
      });
    } catch (error) {
      const failure = failureOf(access.route, error);
      if (failure instanceof JevRefused && failure.trouble) {
        troubled(access, failure.trouble);
      }
      throw failure;
    }
    // Answered: whatever this route and key was in trouble for is over.
    if (jevTrouble(access)) {
      lastTrouble = undefined;
    }
    const { inputTokens, outputTokens } = result.usage;
    const costUsd = costForUsage(
      `typesafe/${JEV_MODEL}`,
      {
        input: inputTokens ?? 0,
        output: outputTokens ?? 0,
        cacheCreation: 0,
        cacheRead: 0,
        reasoning: 0,
      },
      Date.now()
    );
    return {
      model: result.response.modelId,
      answers: result.answers,
      confidence: confidenceOf(result.providerMetadata),
      usage: {
        inputTokens,
        outputTokens,
        ...(costUsd === null || inputTokens === undefined ? {} : { costUsd }),
      },
    };
  });
}
