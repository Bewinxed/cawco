<script lang="ts">
  import { SETUP_PAGE } from "@cawco/core/artifact-needs";
  import { bringIntoView } from "@cawco/core/bring-into-view";
  import type {
    DecisionPageRead,
    DecisionPageSummary,
  } from "@cawco/core/decisions";
  import type { StageKind } from "@cawco/core/views";
  /**
   * A decision page opened in the Decisions tab's pane (Open Page Rule: in
   * place, nothing modal). Its bar is one row with no ground of its own
   * (DESIGN.md, The Title Bars Follow Liquid Glass Rule): the back symbol,
   * named "Back to Decisions", and the page's title. Its facts are content
   * under it: the ring and its figure (none while the page's own foot
   * counts its picks), its state pill, and the pages it links to as words
   * ("After: …", "Unlocks: …"), each opening that page here. Under them, while it
   * is picked on, the page itself, live (PageFrame); once decided, its
   * record: the cards as they were settled (RecordCard), on the page's own
   * grid. At its foot, one docked composer: a note for the session (its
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
  import FootFade from "#lib/cawco/transcript/FootFade.svelte";
  import { Badge } from "#lib/components/ui/badge/index.js";
  import { Button, claimPrimary } from "#lib/components/ui/button/index.js";
  import { dockShellVariants } from "#lib/components/ui/dock-shell/index.js";
  import pageBones from "#lib/components/ui/skeleton/bones/decisions-page.bones.json";
  import decisionsRecordBones from "#lib/components/ui/skeleton/bones/decisions-record.bones.json";
  import SkeletonOf from "#lib/components/ui/skeleton/skeleton-of.svelte";
  import { Textarea } from "#lib/components/ui/textarea/index.js";
  import { IconChevronLeft, IconSend } from "#lib/icons.js";
  import { reveal } from "#lib/platform/arrives.js";
  import { frameObserver } from "#lib/platform/frame-observer.js";
  import { failureWords } from "#lib/platform/hub-read.js";
  import { newestRead } from "#lib/platform/newest-read.js";
  import { plainClick } from "#lib/platform/plain-click.js";
  import PaneLine, { type PaneLineSaid } from "../preview/PaneLine.svelte";
  import {
    makeDecisionTasks,
    readDecision,
    sendDecision,
  } from "./decisions-api";
  import PageFrame from "./PageFrame.svelte";
  import RecordGrid from "./views/RecordGrid.svelte";
  import { decidedMeta, isDecided, pillOf, progressWords } from "./words";

  const claim = claimPrimary();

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

  let note = $state("");
  let sendingNote = $state(false);
  let acting = $state(false);
  let failed = $state(false);
  let refusal = $state<string | null>(null);
  /** The live page's own line (PageFrame): a Send of it that didn't go, or the hub not reached. */
  let pageLine = $state.raw<PaneLineSaid | null>(null);
  let dock = $state<HTMLFormElement | null>(null);
  /** The composer's shell round the note, which draws its edge. */
  let shell = $state<HTMLElement | null>(null);
  let dockRoom = $state(0);
  /**
   * What the live page keeps clear at its foot: the dock, and the foot
   * fade's dissolve over it (FootFade, `32px` above what it holds
   * solid), so the page's own foot (its Send picks bar) stands above the
   * fade, never under its gradient.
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
      dockRoom = Math.round(node.offsetHeight + below);
      pageInset =
        dockRoom +
        (Number.parseFloat(style.getPropertyValue("--spacing-sections")) || 0);
    };
    // Read now, and a change in the next frame (frameObserver): the page
    // pads for it.
    measure();
    const watch = frameObserver(measure);
    watch.observe(node);
    return () => watch.disconnect();
  });

  /** The page carries its own Send at its foot, beside its own count: every page that asks choices (hub artifacts/service.ts `stampMeta`), a project's setup page among them. */
  const ownSend = $derived(
    name === SETUP_PAGE || (shown !== undefined && shown.cards > 0)
  );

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

  /**
   * The composer's one act: Make tasks once decided, none once its tasks are
   * filed, and I'm done picking for a page picked on that has no Send of its
   * own. A project's setup page never has one: it makes no tasks.
   */
  const primary = $derived.by(() => {
    if (!shown || shown.tasks > 0 || name === SETUP_PAGE) {
      return null;
    }
    if (shown.state === "picking") {
      return ownSend
        ? null
        : {
            label: words.done,
            pendingLabel: words.sending,
            act: "send" as const,
          };
    }
    return {
      label: words.makeTasks,
      pendingLabel: words.making,
      act: "tasks" as const,
    };
  });

  async function act(which: "send" | "tasks") {
    acting = true;
    failed = false;
    refusal = null;
    try {
      if (which === "send") {
        await sendDecision(projectId, name, read?.artifactId ?? null);
      } else {
        read = await makeDecisionTasks(projectId, name);
      }
      await load(name);
    } catch (error) {
      failed = true;
      refusal = failureWords(error);
    } finally {
      acting = false;
    }
  }

  async function sendNote() {
    const said = note.trim();
    if (!said || sendingNote) {
      return;
    }
    sendingNote = true;
    refusal = null;
    try {
      await sendDecision(projectId, name, null, said);
      note = "";
      await load(name);
    } catch (error) {
      refusal = failureWords(error);
    } finally {
      sendingNote = false;
    }
  }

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

<div class="relative flex min-h-0 flex-auto flex-col" data-slot="page-view">
  <!-- Its own stacking (isolate): nothing in it rises over the foot fade. The
       live page scrolls itself and pads for the dock (its inset): it runs
       under the dock to the pane's foot. -->
  <div
    class="flex min-h-0 flex-auto isolate flex-col gap-items overflow-y-auto fold-room-(--scroll-pad) data-live:overflow-hidden data-live:fold-room-0"
    data-live={!decided || undefined}
    data-slot="page-scroll"
    style:--dock-room="{dockRoom}px"
    style:--scroll-pad="calc(var(--dock-room) + var(--spacing) * 4)"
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
          />
        {/if}
      </SkeletonOf>
    {:else}
      <p class="type-body py-groups text-tx-2" in:reveal>{words.gone}</p>
    {/if}
  </div>

  <FootFade solid="calc({dockRoom}px)" />
  <!-- The Composer recipe, docked: 720 wide, centred, 14px above the foot;
       the pane's width under 900. -->
  <form
    data-slot="dock"
    data-safe-bottom
    class="absolute inset-x-0 bottom-dock-bottom z-(--layer-dock) mx-auto flex w-composer-w max-w-full flex-col gap-items max-desk:w-full"
    onsubmit={(event) => {
      event.preventDefault();
      sendNote();
    }}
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
    <!-- Its shell is the composer's (ui/dock-shell). The note's
         sizes stand on the shell, so the field and the twin its autosize
         measures on (motion/autosize.svelte.ts, which writes the twin's own
         style whole) inherit them alike. The phone's 16px floor is app.css's
         for every field. The shell is the note's field: each line the note
         grows or gives up moves the shell's head (ui/textarea `shell`). -->
    <div
      bind:this={shell}
      data-slot="cin"
      class={dockShellVariants({
        class: "flex items-end gap-items p-items ps-inset",
      })}
      style:--note-leading="var(--leading-lg)"
      style:--note-fs="var(--text-base)"
    >
      <Textarea
        {shell}
        data-note
        aria-label={words.noteLabel}
        class="flex-auto"
        look="note"
        oninput={() => {
          refusal = null;
        }}
        onkeydown={(event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
            event.preventDefault();
            sendNote();
          }
        }}
        placeholder={words.note}
        rows={1}
        bind:value={note}
      />
      <Button
        aria-label={words.send}
        class="flex-none"
        disabled={!note.trim()}
        icon={IconSend}
        pending={sendingNote}
        shape="inset"
        size="icon-composer"
        style="--btn-icon: var(--spacing-icon-16)"
        type="submit"
        variant="neutral"
      />
      {#if primary}
        <span class="flex flex-none overflow-hidden fold-flat">
          <Button
            primary={claim}
            data-primary
            {failed}
            label={primary.label}
            onclick={() => act(primary.act)}
            pending={acting || shown?.state === "making"}
            pendingLabel={primary.pendingLabel}
            shape="inset"
            size="composer"
          />
        </span>
      {/if}
    </div>
  </form>
</div>
