<script lang="ts">
  /**
   * The session's changes, reviewed (the owner's yes to "Changes is a real
   * review view", 2026-12-12; Cofounder's Changes tab, Claude Code's
   * Changes card, Zed's review): where they go first, the pull or merge
   * requests it opened with their checks; then what it changed, as the
   * tree its files stand in, each with the lines it added and removed on
   * one line; a file opens its diff in place (the house's DiffView), and
   * Back in the head returns to the tree. What a folder holds against its
   * base is its machine's read (side-data.svelte.ts), read again each time
   * a turn ends.
   */
  import type { FolderChangedFile } from "@cawco/core/session/controls";
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import DiffView from "#lib/components/features/DiffView.svelte";
  import { BarGlass, BarItem } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import {
    IconChevronLeft,
    IconExternal,
    IconFileCode,
    IconFolder,
  } from "#lib/icons.js";
  import { crossIn } from "#lib/platform/motion/curves.svelte.js";
  import SideSurface from "../side/SideSurface.svelte";
  import TreeLine from "../TreeLine.svelte";
  import { flatTree, lineAttrs } from "../tree-lines";
  import { type ChangedNode, changedTree } from "./changed-tree";
  import { pullMark } from "./pull-mark";
  import { changesOpen, fileSides, type SideData } from "./side-data.svelte";

  let {
    instanceId,
    data,
    switcher,
    sheet = false,
    onclose,
  }: {
    instanceId: string;
    data: SideData;
    /** The pane's switch's slot, at the head's end. */
    switcher: Snippet;
    sheet?: boolean;
    /** Puts the pane away: the sheet's Close; none beside the page. */
    onclose?: () => void;
  } = $props();

  /** The file whose diff fills the view; null: the tree (a file no longer changed takes its diff with it). */
  const open = $derived<FolderChangedFile | null>(
    data.files.find((file) => file.path === changesOpen.get(instanceId)) ?? null
  );
  const show = (file: FolderChangedFile | null) => {
    if (file) {
      changesOpen.set(instanceId, file.path);
    } else {
      changesOpen.delete(instanceId);
    }
  };

  const rows = $derived(
    flatTree(
      changedTree(data.files),
      (node) => (node.kind === "folder" ? node.kids : []),
      (node) => node.key
    )
  );
  const totals = $derived(
    data.files.reduce(
      (sum, file) => ({
        added: sum.added + (file.added ?? 0),
        removed: sum.removed + (file.removed ?? 0),
      }),
      { added: 0, removed: 0 }
    )
  );
  const read = $derived(data.changes?.read);
  const against = $derived(read?.repo === true ? read.against : null);
</script>

{#snippet counts(added: number | null, removed: number | null)}
  {#if added === null || removed === null}
    <span class="type-meta text-tx-2">{words.binary}</span>
  {:else}
    <span class="flex flex-none gap-space-1 whitespace-nowrap num type-meta">
      {#if added > 0}<span class="text-success">+{added}</span>{/if}
      {#if removed > 0}<span class="text-danger">−{removed}</span>{/if}
    </span>
  {/if}
{/snippet}

{#snippet back()}
  <BarGlass form="group">
    <BarItem
      icon={IconChevronLeft}
      label={words.backToChanges}
      onclick={() => show(null)}
    />
  </BarGlass>
{/snippet}

{#snippet row(node: ChangedNode)}
  {#if node.kind === "folder"}
    <span
      class="flex min-h-row-compact min-w-0 items-center gap-space-2 ps-space-2"
    >
      <IconFolder class="size-icon-16 flex-none text-tx-2" />
      <span class="min-w-0 truncate type-label text-tx-2">{node.name}</span>
    </span>
  {:else}
    <Button
      align="row"
      class="w-full"
      data-status={node.file.status}
      gap="loose"
      onclick={() => show(node.file)}
      ring="inset"
      size="compact"
      title={node.file.path}
      variant="ghost"
      width="shrink"
    >
      <IconFileCode class="size-icon-16 flex-none text-tx-2" />
      <span
        class={[
          "min-w-0 flex-auto truncate type-label",
          node.file.status === "deleted" ? "text-tx-2 line-through" : "text-tx",
        ]}>{node.name}</span
      >
      {@render counts(node.file.added, node.file.removed)}
    </Button>
  {/if}
{/snippet}

<SideSurface
  leading={open ? back : undefined}
  label={words.changes}
  of="changes"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  subtitle={open?.path}
  {switcher}
  switcherAt="end"
  title={open ? open.path.slice(open.path.lastIndexOf("/") + 1) : undefined}
>
  <div
    class="flex min-h-0 flex-auto flex-col overflow-y-auto overscroll-contain px-space-3 pt-side-room pb-space-4 head-fade-scroller"
    data-slot="changes"
  >
    {#if open}
      {@const file = open}
      {#key file.path}
        <div class="flex min-h-0 flex-col" in:crossIn>
          {#await fileSides(instanceId, file)}
            <p class="m-0 px-space-2 type-meta text-tx-2">{words.reading}</p>
          {:then sides}
            {#if sides.binary}
              <p class="m-0 px-space-2 type-meta text-tx-2">
                {words.binaryFile}
              </p>
            {:else}
              <DiffView
                cap="100%"
                filePath={file.path}
                named={false}
                newContent={sides.after}
                oldContent={sides.before}
              />
            {/if}
          {:catch failure}
            <p class="m-0 px-space-2 type-meta text-danger" role="alert">
              {failure instanceof Error ? failure.message : String(failure)}
            </p>
          {/await}
        </div>
      {/key}
    {:else}
      <div class="flex flex-col gap-space-4" in:crossIn>
        {#if data.pulls.length > 0}
          <!-- Where the changes go: each request, its checks its mark. -->
          <ul
            aria-label={words.pulls}
            class="m-0 flex list-none flex-col gap-space-1 p-0"
          >
            {#each data.pulls as pull (pull.url)}
              {@const mark = pullMark(pull)}
              <li class="flex min-w-0">
                <Button
                  align="row"
                  class="w-full"
                  gap="loose"
                  href={pull.url}
                  rel="noopener noreferrer"
                  ring="inset"
                  size="compact"
                  target="_blank"
                  title={sessionPullWords.state(pull)}
                  variant="ghost"
                  width="shrink"
                >
                  <LiveDot size="md" status={mark.status} tone={mark.tone} />
                  <span class="min-w-0 flex-auto truncate text-start text-tx"
                    >{pull.title || sessionPullWords.short(pull)}</span
                  >
                  <span class="flex-none num type-meta text-tx-2"
                    >{pull.ref}</span
                  >
                  {#if pull.checks && (pull.state === "open" || pull.state === "draft")}
                    <span class="flex-none type-meta text-tx-2"
                      >{sessionPullWords.checks[pull.checks]}</span
                    >
                  {/if}
                  <IconExternal class="size-icon-16 flex-none text-tx-2" />
                </Button>
              </li>
            {/each}
          </ul>
        {/if}
        {#if data.files.length > 0}
          <section
            aria-label={words.changedFiles}
            class="flex flex-col gap-space-2"
          >
            <p
              class="m-0 flex items-baseline gap-space-3 px-space-2 type-meta text-tx-2"
            >
              <span>{words.filesChanged(data.files.length)}</span>
              {@render counts(totals.added, totals.removed)}
              {#if against}<span class="min-w-0 truncate"
                  >{words.against(against)}</span
                >{/if}
            </p>
            <ul
              class="kit-tree kit-tree-rail m-0 flex list-none flex-col p-0"
              data-roots="touch"
            >
              {#each rows as { key, line, node } (key)}
                <li
                  class="kit-tree-row"
                  {...lineAttrs(line)}
                  style:--line-depth={line.depth}
                >
                  <TreeLine {line} />
                  {@render row(node)}
                </li>
              {/each}
            </ul>
          </section>
        {:else if data.changes?.failed}
          <p class="m-0 px-space-2 type-meta text-danger" role="alert">
            {data.changes.failed}
          </p>
        {/if}
      </div>
    {/if}
  </div>
</SideSurface>
