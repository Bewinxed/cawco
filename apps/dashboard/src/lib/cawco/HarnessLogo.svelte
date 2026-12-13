<script lang="ts" module>
  import type { HarnessKind } from "@cawco/core/harness/kinds";
  import { LogoClaude, LogoOpenai, SvgAntigravity } from "@cawco/icons/marks";
  import OpenCodeLogo from "./OpenCodeLogo.svelte";
  import PiLogo from "./PiLogo.svelte";

  /**
   * Each CLI's mark, by its id: the harnesses CawCo runs, and the CLIs it
   * installs beside them (core TOOL_CATALOG). Antigravity's is Iconify's
   * `logos:antigravity`, under its harness's kind and its tool's id alike;
   * Codex's is OpenAI's, `logos:openai-icon`.
   */
  /**
   * Antigravity's mark as an image of its SVG: drawn in place it is 67
   * elements and ten blur filters, a sixth of New Session's sheet, each
   * styled and its blurs painted on the open. Its colours are its own (no
   * `currentColor`), so as an image it draws the same. A data URL loads in
   * the task that sets it, so it is in the first frame that draws it.
   */
  const AGY = `data:image/svg+xml,${encodeURIComponent(
    // An image's SVG names its own namespace; Iconify's source leaves it out.
    SvgAntigravity.replace("<svg ", '<svg xmlns="http://www.w3.org/2000/svg" ')
  )}`;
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
      src={Mark}
    />{:else}<Mark class="size-full" />{/if}</span
>
