/**
 * Each account provider's mark, as SVG source (unplugin-icons' `?raw`), and
 * the two ways Accounts draws it: the logo as it ships, and one silhouette
 * in a single ink (an account's tile tints it in the account's hue).
 *
 * The silhouette is a luminance mask built from the mark: every shape it
 * paints becomes white (shown), and a white shape over a coloured one (the
 * K cut out of Kimi's square, Groq's ring) becomes black, so it stays a
 * hole instead of filling in. A mark drawn in one dark or plain ink (OpenAI,
 * OpenRouter, Grok) has no colour of its own to keep, so its logo is that
 * silhouette in `--color-tx`, and follows the theme.
 *
 * A provider nobody draws a mark for here has none: its tile carries the
 * accounts glyph.
 */
import {
  SvgAntigravity as antigravity,
  SvgBaseten as baseten,
  SvgBedrock as bedrock,
  SvgCerebras as cerebras,
  SvgClaude as claude,
  SvgCloudflare as cloudflare,
  SvgCopilot as copilot,
  SvgDeepseek as deepseek,
  SvgFireworks as fireworks,
  SvgGemini as gemini,
  SvgGrok as grok,
  SvgGroq as groq,
  SvgHuggingface as huggingface,
  SvgKimi as kimi,
  SvgMeta as meta,
  SvgMinimax as minimax,
  SvgMistral as mistral,
  SvgMoonshot as moonshot,
  SvgNvidia as nvidia,
  SvgOpenai as openai,
  SvgOpencode as opencode,
  SvgOpenrouter as openrouter,
  SvgPerplexity as perplexity,
  SvgQwen as qwen,
  SvgTogether as together,
  SvgVercel as vercel,
  SvgXiaomi as xiaomi,
  SvgZhipu as zhipu,
} from "@cawco/icons/marks";

/** Account provider id (pi-ai's, or OpenCode's own) → its mark's source. */
const SOURCES: Record<string, string> = {
  anthropic: claude,
  antigravity,
  "openai-codex": openai,
  openai,
  "azure-openai-responses": openai,
  "github-copilot": copilot,
  openrouter,
  zai: zhipu,
  "zai-coding-cn": zhipu,
  "zai-coding-plan": zhipu,
  xai: grok,
  groq,
  cerebras,
  google: gemini,
  "google-vertex": gemini,
  "google-gemini-cli": gemini,
  mistral,
  deepseek,
  "kimi-coding": kimi,
  moonshotai: moonshot,
  "moonshotai-cn": moonshot,
  minimax,
  "minimax-cn": minimax,
  fireworks,
  together,
  "vercel-ai-gateway": vercel,
  "amazon-bedrock": bedrock,
  opencode,
  "opencode-go": opencode,
  huggingface,
  nvidia,
  "qwen-token-plan": qwen,
  "qwen-token-plan-cn": qwen,
  "qwen-token-plan-individual": qwen,
  meta,
  perplexity,
  baseten,
  "cloudflare-workers-ai": cloudflare,
  "cloudflare-ai-gateway": cloudflare,
  xiaomi,
  "xiaomi-token-plan-cn": xiaomi,
  "xiaomi-token-plan-ams": xiaomi,
  "xiaomi-token-plan-sgp": xiaomi,
};

/** A mark, read once: its box, what it paints, and how it is drawn. */
export interface Mark {
  /** The logo as it ships, sized to its box; null when it is drawn in one ink. */
  logo: string | null;
  /**
   * The silhouette in `currentColor`, as inline SVG source whose ids all
   * start with `id`, one element's own.
   */
  silhouette: (id: string) => string;
}

/**
 * A paint in a mark's source, or a mask of its own, whole: what is white in
 * one is what it shows, so it is kept as written and none of it is a paint.
 */
const PAINT = /<mask\b[\s\S]*?<\/mask>|(fill|stroke|stop-color)="([^"]+)"/gu;
const HEX = /^[\da-f]{3}$|^[\da-f]{6}$/iu;
const HEX6 = /^[\da-f]{6}$/iu;
const SVG_PARTS = /<svg[^>]*viewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/u;
const BOX_SPLIT = /[\s,]+/u;
/** An id in a mark's source, where it is given and where it is read. */
const IDS = /\bid="|url\(#|href="#/gu;

/** A colour's lightness, 0 to 1, for the hex and named inks marks use. */
function lightness(colour: string): number | null {
  const named: Record<string, string> = {
    white: "#ffffff",
    black: "#000000",
    gold: "#ffd700",
  };
  const hex = (named[colour.toLowerCase()] ?? colour).replace("#", "");
  if (!HEX.test(hex)) {
    return null;
  }
  // @limit external: CSS hex colour: six digits, two each for red, green and blue (CSS Color 4, section 5.2)
  const full =
    hex.length === 3
      ? [...hex].map((digit) => digit + digit).join("")
      : hex.slice(0, 6);
  const [r, g, b] = [0, 2, 4].map(
    (at) => Number.parseInt(full.slice(at, at + 2), 16) / 255
  );
  return (Math.max(r, g, b) + Math.min(r, g, b)) / 2;
}

/** Whether a colour is chromatic enough to be the mark's own (not ink, not paper). */
function chromatic(colour: string): boolean {
  const hex = colour.replace("#", "");
  if (!HEX6.test(hex)) {
    return colour.startsWith("url(") || colour.toLowerCase() === "gold";
  }
  const [r, g, b] = [0, 2, 4].map((at) =>
    Number.parseInt(hex.slice(at, at + 2), 16)
  );
  return Math.max(r, g, b) - Math.min(r, g, b) > 40;
}

const marks = new Map<string, Mark | null>();

/** The provider's mark; null when nobody draws one for it here. */
export function markOf(provider: string): Mark | null {
  if (marks.has(provider)) {
    return marks.get(provider) ?? null;
  }
  const source = SOURCES[provider];
  const parts = source?.match(SVG_PARTS);
  if (!parts) {
    marks.set(provider, null);
    return null;
  }
  const [, box, body] = parts;
  const paints = [...body.matchAll(PAINT)]
    .map(([, , colour]) => colour)
    .filter((colour) => colour !== undefined && colour !== "none");
  const white = (colour: string) => (lightness(colour) ?? 0) > 0.92;
  /** White over something coloured is a cut-out; white alone is the ink. */
  const cuts = paints.some((colour) => !white(colour));
  const silhouette = body.replace(
    PAINT,
    (all, attr: string | undefined, colour: string) =>
      attr === undefined || attr === "stop-color" || colour === "none"
        ? all
        : `${attr}="${cuts && white(colour) ? "#000" : "#fff"}"`
  );
  const [x, y, w, h] = box.split(BOX_SPLIT).map(Number);
  const mark: Mark = {
    logo: paints.some(chromatic)
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="100%" height="100%">${body}</svg>`
      : null,
    // Drawn in place, never as an SVG image (a mask's url): one loaded empties
    // WebKit's font cache, and the next restyle of the root goes over the
    // whole page (scripts/lint/design/svg-image.mjs).
    silhouette: (id) =>
      `<svg viewBox="${box}" width="100%" height="100%"><mask id="${id}" maskUnits="userSpaceOnUse" x="${x}" y="${y}" width="${w}" height="${h}"><g fill="#fff">${silhouette.replace(IDS, (start) => `${start}${id}-`)}</g></mask><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="currentColor" mask="url(#${id})"/></svg>`,
  };
  marks.set(provider, mark);
  return mark;
}
