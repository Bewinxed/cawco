<script lang="ts">
  /**
   * The session's changes, reviewed in place (the owner's pin, 2026-12-13:
   * the person sees what changed without a press, with structure to move
   * through it): where they go first, the pull or merge requests it opened
   * with their checks; then every changed file's diff in one scroll, in the
   * order its tree stands (GitHub's Files changed, Zed's project diff), each
   * under a head that sticks while its diff passes (ChangedFile). Beside
   * them where the pane is wide, over them where it is narrow (always open),
   * the files by the folder each stands in (a folder's whole path over its
   * files, with what each added and removed), a press bringing a file's
   * diff to the top. What a folder holds against
   * its base is its machine's read (side-data.svelte.ts), read again each
   * time a turn ends.
   *
   * A change set runs to hundreds of files (810 on the owner's, 42,000 of
   * the page's 45,000 elements while this tab stood in one pane and a
   * second kept behind it): the tree is drawn once, in whichever place the
   * pane's width gives it (`wide`), and only its rows near the view
   * (virtua's `Virtualizer`, the transcript's own); each file's section is
   * skipped while it is off screen (ChangedFile). Drawn twice and whole,
   * every element was restyled and laid out again on every frame of a
   * divider's drag and on every switch.
   */
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import type { Snippet } from "svelte";
  import { Virtualizer } from "virtua/svelte";
  import { Button } from "#lib/components/ui/button/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import MiddleClip from "#lib/components/ui/middle-clip/middle-clip.svelte";
  import {
    IconExternal,
    IconFileCode,
    IconFolder,
    IconPullRequest,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { motionOk } from "#lib/platform/motion/curves.svelte.js";
  import { scrollMotion } from "#lib/platform/motion/keyed.svelte.js";
  import SideSurface from "../side/SideSurface.svelte";
  import TreeLine from "../TreeLine.svelte";
  import { flatTree, type Line, lineAria, lineData } from "../tree-lines";
  import ChangedFile from "./ChangedFile.svelte";
  import { type ChangedNode, changedGroups } from "./changed-tree";
  import { pullFace } from "./pull-mark";
  import type { SideData } from "./side-data.svelte";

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

  const rows = $derived(
    flatTree(
      changedGroups(data.files),
      (node) => (node.kind === "folder" ? node.kids : []),
      (node) => node.key
    )
  );
  /** The files in the tree's order, the order the review lays their diffs out in. */
  const ordered = $derived(
    rows.flatMap(({ node }) => (node.kind === "file" ? [node.file] : []))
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

  let review = $state<HTMLElement>();
  /** A row's gap above it, as kit-tree-row gives it in a flat list: none first, the root's or a level's after. */
  const gapAbove = (line: Line, at: number): string => {
    if (at === 0) {
      return "0px";
    }
    return line.depth === 0 ? "var(--line-root-gap)" : "var(--line-gap)";
  };
  /** The wide column the tree stands in beside the review. */
  let column = $state<HTMLElement>();
  /**
   * The pane is as wide as a phone's container line or wider
   * (`@phone/changes`): the column beside the review stands, and the tree
   * is drawn there, else open over the diffs. Read off the column itself,
   * which the container query shows. Null until the pane is measured: the
   * tree is drawn in neither place before then.
   */
  let wide = $state<boolean | null>(null);
  /** Reads `wide` as the pane, or the column in it, changes size (the column mounts with the first files). */
  const readWide = frameSize(
    () => (column?.offsetWidth ?? 0) > 0,
    (value: boolean) => {
      wide = value;
    }
  );
  /**
   * The tree list's offset in the box that scrolls it, from that box's
   * content edge: what stands above it there (virtua's `startMargin`, read
   * against the content box virtua measures its view by, inside the
   * scroll's padding).
   */
  let listAt = $state(0);
  /**
   * The mark at the tree list's start, with no height. The list itself is as
   * tall as its rows, which virtua measures in the delivery after the one
   * they mount in: watched for its place, it grew there with its own depth
   * already delivered, and was held back ("ResizeObserver loop completed
   * with undelivered notifications"). No row resizes the mark.
   */
  let listStart = $state<HTMLElement>();
  /** Reads `listAt` as the list mounts, and again whenever something above it in its scroll changes size. */
  const placesList = frameSize(
    () => {
      const scroller = listStart?.offsetParent;
      return listStart && scroller
        ? listStart.offsetTop -
            Number.parseFloat(getComputedStyle(scroller).paddingTop)
        : 0;
    },
    (at: number) => {
      listAt = at;
    }
  );
  /** Brings file `path`'s diff to the top of the review. */
  const jump = (path: string) => {
    const section = review?.querySelector<HTMLElement>(
      `[data-changed-file="${CSS.escape(path)}"]`
    );
    if (section && review) {
      const margin =
        Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0;
      review.scrollTo({
        top:
          review.scrollTop +
          section.getBoundingClientRect().top -
          review.getBoundingClientRect().top -
          margin,
        behavior: scrollMotion(motionOk.current),
      });
    }
  };
</script>

{#snippet counts(added: number | null, removed: number | null)}
  {#if added === null || removed === null}
    <span class="type-meta text-tx-2">{words.binary}</span>
  {:else}
    <span class="flex flex-none gap-inside whitespace-nowrap num type-meta">
      {#if added > 0}<span class="text-success">+{added}</span>{/if}
      {#if removed > 0}<span class="text-danger">−{removed}</span>{/if}
    </span>
  {/if}
{/snippet}

<!-- The files' tree: a folder a quiet line, a file a press that brings its
     diff to the top. -->
{#snippet index(scroller: HTMLElement | undefined)}
  <!-- Each row in a box of virtua's (its `li`), so no row is its
       neighbour's sibling: what the tree's CSS reads off the rows' order is
       set here. Its gap above it (kit-tree-row's margin, which the box
       holds, so virtua measures it), over kit-tree-row's `:first-child`, as
       every row is its box's first child; and the start of its line under
       its glyph while its first child follows it (design.css
       `[data-line-row]:has(+ [data-line-first])`). -->
  <div
    class="kit-tree kit-tree-files m-0 -mx-items flex flex-col p-0"
    data-roots="touch"
  >
    <div bind:this={listStart} class="h-0" {@attach placesList}></div>
    {#if scroller}
      <Virtualizer
        as="ul"
        data={rows}
        getKey={(row) => row.key}
        item="li"
        itemProps={({ item }) => lineAria(item.line)}
        scrollRef={scroller}
        startMargin={listAt}
      >
        {#snippet children({ line, node }, at)}
          <div
            class="kit-tree-row mt-(--row-gap)!"
            {...lineData(line)}
            style:--line-depth={line.depth}
            style:--line-start-shown={rows[at + 1]?.line.first &&
            rows[at + 1].line.depth > 0
              ? "block"
              : undefined}
            style:--row-gap={gapAbove(line, at)}
          >
            <TreeLine {line} />
            {@render indexRow(node)}
          </div>
        {/snippet}
      </Virtualizer>
    {/if}
  </div>
{/snippet}

{#snippet indexRow(node: ChangedNode)}
  {#if node.kind === "folder"}
    <span
      class="flex min-h-row-compact min-w-0 items-center gap-items px-items"
    >
      <IconFolder class="size-icon-16 flex-none text-tx-2" />
      <span class="flex min-w-0 type-label text-tx-2"
        ><MiddleClip text={node.name} /></span
      >
    </span>
  {:else}
    <Button
      align="row"
      class="w-full"
      data-status={node.file.status}
      gap="loose"
      onclick={() => jump(node.file.path)}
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

<!-- How many files, what they added and removed, against which base. -->
{#snippet summary()}
  <span class="min-w-0 truncate">{words.filesChanged(data.files.length)}</span>
  {@render counts(totals.added, totals.removed)}
  {#if against}<span class="min-w-0 truncate">{words.against(against)}</span
    >{/if}
{/snippet}

<SideSurface
  label={words.changes}
  of="changes"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  {switcher}
  switcherAt="end"
  title={words.changes}
>
  <!-- Wide, the tree stands in a column of its own beside the review, each
       scrolling on its own; narrow, it stands open over the diffs. Head,
       rows and diffs start on the pane's inset (`px-inset`), and a row's
       pill reaches an item's room past it (`-mx-items`). -->
  <div
    class="@container/changes flex min-h-0 flex-auto"
    data-slot="changes"
    {@attach readWide}
  >
    {#if data.files.length > 0}
      <nav
        aria-label={words.index}
        bind:this={column}
        {@attach readWide}
        data-safe-bottom
        class="relative hidden min-h-0 w-64 flex-none flex-col gap-items overflow-y-auto overscroll-contain border-e border-ui px-inset pt-side-room pb-inset not-in-data-preview-sheet:pb-safe-inset head-fade-scroller @phone/changes:flex"
      >
        <p
          class="m-0 flex min-w-0 flex-wrap items-baseline gap-x-items type-meta text-tx-2"
          {@attach placesList}
        >
          {@render summary()}
        </p>
        {#if wide === true}{@render index(column)}{/if}
      </nav>
    {/if}
    <div
      bind:this={review}
      data-safe-bottom
      class="relative flex min-h-0 min-w-0 flex-auto flex-col gap-groups overflow-y-auto overscroll-contain px-inset pt-side-room pb-inset not-in-data-preview-sheet:pb-safe-inset head-fade-scroller"
      data-slot="review"
    >
      {#if data.pulls.length > 0}
        <!-- Where the changes go: each request, where it stands its mark and its word (core `pullStanding`). -->
        <ul
          aria-label={words.pulls}
          class="m-0 -mx-items flex list-none flex-col gap-0 p-0"
          {@attach placesList}
        >
          {#each data.pulls as pull (pull.url)}
            {@const face = pullFace(pull)}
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
                {#if face.ended}
                  <LiveDot
                    size="md"
                    status="done"
                    tone={face.muted ? "muted" : undefined}
                  />
                {:else}
                  <IconPullRequest
                    aria-hidden="true"
                    class="size-icon-16 flex-none {face.ink}"
                  />
                {/if}
                <span class="min-w-0 flex-auto truncate text-start text-tx"
                  >{pull.title || sessionPullWords.short(pull)}</span
                >
                <span class="flex-none num type-meta text-tx-2">{pull.ref}</span
                >
                {#if !face.ended && sessionPullWords.standing[face.standing]}
                  <span class="flex-none type-meta {face.ink}"
                    >{sessionPullWords.standing[face.standing]}</span
                  >
                {/if}
                <IconExternal class="size-icon-16 flex-none text-tx-2" />
              </Button>
            </li>
          {/each}
        </ul>
      {/if}
      {#if data.files.length > 0}
        <!-- Narrow, the files stand open over the diffs: which changed
             and by how much, each a press to its diff, at a glance and
             never behind a press (the owner, 2026-12-13: "gotta keep
             scrolling to figure out what changed"). -->
        <nav
          aria-label={words.index}
          class="flex flex-col gap-items @phone/changes:hidden"
        >
          <p
            class="m-0 flex min-w-0 flex-wrap items-baseline gap-x-items type-meta text-tx-2"
            {@attach placesList}
          >
            {@render summary()}
          </p>
          {#if wide === false}{@render index(review)}{/if}
        </nav>
        <div class="flex flex-col">
          {#if review}
            {#each ordered as file (file.path)}
              <ChangedFile {file} {instanceId} {review} />
            {/each}
          {/if}
        </div>
      {:else if data.changes?.failed}
        <p class="m-0 type-meta text-danger" role="alert">
          {data.changes.failed}
        </p>
      {:else if against}
        <p class="m-0 type-meta text-tx-2">
          {words.noneChanged(against)}
        </p>
      {/if}
    </div>
  </div>
</SideSurface>
