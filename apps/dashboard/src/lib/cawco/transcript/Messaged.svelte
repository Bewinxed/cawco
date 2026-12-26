<script lang="ts">
  /**
   * A message this session sent another (`handoff`): whether it went, whom
   * to as that session's chip, and what it says folded to its first line.
   * One the hub refused is one line, as any other call is: the agent read
   * why and went on. It opens on why, and the message that didn't go.
   */
  import { refusalOf, resultField } from "@cawco/core/tool-presentation";
  import type { ToolDescriptor } from "#lib/components/features/tool-cards/descriptors.js";
  import CollapsibleLazy from "#lib/components/ui/collapsible/collapsible-lazy.svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { wellVariants } from "#lib/components/ui/well/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import NamedThing from "../NamedThing.svelte";
  import type { Message } from "../types";
  import { disclosure, disclosureAt } from "./disclosure.svelte";
  import FoldedWords from "./FoldedWords.svelte";
  import { messagedTo } from "./present";
  import Refusal from "./Refusal.svelte";

  let { message, tool }: { message: Message; tool: ToolDescriptor } = $props();

  const meta = $derived(message.metadata ?? {});
  const failed = $derived(meta.toolStatus === "error");
  const to = $derived(messagedTo(message));
  const refusal = $derived(
    failed ? refusalOf(resultField(meta.toolResult)) : undefined
  );
  const brief = $derived(meta.handoffBrief ?? "");
  const disclosed = $derived(disclosure(message));
  const Icon = $derived(tool.icon);
</script>

{#snippet line()}
  <span data-slot="rail-cell" class="rail-cell">
    <span class="grid place-items-center {tool.color}"
      ><Icon class="size-icon-16 block" /></span
    >
  </span>
  <!-- The chip stands above a refused line's stretched trigger, so it keeps its own press. -->
  <span class="flex min-w-0 items-baseline gap-inside" data-box>
    <span class="flex-none">{tool.label}</span>
    <span class="relative z-1 min-w-0"
      ><NamedThing href={to.href} label={to.label} /></span
    >
  </span>
{/snippet}

{#if failed}
  <Collapsible.Root
    data-slot="messaged"
    bind:open={disclosed.get, disclosed.set}
  >
    <div
      data-slot="trow"
      class="relative rail-line w-full min-h-row-compact coarse:min-h-control-lg type-label text-tx"
    >
      {@render line()}
      <Collapsible.Trigger
        aria-label="{tool.label} {to.label}"
        class="group/toggle ms-auto grid flex-none place-items-center text-tx-2"
        data-box
        look="opener"
      >
        <span
          data-slot="chev"
          aria-hidden="true"
          class="grid place-items-center group-state-open/toggle:rotate-90 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out"
          ><IconChevronRight class="size-icon-16 block" /></span
        >
      </Collapsible.Trigger>
    </div>
    <Collapsible.Content>
      <CollapsibleLazy count={1} open={disclosed.get()}>
        {#if refusal}
          <Refusal class="mt-inside mb-items ms-x-hang" prose words={refusal} />
        {/if}
        {#if brief}
          <div
            class={wellVariants({
              class: "flex flex-col gap-inside mt-items mb-items ms-well-hang",
            })}
          >
            <span class="type-label text-tx-2">message</span>
            <FoldedWords
              disclosed={disclosureAt(
                message.instanceId,
                `${message.id}:brief`
              )}
              lines={3}
              source={brief}
            />
          </div>
        {/if}
      </CollapsibleLazy>
    </Collapsible.Content>
  </Collapsible.Root>
{:else}
  <div data-slot="messaged" class="mb-items max-w-measure">
    <div
      data-slot="trow"
      class="rail-line w-full min-h-row-compact coarse:min-h-control-lg type-label text-tx"
    >
      {@render line()}
    </div>
    <div class="rail-hang">
      <FoldedWords {disclosed} lines={1} source={brief} />
    </div>
  </div>
{/if}
