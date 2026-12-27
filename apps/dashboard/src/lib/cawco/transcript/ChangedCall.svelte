<script lang="ts">
  /**
   * A hook's change to a call that is drawn as a card of its own (a message
   * sent, a page, a delegate, a subagent): the hook on a line under it, which
   * opens the call as the agent made it. Nothing for a call that ran as made.
   */
  import CollapsibleLazy from "#lib/components/ui/collapsible/collapsible-lazy.svelte";
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import type { Message } from "../types";
  import ChangedBadge from "./ChangedBadge.svelte";
  import { disclosureAt } from "./disclosure.svelte";
  import OriginalCall from "./OriginalCall.svelte";

  let { message }: { message: Message } = $props();

  const changed = $derived(message.metadata?.toolChanged);
  const open = $derived(
    disclosureAt(message.instanceId, `${message.id}:original`)
  );
</script>

{#if changed}
  <Collapsible.Root
    data-slot="changed-call"
    class="mb-items"
    bind:open={open.get, open.set}
  >
    <Collapsible.Trigger class="group/bhead rail-hang w-full" look="head">
      <ChangedBadge {changed} />
      <span
        data-slot="chev"
        aria-hidden="true"
        class="flex-none grid place-items-center text-tx-2 motion-safe:transition-[rotate] motion-safe:duration-(--duration-fast) motion-safe:ease-out group-state-open/bhead:rotate-90"
        data-box><IconChevronRight class="size-icon-16 block" /></span
      >
    </Collapsible.Trigger>
    <Collapsible.Content>
      <CollapsibleLazy count={1} open={open.get()}>
        <OriginalCall {changed} />
      </CollapsibleLazy>
    </Collapsible.Content>
  </Collapsible.Root>
{/if}
