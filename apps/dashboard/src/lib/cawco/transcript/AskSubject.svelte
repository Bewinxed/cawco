<script lang="ts">
  /**
   * What an ask acts on (core `PermissionSubject`), as a reference: the
   * kit's inline chip (ui/chip `inline`, the chip every reference in the
   * conversation stands on), led by the mark the conversation's tool row
   * gives the same call (descriptors.ts `describeTool`: the site's icon for
   * a page, giving way to the tool's glyph in its family's ink), so a URL,
   * a path or a tool looks the same in the card and in the row the call
   * leaves. Its words in two inks: what names it in the label's ink (a
   * page's host, a file's name, a search's words, a tool's own name), and
   * where it sits muted (the page's path, the file's folder, the tool's
   * server, at the body weight). An MCP tool leads with its server's own
   * mark where the kit draws one (ProviderLogo, as Configure and the
   * sign-in card do). The chip stands in the lede's sentence after its verb
   * and wraps inside its line rather than cutting: an ask's subject is read
   * whole before it is granted (DESIGN.md, Permissions: "all open").
   */
  import type { PermissionSubject } from "@cawco/core/permission-presentation";
  import { SvelteSet } from "svelte/reactivity";
  import ProviderLogo, {
    hasProviderLogo,
  } from "#lib/components/features/ProviderLogo.svelte";
  import { describeTool } from "#lib/components/features/tool-cards/descriptors.js";
  import { chipVariants } from "#lib/components/ui/chip/index.js";
  import { GlyphSwap } from "#lib/components/ui/glyph-swap/index.js";

  let {
    subject,
    toolName,
    input,
  }: {
    subject: PermissionSubject;
    /** The call's tool and input, read for its row's mark. */
    toolName: string;
    input: Record<string, unknown>;
  } = $props();

  const row = $derived(describeTool(toolName, input, undefined, "pending"));
  const provider = $derived(
    subject.kind === "tool" ? subject.server.toLowerCase() : ""
  );

  /** Its words: what names it, and where it sits, in the order a person reads them. */
  const words = $derived.by((): { text: string; names: boolean }[] => {
    switch (subject.kind) {
      case "tool":
        return [
          { text: `${subject.server} `, names: false },
          { text: subject.tool, names: true },
        ];
      case "url": {
        const url = URL.canParse(subject.text) ? new URL(subject.text) : null;
        if (!url?.host) {
          return [{ text: subject.text, names: true }];
        }
        // A page reached over https says no scheme, as the row's host does;
        // any other scheme is said, muted, before the host.
        const path = `${url.pathname === "/" ? "" : url.pathname}${url.search}${url.hash}`;
        return [
          ...(url.protocol === "https:"
            ? []
            : [{ text: `${url.protocol}//`, names: false }]),
          { text: url.host, names: true },
          ...(path ? [{ text: path, names: false }] : []),
        ];
      }
      case "path": {
        const cut = subject.text.lastIndexOf("/") + 1;
        return [
          ...(cut > 0
            ? [{ text: subject.text.slice(0, cut), names: false }]
            : []),
          { text: subject.text.slice(cut), names: true },
        ];
      }
      case "query":
        return [{ text: subject.text, names: true }];
    }
  });

  const TOOL = "tool";
  const broken = new SvelteSet<string>();
  const Icon = $derived(row.icon);
</script>

<span
  class={chipVariants({
    variant: "inline",
    class:
      "whitespace-normal [&>[data-slot=label]]:max-w-none [&>[data-slot=label]]:overflow-visible [&>[data-slot=label]]:wrap-anywhere",
  })}
  data-slot="subject"
>
  <span
    aria-hidden="true"
    class="grid size-(--chip-mark) flex-none place-items-center {row.color}"
    data-box
    data-slot="mark"
  >
    {#if provider && hasProviderLogo(provider)}
      <ProviderLogo {provider} size="fill" />
    {:else}
      <GlyphSwap
        shows={row.favicon && !broken.has(row.favicon) ? row.favicon : TOOL}
      >
        {#snippet glyph(key)}
          {#if key === TOOL}
            <Icon class="block size-full" />
          {:else}
            <!-- biome-ignore lint/a11y/noNoninteractiveElementInteractions: onerror is an image-load callback — a site with no icon keeps the tool's glyph -->
            <img
              alt=""
              class="block size-full rounded-xs"
              onerror={() => broken.add(key)}
              src={key}
            />
          {/if}
        {/snippet}
      </GlyphSwap>
    {/if}
  </span>
  <span data-slot="label"
    >{#each words as part, at (at)}<span
        class={part.names ? "text-tx" : "font-normal text-tx-2"}
        >{part.text}</span
      >{/each}</span
  >
</span>
