<script lang="ts" module>
  /** One document a `list_docs` call listed, as it stood at the call. */
  export interface ListedDoc {
    content: string;
    path: string;
    updatedAt?: string;
  }
</script>

<script lang="ts">
  /** The documents a `list_docs` call listed: one fold each, its text in the well when opened. */
  import * as Collapsible from "#lib/components/ui/collapsible/index.js";
  import { IconChevronRight } from "#lib/icons.js";
  import MemoryWell from "./MemoryWell.svelte";

  let { docs }: { docs: ListedDoc[] } = $props();

  const day = (iso: string): string =>
    new Date(iso).toLocaleDateString([], {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  const lines = (text: string): number => text.split("\n").length;
</script>

<div class="flex flex-col gap-space-1">
  {#each docs as doc (doc.path)}
    <Collapsible.Root data-bones-row>
      <Collapsible.Trigger data-doc class="group w-full" look="head">
        <span
          data-slot="path"
          class="flex-auto min-w-0 overflow-clip text-ellipsis whitespace-nowrap font-(family-name:--font-mono) text-tx"
          >{doc.path}</span
        >
        {#if doc.updatedAt}
          <span
            data-slot="meta"
            class="flex-none text-sm font-normal text-tx-2 num"
            >{day(doc.updatedAt)}</span
          >
        {/if}
        <span
          data-slot="meta"
          class="flex-none text-sm font-normal text-tx-2 num"
          >{lines(doc.content)} lines</span
        >
        <span
          data-slot="chev"
          class="flex-none grid place-items-center text-tx-2 transition-[rotate] duration-(--duration-fast) ease-out motion-reduce:transition-off group-state-open:rotate-90"
          data-box><IconChevronRight class="size-icon-sm block" /></span
        >
      </Collapsible.Trigger>
      <!-- Folds like the row that holds it: grows open and folds shut
           from the header, which the transcript holds in place. -->
      <Collapsible.Content>
        <div data-slot="doc-body" class="pt-space-1 pb-space-2">
          <MemoryWell source={doc.content} />
        </div>
      </Collapsible.Content>
    </Collapsible.Root>
  {/each}
</div>
