<script lang="ts">
  /**
   * The project's folder in the rail (Sidebar, on its Files side): a filter
   * over the files and Add, which writes files from this device into the
   * folder's root; the folder as a tree, each folder folding, each file a
   * row that opens it beside the page (`?file=`, FolderFile) with what it is
   * to the work now on its trailing edge (rail-files `FileMark`: Clash, Live,
   * New, Edited), else its size; and the project's Style & rules and Connect
   * apps at the foot. The files are read and added by its caller
   * (project-folder.svelte.ts): this draws what it is handed.
   */
  import { humanSize } from "@cawco/core/attachments";
  import { knowledgeWorkWords as words } from "@cawco/core/words/knowledge-work";
  import { SvelteSet } from "svelte/reactivity";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import LiveDot from "#lib/components/ui/live-dot/live-dot.svelte";
  import * as Sidebar from "#lib/components/ui/sidebar/index.js";
  import { Skeleton } from "#lib/components/ui/skeleton/index.js";
  import {
    IconAdd,
    IconChevronDown,
    IconChevronRight,
    IconClose,
    IconConnection,
    IconFolder,
    IconRules,
    IconSearch,
  } from "#lib/icons.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import ErrorText from "../../ErrorText.svelte";
  import TreeLine from "../../TreeLine.svelte";
  import { glyphOf } from "../../transcript/doc-face";
  import { flatTree, lineAttrs } from "../../tree-lines";
  import type { FolderEntry } from "./project-folder.svelte";
  import type { FileMark } from "./rail-files.svelte";

  let {
    project,
    entries,
    truncated = false,
    problem = null,
    marks,
    open = null,
    hrefOf,
    adding = [],
    addProblem = null,
    rulesHref,
    connectHref,
    onadd,
    onretry,
    onopen,
  }: {
    /** The project's name, as the rail's switch names its side. */
    project: string;
    /** The folder's entries; null while the first read is out. */
    entries: readonly FolderEntry[] | null;
    /** The listing stopped at the hub's cap. */
    truncated?: boolean;
    /** Why the folder could not be listed. */
    problem?: string | null;
    /** Each file's mark, by path. */
    marks: ReadonlyMap<string, FileMark>;
    /** The file open beside the page. */
    open?: string | null;
    /** A file's address on the project page. */
    hrefOf: (path: string) => string;
    /** The files being added, by name. */
    adding?: readonly string[];
    /** The file the last add stopped at, and why. */
    addProblem?: { name: string; why: string } | null;
    rulesHref: string;
    connectHref: string;
    onadd: (files: File[]) => void;
    onretry: () => void;
    /**
     * A file's plain press opens it in place; without this, and for a press
     * with a key held, its link is followed.
     */
    onopen?: (path: string) => void;
  } = $props();

  interface Node {
    children: Node[];
    entry: FolderEntry;
    name: string;
  }

  let query = $state("");
  const words_ = $derived(query.trim().toLowerCase());
  /** Folders folded shut, by path. */
  const folded = new SvelteSet<string>();
  let picker = $state<HTMLInputElement | null>(null);

  /** The folder as a tree, every folder before the files beside it; a filter keeps the files it matches and the folders that hold them. */
  const roots = $derived.by((): Node[] => {
    const byPath = new Map<string, Node>();
    const top: Node[] = [];
    for (const entry of entries ?? []) {
      if (entry.kind === "link") {
        continue;
      }
      const cut = entry.path.lastIndexOf("/");
      const node: Node = {
        entry,
        name: entry.path.slice(cut + 1),
        children: [],
      };
      byPath.set(entry.path, node);
      (cut < 0
        ? top
        : (byPath.get(entry.path.slice(0, cut))?.children ?? top)
      ).push(node);
    }
    const keep = (nodes: Node[]): Node[] =>
      nodes
        .map((node) =>
          node.entry.kind === "folder"
            ? { ...node, children: keep(node.children) }
            : node
        )
        .filter((node) =>
          node.entry.kind === "folder"
            ? !words_ || node.children.length > 0
            : !words_ || node.entry.path.toLowerCase().includes(words_)
        )
        .sort(
          (a, b) =>
            Number(b.entry.kind === "folder") -
            Number(a.entry.kind === "folder")
        );
    return keep(top);
  });
  const rows = $derived(
    flatTree(
      roots,
      (node) =>
        node.entry.kind === "folder" && folded.has(node.entry.path) && !words_
          ? []
          : node.children,
      (node) => node.entry.path
    )
  );
  /** A folder holds a file a running workstream writes. */
  const liveUnder = (path: string): boolean =>
    [...marks].some(
      ([file, mark]) => mark === "live" && file.startsWith(`${path}/`)
    );

  const MARK_LOOK = {
    clash: "fail",
    live: "live",
    new: "done",
    edited: "secondary",
  } as const;
</script>

<div data-slot="project-files" class="flex min-h-full flex-col">
  <div class="flex items-center gap-space-2 px-space-2 pb-space-2">
    <InputGroup.Root class="min-w-0 flex-1">
      <InputGroup.Addon><IconSearch /></InputGroup.Addon>
      <InputGroup.Input
        aria-label={words.filterLabel(project)}
        onkeydown={(event: KeyboardEvent) => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            query = "";
          }
        }}
        placeholder={words.filterPlaceholder}
        type="search"
        bind:value={query}
      />
      {#if query}
        <InputGroup.Addon align="inline-end">
          <InputGroup.Button
            aria-label={words.clearFilter}
            onclick={() => {
              query = "";
            }}
            size="icon-xs"
          >
            <IconClose />
          </InputGroup.Button>
        </InputGroup.Addon>
      {/if}
    </InputGroup.Root>
    <Button
      aria-label={words.addLabel(project)}
      icon={IconAdd}
      onclick={() => picker?.click()}
      pending={adding.length > 0}
      pendingLabel={words.adding}
      size="icon"
      title={words.addLabel(project)}
      variant="outline"
    />
    <input
      bind:this={picker}
      class="hidden"
      multiple
      onchange={(event) => {
        const files = [...(event.currentTarget.files ?? [])];
        event.currentTarget.value = "";
        if (files.length > 0) {
          onadd(files);
        }
      }}
      tabindex="-1"
      type="file"
    />
  </div>
  {#if addProblem}
    <div class="px-space-3 pb-space-2">
      <ErrorText
        message={words.addFailed(addProblem.name, addProblem.why)}
        title={words.addLabel(project)}
      />
    </div>
  {/if}

  <div class="flex-auto">
    {#if problem && entries === null}
      <div class="flex flex-col items-start gap-space-2 px-space-3 py-space-2">
        <p class="type-meta m-0 text-ink-muted">{words.unread(problem)}</p>
        <Button
          label={words.retry}
          onclick={onretry}
          size="sm"
          variant="outline"
        />
      </div>
    {:else if entries === null}
      <div aria-busy="true" class="flex flex-col gap-space-row px-space-2">
        {#each [0, 1, 2, 3, 4] as row (row)}
          <Skeleton class="w-full" height="control-sm" />
        {/each}
      </div>
    {:else if rows.length === 0}
      <p class="type-meta m-0 px-space-3 py-space-2 text-ink-muted">
        {words_ ? words.noMatch(query.trim()) : words.emptyFolder}
      </p>
    {:else}
      <ul
        aria-label={words.projectFiles(project)}
        class="kit-tree kit-tree-rail m-0 flex w-full list-none flex-col p-0 px-space-2"
        style:--line-root-gap="var(--spacing-space-row)"
      >
        {#each rows as row (row.key)}
          {@const node = row.node}
          {@const path = node.entry.path}
          <li
            class="kit-tree-row group/menu-item"
            {...lineAttrs(row.line)}
            style:--line-depth={row.line.depth}
          >
            <TreeLine line={row.line} />
            {#if node.entry.kind === "folder"}
              <Sidebar.MenuButton
                aria-expanded={!folded.has(path) || Boolean(words_)}
                onclick={() => {
                  if (folded.has(path)) {
                    folded.delete(path);
                  } else {
                    folded.add(path);
                  }
                }}
                row="list"
              >
                <span
                  class="inline-flex size-space-5 shrink-0 items-center justify-center text-ink-muted"
                  data-box
                >
                  <IconFolder class="size-icon-md" />
                </span>
                <span
                  class="min-w-0 flex-1 overflow-x-clip text-ellipsis whitespace-nowrap text-ink-muted"
                  >{node.name}</span
                >
                {#if liveUnder(path)}
                  <LiveDot size="row" />
                {/if}
                {#if folded.has(path) && !words_}
                  <IconChevronRight class="text-ink-subtle" />
                {:else}
                  <IconChevronDown class="text-ink-subtle" />
                {/if}
              </Sidebar.MenuButton>
            {:else}
              {@const mark = marks.get(path)}
              {@const Glyph = glyphOf(node.name)}
              <Sidebar.MenuButton isActive={open === path} row="list">
                {#snippet child({ props })}
                  <a
                    {...props}
                    aria-current={open === path ? "page" : undefined}
                    class="{props.class} no-underline"
                    data-folder-file-row={path}
                    href={hrefOf(path)}
                    onclick={(event) => {
                      if (onopen && plainClick(event)) {
                        event.preventDefault();
                        onopen(path);
                      }
                    }}
                    title={path}
                  >
                    <span
                      class="inline-flex size-space-5 shrink-0 items-center justify-center text-ink-muted"
                      data-box
                    >
                      <Glyph class="size-icon-md" />
                    </span>
                    <span
                      class="min-w-0 flex-1 overflow-x-clip text-ellipsis whitespace-nowrap"
                      >{node.name}</span
                    >
                    {#if mark}
                      <Badge
                        title={words.markTitles[mark]}
                        variant={MARK_LOOK[mark]}
                      >
                        {#if mark === "live"}<LiveDot size="row" />{/if}
                        <span>{words.marks[mark]}</span>
                      </Badge>
                    {:else if node.entry.size !== undefined}
                      <span class="type-meta num flex-none text-ink-subtle"
                        >{humanSize(node.entry.size)}</span
                      >
                    {/if}
                  </a>
                {/snippet}
              </Sidebar.MenuButton>
            {/if}
          </li>
        {/each}
      </ul>
      {#if truncated}
        <p class="type-meta m-0 px-space-3 py-space-2 text-ink-subtle">
          {words.truncated(
            (entries ?? []).filter((entry) => entry.kind === "file").length
          )}
        </p>
      {/if}
    {/if}
  </div>

  <!-- The project's rules and its connections, held at the rail's foot
       under the files. -->
  <div
    class="sticky bottom-0 mt-space-3 border-t border-border-hairline bg-surface-page px-space-2 pt-space-2"
  >
    <Sidebar.Menu aria-label={words.projectFiles(project)} gap="tight">
      <Sidebar.MenuItem>
        <Sidebar.MenuButton row="list">
          {#snippet child({ props })}
            <a {...props} class="{props.class} no-underline" href={rulesHref}>
              <span
                class="inline-flex size-space-5 shrink-0 items-center justify-center text-ink-muted"
                data-box><IconRules class="size-icon-md" /></span
              >
              <span>{words.styleRules}</span>
            </a>
          {/snippet}
        </Sidebar.MenuButton>
      </Sidebar.MenuItem>
      <Sidebar.MenuItem>
        <Sidebar.MenuButton row="list">
          {#snippet child({ props })}
            <a {...props} class="{props.class} no-underline" href={connectHref}>
              <span
                class="inline-flex size-space-5 shrink-0 items-center justify-center text-ink-muted"
                data-box><IconConnection class="size-icon-md" /></span
              >
              <span>{words.connectApps}</span>
            </a>
          {/snippet}
        </Sidebar.MenuButton>
      </Sidebar.MenuItem>
    </Sidebar.Menu>
  </div>
</div>
