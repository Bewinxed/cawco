<script lang="ts">
  /** A listed repository's fields in its row: avatar, `owner/` and name, lock, age, description. */
  import type { GhRepo } from "@cawco/core/connections";
  import { formatAgeShort } from "#lib/utils/time.js";
  import Marked from "../Marked.svelte";
  import RepoAvatar from "./RepoAvatar.svelte";
  import RepoPrivate from "./RepoPrivate.svelte";
  import { LEAD } from "./repo-columns";

  let {
    repo,
    query,
    owner,
    worn,
  }: {
    repo: GhRepo;
    /** What the search holds, lower-cased: marked where it matches. */
    query: string;
    /** One owner is chosen: the `owner/` and the avatar fold away. */
    owner: string;
    /** A word the description line opens with, "" for none. */
    worn: string;
  } = $props();

  const at = $derived(repo.nameWithOwner.indexOf("/"));
  const login = $derived(repo.nameWithOwner.slice(0, at));
  const name = $derived(repo.nameWithOwner.slice(at + 1));
</script>

<span class={LEAD} data-box
  ><span class="mark-cell w-row-compact justify-start"
    ><RepoAvatar size="size-icon-20" who={repo.owner} /></span
  ></span
>
<!-- Its `owner/` folds to nothing while one owner is chosen: its
     width (a grid track going 1fr to 0fr) and its ink together. -->
<span
  data-slot="name"
  data-box
  class="col-start-2 min-w-0 overflow-clip font-medium text-ellipsis whitespace-nowrap text-tx type-label group-aria-selected:text-accent @max-sm/repos:col-span-3"
  ><span
    data-slot="owner"
    aria-hidden={Boolean(owner) || undefined}
    class="inline-grid grid-cols-(--owner-track) align-top font-normal text-tx-2 opacity-(--owner-ink) motion-safe:transition-[grid-template-columns,opacity] motion-safe:duration-(--duration-slow) motion-safe:ease-in-out"
    data-box
    ><span class="min-w-0 overflow-hidden fold-flat"
      ><Marked {query} text={`${login}/`} /></span
    ></span
  ><Marked {query} text={name} /></span
>
{#if repo.isPrivate}
  <RepoPrivate />
{/if}
<span
  data-slot="updated"
  class="col-start-4 ps-items text-end whitespace-nowrap text-tx-2 type-meta num @max-sm/repos:row-start-2"
  >{formatAgeShort(Date.parse(repo.updatedAt))}</span
>
{#if repo.description || worn}
  <span
    data-slot="description"
    data-box
    class="col-start-2 row-start-2 min-w-0 overflow-clip text-ellipsis whitespace-nowrap text-tx-2 type-meta"
    >{#if worn}<span data-slot="mark" class="me-items font-medium text-tx"
        >{worn}</span
      >{/if}{#if repo.description}<Marked
        {query}
        text={repo.description}
      />{/if}</span
  >
{/if}
