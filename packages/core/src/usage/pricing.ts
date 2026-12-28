import {
  array,
  type InferOutput,
  number,
  object,
  optional,
  record,
  safeParse,
  string,
  unknown,
} from "valibot";
import { Backoff } from "../backoff";
import { fetchLive } from "../bounded";
import { isRecord } from "../is-record";
import type { ModelTurnUsage } from "../session-messages";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../time";
import snapshot from "./pricing-snapshot.json";
import type { UsageTokens } from "./types";

/** The bundled snapshot ({@link filterModelsDev}'s output, `bun run pricing`). */
const SNAPSHOT: PricingSnapshot = snapshot;

/**
 * Cost basis for one model on one provider, in USD per token. models.dev
 * publishes per-million rates; everything is divided by 1e6 on load. A cache
 * rate the source omits is one the provider does not bill, so none is
 * recorded, except where the provider documents one, a 1-hour cache write
 * at twice the input price ({@link TWICE_FOR_1H}), which models.dev does not
 * publish. A cache read the source omits is derived as
 * `input * 0.1` (ccusage pricing.rs:916-922).
 *
 * `tiers` are the model's long-context prices, sorted by `above` ascending: a
 * request whose prompt is over `above` tokens pays that tier's rates for all
 * of it. Empty for a model priced the same at every prompt length.
 */
export interface ModelRates {
  cacheRead: number;
  cacheWrite: number;
  cacheWrite1h: number;
  input: number;
  output: number;
  tiers: { above: number; rates: Omit<ModelRates, "tiers"> }[];
}

interface SnapshotRates {
  cacheRead?: number;
  cacheWrite?: number;
  cacheWrite1h?: number;
  input: number;
  output: number;
}

interface SnapshotModel extends SnapshotRates {
  /** models.dev's `cost.tiers` of type `context`: `above` is its `tier.size`. */
  tiers?: (SnapshotRates & { above: number })[];
}

export interface PricingSnapshot {
  generatedAt?: string;
  /** Rates by `provider/model`, per million tokens. */
  models: Record<string, SnapshotModel>;
  /** `provider/model: type` for each models.dev tier of a type not read. */
  skippedTiers?: string[];
  source?: string;
}

const PER_MILLION = 1_000_000;
const MODELS_DEV_URL = "https://models.dev/api.json";

/**
 * Where the rates and the newest Claude models (claude-releases.ts) are read
 * from: models.dev, or the stand-in
 * `CAWCO_MODELS_DEV_URL` names (a test-only setting for a scratch fleet,
 * unset in production). Read only where it runs on a machine: in a browser
 * there is no environment.
 */
export const modelsDevUrl = (): string =>
  (typeof process === "undefined"
    ? undefined
    : process.env.CAWCO_MODELS_DEV_URL) || MODELS_DEV_URL;

/**
 * The providers whose models.dev catalogs price turns: Anthropic's (Claude
 * Code's models), OpenCode Zen's (`opencode`), OpenCode Go's, DeepSeek's own
 * API, and OpenAI's (ChatGPT's models, through OpenCode's `openai` and pi's
 * `openai-codex`), Google's own (the Gemini models an Antigravity
 * account lists, by which agy-canary.ts picks the cheapest), and Moonshot's
 * (the Kimi models, on its international platform, whose prices are in
 * dollars). Each is kept under its own id: one model sold by two
 * providers costs what each charges. A turn on any other provider has no
 * price ({@link missingPricing}).
 */
const CATALOGS = [
  "anthropic",
  "opencode",
  "opencode-go",
  "deepseek",
  "openai",
  "google",
  "moonshotai",
];

/**
 * The providers whose 1-hour cache write is twice their input price, for a
 * model whose cache writes they bill: Anthropic, "2x base input price"
 * (https://platform.claude.com/docs/en/about-claude/pricing), and Moonshot,
 * whose K3 models list "5m writes" at the input price and "1h writes" at
 * twice it, `kimi-k3` $3.00 and $6.00
 * (https://platform.kimi.ai/docs/pricing/chat).
 */
const TWICE_FOR_1H: ReadonlySet<string> = new Set(["anthropic", "moonshotai"]);

/** The provider a model id names when it names none: Claude Code's bare `claude-*`. */
const BARE_PROVIDER = "anthropic";

/**
 * Provider ids that are another's catalog under a harness's own name: pi's
 * `openai-codex` is ChatGPT's sign-in to OpenAI's models, OpenCode's `openai`
 * (core accounts.ts `providersOpenedBy`).
 */
const PROVIDER_ALIASES: Record<string, string> = {
  "openai-codex": "openai",
};

/**
 * Alias table ported from ccusage `pricing_alias` (pricing.rs:2072-2078), the
 * only hardcoded aliases ccusage ships, applied within a provider.
 */
export const MODEL_ALIASES: Readonly<Record<string, string>> = {
  "gpt-5.6": "gpt-5.6-sol",
  "gpt-5.3-spark": "gpt-5.3-codex-spark",
};

/** Claude Code's context-window suffix on a model id: `[1m]`. */
const CONTEXT_SUFFIX = /\[[^\]]*\]$/u;

/**
 * DeepSeek's clock. Its models cost twice as much at peak, on DeepSeek's own
 * API and on OpenCode Go alike, and models.dev lists the off-peak rates:
 * - "Off-peak rates are half of the peak rates. Peak hours are 01:00 - 04:00
 *   and 06:00 - 10:00 UTC, Monday through Friday, excluding Chinese public
 *   holidays." (https://api-docs.deepseek.com/quick_start/pricing/)
 * - "DeepSeek V4.1 Flash / V4 Pro / V4 Flash / V4 Flash Vision Exp: Peak
 *   hours are 01:00-04:00 and 06:00-10:00 UTC, Monday through Friday; all
 *   other hours, including weekends, are Off-Peak." (https://opencode.ai/docs/go)
 * DeepSeek's own API keeps a Chinese public holiday off-peak all day
 * ({@link CHINESE_HOLIDAYS}); OpenCode Go names no such exception.
 */
const PEAK = {
  providers: new Set(["deepseek", "opencode-go"]),
  /** The providers whose peak skips Chinese public holidays. */
  holidaysOff: new Set(["deepseek"]),
  model: /^deepseek-/u,
  /** UTC hours, start inclusive, end exclusive. */
  hours: [
    [1, 4],
    [6, 10],
  ] as const,
  factor: 2,
};

/**
 * China's public holidays, by China date, as the State Council sets them
 * each November for the year after. 2026: 国务院办公厅关于2026年部分节假日安排的通知
 * (国办发明电〔2025〕7号, https://www.gov.cn/zhengce/content/202511/content_7047090.htm):
 * "元旦：1月1日（周四）至3日（周六）… 春节：2月15日…至23日… 清明节：4月4日…至6日…
 * 劳动节：5月1日…至5日… 端午节：6月19日…至21日… 中秋节：9月25日…至27日…
 * 国庆节：10月1日…至7日". Each year's notice adds its dates here.
 */
const CHINESE_HOLIDAYS: readonly (readonly [string, string])[] = [
  ["2026-01-01", "2026-01-03"],
  ["2026-02-15", "2026-02-23"],
  ["2026-04-04", "2026-04-06"],
  ["2026-05-01", "2026-05-05"],
  ["2026-06-19", "2026-06-21"],
  ["2026-09-25", "2026-09-27"],
  ["2026-10-01", "2026-10-07"],
];

/** China's date (UTC+8) at `at`, `YYYY-MM-DD`. */
const chinaDate = (at: number): string =>
  new Date(at + 8 * HOUR_MS).toISOString().slice(0, 10);

const chineseHoliday = (at: number): boolean => {
  const day = chinaDate(at);
  return CHINESE_HOLIDAYS.some(([first, last]) => day >= first && day <= last);
};

const RATES: Map<string, ModelRates> = new Map();
/** When models.dev may next be read, epoch ms ({@link refreshPricing}). */
let nextRead = 0;
/** A read of models.dev that failed, tried again. */
const readTries = new Backoff({
  firstMs: MINUTE_MS,
  mostMs: HOUR_MS,
  giveUp: {
    never:
      "a machine back on its network prices the models released since its build with nobody asking, at one request an hour until then",
  },
});
let fingerprint = 0;

/**
 * A hash of every loaded rate, by model id: equal for equal catalogs, so a
 * store costed under one can tell when re-costing would change anything.
 */
export function ratesFingerprint(): number {
  return fingerprint;
}

/** 2^31 − 1: a prime, so `hash * 31 + code` stays an exact double below it. */
const HASH_MODULUS = 2_147_483_647;

function hashRates(): number {
  const text = JSON.stringify(
    [...RATES.keys()].sort().map((id) => [id, RATES.get(id)])
  );
  let hash = 0;
  for (const char of text) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) % HASH_MODULUS;
  }
  return hash;
}

/**
 * Rates models.dev does not list, each as its provider publishes it, laid
 * under every catalog load so a listing models.dev adds later wins.
 *
 * TypeSafe's Jev, keyed by the ids the hub asks with (`typesafe/<model id>`,
 * hub jev.ts): input only, output free. "$0.042 per million input tokens, $0
 * per million output tokens" (https://openrouter.ai/typesafe/jev-1.13 and
 * https://openrouter.ai/typesafe/jev-1.14, TypeSafe the one provider;
 * `jev-latest` is 1.14 now, priced the same as 1.13).
 *
 * Moonshot's `kimi-k3.2-flash`, which it prices and sells on request: "Input
 * $0.30, Output $1.20, Cached Input $0.006, 5m writes $0.30, 1h writes
 * $0.60 / MTok" (https://platform.kimi.ai/docs/pricing/chat).
 *
 * OpenAI's `gpt-6-cyber` (its long rates above 272,000 input tokens) and
 * `chat-latest` (https://developers.openai.com/api/docs/pricing, Specialized
 * models).
 */
const PUBLISHED: Record<string, SnapshotModel> = {
  "openai/chat-latest": { cacheRead: 0.5, input: 5, output: 30 },
  "openai/gpt-6-cyber": {
    cacheRead: 2,
    cacheWrite: 25,
    input: 20,
    output: 100,
    tiers: [
      { above: 272_000, cacheRead: 4, cacheWrite: 50, input: 40, output: 150 },
    ],
  },
  "moonshotai/kimi-k3.2-flash": {
    cacheRead: 0.006,
    cacheWrite: 0.3,
    cacheWrite1h: 0.6,
    input: 0.3,
    output: 1.2,
  },
  "typesafe/jev-1.13.0": { input: 0.042, output: 0 },
  "typesafe/jev-1.14.0": { input: 0.042, output: 0 },
  "typesafe/jev-latest": { input: 0.042, output: 0 },
};

function loadFromSnapshot(json: PricingSnapshot): void {
  loadRates({ ...json, models: { ...PUBLISHED, ...json.models } });
  fingerprint = hashRates();
}

/** Per-million rates as per-token ones, by the rules on {@link ModelRates}. */
const perToken = (
  m: SnapshotRates,
  twiceFor1h: boolean
): Omit<ModelRates, "tiers"> => {
  const input = m.input / PER_MILLION;
  const documented1h = twiceFor1h && m.cacheWrite ? input * 2 : 0;
  return {
    input,
    output: m.output / PER_MILLION,
    cacheWrite: (m.cacheWrite ?? 0) / PER_MILLION,
    cacheWrite1h:
      m.cacheWrite1h === undefined
        ? documented1h
        : m.cacheWrite1h / PER_MILLION,
    cacheRead:
      m.cacheRead === undefined ? input * 0.1 : m.cacheRead / PER_MILLION,
  };
};

function loadRates(json: PricingSnapshot): void {
  RATES.clear();
  for (const [id, m] of Object.entries(json.models)) {
    const twiceFor1h = TWICE_FOR_1H.has(id.slice(0, id.indexOf("/")));
    RATES.set(id, {
      ...perToken(m, twiceFor1h),
      tiers: (m.tiers ?? [])
        .map((tier) => ({
          above: tier.above,
          rates: perToken(tier, twiceFor1h),
        }))
        .sort((a, b) => a.above - b.above),
    });
  }
}

loadFromSnapshot(SNAPSHOT);

/**
 * Lays `read`, what models.dev listed, over the bundled snapshot's: a
 * model it lists takes its price, and one it does not list (yet, or any more)
 * keeps the snapshot's, so a model the snapshot prices ahead of models.dev
 * (`anthropic/claude-fable-5-2` before anomalyco/models.dev#13194) stays
 * priced.
 */
export const layRates = (read: PricingSnapshot["models"]): void =>
  loadFromSnapshot({ models: { ...SNAPSHOT.models, ...read } });

/**
 * Model ids a pricing lookup could not resolve. A miss prices at 0 and records
 * the id here; the API surfaces it. Never invent a fallback rate.
 */
const missingPricing = new Set<string>();

/** A model id's provider and model: `provider/model`, or a bare Claude id. */
const split = (id: string): { model: string; provider: string } => {
  const modelId = id.replace(CONTEXT_SUFFIX, "");
  const slash = modelId.indexOf("/");
  if (slash === -1) {
    return { provider: BARE_PROVIDER, model: modelId };
  }
  const provider = modelId.slice(0, slash);
  return {
    provider: PROVIDER_ALIASES[provider] ?? provider,
    model: modelId.slice(slash + 1),
  };
};

/** Whether `at` is in DeepSeek's peak hours (UTC, Monday through Friday). */
const inPeak = (at: number): boolean => {
  const when = new Date(at);
  const day = when.getUTCDay();
  if (day === 0 || day === 6) {
    return false;
  }
  const hour = when.getUTCHours();
  return PEAK.hours.some(([start, end]) => hour >= start && hour < end);
};

/**
 * What the provider's clock multiplies the model's listed rates by at `at`:
 * {@link PEAK}'s factor for a DeepSeek model in its peak hours, else 1.
 */
function clockFactor(id: string, at: number): number {
  const { provider, model } = split(id);
  const peak =
    PEAK.providers.has(provider) &&
    PEAK.model.test(model) &&
    inPeak(at) &&
    !(PEAK.holidaysOff.has(provider) && chineseHoliday(at));
  return peak ? PEAK.factor : 1;
}

/** The provider's listed rates for the model: exact → alias → normalized (`claude-sonnet-4.5` → `claude-sonnet-4-5`). */
const listed = (provider: string, model: string): ModelRates | undefined => {
  const exact = RATES.get(`${provider}/${model}`);
  if (exact) {
    return exact;
  }
  const alias = MODEL_ALIASES[model];
  const aliased = alias ? RATES.get(`${provider}/${alias}`) : undefined;
  if (aliased) {
    return aliased;
  }
  const normalized = model.replace(/[.@]/gu, "-");
  return normalized === model
    ? undefined
    : RATES.get(`${provider}/${normalized}`);
};

/**
 * What a model costs on its provider at `at` (epoch ms): `id` is
 * `provider/model`, or a bare Claude id, Anthropic's. Only that provider's
 * catalog prices it, with its clock applied ({@link clockFactor}); null when
 * the provider lists no price for it. Claude Code's context suffix
 * (`claude-opus-5-5[1m]`) is dropped first: in Anthropic's own catalog,
 * "Claude 4.6 and later models (except Claude Haiku 5.5) … include the full
 * 1M token context window at standard pricing"
 * (https://platform.claude.com/docs/en/about-claude/pricing); Haiku 5.5's
 * long-context price is its tier, which {@link costForUsage} picks.
 */
export function resolveRates(id: string, at: number): ModelRates | null {
  const { provider, model } = split(id);
  const rates = listed(provider, model);
  if (!rates) {
    return null;
  }
  const factor = clockFactor(id, at);
  const scale = (r: Omit<ModelRates, "tiers">): Omit<ModelRates, "tiers"> => ({
    input: r.input * factor,
    output: r.output * factor,
    cacheRead: r.cacheRead * factor,
    cacheWrite: r.cacheWrite * factor,
    cacheWrite1h: r.cacheWrite1h * factor,
  });
  return factor === 1
    ? rates
    : {
        ...scale(rates),
        tiers: rates.tiers.map((tier) => ({
          above: tier.above,
          rates: scale(tier.rates),
        })),
      };
}

/**
 * One request's cost at the rates of `at`:
 * `input*rIn + (output + reasoning)*rOut + cacheWrite5m*rCacheWrite + cacheWrite1h*rCacheWrite1h + cacheRead*rCacheRead`,
 * where the 1-hour writes are `cacheCreation1h` and the rest of
 * `cacheCreation` are 5-minute ones.
 *
 * The rates are those of the model's highest tier whose `above` the prompt is
 * over, else its base rates. The prompt is `input + cacheCreation + cacheRead`;
 * output never counts. "A request's prompt length counts all of its input
 * tokens, including cache reads and cache writes. Each request is priced on
 * its own: a request over the threshold pays the higher prices even when part
 * of its prompt is a cache hit"
 * (https://platform.claude.com/docs/en/about-claude/pricing). So only one
 * request's tokens are ever priced together, never a turn's sum.
 *
 * Null when the provider lists no price for the model; the id is recorded in
 * {@link missingPricing}.
 */
export function costForUsage(
  modelId: string,
  tokens: UsageTokens,
  at: number
): number | null {
  const listedRates = resolveRates(modelId, at);
  if (!listedRates) {
    missingPricing.add(modelId);
    return null;
  }
  const prompt = tokens.input + tokens.cacheCreation + tokens.cacheRead;
  const rates =
    listedRates.tiers.findLast((tier) => prompt > tier.above)?.rates ??
    listedRates;
  const write1h = tokens.cacheCreation1h ?? 0;
  return (
    tokens.input * rates.input +
    (tokens.output + tokens.reasoning) * rates.output +
    (tokens.cacheCreation - write1h) * rates.cacheWrite +
    write1h * rates.cacheWrite1h +
    tokens.cacheRead * rates.cacheRead
  );
}

/**
 * What one token of each kind costs a request of `prompt` tokens on
 * `modelId` at `at`, dollars, with a cache write at the lifetime `ttl` (a
 * `1h` write at its own rate, anything else at the 5-minute one): the
 * listed rates a move's price starts from (hub decide.ts), before the
 * session's own turns scale them. Null when the provider lists no price.
 */
export function promptRates(
  modelId: string,
  ttl: string | null,
  prompt: number,
  at: number
): { input: number; output: number; read: number; write: number } | null {
  const listedRates = resolveRates(modelId, at);
  if (!listedRates) {
    return null;
  }
  const rates =
    listedRates.tiers.findLast((tier) => prompt > tier.above)?.rates ??
    listedRates;
  return {
    input: rates.input,
    output: rates.output,
    read: rates.cacheRead,
    write: ttl === "1h" ? rates.cacheWrite1h : rates.cacheWrite,
  };
}

/**
 * One request's usage on `model` (`provider/model`) at `at` (epoch ms), priced
 * on its own by {@link costForUsage}: the unit a turn's usage is summed from.
 * `reasoning` is what OpenCode counts apart from `output` and bills as
 * output; pi-ai's reasoning is already inside `output`, so pi passes none.
 */
export const pricedRequest = (
  model: string,
  {
    reasoning = 0,
    ...usage
  }: Omit<ModelTurnUsage, "costUsd" | "model"> & {
    reasoning?: number;
  },
  at: number
): ModelTurnUsage => ({
  model,
  ...usage,
  costUsd: costForUsage(
    model,
    {
      input: usage.input,
      output: usage.output,
      cacheRead: usage.cacheRead,
      cacheCreation: usage.cacheWrite,
      ...(usage.cacheWrite1h === undefined
        ? {}
        : { cacheCreation1h: usage.cacheWrite1h }),
      reasoning,
    },
    at
  ),
});

/** What models.dev lists now; undefined when it doesn't answer, or its answer prices nothing. */
const readModelsDev = async (): Promise<
  PricingSnapshot["models"] | undefined
> => {
  try {
    const read = await fetchLive(modelsDevUrl());
    if (read.kind === "unanswered" || !read.value.ok) {
      return;
    }
    const { models } = filterModelsDev(await read.value.json());
    return Object.keys(models).length > 0 ? models : undefined;
  } catch {
    // Offline, or an answer that is no JSON: nothing was read.
  }
};

/**
 * Refresh the in-memory rates from models.dev ({@link layRates}) when a read
 * is due, and answer what it listed: a day after the last that succeeded, or
 * {@link readTries}' wait after one that failed. Undefined when nothing was
 * read, which leaves the rates as they are. The rates are the thread's own,
 * so the hub's (server.ts), the agent's loop (agent usage/kept-rates.ts, for
 * its session hosts too) and its stores thread (usage/scanner.ts) each ask
 * this every minute; when a read is due is decided here alone.
 */
export async function refreshPricing(): Promise<
  PricingSnapshot["models"] | undefined
> {
  if (Date.now() < nextRead) {
    return;
  }
  const models = await readModelsDev();
  if (!models) {
    const step = readTries.failed();
    nextRead =
      step.kind === "wait" ? Date.now() + step.ms : Number.POSITIVE_INFINITY;
    return;
  }
  readTries.succeeded();
  nextRead = Date.now() + DAY_MS;
  layRates(models);
  return models;
}

/** One models.dev `cost` (or one of its `tiers`), per million tokens. */
const MODELS_DEV_COST = {
  cache_read: optional(number()),
  cache_write: optional(number()),
  cache_write_1h: optional(number()),
  input: optional(number()),
  output: optional(number()),
};
const ModelsDevCostSchema = object(MODELS_DEV_COST);
type ModelsDevCost = InferOutput<typeof ModelsDevCostSchema>;

/** One of a models.dev cost's `tiers`: its rates, and what it is a tier of. */
const ModelsDevTierSchema = object({
  ...MODELS_DEV_COST,
  tier: optional(
    object({ size: optional(number()), type: optional(string()) })
  ),
});
type ModelsDevTier = InferOutput<typeof ModelsDevTierSchema>;

/** One model of a models.dev catalog, as far as pricing reads it. */
const ModelsDevModelSchema = object({
  cost: optional(
    object({
      ...MODELS_DEV_COST,
      tiers: optional(array(ModelsDevTierSchema)),
    })
  ),
});

/** One provider's models.dev catalog: its models, each read on its own. */
const ModelsDevCatalogSchema = object({
  models: optional(record(string(), unknown())),
});

/** A models.dev cost as snapshot rates; undefined without input and output prices. */
const ratesOf = (cost: ModelsDevCost): SnapshotRates | undefined => {
  if (cost.input === undefined || cost.output === undefined) {
    return undefined;
  }
  const rates: SnapshotRates = { input: cost.input, output: cost.output };
  if (cost.cache_write_1h !== undefined) {
    rates.cacheWrite1h = cost.cache_write_1h;
  }
  if (cost.cache_write !== undefined) {
    rates.cacheWrite = cost.cache_write;
  }
  if (cost.cache_read !== undefined) {
    rates.cacheRead = cost.cache_read;
  }
  return rates;
};

/**
 * A model's `context` tiers, each above its `tier.size`; every other tier is
 * named (`key: type`) in `skipped`.
 */
const contextTiers = (
  key: string,
  tiers: ModelsDevTier[],
  skipped: string[]
): NonNullable<SnapshotModel["tiers"]> =>
  tiers.flatMap((tier) => {
    const rates = ratesOf(tier);
    if (
      tier.tier?.type !== "context" ||
      tier.tier.size === undefined ||
      !rates
    ) {
      skipped.push(`${key}: ${tier.tier?.type ?? "untyped"}`);
      return [];
    }
    return [{ above: tier.tier.size, ...rates }];
  });

/**
 * models.dev's {@link CATALOGS} as rates keyed `provider/model`. The bundled
 * snapshot is this function's output (`bun run pricing` in packages/core).
 * A `cost.tiers` entry of type `context` is a long-context tier above its
 * `tier.size`; a tier of any other type is left out and named in
 * `skippedTiers`.
 */
export function filterModelsDev(raw: unknown): PricingSnapshot {
  const models: Record<string, SnapshotModel> = {};
  const skippedTiers: string[] = [];
  for (const provider of CATALOGS) {
    const catalog = safeParse(
      ModelsDevCatalogSchema,
      isRecord(raw) ? raw[provider] : undefined
    );
    if (!(catalog.success && catalog.output.models)) {
      continue;
    }
    for (const [id, model] of Object.entries(catalog.output.models)) {
      const read = safeParse(ModelsDevModelSchema, model);
      if (!read.success) {
        continue;
      }
      const { cost } = read.output;
      const entry: SnapshotModel | undefined = cost && ratesOf(cost);
      if (!entry) {
        continue;
      }
      const key = `${provider}/${id}`;
      const tiers = contextTiers(key, cost?.tiers ?? [], skippedTiers);
      if (tiers.length > 0) {
        entry.tiers = tiers;
      }
      models[key] = entry;
    }
  }
  return { source: MODELS_DEV_URL, models, skippedTiers };
}
