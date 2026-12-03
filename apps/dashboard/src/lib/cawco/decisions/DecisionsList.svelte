<script lang="ts">
  import type { DecisionPageSummary } from "@cawco/core/decisions";
  /**
   * The project's decision pages as one list (design-previews/decisions-list,
   * the owner's pick of 10-24: "A list, links as words on the cards"): a
   * search over one raised list grouped by standing (DecisionGroups). While
   * the pages are first read, the list stands as its skeleton and the
   * search waits.
   */
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { waitWords } from "@cawco/core/words/waits";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import decisionsListBones from "#lib/components/ui/skeleton/bones/decisions-list.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconClose, IconSearch } from "#lib/icons.js";
  import DecisionGroups, { rowsShown } from "./views/DecisionGroups.svelte";

  let {
    projectId,
    pages,
    now,
    hrefOf,
    onopen,
  }: {
    projectId: string;
    /** The project's pages; null while they are first read. */
    pages: DecisionPageSummary[] | null;
    now: number;
    /** A page's address in this tab. */
    hrefOf: (name: string) => string;
    /** A row, a link or a found question pressed: its page, opened here. */
    onopen: (name: string) => void;
  } = $props();

  let query = $state("");
</script>

<div class="flex min-w-0 flex-col gap-space-3" data-slot="decisions-list">
  <div class="w-full max-w-ch-60" data-slot="search">
    <InputGroup.Root>
      <InputGroup.Addon><IconSearch /></InputGroup.Addon>
      <InputGroup.Input
        aria-label={words.search}
        disabled={pages === null}
        onkeydown={(event: KeyboardEvent) => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            query = "";
          }
        }}
        placeholder={words.search}
        type="search"
        bind:value={query}
      />
      {#if query}
        <InputGroup.Addon align="inline-end">
          <InputGroup.Button
            aria-label={words.clearSearch}
            onclick={() => {
              query = "";
            }}
            size="icon-xs"
            title={words.clearSearch}
          >
            <IconClose />
          </InputGroup.Button>
        </InputGroup.Addon>
      {/if}
    </InputGroup.Root>
  </div>

  <SkeletonOf
    label={waitWords.decisions}
    count={pages ? rowsShown(pages) : undefined}
    loading={pages === null}
    bones={decisionsListBones}
    place={`decisions:list:${projectId}`}
    typical={{ count: 4 }}
  >
    {#if pages}
      <DecisionGroups
        {hrefOf}
        {now}
        onclear={() => {
          query = "";
        }}
        {onopen}
        {pages}
        {projectId}
        {query}
      />
    {/if}
  </SkeletonOf>
</div>
