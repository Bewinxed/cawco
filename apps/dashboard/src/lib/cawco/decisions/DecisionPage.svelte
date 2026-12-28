<script lang="ts">
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type {
    DecisionPageRead,
    DecisionPageSummary,
  } from "@cawco/core/decisions";
  import type { StageKind } from "@cawco/core/views";
  /**
   * A decision page opened in the Decisions tab's pane on a desk (Open Page
   * Rule: in place, nothing modal; a phone opens it in DecisionSheet). Its bar is one row with no ground of its own
   * (DESIGN.md, The Title Bars Follow Liquid Glass Rule): the back symbol,
   * named "Back to Decisions", and the page's title. Its facts are content
   * under it: the ring and its figure (none while the page's own foot
   * counts its picks), its state pill, and the pages it links to as words
   * ("After: …", "Unlocks: …"), each opening that page here. Under them, while it
   * is picked on, the page itself, live (PageFrame); once decided, its
   * record: the cards as they were settled (RecordCard), on the page's own
   * grid. At its foot, one docked composer: the page's note (PageNote: its
   * send says the words to the session and never sends the page's picks:
   * talk is never a Send) and, once the page is decided, its one coral act:
   * Make tasks, its optional next step, until its tasks are filed. A page
   * picked on has none here, as its own Send at its foot is the only Send
   * (the owner's pick, "Only the page's own Send"); one that asks no choices
   * carries none, and I'm done picking stands here for it. A refusal
   * stays the page as it was and says why in the composer's line.
   */
  import { decisionsWords as words } from "@cawco/core/words/decisions";
  import { waitWords } from "@cawco/core/words/waits";
  import { untrack } from "svelte";
  import { asksStore } from "#lib/cawco/stores/asks.svelte.js";
  import { tickersStore } from "#lib/cawco/stores/tickers.svelte.js";
  import TaskRing from "#lib/cawco/TaskRing.svelte";
  import { composerStands } from "#lib/cawco/transcript/composer-presence.svelte.js";
  import FootFade from "#lib/cawco/transcript/FootFade.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button } from "#lib/components/ui/button/index.js";
  import pageBones from "#lib/components/ui/skeleton/bones/decisions-page.bones.json";
  import decisionsRecordBones from "#lib/components/ui/skeleton/bones/decisions-record.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { IconChevronLeft } from "#lib/icons.js";
  import { reveal } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import PaneLine, { type PaneLineSaid } from "../preview/PaneLine.svelte";
  import { workspaceOnScreen } from "../workspace/on-screen";
  import DecisionAct from "./DecisionAct.svelte";
  import { readDecision } from "./decisions-api";
  import PageFrame from "./PageFrame.svelte";
  import PageNote from "./PageNote.svelte";
  import RecordGrid from "./views/RecordGrid.svelte";
  import {
    decidedMeta,
    hasOwnSend,
    isDecided,
    pageAct,
    pillOf,
    progressWords,
  } from "./words";

  let {
    projectId,
    name,
    summary,
    card = null,
    now,
    taskOf,
    hrefOf,
    pageHref,
    onopentask,
    onopenpage,
    onback,
  }: {
    projectId: string;
    name: string;
    /** The page as the list had it: the head stands at once, before its read. */
    summary: DecisionPageSummary | undefined;
    /** The card it opens scrolled to. */
    card?: string | null;
    now: number;
    taskOf: (
      id: string
    ) => { kind: StageKind | null; title: string } | undefined;
    hrefOf: (taskId: string) => string;
    /** Another decision page's address in the tab. */
    pageHref: (name: string) => string;
    onopentask: (taskId: string) => void;
    /** A linked page pressed: it opens here. */
    onopenpage: (name: string) => void;
    onback: () => void;
  } = $props();

  let read = $state<DecisionPageRead | null>(null);
  let unread = $state<string | null>(null);
  const shown = $derived<DecisionPageSummary | DecisionPageRead | undefined>(
    read ?? summary
  );

  /** Reads of the page so far: only the newest one's answer is kept. */
  const reads = newestRead();
  async function load(page: string) {
    const newest = reads.next();
    try {
      const next = await readDecision(projectId, page);
      if (newest()) {
        read = next;
        unread = null;
      }
    } catch (error) {
      if (newest()) {
        unread = failureWords(error);
      }
    }
  }

  // Read on arrival, and again whenever the hub says its pages or tasks moved.
  $effect(() => {
    tickersStore.decisionsChangedOf(projectId);
    tickersStore.tasksChangedOf(projectId);
    const page = name;
    untrack(() => load(page));
  });

  /** Its record shows while it is decided; a page its session asked again is picked on live, its record kept. */
  const decided = $derived(!!read?.record && isDecided(read));
  const working = $derived(
    !!shown?.writer &&
      asksStore.activityOf(shown.writer.instanceId) === "working"
  );
  const pill = $derived(shown ? pillOf(shown, working, false) : null);
  const figure = $derived.by(() => {
    if (!shown) {
      return "";
    }
    return decided && read?.record
      ? decidedMeta(shown, read.record.madeAt, now)
      : progressWords(shown);
  });

  // --- the composer ---------------------------------------------------------------

  /** The workspace the page stands in is on screen. */
  const onScreen = workspaceOnScreen();
  let refusal = $state<string | null>(null);
  /** The live page's own line (PageFrame): a Send of it that didn't go, or the hub not reached. */
  let pageLine = $state.raw<PaneLineSaid | null>(null);
  let dock = $state<HTMLDivElement | null>(null);
  /**
   * What the page keeps clear at its foot, live or its record: the dock, and
   * the foot fade's dissolve over it (FootFade, `sections` here), so the live
   * page's own foot (its Send picks bar) and the record's last card stand
   * above the fade, never under its gradient. The fade's whole height too
   * (`--composer-clearance`).
   */
  let pageInset = $state(0);

  // What the dock covers of the pane's foot: the page pads for it, the fade stands to it.
  $effect(() => {
    const node = dock;
    if (!node) {
      return;
    }
    const measure = () => {
      const style = getComputedStyle(node);
      const below = Number.parseFloat(style.bottom) || 0;
      pageInset =
        Math.round(node.offsetHeight + below) +
        (Number.parseFloat(style.getPropertyValue("--spacing-sections")) || 0);
    };
    // Read now, and a change in the next frame (frameObserver): the page
    // pads for it.
    measure();
    const watch = frameObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  });

  const ownSend = $derived(hasOwnSend(name, shown));

  /** The ring and its figure stand under the bar, unless the live page's foot counts the same picks. */
  const counted = $derived(
    shown !== undefined && (isDecided(shown) || !ownSend)
  );
  /** The pages it links to, by which way. */
  const links = $derived(
    [
      { label: words.after, to: summary?.after ?? [], kind: "after" },
      { label: words.unlocks, to: summary?.unlocks ?? [], kind: "unlocks" },
    ].filter((group) => group.to.length > 0)
  );

  // A record's card named in the address stands in view once the record is drawn.
  let scroller = $state<HTMLDivElement | null>(null);
  $effect(() => {
    const target = card;
    if (!(target && decided && scroller)) {
      return;
    }
    untrack(() => {
      const named = scroller?.querySelector(`#${CSS.escape(target)}`);
      if (named) {
        bringIntoView(named, { at: "third" });
      }
    });
  });
</script>

<div
  class="relative flex min-h-0 flex-auto flex-col"
  data-slot="page-view"
  style:--composer-clearance="{pageInset}px"
  style:--foot-dissolve="var(--spacing-sections)"
>
  <!-- Its own stacking (isolate): nothing in it rises over the foot fade. The
       live page scrolls itself and pads for the dock (its inset): it runs
       under the dock to the pane's foot. -->
  <div
    class="flex min-h-0 flex-auto isolate flex-col gap-items overflow-y-auto fold-room-composer-clearance data-live:overflow-hidden data-live:fold-room-0"
    data-live={!decided || undefined}
    data-slot="page-scroll"
    bind:this={scroller}
  >
    <!-- The bar: one row, no ground; the back symbol and the title. -->
    <div data-slot="page-head" class="flex flex-none items-center gap-items">
      <Button
        aria-label={words.back}
        class="-ms-items flex-none"
        icon={IconChevronLeft}
        onclick={onback}
        size="icon-sm"
        title={words.back}
        variant="ghost"
      />
      <h2
        data-slot="title"
        class="m-0 min-w-0 flex-auto type-label text-pretty wrap-anywhere text-tx"
        dir="auto"
      >
        {shown?.title ?? name}
      </h2>
    </div>
    {#if shown && (counted || pill || links.length > 0)}
      <!-- What the page stands at, as content under the bar. -->
      <div
        data-slot="page-facts"
        class="flex flex-none flex-wrap items-center gap-x-items gap-y-items"
      >
        {#if counted}
          <span class="mark-line inline-flex items-center gap-items text-tx">
            <TaskRing
              done={isDecided(shown) ? 1 : shown.picked}
              total={isDecided(shown) ? 1 : shown.cards}
            />
            <span data-slot="num" class="type-meta num text-tx-2">{figure}</span
            >
          </span>
        {/if}
        {#if pill}
          <!-- Its state as a row's is: the kit's badge, its glyph and word in the state's ink. -->
          <Badge
            class="max-w-full"
            data-slot="state-pill"
            status={pill.tone === "live" ? "working" : "done"}
            title={pill.title}
            variant={pill.tone}
            ><span>{pill.word}</span>{#if pill.who}<span
                class="ms-items min-w-0 truncate font-normal"
                data-slot="who">{pill.who}</span
              >{/if}</Badge
          >
        {/if}
        {#each links as group (group.kind)}
          <span class="type-meta text-pretty" data-links={group.kind}>
            <span class="text-tx-2">{group.label}</span>
            {#each group.to as link, index (link.name)}
              <a
                class="rounded-xs text-tx underline decoration-ui-2 underline-offset-3 wrap-anywhere hover:decoration-tx-2 focus-halo"
                data-link-to={link.name}
                href={pageHref(link.name)}
                onclick={(event) => {
                  if (!plainClick(event)) {
                    return;
                  }
                  event.preventDefault();
                  onopenpage(link.name);
                }}>{link.title}</a
              >{index < group.to.length - 1 ? ", " : ""}
            {/each}
          </span>
        {/each}
      </div>
    {/if}

    {#if unread && !read}
      <p class="type-body py-groups text-tx-2" role="alert">
        {words.unread(unread)}
      </p>
    {:else if read ? decided : summary !== undefined && isDecided(summary)}
      <!-- The record, its skeleton while a page the list had decided is read. -->
      <SkeletonOf
        label={waitWords.record}
        loading={read === null}
        bones={decisionsRecordBones}
        place={`decisions:record:${projectId}:${name}`}
      >
        {#if read?.record}
          <RecordGrid
            cards={read.record.cards}
            {hrefOf}
            {onopentask}
            {taskOf}
          />
        {/if}
      </SkeletonOf>
    {:else if !read || read.artifactId}
      <!-- The live page's frame, from the list's own word of which page it is: its address is asked beside its read, not after it. -->
      <SkeletonOf
        label={waitWords.decisionPage}
        bones={pageBones}
        class="flex-auto"
        column
        fill
        loading={!shown?.artifactId}
        place="decisions:page"
      >
        {#if shown?.artifactId}
          <PageFrame
            artifactId={shown.artifactId}
            {card}
            insetBottom={pageInset}
            bind:line={pageLine}
            name={shown.name}
            title={shown.title}
            writer={shown.writer?.instanceId ?? null}
          />
        {/if}
      </SkeletonOf>
    {:else}
      <p class="type-body py-groups text-tx-2" in:reveal>{words.gone}</p>
    {/if}
  </div>

  <FootFade />
  <!-- The page's note, docked: a composer's width, centred, 14px above the
       foot; the pane's width under 900. -->
  <div
    data-slot="dock"
    data-safe-bottom
    {@attach composerStands(onScreen)}
    class="absolute inset-x-0 bottom-dock-bottom z-(--layer-dock) mx-auto flex w-composer-w max-w-full flex-col gap-items max-desk:w-full"
    bind:this={dock}
  >
    {#if pageLine}
      <div in:reveal><PaneLine said={pageLine} /></div>
    {/if}
    {#if refusal}
      <p
        data-slot="feedback"
        class="type-meta m-0 px-inset text-danger animate-fade-in"
        role="alert"
      >
        {refusal}
      </p>
    {/if}
    <PageNote
      act={pageAct(name, shown) ? primaryAct : undefined}
      {name}
      onsent={() => load(name)}
      {projectId}
      writer={shown?.writer && !shown.writer.ended
        ? shown.writer.instanceId
        : null}
    />
  </div>
</div>

{#snippet primaryAct()}
  <DecisionAct
    artifactId={read?.artifactId ?? null}
    docked
    {name}
    onacted={() => load(name)}
    {projectId}
    bind:refusal
    {shown}
  />
{/snippet}
