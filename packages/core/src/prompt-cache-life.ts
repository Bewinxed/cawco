/**
 * How long a provider keeps a prompt cached after the last request that used
 * it, as the provider documents it for the lifetime a harness asks for: none
 * of those that run on several providers asks for one. pi sends its short
 * retention unless told otherwise (`PI_CACHE_RETENTION`, pi docs
 * environment-variables.md), and "OpenCode doesn't send a cache lifetime by
 * default, so each provider uses its own default"
 * (opencode.ai/docs/models, Cache lifetime).
 *
 * Only a documented number is here. A provider that documents none has none:
 * Google AI Studio ("no guaranteed retention window",
 * ai.google.dev/gemini-api/docs/caching), DeepSeek ("usually within a few
 * hours to a few days", api-docs.deepseek.com/guides/kv_cache), Fireworks
 * ("at least several minutes … up to several hours",
 * docs.fireworks.ai/guides/prompt-caching), xAI, MiniMax and Z.ai (a cache,
 * no lifetime), and Amazon Bedrock and the gateways, where it is the model's.
 */
import { OPENAI_CACHE_MS } from "./harness/codex";
import type { HarnessKind } from "./harness/kinds";
import { traitsOf } from "./harness/traits";
import { HOUR_MS, MINUTE_MS } from "./time";

const PROVIDER_CACHE_MS: Readonly<Record<string, number>> = {
  // "By default, the cache has a 5-minute lifetime" (platform.claude.com/docs/en/build-with-claude/prompt-caching).
  anthropic: 5 * MINUTE_MS,
  // "The default is 30m" (learn.microsoft.com/azure/foundry/openai/how-to/prompt-caching).
  azure: OPENAI_CACHE_MS,
  // "A cached prefix expires no later than 24 hours after it's created" (docs.cloud.google.com/gemini/platform/models/capabilities/context-caching).
  "google-vertex": 24 * HOUR_MS,
  // "All cached data automatically expires after 2 hours without use" (console.groq.com/docs/prompt-caching).
  groq: 2 * HOUR_MS,
  // "the system uses the 5m TTL by default" (platform.kimi.ai/docs/guide/context-caching).
  moonshotai: 5 * MINUTE_MS,
  openai: OPENAI_CACHE_MS,
  // The same models on a ChatGPT plan.
  "openai-codex": OPENAI_CACHE_MS,
};

/**
 * The longest a session's prompt cache is documented to live after a
 * request: its harness's own (core harness `promptCacheMaxMs`), or, where
 * its models are several providers', its model's (`provider/id`). Null when
 * none is documented, and for a model that names no provider.
 */
export const promptCacheLife = (
  harness: HarnessKind | null | undefined,
  model: string | null | undefined
): number | null => {
  const life = traitsOf(harness).promptCacheMaxMs;
  return life === "by-provider"
    ? (PROVIDER_CACHE_MS[model?.split("/")[0] ?? ""] ?? null)
    : life;
};
