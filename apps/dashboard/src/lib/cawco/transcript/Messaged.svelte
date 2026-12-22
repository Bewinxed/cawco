<script lang="ts">
  /**
   * A message this session sent another (`handoff`): whether it went, whom
   * to as that session's chip, and what it says folded to its first line.
   * One the hub refused says why.
   */
  import { refusalOf, resultField } from "@cawco/core/tool-presentation";
  import type { ToolDescriptor } from "#lib/components/features/tool-cards/descriptors.js";
  import NamedThing from "../NamedThing.svelte";
  import type { Message } from "../types";
  import { disclosure } from "./disclosure.svelte";
  import FoldedWords from "./FoldedWords.svelte";
  import { messagedTo } from "./present";

  let { message, tool }: { message: Message; tool: ToolDescriptor } = $props();

  const meta = $derived(message.metadata ?? {});
  const failed = $derived(meta.toolStatus === "error");
  const to = $derived(messagedTo(message));
  const refusal = $derived(
    failed ? refusalOf(resultField(meta.toolResult)) : undefined
  );
  const Icon = $derived(tool.icon);
</script>

<div data-slot="messaged" class="mb-items max-w-measure">
  <div
    data-slot="trow"
    class="rail-line w-full min-h-row-compact coarse:min-h-control-lg type-label text-tx"
  >
    <span data-slot="rail-cell" class="rail-cell">
      <span
        class="grid place-items-center {tool.color} data-err:text-danger"
        data-err={failed || undefined}><Icon class="size-icon-16 block" /></span
      >
    </span>
    <span class="flex min-w-0 items-baseline gap-inside" data-box>
      <span class="flex-none">{tool.label}</span>
      <span class="min-w-0"><NamedThing href={to.href} label={to.label} /></span
      >
    </span>
  </div>
  <div class="rail-hang flex flex-col gap-inside">
    {#if refusal}
      <p class="m-0 type-body text-danger wrap-anywhere">
        {refusal}
      </p>
    {/if}
    <FoldedWords
      disclosed={disclosure(message)}
      lines={1}
      source={meta.handoffBrief ?? ""}
    />
  </div>
</div>
