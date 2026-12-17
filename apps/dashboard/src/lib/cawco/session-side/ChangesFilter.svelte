<script lang="ts">
  /**
   * The filter over a session's changes, at the end of the field that finds
   * a file: the viewed files hidden, and what stands of what happened to a
   * file and of each file type there is, each with how many. It leaves the
   * same files in the tree and in the diffs, and its menu stays open while
   * the person flips it. Lit while it leaves anything out.
   */
  import { commonWords } from "@cawco/core/words/common";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import Tip from "#lib/components/ui/tooltip/tip.svelte";
  import { IconFilterLinear } from "#lib/icons.js";
  import { NO_FILTER } from "./changed-files";
  import type { ChangesReview } from "./changes-review.svelte";

  let { review }: { review: ChangesReview } = $props();

  /** `hidden` with `value` in it, or taken out of it. */
  const flipped = <T,>(
    hidden: ReadonlySet<T>,
    value: T,
    shown: boolean
  ): ReadonlySet<T> => {
    const next = new Set(hidden);
    if (shown) {
      next.delete(value);
    } else {
      next.add(value);
    }
    return next;
  };
</script>

{#snippet choice(
  label: string,
  count: number,
  shown: boolean,
  onflip: (shown: boolean) => void
)}
  <DropdownMenu.CheckboxItem
    checked={shown}
    closeOnSelect={false}
    onCheckedChange={onflip}
    >{label}<span class="num text-tx-2">{count}</span
    ></DropdownMenu.CheckboxItem
  >
{/snippet}

<DropdownMenu.Root>
  <Tip label={words.filter}>
    {#snippet children(tip)}
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <InputGroup.Button
            {...tip}
            {...props}
            aria-label={words.filter}
            size="icon-xs"
            tone={review.filtering ? "edited" : undefined}
            ><IconFilterLinear /></InputGroup.Button
          >
        {/snippet}
      </DropdownMenu.Trigger>
    {/snippet}
  </Tip>
  <DropdownMenu.Content align="end" aria-label={words.filter} width="regular">
    <DropdownMenu.CheckboxItem
      checked={review.filter.hideViewed}
      closeOnSelect={false}
      onCheckedChange={(hideViewed) => {
        review.filter = { ...review.filter, hideViewed };
      }}><span>{words.hideViewed}</span></DropdownMenu.CheckboxItem
    >
    <DropdownMenu.Separator />
    <DropdownMenu.Group>
      <DropdownMenu.GroupHeading>{words.shows}</DropdownMenu.GroupHeading>
      {#each review.statuses as [status, count] (status)}
        {@render choice(
          words.status[status],
          count,
          !review.filter.hiddenStatuses.has(status),
          (shown) => {
            review.filter = {
              ...review.filter,
              hiddenStatuses: flipped(
                review.filter.hiddenStatuses,
                status,
                shown
              ),
            };
          }
        )}
      {/each}
    </DropdownMenu.Group>
    <DropdownMenu.Separator />
    <DropdownMenu.Group>
      <DropdownMenu.GroupHeading>{words.fileTypes}</DropdownMenu.GroupHeading>
      {#each review.types as [type, count] (type)}
        {@render choice(
          type || words.noType,
          count,
          !review.filter.hiddenTypes.has(type),
          (shown) => {
            review.filter = {
              ...review.filter,
              hiddenTypes: flipped(review.filter.hiddenTypes, type, shown),
            };
          }
        )}
      {/each}
    </DropdownMenu.Group>
    {#if review.filtering}
      <DropdownMenu.Separator />
      <DropdownMenu.Item
        onSelect={() => {
          review.filter = NO_FILTER;
        }}>{commonWords.clearFilter}</DropdownMenu.Item
      >
    {/if}
  </DropdownMenu.Content>
</DropdownMenu.Root>
