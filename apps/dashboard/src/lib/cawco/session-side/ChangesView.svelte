<script lang="ts" module>
  /**
   * The files' column as it was last left on this page, in whichever
   * conversation's Changes; null until it is moved, while it stands as this
   * browser keeps it. Each conversation's Changes stays built behind the
   * others, and one that held a width of its own stood at the old one when
   * it was shown, and kept that over the new.
   */
  let left = $state.raw<KeptSplit | null>(null);
</script>

<script lang="ts">
  /**
   * The session's changes, reviewed in place: where they go first, the pull
   * or merge requests it opened with their checks; then the changed files'
   * tree (ChangesTree) and their diffs (ChangesDiffs), both Pierre's, drawn
   * from one reading of the folder's whole change (changes.svelte.ts).
   *
   * From 600px of pane (`@beside`) the files stand beside the diffs, the
   * divider the person's to drag and the files' column theirs to put away;
   * narrower, and on a phone, the two take turns under the head's Files |
   * Diffs. Both stay laid out either way, so a file chosen in one is found
   * at its place in the other, and each keeps its scroll. Which of the two
   * stands, and how wide, is the stylesheet's and the kept split's
   * (kept-split.svelte.ts), so the first paint draws them where they stay.
   *
   * Its keys, while the focus is in the pane and in no field: N and P step
   * by change, J and K by file, V marks the file viewed, `/` finds one.
   */
  import { sessionPullWords } from "@cawco/core/words/session-pulls";
  import { sessionSideWords as words } from "@cawco/core/words/session-side";
  import { onMount, type Snippet, untrack } from "svelte";
  import DiffLayoutSwitch from "#lib/components/features/DiffLayoutSwitch.svelte";
  import { diffLayout } from "#lib/components/features/diff-layout.svelte.js";
  import {
    BarGlass,
    BarItem,
    BarSegments,
  } from "#lib/components/ui/bar-glass/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.js";
  import { EmptyState } from "#lib/components/ui/empty/index.js";
  import * as InputGroup from "#lib/components/ui/input-group/index.js";
  import { LiveDot } from "#lib/components/ui/live-dot/index.js";
  import * as Resizable from "#lib/components/ui/resizable/index.js";
  import { Spinner } from "#lib/components/ui/spinner/index.js";
  import {
    IconChevronDown,
    IconChevronUp,
    IconExternal,
    IconListRows,
    IconMore,
    IconPullRequest,
    IconSearch,
  } from "#lib/icons.js";
  import { frameSize } from "#lib/platform/frame-observer.js";
  import { openField } from "#lib/platform/open-field.js";
  import {
    type KeptSplit,
    keepSplit,
    keptSplit,
  } from "../side/kept-split.svelte";
  import SideSurface from "../side/SideSurface.svelte";
  import ChangesDiffs from "./ChangesDiffs.svelte";
  import ChangesFilter from "./ChangesFilter.svelte";
  import ChangesTree from "./ChangesTree.svelte";
  import { NO_FILTER } from "./changed-files";
  import { changesOf, followChanges, rereadChanges } from "./changes.svelte";
  import { type ChangesLibrary, changesLibrary } from "./changes-library";
  import { ChangesReview } from "./changes-review.svelte";
  import { pullFace } from "./pull-mark";
  import type { SideData } from "./side-data.svelte";

  let {
    instanceId,
    data,
    switcher,
    live,
    sheet = false,
    onclose,
  }: {
    instanceId: string;
    data: SideData;
    /** The pane's switch's slot, at the head's end. */
    switcher: Snippet;
    /** It is on show: what it reads as it is made is kept up only then. */
    live: boolean;
    sheet?: boolean;
    /** Puts the pane away: the sheet's Close; none beside the page. */
    onclose?: () => void;
  } = $props();

  // Read as it is made, so its first show finds the change read, and kept up
  // while it is on show.
  $effect(() => {
    if (live) {
      followChanges(instanceId);
    } else {
      untrack(() => followChanges(instanceId));
    }
  });

  let library = $state.raw<ChangesLibrary>();
  /** Why the library didn't load: the tab's fault, which its boundary shows (SessionSide). */
  let unloaded = $state.raw<{ error: unknown }>();
  onMount(() => {
    changesLibrary()
      .then((loaded) => {
        library = loaded;
      })
      .catch((error: unknown) => {
        unloaded = { error };
      });
  });
  const review = $derived.by(() => {
    if (unloaded) {
      throw unloaded.error;
    }
    return library && new ChangesReview(() => instanceId, library);
  });
  const read = $derived(changesOf(instanceId));
  const change = $derived(read?.change);
  const against = $derived(change?.repo === true ? change.against : null);
  const none = $derived(change?.repo === true && change.files.length === 0);
  /** Why there is no change to show: the read failed, or it came back too large; null while there is one, or it is read. */
  const fault = $derived.by(() => {
    if (change?.repo === "large") {
      return "large";
    }
    return change?.repo === "unread" || (!change && read?.failed)
      ? "unread"
      : null;
  });
  /** The files and their diffs stand here: read, or on their way. */
  const reviewing = $derived(!(none || fault || change?.repo === false));

  /* ---------------------------------------------- where the two of them stand */

  /** The name the files' column keeps its width under, and whether it is put away: one for every conversation. */
  const KEEP = "changes-files";
  /** The files' share of the pane, in percent: as it opens, and at its narrowest and widest. */
  const FILES = { least: 22, most: 60, start: 36 } as const;
  /** The width of the pane from which the files stand beside the diffs (theme.css `--container-beside`). */
  const BESIDE = 600;
  /** The width of the diffs from which the old text and the new can stand side by side: 80 columns each. */
  // @limit asked: cawco:artifact/23652cca-bf50-4a25-8299-a7d86029da98
  const SPLIT_FROM = 1380;

  const kept = $derived(left ?? keptSplit(KEEP));
  /** The files' share while their column stands: as kept, and a drag's own until it ends. */
  let share = $derived(kept?.share ?? FILES.start);
  /** The files' column is put away: the diffs have the whole pane. */
  let away = $derived(kept?.expanded === true);
  /** The share the split is laid out at: as kept alone, since paneforge rebuilds the layout from a changed `defaultSize`, and a drag sets the layout itself. */
  const laid = $derived(
    kept?.expanded === true ? 0 : (kept?.share ?? FILES.start)
  );
  let column = $state<ReturnType<typeof Resizable.Pane>>();
  /** The files' share as a hand took the divider; null while none holds it. */
  let dragFrom: number | null = null;

  function keepColumn(): void {
    left = { share, ...(away ? { expanded: true as const } : {}) };
    keepSplit(KEEP, left);
  }
  /** The column took another size: the divider's, by a pointer or a key. A drag is kept as it ends; one that put the column away leaves it the width it had, not the narrowest it passed. */
  function columnResized(size: number): void {
    const gone = size === 0;
    if (gone === away && (gone || size === share)) {
      return;
    }
    away = gone;
    share = size || (dragFrom ?? share);
    if (dragFrom === null) {
      keepColumn();
    }
  }
  function putAway(next: boolean): void {
    away = next;
    column?.resize(next ? 0 : share);
    keepColumn();
  }

  /** Which of the two stands where they take turns. */
  let face = $state<"diffs" | "files">("files");

  /** The pane's width; null until it is measured. */
  let width = $state<number | null>(null);
  const measured = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (value) => {
      width = value;
    }
  );
  let diffsWidth = $state(0);
  const measuredDiffs = frameSize(
    (node: HTMLElement) => node.clientWidth,
    (value) => {
      diffsWidth = value;
    }
  );
  const beside = $derived(width !== null && width >= BESIDE);
  const splits = $derived(diffsWidth >= SPLIT_FROM);

  /** The room under the last diff, in px, where Previous and Next change float over the diffs' foot. */
  const FLOAT_ROOM = 80;

  /* --------------------------------------------------------- moving through */

  let diffs = $state<ReturnType<typeof ChangesDiffs>>();
  let field = $state<HTMLInputElement | null>(null);
  let section = $state<HTMLElement>();

  /** A file chosen in the tree: its diff is open and the diffs stand at it, in front where the two take turns. */
  function pick(path: string): void {
    face = "diffs";
    const file = review?.fileAt(path);
    if (review && file && review.isFolded(file)) {
      review.fold(file, false);
    }
    diffs?.goTo(path);
  }
  function find(): void {
    openField(
      () => {
        face = "files";
        if (away) {
          putAway(false);
        }
      },
      () => field
    );
    field?.select();
  }
  const current = $derived(review?.fileAt(review.current));
  function viewCurrent(): void {
    if (review && current) {
      review.view(current, !review.isViewed(current));
    }
  }

  const KEYS = new Map<string, () => void>([
    ["/", find],
    ["j", () => diffs?.step("file", 1, "key")],
    ["k", () => diffs?.step("file", -1, "key")],
    ["n", () => diffs?.step("change", 1, "key")],
    ["p", () => diffs?.step("change", -1, "key")],
    ["v", viewCurrent],
  ]);
  function keyed(event: KeyboardEvent): void {
    const act = KEYS.get(event.key.toLowerCase());
    const { target } = event;
    if (
      !(act && review) ||
      event.defaultPrevented ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      !(target instanceof HTMLElement && section?.contains(target)) ||
      target.matches("input, textarea, select, [contenteditable]")
    ) {
      return;
    }
    event.preventDefault();
    act();
  }
</script>

<svelte:window onkeydown={live ? keyed : undefined} />

{#snippet counts(added: number, removed: number)}
  <span class="flex flex-none gap-inside whitespace-nowrap num">
    {#if added > 0}<span class="text-success"
        >+{added.toLocaleString("en")}</span
      >{/if}
    {#if removed > 0}<span class="text-danger"
        >−{removed.toLocaleString("en")}</span
      >{/if}
  </span>
{/snippet}

<!-- The pane's name where the files stand beside the diffs; narrower, the
     switch between the two says where the person is. -->
{#snippet named()}
  <h2
    class={[
      "m-0 truncate ps-items text-tx type-title",
      reviewing && "hidden @beside:block",
    ]}
  >
    {words.changes}
  </h2>
  {#if reviewing}
    <div class="flex @beside:hidden">
      <BarSegments
        label={words.faces}
        onValueChange={(next) => {
          face = next;
        }}
        segments={[
          { label: words.files, value: "files" },
          { label: words.diffs, value: "diffs" },
        ]}
        value={face}
      />
    </div>
  {/if}
{/snippet}

{#snippet acts()}
  <BarGlass>
    <span class="hidden @beside:contents">
      <BarItem
        icon={IconListRows}
        label={away ? words.showFiles : words.hideFiles}
        onclick={() => putAway(!away)}
        open={!away}
      />
    </span>
    {#if splits}<DiffLayoutSwitch />{/if}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger>
        {#snippet child({ props })}
          <BarItem icon={IconMore} label={words.more} {props} />
        {/snippet}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end" aria-label={words.more} width="wide">
        {#each [{ label: words.nextChange, key: "n" }, { label: words.previousChange, key: "p" }, { label: words.nextFile, key: "j" }, { label: words.previousFile, key: "k" }, { label: current && review?.isViewed(current) ? words.markNotViewed : words.markViewed, key: "v" }, { label: words.findFile, key: "/" }] as act (act.key)}
          <DropdownMenu.Item
            disabled={!current}
            onSelect={() => {
              if (act.key !== "/") {
                face = "diffs";
              }
              KEYS.get(act.key)?.();
            }}
            >{act.label}<DropdownMenu.Shortcut
              >{act.key.toUpperCase()}</DropdownMenu.Shortcut
            ></DropdownMenu.Item
          >
        {/each}
        <DropdownMenu.Separator />
        <DropdownMenu.Item
          disabled={!current}
          onSelect={() => review?.foldAll(true)}
          >{words.foldAll}</DropdownMenu.Item
        >
        <DropdownMenu.Item
          disabled={!current}
          onSelect={() => review?.foldAll(false)}
          >{words.unfoldAll}</DropdownMenu.Item
        >
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  </BarGlass>
{/snippet}

<!-- Where the changes go: each request, where it stands its mark and its word (core `pullStanding`). -->
{#snippet pulls()}
  <ul
    aria-label={words.pulls}
    class="m-0 flex flex-none list-none flex-col gap-0 px-items pb-items"
  >
    {#each data.pulls as pull (pull.url)}
      {const face = $derived(pullFace(pull))}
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
          <span class="flex-none num type-meta text-tx-2">{pull.ref}</span>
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
{/snippet}

{#snippet waiting()}
  <p
    class="m-0 flex items-center gap-items px-inset py-items type-meta text-tx-2"
    role="status"
  >
    <Spinner aria-hidden="true" role="presentation" />{words.reading}
  </p>
{/snippet}

<!-- The files: the field that finds one and the filter in it, how many there are, and the tree. -->
{#snippet files()}
  <div class="flex flex-none flex-col gap-items px-inset pt-inside pb-items">
    <InputGroup.Root>
      <InputGroup.Addon><IconSearch /></InputGroup.Addon>
      <InputGroup.Input
        aria-keyshortcuts="/"
        aria-label={words.findFile}
        onkeydown={(event: KeyboardEvent) => {
          const [first] = review?.rows.values() ?? [];
          if (event.key === "Enter" && review?.query.trim() && first) {
            event.preventDefault();
            pick(first.path);
            diffs?.focus();
          } else if (event.key === "Escape" && review?.query) {
            event.preventDefault();
            event.stopPropagation();
            review.query = "";
          }
        }}
        placeholder={words.findFile}
        type="search"
        bind:ref={field}
        bind:value={
          () => review?.query ?? "",
          (next: string) => {
            if (review) {
              review.query = next;
            }
          }
        }
      />
      {#if review}
        <InputGroup.Addon align="inline-end">
          <ChangesFilter {review} />
        </InputGroup.Addon>
      {/if}
    </InputGroup.Root>
    <p
      class="m-0 flex min-h-lh min-w-0 flex-wrap gap-x-items type-meta text-tx-2"
      title={against ? words.against(against) : undefined}
    >
      {#if review && review.totals.files > 0}
        <span class="num"
          >{review.filtering
            ? words.fileCountOf(review.shown.length, review.totals.files)
            : words.fileCount(review.totals.files)}</span
        >
        {@render counts(review.totals.added, review.totals.removed)}
        {#if review.totals.viewed > 0}<span class="num"
            >{words.viewedCount(review.totals.viewed)}</span
          >{/if}
      {/if}
    </p>
  </div>
  {#if library && review && review.totals.files > 0}
    {#if review.rows.size > 0}
      <ChangesTree {library} onpick={pick} {review} />
    {:else if review.query.trim()}
      <EmptyState
        clear={() => {
          review.query = "";
        }}
        icon={IconSearch}
        kind="no-results"
        pad="pane"
        title={words.noneFound}
      />
    {/if}
  {:else}
    <!-- Beside the diffs, they say it. -->
    <div class="@beside/changes:hidden">{@render waiting()}</div>
  {/if}
{/snippet}

<!-- The diffs; until they are read, the wait; with none left by the filter, the way back. -->
{#snippet reviewed()}
  {#if library && review && width !== null && review.totals.files > 0}
    {#if review.shown.length > 0}
      <ChangesDiffs
        {instanceId}
        {library}
        {review}
        folders={!beside || away}
        foot={beside ? 0 : FLOAT_ROOM}
        split={splits && diffLayout.style === "split"}
        bind:this={diffs}
      />
    {:else}
      <EmptyState
        clear={() => {
          review.filter = NO_FILTER;
        }}
        cleared="filter"
        icon={IconSearch}
        kind="no-results"
        pad="pane"
        title={words.noneLeft}
      />
    {/if}
  {:else}
    {@render waiting()}
  {/if}
{/snippet}

<SideSurface
  actions={reviewing ? acts : undefined}
  label={words.changes}
  of="changes"
  {onclose}
  placement={sheet ? "sheet" : "beside"}
  recessed={false}
  {switcher}
  switcherAt="end"
  titleControl={named}
  bind:section
>
  <div
    class="@container/changes flex min-h-0 flex-auto flex-col pt-side-room pb-sheet-foot"
    data-face={face}
    data-slot="changes"
    {@attach measured}
  >
    {#if data.pulls.length > 0}
      <div
        class="contents @max-beside/changes:in-data-[face=diffs]:hidden"
        data-slot="changes-pulls"
      >
        {@render pulls()}
      </div>
    {/if}
    {#if reviewing}
      <div class="relative flex min-h-0 flex-auto">
        <Resizable.PaneGroup direction="horizontal">
          <!-- Where the two take turns each fills the pane, the one not in
               front unseen but laid out (`invisible`), over the share the
               split writes on it. -->
          <Resizable.Pane
            collapsedSize={0}
            collapsible
            data-behind={face === "diffs" || undefined}
            data-slot="changes-files"
            defaultSize={laid}
            maxSize={FILES.most}
            minSize={FILES.least}
            onResize={columnResized}
            turns
            bind:this={column}
          >
            <!-- The keyboard up for the field takes its room off the foot, so
                 the matches scroll over it. -->
            <div
              class="flex min-h-0 flex-auto flex-col data-on-keyboard:pb-safe-items"
              data-safe-bottom
            >
              {@render files()}
            </div>
          </Resizable.Pane>
          <Resizable.Handle
            flush
            look="split"
            onDraggingChange={(now) => {
              dragFrom = now ? share : null;
              if (!now) {
                keepColumn();
              }
            }}
            turns
          />
          <Resizable.Pane
            data-behind={face === "files" || undefined}
            data-slot="changes-review"
            defaultSize={100 - laid}
            minSize={100 - FILES.most}
            turns
            {@attach measuredDiffs}
          >
            {@render reviewed()}
            {#if review && review.shown.length > 0}
              <!-- Where no key steps through them: over the diffs' foot, in a thumb's reach. -->
              <div
                class="pointer-events-none absolute inset-x-0 bottom-0 z-2 flex justify-end px-inset pb-inset @beside/changes:hidden [&>*]:pointer-events-auto"
                data-slot="changes-step"
              >
                <BarGlass>
                  <BarItem
                    icon={IconChevronUp}
                    label={words.previousChange}
                    onclick={() => diffs?.step("change", -1, "press")}
                  />
                  <BarItem
                    icon={IconChevronDown}
                    label={words.nextChange}
                    onclick={() => diffs?.step("change", 1, "press")}
                  />
                </BarGlass>
              </div>
            {/if}
          </Resizable.Pane>
        </Resizable.PaneGroup>
      </div>
    {:else if change?.repo === "large"}
      <EmptyState
        kind="failed"
        line={words.tooLargeLine(Math.round(change.limit / 1024 / 1024))}
        pad="pane"
        scene="files"
        title={words.tooLarge}
      />
    {:else if fault}
      <EmptyState
        kind="failed"
        line={change?.repo === "unread"
          ? words.gitFailed(change.exitCode)
          : (read?.failed ?? undefined)}
        pad="pane"
        retry={() => rereadChanges(instanceId)}
        retrying={read?.reading}
        scene="transcript-unread"
        title={words.unread}
      />
    {:else if against}
      <p class="m-0 px-inset type-meta text-tx-2">
        {words.noneChanged(against)}
      </p>
    {/if}
  </div>
</SideSurface>
