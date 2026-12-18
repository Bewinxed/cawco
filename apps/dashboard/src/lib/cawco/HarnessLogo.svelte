<script lang="ts" module>
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { LogoClaude, LogoOpenai } from "@cawco/icons/marks";
  import agy1x from "../assets/brand/antigravity@1x.png?inline";
  import agy2x from "../assets/brand/antigravity@2x.png?inline";
  import agy3x from "../assets/brand/antigravity@3x.png?inline";
  import OpenCodeLogo from "./OpenCodeLogo.svelte";
  import PiLogo from "./PiLogo.svelte";

  /**
   * Each CLI's mark, by its id: the harnesses CawCo runs, and the CLIs it
   * installs beside them (core TOOL_CATALOG). Antigravity's is Iconify's
   * `logos:antigravity`, under its harness's kind and its tool's id alike;
   * Codex's is OpenAI's, `logos:openai-icon`.
   */
  /**
   * Antigravity's mark as a picture of its SVG at this size, for each
   * display's ratio (`bun run antigravity-mark`): drawn in place it is 67
   * elements and ten blur filters, a sixth of New Session's sheet, each
   * styled and its blurs painted on the open. Its colours are its own (no
   * `currentColor`), so as a picture it draws the same. Never an SVG image:
   * one loaded empties WebKit's font cache, and the next restyle of the root
   * goes over the whole page (scripts/lint/design/svg-image.mjs). A data URL
   * loads in the task that sets it, so it is in the first frame that draws it.
   */
  const AGY = `${agy1x} 1x, ${agy2x} 2x, ${agy3x} 3x`;
  const MARKS = {
    claude: LogoClaude,
    opencode: OpenCodeLogo,
    pi: PiLogo,
    codex: LogoOpenai,
    agy: AGY,
    antigravity: AGY,
  } satisfies Record<HarnessKind | "antigravity", unknown>;

  /** A CLI with a mark: a harness, or a tool of the catalog that has one. */
  export type MarkedCli = keyof typeof MARKS;

  /**
   * The marks drawn in one ink: Codex's (OpenAI's) ships black, which
   * vanishes on the dark theme, so it is filled with `--color-tx`
   * and follows the theme, as ProviderLogo's single-ink marks do.
   */
  const INK: ReadonlySet<MarkedCli> = new Set(["codex"]);

  /** Whether the CLI with this id has a mark to draw. */
  export const hasMark = (id: string): id is MarkedCli => id in MARKS;
</script>

<script lang="ts">
  import { cn } from "#lib/utils.js";

  /** A harness's mark, or a catalog CLI's (Configure › Command-line tools' heads). */
  let {
    harness,
    class: className,
    ...rest
  }: {
    harness: MarkedCli;
    /** Its size where it stands larger than a glyph (an empty state's figure); 16px by default. */
    class?: string;
    /** Its root's hooks: `data-box` on a mark line. */
    [attribute: `data-${string}`]: unknown;
  } = $props();
  const Mark = $derived(MARKS[harness]);
</script>

<span
  data-slot="harness-logo"
  class={cn(
    "inline-flex size-icon-16 flex-none text-inherit data-ink:text-tx data-ink:[&_path]:fill-current",
    className
  )}
  data-harness-logo={harness}
  data-ink={INK.has(harness) || undefined}
  {...rest}
  >{#if typeof Mark === "string"}<img
      alt=""
      class="size-full"
      draggable="false"
      src={agy1x}
      srcset={Mark}
    />{:else}<Mark class="size-full" />{/if}</span
>
